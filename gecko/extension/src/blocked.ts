/**
 * The warning before a site on the phishing or malware lists (threats.ts): the Electron Velo's page
 * (src/pages/blocked). "Continue anyway" lets that site through until the browser closes.
 */
import './env';
import { INTERNAL } from '../../../src/shared/ipc';
import { followVeloLinks, installInternal } from './pages';

installInternal({
  [INTERNAL.threatContinue]: async (url: string) => {
    await browser.runtime.sendMessage({ velo: 'threat-continue', url });
    location.href = url;
  },
});
followVeloLinks();
(globalThis as { veloNewTab?: string }).veloNewTab = browser.runtime.getURL('newtab.html');

await import('../../../src/pages/blocked/blocked');
