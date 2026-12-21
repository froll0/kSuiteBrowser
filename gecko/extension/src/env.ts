/**
 * Runs before every other module of a Velo page (first import of each entry point): the language for
 * the shared translations (src/shared/i18n.ts reads globalThis.__veloLocale) and, for tests only, the
 * addresses of a mock Infomaniak server (src/api/client.ts reads globalThis.veloEnv), kept in the
 * extension's localStorage under "veloEnv".
 */
import { pickLocale } from '../../../src/shared/i18n';

const g = globalThis as { __veloLocale?: string; veloEnv?: Record<string, string> };
g.__veloLocale = pickLocale(navigator.language);
try {
  const raw = localStorage.getItem('veloEnv');
  if (raw) g.veloEnv = JSON.parse(raw) as Record<string, string>;
} catch {
  // No storage (private window without it): the real servers.
}
