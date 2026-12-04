import assert from 'node:assert/strict';
import Worker from '../ai-worker/worker.mjs';

const coordinatorCalls = [];
const env = {
  AIRPORT_TRAFFIC_COORDINATOR: {
    idFromName(icao) { assert.equal(icao, 'KSEA'); return icao; },
    get(id) {
      assert.equal(id, 'KSEA');
      return {
        async fetch(request) {
          const body = await request.json();
          coordinatorCalls.push(body);
          const isArrival = body.intent === 'arrival_sequence';
          return Response.json({
            ok: true, available: true, icao: body.icao,
            trafficAvailable: false,
            queueKind: isArrival ? 'arrival' : 'departure',
            queuePosition: isArrival ? 1 : 2,
            queueLength: isArrival ? 1 : 2,
            queue: [], sequences: [],
            ownQueues: body.heartbeat ? [{ runway: '09L', kind: 'departure', position: 2, total: 3 }] : [],
            operationAllowed: null, blockReason: '',
            runwayOccupiedBy: '', activeOperation: null, conflicts: []
          });
        }
      };
    }
  }
};

async function send(service, message, pilotId, onGround) {
  const request = new Request('https://geofs-atc-ai.test/v1/request', {
    method: 'POST',
    headers: {
      Origin: 'https://beta.geo-fs.com',
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      requestId: 'coord-' + pilotId,
      icao: 'KSEA', airportName: 'Seattle Tacoma',
      service, frequency: service === 'TOWER' ? '119.900' : '119.200',
      pilotId, callsign: pilotId.toUpperCase(),
      pilotMessage: message, conversation: [],
      simulationMode: 'GEOFS_ROLEPLAY',
      aircraft: {
        type: 'C172', lat: 47.45, lon: -122.30,
        altitudeFt: onGround ? 0 : 1800,
        speedKnots: onGround ? 0 : 100,
        heading: 90, onGround
      },
      trafficSnapshot: { available: false, observedAt: Date.now(), players: [] },
      distanceFromAirportNm: 1.2,
      airport: {
        icao: 'KSEA', name: 'Seattle Tacoma',
        runways: ['09L'], runwayGeometry: [],
        frequencies: [], taxiways: [], gates: [], holdingPoints: [], metar: ''
      },
      groundRoute: { routeVerified: false, routeLevel: 'none' }
    })
  });
  const response = await Worker.fetch(request, env, {});
  const payload = await response.json();
  assert.equal(response.status, 200);
  assert.equal(payload.workerBuild, '4.29.1');
  return payload;
}

{
  const result = await send('TOWER', 'Tower, request departure sequence runway 09L.', 'pilot123', true);
  assert.match(result.reply, /number 2 in the departure sequence/i);
  assert.equal(coordinatorCalls[0].icao, 'KSEA');
  assert.equal(coordinatorCalls[0].intent, 'departure_sequence');
  assert.equal(coordinatorCalls[0].runway, '09L');
  assert.equal(coordinatorCalls[0].aircraft.onGround, true);
}

{
  const result = await send('APPROACH', 'Approach, request landing sequence runway 09L.', 'pilot456', false);
  assert.match(result.reply, /number 1 in the arrival sequence/i);
  assert.equal(coordinatorCalls[1].intent, 'arrival_sequence');
  assert.equal(coordinatorCalls[1].aircraft.onGround, false);
}


{
  const request = new Request('https://geofs-atc-ai.test/v1/telemetry', {
    method: 'POST',
    headers: {
      Origin: 'https://beta.geo-fs.com',
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      requestId: 'telemetry-pilot123', icao: 'KSEA', airportName: 'Seattle Tacoma',
      service: 'TOWER', frequency: '119.900', pilotId: 'pilot123', callsign: 'N123AB',
      pilotMessage: 'Telemetry heartbeat', conversation: [], simulationMode: 'GEOFS_ROLEPLAY',
      aircraft: { type: 'C172', lat: 47.45, lon: -122.30, altitudeFt: 0, speedKnots: 0, heading: 90, onGround: true },
      trafficSnapshot: { available: false, observedAt: Date.now(), players: [] },
      distanceFromAirportNm: 1.2,
      airport: { icao: 'KSEA', name: 'Seattle Tacoma', runways: ['09L'], runwayGeometry: [], frequencies: [], taxiways: [], gates: [], holdingPoints: [], metar: '' },
      groundRoute: { routeVerified: false, routeLevel: 'none' }
    })
  });
  const response = await Worker.fetch(request, env, {});
  const payload = await response.json();
  assert.equal(response.status, 200);
  assert.equal(payload.workerBuild, '4.29.1');
  assert.equal(payload.coordinationAvailable, true);
  assert.equal(coordinatorCalls[2].heartbeat, true);
  assert.equal(coordinatorCalls[2].intent, '');
}

console.log('PASS: /v1/request sends GeoFS departure and arrival sequence requests to the shared airport Durable Object.');
