# GeoFS ATC Desk 4.28.2 · Worker 4.28.4 — installazione e verifica

**GeoFS Beta 4.0 · AI ATC role-play only**

## Modifiche userscript 4.28.2 e Worker 4.28.4

- L'elenco delle frequenze mostra **una sola frequenza per servizio** e per aeroporto: una Tower, una Ground, una Approach, una Director, una Departure, una Clearance, una ATIS, ecc.
- Gli alias sono prima normalizzati (per esempio APP/ARR/APCH → APPROACH; DIR → DIRECTOR; CTR/ACC → CONTROL), poi viene scelta una sola frequenza canonica con ordinamento stabile.
- La Director (`DIR`) rimane un servizio distinto da Approach e Departure.
- Tower è meno rigida nel role-play: dati multiplayer o geometria pista mancanti/non aggiornati non bloccano automaticamente la risposta simulata. La risposta avvisa che la verifica del traffico è incompleta.
- Se i dati disponibili rilevano positivamente un altro aeromobile sulla superficie della pista, l'operazione simulata viene bloccata. Traffico vicino ma non sulla superficie genera un avviso, non un blocco automatico.
- Restano i controlli su pista non presente in carta e coerenza tra stato a terra/in volo e richiesta.
- L'AI adotta uno stile di role-play più collaborativo: riutilizza il contesto, evita domande ripetitive e propone indicazioni utili senza trasformare ogni dato facoltativo mancante in un blocco.
- Il Worker espone `workerBuild: "4.28.4"` su `/health` e nelle risposte AI, per riconoscere una distribuzione Cloudflare non aggiornata.

## 1. Pubblicazione Cloudflare Worker

1. Estrai il pacchetto.
2. Apri `ai-worker/worker.mjs`.
3. Nel repository GitHub sostituisci il file `ai-worker/worker.mjs` con quello del pacchetto.
4. Esegui il commit sul branch collegato a Cloudflare e attendi il deployment `Success`.
5. Apri `https://geofs-atc-ai.streamingfidelis.workers.dev/health` e verifica `ok: true`, `privatePanelChannel: true` e `workerBuild: "4.28.4"`.
   Il valore `workerBuild` deve essere `4.28.4`; se manca o è diverso, il Worker distribuito non è ancora allineato al repository.

Mantieni la configurazione precedente: non modificare `wrangler.toml`, binding, secret Gemini o migration Durable Object.

## 2. Aggiornamento Tampermonkey

1. Apri lo script GeoFS ATC Desk in Tampermonkey.
2. Sostituisci tutto il contenuto con `GeoFS_ATC_Desk_v4.28.2.user.js`.
3. Salva e disattiva eventuali copie precedenti.
4. Ricarica completamente GeoFS Beta 4.0.

## 3. Verifica delle frequenze

1. Apri la Live Map → AIRPORT e carica il codice ICAO.
2. Apri COMMS e controlla il selettore delle frequenze.
3. Verifica che ci sia **una sola riga per ciascun servizio**. Per esempio, anche se il database contiene più settori APP/ARR, il selettore mostrerà una sola frequenza APPROACH.
4. Verifica che `DIR` appaia come `DIRECTOR`, separato da APPROACH e DEPARTURE.
5. Controlla `Available:` e `Not listed in OurAirports:` per vedere quali servizi sono presenti nel dataset.

La frequenza scelta fra più record dello stesso servizio segue la priorità del tipo sorgente (quando disponibile) e poi un ordinamento stabile per frequenza e descrizione. È una semplificazione dell'interfaccia richiesta per questo addon: non implica che l'aeroporto reale abbia un solo settore o una sola frequenza.

Se un servizio non compare in `Available`, significa che il dataset caricato non fornisce un record riconosciuto per quel servizio in quell'aeroporto. Non viene creata una frequenza artificiale.

## 4. Test Tower più permissivo

Con un aeroporto caricato e una pista presente in carta, prova dal pannello AI:

```text
Tower, request landing clearance runway 09L.
```

La risposta deve essere radio-style e concisa: una clearance valida non deve contenere etichette come `Permissive GeoFS gameplay mode`, né dettagli tecnici su snapshot, geometria o dati mancanti.

Se i dati disponibili rilevano positivamente un aeromobile sulla superficie della pista, la richiesta deve essere bloccata indicando il traffico. Se il traffico è solo vicino alla pista, può comparire un breve avviso. Quando i dati sono assenti, non esporre la diagnostica interna nel messaggio al pilota.

Prova anche:

```text
Tower, request takeoff clearance runway 09L.
Tower, request departure clearance runway 27R while already airborne.
Tower, request line-up runway 09L.
Tower, request go-around.

La richiesta di departure/takeoff clearance mentre l'aereo è in volo deve essere rifiutata. La stessa richiesta a terra può essere gestita normalmente.
```

Usa identificativi pista realmente presenti nella carta dell'aeroporto caricato.

## 5. Verifica delle scritte e della separazione AI/Human

- Live Map: non devono più comparire il riepilogo `Dark high-contrast style`, la nota sui raster roads, il banner Cloudflare o il lungo paragrafo ATC.
- Simulatore: non devono più comparire il vecchio banner Cloudflare o l'etichetta `SIMULATION ONLY · NOT REAL ATC`.
- Pannello AI: le risposte non devono iniziare con `GEOFS SIM ATC`.
- Le conversazioni AI restano nel pannello privato; la chat GeoFS è riservata al controllore umano.
- Quando un umano prende la posizione esatta (ICAO/servizio/frequenza), l'AI deve cedere il posto.

## 6. Test locali

Con Node.js 20+ dalla cartella estratta:

```bash
node --check GeoFS_ATC_Desk_v4.28.2.user.js
node --check ai-worker/worker.mjs
node tests/userscript-static.test.mjs
node tests/frequency-parser.test.mjs
node tests/worker-simulation-atc.test.mjs
```

I test locali verificano il codice con dati simulati e risposte Gemini mockate; non sostituiscono il collaudo effettivo in GeoFS/Cloudflare.

## Nota di ambito

Tutte le autorizzazioni, risposte e verifiche descritte sono esclusivamente contenuti di role-play GeoFS. Non hanno validità né applicazione nell'aviazione reale.