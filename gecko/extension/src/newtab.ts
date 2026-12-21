/**
 * Velo's new tab page in Velo on Gecko: the Electron Velo's page (src/pages/newtab) on a bridge that
 * answers its questions with Firefox's data: most visited sites, history and bookmarks for the
 * suggestions, recently closed tabs, and the day at a glance from the Infomaniak account.
 */
import './env';
import { INTERNAL } from '../../../src/shared/ipc';
import { buildSuggestions, type HistorySummary } from '../../../src/shared/suggest';
import { letterIconSvg } from '../../../src/shared/top-sites';
import { MAX_NEWTAB_SHORTCUTS, shortcutList, shortcutUrl } from '../../../src/shared/settings-schema';
import type { Bookmark, NewTabData, NewTabToday, Settings, TopSite } from '../../../src/shared/types';
import * as cloud from './cloud';
import { getSettings, onStoreChange, setSettings, tokenStatus } from './store';

const isPrivate = browser.extension.inIncognitoContext;

function originOf(url: string): string | null {
  try {
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.origin : null;
  } catch {
    return null;
  }
}

// ---------- Icons: Firefox's favicons where it gives them, else the letter icon ----------

const favicons = new Map<string, string>();
(globalThis as { veloFaviconUrl?: (url: string) => string }).veloFaviconUrl = (url) => {
  const origin = originOf(url);
  const known = origin ? favicons.get(origin) : undefined;
  if (known) return known;
  const host = origin ? new URL(origin).hostname : '?';
  return `data:image/svg+xml,${encodeURIComponent(letterIconSvg(host))}`;
};
function rememberIcon(url: string, icon: string | undefined): void {
  const origin = originOf(url);
  if (origin && icon && /^data:image\//.test(icon)) favicons.set(origin, icon);
}

// ---------- The page's questions ----------

let closed: Array<{ sessionId: string; title: string; url: string }> = [];

async function data(): Promise<NewTabData> {
  const s = await getSettings();
  const pinned: TopSite[] = s.newTabShortcuts.map((x) => ({ ...x, pinned: true }));
  const skip = new Set([...s.hiddenTopSites, ...pinned.map((x) => originOf(x.url)).filter((x): x is string => !!x)]);
  let visited: TopSite[] = [];
  if (!isPrivate && s.saveHistory && s.showTopSites) {
    const sites = await browser.topSites.get({ limit: 24, onePerDomain: true, includeFavicon: true });
    for (const site of sites) rememberIcon(site.url, site.favicon);
    visited = sites
      .filter((site) => originOf(site.url) && !skip.has(originOf(site.url)!))
      .slice(0, Math.max(0, 8 - pinned.length))
      .map((site) => ({ url: site.url, title: site.title || new URL(site.url).hostname.replace(/^www\./, '') }));
  }
  closed = [];
  if (s.newTabShowRecent) {
    for (const entry of await browser.sessions.getRecentlyClosed({ maxResults: 10 })) {
      const tab = entry.tab;
      if (!tab?.sessionId || !/^https?:/i.test(tab.url ?? '')) continue;
      rememberIcon(tab.url!, tab.favIconUrl);
      closed.push({ sessionId: tab.sessionId, title: tab.title || tab.url!, url: tab.url! });
      if (closed.length === 5) break;
    }
  }
  return {
    isPrivate,
    topSites: s.showTopSites ? [...pinned, ...visited] : [],
    closed: closed.map(({ title, url }, index) => ({ index, title, url })),
    showTopSites: s.showTopSites,
    hiddenCount: s.hiddenTopSites.length,
    cloud: (await tokenStatus()).configured,
  };
}

async function hide(url: string): Promise<void> {
  const s = await getSettings();
  // A shortcut is removed; a most visited site is hidden.
  if (s.newTabShortcuts.some((x) => x.url === url)) await setSettings({ newTabShortcuts: s.newTabShortcuts.filter((x) => x.url !== url) });
  else {
    const origin = originOf(String(url ?? ''));
    if (origin) await setSettings({ hiddenTopSites: [...s.hiddenTopSites, origin] });
  }
}

/** Adds a shortcut, or replaces `previous` (a shortcut, or a most visited site that becomes one). */
async function saveShortcut(previous: unknown, site: { url?: unknown; title?: unknown }): Promise<{ ok: boolean; full?: boolean }> {
  const url = shortcutUrl(site?.url);
  if (!url) return { ok: false };
  const list = (await getSettings()).newTabShortcuts;
  const entry = { url, title: typeof site.title === 'string' ? site.title : '' };
  const at = list.findIndex((x) => x.url === previous);
  if (at < 0 && list.length >= MAX_NEWTAB_SHORTCUTS) return { ok: false, full: true };
  const next = at >= 0 ? list.map((x, i) => (i === at ? entry : x)) : [...list.filter((x) => x.url !== url), entry];
  await setSettings({ newTabShortcuts: shortcutList(next) });
  return { ok: true };
}

/** Unread mail and the next events; whatever fails is simply left out. */
async function today(): Promise<NewTabToday | null> {
  if (!(await tokenStatus()).configured || isPrivate) return null;
  const [mail, events] = await Promise.allSettled([cloud.mailOverview(), cloud.upcomingEvents(2)]);
  const now = Date.now();
  return {
    unread: mail.status === 'fulfilled' ? mail.value.inboxUnread : null,
    events: events.status === 'fulfilled' ? events.value.filter((e) => Date.parse(e.end) > now).slice(0, 2).map(({ title, start, end, fullday }) => ({ title, start, end, fullday })) : [],
  };
}

async function suggest(input: string) {
  const s = await getSettings();
  const text = String(input ?? '').slice(0, 500);
  let history: HistorySummary[] = [];
  let bookmarks: Bookmark[] = [];
  if (text.trim()) {
    // Private windows: bookmarks only, as in the Electron Velo.
    if (!isPrivate && s.saveHistory) {
      history = (await browser.history.search({ text, maxResults: 50, startTime: 0 })).map((v) => ({
        url: v.url ?? '',
        title: v.title ?? '',
        visits: v.visitCount ?? 1,
        lastVisit: v.lastVisitTime ?? 0,
      }));
    }
    bookmarks = (await browser.bookmarks.search(text))
      .filter((b) => b.url)
      .slice(0, 20)
      .map((b) => ({ id: b.id, title: b.title, url: b.url!, folder: 'other', createdAt: b.dateAdded ?? 0 }) as Bookmark);
  }
  // The unified search (velo://search in the Electron Velo) is not on Gecko yet: the web engine instead.
  return buildSuggestions(text, s.searchEngine === 'velo' ? s.webSearchEngine : s.searchEngine, history, bookmarks);
}

/** Opens Velo's panel in the sidebar on a section. Called while the click still counts. */
function openPanel(view: unknown): void {
  if (view !== 'mail' && view !== 'calendar') return;
  void browser.sidebarAction.setPanel({ panel: browser.runtime.getURL(`panel.html?view=${view}`) });
  void browser.sidebarAction.open();
}

const settingsListeners = new Set<(s: Settings) => void>();
onStoreChange(() => void getSettings().then((s) => settingsListeners.forEach((fn) => fn(s))));

const handlers: Record<string, (...args: never[]) => unknown> = {
  [INTERNAL.settingsGet]: getSettings,
  [INTERNAL.newtabData]: data,
  [INTERNAL.newtabHide]: hide,
  [INTERNAL.newtabSaveShortcut]: saveShortcut,
  [INTERNAL.newtabToday]: today,
  [INTERNAL.newtabOpenPanel]: openPanel,
  [INTERNAL.newtabReopen]: (index: number) => {
    const entry = closed[Number(index)];
    if (entry) void browser.sessions.restore(entry.sessionId);
  },
  [INTERNAL.newtabRestore]: () => setSettings({ hiddenTopSites: [] }),
  [INTERNAL.newtabSuggest]: suggest,
};

const none = () => () => undefined;
window.veloInternal = {
  invoke(channel: string, ...args: unknown[]) {
    const handler = handlers[channel];
    if (!handler) return Promise.reject(new Error(`Velo: ${channel} is not available here`));
    try {
      // Synchronously up to the first await: the click that asked still counts (opening the sidebar).
      return Promise.resolve((handler as (...a: unknown[]) => unknown)(...args));
    } catch (err) {
      return Promise.reject(err);
    }
  },
  onSettings(fn) {
    settingsListeners.add(fn);
    return () => settingsListeners.delete(fn);
  },
  onBookmarks: none,
  onUpdate: none,
  onAi: none,
  onSync: none,
};

await import('../../../src/pages/newtab/newtab');
