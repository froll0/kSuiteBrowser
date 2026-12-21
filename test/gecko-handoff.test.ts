import { mkdtempSync, readFileSync, statSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { HANDOFF_FILE, HANDOFF_MAX_AGE_MS, geckoHandoffDate, removeGeckoHandoff, removeStaleGeckoHandoff, writeGeckoHandoff } from '../src/main/gecko-handoff';

const login = { id: 'l1', origin: 'https://example.com', username: 'giulia', password: 'segreta', createdAt: 1, updatedAt: 1, lastUsedAt: null, timesUsed: 1, totp: null };

describe('handoff to Velo on Gecko', () => {
  it('writes the secrets for this user only, with the date', () => {
    const dir = mkdtempSync(join(tmpdir(), 'velo-handoff-'));
    const path = writeGeckoHandoff(dir, { token: 't', logins: [login], addresses: [], cards: [] }, 1000);
    expect(path).toBe(join(dir, HANDOFF_FILE));
    expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual({ version: 1, createdAt: 1000, token: 't', logins: [login], addresses: [], cards: [] });
    if (process.platform !== 'win32') expect(statSync(path).mode & 0o777).toBe(0o600);
    expect(geckoHandoffDate(dir)).toBe(1000);
  });

  it('deletes a file left for more than a week, not a newer one', () => {
    const dir = mkdtempSync(join(tmpdir(), 'velo-handoff-'));
    writeGeckoHandoff(dir, { token: null, logins: [], addresses: [], cards: [] }, 0);
    expect(removeStaleGeckoHandoff(dir, HANDOFF_MAX_AGE_MS - 1)).toBe(false);
    expect(existsSync(join(dir, HANDOFF_FILE))).toBe(true);
    expect(removeStaleGeckoHandoff(dir, HANDOFF_MAX_AGE_MS)).toBe(true);
    expect(existsSync(join(dir, HANDOFF_FILE))).toBe(false);
    expect(removeStaleGeckoHandoff(dir)).toBe(false);
  });

  it('reads an unreadable file as none and removes it on request', () => {
    const dir = mkdtempSync(join(tmpdir(), 'velo-handoff-'));
    writeFileSync(join(dir, HANDOFF_FILE), 'not json');
    expect(geckoHandoffDate(dir)).toBeNull();
    removeGeckoHandoff(dir);
    expect(existsSync(join(dir, HANDOFF_FILE))).toBe(false);
  });
});
