import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import test from 'node:test';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const source = readFileSync(new URL('../src/services/store-distance.ts', import.meta.url), 'utf8').replaceAll('import.meta.env.VITE_GOONG_API_KEY', '"test-key"');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
function harness() {
  const calls = [];
  let result = { lat: 10.844065, lng: 106.845846 };
  const exports = {};
  vm.runInNewContext(compiled, {
    exports, Date, Map, Number, Math,
    localStorage: { getItem: () => JSON.stringify({ lat: 21.02, lng: 105.83 }) },
    require: name => name.includes('delivery-location') ? {
      readDeliveryLocation: (lat, lng) => lat == null || lng == null ? null : { lat: Number(lat), lng: Number(lng) },
    } : {
      geocodeGoong: async (_key, { address }) => {
        calls.push(address);
        return { results: result ? [{ geometry: { location: { lat: () => result.lat, lng: () => result.lng } } }] : [] };
      },
    },
  });
  return { api: exports, calls, setResult: value => { result = value; } };
}

test('Saved shop GPS takes precedence over geocoding and old browser coordinates', async () => {
  const { api, calls } = harness();
  const point = await api.resolveStoreCoordinates({ id: 'shop', address: 'BE3 Grand Park', latitude: '10.844065', longitude: '106.845846' });
  assert.equal(point.lat, 10.844065);
  assert.equal(point.lng, 106.845846);
  assert.equal(calls.length, 0);
  const info = api.evaluateStoreDistance({ lat: 10.845, lng: 106.84 }, point);
  assert.ok(info.distanceKm < 1);
  assert.equal(info.isNearby, true);
});

test('An address change invalidates the previous shop coordinate lookup', async () => {
  const { api, calls, setResult } = harness();
  await api.resolveStoreCoordinates({ id: 'shop', address: 'Previous address' });
  setResult({ lat: 10.845, lng: 106.84 });
  const point = await api.resolveStoreCoordinates({ id: 'shop', address: 'Updated address' });
  assert.equal(calls.length, 2);
  assert.equal(point.lng, 106.84);
});

test('Unknown coordinates stay unknown instead of using a district-center guess', async () => {
  const { api, setResult } = harness();
  setResult(null);
  assert.equal(await api.resolveStoreCoordinates({ id: 'shop', address: 'Unknown address, quan 1' }), null);
});
