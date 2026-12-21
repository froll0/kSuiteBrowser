/**
 * The unified search in Velo on Gecko: the Electron Velo's page (src/pages/search) searching bookmarks
 * and history (Firefox's), and with an Infomaniak account kDrive, mail, contacts and agenda, plus the
 * AI answer. Opened from the address bar with the keyword "v" (background.ts) and from the new tab page.
 */
import './env';
import { searchAnswerMessages } from '../../../src/shared/ai-prompts';
import { INTERNAL } from '../../../src/shared/ipc';
import { INFOMANIAK_APPS } from '../../../src/shared/infomaniak-apps';
import { matchesAll } from '../../../src/shared/search-match';
import type { AiEvent, ApiResult, Bookmark, DriveFile, HistoryVisit } from '../../../src/shared/types';
import { InfomaniakApiError } from '../../../src/api/client';
import * as cloud from './cloud';
import { followVeloLinks, installInternal, openPanel } from './pages';
import { getSettings, setSettings, tokenStatus } from './store';

const isPrivate = browser.extension.inIncognitoContext;
const q = (value: unknown) => String(value ?? '').trim().slice(0, 300);

async function wrap<T>(fn: () => Promise<T>): Promise<ApiResult<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (err) {
    const detail = err instanceof InfomaniakApiError ? err.detail : null;
    return { ok: false, error: err instanceof Error ? err.message : String(err), ...(detail ? { detail } : {}) };
  }
}

async function local(query: string): Promise<{ bookmarks: Bookmark[]; history: HistoryVisit[] }> {
  const text = q(query);
  if (!text) return { bookmarks: [], history: [] };
  const found: Bookmark[] = (await browser.bookmarks.search(text))
    .filter((b) => b.url && matchesAll(text, b.title, b.url))
    .slice(0, 5)
    .map((b) => ({ id: b.id, title: b.title, url: b.url!, folder: 'other', createdAt: b.dateAdded ?? 0 }));
  const seen = new Set(found.map((b) => b.url));
  const visits: HistoryVisit[] = [];
  // Private windows never show history.
  if (!isPrivate && (await getSettings()).saveHistory) {
    for (const v of await browser.history.search({ text, maxResults: 60, startTime: 0 })) {
      if (!v.url || seen.has(v.url)) continue;
      seen.add(v.url);
      visits.push({ id: v.url, url: v.url, title: v.title ?? '', visitedAt: v.lastVisitTime ?? 0 });
      if (visits.length === 6) break;
    }
  }
  return { bookmarks: found, history: visits };
}

const aiListeners = new Set<(e: AiEvent) => void>();
const openApp = (appId: unknown) => {
  const app = INFOMANIAK_APPS.find((a) => a.id === appId);
  if (app) void browser.tabs.create({ url: app.url });
};

installInternal(
  {
    [INTERNAL.searchMeta]: async () => {
      const s = await getSettings();
      const configured = (await tokenStatus()).configured;
      return {
        tokenConfigured: configured,
        webSearchEngine: s.webSearchEngine,
        // The address bar of Velo on Gecko is Firefox's (its engine is chosen there): "v" opens this page.
        isDefault: true,
        aiEnabled: configured && s.aiEnabled,
        aiAutoAnswer: configured && s.aiEnabled && s.aiAutoAnswer && !isPrivate,
      };
    },
    [INTERNAL.searchLocal]: local,
    [INTERNAL.searchDrive]: (query: string) => wrap(async () => (await cloud.searchDrive(q(query))).slice(0, 8)),
    [INTERNAL.searchMail]: (query: string) => wrap(() => cloud.searchMail(q(query))),
    [INTERNAL.searchContacts]: (query: string) => wrap(() => cloud.searchContacts(q(query))),
    [INTERNAL.searchEvents]: (query: string) => wrap(() => cloud.searchEvents(q(query))),
    [INTERNAL.searchOpenDrive]: (file: DriveFile) => wrap(() => cloud.driveWebUrl(file)),
    [INTERNAL.searchOpenApp]: openApp,
    [INTERNAL.searchCompose]: (to: string) => openPanel({ view: 'mail', to: String(to ?? '') }),
    [INTERNAL.searchSetDefault]: () => setSettings({ searchEngine: 'velo' }),
    [INTERNAL.searchAi]: (query: string) => cloud.startChat(searchAnswerMessages(q(query)), null, (e) => aiListeners.forEach((fn) => fn(e))),
    [INTERNAL.aiCancel]: (id: string) => cloud.cancelChat(String(id)),
  },
  {
    on(fn) {
      aiListeners.add(fn);
      return () => aiListeners.delete(fn);
    },
  },
);
followVeloLinks();

await import('../../../src/pages/search/search');
