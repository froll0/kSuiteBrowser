# Velo su Gecko

Velo costruito sul sorgente di Firefox ESR invece che su Electron. Il piano completo è nel documento
«Velo su Firefox: piano di migrazione». Fase attuale: **2, base del fork**.

## Com'è fatto il fork

Non teniamo una copia del sorgente di Firefox: a ogni build si scarica il sorgente ufficiale della ESR e
`build/prepare.sh` lo trasforma in Velo.

| Cartella | Cosa contiene |
| --- | --- |
| `src/` | File nuovi di Velo, copiati nel sorgente alla stessa posizione. Oggi: in `browser/base/content/velo/`, l'interfaccia a schermo pieno (`velo-shell.{js,css}`) l'avviso di aggiornamento (`velo-update.js`) e il passaggio dal Velo su Electron (`velo-migrate.js`); in `browser/extensions/velo/`, i file di build dell'estensione interna |
| `patches/` | Modifiche ai file di Firefox, il più piccole possibile (si riapplicano a ogni nuova ESR). Oggi: `0001-velo-shell.patch`, che carica i file di Velo in `browser.xhtml` e li impacchetta; `0002-velo-extension.patch`, che aggiunge l'estensione interna alla build |
| `extension/` | L'estensione interna di Velo: il pannello Infomaniak nella barra laterale (Home, IA, kDrive, Mail, Agenda, Download), la nuova scheda (`src/pages/newtab`), il blocco di pubblicità e tracker, le impostazioni di Velo (con le scelte di privacy applicate a Firefox) e la ricerca unificata (`src/pages/search`, dalla barra degli indirizzi con «v» e uno spazio). Rende DuckDuckGo il motore della barra degli indirizzi. Riusa il codice di Velo su Electron (`src/api`, `src/shared`, `src/renderer/panel.ts`) tramite un ponte sulle API delle estensioni (`extension/src/bridge.ts`; `extension/src/pages.ts`, `newtab.ts` e `search.ts` per le pagine di `src/pages`) |
| `VERSION` | La versione di Velo su Gecko (diventa la preferenza `velo.version` e il tag `gecko-vX.Y.Z`) |
| `NOTES.md` | Le novità della prossima versione: finiscono nelle note della release |
| `branding/` | Icone di Velo per Linux, Windows e macOS |
| `build/` | `prepare.sh` (marchio, file, patch, preferenze), `apply-branding.sh`, `velo-prefs.js` (impostazioni predefinite di Velo), `mozconfig` |
| `e2e/` | Test end-to-end sull'eseguibile, tramite Marionette (l'automazione di Firefox) |
| `drm-check/` | Prova di riproduzione di un video protetto con Widevine |
| `prototype/` | La stessa interfaccia caricata in un Firefox ufficiale, per provarla senza compilare |

Regola: il comportamento di Velo sta in `src/`; le patch si limitano a collegarlo a Firefox.

## Build

Workflow **«Gecko build»** (a mano dalla scheda Actions; dura ore): compila per Linux x64, Windows x64 e
macOS arm64, poi su ciascun sistema esegue i test end-to-end e la prova del DRM sull'eseguibile prodotto.
I pacchetti sono negli artefatti `velo-<sistema>`: archivio per Linux, installer (`-setup.exe`) e zip per Windows, dmg per macOS.

## Estensione interna

Le funzioni di Velo che non toccano il motore stanno in un'estensione inclusa nel browser come quelle di
Firefox (`resource://builtin-addons/velo/`): non si può disinstallare e non richiede firma. Il pulsante
di Velo nel dock apre il pannello nella barra laterale, a destra. Il token Infomaniak resta nel profilo.

```sh
cd gecko/extension && npm ci && node build.mjs     # dist/, che prepare.sh copia nel sorgente
npx tsc -p .                                       # controllo dei tipi
```

Per provarla senza compilare Velo, i test la installano in un Firefox ESR (`xpinstall.signatures.required`
falso, ammesso solo dalle ESR) e la fanno parlare con il server Infomaniak finto di `e2e/mock-infomaniak.cjs`.

## Passaggio dal Velo su Electron

Al primo avvio `velo-migrate.js` legge il profilo principale del Velo su Electron (la cartella `Velo` dei
dati delle app: `~/.config/Velo`, `%APPDATA%\Velo`, `~/Library/Application Support/Velo`) e porta qui
preferiti e cronologia (in quelli di Firefox), le impostazioni di Velo e il token (nell'estensione). I segreti
protetti dal portachiavi del sistema li prepara il Velo su Electron, su richiesta (Impostazioni › Passa a
Velo su Gecko, `src/main/gecko-handoff.ts`), nel file `gecko-handoff.json`: token, password, indirizzi e
carte, che Velo su Gecko importa e cancella. Le chiavi dei codici a due fattori, che Firefox non gestisce,
restano nell'estensione. Una sola volta: stato nella preferenza `velo.migration.state`.

Velo su Gecko tiene i suoi profili in `Velo/Gecko` (`MOZ_APP_PROFILE`, patch `0003-velo-profile-folder.patch`), accanto ai dati del
Velo su Electron.

## Rete: niente Google, solo i servizi previsti

`velo-prefs.js` spegne la navigazione sicura (usa Google: al suo posto le liste anti-phishing di Velo
nell'estensione, `extension/src/threats.ts`), Widevine finché un sito non lo chiede e la persona non lo attiva,
la posizione dal servizio di Google, e i servizi di Mozilla che non riguardano la sicurezza (account e
sincronizzazione, push, regione, controlli di connessione, suggerimenti, promozioni, chatbot). Restano i servizi
di sicurezza di Mozilla (certificati ed estensioni revocati, impostazioni firmate, elenco dei componenti media).
`e2e/net_audit.py` avvia Velo con un profilo nuovo, senza automazione, e fallisce se contatta Google o un host
non previsto: gira nella CI dopo i test.

## Aggiornamenti

Velo non si aggiorna da solo: una volta al giorno chiede a GitHub l'elenco delle release e, se trova un
tag `gecko-vX.Y.Z` più recente della propria `velo.version`, mostra una barra in cima alla pagina con
«Scarica» (il pacchetto del proprio sistema) e «Più tardi». Si spegne con `velo.update.enabled = false`.

Per pubblicare: alza `gecko/VERSION`, poi lancia «Gecko build» con **release** attivo e tutti e tre i
sistemi. Se tutti i test passano, il workflow crea la pre-release `gecko-vX.Y.Z` con i pacchetti. È una
pre-release non marcata «latest», così il Velo su Electron, che legge solo le release normali, la ignora.

In locale (Linux, servono parecchie ore e circa 40 GB):

```sh
curl -LO https://archive.mozilla.org/pub/firefox/releases/153.9.0esr/source/firefox-153.9.0esr.source.tar.xz
tar xJf firefox-153.9.0esr.source.tar.xz && cd firefox-153.9.0
/percorso/di/velo/gecko/build/prepare.sh /percorso/di/velo
./mach --no-interactive bootstrap --application-choice browser && ./mach build && ./mach run
```

## Test

```sh
pip install -r gecko/e2e/requirements.txt
VELO_BIN=/percorso/di/velo VELO_BRANDED=1 python -m unittest -v gecko/e2e/test_shell.py gecko/e2e/test_panel.py gecko/e2e/test_migration.py
cd gecko/drm-check && npm ci && node run.mjs /percorso/di/velo
```

## Prototipo su Firefox ufficiale

`prototype/install.sh <cartella di Firefox>` (su macOS `Firefox.app/Contents/Resources`) installa in un
Firefox ESR l'interfaccia di `src/` e le impostazioni di `build/velo-prefs.js`, caricate all'avvio dalla
configurazione automatica (`velo.cfg`). Il workflow «Gecko phase 1» ne prepara i pacchetti
(`velo-prototipo-<sistema>`) e ripete la prova del DRM su Firefox ufficiale.

- Usa un profilo suo, separato da quello del Firefox già installato.
- Su macOS l'app modificata non è più firmata: la prima volta serve `xattr -cr "Velo prototipo.app"`.

## Risultati della fase 1 (20 dicembre 2026)

- Il server dei componenti di Mozilla offre Widevine alla distribuzione «velo» per Windows x64 e ARM,
  macOS Intel e Apple Silicon, Linux x64; non per Linux ARM, per cui Google non lo produce.
- Un video protetto con Widevine si riproduce su Windows x64, macOS arm64 e Linux x64 (Firefox ESR 153.9).
- L'interfaccia a schermo pieno funziona su Firefox vero, provata con il mouse.
