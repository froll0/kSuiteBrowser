/** Content script of the strict level: hides the elements the filter lists name (see background.ts). */
import { injectCosmetics } from '@ghostery/adblocker-webextension-cosmetics';

injectCosmetics(window, true);
