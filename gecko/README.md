# Velo su Gecko: fase 1

Prova di fattibilità del passaggio da Electron (Chromium) a un fork di Firefox. Il piano completo è nel
documento «Velo su Firefox: piano di migrazione». Questa cartella contiene le tre prove della fase 1.

## 1. DRM (Widevine): `drm-check/`

Domanda: un browser basato su Firefox che non è Firefox riceve Widevine e riproduce video protetto
(Netflix, Disney+, Spotify web)?

`run.mjs` avvia Firefox con un profilo nuovo che si presenta al server dei componenti di Mozilla come
distribuzione «velo» (l'indirizzo che userà il fork), apre `page.html` e riproduce un video di prova
cifrato con Widevine (quello pubblico del lettore Shaka).

```sh
cd gecko/drm-check && npm ci
node run.mjs /percorso/di/firefox [schermata.png]
```

Esito (Firefox ESR 153.9, 20 dicembre 2026): **il video parte su Windows x64, macOS arm64 e Linux x64**.
Il server di Mozilla offre Widevine anche a «velo», per tutte le piattaforme di Velo tranne Linux ARM,
per cui Google non lo produce.

Restano da verificare con il fork vero (fase 2): l'eseguibile firmato da noi su Windows e macOS, e Netflix
con un account.

## 2. Interfaccia a schermo pieno: `prototype/`

Il prototipo dell'interfaccia approvata nel mockup, su Firefox vero e senza ricompilarlo. Firefox lo
carica a ogni avvio tramite la configurazione automatica (`defaults/pref/velo-autoconfig.js` → `velo.cfg`).
La pagina occupa tutta la finestra e i comandi compaiono ai bordi:

- in basso: schede, barra degli indirizzi (suggerimenti verso l'alto) e menu;
- a sinistra «indietro», a destra «avanti»: il pulsante segue il mouse;
- in alto: «Aggiorna» e i pulsanti della finestra.

Con la tastiera: Ctrl+L apre la barra in basso; Alt+← e Alt+→ restano come in Firefox.

Per provarlo: workflow «Gecko phase 1» → artefatto `velo-prototipo-<sistema>`. Oppure copiare il
contenuto di `prototype/` nella cartella di Firefox ESR (su macOS in `Firefox.app/Contents/Resources/`).

- Usa un profilo suo, separato da quello del Firefox già installato.
- Su macOS l'app modificata non è più firmata: la prima volta serve `xattr -cr "Velo prototipo.app"`.
- È un prototipo: nel fork lo stesso codice diventa parte dell'interfaccia, non uno script caricato all'avvio.

## 3. Build con il marchio Velo: `build/`

Il sorgente di Firefox ESR compilato come Velo: `apply-branding.sh` parte dal marchio «unofficial» di
Mozilla e mette nome e icone di Velo; `mozconfig` dà al programma il nome `velo` e toglie la segnalazione
dei crash e gli aggiornamenti di Mozilla (Velo avrà i suoi). `prototype/distribution/distribution.ini`
presenta Velo al server dei componenti come distribuzione «velo».

Workflow «Gecko build» (a mano, dura ore): compila per Linux x64, aggiunge il prototipo dell'interfaccia,
carica il pacchetto come artefatto e ripete la prova del DRM sull'eseguibile prodotto. Windows e macOS
arrivano nella fase 2, insieme alla firma del codice.
