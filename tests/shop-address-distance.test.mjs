import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import vm from 'node:vm';

const ts = createRequire(import.meta.url)('typescript');
const source = readFileSync(new URL('../src/pages/customer/ShopPage.tsx', import.meta.url), 'utf8');
const ast = ts.createSourceFile('ShopPage.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
let select, distanceEffect, manual;
function visit(node) {
  if (ts.isVariableDeclaration(node)) {
    if (node.name.getText(ast) === 'handleSelectSavedAddress') select = node.initializer.getText(ast);
    if (node.name.getText(ast) === 'handleUseNewAddress') manual = node.initializer.getText(ast);
  }
  if (ts.isCallExpression(node) && node.expression.getText(ast) === 'useEffect' && node.arguments[0]?.getText(ast).includes('const computeDistances')) distanceEffect = node.arguments[0].getText(ast);
  ts.forEachChild(node, visit);
}
visit(ast);
const flush = () => new Promise(resolve => setImmediate(resolve));
function harness() {
  const state = { point: null, selected: '', form: {}, distances: { old: { distanceKm: 999 } }, loading: false };
  const pending = new Map();
  const context = {
    addressSelectionVersion: { current: 0 },
    products: [{ storeId: 'shop', store: { name: 'Shop' } }], deliveryLocation: null,
    setStoreDistances: value => { state.distances = value; },
    setDistancesLoading: value => { state.loading = value; },
    setDeliveryLocation: point => { state.point = point; },
    setSelectedSavedAddressId: value => { state.selected = value; },
    setIsManualAddress: () => {}, setCoordMissingPrompt: () => {}, setShowAddressModal: () => {},
    setForm: update => { state.form = update(state.form); },
    readDeliveryLocation: (lat, lng) => lat == null || lng == null ? null : { lat: Number(lat), lng: Number(lng) },
    resolveStoreCoordinates: ({ address, id }) => new Promise(resolve => pending.set(address || id, resolve)),
    evaluateStoreDistance: point => ({ distanceKm: point.lat, isNearby: point.lat <= 5 }),
  };
  const evaluate = code => vm.runInNewContext(ts.transpileModule(`var callback = ${code}; callback;`, {
    compilerOptions: { target: ts.ScriptTarget.ES2020 },
  }).outputText, context);
  return { state, context, pending, select: evaluate(select), manual: evaluate(manual), distances: () => evaluate(distanceEffect)() };
}

test('Selecting a new saved address immediately clears the old distance and location', async () => {
  const h = harness();
  const selecting = h.select({ id: 'B', addressDetail: 'Address B' });
  assert.equal(h.state.point, null);
  assert.equal(Object.keys(h.state.distances).length, 0);
  assert.equal(h.state.loading, true);
  h.pending.get('Address B')({ lat: 4, lng: 106 });
  await selecting;
  assert.equal(h.state.selected, 'B');
  assert.equal(h.state.point.lat, 4);
});

test('Slow address B cannot overwrite C when the customer changes addresses quickly', async () => {
  const h = harness();
  const b = h.select({ id: 'B', addressDetail: 'Address B' });
  const c = h.select({ id: 'C', addressDetail: 'Address C', latitude: 6, longitude: 106 });
  await c;
  h.pending.get('Address B')({ lat: 1, lng: 106 });
  await b;
  assert.equal(h.state.selected, 'C');
  assert.equal(h.state.point.lat, 6);
});

test('Distance requests ignore results for a previous address and recalculate the current one', async () => {
  const h = harness();
  h.context.deliveryLocation = { lat: 1, lng: 106 };
  const cleanup = h.distances();
  const oldResolve = h.pending.get('shop');
  await h.select({ id: 'C', latitude: 6, longitude: 106 });
  oldResolve({ lat: 10, lng: 106 });
  await flush();
  assert.equal(Object.keys(h.state.distances).length, 0);
  cleanup();
  h.context.deliveryLocation = h.state.point;
  const cleanupNew = h.distances();
  h.pending.get('shop')({ lat: 10, lng: 106 });
  await flush();
  assert.equal(h.state.distances.shop.distanceKm, 6);
  assert.equal(h.state.distances.shop.isNearby, false);
  assert.equal(h.state.loading, false);
  cleanupNew();
});

test('Entering a manual address cancels a pending saved-address lookup', async () => {
  const h = harness();
  const old = h.select({ id: 'B', addressDetail: 'Address B' });
  h.manual();
  h.pending.get('Address B')({ lat: 1, lng: 106 });
  await old;
  assert.equal(h.state.point, null);
  assert.equal(h.state.selected, '');
  assert.equal(h.state.form.deliveryAddress, '');
});

test('Background catalog refresh preserves visible distances until new results arrive', async () => {
  const h = harness();
  h.context.deliveryLocation = { lat: 1, lng: 106 };
  h.state.distances = { shop: { distanceKm: 1, isNearby: true } };
  const cleanup = h.distances();
  assert.equal(h.state.distances.shop.distanceKm, 1);
  h.pending.get('shop')({ lat: 10, lng: 106 });
  await flush();
  assert.equal(h.state.distances.shop.distanceKm, 1);
  cleanup();
});
