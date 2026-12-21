import { describe, expect, it } from 'vitest';
import { compareVersions, stableGeckoRelease } from '../src/shared/release';

const r = (tag_name: string, extra: { draft?: boolean; prerelease?: boolean } = {}) => ({ tag_name, draft: false, prerelease: false, html_url: `https://example.org/${tag_name}`, ...extra });

describe('Velo on Gecko in the releases', () => {
  it('finds the newest stable gecko-v release', () => {
    expect(stableGeckoRelease([r('v0.8.4'), r('gecko-v1.0.0'), r('gecko-v1.0.2'), r('gecko-v1.1.0', { prerelease: true })])).toEqual({ version: '1.0.2', url: 'https://example.org/gecko-v1.0.2' });
  });

  it('ignores previews, drafts and the Electron releases', () => {
    expect(stableGeckoRelease([r('v9.9.9'), r('gecko-v0.9.0', { prerelease: true }), r('gecko-v1.0.0', { draft: true }), r('gecko-test')])).toBeNull();
    expect(stableGeckoRelease([])).toBeNull();
  });

  it('compares versions by number', () => {
    expect(compareVersions('1.10.0', '1.9.9')).toBe(1);
    expect(compareVersions('1.0', '1.0.0')).toBe(0);
    expect(compareVersions('0.9.0', '1.0.0')).toBe(-1);
  });
});
