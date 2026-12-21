export const REPOSITORY = { owner: 'froll0', repo: 'kSuiteBrowser' } as const;

export const RELEASES_URL = `https://github.com/${REPOSITORY.owner}/${REPOSITORY.repo}/releases`;

export function releaseUrl(version: string): string {
  return `${RELEASES_URL}/tag/v${version.replace(/^v/, '')}`;
}

/** Which kind of update a build supports. */
export function updateMode(opts: { packaged: boolean; platform: string; appImage: boolean }): 'auto' | 'notify' | 'disabled' {
  if (!opts.packaged) return 'disabled';
  // macOS installs updates only for apps signed with an Apple Developer ID; Linux only for AppImage.
  if (opts.platform === 'darwin') return 'notify';
  if (opts.platform === 'linux' && !opts.appImage) return 'notify';
  return 'auto';
}

/** A release as GitHub's API lists it. */
export interface GithubRelease {
  tag_name: string;
  draft: boolean;
  prerelease: boolean;
  html_url: string;
}

/**
 * The newest stable release of Velo on Gecko (tag gecko-vX.Y.Z, neither draft nor pre-release), or null.
 * Once there is one, the Electron Velo announces it and stops looking for updates of its own: GitHub's
 * latest release is then Velo on Gecko's, which electron-updater can't read.
 */
export function stableGeckoRelease(releases: readonly GithubRelease[]): { version: string; url: string } | null {
  let best: { version: string; url: string } | null = null;
  for (const r of releases) {
    const version = /^gecko-v(\d+(?:\.\d+)*)$/.exec(r?.tag_name ?? '')?.[1];
    if (!version || r.draft || r.prerelease) continue;
    if (!best || compareVersions(version, best.version) > 0) best = { version, url: r.html_url };
  }
  return best;
}

/** -1, 0 or 1 for dotted numeric versions. */
export function compareVersions(a: string, b: string): number {
  const x = a.split('.').map(Number);
  const y = b.split('.').map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] || 0) - (y[i] || 0);
    if (d) return Math.sign(d);
  }
  return 0;
}
