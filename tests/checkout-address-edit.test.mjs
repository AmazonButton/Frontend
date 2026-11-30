import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const source = readFileSync(new URL('../src/pages/customer/ShopPage.tsx', import.meta.url), 'utf8');
const ast = ts.createSourceFile('ShopPage.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
let effect;
function visit(node) {
  if (ts.isCallExpression(node) && node.expression.getText(ast) === 'useEffect' && node.arguments[0]?.getText(ast).includes("api.get('/customer-addresses')")) effect = node.arguments[0].getText(ast);
  ts.forEachChild(node, visit);
}
visit(ast);
assert.ok(effect);
const compile = ts.transpileModule(`const effect = ${effect}; effect;`, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
const flush = () => new Promise(resolve => setImmediate(resolve));

function harness({ manual = false, selected = '', deferredCoordinates = false } = {}) {
  const state = { form: { deliveryAddress: 'Địa chỉ khách đang nhập' }, selected, point: null, addresses: [], requests: 0 };
  const listeners = {};
  let resolveCoordinates;
  const coordinates = new Promise(resolve => { resolveCoordinates = resolve; });
  const context = {
    addressSelectionVersion: { current: 0 },
    readDeliveryLocation: (lat, lng) => lat == null || lng == null ? null : { lat: Number(lat), lng: Number(lng) },
    isCustomerLoggedIn: true, user: { role: 'CUSTOMER' }, isManualAddress: manual, selectedSavedAddressId: selected,
    api: { get: async () => { state.requests++; return { data: { data: [{ id: 'default', isDefault: true, addressDetail: 'Địa chỉ mặc định', ...(deferredCoordinates ? {} : { latitude: 10, longitude: 106 }) }] } }; } },
    setSavedAddresses: list => { state.addresses = list; },
    setSelectedSavedAddressId: id => { state.selected = id; },
    setForm: fn => { state.form = fn(state.form); },
    setDeliveryLocation: point => { state.point = typeof point === 'function' ? point(state.point) : point; },
    resolveStoreCoordinates: () => coordinates,
    window: { addEventListener: (name, fn) => { listeners[name] = fn; }, removeEventListener: name => { delete listeners[name]; } },
  };
  return { state, listeners, resolveCoordinates, cleanup: vm.runInNewContext(compile, context)() };
}

test('New-address mode preserves typed text on load, focus and saved-address updates', async () => {
  const { state, listeners, cleanup } = harness({ manual: true });
  await flush();
  listeners.focus(); listeners.storage({ key: 'sob_last_address_update' }); listeners.sob_default_address_changed();
  await flush();
  assert.equal(state.form.deliveryAddress, 'Địa chỉ khách đang nhập');
  assert.equal(state.selected, '');
  assert.equal(state.point, null);
  assert.equal(state.addresses.length, 1);
  cleanup();
});

test('Loading the address list preserves an explicitly selected saved address', async () => {
  const { state, cleanup } = harness({ selected: 'other-address' });
  await flush();
  assert.equal(state.selected, 'other-address');
  assert.equal(state.form.deliveryAddress, 'Địa chỉ khách đang nhập');
  cleanup();
});

test('Initial checkout still loads the default address', async () => {
  const { state, cleanup } = harness();
  await flush();
  assert.equal(state.selected, 'default');
  assert.equal(state.form.deliveryAddress, 'Địa chỉ mặc định');
  assert.equal(state.point.lat, 10);
  cleanup();
});

test('A late coordinate lookup cannot restore the old location after switching modes', async () => {
  const { state, cleanup, resolveCoordinates } = harness({ deferredCoordinates: true });
  await flush();
  cleanup();
  state.form.deliveryAddress = 'Địa chỉ mới';
  resolveCoordinates({ lat: 10, lng: 106 });
  await flush();
  assert.equal(state.point, null);
  assert.equal(state.form.deliveryAddress, 'Địa chỉ mới');
});

test('Catalog storage updates do not reload the delivery address or reset its coordinates', async () => {
  const { state, listeners, cleanup } = harness();
  await flush();
  const point = state.point;
  listeners.storage({ key: 'sob_cached_catalog_v1' });
  await flush();
  assert.equal(state.requests, 1);
  assert.equal(state.point, point);
  listeners.focus();
  await flush();
  assert.equal(state.requests, 2);
  assert.equal(state.point, point);
  cleanup();
});
