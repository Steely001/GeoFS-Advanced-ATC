# Hybrid AI ATC — Deployment and Operations

This companion service is required for the AI Ground/Tower features in GeoFS ATC Desk 4.25.0.

The userscript does **not** contain a Gemini API key. The key stays in a Cloudflare Worker secret. Pilots do not need a personal API key, account, bearer token, or extra configuration once the project maintainer publishes a userscript containing the Worker URL.

> **Simulation only.** This is an experimental role-play assistant for GeoFS. It is not a real ATC system and must not be used for real-world aviation, navigation, runway operations, separation or emergency response.

## 1. Architecture

```text
GeoFS Live Map (one elected dispatcher per loaded airport)
       |
       | HTTPS request (airport, service, pilot message, limited context)
       v
Cloudflare Worker (public endpoint; credentials remain server-side)
       |
       +--> Durable Object / SQLite rate limits
       |
       +--> Gemini Developer API: gemini-3.5-flash-lite
       |
       v
Validated short reply (JSON)
       |
       v
Cloudflare Durable Object private voice channel (recipient-keyed WebSocket)
       |
       +--> only the matching ATC Desk simulator client receives audio + top subtitle
       +--> AI replies are never posted to GeoFS multiplayer chat
```

AI-generated replies are delivered through the separate private voice channel and are not posted to GeoFS chat. The pilot request that triggers the AI is still detected from the existing frequency-tagged pilot chat message, so pilot-originated requests may remain visible. Human ATC transmissions continue to use the existing GeoFS chat/COM path. The recipient hash is pseudonymous routing metadata, not cryptographic authentication.

## 2. Create the Gemini API key

1. A project maintainer should create/select the project used for this community service.
2. Create a Gemini API key in Google AI Studio.
3. Keep the key private. Do not paste it into the userscript, README, GitHub Issues, Discord, or any public repository file.
4. Review the current Gemini API pricing, free-tier data-use terms and request limits before enabling the endpoint. On the free tier, submitted content may be used to improve Google products; the paid tier states that submitted content is not used for product improvement. See the [official Gemini API pricing page](https://ai.google.dev/gemini-api/docs/pricing).

The request context contains the pilot's public role-play message, callsign, approximate in-simulator aircraft state, airport chart facts, frequency and a pseudonymous pilot reference. Do not add real personal, medical, financial or other sensitive information to ATC messages.

The API key and any billing configuration should be managed by the project owner or a responsible adult/administrator. Do not share account credentials with pilots.

## 3. Deploy the Cloudflare Worker

Prerequisites:

- A Cloudflare account with Workers enabled.
- Node.js LTS and npm/npx.
- Wrangler CLI (the commands below use `npx wrangler`).
- The Gemini API key from step 2.

From the repository root, enter the Worker directory (the directory containing `worker.mjs` and `wrangler.toml`):

```bash
cd ai-worker
npx wrangler login
npx wrangler secret put GEMINI_API_KEY
npx wrangler deploy
```

When prompted by `wrangler secret put`, paste the Gemini key into the terminal prompt. It is stored as a Worker secret and is not written into `wrangler.toml`.

The `wrangler.toml` file creates the `AI_RATE_LIMITER` binding and its SQLite-backed `GeoFSRateLimiter` Durable Object migration (`v1`), plus the `AI_PRIVATE_CHANNEL` binding and its `GeoFSAiPrivateChannel` Durable Object migration (`v2`). The starter limits are:

| Limit | Default |
|---|---:|
| Requests per pseudonymous pilot | 12 / hour |
| Requests per IP address | 30 / hour |
| Requests for the whole community | 500 / day |
| Requests for the whole community | 5,000 / month |

These are request-count caps, not guaranteed monetary caps. Adjust them downward before public launch if necessary. Also configure usage monitoring/budget alerts with the model provider. A budget alert is not necessarily a hard stop, so the Worker limits remain important.

Wrangler prints the deployed Worker URL. Its endpoint will look like:

```text
https://geofs-atc-ai.<your-account-subdomain>.workers.dev/v1/respond
```

Test the health route in a browser:

```text
https://geofs-atc-ai.<your-account-subdomain>.workers.dev/health
```

A healthy response should contain `"ok":true`, `"service":"geofs-atc-ai"` and the model name. If it reports an error, check the Worker secret, Durable Object binding and deployment logs.

## 4. Connect the userscript to the Worker

Return to the repository root, then open the userscript:

```bash
cd ..
```

Open `GeoFS_ATC_Desk_v4.25.user.js` and find:

```js
const AI_ATC_ENDPOINT = 'https://YOUR-AI-WORKER.workers.dev/v1/respond';
```

Replace the placeholder with your deployed URL, retaining `/v1/respond`:

```js
const AI_ATC_ENDPOINT = 'https://geofs-atc-ai.<your-account-subdomain>.workers.dev/v1/respond';
```

Run a syntax check before publishing:

```bash
node --check GeoFS_ATC_Desk_v4.25.user.js
```

Publish the configured userscript and distribute it to pilots. **Do not add `GEMINI_API_KEY` to this file.** Pilots need only the configured userscript; they do not enter a token or configure a cloud account.

## 5. Airport and dispatcher workflow

For AI operation at an airport:

1. At least one signed-in `map.php` Live Map session must have ATC Desk 4.25 active.
2. Load the airport ICAO in the AIRPORT tab.
3. Wait until both the airport communication frequencies and the airport surface chart have loaded.
4. Keep that Live Map tab open. Eligible Live Map sessions elect one AI dispatcher for that airport using GeoFS multiplayer control frames.
5. The ATC tab should report `AI DISPATCHER ACTIVE` or `AI DISPATCHER ONLINE`.

The elected dispatcher sends a heartbeat every 10 seconds. Its 35-second lease expires if the tab closes or multiplayer stops. Another eligible Live Map session can then become dispatcher. The dispatcher is a browser tab, not a separate always-on cloud process.

Pilots also need the configured 4.25 userscript active on `geofs.php` for the private AI voice WebSocket connection. The client connects using a pseudonymous hash of its local GeoFS multiplayer/account ID. AI replies are never sent through GeoFS chat and are not added to the ATC Desk chat transcript: they appear only as local ATC voice and the top-of-screen subtitle on the addressed pilot's simulator. Human ATC text and pilot-originated requests retain the existing chat behavior.

## 6. Human priority and AI scope

- Human control is checked before an AI request is sent and checked again after the model responds. If a human claims the same airport/service/frequency during model latency, the AI response is discarded.
- Human presence uses the existing per-position `GAF23` lease. AI dispatcher election uses `GAF24`.
- The first AI release supports only **GROUND** and **TOWER**.
- The Tower AI is informational only. Takeoff, landing, line-up, runway entry/crossing/vacating, go-around, emergency and other runway-operation requests are referred to a human. It never issues those clearances.
- Ground can form a taxi-to-holding-point message only when a path exists in the loaded community chart's taxi-network graph and a matching chart holding point is present. It ends with **HOLD SHORT**. This calculation does not validate live traffic, runway occupancy, airport closures, one-way constraints or official procedures; treat it as an in-simulator chart-derived suggestion only. If a path cannot be established, the AI asks for missing information and tells the pilot to remain in position.
- Requests are considered only when the pilot's position data is fresh and falls within the local range checks (Ground: 2.5 NM / 2,500 ft; Tower: 12 NM / 12,000 ft).
- Approach, Departure and Center/Control are not AI-controlled in this release.
- Emergency communications are not handled by the AI. The system asks for a human controller.

## 7. Public endpoint security notes

The Worker accepts browser requests from `https://beta.geo-fs.com` and applies request-size checks, message validation, fixed service/model limits, per-pilot/per-IP limits and global daily/monthly caps.

**CORS origin checks are not authentication.** A non-browser HTTP client can forge an `Origin` header, and the pilot hash is visible in the request. The protections above reduce accidental and casual abuse; they do not prove a request came from an unmodified official userscript. Monitor usage, keep quotas conservative, and disable or redeploy the Worker if abuse is detected. Do not describe the public endpoint as abuse-proof.

The Worker does not persist complete pilot prompts or generated replies in its own application database. Cloudflare may retain platform-level logs according to its service settings, and Google's API data-use terms depend on the selected billing tier.

## 8. Local tests

The repository includes Node.js tests for the Worker. Run them from the `ai-worker/` directory:

```bash
cd ai-worker
node --test tests/worker.test.mjs
```

These are local mocked tests. They do not prove a live Gemini API call or an in-GeoFS multiplayer session. Before public release, the maintainer should test with a real deployed Worker, two GeoFS accounts, a human takeover, and an unstaffed airport position.

## 9. Troubleshooting

### `AI ATC not configured`

The userscript still contains the placeholder endpoint. Deploy the Worker, set `AI_ATC_ENDPOINT` to the real Worker URL, and publish the configured userscript.

### `AI Worker unavailable` or `/health` returns 503

Check `GEMINI_API_KEY`, `AI_RATE_LIMITER`, `AI_PRIVATE_CHANNEL`, both Durable Object migrations (v1 and v2), and Cloudflare Worker logs.

### `AI dispatcher waiting for airport data`

Load both the ICAO frequency list and the matching airport chart. Keep at least one signed-in Live Map tab open.

### AI does not answer a pilot

Check that the pilot uses version 4.25, sent a frequency-tagged message on a supported Ground or Tower service, has fresh player data and is within the service range. A human controller on that exact position suppresses AI replies. Messages outside the request keyword filter are ignored.

### `429` response

A per-pilot, per-IP, daily or monthly request cap was reached. Wait for the relevant counter window to reset or have the project maintainer adjust the limits after checking usage.

### The pilot receives no AI voice or subtitle

Check that the 4.25 Worker has the `AI_PRIVATE_CHANNEL` Durable Object binding and v2 migration, and that the pilot uses the configured 4.25 userscript on `geofs.php`. The private channel uses a WebSocket keyed by the pilot ID hash. The pilot must have COM1 tuned to the AI service frequency and must interact once with the simulator to unlock browser audio. The AI reply will not appear in chat; check the Worker status and client console for private-channel connection errors.


## 10. Private AI voice channel behavior (4.25)

- The Live Map AI dispatcher still reads frequency-tagged pilot requests from GeoFS multiplayer chat.
- After the AI response is generated, the Live Map checks the human-position lease again. If a human has taken over, the reply is discarded.
- Otherwise, the dispatcher posts the response to `/v1/deliver`. It is not sent using `enqueueVirtualComTransmission` and is not submitted to `multiplayer.setChatMessage`.
- Each simulator client opens a WebSocket to `/v1/connect?recipientId=<pseudonymous-id>`. The Worker routes the payload only to sockets tagged with that same recipient ID.
- The client checks message age and COM1 frequency before showing the top subtitle and speaking the message. Messages expire after 30 seconds; they are dropped if the pilot was not tuned when they arrived.
- Human ATC transmissions remain unchanged and continue to use the existing GeoFS virtual COM/chat path.
- This is recipient-targeted transport, not end-to-end cryptographic privacy. The recipient ID is pseudonymous; do not treat it as a secret or use the feature for real-world or sensitive communications.
