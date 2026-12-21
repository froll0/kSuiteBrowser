import { readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AutofillAddress, AutofillCard, SavedLogin } from '../shared/types';

/**
 * The move to Velo on Gecko (the next Velo, built on Firefox's engine). At its first start it reads
 * this profile's settings, bookmarks and history by itself; the secrets protected by the system keychain
 * (the Infomaniak token, passwords, addresses and cards) it can't read, so this Velo writes them, when
 * asked, into gecko-handoff.json in the profile folder. Velo on Gecko deletes the file once it has read
 * it (gecko/src/browser/base/content/velo/velo-migrate.js); if the move doesn't happen, the file is
 * deleted here after a week.
 */
export const HANDOFF_FILE = 'gecko-handoff.json';
export const HANDOFF_MAX_AGE_MS = 7 * 24 * 3600 * 1000;

export interface GeckoHandoff {
  version: 1;
  createdAt: number;
  token: string | null;
  logins: SavedLogin[];
  addresses: AutofillAddress[];
  cards: AutofillCard[];
}

/** Writes the file, readable only by this user; returns its path. */
export function writeGeckoHandoff(profileDir: string, data: Omit<GeckoHandoff, 'version' | 'createdAt'>, now = Date.now()): string {
  const path = join(profileDir, HANDOFF_FILE);
  const content: GeckoHandoff = { version: 1, createdAt: now, ...data };
  writeFileSync(path, JSON.stringify(content), { encoding: 'utf8', mode: 0o600 });
  return path;
}

/** When the file was prepared, or null when there is none (or it is unreadable). */
export function geckoHandoffDate(profileDir: string): number | null {
  try {
    const { createdAt } = JSON.parse(readFileSync(join(profileDir, HANDOFF_FILE), 'utf8')) as Partial<GeckoHandoff>;
    return typeof createdAt === 'number' ? createdAt : statSync(join(profileDir, HANDOFF_FILE)).mtimeMs;
  } catch {
    return null;
  }
}

/** Deletes the file when it is older than a week (the move didn't happen): returns whether it did. */
export function removeStaleGeckoHandoff(profileDir: string, now = Date.now()): boolean {
  const date = geckoHandoffDate(profileDir);
  if (date === null || now - date < HANDOFF_MAX_AGE_MS) return false;
  rmSync(join(profileDir, HANDOFF_FILE), { force: true });
  return true;
}

export function removeGeckoHandoff(profileDir: string): void {
  rmSync(join(profileDir, HANDOFF_FILE), { force: true });
}
