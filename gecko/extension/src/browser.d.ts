/** The WebExtension APIs Velo uses, typed as far as Velo needs them. */
/* eslint-disable @typescript-eslint/no-explicit-any */

interface VeloDownloadItem {
  id: number;
  filename: string;
  url: string;
  state: 'in_progress' | 'interrupted' | 'complete';
  bytesReceived: number;
  totalBytes: number;
  startTime: string;
  error?: string;
}

interface VeloTab {
  id?: number;
  windowId: number;
  url?: string;
  title?: string;
  favIconUrl?: string;
  active: boolean;
}

declare const browser: {
  storage: {
    local: {
      get(keys?: string | string[] | null): Promise<Record<string, any>>;
      set(items: Record<string, unknown>): Promise<void>;
      remove(keys: string | string[]): Promise<void>;
    };
    onChanged: { addListener(fn: (changes: Record<string, { oldValue?: any; newValue?: any }>, area: string) => void): void };
  };
  tabs: {
    create(props: { url?: string; active?: boolean }): Promise<VeloTab>;
    get(tabId: number): Promise<VeloTab>;
    query(q: { active?: boolean; currentWindow?: boolean; lastFocusedWindow?: boolean }): Promise<VeloTab[]>;
    executeScript(tabId: number, details: { code: string }): Promise<unknown[]>;
    onActivated: { addListener(fn: (info: { tabId: number; windowId: number }) => void): void };
    onUpdated: { addListener(fn: (tabId: number, change: Record<string, unknown>, tab: VeloTab) => void): void };
  };
  downloads: {
    download(options: { url: string; filename?: string; saveAs?: boolean }): Promise<number>;
    search(query: { orderBy?: string[]; limit?: number }): Promise<VeloDownloadItem[]>;
    open(id: number): Promise<void>;
    show(id: number): Promise<boolean>;
    onCreated: { addListener(fn: (item: VeloDownloadItem) => void): void };
    onChanged: { addListener(fn: (delta: { id: number }) => void): void };
    onErased: { addListener(fn: (id: number) => void): void };
  };
  runtime: {
    openOptionsPage(): Promise<void>;
    getURL(path: string): string;
    sendMessage(message: unknown): Promise<any>;
    onMessage: { addListener(fn: (message: any, sender: unknown) => Promise<unknown> | void): void };
  };
  browserAction: {
    setBadgeText(details: { text: string }): Promise<void>;
    setBadgeBackgroundColor(details: { color: string }): Promise<void>;
    onClicked: { addListener(fn: () => void): void };
  };
  contentScripts: {
    register(options: { matches: string[]; js: Array<{ file: string }>; runAt?: string; allFrames?: boolean; matchAboutBlank?: boolean }): Promise<{ unregister(): Promise<void> }>;
  };
  sidebarAction: {
    toggle(): Promise<void>;
    open(): Promise<void>;
  };
  i18n: { getUILanguage(): string };
};
