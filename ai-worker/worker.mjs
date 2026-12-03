const ALLOWED_ORIGIN = 'https://beta.geo-fs.com';
const SERVICE_NAME = 'geofs-atc-ai';
const DEFAULT_MODEL = 'gemini-3.5-flash-lite';
const MAX_BODY_BYTES = 16 * 1024;
const MAX_REPLY_CHARS = 150;
const PRIVATE_MESSAGE_TTL_MS = 30_000;
const PRIVATE_PENDING_PER_RECIPIENT = 12;
const PRIVATE_PER_RECIPIENT_HOURLY = 20;
const PRIVATE_PER_IP_HOURLY = 80;
const PRIVATE_DAILY_LIMIT = 1000;
const PRIVATE_MONTHLY_LIMIT = 10000;

const CORS_BASE = {
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '86400',
  'Vary': 'Origin'
};

const AI_SYSTEM_INSTRUCTION = `You are the short-message radio assistant for a fictional GeoFS flight-simulator ATC roleplay.
This is a GAME SIMULATION ONLY. You are not a real air-traffic controller and must never imply real-world authority.
Return only the JSON object requested by the response schema.

Global rules:
- Use concise, natural aviation English and the pilot's callsign when helpful.
- Use only facts included in the supplied airport, aircraft, route and METAR context. Never invent runway identifiers, frequencies, taxiways, gates, weather, QNH, headings, altitudes, traffic or clearances.
- If a request is unclear or unrelated to the selected service, choose decision=ignore or ask one short clarification.
- Never handle MAYDAY, PAN-PAN, distress or emergency situations. Choose human_required.
- Never issue or imply takeoff, landing, line-up, runway-entry, runway-crossing, runway-vacating or go-around clearances. Those always require a human controller.

GROUND rules:
- You may acknowledge a request, ask for a missing stand/gate or intended runway, or say to remain in the current position while information is checked.
- Never invent or improvise a taxi route. A separate local chart-graph validator may provide a route marked routeVerified=true; the client, not you, constructs the route message from that validated data.
- A normal request such as 'Ground, request taxi to runway 27' is a standard GROUND request. Do NOT choose human_required for ordinary taxi-to-runway, taxi-information, pushback, startup, stand or parking requests.
- When routeVerified is true and routeLevel is complete, the client will construct the route to the charted holding point from the connected taxiway graph.
- When routeVerified is true and routeLevel is partial, the client has verified a connected route only to a mapped taxiway node outside and near the requested runway surface. Never call that node a holding point or imply a runway clearance; the client tells the pilot to stop there and not enter the runway.
- When routeVerified is false or absent, do not invent taxiways, destinations or holding points. Explain the specific chart limitation and request only the missing information needed to continue.
- Use human_required on GROUND only for emergencies or explicit runway operations that require a human Tower controller, such as runway crossing, runway entry/vacating or line-up.
- When either complete or partial route data is supplied, keep your own reply concise; the client constructs the route instruction deterministically from the chart graph.

TOWER rules:
- You may provide concise informational replies only when the exact information is present in the supplied METAR or airport context.
- If the message asks for takeoff, landing, line-up, runway crossing/entry/vacating, go-around or any runway clearance, choose human_required.
- If you cannot verify a requested fact, say that a human controller is needed or choose human_required.

Output contract:
- decision must be exactly one of: respond, ignore, human_required.
- reply must be plain text, at most 150 characters, with no markdown, quotes, prefixes such as 'AI:', or invented details.
- For ignore, reply must be an empty string.`;

function corsHeaders(origin) {
  if (origin !== ALLOWED_ORIGIN) return {};
  return { ...CORS_BASE, 'Access-Control-Allow-Origin': ALLOWED_ORIGIN };
}

function jsonResponse(body, status, origin) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders(origin),
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff'
    }
  });
}

function cleanText(value, maxLength) {
  return String(value ?? '')
    .replace(/[\u0000-\u001f\u007f<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function validatePayload(input) {
  if (!isObject(input)) return { ok: false, error: 'Request must be a JSON object.' };
  const icao = cleanText(input.icao, 4).toUpperCase();
  const service = cleanText(input.service, 12).toUpperCase();
  const frequency = cleanText(input.frequency, 8);
  const pilotId = cleanText(input.pilotId, 16);
  const pilotMessage = cleanText(input.pilotMessage, 220);
  const callsign = cleanText(input.callsign, 24);
  if (!/^[A-Z0-9]{4}$/.test(icao)) return { ok: false, error: 'Invalid ICAO.' };
  if (!['GROUND', 'TOWER'].includes(service)) return { ok: false, error: 'Unsupported ATC service.' };
  if (!/^1\d\d\.\d{3}$/.test(frequency)) return { ok: false, error: 'Invalid COM frequency.' };
  if (!/^[a-z0-9]{1,16}$/i.test(pilotId)) return { ok: false, error: 'Invalid pilot reference.' };
  if (!pilotMessage || pilotMessage.length < 3) return { ok: false, error: 'Pilot message is empty.' };

  const aircraftIn = isObject(input.aircraft) ? input.aircraft : {};
  const airportIn = isObject(input.airport) ? input.airport : {};
  const routeIn = isObject(input.groundRoute) ? input.groundRoute : {};
  const aircraft = {
    type: cleanText(aircraftIn.type || 'Unknown', 48),
    altitudeFt: Number.isFinite(Number(aircraftIn.altitudeFt)) ? Math.max(-2000, Math.min(80000, Number(aircraftIn.altitudeFt))) : null,
    speedKnots: aircraftIn.speedKnots == null || !Number.isFinite(Number(aircraftIn.speedKnots)) ? null : Math.max(0, Math.min(1500, Number(aircraftIn.speedKnots))),
    heading: aircraftIn.heading == null || !Number.isFinite(Number(aircraftIn.heading)) ? null : ((Number(aircraftIn.heading) % 360) + 360) % 360
  };
  const distanceFromAirportNm = Number.isFinite(Number(input.distanceFromAirportNm))
    ? Math.max(0, Math.min(200, Number(input.distanceFromAirportNm))) : null;

  const airport = {
    icao,
    name: cleanText(airportIn.name || icao, 100),
    runways: Array.isArray(airportIn.runways) ? airportIn.runways.map(v => cleanText(v, 6)).filter(v => /^[0-9]{1,2}[LRC]?$/i.test(v)).slice(0, 40) : [],
    taxiways: Array.isArray(airportIn.taxiways) ? airportIn.taxiways.map(v => cleanText(v, 12).toUpperCase()).filter(Boolean).slice(0, 50) : [],
    gates: Array.isArray(airportIn.gates) ? airportIn.gates.map(v => cleanText(v, 16)).filter(Boolean).slice(0, 40) : [],
    holdingPoints: Array.isArray(airportIn.holdingPoints) ? airportIn.holdingPoints.slice(0, 40).map(v => ({
      label: cleanText(v?.label, 32), detail: cleanText(v?.detail, 48)
    })).filter(v => v.label || v.detail) : [],
    metar: cleanText(airportIn.metar, 120)
  };

  const groundRoute = {
    routeVerified: routeIn.routeVerified === true,
    runway: cleanText(routeIn.runway, 6).toUpperCase(),
    taxiways: Array.isArray(routeIn.taxiways) ? routeIn.taxiways.map(v => cleanText(v, 12).toUpperCase()).filter(Boolean).slice(0, 8) : [],
    holdingPoint: cleanText(routeIn.holdingPoint, 48),
    routeLevel: ['complete', 'partial'].includes(cleanText(routeIn.routeLevel, 12)) ? cleanText(routeIn.routeLevel, 12) : (routeIn.routeVerified === true ? 'complete' : 'none'),
    destinationLabel: cleanText(routeIn.destinationLabel, 64),
    destinationDistanceFromRunwayNm: Number.isFinite(Number(routeIn.destinationDistanceFromRunwayNm)) ? Math.max(0, Math.min(2, Number(routeIn.destinationDistanceFromRunwayNm))) : null,
    reasonCode: cleanText(routeIn.reasonCode, 48),
    requestedStand: cleanText(routeIn.requestedStand, 12)
  };
  if (groundRoute.routeVerified && (!/^[0-9]{2}[LRC]?$/i.test(groundRoute.runway) || !groundRoute.taxiways.length)) {
    groundRoute.routeVerified = false;
    groundRoute.runway = '';
    groundRoute.taxiways = [];
    groundRoute.holdingPoint = '';
  }

  return {
    ok: true,
    value: {
      requestId: cleanText(input.requestId, 180),
      icao,
      airportName: cleanText(input.airportName || airport.name, 100),
      service,
      frequency,
      pilotId,
      callsign: callsign || 'Aircraft',
      pilotMessage,
      aircraft,
      distanceFromAirportNm,
      airport,
      groundRoute
    }
  };
}

function needsHumanTower(text) {
  return /\b(?:MAYDAY|PAN[- ]PAN|EMERGENCY|DISTRESS|take[- ]?off|departure clearance|ready for departure|land(?:ing)?|final|go[- ]?around|line[- ]?up|cross(?:ing)? runway|runway crossing|hold short|enter runway|vacate runway|cleared to|clearance|taxi|push ?back|startup|start[- ]?up|parking|stand|gate)\b/i.test(text);
}

function needsHumanEmergency(text) {
  return /\b(?:MAYDAY|PAN[- ]PAN|EMERGENCY|DISTRESS)\b/i.test(text);
}

function needsHumanGroundRunwayOperation(text) {
  return /\b(?:cross(?:ing)? runway|runway crossing|taxi across runway|enter runway|vacate runway|line[- ]?up|line up and wait|take[- ]?off clearance|landing clearance|go[- ]?around|cleared to land|cleared for takeoff)\b/i.test(text);
}

function isOrdinaryGroundTaxiRequest(text) {
  return /\b(?:taxi|push\s?back|startup|start[- ]?up|parking|stand|gate)\b/i.test(text)
    && !needsHumanEmergency(text) && !needsHumanGroundRunwayOperation(text);
}

function safeFallback(service, payload) {
  const call = payload.callsign ? `${payload.callsign}, ` : '';
  if (service === 'GROUND') {
    const message = payload.pilotMessage || '';
    const runwayMatch = message.match(/\b(?:runway|rwy)\s*(0?\d{1,2})\s*([LRC])?\b/i);
    const runway = runwayMatch
      ? `${String(Number(runwayMatch[1])).padStart(2, '0')}${String(runwayMatch[2] || '').toUpperCase()}`
      : '';
    const standMatch = message.match(/\b(?:stand|gate|parking(?:\s+stand)?)\s*(?:number|no\.?|#|at)?\s*([A-Z]?\d{1,4}[A-Z]?)\b/i);
    const stand = payload.groundRoute?.requestedStand || (standMatch ? standMatch[1].toUpperCase() : '');
    const reason = payload.groundRoute?.reasonCode || '';
    if (!runway) return `${call}please confirm your intended runway. Remain in position; no taxi route has been verified.`;
    if (reason === 'requested_stand_not_found') return `${call}runway ${runway} noted, but stand/gate ${stand || 'reported'} is not present in the loaded chart. Check its identifier and remain in position.`;
    if (reason === 'aircraft_not_near_reported_stand' || reason === 'requested_stand_has_no_coordinates') return `${call}runway ${runway} noted, but the reported stand cannot be matched to the aircraft position. Confirm the stand/gate and remain in position.`;
    if (reason === 'origin_not_connected_to_taxi_network') return `${call}runway ${runway} noted, but the aircraft position is not connected to the charted taxiway network. Confirm the charted stand/gate and remain in position.`;
    if (reason === 'no_matching_holding_point' || reason === 'holding_point_not_connected') return `${call}I could not find a charted holding point or safe nearby taxiway node for runway ${runway}. Confirm your position or use human Ground.`;
    if (reason === 'runway_geometry_missing') return `${call}runway ${runway} is listed but its chart geometry is missing. I cannot identify a safe nearby taxiway endpoint; confirm the runway or use human Ground.`;
    if (reason === 'no_safe_runway_adjacent_node') return `${call}the chart has no connected taxiway node safely outside the surface near runway ${runway}. Confirm your position or use human Ground.`;
    if (reason === 'no_connected_path') return `${call}no connected taxiway path toward runway ${runway} is present in the chart. Confirm your charted position or use human Ground.`;
    if (reason === 'no_named_taxiways') return `${call}a path exists, but its taxiways are not named clearly enough to report. No route can be verified; remain in position.`;
    if (!stand) return `${call}runway ${runway} noted. Please provide your current stand or gate exactly as shown on the airport chart. Remain in position; no route is pending.`;
    return `${call}stand ${stand} and runway ${runway} noted, but the charted route could not be verified from the current aircraft position. Remain in position; no taxi instruction is pending.`;
  }
  return `${call}request noted. A human Tower controller is required for runway instructions.`;
}

function parseModelText(data) {
  const text = data?.candidates?.[0]?.content?.parts
    ?.map(part => typeof part.text === 'string' ? part.text : '')
    .join('')
    .trim();
  if (!text) throw new Error('Gemini returned an empty response.');
  const withoutFence = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  return JSON.parse(withoutFence);
}

async function sha256Hex(value) {
  const bytes = new TextEncoder().encode(String(value));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map(x => x.toString(16).padStart(2, '0')).join('');
}

async function checkRateLimit(request, env, pilotId) {
  if (!env.AI_RATE_LIMITER) throw new Error('AI rate limiter binding is missing.');
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  const ipHash = await sha256Hex(ip);
  const stub = env.AI_RATE_LIMITER.get(env.AI_RATE_LIMITER.idFromName('geofs-ai-global'));
  const result = await stub.fetch('https://rate-limiter/check', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ipHash, pilotId })
  });
  if (!result.ok) throw new Error(`Rate limiter failed with HTTP ${result.status}.`);
  return result.json();
}

async function callGemini(payload, env) {
  if (!env.GEMINI_API_KEY) throw new Error('GEMINI_API_KEY secret is not configured.');
  const model = DEFAULT_MODEL;
  const requestContext = {
    airport: payload.airport,
    airportName: payload.airportName,
    service: payload.service,
    frequency: payload.frequency,
    callsign: payload.callsign,
    pilotMessage: payload.pilotMessage,
    aircraft: payload.aircraft,
    distanceFromAirportNm: payload.distanceFromAirportNm,
    groundRoute: payload.groundRoute
  };
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
  const apiResponse = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': env.GEMINI_API_KEY
    },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: AI_SYSTEM_INSTRUCTION }] },
      contents: [{ role: 'user', parts: [{ text: JSON.stringify(requestContext) }] }],
      generationConfig: {
        temperature: 0.15,
        maxOutputTokens: 180,
        responseMimeType: 'application/json',
        responseJsonSchema: {
          type: 'object',
          properties: {
            decision: { type: 'string', enum: ['respond', 'ignore', 'human_required'] },
            reply: { type: 'string' }
          },
          required: ['decision', 'reply'],
          additionalProperties: false
        }
      }
    })
  });
  if (!apiResponse.ok) {
    const detail = await apiResponse.text().catch(() => '');
    const error = new Error(`Gemini API HTTP ${apiResponse.status}.`);
    error.status = apiResponse.status;
    error.detail = detail.slice(0, 500);
    throw error;
  }
  const modelData = await apiResponse.json();
  const parsed = parseModelText(modelData);
  return { model, parsed };
}

function enforceOutput(payload, modelOutput) {
  const service = payload.service;
  const message = payload.pilotMessage;
  const ordinaryTaxiRouteRequest = service === 'GROUND'
    && /\b(?:request\s+(?:a\s+)?taxi|taxi\s+to\s+(?:runway|rwy)|request\s+taxi\s+route|taxi\s+information)\b/i.test(message)
    && !needsHumanGroundRunwayOperation(message) && !needsHumanEmergency(message);
  if (needsHumanEmergency(message) || (service === 'TOWER' && needsHumanTower(message))) {
    return { decision: 'human_required', reply: '' };
  }
  if (ordinaryTaxiRouteRequest && payload.groundRoute.routeVerified && payload.groundRoute.routeLevel === 'partial') {
    return { decision: 'respond', reply: 'A partial chart-verified taxi route to a mapped taxiway node is available; follow the stop instruction in the GeoFS panel.' };
  }
  if (ordinaryTaxiRouteRequest && !payload.groundRoute.routeVerified) {
    return { decision: 'respond', reply: safeFallback(service, payload) };
  }
  const decision = ['respond', 'ignore', 'human_required'].includes(modelOutput?.decision)
    ? modelOutput.decision : 'ignore';
  if (decision === 'ignore') return { decision: 'ignore', reply: '' };
  if (decision === 'human_required') {
    // Gemini can be over-cautious with an ordinary Ground taxi request.
    // Normalize that response into the safe chart-verification fallback;
    // only explicit runway operations/emergencies are handed to a human.
    if (service === 'GROUND' && isOrdinaryGroundTaxiRequest(message)) {
      return { decision: 'respond', reply: safeFallback(service, payload) };
    }
    return { decision: 'human_required', reply: '' };
  }

  let reply = cleanText(modelOutput?.reply, MAX_REPLY_CHARS);
  if (!reply) return { decision: 'ignore', reply: '' };
  const forbidden = /\b(?:cleared for takeoff|cleared to land|line up and wait|cross runway|taxi across runway|takeoff clearance|landing clearance|enter runway|vacate runway)\b/i;
  if (forbidden.test(reply)) return { decision: 'human_required', reply: '' };
  if (service === 'TOWER' && /\b(?:taxi|push ?back|startup|start[- ]?up|parking|stand|gate|line[- ]?up|hold short|enter runway|vacate runway)\b/i.test(reply)) {
    return { decision: 'human_required', reply: '' };
  }
  if (service === 'GROUND' && !payload.groundRoute.routeVerified
      && /\b(?:taxi via|taxi to runway|cross runway|crossing runway|taxi across|push back approved|pushback approved)\b/i.test(reply)) {
    return { decision: 'respond', reply: safeFallback(service, payload) };
  }
  return { decision: 'respond', reply };
}

export class GeoFSRateLimiter {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
  }

  async fetch(request, env = this.env) {
    if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 });
    let input;
    try { input = await request.json(); } catch { return new Response('Bad JSON', { status: 400 }); }
    const ipHash = cleanText(input?.ipHash, 64);
    const pilotId = cleanText(input?.pilotId, 16);
    if (!ipHash || !pilotId) return new Response('Missing rate-limit identity', { status: 400 });

    const now = new Date();
    const hourKey = Math.floor(now.getTime() / 3600000);
    const dayKey = now.toISOString().slice(0, 10);
    const monthKey = now.toISOString().slice(0, 7);
    const perPilotLimit = Number(env.AI_PER_PLAYER_HOURLY || 12);
    const perIpLimit = Number(env.AI_PER_IP_HOURLY || 30);
    const dailyLimit = Number(env.AI_DAILY_LIMIT || 500);
    const monthlyLimit = Number(env.AI_MONTHLY_LIMIT || 5000);

    const outcome = await this.ctx.storage.transaction(async txn => {
      let state = await txn.get('counter-state');
      if (!state || state.hourKey !== hourKey) {
        state = { hourKey, dayKey: state?.dayKey || dayKey, monthKey: state?.monthKey || monthKey,
          perIp: {}, perPilot: {}, dailyCount: state?.dailyCount || 0, monthlyCount: state?.monthlyCount || 0 };
      }
      if (state.dayKey !== dayKey) { state.dayKey = dayKey; state.dailyCount = 0; }
      if (state.monthKey !== monthKey) { state.monthKey = monthKey; state.monthlyCount = 0; }
      const ipCount = Number(state.perIp[ipHash] || 0);
      const pilotCount = Number(state.perPilot[pilotId] || 0);
      if (ipCount >= perIpLimit) return { allowed: false, reason: 'IP hourly limit reached.' };
      if (pilotCount >= perPilotLimit) return { allowed: false, reason: 'Pilot hourly limit reached.' };
      if (state.dailyCount >= dailyLimit) return { allowed: false, reason: 'Daily AI request budget reached.' };
      if (state.monthlyCount >= monthlyLimit) return { allowed: false, reason: 'Monthly AI request budget reached.' };
      state.perIp[ipHash] = ipCount + 1;
      state.perPilot[pilotId] = pilotCount + 1;
      state.dailyCount += 1;
      state.monthlyCount += 1;
      await txn.put('counter-state', state);
      return { allowed: true, dailyRemaining: Math.max(0, dailyLimit - state.dailyCount), monthlyRemaining: Math.max(0, monthlyLimit - state.monthlyCount) };
    });
    return Response.json(outcome);
  }
}


function validatePrivateDelivery(input) {
  if (!isObject(input)) return { ok: false, error: 'Private delivery must be a JSON object.' };
  const recipientId = cleanText(input.recipientId, 16).toLowerCase();
  const messageId = cleanText(input.messageId, 180);
  const frequency = cleanText(input.frequency, 8);
  const text = cleanText(input.text, 220);
  const icao = cleanText(input.icao, 4).toUpperCase();
  const service = cleanText(input.service, 12).toUpperCase();
  const author = cleanText(input.author || `AI ${service}`, 24);
  const messageType = cleanText(input.messageType || 'GAF_AI_VOICE', 24).toUpperCase();
  const mode = cleanText(input.mode || 'AI', 16).toUpperCase();
  const speak = input.speak === true;
  const suggestedFrequency = cleanText(input.suggestedFrequency || '', 8);
  if (!/^[a-z0-9]{1,16}$/.test(recipientId)) return { ok: false, error: 'Invalid private recipient.' };
  if (!messageId) return { ok: false, error: 'Missing private message ID.' };
  if (!/^1\d\d\.\d{3}$/.test(frequency)) return { ok: false, error: 'Invalid private COM frequency.' };
  if (!text || text.length < 2) return { ok: false, error: 'Private AI message is empty.' };
  if (!/^[A-Z0-9]{4}$/.test(icao) || !['GROUND', 'TOWER'].includes(service)) return { ok: false, error: 'Invalid private ATC station.' };
  if (!['GAF_AI_VOICE', 'GAF_AI_PANEL'].includes(messageType)) return { ok: false, error: 'Invalid private message type.' };
  if (!['AI', 'HUMAN', 'HUMAN_REQUIRED'].includes(mode)) return { ok: false, error: 'Invalid private panel mode.' };
  if (suggestedFrequency && !/^1\d\d\.\d{3}$/.test(suggestedFrequency)) return { ok: false, error: 'Invalid suggested COM frequency.' };
  return { ok: true, value: { recipientId, messageId, frequency, text, icao, service, author, messageType, mode, speak, suggestedFrequency } };
}

function validateDispatcherRequest(input) {
  if (!isObject(input)) return { ok: false, error: 'AI panel request must be a JSON object.' };
  const recipientId = cleanText(input.recipientId, 16).toLowerCase();
  const pilotId = cleanText(input.pilotId, 32);
  const requestId = cleanText(input.requestId, 180);
  const frequency = cleanText(input.frequency, 8);
  const callsign = cleanText(input.callsign || 'Aircraft', 24);
  const text = cleanText(input.text, 220);
  if (!/^[a-z0-9]{1,16}$/.test(recipientId)) return { ok: false, error: 'Invalid pilot recipient.' };
  if (!/^[a-z0-9_-]{1,32}$/i.test(pilotId)) return { ok: false, error: 'Invalid simulator pilot identity.' };
  if (!requestId) return { ok: false, error: 'Missing AI panel request ID.' };
  if (!/^1\d\d\.\d{3}$/.test(frequency)) return { ok: false, error: 'Tune a valid COM frequency first.' };
  if (text.length < 3) return { ok: false, error: 'AI panel request is too short.' };
  return { ok: true, value: { recipientId, pilotId, requestId, frequency, callsign, text } };
}

// A single Durable Object owns the private AI transport. Pilot WebSockets are
// tagged by pseudonymous recipient ID; Live Map Dispatcher WebSockets use the
// dispatcher tag. 4.26.1 requests are processed by this Worker directly; the
// dispatcher socket remains only for legacy compatibility with older clients.
export class GeoFSAiPrivateChannel {
  constructor(ctx, env) { this.ctx = ctx; this.env = env; }

  async fetch(request, env = this.env) {
    const url = new URL(request.url);
    if (url.pathname === '/v1/dispatcher/connect' && request.method === 'GET') {
      if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return new Response('WebSocket upgrade required.', { status: 426 });
      const existing = this.ctx.getWebSockets('dispatcher') || [];
      if (existing.length >= 24) return new Response('Too many AI dispatcher sessions.', { status: 429 });
      const pair = new WebSocketPair();
      this.ctx.acceptWebSocket(pair[1], ['dispatcher']);
      return new Response(null, { status: 101, webSocket: pair[0] });
    }

    if (url.pathname === '/v1/dispatch' && request.method === 'POST') {
      let input;
      try { input = await request.json(); } catch { return Response.json({ ok: false, error: 'Malformed AI panel request.' }, { status: 400 }); }
      const checked = validateDispatcherRequest(input);
      if (!checked.ok) return Response.json({ ok: false, error: checked.error }, { status: 400 });
      const value = checked.value;
      const now = Date.now();
      const rateState = await this.ctx.storage.get('dispatcher-rate-state') || { lastByRecipient: {} };
      rateState.lastByRecipient ||= {};
      const lastAt = Number(rateState.lastByRecipient[value.recipientId] || 0);
      if (now - lastAt < 3000) return Response.json({ ok: false, error: 'Please wait before sending another AI panel request.' }, { status: 429 });
      const sockets = this.ctx.getWebSockets('dispatcher') || [];
      let dispatched = 0;
      const message = { type: 'GAF_AI_PANEL_REQUEST', ...value, sentAt: now, expiresAt: now + PRIVATE_MESSAGE_TTL_MS };
      for (const socket of sockets) {
        try {
          if (socket.readyState === 1) { socket.send(JSON.stringify(message)); dispatched++; }
        } catch (_) { /* a closing dispatcher socket will reconnect */ }
      }
      if (!dispatched) return Response.json({ ok: false, error: 'No Live Map AI Dispatcher channel is connected. Keep the airport Live Map open.' }, { status: 503 });
      rateState.lastByRecipient[value.recipientId] = now;
      for (const [id, at] of Object.entries(rateState.lastByRecipient)) if (now - Number(at) > 3_600_000) delete rateState.lastByRecipient[id];
      await this.ctx.storage.put('dispatcher-rate-state', rateState);
      return Response.json({ ok: true, dispatched });
    }

    if (url.pathname === '/v1/connect' && request.method === 'GET') {
      const recipientId = cleanText(url.searchParams.get('recipientId'), 16).toLowerCase();
      if (!/^[a-z0-9]{1,16}$/.test(recipientId)) return new Response('Invalid recipient.', { status: 400 });
      if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return new Response('WebSocket upgrade required.', { status: 426 });
      const existingSockets = this.ctx.getWebSockets(`recipient:${recipientId}`) || [];
      if (existingSockets.length >= 4) return new Response('Too many private voice sessions for this recipient.', { status: 429 });
      const pair = new WebSocketPair();
      const client = pair[0];
      const server = pair[1];
      this.ctx.acceptWebSocket(server, [`recipient:${recipientId}`]);
      const state = await this.ctx.storage.get('private-state') || { pending: {} };
      const now = Date.now();
      const pending = Array.isArray(state.pending?.[recipientId]) ? state.pending[recipientId] : [];
      const remaining = [];
      for (const message of pending) {
        if (Number(message.expiresAt) <= now) continue;
        try { server.send(JSON.stringify(message)); }
        catch (_) { remaining.push(message); }
      }
      if (!state.pending) state.pending = {};
      if (remaining.length) state.pending[recipientId] = remaining;
      else delete state.pending[recipientId];
      await this.ctx.storage.put('private-state', state);
      return new Response(null, { status: 101, webSocket: client });
    }

    if (url.pathname === '/v1/push' && request.method === 'POST') {
      let input;
      try { input = await request.json(); } catch { return Response.json({ ok: false, error: 'Malformed private payload.' }, { status: 400 }); }
      const checked = validatePrivateDelivery(input);
      if (!checked.ok) return Response.json({ ok: false, error: checked.error }, { status: 400 });
      const value = checked.value;
      const now = Date.now();
      const message = { type: value.messageType || 'GAF_AI_VOICE', ...value, createdAt: now, expiresAt: now + PRIVATE_MESSAGE_TTL_MS };
      const ipHash = cleanText(input.ipHash, 64) || 'unknown';
      const state = await this.ctx.storage.get('private-state') || {};
      const hourKey = Math.floor(now / 3_600_000);
      const dayKey = new Date(now).toISOString().slice(0, 10);
      const monthKey = new Date(now).toISOString().slice(0, 7);
      if (state.hourKey !== hourKey) {
        state.hourKey = hourKey;
        state.perRecipient = {};
        state.perIp = {};
      }
      if (state.dayKey !== dayKey) { state.dayKey = dayKey; state.dailyCount = 0; }
      if (state.monthKey !== monthKey) { state.monthKey = monthKey; state.monthlyCount = 0; }
      state.pending ||= {};
      state.seen ||= {};
      for (const [id, seenAt] of Object.entries(state.seen)) if (now - Number(seenAt) > 120_000) delete state.seen[id];
      if (state.seen[value.messageId]) return Response.json({ ok: true, duplicate: true, delivered: 0, queued: false });
      if (Number(state.perRecipient?.[value.recipientId] || 0) >= PRIVATE_PER_RECIPIENT_HOURLY) {
        return Response.json({ ok: false, error: 'Private AI recipient delivery limit reached.' }, { status: 429 });
      }
      if (Number(state.perIp?.[ipHash] || 0) >= PRIVATE_PER_IP_HOURLY) {
        return Response.json({ ok: false, error: 'Private AI network delivery limit reached.' }, { status: 429 });
      }
      if (Number(state.dailyCount || 0) >= PRIVATE_DAILY_LIMIT || Number(state.monthlyCount || 0) >= PRIVATE_MONTHLY_LIMIT) {
        return Response.json({ ok: false, error: 'Private AI delivery budget reached.' }, { status: 429 });
      }

      const sockets = this.ctx.getWebSockets(`recipient:${value.recipientId}`) || [];
      let delivered = 0;
      for (const socket of sockets) {
        try {
          if (socket.readyState === 1) { socket.send(JSON.stringify(message)); delivered++; }
        } catch (_) { /* a closing socket is handled by the pending queue below */ }
      }
      let queued = false;
      if (!delivered) {
        const existing = Array.isArray(state.pending[value.recipientId])
          ? state.pending[value.recipientId].filter(item => Number(item.expiresAt) > now) : [];
        if (existing.length >= PRIVATE_PENDING_PER_RECIPIENT) {
          return Response.json({ ok: false, error: 'Private recipient inbox is full.' }, { status: 429 });
        }
        existing.push(message);
        state.pending[value.recipientId] = existing;
        queued = true;
      }
      state.perRecipient ||= {};
      state.perIp ||= {};
      state.perRecipient[value.recipientId] = Number(state.perRecipient[value.recipientId] || 0) + 1;
      state.perIp[ipHash] = Number(state.perIp[ipHash] || 0) + 1;
      state.dailyCount = Number(state.dailyCount || 0) + 1;
      state.monthlyCount = Number(state.monthlyCount || 0) + 1;
      state.seen[value.messageId] = now;
      await this.ctx.storage.put('private-state', state);
      return Response.json({ ok: true, delivered, queued, expiresInMs: PRIVATE_MESSAGE_TTL_MS });
    }
    return new Response('Not found.', { status: 404 });
  }
}

export default {
  async fetch(request, env, ctx) {
    const origin = request.headers.get('Origin') || '';
    const url = new URL(request.url);
    const isHealthCheck = url.pathname === '/health' && request.method === 'GET';
    // Allow a top-level browser navigation or monitoring probe to read the
    // non-sensitive health status without an Origin header. All API requests
    // still require the exact GeoFS origin, and foreign origins are rejected.
    if ((origin && origin !== ALLOWED_ORIGIN) || (!origin && !isHealthCheck)) {
      return new Response('Forbidden origin', { status: 403 });
    }
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(origin) });

    if (isHealthCheck) {
      // Direct panel requests need Gemini + the rate limiter, not a connected
      // Live Map or the legacy Durable Object voice-delivery channel.
      const panelReady = Boolean(env.GEMINI_API_KEY && env.AI_RATE_LIMITER);
      return jsonResponse({
        ok: panelReady, service: SERVICE_NAME, model: DEFAULT_MODEL,
        privateVoiceChannel: Boolean(env.AI_PRIVATE_CHANNEL),
        privatePanelChannel: panelReady
      }, panelReady ? 200 : 503, origin);
    }
    if (url.pathname === '/v1/dispatcher/connect' && request.method === 'GET') {
      if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return jsonResponse({ error: 'WebSocket upgrade required.' }, 426, origin);
      if (!env.AI_PRIVATE_CHANNEL) return jsonResponse({ error: 'Private AI dispatcher channel is not configured.' }, 503, origin);
      const id = env.AI_PRIVATE_CHANNEL.idFromName('global-private-ai-voice');
      return env.AI_PRIVATE_CHANNEL.get(id).fetch(request);
    }

    if (url.pathname === '/v1/request' && request.method === 'POST') {
      // 4.26.1: process the request inside Cloudflare. No Live Map browser
      // socket is required to act as the airport AI Dispatcher.
      const contentLength = Number(request.headers.get('Content-Length') || 0);
      if (contentLength > MAX_BODY_BYTES) return jsonResponse({ error: 'AI panel request too large.' }, 413, origin);
      let bodyText;
      try { bodyText = await request.text(); }
      catch { return jsonResponse({ error: 'Unable to read AI panel request.' }, 400, origin); }
      if (new TextEncoder().encode(bodyText).length > MAX_BODY_BYTES) {
        return jsonResponse({ error: 'AI panel request too large.' }, 413, origin);
      }
      let raw;
      try { raw = JSON.parse(bodyText); }
      catch { return jsonResponse({ error: 'Malformed AI panel request.' }, 400, origin); }
      const checked = validatePayload(raw);
      if (!checked.ok) return jsonResponse({ error: checked.error }, 400, origin);
      if (!checked.value.requestId) return jsonResponse({ error: 'Missing AI panel request ID.' }, 400, origin);

      const requestMeta = {
        requestId: checked.value.requestId,
        icao: checked.value.icao,
        service: checked.value.service,
        frequency: checked.value.frequency
      };
      if (needsHumanEmergency(checked.value.pilotMessage)
          || (checked.value.service === 'TOWER' && needsHumanTower(checked.value.pilotMessage))
          || (checked.value.service === 'GROUND' && needsHumanGroundRunwayOperation(checked.value.pilotMessage))) {
        return jsonResponse({ ok: true, ...requestMeta, decision: 'human_required', reply: '' }, 200, origin);
      }

      let rate;
      try { rate = await checkRateLimit(request, env, checked.value.pilotId); }
      catch (error) {
        console.error('[GeoFS AI] Rate limiter unavailable:', error);
        return jsonResponse({ error: 'AI service is temporarily unavailable.' }, 503, origin);
      }
      if (!rate?.allowed) return jsonResponse({ error: rate?.reason || 'AI request limit reached.' }, 429, origin);

      try {
        const { parsed } = await callGemini(checked.value, env);
        const result = enforceOutput(checked.value, parsed);
        return jsonResponse({
          ok: true, ...requestMeta, ...result,
          routeVerified: checked.value.service === 'GROUND' ? checked.value.groundRoute.routeVerified : null,
          routeLevel: checked.value.service === 'GROUND' ? checked.value.groundRoute.routeLevel : null,
          routeReason: checked.value.service === 'GROUND' ? checked.value.groundRoute.reasonCode || null : null
        }, 200, origin);
      } catch (error) {
        console.error('[GeoFS AI] Direct panel model request failed:', {
          status: error?.status || 0,
          message: cleanText(error?.message, 200),
          detail: cleanText(error?.detail, 500)
        });
        const status = error?.status === 429 ? 429 : 502;
        return jsonResponse({ error: 'AI response generation failed.' }, status, origin);
      }
    }

    if (url.pathname === '/v1/connect' && request.method === 'GET') {
      if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
        return jsonResponse({ error: 'WebSocket upgrade required.' }, 426, origin);
      }
      const recipientId = cleanText(url.searchParams.get('recipientId'), 16).toLowerCase();
      if (!/^[a-z0-9]{1,16}$/.test(recipientId)) return jsonResponse({ error: 'Invalid recipient.' }, 400, origin);
      if (!env.AI_PRIVATE_CHANNEL) return jsonResponse({ error: 'Private AI channel is not configured.' }, 503, origin);
      const id = env.AI_PRIVATE_CHANNEL.idFromName('global-private-ai-voice');
      return env.AI_PRIVATE_CHANNEL.get(id).fetch(request);
    }

    if (url.pathname === '/v1/deliver' && request.method === 'POST') {
      if (!env.AI_PRIVATE_CHANNEL) return jsonResponse({ error: 'Private AI channel is not configured.' }, 503, origin);
      const contentLength = Number(request.headers.get('Content-Length') || 0);
      if (contentLength > 4096) return jsonResponse({ error: 'Private delivery request too large.' }, 413, origin);
      let bodyText;
      try { bodyText = await request.text(); } catch { return jsonResponse({ error: 'Unable to read private delivery request.' }, 400, origin); }
      if (new TextEncoder().encode(bodyText).length > 4096) return jsonResponse({ error: 'Private delivery request too large.' }, 413, origin);
      let raw;
      try { raw = JSON.parse(bodyText); } catch { return jsonResponse({ error: 'Malformed private delivery JSON.' }, 400, origin); }
      const checked = validatePrivateDelivery(raw);
      if (!checked.ok) return jsonResponse({ error: checked.error }, 400, origin);
      const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
      const ipHash = await sha256Hex(ip);
      const id = env.AI_PRIVATE_CHANNEL.idFromName('global-private-ai-voice');
      const stub = env.AI_PRIVATE_CHANNEL.get(id);
      const internal = new Request('https://private-channel/v1/push', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...checked.value, ipHash })
      });
      const result = await stub.fetch(internal);
      const payload = await result.json().catch(() => ({ ok: false, error: 'Private channel returned an invalid response.' }));
      return jsonResponse(payload, result.status, origin);
    }

    if (url.pathname !== '/v1/respond' || request.method !== 'POST') {
      return jsonResponse({ error: 'Not found.' }, 404, origin);
    }
    const contentLength = Number(request.headers.get('Content-Length') || 0);
    if (contentLength > MAX_BODY_BYTES) return jsonResponse({ error: 'Request too large.' }, 413, origin);
    let bodyText;
    try { bodyText = await request.text(); } catch { return jsonResponse({ error: 'Unable to read request.' }, 400, origin); }
    if (new TextEncoder().encode(bodyText).length > MAX_BODY_BYTES) return jsonResponse({ error: 'Request too large.' }, 413, origin);
    let raw;
    try { raw = JSON.parse(bodyText); } catch { return jsonResponse({ error: 'Malformed JSON.' }, 400, origin); }
    const checked = validatePayload(raw);
    if (!checked.ok) return jsonResponse({ error: checked.error }, 400, origin);
    if (needsHumanEmergency(checked.value.pilotMessage)
          || (checked.value.service === 'TOWER' && needsHumanTower(checked.value.pilotMessage))
          || (checked.value.service === 'GROUND' && needsHumanGroundRunwayOperation(checked.value.pilotMessage))) {
      return jsonResponse({ decision: 'human_required', reply: '' }, 200, origin);
    }

    let rate;
    try { rate = await checkRateLimit(request, env, checked.value.pilotId); }
    catch (error) {
      console.error('[GeoFS AI] Rate limiter unavailable:', error);
      return jsonResponse({ error: 'AI service is temporarily unavailable.' }, 503, origin);
    }
    if (!rate?.allowed) return jsonResponse({ error: rate?.reason || 'AI request limit reached.' }, 429, origin);

    try {
      const { parsed } = await callGemini(checked.value, env);
      const result = enforceOutput(checked.value, parsed);
      return jsonResponse(result, 200, origin);
    } catch (error) {
      console.error('[GeoFS AI] Model request failed:', {
        status: error?.status || 0,
        message: cleanText(error?.message, 200),
        detail: cleanText(error?.detail, 500)
      });
      const status = error?.status === 429 ? 429 : 502;
      return jsonResponse({ error: 'AI response generation failed.' }, status, origin);
    }
  }
};
