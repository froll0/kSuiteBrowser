/**
 * window.velo for the Velo pages of the extension: the part of the Electron Velo's bridge
 * (src/preload/preload.ts) that the cloud panel and the assistant use, built on the WebExtension APIs.
 * src/renderer/panel.ts and assistant.ts then run unchanged.
 */
import type { VeloBridge } from '../../../src/preload/preload';
import { INFOMANIAK_APPS } from '../../../src/shared/infomaniak-apps';
import { tr } from '../../../src/shared/i18n';
import type { AiChatRequest, AiEvent, ApiResult, DownloadItemState, DriveFile, NewEvent, OutgoingMail, Settings, TabState } from '../../../src/shared/types';
import { InfomaniakApiError } from '../../../src/api/client';
import * as cloud from './cloud';
import { getSettings, setSettings, tokenStatus } from './store';

async function wrap<T>(fn: () => Promise<T> | T): Promise<ApiResult<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (err) {
    const detail = err instanceof InfomaniakApiError ? err.detail : null;
    return { ok: false, error: err instanceof Error ? err.message : String(err), ...(detail ? { detail } : {}) };
  }
}

/** Listeners of one kind of event, as the Electron bridge's events.onX (returns an unsubscribe). */
function channel<T>() {
  const listeners = new Set<(value: T) => void>();
  return {
    on(fn: (value: T) => void): () => void {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    emit(value: T): void {
      for (const fn of listeners) fn(value);
    },
  };
}

const aiEvents = channel<AiEvent>();
const downloadEvents = channel<DownloadItemState[]>();

// ---------- Downloads ----------

function downloadState(d: VeloDownloadItem): DownloadItemState {
  return {
    id: String(d.id),
    filename: d.filename.split(/[\\/]/).pop() ?? d.filename,
    path: d.filename,
    state: d.state === 'complete' ? 'completed' : d.state === 'interrupted' ? (d.error === 'USER_CANCELED' ? 'cancelled' : 'interrupted') : 'progressing',
    received: d.bytesReceived,
    total: Math.max(0, d.totalBytes),
    drive: 'idle',
  } as DownloadItemState;
}

async function listDownloads(): Promise<DownloadItemState[]> {
  return (await browser.downloads.search({ orderBy: ['-startTime'], limit: 30 })).map(downloadState);
}

let downloadsTimer: ReturnType<typeof setTimeout> | undefined;
function downloadsChanged(): void {
  clearTimeout(downloadsTimer);
  downloadsTimer = setTimeout(() => void listDownloads().then(downloadEvents.emit), 150);
}
browser.downloads.onCreated.addListener(downloadsChanged);
browser.downloads.onChanged.addListener(downloadsChanged);
browser.downloads.onErased.addListener(downloadsChanged);

// ---------- Active tab (for the assistant's "this page") ----------

let activeTab: TabState | undefined;
async function refreshActiveTab(): Promise<void> {
  const [tab] = await browser.tabs.query({ active: true, lastFocusedWindow: true });
  activeTab = tab?.id != null ? ({ id: tab.id, title: tab.title ?? '', url: tab.url ?? '', favicon: tab.favIconUrl ?? null, active: true } as TabState) : undefined;
}
browser.tabs.onActivated.addListener(() => void refreshActiveTab());
browser.tabs.onUpdated.addListener((_id, _change, tab) => {
  if (tab.active) void refreshActiveTab();
});
void refreshActiveTab();

/** The tab shown in the window: read synchronously by the panel when the assistant reads the page. */
export function currentTab(): TabState | undefined {
  return activeTab;
}

// ---------- Files from disk ----------

/** Asks for files with the system picker; resolves with none when the person closes it. */
function pickFiles(): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.addEventListener('change', () => resolve([...(input.files ?? [])]), { once: true });
    input.addEventListener('cancel', () => resolve([]), { once: true });
    input.click();
  });
}

const openTab = (url: string) => browser.tabs.create({ url }).then(() => undefined);

const bridge = {
  settings: {
    get: (): Promise<Settings> => getSettings(),
    set: (patch: Partial<Settings>): Promise<Settings> => setSettings(patch),
  },
  token: { status: tokenStatus },
  api: {
    profile: () => wrap(cloud.profile),
    driveList: (dirId: number, cursor?: string | null) => wrap(() => cloud.listDirectory(dirId, cursor)),
    driveSearch: (query: string) => wrap(() => cloud.searchDrive(query)),
    driveDownload: (fileId: number, name: string) => wrap(() => cloud.downloadFromDrive(fileId, name)),
    // The picker opens at once, while the click that asked for it still counts.
    driveUpload: (dirId: number) => {
      const picked = pickFiles();
      return wrap(async () => cloud.uploadFiles(await picked, dirId));
    },
    driveOpenWeb: (file: DriveFile) => wrap(async () => openTab(await cloud.driveWebUrl(file))),
    savePageToDrive: () => wrap<void>(() => {
      throw new Error(tr('Salvare la pagina su kDrive non è ancora disponibile in questa versione.'));
    }),
    mailOverview: () => wrap(cloud.mailOverview),
    mailSend: (mail: OutgoingMail) => wrap(() => cloud.sendMail(mail)),
    calendarUpcoming: () => wrap(() => cloud.upcomingEvents()),
    calendarCreate: (event: NewEvent) => wrap(() => cloud.createEvent(event)),
  },
  ai: {
    status: cloud.aiStatus,
    chat: async (request: AiChatRequest): Promise<string> =>
      cloud.startChat(
        (Array.isArray(request?.messages) ? request.messages : [])
          .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
          .map((m) => ({ role: m.role, content: m.content.slice(0, 20_000) })),
        request?.pageTabId ?? null,
        aiEvents.emit,
      ),
    cancel: async (id: string): Promise<void> => cloud.cancelChat(String(id)),
  },
  downloads: {
    list: listDownloads,
    open: async (id: string, reveal: boolean): Promise<void> => {
      if (reveal) await browser.downloads.show(Number(id));
      else await browser.downloads.open(Number(id));
    },
  },
  tabs: { create: async (url?: string): Promise<void> => openTab(url ?? 'about:newtab') },
  openApp: async (appId: string): Promise<void> => {
    const app = INFOMANIAK_APPS.find((a) => a.id === appId);
    if (app) await openTab(app.url);
  },
  openSettingsPage: async (section?: string): Promise<void> => {
    if (section === 'account' || section === 'ai' || section === 'privacy') await openTab(browser.runtime.getURL(`settings.html#${section}`));
    else await browser.runtime.openOptionsPage();
  },
  events: {
    onAi: aiEvents.on,
    onDownloads: downloadEvents.on,
  },
};

// Installed as window.velo, where src/renderer/bridge.ts looks for it: import this module before the
// panel's, whose bridge reads it when it loads.
(window as unknown as { velo: unknown }).velo = bridge;

// The panel code is typed against the full Electron bridge: this checks that what Velo on Gecko offers
// has the same shape, for the parts it offers.
type Offered<T, U> = { [K in keyof U]: K extends keyof T ? (U[K] extends object ? Offered<T[K], U[K]> : T[K]) : never };
export const shapeCheck: Offered<VeloBridge, typeof bridge> = bridge as Offered<VeloBridge, typeof bridge>;
