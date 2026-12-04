import assert from 'node:assert/strict';
import { GeoFSAirportTrafficCoordinator } from '../ai-worker/airport-traffic-coordinator.mjs';

function createCoordinator() {
  const values = new Map();
  const storage = {
    async transaction(callback) {
      return callback({
        get: async key => values.has(key) ? structuredClone(values.get(key)) : undefined,
        put: async (key, value) => values.set(key, structuredClone(value))
      });
    }
  };
  return new GeoFSAirportTrafficCoordinator({ storage }, {});
}

async function call(coordinator, input) {
  const response = await coordinator.fetch(new Request('https://airport-traffic.test/v1/control', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input)
  }));
  assert.equal(response.status, 200);
  return response.json();
}

function base(pilotId, callsign, intent, runway = '09L') {
  return {
    icao: 'KSEA', pilotId, callsign, service: 'TOWER', intent, runway,
    aircraft: {
      lat: 47.45, lon: -122.312, altitudeFt: 0,
      speedKnots: 0, heading: 90, onGround: true
    },
    trafficSnapshot: { available: false, observedAt: Date.now(), players: [] },
    airport: { runways: ['09L', '27R'], runwayGeometry: [{
      widthM: 45,
      ends: [{ id: '09L', lat: 47.45, lon: -122.31 }, { id: '27R', lat: 47.45, lon: -122.29 }]
    }] }
  };
}

// FIFO sequence: the first aircraft receives the slot; the second waits.
{
  const coordinator = createCoordinator();
  const first = await call(coordinator, base('pilot-a', 'N123AB', 'departure_sequence'));
  const second = await call(coordinator, base('pilot-b', 'N456CD', 'departure_sequence'));
  assert.equal(first.queuePosition, 1);
  assert.equal(first.queue[0].callsign, 'N123AB');
  assert.equal(second.queuePosition, 2);
  assert.equal(second.sequences[0].departure, 2);

  const secondTakeoff = await call(coordinator, base('pilot-b', 'N456CD', 'takeoff'));
  assert.equal(secondTakeoff.operationAllowed, false);
  assert.equal(secondTakeoff.blockReason, 'sequence_queue');

  const firstTakeoff = await call(coordinator, base('pilot-a', 'N123AB', 'takeoff'));
  assert.equal(firstTakeoff.operationAllowed, true);
  assert.equal(firstTakeoff.activeOperation.callsign, 'N123AB');

  // A fresh in-game phase change releases the first aircraft's slot and queue entry.
  const firstAirborne = base('pilot-a', 'N123AB', '');
  firstAirborne.aircraft.onGround = false;
  firstAirborne.aircraft.altitudeFt = 1500;
  firstAirborne.aircraft.speedKnots = 90;
  const released = await call(coordinator, firstAirborne);
  assert.equal(released.activeOperation, null);
  assert.equal(released.queueLength, 1);

  const secondNowFirst = await call(coordinator, base('pilot-b', 'N456CD', 'takeoff'));
  assert.equal(secondNowFirst.queuePosition, 1);
  assert.equal(secondNowFirst.operationAllowed, true);
}

// Landing and departure requests use the same per-runway FIFO sequence.
{
  const coordinator = createCoordinator();
  const arrival = base('pilot-arr', 'ARR001', 'arrival_sequence');
  arrival.aircraft.onGround = false;
  arrival.aircraft.altitudeFt = 1800;
  const arrivalResult = await call(coordinator, arrival);
  assert.equal(arrivalResult.queueKind, 'arrival');

  const departure = base('pilot-dep', 'DEP001', 'departure_sequence');
  const departureResult = await call(coordinator, departure);
  assert.equal(departureResult.queuePosition, 2);
  assert.equal(departureResult.queue[0].kind, 'arrival');
}

// Fresh multiplayer telemetry on the charted runway prevents a second runway operation.
{
  const coordinator = createCoordinator();
  const input = base('pilot-own', 'OWN001', 'takeoff');
  input.trafficSnapshot = {
    available: true, observedAt: Date.now(), radiusNm: 20,
    players: [{
      callsign: 'SIM777', lat: 47.45, lon: -122.305,
      altitudeFt: 0, speedKnots: 0, heading: 90, onGround: true
    }]
  };
  const result = await call(coordinator, input);
  assert.equal(result.operationAllowed, false);
  assert.equal(result.blockReason, 'runway_occupied');
  assert.equal(result.runwayOccupiedBy, 'SIM777');
}

// Converging in-game tracks produce a conflict alert and hold a landing sequence.
{
  const coordinator = createCoordinator();
  const input = base('pilot-arr', 'ARR001', 'landing');
  input.aircraft.onGround = false;
  input.aircraft.altitudeFt = 2200;
  input.aircraft.speedKnots = 110;
  input.aircraft.heading = 90;
  input.trafficSnapshot = {
    available: true, observedAt: Date.now(), radiusNm: 20,
    players: [{
      callsign: 'SIM222', lat: 47.45, lon: -122.299,
      altitudeFt: 2250, speedKnots: 110, heading: 270, onGround: false
    }]
  };
  const result = await call(coordinator, input);
  assert.equal(result.trafficAvailable, true);
  assert.equal(result.conflicts[0].callsign, 'SIM222');
  assert.equal(result.operationAllowed, false);
  assert.equal(result.blockReason, 'traffic_conflict');
}

// Unidentified or incomplete multiplayer tracks cannot create conflict warnings or block a valid arrival.
{
  const coordinator = createCoordinator();
  const input = base('pilot-arr', 'ARR002', 'landing');
  input.aircraft.onGround = false;
  input.aircraft.altitudeFt = 2200;
  input.aircraft.speedKnots = 110;
  input.aircraft.heading = 90;
  input.trafficSnapshot = {
    available: true, observedAt: Date.now(), radiusNm: 20,
    players: [
      {
        callsign: 'UNKNOWN', lat: 47.45, lon: -122.299,
        altitudeFt: 2250, speedKnots: 110, heading: 270, onGround: false
      },
      {
        callsign: 'SIM333', lat: 47.45, lon: -122.299,
        altitudeFt: 2250, speedKnots: null, heading: null, onGround: false
      }
    ]
  };
  const result = await call(coordinator, input);
  assert.equal(result.trafficAvailable, true);
  assert.equal(result.conflicts.length, 0);
  assert.equal(result.operationAllowed, true);
}

// An old snapshot is not promoted to a positive conflict or runway-occupancy claim.
{
  const coordinator = createCoordinator();
  const input = base('pilot-own', 'OWN001', 'takeoff');
  input.trafficSnapshot = {
    available: true, observedAt: Date.now() - 20_000, radiusNm: 20,
    players: [{ callsign: 'OLD01', lat: 47.45, lon: -122.305, altitudeFt: 0, onGround: true }]
  };
  const result = await call(coordinator, input);
  assert.equal(result.trafficAvailable, false);
  assert.equal(result.conflicts.length, 0);
  assert.equal(result.runwayOccupiedBy, '');
  assert.equal(result.operationAllowed, true);
}


// An arrival keeps the runway slot after touchdown until its own track vacates the runway.
{
  const coordinator = createCoordinator();
  const arrival = base('pilot-arrival', 'ARR009', 'landing');
  arrival.aircraft.onGround = false;
  arrival.aircraft.altitudeFt = 1500;
  arrival.aircraft.speedKnots = 90;
  const cleared = await call(coordinator, arrival);
  assert.equal(cleared.operationAllowed, true);

  const touchdown = base('pilot-arrival', 'ARR009', '');
  touchdown.aircraft.onGround = true;
  touchdown.aircraft.lat = 47.45;
  touchdown.aircraft.lon = -122.305;
  touchdown.aircraft.altitudeFt = 0;
  touchdown.aircraft.speedKnots = 30;
  const onRunway = await call(coordinator, touchdown);
  assert.equal(onRunway.activeOperation.callsign, 'ARR009');
  assert.equal(onRunway.queueLength, 1);

  const vacated = base('pilot-arrival', 'ARR009', '');
  vacated.aircraft.onGround = true;
  vacated.aircraft.lat = 47.451;
  vacated.aircraft.lon = -122.30;
  vacated.aircraft.altitudeFt = 0;
  vacated.aircraft.speedKnots = 8;
  const clear = await call(coordinator, vacated);
  assert.equal(clear.activeOperation, null);
  assert.equal(clear.queueLength, 0);
}

// Heartbeats keep a queued pilot's position fresh without Gemini calls.
{
  const coordinator = createCoordinator();
  const queued = await call(coordinator, base('pilot-hb', 'HB001', 'departure_sequence'));
  assert.equal(queued.queuePosition, 1);

  const heartbeat = base('pilot-hb', 'HB001', '');
  heartbeat.heartbeat = true;
  const refreshed = await call(coordinator, heartbeat);
  assert.equal(refreshed.throttled, undefined);
  assert.equal(refreshed.ownQueues[0].position, 1);

  const tooSoon = await call(coordinator, heartbeat);
  assert.equal(tooSoon.throttled, true);
}

// Reciprocal runway directions share the same sequence and operation lock.
{
  const coordinator = createCoordinator();
  const first = await call(coordinator, base('pilot-west', 'WEST01', 'takeoff', '09L'));
  assert.equal(first.operationAllowed, true);
  assert.equal(first.activeOperation.callsign, 'WEST01');

  const oppositeDirection = await call(coordinator, base('pilot-east', 'EAST01', 'takeoff', '27R'));
  assert.equal(oppositeDirection.operationAllowed, false);
  assert.equal(oppositeDirection.blockReason, 'sequence_queue');
  assert.equal(oppositeDirection.queuePosition, 2);
  assert.equal(oppositeDirection.activeOperation.callsign, 'WEST01');
  assert.equal(oppositeDirection.queue[0].runway, '09L');
  assert.equal(oppositeDirection.queue[1].runway, '27R');
}

console.log('PASS: airport FIFO sequencing, shared runway slot, phase-change release, runway occupancy, game conflict alerts and stale snapshot handling.');
