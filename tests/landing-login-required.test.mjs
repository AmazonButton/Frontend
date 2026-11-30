import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import test from 'node:test';

const ts = createRequire(import.meta.url)('typescript');
const source = readFileSync(new URL('../src/pages/LandingPage.tsx', import.meta.url), 'utf8');
const ast = ts.createSourceFile('LandingPage.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
let add;
function visit(node) {
  if (ts.isVariableDeclaration(node) && node.name.getText(ast) === 'addProductToCart') add = node.initializer.getText(ast);
  ts.forEachChild(node, visit);
}
visit(ast);
function harness(canShop) {
  const state = { navigations: [], saved: null };
  const context = {
    canShop, navigate: (...args) => state.navigations.push(args),
    localStorage: { getItem: () => '[]', setItem: (_key, value) => { state.saved = JSON.parse(value); } },
    setCartCount: () => {}, setCartPulse: () => {}, setAddedProductId: () => {}, window: { setTimeout: () => {} },
    toast: { warning: () => {}, success: () => {}, error: message => assert.fail(message) },
  };
  return { state, add: vm.runInNewContext(ts.transpileModule(`const add = ${add}; add;`, {
    compilerOptions: { target: ts.ScriptTarget.ES2020 },
  }).outputText, context) };
}

test('Guests are sent to login without writing a cart', () => {
  const h = harness(false);
  h.add({ id: '1', storeId: '2' });
  assert.equal(h.state.saved, null);
  assert.equal(h.state.navigations[0][0], '/login');
  assert.equal(h.state.navigations[0][1].state.from.pathname, '/shop');
});

test('Signed-in visitors retain the existing add-to-cart flow', () => {
  const h = harness(true);
  h.add({ id: '1', storeId: '2' });
  assert.equal(h.state.navigations.length, 0);
  assert.equal(h.state.saved[0].product.id, '1');
  assert.equal(h.state.saved[0].quantity, 1);
});
