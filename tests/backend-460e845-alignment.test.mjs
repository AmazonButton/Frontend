import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
const ts = createRequire(import.meta.url)('typescript');
const compile = source => ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
function moduleAt(file, dependencies = {}) {
  const exports = {};
  vm.runInNewContext(compile(readFileSync(file, 'utf8')), { exports, console, require: name => {
    if (!(name in dependencies)) throw Error(name);
    return dependencies[name];
  } });
  return exports;
}
function expression(file, name, context, method = false) {
  const source = readFileSync(file, 'utf8');
  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let body;
  const visit = node => {
    if (method && ts.isMethodDeclaration(node) && node.name.getText(ast) === name) body = node.getText(ast).replace(/^async /, 'async function ');
    if (!method && ts.isVariableDeclaration(node) && node.name.getText(ast) === name) body = ts.isCallExpression(node.initializer) ? node.initializer.arguments[0].getText(ast) : node.initializer.getText(ast);
    ts.forEachChild(node, visit);
  };
  visit(ast); assert.ok(body, name);
  return vm.runInNewContext(compile(`(${body})`), context);
}
for (const root of ['src', 'frontend/src']) {
  const rental = `${root}/services/rentals.service.ts`;
  const { cancelledRentalRefundState } = moduleAt(`${root}/services/store-rental-refund-display.ts`);
  test(`${root}: cancelled rental refund uses actual charge and refund records, including cash and pending payout`, () => {
    const row = { status: 'CANCELLED', paymentStatus: 'CANCELLED', chargeStatus: 'PAID', paymentMethod: 'CASH_STORE', depositAmount: 400000 };
    assert.equal(cancelledRentalRefundState(row), 'paid');
    assert.equal(cancelledRentalRefundState({ ...row, chargeStatus: 'PENDING' }), 'unconfirmed');
    assert.equal(cancelledRentalRefundState({ ...row, refunds: [{ status: 'PENDING_PAYOUT', amount: 400000 }] }), 'pending');
    assert.equal(cancelledRentalRefundState({ ...row, refunds: [{ status: 'REFUNDED', amount: 200000 }] }), 'paid');
    assert.equal(cancelledRentalRefundState({ ...row, refunds: [{ status: 'REFUNDED', amount: 400000 }] }), 'refunded');
    assert.equal(cancelledRentalRefundState({ ...row, depositBreakdown: { refundedAmount: 400000 } }), 'refunded');
    assert.equal(cancelledRentalRefundState({ ...row, status: 'RETURN_REQUESTED' }), null, 'return inspection must keep its own flow');
  });
  test(`${root}: refund POST sends only note and accepts only matching confirmed or pending server results`, async () => {
    const calls = [];
    let response = { success: true, data: { rentalId: '18', status: 'PENDING_PAYOUT', refundStatus: 'REFUND_PENDING', amount: 200000 } };
    const api = { post: async (...args) => { calls.push(args); return { data: response }; } };
    const refund = expression(rental, 'refundStoreRentalDeposit', { api }, true);
    const result = await refund('12', '18', ' Khách hủy ');
    assert.equal(result.status, 'PENDING_PAYOUT');
    assert.equal(calls[0][0], '/stores/12/rentals/18/refund-deposit');
    assert.deepEqual(JSON.parse(JSON.stringify(calls[0][1])), { note: 'Khách hủy' });
    response = { success: true, data: { rentalId: '19', status: 'REFUNDED' } };
    await assert.rejects(refund('12', '18'), /Chưa xác nhận/);
    response = { success: false, data: { rentalId: '18', status: 'REFUNDED' } };
    await assert.rejects(refund('12', '18'), /Chưa xác nhận/);
    response = { success: true, data: { rentalId: '18', status: 'REFUNDED' } };
    assert.equal((await refund('12', '18')).status, 'REFUNDED');
  });
  test(`${root}: handover preview reads availableStoreButtons from backend and rejects a different rental`, async () => {
    let data = { rentalId: '18', availableStoreButtons: [{ buttonId: '44', inventoryState: 'ALLOCATED_TO_STORE' }] };
    const api = { get: async () => ({ data: { success: true, data } }) };
    const preview = expression(rental, 'getHandoverPreview', { api }, true);
    assert.equal((await preview('12', '18')).availableButtons[0].buttonId, '44');
    data = { ...data, rentalId: '19' };
    await assert.rejects(preview('12', '18'), /Chưa nhận được/);
  });
  test(`${root}: store rental creation enforces CASH_STORE while customer rental uses Click & Collect PayOS`, () => {
    const storeOrdersSrc = readFileSync(`${root}/pages/store/StoreButtonOrdersPage.tsx`, 'utf8');
    assert.match(storeOrdersSrc, /paymentMethod:\s*'CASH_STORE'/);
    assert.doesNotMatch(storeOrdersSrc, /paymentMethod:\s*payAtStore/);
    const custRentalsSrc = readFileSync(`${root}/pages/customer/CustomerRentalsPage.tsx`, 'utf8');
    assert.match(custRentalsSrc, /createRentalOrder/);
    assert.match(custRentalsSrc, /requestRentalPayosLink/);
    assert.match(custRentalsSrc, /paymentMethod:\s*'PAYOS'/);
    assert.match(custRentalsSrc, /availableRentalButtonsCount/);
  });
  test(`${root}: customer banking page and routes are removed`, () => {
    const appSrc = readFileSync(`${root}/App.tsx`, 'utf8');
    const sidebarSrc = readFileSync(`${root}/layouts/Sidebar.tsx`, 'utf8');
    assert.doesNotMatch(appSrc, /CustomerBankingPage|\/customer\/banking/);
    assert.doesNotMatch(sidebarSrc, /\/customer\/banking/);
  });
}
