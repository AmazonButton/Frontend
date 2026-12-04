import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import * as finance from '../src/services/store-finance-flow.ts';
import * as banking from '../src/services/banking-flow.ts';
import * as subscriptionOverview from '../src/services/store-subscription-overview.ts';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const source = readFileSync(new URL('../src/pages/store/StoreFinancePage.tsx', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText;
const owner = { id: '7', role: 'STORE_OWNER', storeId: '12' };
const ok = data => ({ data: { success: true, data } });
const receipt = { verificationId: '21', bankAccountId: '31', bankName: 'Test Bank', accountName: 'TEST OWNER', accountNumberMasked: '******123', amount: 2000, referenceCode: 'VERIFY_ABCD', expiresAt: '2099-01-01T00:00:00.000Z', instructions: 'Hướng dẫn từ máy chủ' };
const account = { id: '31', storeId: '12', bankBin: '970422', bankName: 'Test Bank', accountName: 'TEST OWNER', accountNumberMasked: '******123', verificationStatus: 'PENDING', isDefault: false };
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };

test('verification payload accepts only controller fields and preserves large string ids', () => {
  assert.deepEqual(finance.bankVerificationPayload('90071992547409931', '970422', ' 0012345 '), { storeId: '90071992547409931', bankBin: '970422', accountNumber: '0012345' });
  for (const values of [['0', '970422', '0012345'], ['12', 'abc', '0012345'], ['12', '970422', '12 34'], ['12', '970422', '1234']]) assert.throws(() => finance.bankVerificationPayload(...values));
});

test('default selection permits configured accounts without mandatory 2k verification', () => {
  assert.equal(finance.canSetFinanceDefault(account), true);
  assert.equal(finance.canSetFinanceDefault({ ...account, verificationStatus: 'OWNERSHIP_VERIFIED' }), true);
  assert.equal(finance.canSetFinanceDefault({ ...account, verificationStatus: 'OWNERSHIP_VERIFIED', isDefault: true }), false);
  assert.equal(finance.canSetFinanceDefault({ ...account, verificationStatus: 'UNVERIFIED' }), true);
});

test('lookup sends only validated DTO fields and preserves leading zeroes', async () => {
  const calls = [];
  const flow = finance.createStoreFinanceFlow({ post: async (path, body) => {
    calls.push({ path, body });
    return ok({ bankBin: body.bankBin, bankName: 'Test Bank', accountNumberMasked: '******345', accountName: 'TEST OWNER' });
  } });
  await flow.lookup('970422', ' 0012345 ');
  assert.deepEqual(calls, [{ path: '/stores/bank-accounts/lookup', body: { bankBin: '970422', accountNumber: '0012345' } }]);
});

test('verification receipt validation rejects malformed responses and never infers refund success', () => {
  assert.deepEqual(finance.readFinanceVerification(JSON.stringify(receipt)), receipt);
  for (const value of [null, '{', JSON.stringify({ ...receipt, amount: 0 }), JSON.stringify({ ...receipt, bankAccountId: 'unknown' }), JSON.stringify({ ...receipt, expiresAt: 'bad' })]) assert.equal(finance.readFinanceVerification(value), null);
  assert.equal(finance.financeVerificationExpired(receipt, Date.parse('2099-01-01T00:00:00Z')), true);
  assert.equal(finance.financeVerificationExpired(receipt, Date.parse('2098-01-01T00:00:00Z')), false);
  assert.equal('refundStatus' in receipt, false);
});

test('mutation endpoints keep ids in their correct scope and do not call legacy wallet update', async () => {
  const calls = [];
  const adapter = Object.fromEntries(['get', 'post', 'patch', 'delete'].map(method => [method, async (path, body) => { calls.push({ method, path, body }); return ok(path.endsWith('/verification') ? receipt : undefined); }]));
  const flow = finance.createStoreFinanceFlow(adapter);
  await flow.verify('12', '970422', '0012345'); await flow.setDefault('12', '31'); await flow.cancel('21'); await flow.remove('12', '31');
  assert.deepEqual(calls.map(item => [item.method, item.path]), [['post', '/stores/bank-accounts/verification'], ['patch', '/stores/12/bank-accounts/31/default'], ['post', '/stores/bank-accounts/verification/21/cancel'], ['delete', '/stores/12/bank-accounts/31']]);
  assert.deepEqual(calls[0].body, { storeId: '12', bankBin: '970422', accountNumber: '0012345' });
});

test('a 200 response with success false rejects and cannot become UI success', async () => {
  const flow = finance.createStoreFinanceFlow({ get: async () => ({ data: { success: false, message: 'Không có quyền' } }), post: async () => ({ data: { success: false, message: ['Không thể xác minh'] } }), patch: async () => ({ data: { success: false } }), delete: async () => ({ data: { success: false } }) });
  await assert.rejects(flow.accounts('12'), /Không có quyền/);
  await assert.rejects(flow.verify('12', '970422', '0012345'), /Không thể xác minh/);
  await assert.rejects(flow.setDefault('12', '31'));
  await assert.rejects(flow.remove('12', '31'));
});

test('store context resolves backend-auth shapes without inventing an id', () => {
  assert.equal(finance.financeStoreId({ ownedStores: [{ storeId: '12' }] }), '12');
  assert.equal(finance.financeStoreId({ store: { id: '12' } }), '12');
  assert.equal(finance.financeStoreId({ storeId: 'invalid' }), null);
  assert.notEqual(finance.financeVerificationKey('7', '12'), finance.financeVerificationKey('8', '12'));
});
