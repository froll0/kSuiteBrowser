/**
 * The Velo panel in Firefox's sidebar: the Electron Velo's cloud panel (src/renderer/panel.ts) with
 * its home, assistant, kDrive, Mail, agenda and downloads, on the extension's bridge.
 */
import './env';
import { currentTab } from './bridge';
import { applyTokens, isDark, tokens } from '../../../src/shared/appearance';
import { translateDom } from '../../../src/shared/i18n';
import { h } from '../../../src/renderer/dom';
import { icon } from '../../../src/renderer/icons';
import { Panel } from '../../../src/renderer/panel';
import { getSettings, onStoreChange } from './store';

const $ = (id: string) => document.getElementById(id) as HTMLElement;
const systemDark = matchMedia('(prefers-color-scheme: dark)');

async function applyAppearance(): Promise<void> {
  const settings = await getSettings();
  const dark = isDark(settings.theme, systemDark.matches);
  applyTokens(document.documentElement, tokens(settings, dark), dark);
}

const TOAST_ICONS = { info: 'info', success: 'check', error: 'alert' } as const;
let toastTimer: ReturnType<typeof setTimeout> | undefined;
function toast(kind: 'info' | 'success' | 'error', message: string): void {
  const el = $('toast');
  el.hidden = false;
  el.className = `toast-${kind}`;
  el.replaceChildren(icon(TOAST_ICONS[kind], 16), h('span', {}, message));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), kind === 'error' ? 8000 : 3500);
}

translateDom(document.body);
await applyAppearance();
systemDark.addEventListener('change', () => void applyAppearance());

const panel = new Panel($('panel-tabs'), $('panel-body'), toast, (count) => {
  // Unread mail on the Velo button of the dock.
  void browser.browserAction.setBadgeText({ text: count ? String(Math.min(count, 99)) : '' });
}, currentTab);

// In a narrow sidebar the sections show only their icons (sidebar.css): their names as tooltips.
new MutationObserver(() => {
  for (const b of $('panel-tabs').querySelectorAll('button')) b.title ||= b.textContent ?? '';
}).observe($('panel-tabs'), { childList: true });

onStoreChange(({ settings, token }) => {
  if (settings) void applyAppearance();
  if (token || settings) void panel.render();
});

// Opened on a section (from the new tab page or the unified search): once, then the sidebar goes back
// to the plain panel, so the dock's button opens the home again.
const params = new URLSearchParams(location.search);
if (params.size) void browser.sidebarAction.setPanel({ panel: null });
const view = params.get('view');
const to = params.get('to');
if (to !== null) panel.compose({ to, subject: '', body: '' });
else await panel.show(view === 'assistant' || view === 'drive' || view === 'mail' || view === 'calendar' || view === 'downloads' ? view : 'home');
