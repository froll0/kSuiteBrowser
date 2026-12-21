/**
 * Velo's settings and Infomaniak token in Velo on Gecko: the extension's storage (the browser profile),
 * read and checked with the same schema as the Electron Velo (src/shared/settings-schema.ts).
 * The token is kept apart from the settings, which are safe to show or export.
 */
import { sanitizeSettings } from '../../../src/shared/settings-schema';
import type { Settings, TokenStatus } from '../../../src/shared/types';

export async function getSettings(): Promise<Settings> {
  const { settings } = await browser.storage.local.get('settings');
  return sanitizeSettings(settings ?? {});
}

export async function setSettings(patch: Partial<Settings>): Promise<Settings> {
  const next = sanitizeSettings({ ...(await getSettings()), ...patch });
  await browser.storage.local.set({ settings: next });
  return next;
}

export async function getToken(): Promise<string | null> {
  const { token } = await browser.storage.local.get('token');
  return typeof token === 'string' && token.trim() ? token.trim() : null;
}

export async function setToken(token: string | null): Promise<void> {
  if (token?.trim()) await browser.storage.local.set({ token: token.trim() });
  else await browser.storage.local.remove('token');
}

export async function tokenStatus(): Promise<TokenStatus> {
  // In the profile like Firefox's other data; a primary password does not cover it yet.
  return { configured: (await getToken()) !== null, encrypted: false, fromEnv: false };
}

/** Calls `fn` when the settings or the token change (in any Velo page). */
export function onStoreChange(fn: (what: { settings: boolean; token: boolean }) => void): void {
  browser.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    const what = { settings: 'settings' in changes, token: 'token' in changes };
    if (what.settings || what.token) fn(what);
  });
}
