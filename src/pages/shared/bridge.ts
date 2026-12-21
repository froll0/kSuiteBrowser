import { INTERNAL } from '../../shared/ipc';
import type { AutofillAddress, AutofillCard, ImportKindOption, ImportReport, ImportSourceInfo, ProfileInfo, TagColor, SiteSettingsInfo, SiteSettingsPatch, AiEvent, AboutInfo, BreachReport, ReaderArticle, SyncCollectionOption, SyncStatus, ApiResult, Bookmark, BookmarkFolder, BrowsingDataSelection, Drive, HistoryVisit, Profile, SavedLogin, Settings, TokenStatus, UpdateStatus, VaultStatus } from '../../shared/types';
import { translateDom, tr, type Locale } from '../../shared/i18n';
import type { CrashEntry } from '../../shared/crash-report';

interface InternalBridge {
  invoke(channel: string, ...args: unknown[]): Promise<unknown>;
  onSettings(listener: (settings: Settings) => void): () => void;
  onBookmarks(listener: (list: Bookmark[]) => void): () => void;
  onUpdate(listener: (status: UpdateStatus) => void): () => void;
  onAi(listener: (event: AiEvent) => void): () => void;
  onSync(listener: (status: SyncStatus) => void): () => void;
}

declare global {
  interface Window {
    veloInternal?: InternalBridge;
  }
}

function bridge(): InternalBridge {
  if (!window.veloInternal) throw new Error(tr('Questa pagina funziona solo dentro Velo.'));
  return window.veloInternal;
}

const call = <T>(channel: string, ...args: unknown[]) => bridge().invoke(channel, ...args) as Promise<T>;

/** Typed access to the main process for internal pages. */
export const internal = {
  settings: () => call<Settings>(INTERNAL.settingsGet),
  update: (patch: Partial<Settings>) => call<Settings>(INTERNAL.settingsSet, patch),
  /** Language in use (chosen at start) and the one the system setting would give. */
  localeInfo: () => call<{ current: Locale; system: Locale }>(INTERNAL.localeInfo),
  /** Restarts Velo, reopening the tabs. */
  restart: () => call<void>(INTERNAL.restart),
  onSettings: (fn: (s: Settings) => void) => bridge().onSettings(fn),
  tokenStatus: () => call<TokenStatus>(INTERNAL.tokenStatus),
  setToken: (token: string) => call<ApiResult<Profile>>(INTERNAL.tokenSet, token),
  clearToken: () => call<void>(INTERNAL.tokenClear),
  drives: () => call<ApiResult<Drive[]>>(INTERNAL.drives),
  clearData: (selection: BrowsingDataSelection) => call<ApiResult<void>>(INTERNAL.clearData, selection),
  chooseDownloadDir: () => call<string | null>(INTERNAL.chooseDownloadDir),
  downloadDir: () => call<string>(INTERNAL.downloadDirInfo),
  about: () => call<AboutInfo>(INTERNAL.about),
  /** The move to Velo on Gecko: the file with the secrets it reads at its first start (src/main/gecko-handoff.ts). */
  geckoHandoff: {
    status: () => call<{ available: boolean; preparedAt: number | null; hasPrimary: boolean }>(INTERNAL.geckoHandoffStatus),
    write: (primary?: string) => call<ApiResult<{ logins: number }>>(INTERNAL.geckoHandoffWrite, primary),
    remove: () => call<void>(INTERNAL.geckoHandoffRemove),
  },
  httpsContinue: (url: string) => call<void>(INTERNAL.httpsContinue, url),
  threatContinue: (url: string) => call<void>(INTERNAL.threatContinue, url),
  reader: {
    article: (url: string) => call<ReaderArticle | null>(INTERNAL.readerArticle, url),
    prefs: (patch: Partial<Settings>) => call<Settings>(INTERNAL.readerPrefs, patch),
    exit: () => call<void>(INTERNAL.readerExit),
    askAi: (action: 'summary' | 'keypoints') => call<void>(INTERNAL.readerAskAi, action),
  },
  sync: {
    status: () => call<SyncStatus>(INTERNAL.syncStatus),
    probe: () => call<ApiResult<{ exists: boolean }>>(INTERNAL.syncProbe),
    enable: (passphrase: string, deviceName?: string) => call<ApiResult<void>>(INTERNAL.syncEnable, passphrase, deviceName),
    unlock: (passphrase: string) => call<ApiResult<void>>(INTERNAL.syncUnlock, passphrase),
    now: () => call<ApiResult<void>>(INTERNAL.syncNow),
    disable: () => call<ApiResult<void>>(INTERNAL.syncDisable),
    reset: () => call<ApiResult<void>>(INTERNAL.syncReset),
    options: (options: { deviceName?: string; collections?: Partial<Record<SyncCollectionOption, boolean>> }) => call<void>(INTERNAL.syncOptions, options),
    onChange: (fn: (s: SyncStatus) => void) => bridge().onSync(fn),
  },
  /** Ends the welcome page: opens `url` there, restarting first when the language changed. */
  welcomeFinish: (url: string, restart: boolean) => call<void>(INTERNAL.welcomeFinish, url, restart),
  crashes: {
    list: () => call<CrashEntry[]>(INTERNAL.crashList),
    clear: () => call<void>(INTERNAL.crashClear),
    /** Opens the GitHub issue, already filled in, for the user to read and send. */
    report: () => call<void>(INTERNAL.crashReport),
  },
  importer: {
    sources: () => call<ImportSourceInfo[]>(INTERNAL.importSources),
    run: (sourceId: string, kinds: ImportKindOption[]) => call<ApiResult<ImportReport>>(INTERNAL.importRun, sourceId, kinds),
  },
  profiles: {
    list: () => call<{ current: string; profiles: ProfileInfo[] }>(INTERNAL.profilesList),
    /** Creates a profile and opens it in a new Velo window. */
    create: (name: string, color: TagColor) => call<ProfileInfo>(INTERNAL.profileCreate, name, color),
    update: (id: string, patch: { name?: string; color?: TagColor }) => call<void>(INTERNAL.profileUpdate, id, patch),
    remove: (id: string) => call<ApiResult<void>>(INTERNAL.profileRemove, id),
    open: (id: string) => call<void>(INTERNAL.profileOpen, id),
  },
  shortcuts: {
    info: () => call<{ platform: string; commands: Array<{ id: string; label: string; group: string; keys: string; defaultKeys: string }> }>(INTERNAL.shortcutsInfo),
    capture: (on: boolean) => call<void>(INTERNAL.shortcutsCapture, on),
  },
  site: {
    info: (host: string) => call<SiteSettingsInfo | null>(INTERNAL.siteInfo, host),
    set: (host: string, patch: SiteSettingsPatch) => call<SiteSettingsInfo | null>(INTERNAL.siteSet, host, patch),
    clear: (host: string) => call<SiteSettingsInfo | null>(INTERNAL.siteClear, host),
    /** Hosts with something saved (permissions, zoom, exceptions). */
    list: () => call<Array<{ host: string; what: string[] }>>(INTERNAL.siteList),
  },
  drmStatus: () => call<{ supported: boolean; ready: boolean; version: string | null; status: string }>(INTERNAL.drmStatus),
  threatStatus: () => call<{ entries: number; loadedAt: number | null }>(INTERNAL.threatStatus),
  testNotification: () => call<boolean>(INTERNAL.testNotification),
  defaultBrowser: {
    status: () => call<boolean>(INTERNAL.defaultBrowserStatus),
    set: () => call<boolean>(INTERNAL.defaultBrowserSet),
  },
  updates: {
    status: () => call<UpdateStatus>(INTERNAL.updateStatus),
    check: () => call<UpdateStatus>(INTERNAL.updateCheck),
    download: () => call<void>(INTERNAL.updateDownload),
    install: () => call<void>(INTERNAL.updateInstall),
    openRelease: () => call<void>(INTERNAL.updateOpenRelease),
    onChange: (fn: (s: UpdateStatus) => void) => bridge().onUpdate(fn),
  },
  ai: {
    products: () => call<ApiResult<Array<{ id: number; name: string }>>>(INTERNAL.aiProducts),
    models: () => call<ApiResult<Array<{ name: string; description: string | null }>>>(INTERNAL.aiModels),
    test: () => call<ApiResult<string>>(INTERNAL.aiTest),
    /** Answer for the search page: returns the stream id, deltas arrive via onEvent. */
    searchAnswer: (query: string) => call<string>(INTERNAL.searchAi, query),
    cancel: (id: string) => call<void>(INTERNAL.aiCancel, id),
    onEvent: (fn: (e: AiEvent) => void) => bridge().onAi(fn),
  },
  passwordStatus: () => call<VaultStatus>(INTERNAL.pwStatus),
  passwords: {
    status: () => call<VaultStatus>(INTERNAL.pwStatus),
    unlock: (primary: string) => call<ApiResult<void>>(INTERNAL.pwUnlock, primary),
    lock: () => call<void>(INTERNAL.pwLock),
    list: () => call<ApiResult<SavedLogin[]>>(INTERNAL.pwList),
    never: () => call<ApiResult<string[]>>(INTERNAL.pwNever),
    add: (entry: { url: string; username: string; password: string }) => call<ApiResult<SavedLogin>>(INTERNAL.pwAdd, entry),
    update: (id: string, patch: { username?: string; password?: string; totp?: string | null }) => call<ApiResult<void>>(INTERNAL.pwUpdate, id, patch),
    /** Current two-factor codes, by login id. */
    totp: () => call<ApiResult<Record<string, { code: string; remaining: number }>>>(INTERNAL.pwTotp),
    remove: (id: string) => call<ApiResult<void>>(INTERNAL.pwRemove, id),
    removeNever: (origin: string) => call<ApiResult<void>>(INTERNAL.pwRemoveNever, origin),
    setPrimary: (next: string, current?: string) => call<ApiResult<void>>(INTERNAL.pwSetPrimary, next, current),
    removePrimary: (current: string) => call<ApiResult<void>>(INTERNAL.pwRemovePrimary, current),
    importCsv: (csv: string) => call<ApiResult<number>>(INTERNAL.pwImport, csv),
    exportCsv: (primary?: string) => call<ApiResult<string>>(INTERNAL.pwExport, primary),
    generate: () => call<string>(INTERNAL.pwGenerate),
    breaches: () => call<BreachReport>(INTERNAL.pwBreaches),
    checkBreaches: () => call<ApiResult<BreachReport>>(INTERNAL.pwBreachCheck),
  },
  autofill: {
    list: () => call<ApiResult<{ addresses: AutofillAddress[]; cards: AutofillCard[] }>>(INTERNAL.afList),
    saveAddress: (a: Partial<AutofillAddress>) => call<ApiResult<AutofillAddress>>(INTERNAL.afSaveAddress, a),
    saveCard: (c: Partial<AutofillCard>) => call<ApiResult<AutofillCard>>(INTERNAL.afSaveCard, c),
    removeAddress: (id: string) => call<ApiResult<void>>(INTERNAL.afRemoveAddress, id),
    removeCard: (id: string) => call<ApiResult<void>>(INTERNAL.afRemoveCard, id),
  },
  history: {
    search: (query: string, before?: number) => call<HistoryVisit[]>(INTERNAL.historySearch, query, before),
    remove: (ids: string[]) => call<void>(INTERNAL.historyRemove, ids),
    clearSince: (since: number) => call<void>(INTERNAL.historyClear, since),
  },
  bookmarks: {
    list: () => call<Bookmark[]>(INTERNAL.bookmarksList),
    add: (b: { title: string; url: string; folder: BookmarkFolder; path?: string[] }) => call<Bookmark>(INTERNAL.bookmarksAdd, b),
    update: (id: string, patch: { title?: string; url?: string; folder?: BookmarkFolder; path?: string[] }) => call<void>(INTERNAL.bookmarksUpdate, id, patch),
    renameFolder: (folder: BookmarkFolder, path: string[], name: string) => call<void>(INTERNAL.bookmarksRenameFolder, folder, path, name),
    removeFolder: (folder: BookmarkFolder, path: string[]) => call<number>(INTERNAL.bookmarksRemoveFolder, folder, path),
    remove: (id: string) => call<void>(INTERNAL.bookmarksRemove, id),
    shift: (id: string, direction: -1 | 1) => call<void>(INTERNAL.bookmarksShift, id, direction),
    import: (items: Array<{ title: string; url: string; folder: BookmarkFolder; path?: string[] }>) => call<number>(INTERNAL.bookmarksImport, items),
    onChange: (fn: (list: Bookmark[]) => void) => bridge().onBookmarks(fn),
  },
};

// The static text of every internal page, in the interface language.
translateDom(document.documentElement);
