import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const source = await readFile(new URL('../GeoFS_ATC_Desk_v4.29.2.user.js', import.meta.url), 'utf8');
const table = source.match(/const AIRPORT_FREQUENCY_TYPES = \{[\s\S]*?\n  \};/)?.[0];
const classifier = source.match(/function classifyAirportFrequency\(typeValue, descriptionValue\) \{[\s\S]*?\n  \}\n\n  function parseCsvRows/)?.[0]?.replace(/\n\n  function parseCsvRows$/, '');
const parser = source.match(/function parseCsvRows\(csvText\) \{[\s\S]*?return byAirport;\n  \}/)?.[0];
assert.ok(table && classifier && parser, 'Frequency table, classifier and CSV parser must be extractable');
const clean = value => String(value ?? '').replace(/\s+/g, ' ').trim();
const normalizeComFrequency = value => {
  const n = Number(String(value ?? '').trim());
  if (!Number.isFinite(n) || n < 118 || n > 136.975) return '';
  return n.toFixed(3);
};
const getDatabase = new Function('clean', 'normalizeComFrequency', `${table}\n${classifier}\n${parser}\nreturn parseAirportFrequencyDatabase;`)(clean, normalizeComFrequency);
const csv = [
  'airport_ident,type,description,frequency_mhz',
  'EGLL,APP,Approach West,119.725',
  'EGLL,APP,Approach East,120.400',
  'EGLL,APCH,Approach Director duplicate sector,121.000',
  'EGLL,DIR,Director,121.300',
  'EGLL,DIR,Director duplicate,121.500',
  'EGLL,UNIC,UNICOM,123.450',
  'EGLL,APN,Apron Control,121.850',
  'EGLL,WX,Weather,122.000',
  'EGLL,ATF,Common Traffic Advisory,122.800',
  'EGLL,ATIS,Terminal Information,128.075',
  'EGLL,TWR,Tower,118.500',
  'EGLL,TWR,Tower duplicate secondary,119.100',
  'EGLL,DEL,Clearance Delivery,121.700',
  'EGLL,CLR,Clearance duplicate,121.900',
  'EGLL,DPT,Departure,120.525',
  'EGLL,RMP,Ramp,121.950',
  'EGLL,APP,Approach West duplicate,119.725'
].join('\n');
const rows = getDatabase(csv).get('EGLL');
assert.ok(rows, 'Airport rows should load');
const services = new Set(rows.map(row => row.service));
for (const service of ['APPROACH', 'DIRECTOR', 'UNICOM', 'RAMP', 'WEATHER', 'CTAF', 'ATIS', 'TOWER', 'CLEARANCE', 'DEPARTURE']) {
  assert.ok(services.has(service), `Expected ${service} to be classified`);
}
assert.equal(rows.filter(row => row.service === 'APPROACH').length, 1,
  'Only one canonical Approach frequency must be retained');
assert.equal(rows.find(row => row.service === 'APPROACH').frequency, '119.725',
  'Canonical APP type is preferred over alternate Approach aliases');
assert.equal(rows.filter(row => row.service === 'DIRECTOR').length, 1,
  'Only one Director frequency must be retained');
assert.equal(rows.find(row => row.service === 'DIRECTOR').frequency, '121.300',
  'DIR is a distinct Director service and its first canonical frequency is selected');
for (const service of new Set(rows.map(row => row.service))) {
  assert.equal(rows.filter(row => row.service === service).length, 1, `Only one ${service} frequency should be retained`);
}
assert.equal(rows.find(row => row.service === 'TOWER').frequency, '118.500',
  'Only the canonical Tower frequency is retained');
assert.equal(rows.find(row => row.service === 'CLEARANCE').frequency, '121.700',
  'Only the canonical Clearance frequency is retained');
assert.equal(rows.find(row => row.service === 'DEPARTURE').frequency, '120.525',
  'DPT is normalized to Departure');
assert.equal(rows.filter(row => row.frequency === '119.725').length, 1,
  'Duplicate rows must be collapsed');
console.log('PASS: one canonical frequency per service, DIR/Director classification and alias handling.');