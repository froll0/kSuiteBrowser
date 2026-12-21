/**
 * Velo's privacy choices applied to Firefox through the privacy API (background page): third-party
 * cookies, the strict fingerprinting protection and WebRTC. HTTPS-only is on by default
 * (gecko/build/velo-prefs.js) and changed in Firefox's settings: the API cannot set it. The protections
 * Velo always keeps on (Global Privacy Control, link cleaning, Firefox's fingerprinting protection) are
 * default prefs too.
 */
import type { Settings } from '../../../src/shared/types';

const WEBRTC = { standard: 'default', public: 'default_public_interface_only', proxy: 'disable_non_proxied_udp' } as const;

export async function applyPrivacy(s: Settings): Promise<void> {
  const { network, websites } = browser.privacy;
  const results = await Promise.allSettled([
    // Firefox's default already keeps each site's cookies apart (total cookie protection).
    websites.cookieConfig.set({ value: { behavior: s.blockThirdPartyCookies ? 'reject_third_party' : 'reject_trackers_and_partition_foreign' } }),
    websites.resistFingerprinting.set({ value: s.fingerprintProtection === 'strict' }),
    network.webRTCIPHandlingPolicy.set({ value: WEBRTC[s.webRtcProtection] }),
  ]);
  for (const r of results) if (r.status === 'rejected') console.error('[Velo] privacy:', r.reason);
}
