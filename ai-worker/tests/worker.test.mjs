import test from 'node:test';
import assert from 'node:assert/strict';
import worker, { GeoFSRateLimiter, GeoFSAiPrivateChannel } from '../worker.mjs';

const ORIGIN = 'https://beta.geo-fs.com';
const BASE = 'https://geofs-atc-ai.test';

class MockRateLimitBinding {
  constructor(outcome = { allowed: true, dailyRemaining: 499, monthlyRemaining: 4999 }) { this.outcome = outcome; this.calls = 0; }
  idFromName(name) { return name; }
  get() {
    return { fetch: async () => { this.calls++; return Response.json(this.outcome); } };
  }
}

class MockPrivateChannelBinding {
  constructor() { this.messages = []; this.lastRequest = null; }
  idFromName(name) { return name; }
  get() {
    return { fetch: async request => {
      this.lastRequest = request;
      if (new URL(request.url).pathname === '/v1/push') {
        const body = await request.json();
        this.messages.push(body);
        return Response.json({ ok: true, delivered: 1, queued: false }, { status: 202 });
      }
      return Response.json({ ok: true });
    } };
  }
}

function env(overrides = {}) {
  return {
    GEMINI_API_KEY: 'test-secret-never-returned',
    AI_RATE_LIMITER: new MockRateLimitBinding(),
    AI_PRIVATE_CHANNEL: new MockPrivateChannelBinding(),
    ...overrides
  };
}

function makeRequest(path, body, method = 'POST', origin = ORIGIN) {
  return new Request(`${BASE}${path}`, {
    method,
    headers: {
      ...(origin ? { Origin: origin } : {}),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' })
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
}

const validBody = {
  requestId: 'message-unique-01',
  icao: 'KJFK',
  airportName: 'John F. Kennedy International',
  service: 'GROUND',
  frequency: '121.900',
  pilotId: '2p0h3m8x',
  callsign: 'N123AB',
  pilotMessage: 'Ground, N123AB at gate 12, request taxi to runway 31L.',
  aircraft: { type: 'Boeing 737', altitudeFt: 0, speedKnots: 0, heading: 90 },
  distanceFromAirportNm: 0.3,
  airport: {
    icao: 'KJFK', name: 'John F. Kennedy International',
    runways: ['04L', '04R', '13L', '13R', '22L', '22R', '31L', '31R'],
    taxiways: ['A', 'B', 'C'], gates: ['12'], holdingPoints: [], metar: 'KJFK 301651Z 22012KT 10SM FEW035 12/04 A2992'
  },
  groundRoute: { routeVerified: false, runway: '', taxiways: [], holdingPoint: '' }
};

test('private AI delivery is routed through the dedicated inbox, not the GeoFS chat transport', async () => {
  const environment = env();
  const response = await worker.fetch(makeRequest('/v1/deliver', {
    recipientId: '2p0h3m8x', messageId: 'private-test-1', frequency: '121.900',
    text: 'N123AB, hold position.', icao: 'KJFK', service: 'GROUND', author: 'AI GROUND'
  }), environment);
  assert.equal(response.status, 202);
  assert.deepEqual(await response.json(), { ok: true, delivered: 1, queued: false });
  assert.equal(environment.AI_PRIVATE_CHANNEL.messages.length, 1);
  assert.equal(environment.AI_PRIVATE_CHANNEL.messages[0].recipientId, '2p0h3m8x');
  assert.equal(environment.AI_PRIVATE_CHANNEL.messages[0].text, 'N123AB, hold position.');
  assert.equal(new URL(environment.AI_PRIVATE_CHANNEL.lastRequest.url).pathname, '/v1/push');
});

test('private AI delivery validates recipient, frequency, service and text', async () => {
  const environment = env();
  const response = await worker.fetch(makeRequest('/v1/deliver', {
    recipientId: 'bad recipient', messageId: 'x', frequency: '121.9',
    text: 'hello', icao: 'KJFK', service: 'GROUND'
  }), environment);
  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /Invalid private recipient/);
  assert.equal(environment.AI_PRIVATE_CHANNEL.messages.length, 0);
});

test('private AI delivery rejects foreign origins', async () => {
  const response = await worker.fetch(makeRequest('/v1/deliver', {
    recipientId: '2p0h3m8x', messageId: 'x', frequency: '121.900',
    text: 'N123AB, hold position.', icao: 'KJFK', service: 'GROUND'
  }, 'POST', 'https://example.com'), env());
  assert.equal(response.status, 403);
});

test('private channel durable object sends only to sockets tagged for the recipient', async () => {
  const sent = [];
  const sockets = {
    'recipient:pilota': [{ readyState: 1, send: value => sent.push(['pilota', JSON.parse(value)]) }],
    'recipient:pilotb': [{ readyState: 1, send: value => sent.push(['pilotb', JSON.parse(value)]) }]
  };
  const data = new Map();
  const ctx = {
    storage: {
      get: async key => data.get(key),
      put: async (key, value) => data.set(key, structuredClone(value))
    },
    getWebSockets: tag => sockets[tag] || []
  };
  const channel = new GeoFSAiPrivateChannel(ctx, {});
  const request = new Request('https://private-channel/v1/push', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      recipientId: 'pilota', messageId: 'm1', frequency: '118.700',
      text: 'N123AB, contact Tower.', icao: 'KJFK', service: 'TOWER', ipHash: 'ip1'
    })
  });
  const response = await channel.fetch(request, {});
  assert.equal(response.status, 200);
  assert.equal(sent.length, 1);
  assert.equal(sent[0][0], 'pilota');
  assert.equal(sent[0][1].type, 'GAF_AI_VOICE');
  assert.equal(sent[0][1].text, 'N123AB, contact Tower.');
});

test('private voice channel queues a short-lived message when the pilot is not connected yet', async () => {
  const data = new Map();
  const ctx = {
    storage: {
      get: async key => data.get(key),
      put: async (key, value) => data.set(key, structuredClone(value))
    },
    getWebSockets: () => []
  };
  const channel = new GeoFSAiPrivateChannel(ctx, {});
  const response = await channel.fetch(new Request('https://private-channel/v1/push', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      recipientId: 'pilotb', messageId: 'pending-1', frequency: '121.900',
      text: 'N123AB, remain in position.', icao: 'KJFK', service: 'GROUND', ipHash: 'ip-b'
    })
  }), {});
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.queued, true);
  const stored = await data.get('private-state');
  assert.equal(stored.pending.pilotb.length, 1);
  assert.equal(stored.pending.pilotb[0].type, 'GAF_AI_VOICE');
  assert.ok(stored.pending.pilotb[0].expiresAt > Date.now());
});

test('private WebSocket connection route validates and forwards recipient identity', async () => {
  const environment = env();
  const request = new Request(`${BASE}/v1/connect?recipientId=2p0h3m8x`, {
    method: 'GET', headers: { Origin: ORIGIN, Upgrade: 'websocket' }
  });
  const response = await worker.fetch(request, environment);
  assert.equal(response.status, 200);
  assert.ok(environment.AI_PRIVATE_CHANNEL.lastRequest.url.includes('/v1/connect?recipientId=2p0h3m8x'));
});

test('health endpoint reports ready only when key, rate limiter and private channel exist', async () => {
  const ready = await worker.fetch(makeRequest('/health', undefined, 'GET'), env());
  assert.equal(ready.status, 200);
  assert.equal((await ready.json()).ok, true);

  const notReady = await worker.fetch(makeRequest('/health', undefined, 'GET'), env({ GEMINI_API_KEY: '' }));
  assert.equal(notReady.status, 503);
  assert.equal((await notReady.json()).ok, false);

  const missingChannel = await worker.fetch(makeRequest('/health', undefined, 'GET'), env({ AI_PRIVATE_CHANNEL: null }));
  assert.equal(missingChannel.status, 503);
});

test('allows a no-Origin top-level health check but not a no-Origin API request', async () => {
  const health = await worker.fetch(makeRequest('/health', undefined, 'GET', ''), env());
  assert.equal(health.status, 200);
  assert.equal((await health.json()).ok, true);

  const api = await worker.fetch(makeRequest('/v1/respond', validBody, 'POST', ''), env());
  assert.equal(api.status, 403);
});

test('rejects origins other than the GeoFS Beta origin', async () => {
  const response = await worker.fetch(makeRequest('/health', undefined, 'GET', 'https://example.com'), env());
  assert.equal(response.status, 403);
});

test('answers CORS preflight for GeoFS Beta', async () => {
  const response = await worker.fetch(makeRequest('/v1/respond', undefined, 'OPTIONS'), env());
  assert.equal(response.status, 204);
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), ORIGIN);
});

test('rejects malformed or unsupported request payloads', async () => {
  const response = await worker.fetch(makeRequest('/v1/respond', { ...validBody, service: 'APPROACH' }), env());
  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /Unsupported ATC service/);
});

test('Tower runway requests are routed to human ATC without calling the model', async () => {
  const environment = env();
  const response = await worker.fetch(makeRequest('/v1/respond', {
    ...validBody, service: 'TOWER', frequency: '118.700', pilotMessage: 'N123AB ready for takeoff runway 31L.'
  }), environment);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { decision: 'human_required', reply: '' });
  assert.equal(environment.AI_RATE_LIMITER.calls, 0);
});

test('Ground model output cannot invent taxi instructions when no verified route exists', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    assert.match(String(url), /gemini-3\.5-flash-lite:generateContent$/);
    assert.equal(options.headers['x-goog-api-key'], 'test-secret-never-returned');
    return Response.json({
      candidates: [{ content: { parts: [{ text: JSON.stringify({ decision: 'respond', reply: 'Taxi via A to runway 31L.' }) }] } }]
    });
  };
  try {
    const response = await worker.fetch(makeRequest('/v1/respond', validBody), env());
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.decision, 'respond');
    assert.match(result.reply, /confirm your current stand or gate/i);
    assert.match(result.reply, /Remain in position/i);
  } finally { globalThis.fetch = originalFetch; }
});

test('returns 429 when the central rate limiter denies a player', async () => {
  const environment = env({ AI_RATE_LIMITER: new MockRateLimitBinding({ allowed: false, reason: 'Monthly AI request budget reached.' }) });
  const response = await worker.fetch(makeRequest('/v1/respond', validBody), environment);
  assert.equal(response.status, 429);
  assert.match((await response.json()).error, /Monthly AI request budget/);
});

test('durable rate limiter enforces per-player hourly limits and shared monthly budget', async () => {
  const data = new Map();
  const storage = {
    get: async key => data.get(key),
    put: async (key, value) => data.set(key, structuredClone(value)),
    transaction: async callback => callback({
      get: async key => data.get(key),
      put: async (key, value) => data.set(key, structuredClone(value))
    })
  };
  const limiter = new GeoFSRateLimiter({ storage }, {});
  const req = () => new Request('https://rate-limiter/check', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ipHash: 'ip-hash', pilotId: 'pilot-hash' })
  });
  let last;
  for (let i = 0; i < 13; i++) last = await limiter.fetch(req(), { AI_PER_PLAYER_HOURLY: 12, AI_PER_IP_HOURLY: 30, AI_DAILY_LIMIT: 500, AI_MONTHLY_LIMIT: 5000 });
  const outcome = await last.json();
  assert.equal(outcome.allowed, false);
  assert.match(outcome.reason, /Pilot hourly limit/);
});


test('emergency and distress requests are routed to human ATC without calling the model', async () => {
  const environment = env();
  const response = await worker.fetch(makeRequest('/v1/respond', {
    ...validBody, pilotMessage: 'MAYDAY, N123AB, engine failure.'
  }), environment);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { decision: 'human_required', reply: '' });
  assert.equal(environment.AI_RATE_LIMITER.calls, 0);
});

test('Tower model output containing a runway clearance is rejected', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => Response.json({
    candidates: [{ content: { parts: [{ text: JSON.stringify({ decision: 'respond', reply: 'N123AB, cleared to land runway 31L.' }) }] } }]
  });
  try {
    const response = await worker.fetch(makeRequest('/v1/respond', {
      ...validBody, service: 'TOWER', frequency: '118.700',
      pilotMessage: 'Tower, can you confirm the current weather?'
    }), env());
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { decision: 'human_required', reply: '' });
  } finally { globalThis.fetch = originalFetch; }
});


test('Tower taxi, pushback and parking requests are handed to Ground without calling the model', async () => {
  const environment = env();
  const response = await worker.fetch(makeRequest('/v1/respond', {
    ...validBody, service: 'TOWER', frequency: '118.700',
    pilotMessage: 'Tower, request taxi from gate 12 to runway 31L.'
  }), environment);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { decision: 'human_required', reply: '' });
  assert.equal(environment.AI_RATE_LIMITER.calls, 0);
});


test('Tower output cannot provide taxi movement instructions even for an informational question', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => Response.json({
    candidates: [{ content: { parts: [{ text: JSON.stringify({ decision: 'respond', reply: 'Taxi via A to stand 12.' }) }] } }]
  });
  try {
    const response = await worker.fetch(makeRequest('/v1/respond', {
      ...validBody, service: 'TOWER', frequency: '118.700',
      pilotMessage: 'Tower, can you provide the latest information?'
    }), env());
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { decision: 'human_required', reply: '' });
  } finally { globalThis.fetch = originalFetch; }
});
