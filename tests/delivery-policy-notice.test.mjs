import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import test from 'node:test';

const ts = createRequire(import.meta.url)('typescript');
const source = readFileSync(new URL('../src/components/customer/DeliveryPolicyNotice.tsx', import.meta.url), 'utf8');
const ast = ts.createSourceFile('DeliveryPolicyNotice.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
let eligibility, effect, close, reopenEffect;
function visit(node) {
  if (ts.isVariableDeclaration(node) && node.name.getText(ast) === 'eligible') eligibility = node.initializer.getText(ast);
  if (ts.isVariableDeclaration(node) && node.name.getText(ast) === 'close') close = node.initializer.arguments[0].getText(ast);
  if (ts.isCallExpression(node) && node.expression.getText(ast) === 'useEffect' && node.arguments[0]?.getText(ast).includes('acknowledged')) effect = node.arguments[0].getText(ast);
  if (ts.isCallExpression(node) && node.expression.getText(ast) === 'useEffect' && node.arguments[0]?.getText(ast).includes('OPEN_DELIVERY_POLICY_NOTICE')) reopenEffect = node.arguments[0].getText(ast);
  ts.forEachChild(node, visit);
}
visit(ast);
const evaluate = (code, context) => vm.runInNewContext(ts.transpileModule(`var value = (${code}); value;`, {
  compilerOptions: { target: ts.ScriptTarget.ES2020 },
}).outputText, context);

test('Notice is limited to signed-in customers after authentication finishes', () => {
  const base = { isLoading: false, isAuthenticated: true, user: { role: 'CUSTOMER' }, pathname: '/shop' };
  assert.equal(evaluate(eligibility, base), true);
  assert.equal(evaluate(eligibility, { ...base, isLoading: true }), false);
  assert.equal(evaluate(eligibility, { ...base, isAuthenticated: false }), false);
  assert.equal(evaluate(eligibility, { ...base, user: { role: 'STORE_OWNER' } }), false);
  assert.equal(evaluate(eligibility, { ...base, pathname: '/login' }), false);
});

test('Dismissal survives navigation and reload; a new login can show the notice again', () => {
  const storage = new Map();
  const state = { open: false };
  const context = {
    eligible: true, isAuthenticated: true, userId: 'customer-1', dismissed: { current: null },
    noticeKey: id => `sob_delivery_notice_v1_${id}`,
    sessionStorage: { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) },
    setOpen: value => { state.open = value; },
  };
  evaluate(effect, context)();
  assert.equal(state.open, true);
  evaluate(close, context)();
  assert.equal(state.open, false);
  context.dismissed.current = null; // Remount/reload, same tab session.
  evaluate(effect, context)();
  assert.equal(state.open, false);
  context.isAuthenticated = false;
  evaluate(effect, context)();
  storage.clear(); // AuthContext.login already clears sessionStorage.
  context.isAuthenticated = true;
  evaluate(effect, context)();
  assert.equal(state.open, true);
});

test('Header info button can reopen a dismissed notice and the listener cleans up', () => {
  const target = new EventTarget();
  let open = false;
  const context = {
    eligible: true, window: target,
    OPEN_DELIVERY_POLICY_NOTICE: 'sob:open-delivery-policy-notice',
    setOpen: value => { open = value; },
  };
  const cleanup = evaluate(reopenEffect, context)();
  target.dispatchEvent(new Event(context.OPEN_DELIVERY_POLICY_NOTICE));
  assert.equal(open, true);
  cleanup();
  open = false;
  target.dispatchEvent(new Event(context.OPEN_DELIVERY_POLICY_NOTICE));
  assert.equal(open, false);
});
