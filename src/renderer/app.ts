import { folderEntries } from '../shared/bookmark-folders';
import { applyTokens, isDark, SIDE_TABS_RANGE, tokens, TOOLBAR_ITEMS, type ToolbarItem } from '../shared/appearance';
import { INFOMANIAK_APPS } from '../shared/infomaniak-apps';
import { faviconUrl } from '../shared/top-sites';
import { inlineCompletion } from '../shared/suggest';
import type { Bookmark, Settings, Suggestion, TabLayout, TabState, TagColor } from '../shared/types';
import { TAG_COLOR_INFO } from '../shared/settings-schema';
import { ks } from './bridge';
import { h } from './dom';
import { hydrateIcons, icon, logoMark, type IconName } from './icons';
import { Panel } from './panel';
import { tr, translateDom } from '../shared/i18n';

translateDom(document.documentElement);

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const root = document.documentElement;
const query = new URLSearchParams(location.search);
const isPrivateWindow = query.has('private');

// The window passes its look along, so the very first paint already has the user's colours.
try {
  const look = JSON.parse(query.get('look') ?? 'null') as { dark: boolean; vars: Record<string, string> } | null;
  if (look) applyTokens(root, look.vars, look.dark);
} catch {
  /* defaults from the stylesheet */
}

const tabstrip = $('tabstrip');
const sideList = $('sidetabs-list');
const toolbar = $('toolbar');
const omnibox = $<HTMLInputElement>('omnibox');
const content = $('content');
const sidebarApps = $('sidebar-apps');
const siteInfo = $<HTMLButtonElement>('site-info');
const toastEl = $('toast');
const starBtn = $<HTMLButtonElement>('btn-star');
const readerBtn = $<HTMLButtonElement>('btn-reader');
const zoomBtn = $<HTMLButtonElement>('btn-zoom');
const bookmarkItems = $('bookmarks-items');
const findbar = $('findbar');
const findInput = $<HTMLInputElement>('find-input');
const findCount = $('find-count');
const findCase = $<HTMLInputElement>('find-case');

hydrateIcons();

// ---------- Window buttons (Linux: drawn by Velo, so they hide with the auto-hiding bar) ----------

const winMax = $<HTMLButtonElement>('win-max');
$('win-min').append(icon('minus', 16));
$('win-close').append(icon('close', 16));
function renderWindowState(state: { maximized: boolean; fullscreen: boolean }): void {
  const restore = state.maximized || state.fullscreen;
  winMax.replaceChildren(icon(restore ? 'copy' : 'stop', 13));
  winMax.title = restore ? tr('Ripristina') : tr('Ingrandisci');
  winMax.setAttribute('aria-label', winMax.title);
}
renderWindowState({ maximized: false, fullscreen: false });
$('win-min').addEventListener('click', () => void ks.windowControl('minimize'));
winMax.addEventListener('click', () => void ks.windowControl('maximize'));
$('win-close').addEventListener('click', () => void ks.windowControl('close'));
$('topbar').addEventListener('dblclick', (e) => {
  if (document.body.classList.contains('platform-linux') && e.target === e.currentTarget) void ks.windowControl('maximize');
});
ks.events.onWindowState(renderWindowState);

// ---------- Toolbar buttons ----------
// Created once; the settings decide which ones are shown, in which group and in which order.

const SHORTCUTS: Partial<Record<ToolbarItem, string>> = {
  back: 'Alt+←', forward: 'Alt+→', reload: 'Ctrl+R', newTab: 'Ctrl+T', tabSearch: 'Ctrl+Shift+A', history: 'Ctrl+H', panel: 'Ctrl+Shift+K',
};

function toolButton(item: ToolbarItem): HTMLButtonElement {
  const def = TOOLBAR_ITEMS[item];
  const title = SHORTCUTS[item] ? `${def.label} (${SHORTCUTS[item]})` : def.label;
  const button = h('button', { id: `btn-${item}`, class: 'icon-btn', title, 'aria-label': def.label, 'data-item': item });
  button.append(icon(def.icon, 18));
  button.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    e.stopPropagation();
    void ks.toolbarMenu(item);
  });
  return button;
}

const buttons = Object.fromEntries((Object.keys(TOOLBAR_ITEMS) as ToolbarItem[]).map((id) => [id, toolButton(id)])) as Record<ToolbarItem, HTMLButtonElement>;
const backBtn = buttons.back;
const forwardBtn = buttons.forward;
const reloadBtn = buttons.reload;
const shieldBtn = buttons.shield;
const mediaBtn = buttons.media;
const downloadsBtn = buttons.downloads;
shieldBtn.classList.add('shield');
shieldBtn.append(h('span', { class: 'count' }));
downloadsBtn.append(h('span', { class: 'dot', hidden: true }));
mediaBtn.hidden = true;
toolbar.addEventListener('contextmenu', (e) => {
  if ((e.target as HTMLElement).closest('form')) return;
  e.preventDefault();
  void ks.toolbarMenu(null);
});

/** Buttons that need the optional Infomaniak account. */
const CLOUD_ITEMS: ToolbarItem[] = ['panel', 'ai'];

function placeToolbar(settings: Settings): void {
  const place = (id: ToolbarItem) => buttons[id];
  const shown = (id: ToolbarItem) => tokenConfigured || !CLOUD_ITEMS.includes(id);
  $('tb-start').replaceChildren(...settings.toolbarStart.filter(shown).map(place));
  $('tb-end').replaceChildren(...settings.toolbarEnd.filter(shown).map(place));
}

let tabs: TabState[] = [];
let layout: TabLayout = { groups: [], workspace: 'default' };
let profileName: string | null = null;
/** Tabs of the workspace shown (the others stay open but out of the strip). */
const shownTabs = () => tabs.filter((t) => t.workspace === layout.workspace);
const tagColor = (c: TagColor) => TAG_COLOR_INFO[c][root.style.colorScheme === 'dark' ? 'dark' : 'light'];
let unread: number | null = null;
let currentSettings: Settings | null = null;
let bookmarks: Bookmark[] = [];
let lastActiveId: number | null = null;

const activeTab = () => tabs.find((t) => t.active);

// ---------- Toasts ----------

let toastTimer: number | undefined;
const TOAST_ICONS: Record<'info' | 'success' | 'error', IconName> = { info: 'info', success: 'check', error: 'alert' };
/**
 * Shown by the main process at the bottom of the page (where it covers no button); #toast keeps the
 * text for screen readers only.
 */
function toast(kind: 'info' | 'success' | 'error', message: string): void {
  toastEl.hidden = false;
  toastEl.className = `toast-${kind}`;
  toastEl.replaceChildren(icon(TOAST_ICONS[kind], 16), h('span', {}, message));
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (toastEl.hidden = true), kind === 'error' ? 8000 : 4000);
  void ks.showToast(kind, message);
}

// ---------- Panel ----------

const panel = new Panel($('panel-tabs'), $('panel-body'), toast, (count) => {
  unread = count;
  renderSidebar();
}, () => activeTab());

async function setPanelOpen(open: boolean): Promise<void> {
  document.body.classList.toggle('panel-open', open);
  await ks.settings.set({ panelOpen: open });
  if (open) void panel.render();
  syncBounds();
}

const togglePanel = () => void setPanelOpen(!document.body.classList.contains('panel-open'));

// The main process checks the inbox every few minutes, even with the panel closed.
ks.events.onUnread((count) => {
  unread = count;
  renderSidebar();
});

// ---------- Tabs ----------

const TAB_MIME = 'application/x-velo-tab';
let windowId = 0;

function placeholderIcon(): HTMLElement {
  const span = h('span', { class: 'favicon placeholder' });
  span.append(icon('globe', 16));
  return span;
}

function tabIcon(t: TabState): Element {
  if (t.loading) return h('span', { class: 'spinner', role: 'progressbar', 'aria-label': tr('Caricamento') });
  if (t.url.startsWith('velo://')) {
    const span = h('span', { class: 'favicon internal' });
    span.append(logoMark(16));
    return span;
  }
  const src = t.favicon ?? (/^https?:/i.test(t.url) ? faviconUrl(t.url) : null);
  if (!src) return placeholderIcon();
  const img = h('img', { class: 'favicon', src, alt: '' });
  img.addEventListener('error', () => {
    if (/^https?:/i.test(t.url) && img.src !== faviconUrl(t.url)) img.src = faviconUrl(t.url);
    else img.replaceWith(placeholderIcon());
  });
  return img;
}

function iconButton(name: IconName, attrs: Record<string, string | EventListener>, size = 14): HTMLButtonElement {
  const button = h('button', attrs);
  button.append(icon(name, size));
  return button;
}

const vertical = () => document.body.classList.contains('layout-side');
/** Where the tabs are drawn: the strip above the page, or the column beside it. */
const tabsHost = () => (vertical() ? sideList : tabstrip);

/** Insertion index for a drop: before the first tab whose middle is past the pointer. */
function dropIndex(e: MouseEvent): number {
  const els = [...tabsHost().querySelectorAll<HTMLElement>('.tab')];
  const i = els.findIndex((el) => {
    const r = el.getBoundingClientRect();
    return vertical() ? e.clientY < r.top + r.height / 2 : e.clientX < r.left + r.width / 2;
  });
  return i === -1 ? els.length : i;
}

/** Position in the window's whole tab list for a drop before the `visual`-th tab drawn in the strip. */
function fullIndex(visual: number): number {
  const els = [...tabsHost().querySelectorAll<HTMLElement>('.tab')];
  const before = els[visual];
  if (before) return tabs.findIndex((t) => String(t.id) === before.dataset.id);
  const last = els[els.length - 1];
  return last ? tabs.findIndex((t) => String(t.id) === last.dataset.id) + 1 : tabs.length;
}

function clearDropMarks(): void {
  for (const el of document.querySelectorAll('.drop-before, .drop-after')) el.classList.remove('drop-before', 'drop-after');
}

// ---------- Tab hover card ----------

let hoverTimer: number | undefined;
let hoverShown = false;

/** Shows the card after a short rest on a tab; moving to the next tab while it's up updates it at once. */
function hoverTab(id: number, el: HTMLElement): void {
  window.clearTimeout(hoverTimer);
  hoverTimer = window.setTimeout(() => {
    const r = el.getBoundingClientRect();
    if (!el.isConnected || el.classList.contains('dragging')) return;
    hoverShown = true;
    void ks.tabs.hover(id, { x: r.left, y: r.top, width: r.width, height: r.height });
  }, hoverShown ? 0 : 650);
}

function unhoverTab(): void {
  window.clearTimeout(hoverTimer);
  hoverTimer = window.setTimeout(hideHoverCard, 100);
}

function hideHoverCard(): void {
  window.clearTimeout(hoverTimer);
  if (!hoverShown) return;
  hoverShown = false;
  void ks.tabs.hover(null);
}

window.addEventListener('blur', hideHoverCard);

/** What a screen reader says for a tab: title and state. */
function tabLabel(t: TabState): string {
  const parts = [t.title || t.url];
  if (t.pinned) parts.push(tr('fissata'));
  if (t.audible) parts.push(t.muted ? tr('audio disattivato') : tr('riproduce audio'));
  else if (t.muted) parts.push(tr('audio disattivato'));
  if (t.sleeping) parts.push(tr('in pausa'));
  if (t.loading) parts.push(tr('caricamento'));
  const group = t.groupId ? layout.groups.find((g) => g.id === t.groupId) : undefined;
  if (group) parts.push(tr('gruppo {0}', group.name || tr(TAG_COLOR_INFO[group.color].name).toLowerCase()));
  const container = t.container ? currentSettings?.containers.find((c) => c.id === t.container) : undefined;
  if (container) parts.push(tr('contenitore {0}', tr(container.name)));
  return parts.join(', ');
}

/** Tab to focus after the strip is drawn again (keyboard in the strip). */
let refocusTab: number | null = null;

/** Tabs already drawn: only new ones get the opening animation. */
let drawnTabs = new Set<number>();

/** Closes a tab after its closing animation (at once with reduced motion). */
function closeTab(id: number, el: HTMLElement | null): void {
  if (!el || reducedMotion()) return void ks.tabs.close(id);
  el.classList.add('closing');
  window.setTimeout(() => void ks.tabs.close(id), 130);
}

/** Label of a group in the strip: its name, or a coloured dot. Click: fold; double click: rename. */
function groupChip(groupId: string, count: number): HTMLElement {
  const g = layout.groups.find((x) => x.id === groupId)!;
  const label = g.name || tr('Gruppo {0}', tr(TAG_COLOR_INFO[g.color].name).toLowerCase());
  const chip = h('button', {
    class: `group-chip${g.name ? '' : ' unnamed'}${g.collapsed ? ' collapsed' : ''}`,
    'data-group': g.id,
    title: g.collapsed ? tr('{0} — {1} schede compresse: clic per espandere', label, count) : tr('{0} — clic per comprimere, doppio clic per rinominare', label),
    'aria-label': label,
    'aria-expanded': String(!g.collapsed),
  }, h('span', { class: 'label' }, g.name), g.collapsed ? h('span', { class: 'count' }, String(count)) : null);
  // A group label sits among the tabs: exposed as a tab that folds the group (as in Chrome).
  chip.setAttribute('role', 'tab');
  chip.setAttribute('aria-selected', 'false');
  chip.tabIndex = -1;
  chip.style.setProperty('--group-color', tagColor(g.color));
  chip.addEventListener('click', () => void ks.tabs.groupUpdate(g.id, { collapsed: !g.collapsed }));
  chip.addEventListener('dblclick', (e) => {
    e.preventDefault();
    renameGroup(g.id);
  });
  chip.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    void ks.tabs.groupMenu(g.id);
  });
  return chip;
}

/** Inline name field on a group's label. */
function renameGroup(groupId: string): void {
  const chip = tabsHost().querySelector<HTMLElement>(`.group-chip[data-group="${CSS.escape(groupId)}"]`);
  const g = layout.groups.find((x) => x.id === groupId);
  if (!chip || !g) return;
  const input = h('input', { class: 'group-name', type: 'text', value: g.name, placeholder: tr('Nome del gruppo'), 'aria-label': tr('Nome del gruppo'), maxlength: '40' });
  input.style.setProperty('--group-color', tagColor(g.color));
  let done = false;
  const save = (keep: boolean) => {
    if (done) return;
    done = true;
    if (keep) void ks.tabs.groupUpdate(groupId, { name: input.value });
    else renderTabs();
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') save(true);
    else if (e.key === 'Escape') save(false);
  });
  input.addEventListener('blur', () => save(true));
  chip.replaceWith(input);
  input.focus();
  input.select();
}

/** Button with the current workspace, when there are several. */
function workspaceButton(): HTMLElement | null {
  const spaces = currentSettings?.workspaces ?? [];
  if (isPrivateWindow || spaces.length < 2) return null;
  const ws = spaces.find((x) => x.id === layout.workspace) ?? spaces[0];
  const button = h('button', {
    class: 'workspace-btn',
    title: tr('Spazio di lavoro: {0} (Ctrl+Alt+← →)', tr(ws.name)),
    'aria-label': tr('Spazio di lavoro: {0}', tr(ws.name)),
  }, h('span', { class: 'ws-dot' }, tr(ws.name).slice(0, 1).toUpperCase()), h('span', { class: 'ws-name' }, tr(ws.name)));
  button.style.setProperty('--ws-color', tagColor(ws.color));
  button.addEventListener('click', () => void ks.tabs.workspaceMenu(anchorOf(button)));
  return button;
}

function renderTabs(): void {
  const firstDraw = drawnTabs.size === 0;
  // The strip is drawn again on every change: the keyboard focus stays on the same tab (or group label).
  const focused = document.activeElement instanceof HTMLElement && tabsHost().contains(document.activeElement) ? document.activeElement : null;
  if (focused?.classList.contains('tab') && refocusTab === null) refocusTab = Number(focused.dataset.id);
  const focusedGroup = focused?.classList.contains('group-chip') ? focused.dataset.group : undefined;
  const visible = shownTabs();
  const groupOf = (id: string | null) => (id ? layout.groups.find((g) => g.id === id) : undefined);
  const els = visible.map((t) => {
      const audio = t.audible || t.muted
        ? iconButton(t.muted ? 'volumeOff' : 'volume', {
            class: 'tab-audio',
            title: t.muted ? tr('Riattiva audio') : tr('Disattiva audio'),
            'aria-label': t.muted ? tr('Riattiva audio della scheda') : tr('Disattiva audio della scheda'),
            onclick: (e: Event) => { e.stopPropagation(); void ks.tabs.mute(t.id); },
          })
        : null;
      const el = h(
        'div',
        {
          class: `tab${t.active ? ' active' : ''}${t.loading ? ' loading' : ''}${t.pinned ? ' pinned' : ''}${t.sleeping ? ' sleeping' : ''}`,
          role: 'tab',
          'aria-selected': String(t.active),
          // Roving focus: only the active tab is in the Tab order; the arrows move between tabs.
          tabindex: t.active ? '0' : '-1',
          'aria-label': tabLabel(t),
          title: `${t.title}\n${t.url}${t.sleeping ? tr('\nIn pausa per risparmiare memoria: si ricarica quando la apri') : ''}`,
          draggable: 'true',
          'data-id': String(t.id),
        },
        tabIcon(t),
        t.pinned ? null : h('span', { class: 'tab-title' }, t.title),
        audio,
        t.pinned ? null : iconButton('close', { class: 'tab-close', title: tr('Chiudi scheda (Ctrl+W)'), 'aria-label': tr('Chiudi scheda'), onclick: (e: Event) => { e.stopPropagation(); closeTab(t.id, (e.currentTarget as HTMLElement).closest('.tab')); } }),
      );
      if (!firstDraw && !drawnTabs.has(t.id)) el.classList.add('entering');
      const group = groupOf(t.groupId);
      if (group) {
        el.classList.add('in-group');
        el.dataset.group = group.id;
        el.style.setProperty('--group-color', tagColor(group.color));
        if (group.collapsed && !t.active) el.classList.add('folded');
      }
      const container = t.container ? currentSettings?.containers.find((c) => c.id === t.container) : undefined;
      if (container) {
        el.classList.add('in-container');
        el.style.setProperty('--container-color', tagColor(container.color));
        el.title = `${el.title}\n${tr('Contenitore: {0}', tr(container.name))}`;
        el.append(h('span', { class: 'container-bar', 'aria-hidden': 'true' }));
      }
      el.addEventListener('click', () => void ks.tabs.activate(t.id));
      el.addEventListener('mouseenter', () => hoverTab(t.id, el));
      el.addEventListener('mouseleave', unhoverTab);
      el.addEventListener('mousedown', hideHoverCard);
      el.addEventListener('auxclick', (e) => {
        if ((e as MouseEvent).button === 1) closeTab(t.id, el);
      });
      el.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        void ks.tabs.menu(t.id);
      });
      el.addEventListener('dragstart', (e) => {
        e.dataTransfer!.effectAllowed = 'move';
        e.dataTransfer!.setData(TAB_MIME, JSON.stringify({ windowId, tabId: t.id }));
        e.dataTransfer!.setData('text/uri-list', t.url);
        e.dataTransfer!.setData('text/plain', t.url);
        el.classList.add('dragging');
      });
      el.addEventListener('dragend', (e) => {
        el.classList.remove('dragging');
        clearDropMarks();
        const dropped = e.dataTransfer!.dropEffect !== 'none';
        if (dropped) return;
        // Released away from the tabs: move the tab to a new window there.
        const strip = tabsHost().getBoundingClientRect();
        const outside = vertical()
          ? e.clientX < strip.left - 40 || e.clientX > strip.right + 40 || e.clientY < 0 || e.clientY > window.innerHeight
          : e.clientY < strip.top - 40 || e.clientY > strip.bottom + 40 || e.clientX < 0 || e.clientX > window.innerWidth;
        if (outside && tabs.length > 1) void ks.tabs.detach(t.id, e.screenX, e.screenY);
      });
      return el;
    });
  // A label before the first tab of each group.
  const withChips: HTMLElement[] = [];
  els.forEach((el, i) => {
    const id = el.dataset.group;
    if (id && els[i - 1]?.dataset.group !== id) withChips.push(groupChip(id, visible.filter((t) => t.groupId === id).length));
    if (!el.classList.contains('folded')) withChips.push(el);
  });
  const workspace = workspaceButton();
  if (vertical()) {
    // Pinned tabs as a grid of icons on top, then the list, then "new tab".
    const newRow = h('button', { class: 'new-tab-row', title: tr('Nuova scheda (Ctrl+T)'), onclick: () => void ks.tabs.create() }, h('span', {}, tr('Nuova scheda')));
    newRow.prepend(icon('plus', 16));
    tabstrip.replaceChildren();
    $('ws-slot').replaceChildren();
    $('newtab-slot').replaceChildren();
    $('side-ws-slot').replaceChildren(...(workspace ? [workspace] : []));
    sideList.replaceChildren(
      h('div', { class: 'pinned-grid', role: 'none' }, ...els.filter((el) => el.classList.contains('pinned'))),
      ...withChips.filter((el) => !el.classList.contains('pinned')),
    );
    $('side-new-slot').replaceChildren(newRow);
  } else {
    sideList.replaceChildren();
    $('side-ws-slot').replaceChildren();
    $('side-new-slot').replaceChildren();
    $('ws-slot').replaceChildren(...(workspace ? [workspace] : []));
    tabstrip.replaceChildren(...withChips);
    // The tabs measure themselves against their own width (container queries), so the strip can't
    // size itself from them: it asks for the room they would like, and shrinks when there is less.
    const wanted = withChips.reduce((w, el) => w + (el.classList.contains('pinned') ? 40 : el.classList.contains('tab') ? 204 : 120), 0);
    tabstrip.style.flexBasis = `${wanted}px`;
    $('newtab-slot').replaceChildren(newTabButton());
  }
  drawnTabs = new Set(tabs.map((t) => t.id));
  if (focusedGroup) tabsHost().querySelector<HTMLElement>(`.group-chip[data-group="${CSS.escape(focusedGroup)}"]`)?.focus();
  if (refocusTab !== null) {
    const el = tabsHost().querySelector<HTMLElement>(`.tab[data-id="${refocusTab}"]`);
    refocusTab = null;
    if (el) {
      for (const x of tabsHost().querySelectorAll<HTMLElement>('.tab')) x.tabIndex = -1;
      el.tabIndex = 0;
      el.focus();
    }
  }
  tabsHost().querySelector('.tab.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

/** "+" opens a tab; a right click offers the containers. */
function newTabButton(): HTMLButtonElement {
  const button = iconButton('plus', { class: 'icon-btn small new-tab', title: tr('Nuova scheda (Ctrl+T) — clic destro per un contenitore'), 'aria-label': tr('Nuova scheda'), onclick: () => void ks.tabs.create() }, 18);
  button.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    if (!isPrivateWindow) void ks.tabs.containerMenu(anchorOf(button));
  });
  return button;
}

// ---------- Keyboard in the tab strip ----------
// ←/→ (↑/↓ with side tabs) move between tabs and group labels, Home/End to the ends, Enter or Space
// shows the tab, Delete closes it, the context menu key (or Shift+F10) opens its menu.

for (const host of [tabstrip, sideList]) {
  host.addEventListener('keydown', (e) => {
    const target = e.target as HTMLElement;
    const item = target.closest<HTMLElement>('.tab, .group-chip');
    if (!item || target.tagName === 'INPUT') return;
    const items = [...host.querySelectorAll<HTMLElement>('.tab, .group-chip')];
    const at = items.indexOf(item);
    const prev = vertical() ? 'ArrowUp' : 'ArrowLeft';
    const next = vertical() ? 'ArrowDown' : 'ArrowRight';
    const go = (el: HTMLElement | undefined) => {
      if (!el) return;
      e.preventDefault();
      for (const x of items) if (x.classList.contains('tab')) x.tabIndex = -1;
      el.tabIndex = 0;
      el.focus();
      el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    };
    const id = Number(item.dataset.id);
    if (e.key === next) go(items[at + 1] ?? items[0]);
    else if (e.key === prev) go(items[at - 1] ?? items[items.length - 1]);
    else if (e.key === 'Home') go(items[0]);
    else if (e.key === 'End') go(items[items.length - 1]);
    else if (item.classList.contains('tab') && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      void ks.tabs.activate(id);
    } else if (item.classList.contains('tab') && e.key === 'Delete') {
      e.preventDefault();
      // Keep the keyboard in the strip: the neighbour takes the focus.
      const neighbour = items[at + 1] ?? items[at - 1];
      refocusTab = neighbour?.dataset.id ? Number(neighbour.dataset.id) : null;
      void ks.tabs.close(id);
    } else if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
      e.preventDefault();
      if (item.classList.contains('tab')) void ks.tabs.menu(id);
      else if (item.dataset.group) void ks.tabs.groupMenu(item.dataset.group);
    }
  });
}


// F6 (menu command): address bar → tabs → toolbar → bookmarks bar → page, and round again.
ks.events.onCycleFocus(() => {
  const regions: Array<() => HTMLElement | null> = [
    () => omnibox,
    () => tabsHost().querySelector<HTMLElement>('.tab.active') ?? tabsHost().querySelector<HTMLElement>('.tab'),
    () => toolbar.querySelector<HTMLElement>('button:not([disabled]):not([hidden])'),
    () => (document.body.classList.contains('bookmarks-bar') ? $('bookmarks-bar').querySelector<HTMLElement>('button') : null),
  ];
  const active = document.hasFocus() ? (document.activeElement as HTMLElement | null) : null;
  const containers = [$('omnibox-form'), tabsHost(), toolbar, $('bookmarks-bar')];
  const current = active ? containers.findIndex((c) => c.contains(active)) : -1;
  for (let i = current + 1; i < regions.length; i++) {
    const el = regions[i]();
    if (el && el.offsetParent !== null) {
      el.focus();
      if (el === omnibox) omnibox.select();
      return;
    }
  }
  // Past the last region: back to the page.
  const tab = activeTab();
  if (tab) void ks.tabs.activate(tab.id);
});

/** Fades the edges of the tab strip where more tabs are hidden. */
function markTabOverflow(): void {
  const max = tabstrip.scrollWidth - tabstrip.clientWidth;
  tabstrip.classList.toggle('more-left', max > 1 && tabstrip.scrollLeft > 1);
  tabstrip.classList.toggle('more-right', max > 1 && tabstrip.scrollLeft < max - 1);
}
tabstrip.addEventListener('scroll', markTabOverflow, { passive: true });
new ResizeObserver(markTabOverflow).observe(tabstrip);
new MutationObserver(() => requestAnimationFrame(markTabOverflow)).observe(tabstrip, { childList: true });

// With more tabs than fit, the mouse wheel scrolls the tab strip.
tabstrip.addEventListener('wheel', (e) => {
  if (tabstrip.scrollWidth <= tabstrip.clientWidth || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
  e.preventDefault();
  tabstrip.scrollLeft += e.deltaY;
}, { passive: false });

// Drops are taken on the whole tabs area (also the empty space after the last tab).
for (const host of [$('tabs-area'), sideList]) {
  host.addEventListener('dragover', (e) => {
    if (!e.dataTransfer?.types.includes(TAB_MIME)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    clearDropMarks();
    const els = [...host.querySelectorAll<HTMLElement>('.tab')];
    const index = dropIndex(e);
    if (els[index]) els[index].classList.add('drop-before');
    else els[els.length - 1]?.classList.add('drop-after');
  });
  host.addEventListener('dragleave', (e) => {
    if (!host.contains(e.relatedTarget as Node)) clearDropMarks();
  });
  host.addEventListener('drop', (e) => {
    const raw = e.dataTransfer?.getData(TAB_MIME);
    clearDropMarks();
    if (!raw) return;
    e.preventDefault();
    const { windowId: from, tabId } = JSON.parse(raw) as { windowId: number; tabId: number };
    let index = fullIndex(dropIndex(e));
    if (from === windowId) {
      const current = tabs.findIndex((t) => t.id === tabId);
      if (current !== -1 && current < index) index--;
      if (current !== index) void ks.tabs.move(tabId, index);
    } else {
      void ks.tabs.adopt(from, tabId, index);
    }
  });
}

function renderToolbar(): void {
  const tab = activeTab();
  backBtn.disabled = !tab?.canGoBack;
  forwardBtn.disabled = !tab?.canGoForward;
  reloadBtn.replaceChildren(icon(tab?.loading ? 'close' : 'reload', 18));
  reloadBtn.title = tab?.loading ? tr('Interrompi') : tr('Ricarica (Ctrl+R)');
  reloadBtn.setAttribute('aria-label', tab?.loading ? tr('Interrompi') : tr('Ricarica'));
  renderSiteInfo(tab);
  if (document.activeElement !== omnibox) omnibox.value = tab && tab.url !== 'about:blank' && !tab.url.startsWith('velo://newtab') ? displayUrl(tab.url) : '';
  renderShield(tab);
  updateBookmarksBar();
  $('load-bar').classList.toggle('on', Boolean(tab?.loading));

  const bookmarkable = Boolean(tab && /^(https?|file|velo):/i.test(tab.url) && !tab.url.startsWith('velo://newtab'));
  // Media controls: shown while a tab of this window plays (or played) sound.
  const media = tabs.filter((t) => t.media || t.audible);
  mediaBtn.hidden = media.length === 0;
  mediaBtn.classList.toggle('playing', media.some((t) => t.audible));
  mediaBtn.title = media.some((t) => t.audible) ? tr('Audio in riproduzione: controlli e picture-in-picture') : tr('Audio e video delle schede');
  readerBtn.hidden = !tab || !(tab.readerable || tab.reader);
  readerBtn.classList.toggle('on', Boolean(tab?.reader));
  readerBtn.setAttribute('aria-pressed', String(Boolean(tab?.reader)));
  readerBtn.title = tab?.reader ? tr('Esci dalla modalità lettura (F9)') : tr('Modalità lettura (F9)');
  starBtn.disabled = !bookmarkable;
  starBtn.classList.toggle('on', Boolean(tab?.bookmarked));
  starBtn.title = tab?.bookmarked ? tr('Modifica preferito (Ctrl+D)') : tr('Aggiungi ai preferiti (Ctrl+D)');

  const defaultZoom = currentSettings?.defaultZoom ?? 100;
  zoomBtn.hidden = !tab || tab.zoom === defaultZoom;
  zoomBtn.textContent = tab ? `${tab.zoom}%` : '';
  const suffix = document.body.classList.contains('private') ? tr('Velo (privata)') : profileName ? `Velo (${profileName})` : 'Velo';
  document.title = tab ? `${tab.title} — ${suffix}` : suffix;
}

/** The address as shown while not editing: without "https://" and "www." unless the user wants it whole. */
function displayUrl(url: string): string {
  if (currentSettings?.showFullUrl || !/^https?:\/\//i.test(url)) return url;
  const short = url.replace(/^https?:\/\/(www\.)?/i, '');
  return /^[^/?#]+\/$/.test(short) ? short.slice(0, -1) : short;
}

/** Lock, "not secure" warning or Velo mark at the start of the address bar. */
function renderSiteInfo(tab: TabState | undefined): void {
  const url = tab?.url ?? '';
  siteInfo.className = 'site-info';
  if (!tab || !url || url.startsWith('velo://newtab') || url === 'about:blank') {
    siteInfo.replaceChildren(icon('search', 16));
    siteInfo.title = tr('Cerca o inserisci un indirizzo');
  } else if (url.startsWith('velo://')) {
    siteInfo.classList.add('internal');
    siteInfo.replaceChildren(logoMark(16), h('span', {}, 'Velo'));
    siteInfo.title = tr('Pagina del browser');
  } else if (url.startsWith('https://')) {
    siteInfo.replaceChildren(icon('lock', 15));
    siteInfo.title = tr('Connessione sicura — clic per permessi e dati del sito');
  } else if (url.startsWith('http://')) {
    siteInfo.classList.add('insecure');
    siteInfo.replaceChildren(icon('warning', 15), h('span', {}, tr('Non sicuro')));
    siteInfo.title = tr('La connessione a questo sito non è cifrata — clic per permessi e dati del sito');
  } else {
    siteInfo.replaceChildren(icon('info', 15));
    siteInfo.title = url;
  }
}

function renderShield(tab: TabState | undefined): void {
  const web = Boolean(tab && /^https?:/i.test(tab.url));
  shieldBtn.disabled = !web;
  const off = web && !tab!.protectionActive;
  shieldBtn.classList.toggle('off', off);
  shieldBtn.querySelector('svg')?.remove();
  shieldBtn.prepend(icon(off ? 'shieldOff' : 'shieldCheck', 18));
  const count = shieldBtn.querySelector('.count')!;
  count.textContent = web && tab!.blocked > 0 ? (tab!.blocked > 999 ? '999+' : String(tab!.blocked)) : '';
  shieldBtn.title = !web
    ? tr('Protezioni')
    : tab!.protectionActive
      ? tr('Protezione attiva: {0} richieste bloccate', tab!.blocked)
      : tr('Protezione disattivata per questo sito');
}

function renderSidebar(): void {
  const activeApp = activeTab()?.appId;
  sidebarApps.replaceChildren(
    ...INFOMANIAK_APPS.map((app) => {
      const tile = h('span', { class: `tile app-${app.id}` });
      tile.append(icon(app.icon, 19));
      const label = app.id === 'mail' && unread ? tr('{0} — {1} non lette', app.name, unread) : app.name;
      return h(
        'button',
        { class: `app${activeApp === app.id ? ' active' : ''}`, title: label, 'aria-label': label, onclick: () => void ks.openApp(app.id) },
        tile,
        app.id === 'mail' && unread ? h('span', { class: 'badge', 'aria-hidden': 'true' }, unread > 99 ? '99+' : String(unread)) : null,
      );
    }),
  );
}

ks.events.onTabLayout((next) => {
  layout = next;
  renderTabs();
});
ks.events.onGroupRename((groupId) => renameGroup(groupId));
ks.events.onTabs((next) => {
  tabs = next;
  renderTabs();
  renderToolbar();
  renderSidebar();
  const active = activeTab()?.id ?? null;
  if (active !== lastActiveId) {
    lastActiveId = active;
    hideSuggestions();
    if (!findbar.hidden) runFind(false, false, true);
  }
});

// ---------- Address bar suggestions ----------

let suggestions: Suggestion[] = [];
let selected = -1;
let typed = '';
let suggestSeq = 0;

function showSuggestions(): void {
  if (suggestions.length === 0) return hideSuggestions();
  // Under the whole address bar (not just its text field), at least wide enough to read the results.
  const r = $('omnibox-form').getBoundingClientRect();
  const width = Math.min(window.innerWidth - 16, Math.max(r.width, 520));
  const left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8));
  void ks.suggest.show(suggestions, { x: left, y: r.top, width, height: r.height }, selected);
  omnibox.setAttribute('aria-expanded', 'true');
}

function hideSuggestions(): void {
  suggestSeq++;
  if (suggestions.length === 0 && omnibox.getAttribute('aria-expanded') !== 'true') return;
  suggestions = [];
  selected = -1;
  omnibox.setAttribute('aria-expanded', 'false');
  void ks.suggest.hide();
}

omnibox.addEventListener('input', async (e) => {
  typed = omnibox.value;
  // Complete inline only while typing at the end, never after deleting.
  const typing = (e as InputEvent).inputType?.startsWith('insert') && omnibox.selectionStart === typed.length;
  const seq = ++suggestSeq;
  const items = await ks.suggest.query(typed);
  if (seq !== suggestSeq || document.activeElement !== omnibox || omnibox.value !== typed) return;
  const completion = typing ? inlineCompletion(typed, items) : null;
  if (completion) {
    omnibox.value = completion.text;
    omnibox.setSelectionRange(typed.length, completion.text.length, 'backward');
    // What Enter opens now is the completed site.
    items.splice(0, 1, { kind: 'url', title: completion.url, url: completion.url });
    const dup = items.findIndex((s, i) => i > 0 && s.url === completion.url);
    if (dup > 0) items.splice(dup, 1);
  }
  suggestions = items;
  selected = items.length ? 0 : -1;
  showSuggestions();
});

omnibox.addEventListener('blur', () => window.setTimeout(hideSuggestions, 200));

// ---------- Toolbar ----------

$('omnibox-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const tab = activeTab();
  const picked = selected;
  const choice = picked >= 0 ? suggestions[picked] : undefined;
  hideSuggestions();
  const typed = omnibox.value.trim();
  // "? question" asks the AI assistant instead of searching (unless a suggestion was picked with the arrows).
  if (picked <= 0 && typed.startsWith('?') && typed.length > 1 && currentSettings?.aiEnabled) {
    renderToolbar();
    omnibox.blur();
    void setPanelOpen(true).then(() => panel.askAi({ question: typed.slice(1).trim() }));
    return;
  }
  if (choice?.kind === 'tab' && choice.tabId !== undefined) {
    omnibox.blur();
    void ks.tabs.switchTo(choice.tabId).then((ok) => {
      if (!ok) void (tab ? ks.tabs.navigate(tab.id, choice.url) : ks.tabs.create(choice.url));
      renderToolbar();
    });
    return;
  }
  const value = choice ? choice.url : typed;
  if (!value) return;
  if (tab) void ks.tabs.navigate(tab.id, value);
  else void ks.tabs.create(value);
  omnibox.blur();
});
omnibox.addEventListener('focus', () => {
  // Editing starts from the whole address.
  const tab = activeTab();
  if (tab && omnibox.value === displayUrl(tab.url)) omnibox.value = tab.url;
  omnibox.select();
});
omnibox.addEventListener('keydown', (e) => {
  if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && suggestions.length) {
    e.preventDefault();
    const step = e.key === 'ArrowDown' ? 1 : -1;
    selected = (selected + step + suggestions.length) % suggestions.length;
    const item = suggestions[selected];
    omnibox.value = item.kind === 'search' ? typed : item.url;
    showSuggestions();
  } else if (e.key === 'Escape') {
    if (suggestions.length) {
      hideSuggestions();
      omnibox.value = typed;
    } else {
      // Blurred first: while focused the toolbar leaves the typed text alone.
      omnibox.blur();
      renderToolbar();
    }
  }
});

// ---------- Bookmarks ----------

/** The bar is shown when enabled; while it is empty, only on the new tab page (where its hint helps). */
function updateBookmarksBar(): void {
  const tab = activeTab();
  const empty = !bookmarks.some((b) => b.folder === 'bar');
  const onNewTab = !tab || tab.url === 'about:blank' || tab.url.startsWith('velo://newtab');
  document.body.classList.toggle('bookmarks-bar', Boolean(currentSettings?.showBookmarksBar) && (!empty || onNewTab));
}

function renderBookmarksBar(): void {
  updateBookmarksBar();
  const bar = bookmarks.filter((b) => b.folder === 'bar');
  if (bar.length === 0) {
    const hint = h('span', { class: 'bookmarks-hint' }, tr('Premi la stella nella barra degli indirizzi (o Ctrl+D) per aggiungere qui una pagina.'));
    hint.prepend(icon('star', 14));
    bookmarkItems.replaceChildren(hint);
    return;
  }
  bookmarkItems.replaceChildren(
    ...folderEntries(bookmarks, 'bar', []).map((entry) => {
      if (entry.kind === 'folder') {
        // A subfolder: its bookmarks in a menu under the button.
        const el = h('button', { class: 'bookmark folder', title: entry.name, 'aria-haspopup': 'menu' }, icon('folder', 16), h('span', { class: 'label' }, entry.name));
        el.addEventListener('click', () => {
          const r = el.getBoundingClientRect();
          void ks.bookmarks.folder(entry.path, r.left, r.bottom + 2);
        });
        return el;
      }
      const b = entry.bookmark;
      const el = h(
        'button',
        { class: 'bookmark', title: `${b.title}\n${b.url}` },
        /^https?:/i.test(b.url) ? h('img', { class: 'bm-icon', src: faviconUrl(b.url), alt: '' }) : b.url.startsWith('velo://') ? logoMark(16) : icon('globe', 16),
        h('span', { class: 'label' }, b.title),
      );
      el.addEventListener('click', () => void ks.bookmarks.open(b.id, 'current'));
      el.addEventListener('auxclick', (e) => {
        if ((e as MouseEvent).button === 1) void ks.bookmarks.open(b.id, 'background');
      });
      el.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        void ks.bookmarks.menu(b.id);
      });
      return el;
    }),
  );
}

ks.events.onBookmarks((list) => {
  bookmarks = list;
  renderBookmarksBar();
});
$('btn-all-bookmarks').addEventListener('click', () => void ks.bookmarks.all());
mediaBtn.addEventListener('click', () => void ks.mediaMenu());
readerBtn.addEventListener('click', () => {
  const t = activeTab();
  if (t) void ks.tabs.reader(t.id);
});
starBtn.addEventListener('click', () => {
  const t = activeTab();
  if (t) void ks.bookmarks.toggle(t.id);
});
zoomBtn.addEventListener('click', () => {
  const t = activeTab();
  if (t) void ks.zoomReset(t.id);
});

// ---------- Passwords ----------

const infobar = $('infobar');

function barIcon(name: IconName): Element {
  const span = h('span', { class: 'bar-icon' });
  span.append(icon(name, 18));
  return span;
}

function hideInfobar(): void {
  infobar.hidden = true;
  infobar.replaceChildren();
}

ks.events.onPasswordPrompt((prompt) => {
  let host = prompt.origin;
  try {
    host = new URL(prompt.origin).host;
  } catch {
    /* keep origin */
  }
  const user = h('input', { type: 'text', value: prompt.username, placeholder: tr('Nome utente'), 'aria-label': tr('Nome utente') });
  const answer = (action: 'save' | 'never' | 'dismiss') => {
    void ks.passwords.answer(prompt.id, action, user.value);
    hideInfobar();
  };
  infobar.replaceChildren(
    barIcon('key'),
    h('span', { class: 'msg' }, prompt.kind === 'update' ? tr('Aggiornare la password salvata per {0}?', host) : tr('Salvare la password per {0}?', host)),
    user,
    h('span', { class: 'spacer' }),
    h('button', { class: 'primary', onclick: () => answer('save') }, prompt.kind === 'update' ? tr('Aggiorna') : tr('Salva')),
    h('button', { onclick: () => answer('dismiss') }, tr('Non ora')),
  );
  if (prompt.kind === 'save') infobar.append(h('button', { onclick: () => answer('never') }, tr('Mai per questo sito')));
  infobar.hidden = false;
});

ks.events.onPasswordUnlock(() => {
  const input = h('input', { type: 'password', placeholder: tr('Password principale'), 'aria-label': tr('Password principale'), autocomplete: 'off' });
  const error = h('span', { class: 'error', role: 'alert' });
  const form = h('form', { class: 'row' }, input, h('button', { class: 'primary', type: 'submit' }, tr('Sblocca')), h('button', { type: 'button', onclick: hideInfobar }, tr('Annulla')), error);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const res = await ks.passwords.unlock(input.value);
    if (res.ok) hideInfobar();
    else {
      error.textContent = res.error;
      input.select();
    }
  });
  infobar.replaceChildren(barIcon('lock'), h('span', { class: 'msg' }, tr('Le password salvate sono bloccate.')), form);
  infobar.hidden = false;
  input.focus();
});

// ---------- HTTP authentication ----------

let authShown: string | null = null;

ks.events.onAuthPrompt((prompt) => {
  if (prompt.cancelled) {
    if (authShown === prompt.id) {
      authShown = null;
      hideInfobar();
    }
    return;
  }
  // A newer request replaces the one on screen.
  if (authShown) void ks.auth.answer(authShown, null);
  authShown = prompt.id;
  const user = h('input', { type: 'text', placeholder: tr('Nome utente'), 'aria-label': tr('Nome utente'), autocomplete: 'off' });
  const pass = h('input', { type: 'password', placeholder: 'Password', 'aria-label': 'Password', autocomplete: 'off' });
  const done = (credentials: { username: string; password: string } | null) => {
    authShown = null;
    void ks.auth.answer(prompt.id, credentials);
    hideInfobar();
  };
  const form = h('form', { class: 'row' }, user, pass,
    h('button', { class: 'primary', type: 'submit' }, tr('Accedi')),
    h('button', { type: 'button', onclick: () => done(null) }, tr('Annulla')));
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    done({ username: user.value, password: pass.value });
  });
  const who = prompt.isProxy ? tr('Il proxy {0}', prompt.host) : prompt.host;
  infobar.replaceChildren(
    barIcon('lock'),
    h('span', { class: 'msg' }, tr('{0} richiede l’accesso{1}', who, prompt.realm ? ` («${prompt.realm}»)` : '')),
    form,
  );
  infobar.hidden = false;
  user.focus();
});

// ---------- Site permissions (camera, location…) ----------

let permissionPrompt: string | null = null;
ks.events.onPermissionPrompt((prompt) => {
  if (prompt.cancelled) {
    if (permissionPrompt === prompt.id) {
      permissionPrompt = null;
      hideInfobar();
    }
    return;
  }
  permissionPrompt = prompt.id;
  const remember = h('input', { type: 'checkbox', checked: prompt.remember !== false });
  const answer = (allowed: boolean) => {
    permissionPrompt = null;
    hideInfobar();
    void ks.auth.permission(prompt.id, allowed, remember.checked);
  };
  const allow = h('button', { class: 'primary', onclick: () => answer(true) }, prompt.allowLabel || tr('Consenti'));
  infobar.replaceChildren(
    barIcon(prompt.glyph as IconName),
    h('span', { class: 'msg' }, h('strong', {}, prompt.host), ` ${tr('vuole {0}.', prompt.what)}`),
    h('label', { class: 'bar-check' }, remember, tr('Ricorda per questo sito')),
    h('button', { onclick: () => answer(false) }, tr('Blocca')),
    allow,
  );
  infobar.hidden = false;
  allow.focus();
});

// ---------- Updates ----------

let announcedUpdate: string | null = null;

let announcedGecko: string | null = null;

ks.events.onUpdate((status) => {
  // Velo on Gecko is out: how to move (Settings › Move to Velo on Gecko), once per version.
  if (status.gecko && announcedGecko !== status.gecko.version) {
    announcedGecko = status.gecko.version;
    infobar.replaceChildren(
      barIcon('download'),
      h('span', { class: 'msg' }, tr('È arrivato Velo {0}, basato sul motore di Firefox: questa versione non riceverà più aggiornamenti.', status.gecko.version)),
      h('span', { class: 'spacer' }),
      h('button', { class: 'primary', onclick: () => { hideInfobar(); void ks.openSettingsPage('gecko'); } }, tr('Come passare')),
      h('button', { onclick: hideInfobar }, tr('Più tardi')),
    );
    infobar.hidden = false;
    return;
  }
  const ready = status.state === 'downloaded';
  const notifyOnly = status.mode === 'notify' && status.state === 'available';
  if ((!ready && !notifyOnly) || !status.version || announcedUpdate === `${status.state}:${status.version}`) return;
  announcedUpdate = `${status.state}:${status.version}`;
  infobar.replaceChildren(
    barIcon('download'),
    h('span', { class: 'msg' }, ready ? tr('Velo {0} è pronto: verrà installato al prossimo riavvio.', status.version) : tr('È disponibile Velo {0}.', status.version)),
    h('span', { class: 'spacer' }),
    ready
      ? h('button', { class: 'primary', onclick: () => void ks.updates.install() }, tr('Riavvia ora'))
      : h('button', { class: 'primary', onclick: () => { hideInfobar(); void ks.openSettingsPage('updates'); } }, tr('Dettagli')),
    h('button', { onclick: hideInfobar }, tr('Più tardi')),
  );
  infobar.hidden = false;
});

// ---------- Find in page ----------

let lastQuery = '';
let findTabId: number | null = null;

function runFind(next: boolean, backwards: boolean, restart = false): void {
  const t = activeTab();
  if (!t) return;
  if (findTabId !== null && findTabId !== t.id) void ks.find.stop(findTabId);
  findTabId = t.id;
  const text = findInput.value;
  const continuing = next && !restart && text === lastQuery;
  lastQuery = text;
  void ks.find.start(t.id, text, { forward: !backwards, newSearch: !continuing, matchCase: findCase.checked });
}

function openFind(): void {
  findbar.hidden = false;
  findInput.focus();
  findInput.select();
  if (findInput.value) runFind(false, false, true);
}

function closeFind(): void {
  findbar.hidden = true;
  findCount.textContent = '';
  findInput.classList.remove('notfound');
  if (findTabId !== null) void ks.find.stop(findTabId);
  findTabId = null;
  lastQuery = '';
}

findInput.addEventListener('input', () => runFind(false, false, true));
findInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    runFind(true, e.shiftKey);
  } else if (e.key === 'Escape') {
    closeFind();
  }
});
findCase.addEventListener('change', () => runFind(false, false, true));
$('find-next').addEventListener('click', () => runFind(true, false));
$('find-prev').addEventListener('click', () => runFind(true, true));
$('find-close').addEventListener('click', closeFind);
ks.events.onFind(openFind);
ks.events.onFindNext(({ backwards }) => {
  if (findbar.hidden) openFind();
  else runFind(true, backwards);
});
ks.events.onFindResult((r) => {
  if (r.tabId !== activeTab()?.id || findbar.hidden) return;
  const empty = !findInput.value;
  findCount.textContent = empty ? '' : r.total ? `${r.active} di ${r.total}` : tr('Nessun risultato');
  findInput.classList.toggle('notfound', !empty && r.total === 0);
});

backBtn.addEventListener('click', () => { const t = activeTab(); if (t) void ks.tabs.back(t.id); });
forwardBtn.addEventListener('click', () => { const t = activeTab(); if (t) void ks.tabs.forward(t.id); });
reloadBtn.addEventListener('click', () => {
  const t = activeTab();
  if (!t) return;
  void (t.loading ? ks.tabs.stop(t.id) : ks.tabs.reload(t.id));
});
const anchorOf = (el: HTMLElement) => {
  const r = el.getBoundingClientRect();
  return { x: r.left, y: r.top, width: r.width, height: r.height };
};
buttons.panel.addEventListener('click', togglePanel);
buttons.tabSearch.addEventListener('click', () => void ks.tabSearch(anchorOf(buttons.tabSearch)));
buttons.newTab.addEventListener('click', () => void ks.tabs.create());
buttons.home.addEventListener('click', () => {
  const t = activeTab();
  const home = currentSettings?.homePage ?? 'velo://newtab/';
  void (t ? ks.tabs.navigate(t.id, home) : ks.tabs.create(home));
});
buttons.bookmarks.addEventListener('click', () => void ks.bookmarks.all());
buttons.history.addEventListener('click', () => void ks.tabs.create('velo://history/'));
buttons.ai.addEventListener('click', () => {
  if (document.body.classList.contains('panel-open') && panel.current() === 'assistant') void setPanelOpen(false);
  else void setPanelOpen(true).then(() => panel.show('assistant'));
});
$('btn-side-search').addEventListener('click', () => void ks.tabSearch(anchorOf($('btn-side-search'))));
$('btn-side-collapse').addEventListener('click', () => void ks.settings.set({ sideTabsCollapsed: !currentSettings?.sideTabsCollapsed }));

// Dragging the edge of the tab column changes its width (saved when released).
$('sidetabs-resize').addEventListener('pointerdown', (e) => {
  const handle = e.currentTarget as HTMLElement;
  const left = $('sidetabs').getBoundingClientRect().left;
  handle.setPointerCapture(e.pointerId);
  document.body.classList.add('resizing');
  let width = currentSettings?.sideTabsWidth ?? 240;
  const move = (ev: PointerEvent) => {
    width = Math.round(Math.min(SIDE_TABS_RANGE.max, Math.max(SIDE_TABS_RANGE.min, ev.clientX - left)));
    document.body.style.setProperty('--side-w', `${width}px`);
  };
  const up = () => {
    handle.removeEventListener('pointermove', move);
    document.body.classList.remove('resizing');
    void ks.settings.set({ sideTabsWidth: width });
  };
  handle.addEventListener('pointermove', move);
  handle.addEventListener('pointerup', up, { once: true });
});
$('panel-close').addEventListener('click', () => void setPanelOpen(false));
$('btn-settings').addEventListener('click', () => void ks.openSettingsPage());
siteInfo.addEventListener('click', () => {
  const t = activeTab();
  if (!t) return;
  if (/^https?:/i.test(t.url)) void ks.showSiteMenu(t.id);
  else omnibox.focus();
});
downloadsBtn.addEventListener('click', () => {
  if (document.body.classList.contains('panel-open') && panel.current() === 'downloads') void setPanelOpen(false);
  else void setPanelOpen(true).then(() => panel.show('downloads'));
});
ks.events.onOpenDownloads(() => void setPanelOpen(true).then(() => panel.show('downloads')));
ks.events.onOpenPanel((view) => void setPanelOpen(true).then(() => panel.show(view)));
ks.events.onDownloads((items) => {
  downloadsBtn.querySelector<HTMLElement>('.dot')!.hidden = !items.some((d) => d.state === 'progressing' || d.drive === 'uploading');
});
shieldBtn.addEventListener('click', () => {
  const t = activeTab();
  if (t) void ks.showShieldMenu(t.id);
});
$('btn-menu').addEventListener('click', () => void ks.showAppMenu(anchorOf($('btn-menu'))));

ks.events.onFocusAddress(() => {
  omnibox.focus();
  omnibox.select();
});
ks.events.onTogglePanel(togglePanel);
let tokenConfigured = false;
ks.events.onSettings(async (settings) => {
  const aiChanged = currentSettings?.aiEnabled !== settings.aiEnabled;
  currentSettings = settings;
  // The assistant and the mail compose form show different controls with the AI on or off.
  if (aiChanged && (panel.current() === 'assistant' || panel.current() === 'mail')) void panel.render();
  applyAppearance(settings);
  renderToolbar();
  // Names and colours of workspaces and containers may have changed.
  renderTabs();
  const status = await ks.token.status();
  if (status.configured !== tokenConfigured) {
    tokenConfigured = status.configured;
    if (!tokenConfigured) {
      unread = null;
      if (document.body.classList.contains('panel-open')) void setPanelOpen(false);
    }
    renderSidebar();
    applyAppearance(settings);
    if (document.body.classList.contains('panel-open')) void panel.render();
  }
});
ks.events.onComposeMail((mail) => void setPanelOpen(true).then(() => panel.compose(mail)));
ks.events.onAiAsk((ask) => void setPanelOpen(true).then(() => panel.askAi(ask)));
ks.events.onToast((t) => toast(t.kind, t.message));

// Velo crashed since the last start: offer an anonymous report.
ks.events.onCrashOffer(({ count }) => {
  if (!infobar.hidden) return;
  infobar.replaceChildren(
    barIcon('alert'),
    h('span', { class: 'msg' }, count === 1 ? tr('Velo si è chiuso in modo anomalo. Puoi inviarci una segnalazione anonima: la vedi prima di mandarla.') : tr('Velo si è chiuso in modo anomalo {0} volte. Puoi inviarci una segnalazione anonima: la vedi prima di mandarla.', count)),
    h('span', { class: 'spacer' }),
    h('button', { class: 'primary', onclick: () => { hideInfobar(); void ks.openSettingsPage('crashes'); } }, tr('Vedi la segnalazione')),
    h('button', { onclick: hideInfobar }, tr('Non ora')),
    h('button', { onclick: () => { hideInfobar(); void ks.settings.set({ offerCrashReports: false }); } }, tr('Non chiedere più')),
  );
  infobar.hidden = false;
});

// A site wants protected content (Netflix…) while Widevine is off.
ks.events.onDrmOffer((offer) => {
  if (!infobar.hidden) return;
  infobar.replaceChildren(
    barIcon('shield'),
    h('span', { class: 'msg' }, tr('{0} vuole riprodurre contenuti protetti. Serve il modulo Widevine, che viene scaricato dai server di Google.', offer.host || tr('Questo sito'))),
    h('span', { class: 'spacer' }),
    h('button', { class: 'primary', onclick: () => void ks.enableDrm() }, tr('Attiva e riavvia')),
    h('button', { onclick: hideInfobar }, tr('Non ora')),
  );
  infobar.hidden = false;
});

// ---------- Layout ----------

const systemDark = matchMedia('(prefers-color-scheme: dark)');
let appliedLayout = '';

/** Colours, shapes and the arrangement of the window, from the appearance settings. */
/**
 * Tabs next to the address bar need room: in a narrow window they would shrink to nothing, so they move
 * above it (as with "tabs on top") until the window is wide again. A little hysteresis avoids flicker.
 */
const INLINE_MIN_WIDTH = 980;
let narrowInline = window.innerWidth < INLINE_MIN_WIDTH;
function effectiveLayout(settings: Settings): Settings['tabsLayout'] {
  return settings.tabsLayout === 'inline' && narrowInline ? 'top' : settings.tabsLayout;
}
window.addEventListener('resize', () => {
  const narrow = window.innerWidth < (narrowInline ? INLINE_MIN_WIDTH + 20 : INLINE_MIN_WIDTH);
  if (narrow === narrowInline) return;
  narrowInline = narrow;
  if (currentSettings?.tabsLayout === 'inline') applyAppearance(currentSettings);
});

function applyAppearance(settings: Settings): void {
  const tabsLayout = effectiveLayout(settings);
  const dark = isPrivateWindow || isDark(settings.theme, systemDark.matches);
  applyTokens(root, tokens(settings, dark, isPrivateWindow), dark);
  const body = document.body;
  for (const c of [...body.classList]) if (/^(layout|rail|canvas|apps|density)-/.test(c)) body.classList.remove(c);
  // The app bar shows the Infomaniak apps: only with an account connected.
  body.classList.add(`layout-${tabsLayout}`, `rail-${tokenConfigured ? settings.railPosition : 'hidden'}`, `canvas-${settings.canvasStyle}`, `apps-${settings.appIconStyle}`, `density-${settings.density}`);
  body.classList.toggle('side-open', tabsLayout === 'side');
  applyAutoHide(settings.autoHideToolbar);
  body.classList.toggle('side-collapsed', tabsLayout === 'side' && settings.sideTabsCollapsed);
  body.style.setProperty('--side-w', `${settings.sideTabsWidth}px`);
  const collapse = $('btn-side-collapse');
  collapse.replaceChildren(icon(settings.sideTabsCollapsed ? 'panelLeftOpen' : 'panelLeftClose', 16));
  collapse.title = settings.sideTabsCollapsed ? tr('Allarga la colonna delle schede') : tr('Riduci la colonna delle schede');
  collapse.setAttribute('aria-label', collapse.title);

  // With tabs on top, the toolbar gets its own row under them.
  const home = tabsLayout === 'top' ? $('toolbar-row') : $('topbar');
  if (toolbar.parentElement !== home) home.insertBefore(toolbar, home === $('topbar') ? toastEl : null);
  placeToolbar(settings);
  if (appliedLayout !== tabsLayout) {
    appliedLayout = tabsLayout;
    renderTabs();
  }
  requestAnimationFrame(syncBounds);
}
systemDark.addEventListener('change', () => {
  if (currentSettings) applyAppearance(currentSettings);
});

/** The page views are native overlays: keep them aligned with the #content placeholder (and its rounded corners). */
function syncBounds(): void {
  const r = content.getBoundingClientRect();
  if (autoHide.on) {
    // The page keeps the size of the whole window: when the bar comes back it slides down (and right,
    // past the side tabs) without changing size, so it doesn't lay itself out again. A thin strip at the
    // top stays uncovered: the pointer reaching it brings the bar back. The cloud panel keeps its place.
    const panelEl = $('panel');
    const right = document.body.classList.contains('panel-open') ? panelEl.getBoundingClientRect().left - 4 : innerWidth;
    const height = Math.round(innerHeight - AUTOHIDE_STRIP);
    const target = autoHide.shown
      ? { x: r.left, y: r.top, width: Math.round(right - r.left), height, radius: 0 }
      : { x: 0, y: AUTOHIDE_STRIP, width: Math.round(right), height, radius: 0 };
    slideBounds(target);
    return;
  }
  cancelSlide();
  const radius = parseFloat(getComputedStyle(root).getPropertyValue('--r-canvas')) || 0;
  void ks.setContentBounds({ x: r.left, y: r.top, width: r.width, height: r.height, radius });
}

// ---------- Auto-hiding toolbar ----------

/** No animations: the system asks for it, or the user chose it in the settings. */
const systemReducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const reducedMotion = () => systemReducedMotion.matches || Boolean(currentSettings?.reduceMotion);

type Bounds = { x: number; y: number; width: number; height: number; radius: number };
let slide = { frame: 0, current: null as Bounds | null };

function cancelSlide(): void {
  cancelAnimationFrame(slide.frame);
  slide.current = null;
}

/** Moves the page to `target`, sliding over a few frames when the bar appears or goes away. */
function slideBounds(target: Bounds): void {
  cancelAnimationFrame(slide.frame);
  const from = slide.current;
  if (!from || reducedMotion() || (from.y === target.y && from.x === target.x)) {
    slide.current = target;
    void ks.setContentBounds(target);
    return;
  }
  const start = performance.now();
  const DURATION = 140;
  const step = (now: number) => {
    const t = Math.min(1, (now - start) / DURATION);
    const ease = 1 - Math.pow(1 - t, 3);
    const lerp = (a: number, b: number) => Math.round(a + (b - a) * ease);
    slide.current = { x: lerp(from.x, target.x), y: lerp(from.y, target.y), width: lerp(from.width, target.width), height: target.height, radius: 0 };
    void ks.setContentBounds(slide.current);
    if (t < 1) slide.frame = requestAnimationFrame(step);
  };
  slide.frame = requestAnimationFrame(step);
}

const AUTOHIDE_STRIP = 3;
const autoHide = { on: false, shown: false, hovering: false, timer: 0 as unknown as ReturnType<typeof setTimeout> };

function setChromeShown(shown: boolean): void {
  clearTimeout(autoHide.timer);
  if (autoHide.shown === shown) return;
  autoHide.shown = shown;
  document.body.classList.toggle('chrome-shown', shown);
  void ks.setChromeVisible(shown || !autoHide.on);
  syncBounds();
}

/** Hides the bar after a moment, unless the pointer came back or something in it has the focus. */
function scheduleHide(delay = 450): void {
  clearTimeout(autoHide.timer);
  autoHide.timer = setTimeout(() => {
    const busy = document.hasFocus() && document.activeElement && document.activeElement !== document.body;
    if (autoHide.on && !autoHide.hovering && !busy) setChromeShown(false);
  }, delay);
}

function applyAutoHide(on: boolean): void {
  if (autoHide.on === on) return;
  autoHide.on = on;
  document.body.classList.toggle('autohide', on);
  autoHide.shown = !on;
  document.body.classList.toggle('chrome-shown', autoHide.shown);
  void ks.setChromeVisible(autoHide.shown || !on);
  syncBounds();
}

// The bar's own page only gets the pointer where no page covers it: the top strip, or the bar once shown.
document.addEventListener('mousemove', (e) => {
  autoHide.hovering = true;
  // The cloud panel stays visible beside the page: only the top edge brings the bar back.
  if (autoHide.on && (autoHide.shown || e.clientY <= AUTOHIDE_STRIP + 2)) setChromeShown(true);
});
document.documentElement.addEventListener('mouseleave', () => {
  autoHide.hovering = false;
  if (autoHide.on) scheduleHide();
});
// Keyboard: Ctrl+L, Ctrl+F, Tab into the bar… show it while something in it has the focus.
document.addEventListener('focusin', (e) => {
  if (autoHide.on && e.target !== document.body) setChromeShown(true);
});
window.addEventListener('blur', () => {
  if (autoHide.on) scheduleHide(250);
});
document.addEventListener('focusout', () => {
  if (autoHide.on) scheduleHide();
});
// Scrolling the page up brings the bar back for a moment; scrolling down sends it away (optional).
ks.events.onScrollReveal((up) => {
  if (!autoHide.on) return;
  if (up) {
    setChromeShown(true);
    scheduleHide(1800);
  } else if (!autoHide.hovering) {
    const busy = document.hasFocus() && document.activeElement && document.activeElement !== document.body;
    if (!busy) setChromeShown(false);
  }
});
ks.events.onPageFocus(() => {
  if (!autoHide.on) return;
  const active = document.activeElement;
  if (active instanceof HTMLElement && active !== document.body) active.blur();
  scheduleHide(250);
});
new ResizeObserver(syncBounds).observe(content);
window.addEventListener('resize', syncBounds);

// ---------- Boot ----------

async function boot(): Promise<void> {
  const [settings, status, initialTabs, info, bookmarkList, initialLayout] = await Promise.all([
    ks.settings.get(), ks.token.status(), ks.tabs.list(), ks.windowInfo(), ks.bookmarks.list(), ks.tabs.layout(),
  ]);
  tabs = initialTabs;
  layout = initialLayout;
  // Another profile than the usual one: its name in the title and a badge, like private windows.
  if (info.profile) {
    profileName = info.profile.name;
    const badge = $('profile-badge');
    badge.hidden = false;
    badge.append(h('span', {}, info.profile.name));
    badge.style.setProperty('--profile-color', TAG_COLOR_INFO[info.profile.color as TagColor].light);
  }
  windowId = info.windowId;
  document.body.classList.add(`platform-${info.platform}`);
  currentSettings = settings;
  bookmarks = bookmarkList;
  renderBookmarksBar();
  tokenConfigured = status.configured;
  document.body.classList.toggle('private', info.isPrivate);
  applyAppearance(settings);
  renderTabs();
  renderToolbar();
  renderSidebar();
  // The panel belongs to the optional account: closed without one.
  document.body.classList.toggle('panel-open', settings.panelOpen && status.configured);
  panel.show('home');
  syncBounds();
}

void boot();
