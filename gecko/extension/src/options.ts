/**
 * Velo's settings in Velo on Gecko, first part: the Infomaniak account (API token) and the assistant.
 * The other settings of the Electron Velo come with the settings page of phase 3.
 */
import './env';
import { getProfile } from '../../../src/api/profile';
import { InfomaniakClient } from '../../../src/api/client';
import { applyTokens, isDark, tokens } from '../../../src/shared/appearance';
import { tr, translateDom } from '../../../src/shared/i18n';
import { getSettings, getToken, setSettings, setToken } from './store';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const token = $<HTMLInputElement>('token');
const status = $('status');
const ai = $<HTMLInputElement>('ai-enabled');

function say(kind: 'ok' | 'error' | 'info', text: string): void {
  status.className = `status ${kind}`;
  status.textContent = text;
}

async function load(): Promise<void> {
  const settings = await getSettings();
  const dark = isDark(settings.theme, matchMedia('(prefers-color-scheme: dark)').matches);
  applyTokens(document.documentElement, tokens(settings, dark), dark);
  const saved = await getToken();
  token.value = '';
  token.placeholder = saved ? tr('Token salvato (scrivine uno nuovo per sostituirlo)') : tr('Incolla qui il token API');
  $('remove').hidden = !saved;
  ai.checked = settings.aiEnabled;
  for (const r of document.querySelectorAll<HTMLInputElement>('input[name=tracking]')) r.checked = r.value === settings.trackingProtection;
}

$('account').addEventListener('submit', async (e) => {
  e.preventDefault();
  const value = token.value.trim();
  if (!value) return;
  say('info', tr('Verifica del token…'));
  try {
    const profile = await getProfile(new InfomaniakClient(value));
    await setToken(value);
    say('ok', tr('Collegato come {0}.', profile.displayName || profile.email));
    await load();
  } catch (err) {
    say('error', err instanceof Error ? err.message : String(err));
  }
});

$('remove').addEventListener('click', async () => {
  await setToken(null);
  say('info', tr('Token rimosso.'));
  await load();
});

ai.addEventListener('change', () => void setSettings({ aiEnabled: ai.checked }));
for (const r of document.querySelectorAll<HTMLInputElement>('input[name=tracking]')) {
  r.addEventListener('change', () => {
    if (r.checked) void setSettings({ trackingProtection: r.value as 'off' | 'standard' | 'strict' });
  });
}

translateDom(document.body);
await load();
