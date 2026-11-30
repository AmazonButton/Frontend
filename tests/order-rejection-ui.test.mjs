import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import test from 'node:test';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const source = readFileSync(new URL('../src/pages/store/StoreDashboard.tsx', import.meta.url), 'utf8');
const ast = ts.createSourceFile('StoreDashboard.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
let handler;
let customChange;
let presetClick;
function visit(node) {
  if (ts.isVariableDeclaration(node) && node.name.getText(ast) === 'handleConfirmReject') handler = node.initializer.getText(ast);
  if (ts.isJsxAttribute(node) && node.name.getText(ast) === 'onChange' && node.initializer?.getText(ast).includes('setCustomRejectReason(e.target.value)')) customChange = node.initializer.expression.getText(ast);
  if (ts.isJsxAttribute(node) && node.name.getText(ast) === 'onClick' && node.initializer?.getText(ast).includes('setRejectReason(reasonOption)')) presetClick = node.initializer.expression.getText(ast);
  ts.forEachChild(node, visit);
}
visit(ast);

function harness(customReason, selectedReason = 'Lý do khác') {
  const state = { requests: [], events: [], errors: [], orders: [{ id: '1' }] };
  const context = {
    rejectingOrder: { id: '1', orderNumber: 'ORDER-1' }, isSubmittingReject: false,
    rejectReason: selectedReason, customRejectReason: customReason,
    api: { patch: async (path, body) => { state.requests.push({ path, body }); return { data: { data: { failureNote: body.reason } } }; } },
    localStorage: { getItem: () => null, setItem: () => {} },
    toast: { error: text => state.errors.push(text), success: () => {} },
    publishOrderEvent: (type, payload) => state.events.push({ type, payload }),
    setOrders: fn => { state.orders = fn(state.orders); },
    setIsSubmittingReject: () => {}, setRejectingOrder: () => {}, setNewOrderAlert: fn => fn(null),
    inspectedOrder: null, fetchOrders: async () => {},
  };
  const compiled = ts.transpileModule(`const handler = ${handler}; handler;`, {
    compilerOptions: { target: ts.ScriptTarget.ES2020 },
  }).outputText;
  return { state, run: vm.runInNewContext(compiled, context) };
}

test('Shop submits the exact reason and displays the API-confirmed reason', async () => {
  const { state, run } = harness('  Hết hàng, vui lòng đặt lại ngày mai  ');
  await run();
  assert.equal(state.errors.length, 0);
  assert.equal(state.requests[0].path, '/orders/1/status');
  assert.equal(state.requests[0].body.status, 'REJECTED');
  assert.equal(state.requests[0].body.reason, 'Hết hàng, vui lòng đặt lại ngày mai');
  assert.equal(state.events[0].payload.reason, state.requests[0].body.reason);
  assert.equal(state.orders[0].failureNote, state.requests[0].body.reason);
});

test('An empty custom reason leaves the order untouched', async () => {
  const { state, run } = harness('   ');
  await run();
  assert.equal(state.requests.length, 0);
  assert.equal(state.errors.length, 1);
});

test('Selecting a preset submits it without custom text', async () => {
  const { state, run } = harness('', 'Cửa hàng đang quá tải đơn');
  await run();
  assert.equal(state.requests[0].body.reason, 'Cửa hàng đang quá tải đơn');
});

test('Typing a custom reason deselects presets; choosing a preset clears custom text', () => {
  const state = { selected: 'Cửa hàng đang quá tải đơn', custom: '' };
  const context = {
    setRejectReason: value => { state.selected = value; },
    setCustomRejectReason: value => { state.custom = value; },
    reasonOption: 'Cửa hàng sắp đến giờ đóng cửa',
  };
  const evaluate = code => vm.runInNewContext(ts.transpileModule(`var callback = ${code}; callback;`, {
    compilerOptions: { target: ts.ScriptTarget.ES2020 },
  }).outputText, context);
  evaluate(customChange)({ target: { value: 'Shop nghỉ đột xuất' } });
  assert.equal(state.selected, '');
  assert.equal(state.custom, 'Shop nghỉ đột xuất');
  evaluate(presetClick)();
  assert.equal(state.selected, context.reasonOption);
  assert.equal(state.custom, '');
});
