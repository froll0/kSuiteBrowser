# Come si pubblica una versione

## 1. Prima

- La CI del commit da pubblicare è verde: typecheck, test unitari, build, test end-to-end su Linux, Windows e macOS,
  verifica di rete.
- `CHANGELOG.md`: la sezione «Prossima versione» diventa `## X.Y.Z` (diventerà il testo della release).
- `npm version X.Y.Z --no-git-tag-version`, commit, push.

## 2. Pubblicare

*Actions › CI › Run workflow* con l'opzione **release**. Solo se tutti i test passano (anche quelli end-to-end sui tre
sistemi e la verifica di rete) la CI crea la bozza con le note del CHANGELOG, compila e firma
(se i certificati sono nei secrets) gli installer dei tre sistemi, li carica con i file per l'aggiornamento automatico e
pubblica la release. Se un passo fallisce, rilanciando si riparte da zero (la bozza viene sostituita). Una versione già pubblicata non
viene mai ricompilata: per una correzione serve un nuovo numero di versione.

## 3. Prove a mano (prima di una versione importante e sempre per la 1.0)

Su Windows 11, macOS (Apple Silicon; se possibile anche un Mac Intel) e una Linux (Ubuntu o Fedora), con un profilo nuovo e con uno della versione
precedente:

- [ ] Installazione senza avvisi (con la firma) e primo avvio con la pagina di benvenuto
- [ ] Aggiornamento automatico dalla versione precedente (dati, schede e password ancora lì)
- [ ] Importazione da Chrome, Edge e Firefox installati (password comprese; su macOS compare la richiesta del portachiavi)
- [ ] Salvataggio e compilazione di una password, di un codice 2FA, di un indirizzo, di una carta (anche su un negozio
      con Stripe)
- [ ] Netflix o Spotify dopo *Attiva e riavvia* (Widevine)
- [ ] Barra a scomparsa, pulsanti della finestra, schermo intero, picture-in-picture
- [ ] Contenitori, gruppi, spazi di lavoro, un secondo profilo
- [ ] Sincronizzazione tra due computer
- [ ] Lettore di schermo: NVDA su Windows e VoiceOver su macOS leggono schede, barra degli indirizzi e impostazioni;
      tutto raggiungibile da tastiera
- [ ] Un arresto anomalo provocato (*Gestione attività* › termina il processo di una scheda) compare nell'elenco

## Aggiornare Electron (correzioni di sicurezza)

Ogni lunedì la CI controlla l'Electron di castlabs. Se ce n'è uno nuovo apre una issue e prepara un ramo già
aggiornato e provato su Linux (la correzione della stessa versione principale, se esiste), proposto come pull request.
Perché la CI possa aprirla serve *Settings › Actions › General › Allow GitHub Actions to create and approve pull
requests*; altrimenti il link per aprirla arriva nella issue. Poi: unirla, controllare che la CI sia verde sui tre sistemi, pubblicare una versione
correttiva. A mano: `node scripts/update-electron.mjs [versione]`.

## Firma del codice

Aggiungere ai secrets del repository `CSC_LINK` e `CSC_KEY_PASSWORD` (certificato Windows `.pfx` o macOS `.p12` in
base64) e, per la notarizzazione Apple, `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID`. Le build successive
sono firmate senza altre modifiche.

Con entrambi i sistemi servono due certificati diversi: il Developer ID Application di Apple (`.p12`) in `CSC_LINK`
e `CSC_KEY_PASSWORD`, quello di Windows (`.pfx`) in `WIN_CSC_LINK` e `WIN_CSC_KEY_PASSWORD`. Velo su Electron e Velo
su Gecko usano gli stessi secrets (per Gecko si possono anche dare a parte `MAC_CSC_LINK` e `MAC_CSC_KEY_PASSWORD`).
Per trasformare un file in base64: `base64 -i certificato.p12 | pbcopy` (macOS) o
`[Convert]::ToBase64String([IO.File]::ReadAllBytes("certificato.pfx"))` (PowerShell).

## Velo su Gecko

Workflow «Gecko build» dalla scheda Actions, con tutti e tre i sistemi e **release** attivo. Pubblica solo se passano
tutti i test (interfaccia, pannello, migrazione, Widevine) sulle build già firmate.

- **channel `preview`**: pre-release `gecko-vX.Y.Z` (versione in `gecko/VERSION`), proposta solo a chi usa già
  Velo su Gecko.
- **channel `stable`**: la versione per tutti, segnata come ultima release. Il Velo su Electron (dalla 0.8.4) la
  riconosce, la annuncia con una barra che porta a Impostazioni › Passa a Velo su Gecko e smette di cercare
  aggiornamenti propri. Da usare solo con le build firmate e dopo le prove a mano qui sopra, sui tre sistemi.

Firma: Windows con `signtool` prima del pacchetto (zip e installer contengono file firmati, poi l'installer stesso);
macOS su un Mac con il runtime protetto e le autorizzazioni di Firefox (`gecko/build/macos-sign.sh`), immagine disco
firmata e notarizzata. Senza certificati Windows resta non firmato e macOS è firmato «ad hoc». **test_signing** prova
la firma di Windows con un certificato usa e getta: quella build non viene mai pubblicata.
