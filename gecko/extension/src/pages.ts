/**
 * What Velo's pages taken from the Electron Velo (src/pages: new tab, unified search) need in Velo on
 * Gecko: window.veloInternal answering their channels, their velo: addresses turned into the
 * extension's pages, and the panel in the sidebar opened on a section.
 */
import type { AiEvent, Settings } from '../../../src/shared/types';
import { getSettings, onStoreChange } from './store';

/** velo://settings/#account → settings.html#account; the internal pages Velo on Gecko has. */
export function veloUrl(url: string): string {
  const m = /^velo:\/\/(newtab|settings|search)\/?(.*)$/.exec(url);
  return m ? browser.runtime.getURL(`${m[1]}.html${m[2]}`) : url;
}

/** Keeps the page's links to velo: addresses pointing to the extension's pages. */
export function followVeloLinks(): void {
  const fix = (root: ParentNode) => {
    for (const a of root.querySelectorAll<HTMLAnchorElement>('a[href^="velo:"]')) a.href = veloUrl(a.getAttribute('href')!);
  };
  new MutationObserver(() => fix(document)).observe(document.documentElement, { childList: true, subtree: true });
  fix(document);
}

/** Opens Velo's panel in the sidebar with these parameters. Call it while the click still counts. */
export function openPanel(params: Record<string, string>): void {
  void browser.sidebarAction.setPanel({ panel: browser.runtime.getURL(`panel.html?${new URLSearchParams(params)}`) });
  void browser.sidebarAction.open();
}

type Handler = (...args: never[]) => unknown;

/** Installs window.veloInternal: each channel answered by its handler, the AI answers from `ai`. */
export function installInternal(handlers: Record<string, Handler>, ai?: { on(fn: (e: AiEvent) => void): () => void }): void {
  const settingsListeners = new Set<(s: Settings) => void>();
  onStoreChange(() => void getSettings().then((s) => settingsListeners.forEach((fn) => fn(s))));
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
    onAi: ai ? ai.on : none,
    onBookmarks: none,
    onUpdate: none,
    onSync: none,
  };
}
