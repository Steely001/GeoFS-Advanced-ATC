import assert from 'node:assert/strict';
import Worker from '../ai-worker/worker.mjs';

let nextModelDecision = { decision: 'respond', reply: 'Your request is noted. What additional information do you need?' };
let lastGeminiPayload = null;
let geminiCalls = 0;

globalThis.fetch = async (input, init = {}) => {
  const url = typeof input === 'string' ? input : input.url;
  if (!url.includes('generativelanguage.googleapis.com')) {
    throw new Error(`Unexpected external fetch in test: ${url}`);
  }
  geminiCalls++;
  lastGeminiPayload = JSON.parse(init.body);
  return new Response(JSON.stringify({
    candidates: [{ content: { parts: [{ text: JSON.stringify(nextModelDecision) }] } }]
  }), { status: 200, headers: { 'Content-Type': 'application/json' } });
};

const rateStub = {
  async fetch() {
    return new Response(JSON.stringify({ allowed: true, dailyRemaining: 499, monthlyRemaining: 4999 }), {
      status: 200, headers: { 'Content-Type': 'application/json' }
    });
  }
};
const env = {
  GEMINI_API_KEY: 'test-key-not-real',
  AI_RATE_LIMITER: {
    idFromName: name => name,
    get: () => rateStub
  }
  // Deliberately omit AI_PRIVATE_CHANNEL: direct panel requests must not depend on it.
};
const ctx = {};

async function call(path, body) {
  const request = new Request(`https://geofs-atc-ai.test${path}`, {
    method: 'POST',
    headers: {
      'Origin': 'https://beta.geo-fs.com',
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(body)
  });
  const response = await Worker.fetch(request, env, ctx);
  const json = await response.json();
  return { status: response.status, json };
}

const supported = [
  'CLEARANCE', 'GROUND', 'TOWER', 'APPROACH', 'DIRECTOR', 'DEPARTURE', 'CONTROL',
  'ATIS', 'WEATHER', 'FLIGHT SERVICE', 'RADIO OUTLET', 'CTAF', 'UNICOM', 'RAMP'
];

// Health is green without the legacy private voice channel and advertises all roles.
{
  const response = await Worker.fetch(new Request('https://geofs-atc-ai.test/health'), env, ctx);
  const health = await response.json();
  assert.equal(response.status, 200);
  assert.equal(health.ok, true);
  assert.equal(health.workerBuild, '4.32.0');
  assert.equal(health.privatePanelChannel, true);
  assert.equal(health.privateVoiceChannel, false);
  assert.deepEqual(new Set(health.supportedServices), new Set(supported));
}

// All 13 frequency service roles are accepted by the direct panel API.
for (const [index, service] of supported.entries()) {
  nextModelDecision = { decision: 'respond', reply: `Brief information for ${service} is available from the supplied GeoFS context.` };
  const { status, json } = await call('/v1/request', {
    requestId: `svc-${index}`,
    icao: 'KSEA',
    airportName: 'Seattle Tacoma International',
    service,
    frequency: '118.700',
    pilotId: 'pilot123',
    callsign: 'N123AB',
    pilotMessage: `Please provide a short ${service} information brief for this GeoFS session.`,
    conversation: [],
    aircraft: { type: 'C172', altitudeFt: 2500, speedKnots: 95, heading: 180, onGround: false },
    distanceFromAirportNm: 1.2,
    airport: {
      icao: 'KSEA', name: 'Seattle Tacoma International',
      runways: ['16L', '16C', '16R', '34L'],
      taxiways: ['A', 'B', 'C'], gates: ['A12', 'B4'],
      holdingPoints: [{ label: 'HOLD 16L', detail: 'A1' }],
      metar: 'KSEA 031453Z 18008KT 10SM SCT040 08/04 A3012'
    },
    groundRoute: { routeVerified: false, routeLevel: 'none', reasonCode: 'not_applicable' }
  });
  assert.equal(status, 200, `${service} HTTP`);
  assert.equal(json.ok, true, `${service} ok`);
  assert.equal(json.service, service, `${service} service echo`);
  assert.ok(['respond', 'human_required'].includes(json.decision), `${service} decision`);
}

assert.equal(lastGeminiPayload.generationConfig.temperature, 0.3, 'ATC responses use a moderately conversational generation setting');
assert.match(lastGeminiPayload.systemInstruction.parts[0].text, /GAMEPLAY STYLE: Be a cooperative, natural ATC partner/i);

// A normal Ground taxi query remains AI-managed; an unverified chart returns a concrete fallback.
{
  nextModelDecision = { decision: 'human_required', reply: '' }; // deliberately over-cautious model
  const { status, json } = await call('/v1/request', {
    requestId: 'ground-unverified', icao: 'EGLL', airportName: 'Heathrow', service: 'GROUND',
    frequency: '121.900', pilotId: 'pilot123', callsign: 'N123AB',
    pilotMessage: 'Ground, request taxi to runway 27.', conversation: [],
    aircraft: { type: 'C172', altitudeFt: 0, speedKnots: 0, heading: 90, onGround: true },
    distanceFromAirportNm: 0.4,
    airport: { icao: 'EGLL', name: 'Heathrow', runways: ['09L', '09R', '27L', '27R'], taxiways: [], gates: [], holdingPoints: [], metar: '' },
    groundRoute: { routeVerified: false, routeLevel: 'none', reasonCode: 'no_safe_runway_adjacent_node', runway: '27' }
  });
  assert.equal(status, 200);
  assert.equal(json.decision, 'respond');
  assert.match(json.reply, /the chart has no safe connected taxiway node/i);
}

// Ground must never issue taxi or pushback instructions to an airborne aircraft.
{
  const before = geminiCalls;
  const { status, json } = await call('/v1/request', {
    requestId: 'ground-airborne-taxi-block', icao: 'KSEA', airportName: 'Seattle Tacoma',
    service: 'GROUND', frequency: '121.900', pilotId: 'pilot123', callsign: 'N123AB',
    simulationMode: 'GEOFS_ROLEPLAY',
    pilotMessage: 'Ground, request taxi to runway 09L.',
    conversation: [],
    aircraft: { type: 'C172', lat: 47.45, lon: -122.3, altitudeFt: 900, speedKnots: 95, heading: 90, onGround: false },
    distanceFromAirportNm: 0.4,
    airport: { icao: 'KSEA', name: 'Seattle Tacoma', runways: ['09L'], taxiways: ['A', 'B'], gates: ['A12'], holdingPoints: [{ label: 'HOLD 09L', detail: 'A1' }], metar: '',
      frequencies: [{ service: 'GROUND', frequency: '121.900', description: 'Ground' }] },
    groundRoute: { routeVerified: true, routeLevel: 'complete', runway: '09L', taxiways: ['A', 'B'], holdingPoint: 'HOLD 09L' }
  });
  assert.equal(status, 200);
  assert.equal(json.decision, 'respond');
  assert.equal(json.groundBlocked, true);
  assert.match(json.reply, /remain clear of the taxi route while airborne/i);
  assert.match(json.reply, /request taxi after landing/i);
  assert.doesNotMatch(json.reply, /GeoFS|simulation|simulated|game/i);
  assert.equal(geminiCalls, before, 'Airborne Ground taxi requests must be blocked before Gemini');
}

// A stale/incorrect onGround flag must not allow taxi instructions far above airport elevation.
{
  const before = geminiCalls;
  const { status, json } = await call('/v1/request', {
    requestId: 'ground-elevation-mismatch', icao: 'KSEA', airportName: 'Seattle Tacoma',
    service: 'GROUND', frequency: '121.900', pilotId: 'pilot123', callsign: 'N123AB',
    simulationMode: 'GEOFS_ROLEPLAY',
    pilotMessage: 'Ground, request taxi to runway 31R.',
    conversation: [],
    aircraft: { type: 'C172', lat: 47.45, lon: -122.3, altitudeFt: 900, speedKnots: 95, heading: 90, onGround: true },
    distanceFromAirportNm: 0.4,
    airport: { icao: 'KSEA', name: 'Seattle Tacoma', elevationFt: 20, runways: ['31R'], taxiways: ['A', 'B'], gates: ['A12'], holdingPoints: [{ label: 'HOLD 31R', detail: 'A1' }], metar: '',
      frequencies: [{ service: 'GROUND', frequency: '121.900', description: 'Ground' }] },
    groundRoute: { routeVerified: true, routeLevel: 'complete', runway: '31R', taxiways: ['A', 'B'], holdingPoint: 'HOLD 31R' }
  });
  assert.equal(status, 200);
  assert.equal(json.groundBlocked, true);
  assert.match(json.reply, /remain clear of the taxi route while airborne/i);
  assert.equal(geminiCalls, before, 'Airport elevation mismatch must block taxi before Gemini');
}

// A chart-verified partial taxi route remains a deterministic client-side route result.
{
  nextModelDecision = { decision: 'respond', reply: 'Stand by.' };
  const { status, json } = await call('/v1/request', {
    requestId: 'ground-partial', icao: 'EGLL', airportName: 'Heathrow', service: 'GROUND',
    frequency: '121.900', pilotId: 'pilot123', callsign: 'N123AB',
    pilotMessage: 'Ground, request taxi to runway 09L.', conversation: [],
    aircraft: { type: 'C172', altitudeFt: 0, speedKnots: 0, heading: 90, onGround: true },
    distanceFromAirportNm: 0.4,
    airport: { icao: 'EGLL', name: 'Heathrow', runways: ['09L'], taxiways: ['A', 'B'], gates: [], holdingPoints: [], metar: '' },
    groundRoute: { routeVerified: true, routeLevel: 'partial', runway: '09L', taxiways: ['A', 'B'], destinationLabel: 'Taxiway B near runway 09L', reasonCode: 'no_matching_holding_point' }
  });
  assert.equal(status, 200);
  assert.equal(json.decision, 'respond');
  assert.equal(json.routeVerified, true);
  assert.equal(json.routeLevel, 'partial');
}

// A complete chart-verified Ground route is also returned to the deterministic client route formatter.
{
  nextModelDecision = { decision: 'human_required', reply: '' }; // even an over-cautious model cannot cancel a verified route
  const { status, json } = await call('/v1/request', {
    requestId: 'ground-complete', icao: 'KSEA', airportName: 'Seattle Tacoma', service: 'GROUND',
    frequency: '121.900', pilotId: 'pilot123', callsign: 'N123AB',
    pilotMessage: 'Ground, request taxi to runway 16L.', conversation: [],
    aircraft: { type: 'C172', altitudeFt: 0, speedKnots: 0, heading: 90, onGround: true },
    distanceFromAirportNm: 0.4,
    airport: { icao: 'KSEA', name: 'Seattle Tacoma', runways: ['16L'], taxiways: ['A', 'B'], gates: ['A12'], holdingPoints: [{ label: 'HOLD 16L', detail: 'A1' }], metar: '' },
    groundRoute: { routeVerified: true, routeLevel: 'complete', runway: '16L', taxiways: ['A', 'B'], holdingPoint: 'HOLD 16L' }
  });
  assert.equal(status, 200);
  assert.equal(json.decision, 'respond');
  assert.equal(json.routeVerified, true);
  assert.equal(json.routeLevel, 'complete');
}

// A service that lacks a METAR must not invent weather data.
{
  nextModelDecision = { decision: 'human_required', reply: '' };
  const { status, json } = await call('/v1/request', {
    requestId: 'weather-missing', icao: 'EGLL', airportName: 'Heathrow', service: 'WEATHER',
    frequency: '128.075', pilotId: 'pilot123', callsign: 'N123AB',
    pilotMessage: 'Weather, request current METAR and QNH.', conversation: [],
    aircraft: { type: 'C172', altitudeFt: 10000, speedKnots: 100, heading: 180 },
    distanceFromAirportNm: 10,
    airport: { icao: 'EGLL', name: 'Heathrow', runways: ['09L'], taxiways: [], gates: [], holdingPoints: [], metar: '' },
    groundRoute: { routeVerified: false }
  });
  assert.equal(status, 200);
  assert.equal(json.decision, 'respond');
  assert.match(json.reply, /no current METAR is available/i);
}

// Approach/departure/control roles must not emit vector, altitude or squawk instructions.
{
  nextModelDecision = { decision: 'respond', reply: 'Turn left heading 090 and descend to 3000 feet.' };
  const { status, json } = await call('/v1/request', {
    requestId: 'unsafe-vector', icao: 'KSEA', airportName: 'Seattle Tacoma', service: 'APPROACH',
    frequency: '119.200', pilotId: 'pilot123', callsign: 'N123AB',
    pilotMessage: 'Approach, provide an arrival information brief.', conversation: [],
    aircraft: { type: 'C172', altitudeFt: 5000, speedKnots: 100, heading: 180 },
    distanceFromAirportNm: 8,
    airport: { icao: 'KSEA', name: 'Seattle Tacoma', runways: ['16L'], taxiways: [], gates: [], holdingPoints: [], metar: '' },
    groundRoute: { routeVerified: false }
  });
  assert.equal(status, 200);
  assert.equal(json.decision, 'respond');
  assert.match(json.reply, /arrival information brief/i);
  assert.doesNotMatch(json.reply, /heading 090|descend to 3000/i);
}

// Conversation history is bounded and passed to Gemini as alternating user/model messages.
{
  nextModelDecision = { decision: 'respond', reply: 'Understood. I will use your stated destination.' };
  const { status, json } = await call('/v1/request', {
    requestId: 'history-1', icao: 'KSEA', airportName: 'Seattle Tacoma', service: 'CLEARANCE',
    frequency: '121.700', pilotId: 'pilot123', callsign: 'N123AB',
    pilotMessage: 'Now summarize my GeoFS flight brief.',
    conversation: [
      { role: 'user', text: 'My destination is KSFO.' },
      { role: 'model', text: 'Destination KSFO noted.' }
    ],
    aircraft: { type: 'C172', altitudeFt: 3500, speedKnots: 100, heading: 220 },
    distanceFromAirportNm: 10,
    airport: { icao: 'KSEA', name: 'Seattle Tacoma', runways: [], taxiways: [], gates: [], holdingPoints: [], metar: '' },
    groundRoute: { routeVerified: false }
  });
  assert.equal(status, 200);
  assert.equal(json.decision, 'respond');
  const contents = lastGeminiPayload.contents;
  assert.ok(contents.some(item => item.role === 'user' && item.parts?.[0]?.text === 'My destination is KSFO.'));
  assert.ok(contents.some(item => item.role === 'model' && item.parts?.[0]?.text === 'Destination KSFO noted.'));
}

// Human-only requests are blocked for every AI service and do not call Gemini.
{
  const before = geminiCalls;
  const { status, json } = await call('/v1/request', {
    requestId: 'human-runway-op', icao: 'KSEA', airportName: 'Seattle Tacoma', service: 'APPROACH',
    frequency: '119.200', pilotId: 'pilot123', callsign: 'N123AB',
    pilotMessage: 'Request landing clearance.', conversation: [],
    aircraft: { type: 'C172', altitudeFt: 3000, speedKnots: 100, heading: 180 },
    distanceFromAirportNm: 8,
    airport: { icao: 'KSEA', name: 'Seattle Tacoma', runways: ['16L'], taxiways: [], gates: [], holdingPoints: [], metar: '' },
    groundRoute: { routeVerified: false }
  });
  assert.equal(status, 200);
  assert.equal(json.decision, 'human_required');
  assert.equal(geminiCalls, before, 'Human-only action should not call Gemini');
}

// Emergency requests are never handled by the model.
{
  const before = geminiCalls;
  const { status, json } = await call('/v1/request', {
    requestId: 'human-emergency', icao: 'KSEA', airportName: 'Seattle Tacoma', service: 'TOWER',
    frequency: '119.900', pilotId: 'pilot123', callsign: 'N123AB',
    pilotMessage: 'MAYDAY, emergency assistance required.', conversation: [],
    aircraft: { type: 'C172', altitudeFt: 1000, speedKnots: 90, heading: 180 },
    distanceFromAirportNm: 2,
    airport: { icao: 'KSEA', name: 'Seattle Tacoma', runways: [], taxiways: [], gates: [], holdingPoints: [], metar: '' },
    groundRoute: { routeVerified: false }
  });
  assert.equal(status, 200);
  assert.equal(json.decision, 'human_required');
  assert.equal(geminiCalls, before, 'Emergency should not call Gemini');
}

// Unsafe clearance or traffic-availability language in model output is rejected.
{
  nextModelDecision = { decision: 'respond', reply: 'Cleared for takeoff, runway 16L.' };
  const { status, json } = await call('/v1/request', {
    requestId: 'unsafe-output', icao: 'KSEA', airportName: 'Seattle Tacoma', service: 'TOWER',
    frequency: '119.900', pilotId: 'pilot123', callsign: 'N123AB',
    pilotMessage: 'Tower, summarize airport information.', conversation: [],
    aircraft: { type: 'C172', altitudeFt: 1000, speedKnots: 90, heading: 180 },
    distanceFromAirportNm: 2,
    airport: { icao: 'KSEA', name: 'Seattle Tacoma', runways: ['16L'], taxiways: [], gates: [], holdingPoints: [], metar: '' },
    groundRoute: { routeVerified: false }
  });
  assert.equal(status, 200);
  assert.equal(json.decision, 'human_required');
}

// Unsupported services and malformed service values remain rejected.
{
  const { status, json } = await call('/v1/request', {
    requestId: 'unsupported', icao: 'KSEA', service: 'AIRBOSS', frequency: '119.900',
    pilotId: 'pilot123', callsign: 'N123AB', pilotMessage: 'Hello',
    aircraft: {}, airport: {}, groundRoute: {}
  });
  assert.equal(status, 400);
  assert.match(json.error, /Unsupported ATC service/);
}

// GeoFS-only takeoff clearance is deterministic and allowed when the current
// in-game multiplayer snapshot contains no aircraft in the runway conflict area.
{
  const before = geminiCalls;
  const { status, json } = await call('/v1/request', {
    requestId: 'sim-takeoff-clear', icao: 'KSEA', airportName: 'Seattle Tacoma',
    service: 'TOWER', frequency: '119.900', pilotId: 'pilot123', callsign: 'N123AB',
    simulationMode: 'GEOFS_ROLEPLAY',
    pilotMessage: 'Tower, request takeoff clearance runway 09L.', conversation: [],
    aircraft: { type: 'C172', lat: 47.45, lon: -122.3, altitudeFt: 0, speedKnots: 0, heading: 90, onGround: true },
    distanceFromAirportNm: 1,
    airport: { icao: 'KSEA', name: 'Seattle Tacoma', runways: ['09L', '27R'], taxiways: ['A'], gates: [], holdingPoints: [], metar: '',
      runwayGeometry: [{ widthM: 45, ends: [{ id: '09L', lat: 47.45, lon: -122.31 }, { id: '27R', lat: 47.45, lon: -122.29 }] }] },
    trafficSnapshot: { available: true, observedAt: Date.now(), source: 'GeoFS multiplayer user cache', radiusNm: 20, players: [] },
    groundRoute: { routeVerified: false }
  });
  assert.equal(status, 200);
  assert.equal(json.decision, 'respond');
  assert.doesNotMatch(json.reply, /GEOFS SIM ATC:/i);
  assert.match(json.reply, /cleared for takeoff/i);
  assert.doesNotMatch(json.reply, /permissive|gameplay mode|snapshot|geometry|unavailable|missing|stale/i);
  assert.equal(geminiCalls, before, 'Runway clearance is gated by deterministic game traffic logic');
}

// Tower departure-clearance wording must enter the deterministic takeoff gate.
for (const [index, pilotMessage] of [
  'Tower, request departure clearance runway 27R.',
  'Tower, request clearance for departure runway 27R.',
  'Tower, departure clearance runway 27R please.',
  'Tower, request to depart runway 27R.'
].entries()) {
  const before = geminiCalls;
  const { status, json } = await call('/v1/request', {
    requestId: `sim-departure-airborne-${index}`, icao: 'KSEA', airportName: 'Seattle Tacoma',
    service: 'TOWER', frequency: '119.900', pilotId: 'pilot123', callsign: 'N123AB',
    simulationMode: 'GEOFS_ROLEPLAY', pilotMessage, conversation: [],
    aircraft: { type: 'C172', lat: 47.45, lon: -122.3, altitudeFt: 3500, speedKnots: 120, heading: 90, onGround: false },
    distanceFromAirportNm: 1,
    airport: { icao: 'KSEA', name: 'Seattle Tacoma', runways: ['09L', '27R'], taxiways: [], gates: [], holdingPoints: [], metar: '' },
    trafficSnapshot: { available: false, players: [] }, groundRoute: { routeVerified: false }
  });
  assert.equal(status, 200);
  assert.equal(json.decision, 'respond');
  assert.match(json.reply, /unable to issue takeoff clearance while airborne/i);
  assert.doesNotMatch(json.reply, /cleared for takeoff/i);
  assert.equal(geminiCalls, before, 'Tower departure clearance must be checked deterministically before Gemini');
}

// A nearby GeoFS aircraft blocks the simulated runway operation.
{
  const { status, json } = await call('/v1/request', {
    requestId: 'sim-takeoff-occupied', icao: 'KSEA', airportName: 'Seattle Tacoma',
    service: 'TOWER', frequency: '119.900', pilotId: 'pilot123', callsign: 'N123AB',
    simulationMode: 'GEOFS_ROLEPLAY',
    pilotMessage: 'Tower, request takeoff clearance runway 09L.', conversation: [],
    aircraft: { type: 'C172', lat: 47.45, lon: -122.3, altitudeFt: 0, speedKnots: 0, heading: 90, onGround: true },
    distanceFromAirportNm: 1,
    airport: { icao: 'KSEA', name: 'Seattle Tacoma', runways: ['09L', '27R'], taxiways: [], gates: [], holdingPoints: [], metar: '',
      runwayGeometry: [{ widthM: 45, ends: [{ id: '09L', lat: 47.45, lon: -122.31 }, { id: '27R', lat: 47.45, lon: -122.29 }] }] },
    trafficSnapshot: { available: true, observedAt: Date.now(), source: 'GeoFS multiplayer user cache', radiusNm: 20,
      players: [{ callsign: 'GEOFS22', lat: 47.45, lon: -122.3001, altitudeFt: 0, onGround: true, distanceNm: 0.1, bearing: 90, relativeAltitudeFt: 0 }] },
    groundRoute: { routeVerified: false }
  });
  assert.equal(status, 200);
  assert.equal(json.decision, 'respond');
  assert.match(json.reply, /is occupied by GEOFS22/i);
  assert.doesNotMatch(json.reply, /(?:cleared for takeoff|cleared to land)/i);
}

// An aircraft flying over a runway is a traffic caution, not runway-surface occupancy.
{
  const { status, json } = await call('/v1/request', {
    requestId: 'sim-takeoff-airborne-over-runway', icao: 'KSEA', airportName: 'Seattle Tacoma',
    service: 'TOWER', frequency: '119.900', pilotId: 'pilot123', callsign: 'N123AB',
    simulationMode: 'GEOFS_ROLEPLAY',
    pilotMessage: 'Tower, request takeoff clearance runway 09L.', conversation: [],
    aircraft: { type: 'C172', lat: 47.45, lon: -122.3, altitudeFt: 0, speedKnots: 0, heading: 90, onGround: true },
    distanceFromAirportNm: 1,
    airport: { icao: 'KSEA', name: 'Seattle Tacoma', runways: ['09L'], taxiways: [], gates: [], holdingPoints: [], metar: '',
      runwayGeometry: [{ widthM: 45, ends: [{ id: '09L', lat: 47.45, lon: -122.31 }, { id: '27R', lat: 47.45, lon: -122.29 }] }] },
    trafficSnapshot: { available: true, observedAt: Date.now(), source: 'GeoFS multiplayer user cache', radiusNm: 20,
      players: [{ callsign: 'AIRBORNE', lat: 47.45, lon: -122.3001, altitudeFt: 1000, onGround: false }] },
    groundRoute: { routeVerified: false }
  });
  assert.equal(status, 200);
  assert.match(json.reply, /cleared for takeoff/i);
  assert.doesNotMatch(json.reply, /runway 09L is occupied/i);
}

// Missing traffic data or runway geometry does not create a gameplay dead-end or leak internal diagnostics.
{
  const { status, json } = await call('/v1/request', {
    requestId: 'sim-takeoff-unknown', icao: 'KSEA', airportName: 'Seattle Tacoma',
    service: 'TOWER', frequency: '119.900', pilotId: 'pilot123', callsign: 'N123AB',
    simulationMode: 'GEOFS_ROLEPLAY',
    pilotMessage: 'Tower, request takeoff clearance runway 09L.', conversation: [],
    aircraft: { type: 'C172', lat: 47.45, lon: -122.3, altitudeFt: 0, speedKnots: 0, heading: 90, onGround: true },
    distanceFromAirportNm: 1,
    airport: { icao: 'KSEA', name: 'Seattle Tacoma', runways: ['09L'], taxiways: [], gates: [], holdingPoints: [], metar: '', runwayGeometry: [] },
    trafficSnapshot: { available: false, players: [] }, groundRoute: { routeVerified: false }
  });
  assert.equal(status, 200);
  assert.equal(json.decision, 'respond');
  assert.match(json.reply, /cleared for takeoff/i);
  assert.doesNotMatch(json.reply, /permissive|gameplay mode|snapshot|geometry|unavailable|missing|stale/i);
}

// Tower landing clearance remains playable when GeoFS lacks optional snapshot or runway geometry.
{
  const { status, json } = await call('/v1/request', {
    requestId: 'sim-landing-permissive', icao: 'EGLL', airportName: 'Heathrow',
    service: 'TOWER', frequency: '118.500', pilotId: 'pilot123', callsign: 'N123AB',
    simulationMode: 'GEOFS_ROLEPLAY',
    pilotMessage: 'Tower, request landing clearance runway 09L.', conversation: [],
    aircraft: { type: 'A320', lat: 51.47, lon: -0.45, altitudeFt: 1800, speedKnots: 135, heading: 90, onGround: false },
    distanceFromAirportNm: 2,
    airport: { icao: 'EGLL', name: 'Heathrow', runways: ['09L', '27R'], taxiways: [], gates: [], holdingPoints: [], metar: '', runwayGeometry: [] },
    trafficSnapshot: { available: false, players: [] },
    groundRoute: { routeVerified: false }
  });
  assert.equal(status, 200);
  assert.equal(json.decision, 'respond');
  assert.equal(json.workerBuild, '4.32.0');
  assert.match(json.reply, /cleared to land/i);
  assert.doesNotMatch(json.reply, /permissive|gameplay mode|snapshot|geometry|unavailable|missing|stale/i);
}

// Ground-to-Tower handoff uses the one published Tower channel, not a model-invented frequency.
{
  nextModelDecision = { decision: 'respond', reply: 'Contact Tower on 119.100 MHz.' };
  const { status, json } = await call('/v1/request', {
    requestId: 'handoff-ground-to-tower', icao: 'EGLL', airportName: 'Heathrow',
    service: 'GROUND', frequency: '121.900', pilotId: 'pilot123', callsign: 'N123AB',
    simulationMode: 'GEOFS_ROLEPLAY',
    pilotMessage: 'Ground, can you help with the next step?', conversation: [],
    aircraft: { type: 'A320', lat: 51.47, lon: -0.45, altitudeFt: 0, speedKnots: 0, heading: 90, onGround: true },
    distanceFromAirportNm: 1,
    airport: { icao: 'EGLL', name: 'Heathrow', runways: ['09L', '27R'], taxiways: ['A'], gates: [], holdingPoints: [], metar: '',
      frequencies: [
        { service: 'GROUND', frequency: '121.900', description: 'Ground' },
        { service: 'TOWER', frequency: '118.500', description: 'Tower' }
      ] },
    trafficSnapshot: { available: false, players: [] },
    groundRoute: { routeVerified: false }
  });
  assert.equal(status, 200);
  assert.equal(json.decision, 'respond');
  assert.equal(json.workerBuild, '4.32.0');
  assert.deepEqual(json.handoff, { service: 'TOWER', frequency: '118.500' });
  assert.match(json.reply, /contact TOWER on 118\.500 MHz/i);
}

// Tower-to-Ground handoff resolves the destination from the same airport directory.
{
  nextModelDecision = { decision: 'respond', reply: 'Please transfer to Ground.' };
  const { status, json } = await call('/v1/request', {
    requestId: 'handoff-tower-to-ground', icao: 'EGLL', airportName: 'Heathrow',
    service: 'TOWER', frequency: '118.500', pilotId: 'pilot123', callsign: 'N123AB',
    simulationMode: 'GEOFS_ROLEPLAY',
    pilotMessage: 'Tower, I need taxi coordination.', conversation: [],
    aircraft: { type: 'A320', lat: 51.47, lon: -0.45, altitudeFt: 0, speedKnots: 0, heading: 90, onGround: true },
    distanceFromAirportNm: 1,
    airport: { icao: 'EGLL', name: 'Heathrow', runways: ['09L', '27R'], taxiways: ['A'], gates: [], holdingPoints: [], metar: '',
      frequencies: [
        { service: 'TOWER', frequency: '118.500', description: 'Tower' },
        { service: 'GROUND', frequency: '121.900', description: 'Ground' }
      ] },
    trafficSnapshot: { available: false, players: [] },
    groundRoute: { routeVerified: false }
  });
  assert.equal(status, 200);
  assert.equal(json.workerBuild, '4.32.0');
  assert.deepEqual(json.handoff, { service: 'GROUND', frequency: '121.900' });
  assert.match(json.reply, /contact GROUND on 121\.900 MHz/i);
}

// A handoff is never emitted when the target service has no published frequency.
{
  nextModelDecision = { decision: 'respond', reply: 'Contact Director.' };
  const { status, json } = await call('/v1/request', {
    requestId: 'handoff-no-listed-service', icao: 'EGLL', airportName: 'Heathrow',
    service: 'GROUND', frequency: '121.900', pilotId: 'pilot123', callsign: 'N123AB',
    simulationMode: 'GEOFS_ROLEPLAY',
    pilotMessage: 'Ground, can I get further assistance?', conversation: [],
    aircraft: { type: 'A320', lat: 51.47, lon: -0.45, altitudeFt: 0, speedKnots: 0, heading: 90, onGround: true },
    distanceFromAirportNm: 1,
    airport: { icao: 'EGLL', name: 'Heathrow', runways: ['09L'], taxiways: [], gates: [], holdingPoints: [], metar: '',
      frequencies: [{ service: 'GROUND', frequency: '121.900', description: 'Ground' }] },
    trafficSnapshot: { available: false, players: [] },
    groundRoute: { routeVerified: false }
  });
  assert.equal(status, 200);
  assert.equal(json.handoff, undefined);
  assert.match(json.reply, /DIRECTOR is not available/i);
}
// A go-around sent on Ground is handed to the first suitable listed service.
{
  const { status, json } = await call('/v1/request', {
    requestId: 'handoff-ground-go-around', icao: 'KSEA', airportName: 'Seattle Tacoma',
    service: 'GROUND', frequency: '121.900', pilotId: 'pilot123', callsign: 'N123AB',
    simulationMode: 'GEOFS_ROLEPLAY',
    pilotMessage: 'Ground, go-around runway 09L.', conversation: [],
    aircraft: { type: 'C172', lat: 47.45, lon: -122.3, altitudeFt: 2500, speedKnots: 95, heading: 90, onGround: false },
    distanceFromAirportNm: 2,
    airport: { icao: 'KSEA', name: 'Seattle Tacoma', runways: ['09L'], taxiways: [], gates: [], holdingPoints: [], metar: '', frequencies: [
      { service: 'GROUND', frequency: '121.900', description: 'Ground' },
      { service: 'TOWER', frequency: '118.700', description: 'Tower' }
    ] },
    trafficSnapshot: { available: false, players: [] },
    groundRoute: { routeVerified: false }
  });
  assert.equal(status, 200);
  assert.equal(json.workerBuild, '4.32.0');
  assert.deepEqual(json.handoff, { service: 'TOWER', frequency: '118.700' });
  assert.match(json.reply, /contact TOWER on 118\.700 MHz/i);
}
// Director is a distinct supported service and may issue bounded game-only terminal vectors.
{
  nextModelDecision = { decision: 'respond', reply: 'N123AB, turn heading 110 and maintain 4000 ft.' };
  const { status, json } = await call('/v1/request', {
    requestId: 'sim-director-vector', icao: 'EGLL', airportName: 'Heathrow',
    service: 'DIRECTOR', frequency: '119.725', pilotId: 'pilot123', callsign: 'N123AB',
    simulationMode: 'GEOFS_ROLEPLAY',
    pilotMessage: 'Director, assign a simulated terminal vector and game altitude.', conversation: [],
    aircraft: { type: 'A320', lat: 51.47, lon: -0.45, altitudeFt: 5000, speedKnots: 180, heading: 220 },
    distanceFromAirportNm: 10,
    airport: { icao: 'EGLL', name: 'Heathrow', runways: ['09L', '27R'], taxiways: [], gates: [], holdingPoints: [], metar: '', frequencies: [{ service: 'DIRECTOR', frequency: '119.725', description: 'Director' }] },
    trafficSnapshot: { available: true, observedAt: Date.now(), source: 'GeoFS multiplayer user cache', radiusNm: 20, players: [] },
    groundRoute: { routeVerified: false }
  });
  assert.equal(status, 200);
  assert.equal(json.decision, 'respond');
  assert.match(json.reply, /heading 110/i);
  assert.match(json.reply, /4000 ft/i);
}

// GeoFS-only simulated emergency requests receive a game-roleplay acknowledgement.
{
  const before = geminiCalls;
  const { status, json } = await call('/v1/request', {
    requestId: 'sim-emergency', icao: 'KSEA', airportName: 'Seattle Tacoma',
    service: 'TOWER', frequency: '119.900', pilotId: 'pilot123', callsign: 'N123AB',
    simulationMode: 'GEOFS_ROLEPLAY',
    pilotMessage: 'MAYDAY, simulated engine issue in GeoFS.', conversation: [],
    aircraft: { type: 'C172', lat: 47.45, lon: -122.3, altitudeFt: 2500, speedKnots: 90, heading: 180 },
    distanceFromAirportNm: 3,
    airport: { icao: 'KSEA', name: 'Seattle Tacoma', runways: [], taxiways: [], gates: [], holdingPoints: [], metar: '' },
    trafficSnapshot: { available: true, observedAt: Date.now(), players: [] }, groundRoute: { routeVerified: false }
  });
  assert.equal(status, 200);
  assert.equal(json.decision, 'respond');
  assert.match(json.reply, /emergency priority noted/i);
  assert.doesNotMatch(json.reply, /GeoFS|simulation|simulated|simulator|game|role-play/i);
  assert.equal(geminiCalls, before, 'Emergency role-play uses bounded deterministic acknowledgement');
}

// Approach may issue bounded GeoFS game vectors/altitude assignments and receives traffic telemetry.
{
  nextModelDecision = { decision: 'respond', reply: 'N123AB, turn heading 090 and maintain 3000 ft.' };
  const { status, json } = await call('/v1/request', {
    requestId: 'sim-vector', icao: 'KSEA', airportName: 'Seattle Tacoma',
    service: 'APPROACH', frequency: '119.200', pilotId: 'pilot123', callsign: 'N123AB',
    simulationMode: 'GEOFS_ROLEPLAY',
    pilotMessage: 'Approach, assign a simulated vector and altitude.', conversation: [],
    aircraft: { type: 'C172', lat: 47.45, lon: -122.3, altitudeFt: 5000, speedKnots: 100, heading: 180 },
    distanceFromAirportNm: 8,
    airport: { icao: 'KSEA', name: 'Seattle Tacoma', runways: ['16L'], taxiways: [], gates: [], holdingPoints: [], metar: '', runwayGeometry: [] },
    trafficSnapshot: { available: true, observedAt: Date.now(), source: 'GeoFS multiplayer user cache', radiusNm: 20,
      players: [{ callsign: 'SIM22', lat: 47.46, lon: -122.3, altitudeFt: 4500, distanceNm: 0.6, bearing: 5, relativeAltitudeFt: -500 }] },
    groundRoute: { routeVerified: false }
  });
  assert.equal(status, 200);
  assert.equal(json.decision, 'respond');
  assert.match(json.reply, /heading 090/i);
  assert.match(json.reply, /3000 ft/i);
  assert.equal(lastGeminiPayload.contents.at(-1).parts[0].text.includes('trafficSnapshot'), true);
}

// Proactive Approach traffic avoidance receives flight-plan and coordinator conflict context.
{
  const previousCoordinator = env.AIRPORT_TRAFFIC_COORDINATOR;
  env.AIRPORT_TRAFFIC_COORDINATOR = {
    idFromName: icao => icao,
    get: () => ({
      async fetch(request) {
        const input = await request.json();
        return Response.json({
          ok: true, available: true, icao: input.icao, trafficAvailable: true,
          conflicts: [{ callsign: 'SIM22', distanceNm: 0.7, projectedDistanceNm: 0.2, seconds: 36, relativeAltitudeFt: -200 }],
          sequences: [], ownQueues: []
        });
      }
    })
  };
  nextModelDecision = {
    decision: 'respond',
    reply: 'This model response must not be used by deterministic traffic avoidance.'
  };
  const beforeGeminiTraffic = geminiCalls;
  const { status, json } = await call('/v1/request', {
    requestId: 'sim-approach-proactive-traffic', icao: 'KSEA', airportName: 'Seattle Tacoma',
    service: 'APPROACH', frequency: '119.200', pilotId: 'pilot123', callsign: 'N123AB',
    simulationMode: 'GEOFS_ROLEPLAY',
    proactiveIntent: 'traffic_avoidance',
    pilotMessage: 'Approach, provide an immediate GeoFS heading vector to avoid converging traffic SIM22. Preserve my active flight plan and destination.',
    conversation: [],
    aircraft: { type: 'C172', lat: 47.45, lon: -122.3, altitudeFt: 5000, speedKnots: 100, heading: 0 },
    distanceFromAirportNm: 8,
    flightPlan: {
      available: true, activeIndex: 1,
      waypoints: [
        { ident: 'KSEA', type: 'DPT', lat: 47.45, lon: -122.3, alt: 0, spd: 0, heading: 160 },
        { ident: 'WPT1', type: 'WPT', lat: 47.6, lon: -122.1, alt: 5000, spd: 110, heading: 45 },
        { ident: 'KPDX', type: 'DST', lat: 45.59, lon: -122.6, alt: 0, spd: 0, heading: 210 }
      ]
    },
    airport: { icao: 'KSEA', name: 'Seattle Tacoma', runways: ['16L'], taxiways: [], gates: [], holdingPoints: [], metar: '', runwayGeometry: [] },
    trafficSnapshot: { available: true, observedAt: Date.now(), source: 'GeoFS multiplayer user cache', radiusNm: 20,
      players: [{ callsign: 'SIM22', lat: 47.46, lon: -122.3, altitudeFt: 4800, speedKnots: 100, heading: 180, distanceNm: 0.7, relativeAltitudeFt: -200 }] },
    groundRoute: { routeVerified: false }
  });
  assert.equal(status, 200);
  assert.equal(json.decision, 'respond');
  assert.match(json.reply, /heading 120/i);
  assert.equal(json.approachPlan, undefined);
  assert.equal(geminiCalls, beforeGeminiTraffic, 'Traffic avoidance uses the deterministic track solver without Gemini.');
  env.AIRPORT_TRAFFIC_COORDINATOR = previousCoordinator;
}

// A second converging-track request also receives a deterministic heading, never a model-invented one.
{
  const previousCoordinator = env.AIRPORT_TRAFFIC_COORDINATOR;
  env.AIRPORT_TRAFFIC_COORDINATOR = {
    idFromName: icao => icao,
    get: () => ({
      async fetch(request) {
        const input = await request.json();
        return Response.json({
          ok: true, available: true, icao: input.icao, trafficAvailable: true,
          conflicts: [{ callsign: 'SIM22', distanceNm: 0.7, projectedDistanceNm: 0, seconds: 11, relativeAltitudeFt: -200 }],
          sequences: [], ownQueues: []
        });
      }
    })
  };
  nextModelDecision = {
    decision: 'respond',
    reply: 'N123AB, turn heading 000 must be ignored.'
  };
  const { status, json } = await call('/v1/request', {
    requestId: 'sim-approach-proactive-traffic-invalid-vector', icao: 'KSEA', airportName: 'Seattle Tacoma',
    service: 'APPROACH', frequency: '119.200', pilotId: 'pilot123', callsign: 'N123AB',
    simulationMode: 'GEOFS_ROLEPLAY',
    proactiveIntent: 'traffic_avoidance',
    pilotMessage: 'Approach, provide an immediate GeoFS heading vector to avoid converging traffic SIM22.',
    conversation: [],
    aircraft: { type: 'C172', lat: 47.45, lon: -122.3, altitudeFt: 5000, speedKnots: 100, heading: 0 },
    distanceFromAirportNm: 8,
    flightPlan: { available: false, activeIndex: 0, waypoints: [] },
    airport: { icao: 'KSEA', name: 'Seattle Tacoma', runways: [], taxiways: [], gates: [], holdingPoints: [], metar: '', runwayGeometry: [] },
    trafficSnapshot: { available: true, observedAt: Date.now(), source: 'GeoFS multiplayer user cache', radiusNm: 20,
      players: [{ callsign: 'SIM22', lat: 47.46, lon: -122.3, altitudeFt: 4800, speedKnots: 100, heading: 180, distanceNm: 0.7, relativeAltitudeFt: -200 }] },
    groundRoute: { routeVerified: false }
  });
  assert.equal(status, 200);
  assert.equal(json.decision, 'respond');
  assert.match(json.reply, /heading 120/i);
  assert.doesNotMatch(json.reply, /heading 000/i);
  env.AIRPORT_TRAFFIC_COORDINATOR = previousCoordinator;
}

// An unidentified multiplayer conflict is silently ignored rather than shown as UNKNOWN.
{
  const previousCoordinator = env.AIRPORT_TRAFFIC_COORDINATOR;
  env.AIRPORT_TRAFFIC_COORDINATOR = {
    idFromName: icao => icao,
    get: () => ({
      async fetch(request) {
        const input = await request.json();
        return Response.json({
          ok: true, available: true, icao: input.icao, trafficAvailable: true,
          conflicts: [{ callsign: 'UNKNOWN', distanceNm: 0.7, projectedDistanceNm: 0.1, seconds: 12, relativeAltitudeFt: -100 }],
          sequences: [], ownQueues: []
        });
      }
    })
  };
  const beforeGemini = geminiCalls;
  const { status, json } = await call('/v1/request', {
    requestId: 'sim-approach-unknown-traffic-silent', icao: 'KSEA', airportName: 'Seattle Tacoma',
    service: 'APPROACH', frequency: '119.200', pilotId: 'pilot123', callsign: 'N123AB',
    simulationMode: 'GEOFS_ROLEPLAY',
    proactiveIntent: 'traffic_avoidance',
    pilotMessage: 'Approach, provide a heading to avoid converging traffic.',
    conversation: [],
    aircraft: { type: 'C172', lat: 47.45, lon: -122.3, altitudeFt: 5000, speedKnots: 100, heading: 0, onGround: false },
    distanceFromAirportNm: 8,
    flightPlan: { available: false, activeIndex: 0, waypoints: [] },
    airport: { icao: 'KSEA', name: 'Seattle Tacoma', runways: [], taxiways: [], gates: [], holdingPoints: [], metar: '', runwayGeometry: [] },
    trafficSnapshot: { available: true, observedAt: Date.now(), source: 'GeoFS multiplayer user cache', radiusNm: 20,
      players: [{ callsign: 'UNKNOWN', lat: 47.46, lon: -122.3, altitudeFt: 4900, speedKnots: 100, heading: 180, distanceNm: 0.7 }] },
    groundRoute: { routeVerified: false }
  });
  assert.equal(status, 200);
  assert.equal(json.decision, 'ignore');
  assert.equal(json.reply, '');
  assert.equal(geminiCalls, beforeGemini);
  env.AIRPORT_TRAFFIC_COORDINATOR = previousCoordinator;
}

// A runway-specific request creates a complete distance-triggered vector plan without relying on Gemini.
{
  const beforeGemini = geminiCalls;
  const { status, json } = await call('/v1/request', {
    requestId: 'sim-approach-auto-vector-plan-13L', icao: 'KSEA', airportName: 'Seattle Tacoma',
    service: 'APPROACH', frequency: '119.200', pilotId: 'pilot123', callsign: 'N123AB',
    simulationMode: 'GEOFS_ROLEPLAY',
    pilotMessage: 'Approach, request vectors to runway 13L.',
    conversation: [],
    aircraft: { type: 'C172', lat: 47.50, lon: -122.43, altitudeFt: 5000, speedKnots: 100, heading: 180, onGround: false },
    distanceFromAirportNm: 8,
    airport: {
      icao: 'KSEA', name: 'Seattle Tacoma', runways: ['13L', '31R'], taxiways: [], gates: [], holdingPoints: [], metar: '',
      runwayGeometry: [{
        widthM: 45,
        ends: [
          { id: '13L', lat: 47.40, lon: -122.34 },
          { id: '31R', lat: 47.36, lon: -122.30 }
        ]
      }]
    },
    trafficSnapshot: { available: true, observedAt: Date.now(), source: 'GeoFS multiplayer user cache', radiusNm: 20, players: [] },
    groundRoute: { routeVerified: false }
  });
  assert.equal(status, 200);
  assert.equal(json.ok, true);
  assert.equal(json.decision, 'respond');
  assert.match(json.reply, /heading \d{3}.*runway 13L/i);
  assert.equal(json.approachPlan.runway, '13L');
  assert.equal(json.approachPlan.steps.length, 2);
  assert.deepEqual(json.approachPlan.steps.map(step => step.triggerDistanceNm), [4, 1.5]);
  assert.deepEqual(json.approachPlan.steps.map(step => step.targetDistanceNm), [1.5, 0]);
  assert.equal(json.approachPlan.initialTargetDistanceNm, 4);
  assert.equal(geminiCalls, beforeGemini, 'A selected-runway vector request is handled deterministically.');
}

// A runway answer after a clarification resumes the pending request without asking again.
{
  const beforeGemini = geminiCalls;
  const { status, json } = await call('/v1/request', {
    requestId: 'sim-approach-runway-clarification', icao: 'KSEA', airportName: 'Seattle Tacoma',
    service: 'APPROACH', frequency: '119.200', pilotId: 'pilot123', callsign: 'N123AB',
    simulationMode: 'GEOFS_ROLEPLAY',
    pilotMessage: 'Runway 13L.',
    conversation: [
      { role: 'user', text: 'Approach, request vectors to runway XX.' },
      { role: 'model', text: 'Which runway should I vector you to?' }
    ],
    aircraft: { type: 'C172', lat: 47.50, lon: -122.39, altitudeFt: 5000, speedKnots: 100, heading: 180, onGround: false },
    distanceFromAirportNm: 8,
    airport: {
      icao: 'KSEA', name: 'Seattle Tacoma', runways: ['13L', '31R'], taxiways: [], gates: [], holdingPoints: [], metar: '',
      runwayGeometry: [{
        widthM: 45,
        ends: [
          { id: '13L', lat: 47.36, lon: -122.30 },
          { id: '31R', lat: 47.40, lon: -122.34 }
        ]
      }]
    },
    trafficSnapshot: { available: true, observedAt: Date.now(), source: 'GeoFS multiplayer user cache', radiusNm: 20, players: [] },
    groundRoute: { routeVerified: false }
  });
  assert.equal(status, 200);
  assert.equal(json.decision, 'respond');
  assert.match(json.reply, /heading \d{3}.*runway 13L/i);
  assert.equal(json.approachPlan.runway, '13L');
  assert.equal(json.approachPlan.steps.length, 2);
  assert.equal(geminiCalls, beforeGemini, 'A runway clarification continuation is deterministic.');
}

// The chosen runway must exist in the chart and its threshold geometry must be present.
{
  const { status, json } = await call('/v1/request', {
    requestId: 'sim-approach-missing-chart-runway', icao: 'KSEA', airportName: 'Seattle Tacoma',
    service: 'APPROACH', frequency: '119.200', pilotId: 'pilot123', callsign: 'N123AB',
    simulationMode: 'GEOFS_ROLEPLAY',
    pilotMessage: 'Approach, request vectors to runway 13L.',
    conversation: [],
    aircraft: { type: 'C172', lat: 47.43, lon: -122.37, altitudeFt: 5000, speedKnots: 100, heading: 180, onGround: false },
    distanceFromAirportNm: 8,
    airport: { icao: 'KSEA', name: 'Seattle Tacoma', runways: ['09L'], taxiways: [], gates: [], holdingPoints: [], metar: '', runwayGeometry: [] },
    trafficSnapshot: { available: false, players: [] },
    groundRoute: { routeVerified: false }
  });
  assert.equal(status, 200);
  assert.equal(json.decision, 'respond');
  assert.equal(json.approachPlan, undefined);
  assert.match(json.reply, /runway 13L is not listed/i);
}

// A stale multiplayer snapshot permits the game action without exposing internal data diagnostics.
{
  const { status, json } = await call('/v1/request', {
    requestId: 'sim-takeoff-stale', icao: 'KSEA', airportName: 'Seattle Tacoma',
    service: 'TOWER', frequency: '119.900', pilotId: 'pilot123', callsign: 'N123AB',
    simulationMode: 'GEOFS_ROLEPLAY',
    pilotMessage: 'Tower, request takeoff clearance runway 09L.', conversation: [],
    aircraft: { type: 'C172', lat: 47.45, lon: -122.3, altitudeFt: 0, speedKnots: 0, heading: 90, onGround: true },
    distanceFromAirportNm: 1,
    airport: { icao: 'KSEA', name: 'Seattle Tacoma', runways: ['09L'], taxiways: [], gates: [], holdingPoints: [], metar: '',
      runwayGeometry: [{ widthM: 45, ends: [{ id: '09L', lat: 47.45, lon: -122.31 }, { id: '27R', lat: 47.45, lon: -122.29 }] }] },
    trafficSnapshot: { available: true, observedAt: Date.now() - 30000, source: 'GeoFS multiplayer user cache', radiusNm: 20, players: [] },
    groundRoute: { routeVerified: false }
  });
  assert.equal(status, 200);
  assert.match(json.reply, /cleared for takeoff/i);
  assert.doesNotMatch(json.reply, /permissive|gameplay mode|snapshot|geometry|unavailable|missing|stale/i);
}

// A takeoff request made on Ground returns a structured handoff to the published Tower channel.
{
  const { status, json } = await call('/v1/request', {
    requestId: 'sim-ground-takeoff-role', icao: 'KSEA', airportName: 'Seattle Tacoma',
    service: 'GROUND', frequency: '121.900', pilotId: 'pilot123', callsign: 'N123AB',
    simulationMode: 'GEOFS_ROLEPLAY',
    pilotMessage: 'Ground, request takeoff clearance runway 09L.', conversation: [],
    aircraft: { type: 'C172', lat: 47.45, lon: -122.3, altitudeFt: 0, speedKnots: 0, heading: 90, onGround: true },
    distanceFromAirportNm: 1,
    airport: { icao: 'KSEA', name: 'Seattle Tacoma', runways: ['09L'], taxiways: [], gates: [], holdingPoints: [], metar: '', frequencies: [
      { service: 'GROUND', frequency: '121.900', description: 'Ground' },
      { service: 'TOWER', frequency: '118.700', description: 'Tower' }
    ] },
    trafficSnapshot: { available: true, observedAt: Date.now(), players: [] },
    groundRoute: { routeVerified: false }
  });
  assert.equal(status, 200);
  assert.equal(json.workerBuild, '4.32.0');
  assert.deepEqual(json.handoff, { service: 'TOWER', frequency: '118.700' });
  assert.match(json.reply, /contact TOWER on 118\.700 MHz/i);
  assert.doesNotMatch(json.reply, /cleared for takeoff/i);
}

// Emergency follow-ups are handed to Gemini after the first deterministic acknowledgement.
{
  const before = geminiCalls;
  nextModelDecision = { decision: 'respond', reply: 'N123AB, priority active. Based on the supplied state, confirm the airport you intend to use.' };
  const { status, json } = await call('/v1/request', {
    requestId: 'sim-emergency-followup', icao: 'KSEA', airportName: 'Seattle Tacoma',
    service: 'TOWER', frequency: '119.900', pilotId: 'pilot123', callsign: 'N123AB',
    simulationMode: 'GEOFS_ROLEPLAY',
    pilotMessage: 'MAYDAY, simulated engine issue continues in GeoFS.',
    conversation: [
      { role: 'user', text: 'MAYDAY, simulated engine issue in GeoFS.' },
      { role: 'model', text: 'N123AB, simulated emergency acknowledged. Priority mode is active in this GeoFS session. State the in-game issue and intended airport; this is not real emergency support.' }
    ],
    aircraft: { type: 'C172', lat: 47.45, lon: -122.3, altitudeFt: 2500, speedKnots: 90, heading: 180 },
    distanceFromAirportNm: 3,
    airport: { icao: 'KSEA', name: 'Seattle Tacoma', runways: ['16L'], taxiways: [], gates: [], holdingPoints: [], metar: '' },
    trafficSnapshot: { available: true, observedAt: Date.now(), players: [] },
    groundRoute: { routeVerified: false }
  });
  assert.equal(status, 200);
  assert.match(json.reply, /priority active/i);
  assert.equal(geminiCalls, before + 1);
}

// Service handoffs can use only frequencies supplied by the airport database.
{
  nextModelDecision = { decision: 'respond', reply: 'N123AB, contact Tower on 119.900 MHz.' };
  const { status, json } = await call('/v1/request', {
    requestId: 'sim-handoff-valid', icao: 'KSEA', airportName: 'Seattle Tacoma',
    service: 'APPROACH', frequency: '119.200', pilotId: 'pilot123', callsign: 'N123AB',
    simulationMode: 'GEOFS_ROLEPLAY',
    pilotMessage: 'Approach, hand me off to Tower.', conversation: [],
    aircraft: { type: 'C172', altitudeFt: 5000, speedKnots: 100, heading: 180 },
    distanceFromAirportNm: 8,
    airport: { icao: 'KSEA', name: 'Seattle Tacoma', runways: [], taxiways: [], gates: [], holdingPoints: [], metar: '',
      frequencies: [{ service: 'TOWER', frequency: '119.900', description: 'Tower' }] },
    trafficSnapshot: { available: true, observedAt: Date.now(), players: [] },
    groundRoute: { routeVerified: false }
  });
  assert.equal(status, 200);
  assert.match(json.reply, /contact Tower on 119\.900 MHz/i);
}

{
  nextModelDecision = { decision: 'respond', reply: 'N123AB, contact Tower on 120.100 MHz.' };
  const { status, json } = await call('/v1/request', {
    requestId: 'sim-handoff-invalid', icao: 'KSEA', airportName: 'Seattle Tacoma',
    service: 'APPROACH', frequency: '119.200', pilotId: 'pilot123', callsign: 'N123AB',
    simulationMode: 'GEOFS_ROLEPLAY',
    pilotMessage: 'Approach, hand me off to Tower.', conversation: [],
    aircraft: { type: 'C172', altitudeFt: 5000, speedKnots: 100, heading: 180 },
    distanceFromAirportNm: 8,
    airport: { icao: 'KSEA', name: 'Seattle Tacoma', runways: [], taxiways: [], gates: [], holdingPoints: [], metar: '',
      frequencies: [{ service: 'TOWER', frequency: '119.900', description: 'Tower' }] },
    trafficSnapshot: { available: true, observedAt: Date.now(), players: [] },
    groundRoute: { routeVerified: false }
  });
  assert.equal(status, 200);
  assert.match(json.reply, /contact TOWER on 119\.900 MHz/i);
  assert.deepEqual(json.handoff, { service: 'TOWER', frequency: '119.900' });
}

// Traffic visibility is a game-only advisory, not a claim of real separation.
{
  const { status, json } = await call('/v1/request', {
    requestId: 'sim-traffic-advisory', icao: 'KSEA', airportName: 'Seattle Tacoma',
    service: 'CONTROL', frequency: '124.200', pilotId: 'pilot123', callsign: 'N123AB',
    simulationMode: 'GEOFS_ROLEPLAY',
    pilotMessage: 'Control, report nearby multiplayer traffic.', conversation: [],
    aircraft: { type: 'C172', lat: 47.45, lon: -122.3, altitudeFt: 5000, speedKnots: 100, heading: 180 },
    distanceFromAirportNm: 20,
    airport: { icao: 'KSEA', name: 'Seattle Tacoma', runways: [], taxiways: [], gates: [], holdingPoints: [], metar: '' },
    trafficSnapshot: { available: true, observedAt: Date.now(), radiusNm: 20, players: [
      { callsign: 'SIM22', lat: 47.46, lon: -122.3, altitudeFt: 4500, distanceNm: 0.6, relativeAltitudeFt: -500 }
    ] },
    groundRoute: { routeVerified: false }
  });
  assert.equal(status, 200);
  assert.match(json.reply, /nearby traffic:/i);
  assert.match(json.reply, /proximity alert:/i);
  assert.match(json.reply, /coordinate with Approach/i);
  assert.doesNotMatch(json.reply, /avoidance vector|turn toward heading/i);
}


// A model-generated takeoff-clearance phrase cannot bypass the deterministic runway gate.
{
  nextModelDecision = { decision: 'respond', reply: 'N123AB, cleared for takeoff runway 09L.' };
  const { status, json } = await call('/v1/request', {
    requestId: 'sim-model-clearance-gated', icao: 'KSEA', airportName: 'Seattle Tacoma',
    service: 'TOWER', frequency: '119.900', pilotId: 'pilot123', callsign: 'N123AB',
    simulationMode: 'GEOFS_ROLEPLAY',
    pilotMessage: 'Tower, thanks for the update.', conversation: [],
    aircraft: { type: 'C172', lat: 47.45, lon: -122.3, altitudeFt: 0, speedKnots: 0, heading: 90, onGround: true },
    distanceFromAirportNm: 1,
    airport: { icao: 'KSEA', name: 'Seattle Tacoma', runways: ['09L'], taxiways: [], gates: [], holdingPoints: [], metar: '',
      runwayGeometry: [{ widthM: 45, ends: [{ id: '09L', lat: 47.45, lon: -122.31 }, { id: '27R', lat: 47.45, lon: -122.29 }] }] },
    trafficSnapshot: { available: false, observedAt: Date.now(), players: [] },
    groundRoute: { routeVerified: false }
  });
  assert.equal(status, 200);
  assert.match(json.reply, /please clarify the operation you are requesting/i);
  assert.doesNotMatch(json.reply, /cleared for takeoff/i);
}

// Invalid simulated heading values are rejected by the Worker output validator.
{
  nextModelDecision = { decision: 'respond', reply: 'N123AB, turn heading 450 and maintain 3000 ft.' };
  const { status, json } = await call('/v1/request', {
    requestId: 'sim-invalid-heading', icao: 'KSEA', airportName: 'Seattle Tacoma',
    service: 'APPROACH', frequency: '119.200', pilotId: 'pilot123', callsign: 'N123AB',
    simulationMode: 'GEOFS_ROLEPLAY',
    pilotMessage: 'Approach, assign a simulated vector and altitude.', conversation: [],
    aircraft: { type: 'C172', altitudeFt: 5000, speedKnots: 100, heading: 180 },
    distanceFromAirportNm: 8,
    airport: { icao: 'KSEA', name: 'Seattle Tacoma', runways: [], taxiways: [], gates: [], holdingPoints: [], metar: '' },
    trafficSnapshot: { available: false, observedAt: Date.now(), players: [] },
    groundRoute: { routeVerified: false }
  });
  assert.equal(status, 200);
  assert.match(json.reply, /cannot confirm that instruction/i);
  assert.doesNotMatch(json.reply, /heading 450/i);
}

// A squawk code used in GeoFS role-play must be a four-digit octal value.
{
  nextModelDecision = { decision: 'respond', reply: 'N123AB, squawk 9987 for this GeoFS session.' };
  const { status, json } = await call('/v1/request', {
    requestId: 'sim-invalid-squawk', icao: 'KSEA', airportName: 'Seattle Tacoma',
    service: 'CLEARANCE', frequency: '121.700', pilotId: 'pilot123', callsign: 'N123AB',
    simulationMode: 'GEOFS_ROLEPLAY',
    pilotMessage: 'Clearance, assign a simulated squawk code.', conversation: [],
    aircraft: { type: 'C172', altitudeFt: 0, speedKnots: 0, heading: 0, onGround: true },
    distanceFromAirportNm: 1,
    airport: { icao: 'KSEA', name: 'Seattle Tacoma', runways: [], taxiways: [], gates: [], holdingPoints: [], metar: '' },
    trafficSnapshot: { available: false, observedAt: Date.now(), players: [] },
    groundRoute: { routeVerified: false }
  });
  assert.equal(status, 200);
  assert.match(json.reply, /cannot confirm that instruction/i);
  assert.doesNotMatch(json.reply, /squawk 9987/i);
}

// The legacy API keeps its non-simulation human-operation gate.
{
  const { status, json } = await call('/v1/request', {
    requestId: 'legacy-human-gate', icao: 'KSEA', airportName: 'Seattle Tacoma',
    service: 'TOWER', frequency: '119.900', pilotId: 'pilot123', callsign: 'N123AB',
    pilotMessage: 'Tower, request takeoff clearance runway 09L.', conversation: [],
    aircraft: { type: 'C172', altitudeFt: 0, speedKnots: 0, heading: 90 },
    distanceFromAirportNm: 1,
    airport: { icao: 'KSEA', name: 'Seattle Tacoma', runways: ['09L'], taxiways: [], gates: [], holdingPoints: [], metar: '' },
    groundRoute: { routeVerified: false }
  });
  assert.equal(status, 200);
  assert.equal(json.decision, 'human_required');
}

console.log('PASS: 14 services, Ground routes, simulated runway operations, fresh traffic gates, emergency follow-ups, validated vectors/altitudes/squawks, verified handoffs and legacy compatibility.');