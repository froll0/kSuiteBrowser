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

interface VeloSetting {
  set(details: { value: unknown }): Promise<boolean>;
  get(details: object): Promise<{ value: unknown; levelOfControl: string }>;
}

interface VeloRequestDetails {
  url: string;
  type: string;
  tabId: number;
}

declare const browser: {
  webRequest: {
    onBeforeRequest: {
      addListener(
        fn: (details: VeloRequestDetails) => { cancel?: boolean; redirectUrl?: string },
        filter: { urls: string[]; types?: string[] },
        extra?: string[],
      ): void;
    };
  };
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
    update(props: { url?: string }): Promise<VeloTab>;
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
    getManifest(): { version: string };
    getBrowserInfo(): Promise<{ name: string; version: string }>;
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
    setPanel(details: { panel: string | null }): Promise<void>;
  };
  extension: { inIncognitoContext: boolean };
  omnibox: {
    setDefaultSuggestion(suggestion: { description: string }): void;
    onInputEntered: { addListener(fn: (text: string, disposition: 'currentTab' | 'newForegroundTab' | 'newBackgroundTab') => void): void };
  };
  privacy: {
    network: Record<'httpsOnlyMode' | 'webRTCIPHandlingPolicy', VeloSetting>;
    websites: Record<'cookieConfig' | 'resistFingerprinting', VeloSetting>;
  };
  browsingData: {
    remove(options: { since?: number }, dataTypes: Record<string, boolean>): Promise<void>;
  };
  topSites: {
    get(options: { limit?: number; onePerDomain?: boolean; includeFavicon?: boolean }): Promise<Array<{ url: string; title?: string; favicon?: string }>>;
  };
  sessions: {
    getRecentlyClosed(filter?: { maxResults?: number }): Promise<Array<{ lastModified: number; tab?: { sessionId?: string; url?: string; title?: string; favIconUrl?: string } }>>;
    restore(sessionId: string): Promise<unknown>;
  };
  history: {
    search(query: { text: string; maxResults?: number; startTime?: number }): Promise<Array<{ url?: string; title?: string; visitCount?: number; lastVisitTime?: number }>>;
  };
  bookmarks: {
    search(query: string): Promise<Array<{ id: string; title: string; url?: string; dateAdded?: number }>>;
  };
  i18n: { getUILanguage(): string };
};
