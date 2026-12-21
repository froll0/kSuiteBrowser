/**
 * Velo's background page: the Velo button of the dock opens and closes the panel in the sidebar, and
 * the ad and tracker blocking runs here with the Ghostery engine, at the level chosen in the settings
 * (as in the Electron Velo, src/main/blocker.ts): "standard" blocks ads and trackers; "strict" also hides
 * annoyances and cosmetic leftovers in the pages.
 */
import './env';
import { WebExtensionBlocker } from '@ghostery/adblocker-webextension';
import { tr } from '../../../src/shared/i18n';
import type { TrackingProtection } from '../../../src/shared/types';
import { applyPrivacy } from './privacy';
import { applyThreatSetting, startThreatProtection } from './threats';
import { getSettings, onStoreChange } from './store';

browser.browserAction.onClicked.addListener(() => void browser.sidebarAction.toggle());

// "v" and a space in the address bar: the unified search (search.html) with what follows.
browser.omnibox.setDefaultSuggestion({ description: tr('Cerca nei tuoi dati e sul web') });
browser.omnibox.onInputEntered.addListener((text, disposition) => {
  const url = browser.runtime.getURL(`search.html?q=${encodeURIComponent(text.trim())}`);
  if (disposition === 'currentTab') void browser.tabs.update({ url });
  else void browser.tabs.create({ url, active: disposition === 'newForegroundTab' });
});

/** Filter lists are downloaded again after a week. */
const MAX_CACHE_AGE_MS = 7 * 24 * 3600 * 1000;

let level: TrackingProtection = 'off';
let blocker: WebExtensionBlocker | null = null;
let cosmetics: { unregister(): Promise<void> } | null = null;
let applying: Promise<void> = Promise.resolve();

/** Tests only: a filter list given in the extension's localStorage ("veloEnv"), instead of Ghostery's. */
function testList(): string | null {
  try {
    return (JSON.parse(localStorage.getItem('veloEnv') ?? '{}') as { VELO_FILTER_LIST?: string }).VELO_FILTER_LIST ?? null;
  } catch {
    return null;
  }
}

async function engine(wanted: Exclude<TrackingProtection, 'off'>): Promise<WebExtensionBlocker> {
  const list = testList();
  if (list) return WebExtensionBlocker.parse(list, { loadCosmeticFilters: true });
  const key = `blocker-${wanted}`;
  const cached = (await browser.storage.local.get(key))[key] as { at: number; data: Uint8Array } | undefined;
  if (cached && Date.now() - cached.at < MAX_CACHE_AGE_MS) {
    try {
      return WebExtensionBlocker.deserialize(new Uint8Array(cached.data));
    } catch {
      // A cache from another version of the engine: download again.
    }
  }
  const fresh = wanted === 'strict' ? await WebExtensionBlocker.fromPrebuiltFull(fetch) : await WebExtensionBlocker.fromPrebuiltAdsAndTracking(fetch);
  await browser.storage.local.set({ [key]: { at: Date.now(), data: fresh.serialize() } });
  return fresh;
}

async function apply(): Promise<void> {
  const wanted = (await getSettings()).trackingProtection;
  if (wanted === level) return;
  blocker?.disableBlockingInBrowser(browser as never);
  blocker = null;
  await cosmetics?.unregister();
  cosmetics = null;
  level = wanted;
  if (wanted === 'off') return;
  let next: WebExtensionBlocker;
  try {
    next = await engine(wanted);
  } catch (err) {
    // No lists (offline, server down): nothing blocked until the level is chosen again or Velo restarts.
    level = 'off';
    throw err;
  }
  blocker = next;
  blocker.enableBlockingInBrowser(browser as never);
  // Element hiding and scriptlets in the pages: only at the strict level, as in the Electron Velo.
  if (wanted === 'strict') {
    cosmetics = await browser.contentScripts.register({
      matches: ['<all_urls>'],
      js: [{ file: 'cosmetics.js' }],
      runAt: 'document_start',
      allFrames: true,
      matchAboutBlank: true,
    });
  }
}

function reapply(): void {
  applying = applying.then(apply).catch((err) => console.error('[Velo] blocco pubblicità:', err));
}

onStoreChange(({ settings }) => {
  if (!settings) return;
  reapply();
  void getSettings().then(applyPrivacy);
  void applyThreatSetting().catch((err) => console.error('[Velo] liste anti-phishing:', err));
});
startThreatProtection();
void getSettings().then(applyPrivacy);
reapply();
