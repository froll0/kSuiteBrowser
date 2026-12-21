/**
 * Velo's settings in Velo on Gecko: the look and the building blocks of the Electron Velo's page
 * (src/pages/settings, same styles and texts), with only what applies here. Firefox keeps its own
 * settings for everything else (about:preferences). The privacy choices are applied to Firefox by the
 * background page (privacy.ts); the Infomaniak token and the assistant are Velo's.
 */
import './env';
import { getProfile } from '../../../src/api/profile';
import { listDrives } from '../../../src/api/drive';
import { listAiModels, listAiProducts } from '../../../src/api/ai';
import { InfomaniakClient } from '../../../src/api/client';
import { ACCENT_PRESETS, applyTokens, isDark, tokens } from '../../../src/shared/appearance';
import { h } from '../../../src/renderer/dom';
import { hydrateIcons, logoMark } from '../../../src/renderer/icons';
import { tr, translateDom } from '../../../src/shared/i18n';
import { SEARCH_ENGINES, WEB_SEARCH_ENGINES } from '../../../src/shared/url';
import type { Settings } from '../../../src/shared/types';
import * as cloud from './cloud';
import { getSettings, onStoreChange, setSettings, setToken, tokenStatus } from './store';

const AI_PAGE = 'https://www.infomaniak.com/it/hosting/ai-services';
const TOKEN_PAGE = 'https://manager.infomaniak.com/v3/ng/accounts/token/list';
const RELEASES_PAGE = 'https://github.com/froll0/kSuiteBrowser/releases';

const content = document.getElementById('content')!;
const filter = document.getElementById('filter') as HTMLInputElement;
let settings: Settings;

/** Changes made here also come back through the storage: don't redraw for those. */
let ownUpdates = 0;
const update = (patch: Partial<Settings>) => {
  ownUpdates++;
  return setSettings(patch).then((s) => {
    settings = s;
    applyLook();
    return s;
  });
};

function applyLook(): void {
  const dark = isDark(settings.theme, matchMedia('(prefers-color-scheme: dark)').matches);
  applyTokens(document.documentElement, tokens(settings, dark), dark);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}

// ---------- Building blocks (as in src/pages/settings/settings.ts) ----------

function section(id: string, title: string, ...rows: Array<Node | null>): HTMLElement {
  return h('section', { id }, h('h2', {}, title), h('div', { class: 'card' }, ...rows));
}

function row(title: string, desc: string | Node | null, control: Node | null, options: { stack?: boolean } = {}): HTMLElement {
  return h(
    'div',
    { class: `row${options.stack ? ' stack' : ''}`, 'data-search': `${title} ${typeof desc === 'string' ? desc : ''}`.toLowerCase() },
    h('div', { class: 'text' }, h('div', { class: 'title' }, title), desc ? h('div', { class: 'desc' }, desc) : null),
    control ? h('div', { class: 'control' }, control) : null,
  );
}

type BoolKey = { [K in keyof Settings]: Settings[K] extends boolean ? K : never }[keyof Settings];

function toggle(key: BoolKey, label: string, after?: () => void): HTMLElement {
  const input = h('input', { type: 'checkbox', role: 'switch', 'aria-label': label, checked: settings[key], id: `set-${key}` });
  input.addEventListener('change', () => void update({ [key]: input.checked } as Partial<Settings>).then(after));
  return h('label', { class: 'switch' }, input, h('span', {}));
}

function radios<T extends string>(name: string, value: T, options: Array<{ value: T; title: string; desc?: string }>, onChange: (v: T) => void, cols = false): HTMLElement {
  return h(
    'div',
    { class: `choices${cols ? ' cols' : ''}`, role: 'radiogroup' },
    ...options.map((o) => {
      const input = h('input', { type: 'radio', name, value: o.value, checked: o.value === value });
      input.addEventListener('change', () => input.checked && onChange(o.value));
      return h('label', { class: 'choice' }, input, h('div', {}, h('div', { class: 'title' }, o.title), o.desc ? h('div', { class: 'desc muted small' }, o.desc) : null));
    }),
  );
}

function segmented<T extends string>(label: string, value: T, options: Array<{ value: T; title: string }>, onChange: (v: T) => void): HTMLElement {
  return h('div', { class: 'segmented', role: 'radiogroup', 'aria-label': label },
    ...options.map((o) => {
      const button = h('button', { type: 'button', role: 'radio', 'aria-checked': String(o.value === value), class: o.value === value ? 'on' : '' }, o.title);
      button.addEventListener('click', () => {
        for (const b of button.parentElement!.children) {
          b.classList.toggle('on', b === button);
          b.setAttribute('aria-checked', String(b === button));
        }
        onChange(o.value);
      });
      return button;
    }));
}

function check(key: 'newTabShowGreeting' | 'newTabShowApps' | 'showTopSites' | 'newTabShowRecent', label: string): HTMLElement {
  const input = h('input', { type: 'checkbox', checked: settings[key] });
  input.addEventListener('change', () => void update({ [key]: input.checked } as Partial<Settings>));
  return h('label', { class: 'check' }, input, label);
}

// ---------- Sections ----------

function generalSection(): HTMLElement {
  const engine = h('select', { 'aria-label': tr('Motore di ricerca'), id: 'search-engine' },
    ...Object.entries(SEARCH_ENGINES).map(([id, e]) => h('option', { value: id, selected: settings.searchEngine === id }, e.name)));
  engine.addEventListener('change', () => void update({ searchEngine: engine.value as Settings['searchEngine'] }));
  const web = h('select', { 'aria-label': tr('Motore per il web') },
    ...Object.entries(WEB_SEARCH_ENGINES).map(([id, e]) => h('option', { value: id, selected: settings.webSearchEngine === id }, e.name)));
  web.addEventListener('change', () => void update({ webSearchEngine: web.value as Settings['webSearchEngine'] }));
  return section('general', tr('Generale'),
    row(tr('Motore di ricerca'), tr('Usato dalla casella di ricerca della nuova scheda. “Velo” cerca insieme in preferiti e cronologia (e, con un account Infomaniak, in file, email, contatti ed eventi) e propone il web.'), engine),
    row(tr('Motore per il web'), tr('Usato dalla ricerca unificata per i risultati sul web.'), web),
    row(tr('Ricerca unificata dalla barra degli indirizzi'), tr('Scrivi «v», uno spazio e quello che cerchi. Senza «v» la barra cerca con DuckDuckGo; il motore della barra si cambia nelle impostazioni di Firefox.'), null),
    h('div', { class: 'row stack', 'data-search': tr('nuova scheda sfondo saluto app siti scorciatoie chiuse recenti') },
      h('div', { class: 'title' }, tr('Pagina nuova scheda')),
      h('div', { class: 'newtab-options' },
        segmented(tr('Sfondo della nuova scheda'), settings.newTabBackground, [
          { value: 'plain', title: tr('Semplice') },
          { value: 'tint', title: tr('Tinta') },
          { value: 'gradient', title: tr('Sfumata') },
        ], (v) => void update({ newTabBackground: v })),
        check('newTabShowGreeting', tr('Saluto')),
        check('showTopSites', tr('Scorciatoie e siti più visitati')),
        check('newTabShowRecent', tr('Schede chiuse di recente')),
        check('newTabShowApps', tr('Le tue app'))),
    ),
  );
}

function accentPicker(): HTMLElement {
  const custom = h('input', { type: 'color', value: settings.accentColor, 'aria-label': tr('Colore personalizzato'), title: tr('Scegli un altro colore') });
  const swatches = ACCENT_PRESETS.map((p) => {
    const b = h('button', { type: 'button', class: 'swatch', title: p.name, 'aria-label': p.name });
    b.style.setProperty('--swatch', p.color);
    b.addEventListener('click', () => pick(p.color));
    return b;
  });
  const mark = () => {
    for (const [i, b] of swatches.entries()) b.classList.toggle('on', ACCENT_PRESETS[i].color === settings.accentColor);
    custom.parentElement?.classList.toggle('on', !ACCENT_PRESETS.some((p) => p.color === settings.accentColor));
  };
  const pick = (color: string) => {
    custom.value = color;
    void update({ accentColor: color }).then(mark);
  };
  custom.addEventListener('input', () => pick(custom.value));
  const el = h('div', { class: 'swatches' }, ...swatches, h('label', { class: 'swatch custom', title: tr('Scegli un altro colore') }, custom));
  queueMicrotask(mark);
  return el;
}

function appearanceSection(): HTMLElement {
  return section('appearance', tr('Aspetto'),
    row(tr('Tema'), tr('Per le pagine di Velo: nuova scheda, pannello e impostazioni.'),
      segmented(tr('Tema'), settings.theme, [
        { value: 'system', title: tr('Sistema') },
        { value: 'light', title: tr('Chiaro') },
        { value: 'dark', title: tr('Scuro') },
      ], (v) => void update({ theme: v }))),
    row(tr('Colore principale'), null, accentPicker()),
  );
}

async function clearData(): Promise<void> {
  const message = document.getElementById('clear-message')!;
  const kinds = [...document.querySelectorAll<HTMLInputElement>('input[name=clear]:checked')].map((i) => i.value);
  if (!kinds.length) return;
  const what = Object.fromEntries(kinds.map((k) => [k, true]));
  await browser.browsingData.remove({}, what);
  message.textContent = tr('Fatto.');
  message.className = 'message ok';
}

function privacySection(): HTMLElement {
  const fingerprint = settings.fingerprintProtection === 'strict' ? 'strict' : 'standard';
  return section('privacy', tr('Privacy e sicurezza'),
    h('div', { class: 'row stack', 'data-search': tr('protezione tracciamento tracker pubblicità blocco annunci cookie banner') },
      h('div', { class: 'text' },
        h('div', { class: 'title' }, tr('Protezione dal tracciamento')),
        h('div', { class: 'desc' }, tr('Blocca le richieste verso tracker e reti pubblicitarie con le liste di Ghostery (EasyList, EasyPrivacy e altre), aggiornate ogni settimana.'))),
      radios('tracking', settings.trackingProtection, [
        { value: 'standard', title: 'Standard', desc: tr('Blocca pubblicità e tracker. Consigliata.') },
        { value: 'strict', title: tr('Rigorosa'), desc: tr('Blocca anche banner dei cookie e altri fastidi. Qualche sito potrebbe non funzionare.') },
        { value: 'off', title: tr('Disattivata'), desc: tr('Nessun blocco.') },
      ], (v) => void update({ trackingProtection: v }), true),
    ),
    h('div', { class: 'row stack', 'data-search': tr('impronta digitale fingerprint resistenza') },
      h('div', { class: 'text' },
        h('div', { class: 'title' }, tr('Protezione dall’impronta digitale')),
        h('div', { class: 'desc' }, tr('I siti provano a riconoscerti dalle caratteristiche del browser e del computer.'))),
      radios('fingerprint', fingerprint, [
        { value: 'standard', title: 'Standard', desc: tr('Le protezioni di Firefox: i valori più usati per riconoscerti vengono resi meno precisi.') },
        { value: 'strict', title: tr('Rigorosa'), desc: tr('Valori uguali per tutti, come Tor Browser: letture canvas vuote, schermo arrotondato, lingua inglese, nessun elenco di dispositivi. Alcuni siti (editor di immagini, videochiamate) possono non funzionare.') },
      ], (v) => void update({ fingerprintProtection: v }), true),
    ),
    row(tr('Protezione da phishing e malware'), tr('Blocca i siti che rubano password e dati e i download di malware conosciuti, con gli elenchi pubblici usati da uBlock Origin, controllati sul tuo computer. '), toggle('threatProtection', tr('Protezione da phishing e malware'))),
    row(tr('Blocca cookie di terze parti'), tr('I siti incorporati in altri (pulsanti social, pubblicità) non possono salvare cookie. Alcuni accessi con account esterni potrebbero non funzionare.'), toggle('blockThirdPartyCookies', tr('Blocca cookie di terze parti'))),
    h('div', { class: 'row stack', 'data-search': tr('webrtc ip videochiamate vpn') },
      h('div', { class: 'text' },
        h('div', { class: 'title' }, tr('Indirizzo IP nelle videochiamate (WebRTC)')),
        h('div', { class: 'desc' }, tr('Le videochiamate nel browser possono rivelare il tuo indirizzo IP, anche con una VPN.'))),
      radios('webrtc', settings.webRtcProtection, [
        { value: 'standard', title: 'Standard', desc: tr('Come Chrome: indirizzi locali nascosti, IP pubblico visibile.') },
        { value: 'public', title: tr('Protetta (consigliata)'), desc: tr('Solo la connessione principale: con una VPN l’IP reale resta nascosto.') },
        { value: 'proxy', title: tr('Massima'), desc: tr('Nessun collegamento diretto: le videochiamate di altri siti potrebbero non funzionare.') },
      ], (v) => void update({ webRtcProtection: v }), true),
    ),
    row(tr('Modalità solo HTTPS'), h('span', {}, tr('Carica sempre le pagine in modo cifrato. Se un sito non supporta HTTPS ti viene chiesto prima di continuare.'), ' ',
      h('strong', { id: 'https-state' }), ' ', tr('Si cambia nelle impostazioni di Firefox, alla voce Privacy e sicurezza.')), null),
    row(tr('Sempre attivi in Velo'), tr('Il segnale Global Privacy Control (“non vendere i miei dati”), la rimozione dei parametri di tracciamento dai link e l’isolamento dei cookie per sito.'), null),
    h('div', { class: 'row stack', 'data-search': tr('cancella dati navigazione cronologia cookie cache') },
      h('div', { class: 'title' }, tr('Cancella i dati di navigazione')),
      h('div', { class: 'newtab-options' },
        ...([['history', tr('Cronologia')], ['cookies', tr('Cookie e dati dei siti')], ['cache', tr('Cache')], ['downloads', tr('Elenco dei download')]] as const).map(([value, label]) =>
          h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'clear', value, checked: value !== 'cookies' }), label)),
        h('button', { onclick: () => void clearData() }, tr('Cancella')),
        h('span', { class: 'message', id: 'clear-message', role: 'status' })),
    ),
  );
}

/** The outcome of the last token check, kept when the page redraws (saving the token redraws it). */
let accountNotice: { text: string; ok: boolean } | null = null;

async function accountSection(): Promise<HTMLElement> {
  const status = await tokenStatus();
  const input = h('input', { type: 'password', id: 'token', autocomplete: 'off', placeholder: status.configured ? tr('•••••••• (token salvato)') : tr('Incolla qui il token API'), 'aria-label': tr('Token API') });
  const message = h('span', { class: `message${accountNotice ? (accountNotice.ok ? ' ok' : ' error') : ''}`, id: 'token-message', role: 'status' }, accountNotice?.text ?? '');
  const save = h('button', { class: 'primary', type: 'submit', id: 'token-save' }, tr('Salva e verifica'));
  const form = h('form', { class: 'control' }, input, save,
    status.configured ? h('button', { type: 'button', class: 'danger', id: 'token-remove', onclick: async () => { accountNotice = null; await setToken(null); await render(); } }, tr('Scollega')) : null);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const value = input.value.trim();
    if (!value) return;
    save.disabled = true;
    message.textContent = tr('Verifica…');
    message.className = 'message';
    try {
      const profile = await getProfile(new InfomaniakClient(value));
      accountNotice = { text: tr('Collegato come {0}.', profile.displayName || profile.email), ok: true };
      await setToken(value);
      await render();
    } catch (err) {
      message.textContent = err instanceof Error ? err.message : String(err);
      message.className = 'message error';
    } finally {
      save.disabled = false;
    }
  });
  const rows: Array<Node | null> = [
    h('div', { class: 'row stack', 'data-search': tr('token api account cloud infomaniak scope') },
      h('div', { class: 'title' }, status.configured ? tr('Account collegato') : tr('Collega il tuo account')),
      h('ol', { class: 'steps small' },
        h('li', {}, tr('Apri la '), h('a', { href: TOKEN_PAGE, target: '_blank' }, tr('pagina dei token API')), tr(' del Manager Infomaniak.')),
        h('li', {}, tr('Crea un token con gli scope '), h('code', {}, 'user_info'), ' ', h('code', {}, 'drive'), ' ', h('code', {}, 'workspace:mail'), ' ', h('code', {}, 'workspace:calendar'), '.'),
        h('li', {}, tr('Incollalo qui sotto.')),
      ),
      form,
      message,
    ),
  ];
  if (status.configured) {
    const select = h('select', { 'aria-label': 'kDrive' }, h('option', { value: '' }, tr('Automatico (primo kDrive)')));
    select.addEventListener('change', () => void update({ driveId: select.value ? Number(select.value) : null, driveUploadFolderId: 1, driveUploadFolderName: 'kDrive' }));
    void cloud.client().then(listDrives).then((drives) => {
      select.append(...drives.map((d) => h('option', { value: String(d.id), selected: settings.driveId === d.id }, `${d.name} (#${d.id})`)));
    }, () => undefined);
    rows.push(
      row('kDrive', tr('Quello usato dal pannello e da “Salva su kDrive”.'), select),
      row(tr('Cartella di destinazione'), tr('{0} — cambiala dal pannello kDrive con “Usa come destinazione”.', settings.driveUploadFolderName), null),
    );
  }
  return section('account', tr('Account cloud'), ...rows);
}

async function aiSection(): Promise<HTMLElement> {
  const status = await tokenStatus();
  const rows: Array<Node | null> = [
    row(tr('Assistente IA'), tr('Attiva l’assistente nel pannello di Velo: domande, riassunti della pagina, bozze delle email.'), toggle('aiEnabled', tr('Attiva assistente IA'), () => void render())),
  ];
  if (!status.configured) {
    rows.push(row(tr('Collega un account Infomaniak'), h('span', {}, tr('L’assistente usa il token API. '), h('a', { href: '#account' }, tr('Configuralo qui.'))), null));
  } else if (settings.aiEnabled) {
    const message = h('span', { class: 'message', role: 'status' });
    const product = h('select', { 'aria-label': tr('Prodotto AI Services'), disabled: true }, h('option', { value: '' }, tr('Caricamento…')));
    const model = h('select', { 'aria-label': tr('Modello'), disabled: true }, h('option', { value: '' }, tr('Caricamento…')));
    product.addEventListener('change', () => void update({ aiProductId: product.value ? Number(product.value) : null }));
    model.addEventListener('change', () => void update({ aiModel: model.value || null }));
    void cloud.client().then(listAiProducts).then((list) => {
      product.replaceChildren(h('option', { value: '', selected: settings.aiProductId === null }, tr('Automatico (il primo)')),
        ...list.map((p) => h('option', { value: String(p.id), selected: settings.aiProductId === p.id }, `${p.name} (#${p.id})`)));
      product.disabled = false;
      if (!list.length) {
        message.textContent = tr('AI Services non è attivo su questo account: attivalo nel Manager Infomaniak.');
        message.className = 'message error';
      }
    }, (err: Error) => {
      product.replaceChildren(h('option', { value: '' }, tr('Non disponibile')));
      message.textContent = err.message;
      message.className = 'message error';
    });
    void cloud.client().then(listAiModels).catch(() => []).then((list) => {
      model.replaceChildren(h('option', { value: '', selected: settings.aiModel === null }, tr('Automatico (consigliato)')),
        ...list.map((m) => h('option', { value: m.name, selected: settings.aiModel === m.name, title: m.description ?? '' }, m.name)));
      if (settings.aiModel && !list.some((m) => m.name === settings.aiModel)) model.append(h('option', { value: settings.aiModel, selected: true }, settings.aiModel));
      model.disabled = false;
    });
    rows.push(
      row(tr('Prodotto AI Services'), tr('Il prodotto del Manager Infomaniak a cui vengono addebitate le richieste.'), product),
      row(tr('Modello'), tr('Il modello linguistico usato per le risposte.'), model),
      message,
    );
  }
  rows.push(row(tr('Come si attiva'),
    h('span', {}, tr('Serve AI Services attivo nel Manager Infomaniak e un token API con lo scope per l’IA. '),
      h('a', { href: AI_PAGE, target: '_blank' }, tr('Scopri AI Services')), ' · ', h('a', { href: TOKEN_PAGE, target: '_blank' }, tr('Crea un token'))), null));
  rows.push(row('Privacy', tr('Il testo che scegli (la pagina o la tua domanda) viene inviato ai server di Infomaniak in Svizzera solo quando chiedi qualcosa.'), null));
  return section('ai', tr('Intelligenza artificiale'), ...rows);
}

async function aboutSection(): Promise<HTMLElement> {
  const info = await browser.runtime.getBrowserInfo();
  const item = (k: string, v: string) => [h('dt', {}, k), h('dd', {}, v)];
  return section('about', tr('Informazioni'),
    h('div', { class: 'row stack' },
      h('dl', { class: 'about' },
        ...item('Velo', browser.runtime.getManifest().version),
        ...item(tr('Motore'), `Gecko (${info.name} ${info.version})`),
      ),
    ),
    row(tr('Aggiornamenti'), h('span', {}, tr('Velo controlla una volta al giorno se c’è una versione nuova e te la propone; non installa nulla da solo. '), h('a', { href: RELEASES_PAGE, target: '_blank' }, tr('Tutte le versioni'))), null),
  );
}

// ---------- Page ----------

async function render(): Promise<void> {
  settings = await getSettings();
  applyLook();
  const sections = [generalSection(), appearanceSection(), privacySection(), await accountSection(), await aiSection(), await aboutSection()];
  content.replaceChildren(document.getElementById('filter-summary')!, ...sections);
  void browser.privacy.network.httpsOnlyMode.get({}).then(({ value }) => {
    const state = document.getElementById('https-state');
    if (state) state.textContent = value === 'always' ? tr('Ora è attiva.') : value === 'private_browsing' ? tr('Ora è attiva solo nelle finestre private.') : tr('Ora è disattivata.');
  });
  hydrateIcons(content);
  applyFilter();
}

function applyFilter(): void {
  const q = filter.value.trim().toLowerCase();
  const summary = document.getElementById('filter-summary')!;
  let total = 0;
  const view = decodeURIComponent(location.hash.slice(1)) || 'general';
  for (const sectionEl of content.querySelectorAll<HTMLElement>(':scope > section')) {
    let visible = 0;
    for (const r of sectionEl.querySelectorAll<HTMLElement>('.row')) {
      const match = !q || `${r.dataset.search ?? ''} ${r.textContent ?? ''}`.toLowerCase().includes(q);
      r.classList.toggle('hidden-by-filter', !match);
      if (match) visible++;
    }
    total += visible;
    sectionEl.classList.toggle('hidden-by-filter', q ? visible === 0 : sectionEl.id !== view);
  }
  content.classList.toggle('searching', !!q);
  summary.textContent = q ? (total ? tr('Risultati per “{0}”', filter.value.trim()) : tr('Nessuna impostazione trovata per “{0}”.', filter.value.trim())) : '';
  for (const a of document.querySelectorAll<HTMLAnchorElement>('.nav a')) {
    const on = !q && a.hash === `#${view}`;
    a.classList.toggle('active', on);
    if (on) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
}

translateDom(document.body);
hydrateIcons();
document.getElementById('logo')?.append(logoMark(28));
filter.addEventListener('input', applyFilter);
window.addEventListener('hashchange', () => {
  filter.value = '';
  applyFilter();
});
// Changes from elsewhere (the panel, another settings tab): redraw unless someone is typing here.
onStoreChange(() => {
  if (ownUpdates > 0) {
    ownUpdates--;
    return;
  }
  const active = document.activeElement;
  if (active instanceof HTMLInputElement && (active.type === 'text' || active.type === 'password' || active.type === 'search')) return;
  void render();
});
await render();
