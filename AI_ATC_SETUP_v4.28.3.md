# GeoFS ATC Desk 4.28.3 — installazione e verifica

**GeoFS Beta 4.0 · userscript 4.28.3 · AI Worker 4.28.5**

## Modifiche

- L'AI può trasferire il pilota a un altro servizio ATC usando una handoff strutturata.
- Il Worker restituisce servizio e frequenza canonica presi dall'elenco dell'aeroporto; non usa frequenze inventate dal modello.
- Il client ricontrolla il target contro le frequenze caricate e sintonizza automaticamente la COM1 nativa di GeoFS.
- Dopo la sintonia, il pannello aggiorna il servizio AI mantenendo lo stesso aeroporto.
- Handoff non avviene se il servizio non ha una frequenza pubblicata o se la radio non conferma il cambio.

## Pubblicazione Cloudflare Worker

1. Aggiorna `ai-worker/worker.mjs` sul branch `main` collegato a Cloudflare.
2. Verifica che il deployment Cloudflare risulti `Success`.
3. Apri `https://geofs-atc-ai.streamingfidelis.workers.dev/health` e controlla `ok: true` e `workerBuild: "4.28.5"`.
4. Non modificare `wrangler.toml`, binding, secret Gemini o migration Durable Object.

## Aggiornamento Tampermonkey

1. Apri lo script GeoFS ATC Desk in Tampermonkey.
2. Sostituisci tutto il contenuto con `GeoFS_ATC_Desk_v4.28.3.user.js`.
3. Disattiva eventuali copie precedenti e ricarica completamente GeoFS Beta 4.0.

## Collaudo handoff

1. Carica un aeroporto che abbia sia Ground sia Tower nell'elenco delle frequenze.
2. In GeoFS, sintonizza COM1 su Ground e invia una richiesta che richieda il servizio Tower.
3. La risposta di Ground deve indicare la frequenza pubblicata di Tower e COM1 deve cambiare automaticamente.
4. Verifica che il pannello mostri ora il servizio Tower e che il successivo messaggio del pilota venga indirizzato alla nuova frequenza.
5. Ripeti il test da Tower a Ground.
6. Prova anche un aeroporto privo della frequenza del servizio richiesto: COM1 non deve cambiare.

Se GeoFS non conferma il cambio della radio, il pannello segnala la frequenza esatta da selezionare manualmente. Il sistema non finge che il cambio sia riuscito.

## Test locali

Con Node.js 20+ dalla cartella del repository:

```bash
node --check GeoFS_ATC_Desk_v4.28.3.user.js
node --check ai-worker/worker.mjs
node tests/userscript-static.test.mjs
node tests/frequency-parser.test.mjs
node tests/worker-simulation-atc.test.mjs
```

I test usano risposte Gemini simulate. Il test della sintonia COM1 effettiva richiede GeoFS Beta 4.0 in esecuzione.

## Ambito

Le comunicazioni e i cambi frequenza sono funzioni di role-play nel simulatore GeoFS e non hanno validità nell'aviazione reale.