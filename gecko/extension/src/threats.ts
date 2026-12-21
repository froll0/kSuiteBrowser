/**
 * Protection from phishing and malware in Velo on Gecko, in place of Firefox's Safe Browsing (which asks
 * Google): the Electron Velo's malware-filter lists, downloaded and checked here, so no address visited
 * leaves the computer. A page on the lists opens Velo's warning (blocked.html, src/pages/blocked), with
 * "continue anyway" for that site until the browser closes. Setting: threatProtection.
 */
import { THREAT_LISTS, THREAT_LISTS_MAX_AGE_MS, ThreatIndex, parseThreatList, type ThreatKind } from '../../../src/shared/threat-match';
import { getSettings } from './store';

let index = new ThreatIndex();
const bypass = new Set<string>();
let enabled = false;

/** Tests: lists given in the extension's localStorage ("veloEnv"), as the Electron Velo's VELO_THREAT_LISTS. */
function lists(): ReadonlyArray<{ kind: ThreatKind; urls: readonly string[] }> {
  try {
    const value = (JSON.parse(localStorage.getItem('veloEnv') ?? '{}') as { VELO_THREAT_LISTS?: string }).VELO_THREAT_LISTS;
    if (value) {
      return value.split(',').map((pair) => {
        const [kind, url] = pair.split('=');
        return { kind: kind === 'malware' ? 'malware' : 'phishing', urls: [url] } as const;
      });
    }
  } catch {
    // The usual lists.
  }
  return THREAT_LISTS;
}

/** A list from the cache while fresh, otherwise from the first mirror that answers (else the stale copy). */
async function listText(kind: ThreatKind, urls: readonly string[], fresh: boolean): Promise<string | null> {
  const key = `threats-${kind}`;
  const cached = (await browser.storage.local.get(key))[key] as { at: number; body: string } | undefined;
  if (cached && fresh && Date.now() - cached.at < THREAT_LISTS_MAX_AGE_MS) return cached.body;
  for (const url of urls) {
    try {
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) continue;
      const body = await res.text();
      if (body.length < 20) continue;
      await browser.storage.local.set({ [key]: { at: Date.now(), body } });
      return body;
    } catch {
      // The next mirror.
    }
  }
  return cached?.body ?? null;
}

async function load(useCache = true): Promise<void> {
  const next = new ThreatIndex();
  for (const list of lists()) {
    const text = await listText(list.kind, list.urls, useCache);
    if (text) next.add(list.kind, parseThreatList(text));
  }
  if (next.size > 0 || index.size === 0) index = next;
}

function blockedPage(url: string, kind: ThreatKind): string {
  return browser.runtime.getURL(`blocked.html?${new URLSearchParams({ url, kind })}`);
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return '';
  }
}

/** Follows the setting: turned on again (after the start), the lists are downloaded afresh. */
export async function applyThreatSetting(): Promise<void> {
  const was = enabled;
  enabled = (await getSettings()).threatProtection;
  if (enabled && (index.size === 0 || (!was && started))) await load(index.size === 0 && !started);
  started = true;
}
let started = false;

/** Starts the protection; the lists are refreshed twice a day. */
export function startThreatProtection(): void {
  browser.webRequest.onBeforeRequest.addListener(
    (details) => {
      if (!enabled || !/^https?:/i.test(details.url) || bypass.has(hostOf(details.url))) return {};
      const kind = index.match(details.url);
      if (!kind) return {};
      return details.type === 'main_frame' ? { redirectUrl: blockedPage(details.url, kind) } : { cancel: true };
    },
    { urls: ['http://*/*', 'https://*/*'], types: ['main_frame', 'sub_frame'] },
    ['blocking'],
  );
  // "Continue anyway" on the warning page: the site is let through until the browser closes.
  browser.runtime.onMessage.addListener((message: { velo?: string; url?: string }) => {
    if (message?.velo !== 'threat-continue' || !message.url) return undefined;
    bypass.add(hostOf(message.url));
    return Promise.resolve(true);
  });
  void applyThreatSetting().catch((err) => console.error('[Velo] liste anti-phishing:', err));
  setInterval(() => void load(false).catch(() => undefined), THREAT_LISTS_MAX_AGE_MS);
}
