import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import * as banking from '../src/services/banking-flow.ts';
import * as frontendBanking from '../frontend/src/services/banking-flow.ts';
import { financeError } from '../src/services/store-finance-flow.ts';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const ok = (data, pagination) => ({ data: { success: true, data, pagination } });
const account = { id: '31', bankBin: '970422', bankCode: 'MB', bankName: 'MBBank', accountName: 'NGUYEN VAN A', accountNumberMasked: '******1234', verificationStatus: 'UNVERIFIED', isDefault: true };
const future = '2099-01-01T00:00:00.000Z';
const session = { accountId: '31', sessionReference: 'CUST_VRF_TEST', orderCode: '901', checkoutUrl: 'https://pay.payos.vn/web/test', amount: 2000, sessionStatus: 'ACTIVE', verificationStatus: 'PENDING', expiresAt: future };
const pendingStatus = () => ({ accountId: '31', accountVerificationStatus: 'UNVERIFIED', message: 'Đang chờ chuyển khoản', session: { sessionReference: session.sessionReference, sessionStatus: 'ACTIVE', verificationStatus: 'PENDING', paymentStatus: 'PENDING', refundStatus: 'NONE', expiresAt: future, isExpired: false, refundSummary: { totalObligationAmount: 0, totalRefundedAmount: 0, totalPendingRefundAmount: 0 } } });
const transaction = { verificationId: '21', bankAccountId: '31', storeId: '12', bankName: 'MBBank', accountNumberMasked: '******1234', accountName: 'NGUYEN VAN A', referenceCode: 'VERIFY_TEST', expectedAmount: 2000, actualAmount: null, status: 'PENDING', refundStatus: null, expiresAt: future, createdAt: '2026-11-08T00:00:00Z' };
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };

for (const prefix of ['../src/', '../frontend/src/']) {
}

for (const prefix of ['../src/', '../frontend/src/']) {
}

for (const flow of [banking, frontendBanking]) {
  test('resume chooses the newest unresolved session belonging to a current account', () => {
    const rows = [
      { accountId: '99', verificationStatus: 'PENDING', createdAt: '2099-01-01' },
      { accountId: '32', verificationStatus: 'PENDING', createdAt: '2026-11-12' },
      { accountId: '31', verificationStatus: 'PENDING', createdAt: '2026-11-11' },
    ];
    assert.equal(flow.customerBankResumeAccount([account, { ...account, id: '32' }], rows).id, '32');
    assert.equal(flow.customerBankResumeAccount([account], [{ accountId: '31', verificationStatus: 'VERIFIED', refundStatus: 'REFUNDED' }]), null);
    assert.equal(flow.customerBankResumeAccount([], rows), null);
  });
}

for (const prefix of ['../src/', '../frontend/src/']) {
}

for (const flow of [banking, frontendBanking]) {
  test('bank contracts preserve ids, enforce DTO fields and validate checkout origins', async () => {
    const payload = flow.customerBankPayload({ bin: '970422', code: 'MB', name: 'MBBank' }, '00123456', ' Nguyễn Văn Định ', true);
    assert.equal(payload.accountName, 'NGUYEN VAN DINH'); assert.equal(payload.accountNumber, '00123456');
    assert.throws(() => flow.customerBankPayload({ bin: '970422' }, '12 34567', 'TEST NAME', true));
    assert.equal(flow.bankingId('90071992547409931'), '90071992547409931');
    for (const url of ['javascript:alert(1)', 'https://payos.vn.evil.invalid/x', 'https://payos.vn@evil.invalid/x', 'http://pay.payos.vn/x']) assert.equal(flow.bankCheckoutUrl(url), null);
    assert.equal(flow.bankCheckoutUrl(session.checkoutUrl), session.checkoutUrl);
    const calls = [];
    const api = flow.createBankingFlow({ get: async (path, config) => { calls.push({ path, config }); return ok([], { page: 2, pageSize: 10, totalItems: 21 }); } });
    const page = await api.storeHistory('12', 2, 'PENDING'); assert.equal(page.pages, 3);
    assert.deepEqual(calls[0], { path: '/stores/12/bank-account-verifications', config: { params: { page: 2, pageSize: 10, status: 'PENDING' } } });
    assert.throws(() => flow.bankingPage(ok([], {})));
  });
  test('bank detail rejects another store and does not infer financial success', async () => {
    const api = flow.createBankingFlow({ get: async () => ok({ ...transaction, storeId: '99' }), post: async () => ok({ ...session, amount: 0 }) });
    await assert.rejects(api.storeDetail('12', '21'), /cửa hàng/);
    await assert.rejects(api.initiateCustomerVerification('31'), /hợp lệ/);
    assert.equal(flow.customerBankNeedsPolling({ ...pendingStatus(), session: { ...pendingStatus().session, expiresAt: '2000-01-01', refundStatus: 'NONE' } }), false);
    assert.equal(flow.customerBankNeedsPolling({ ...pendingStatus(), accountVerificationStatus: 'VERIFIED', session: { ...pendingStatus().session, expiresAt: '2000-01-01', refundStatus: 'PROCESSING_REFUND' } }), true);
    assert.equal(flow.bankMoney(null), '—');
  });
}

for (const prefix of ['../src/', '../frontend/src/']) {
  test(`${prefix}transfer instructions show server recipient and hide expired QR`, () => {
    const source = readFileSync(new URL(prefix + 'components/common/BankingPrimitives.tsx', import.meta.url), 'utf8');
    const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
    const exports = {}; vm.runInNewContext(code, { exports, URL, Date, require: name => name.endsWith('/banking-flow') ? banking : require(name) });
    const receipt = { amount: 2000, referenceCode: 'VERIFY_ABC', expiresAt: future, recipientBankBin: '970422', recipientBankName: 'RECEIVING BANK', recipientAccountNumber: '0012345678', recipientAccountHolder: 'PLATFORM', qrCodeUrl: 'https://img.vietqr.io/image/example.png' };
    const render = value => renderToStaticMarkup(React.createElement(exports.BankTransferInstructions, { receipt: value }));
    const html = render(receipt); assert.ok(html.includes('RECEIVING BANK')); assert.ok(html.includes('0012345678')); assert.ok(html.includes('<img'));
    const expired = render({ ...receipt, expiresAt: '2000-01-01' }); assert.ok(!expired.includes('<img')); assert.ok(expired.includes('Không chuyển tiền'));
    const missing = render({ ...receipt, recipientAccountNumber: undefined }); assert.ok(!missing.includes('<img')); assert.ok(missing.includes('Chưa có đầy đủ'));
  });
}

for (const flow of [banking, frontendBanking]) {
  test('new customer mutations use exact scoped endpoints and reject unconfirmed results', async () => {
    const calls = [];
    const verified = { ...account, verificationStatus: 'VERIFIED', isDefault: true };
    const client = flow.createBankingFlow({
      patch: async (path, body) => { calls.push({ method: 'patch', path, body }); return ok(verified); },
      delete: async path => { calls.push({ method: 'delete', path }); return ok({ success: true }); },
    });
    assert.equal((await client.setDefaultCustomerAccount('31')).id, '31');
    await client.removeCustomerAccount('31');
    assert.deepEqual(calls, [
      { method: 'patch', path: '/customers/me/bank-accounts/31/default', body: {} },
      { method: 'delete', path: '/customers/me/bank-accounts/31' },
    ]);
    await assert.rejects(client.removeCustomerAccount('../32'));
    assert.equal(calls.length, 2);
    assert.equal((await flow.createBankingFlow({ patch: async () => ok(account) }).setDefaultCustomerAccount('31')).id, '31');
    for (const response of [ok({ ...verified, id: '32' }), ok({ ...verified, isDefault: false }), { data: { success: false, message: 'Không được phép' } }]) {
      await assert.rejects(flow.createBankingFlow({ patch: async () => response }).setDefaultCustomerAccount('31'));
    }
    await assert.rejects(flow.createBankingFlow({ delete: async () => ok({ success: false }) }).removeCustomerAccount('31'));
  });

  test('server checkout recovery enforces the current account, session, payment state, expiry and provider origin', () => {
    const status = pendingStatus();
    status.session.checkoutUrl = session.checkoutUrl;
    assert.deepEqual(flow.customerBankCheckout(status, null), { url: session.checkoutUrl, expiresAt: future, amount: null });
    assert.equal(flow.customerBankCheckout(status, session).amount, 2000);
    const noSavedUrl = pendingStatus();
    assert.equal(flow.customerBankCheckout(noSavedUrl, { ...session, accountId: '32' }), null);
    assert.equal(flow.customerBankCheckout(noSavedUrl, { ...session, sessionReference: 'OTHER_SESSION' }), null);
    for (const changes of [
      { paymentStatus: 'PAID' }, { paymentStatus: 'PENDING_RECONCILIATION' }, { verificationStatus: 'PENDING_SOURCE_EVIDENCE' },
      { sessionStatus: 'CONSUMED' }, { isExpired: true }, { expiresAt: '2000-01-01' },
      { checkoutUrl: 'https://payos.vn.evil.invalid/payment' },
    ]) assert.equal(flow.customerBankCheckout({ ...status, session: { ...status.session, ...changes } }, null), null);
    assert.equal(flow.customerBankCheckout({ ...status, accountVerificationStatus: 'VERIFIED' }, session), null);
  });
}

for (const prefix of ['../src/', '../frontend/src/']) {
}

test('customer banking route is lazy, customer-scoped and both frontend defaults target deployed backend', () => {
  for (const prefix of ['../src/', '../frontend/src/']) {
    const app = readFileSync(new URL(prefix + 'App.tsx', import.meta.url), 'utf8');
    assert.match(app, /React\.lazy\(\(\) => import\('\.\/pages\/customer\/CustomerBankingPage'\)/);
    const source = ts.createSourceFile('App.tsx', app, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    let route;
    const visit = node => { if (ts.isJsxSelfClosingElement(node) && node.tagName.getText(source) === 'Route' && node.attributes.properties.some(a => a.name?.getText(source) === 'path' && a.initializer?.text === '/customer/banking')) route = node; ts.forEachChild(node, visit); };
    visit(source); assert.ok(route); let parent = route.parent; let guarded = false;
    while (parent) { if (ts.isJsxElement(parent) && parent.openingElement.tagName.getText(source) === 'Route' && parent.openingElement.getText(source).includes("allowedRoles={['CUSTOMER']}")) guarded = true; parent = parent.parent; }
    assert.equal(guarded, true);
  }
  for (const name of ['../vercel.json', '../frontend/vercel.json']) assert.equal(JSON.parse(readFileSync(new URL(name, import.meta.url))).rewrites[0].destination, 'https://fragrant-mode-3a41.ptt24032004.workers.dev/api/v1/:path*');
});


for (const flow of [banking, frontendBanking]) {
  test('store verification remains verified throughout independent refund processing', () => {
    for (const status of ['VERIFIED', 'REFUND_PENDING', 'REFUNDED']) assert.equal(flow.storeVerificationStatus({ ...transaction, status }), 'VERIFIED');
    assert.equal(flow.storeVerificationStatus(transaction), 'PENDING');
    for (const refundStatus of ['PENDING', 'PROCESSING', 'FAILED_RETRY', 'PENDING_RECONCILIATION']) {
      const tx = { ...transaction, status: 'REFUND_PENDING', refundStatus };
      assert.equal(flow.storeBankNeedsPolling(tx), true);
      assert.doesNotMatch(flow.bankRefundMessage(refundStatus, 3500), /đã xác nhận hoàn/i);
      assert.match(flow.bankRefundMessage(refundStatus, 3500), /3\.500/);
    }
    assert.equal(flow.storeBankNeedsPolling({ ...transaction, expiresAt: '2000-01-01' }), false);
    assert.equal(flow.storeBankNeedsPolling({ ...transaction, status: 'REFUNDED', refundStatus: 'SUCCESS' }), false);
    assert.match(flow.bankRefundMessage('SUCCESS', 3500), /đã xác nhận hoàn/i);
  });
  test('pending recovery verifies store, id and fresh state before resuming without mutation', async () => {
    const calls = [];
    const flowApi = flow.createBankingFlow({ get: async path => { calls.push(path); return path === '/bank-account-verifications/21' ? ok(transaction) : ok([transaction], { page: 1, pageSize: 10, totalItems: 1 }); } });
    assert.equal((await flowApi.pendingStoreVerification('12')).referenceCode, 'VERIFY_TEST');
    assert.deepEqual(calls, ['/stores/12/bank-account-verifications', '/bank-account-verifications/21']);
    for (const tx of [{ ...transaction, storeId: '99' }, { ...transaction, verificationId: '../21' }]) {
      await assert.rejects(flow.createBankingFlow({ get: async () => ok([tx], { page: 1, pageSize: 10, totalItems: 1 }) }).pendingStoreVerification('12'));
    }
    const finished = flow.createBankingFlow({ get: async path => path === '/bank-account-verifications/21' ? ok({ ...transaction, status: 'VERIFIED' }) : ok([transaction], { page: 1, pageSize: 10, totalItems: 1 }) });
    assert.equal(await finished.pendingStoreVerification('12'), null);
  });
}
for (const prefix of ['../src/', '../frontend/src/']) {
  test(prefix + 'transfer countdown follows server expiry and refund badges distinguish processing from retry', () => {
    const code = ts.transpileModule(readFileSync(new URL(prefix + 'components/common/BankingPrimitives.tsx', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
    const exports = {}; vm.runInNewContext(code, { exports, URL, Date, require: name => name.endsWith('/banking-flow') ? banking : require(name) });
    const now = Date.parse('2026-11-11T00:00:00Z');
    const html = renderToStaticMarkup(React.createElement(exports.BankTransferInstructions, { receipt: { amount: 3500, referenceCode: 'SERVER_CODE', expiresAt: '2026-11-11T00:02:03Z' }, now }));
    assert.match(html, /2:03/); assert.match(html, /3\.500/); assert.doesNotMatch(html, /15:00|2\.000/);
    for (const [value, label] of [['PROCESSING', 'Đang chuyển hoàn'], ['FAILED_RETRY', 'Đang chờ thử lại'], [null, 'Chưa ghi nhận hoàn tiền']]) {
      assert.match(renderToStaticMarkup(React.createElement(exports.BankBadge, { value, refund: true })), new RegExp(label));
    }
  });
}


for (const prefix of ['../src/', '../frontend/src/']) {
}

for (const flow of [banking, frontendBanking]) {
  test('verification accepts the server amount and rejects invalid monetary instructions', async () => {
    for (const amount of [3500, 5000]) {
      const result = await flow.createBankingFlow({ post: async () => ok({ ...session, amount }) }).initiateCustomerVerification('31');
      assert.equal(result.amount, amount);
    }
    for (const amount of [0, -1, 0.5, null, '2000', NaN]) {
      await assert.rejects(flow.createBankingFlow({ post: async () => ok({ ...session, amount }) }).initiateCustomerVerification('31'));
    }
    for (const refundStatus of ['PENDING_REFUND', 'PROCESSING_REFUND']) {
      assert.equal(flow.storeBankNeedsPolling({ ...transaction, status: 'REFUND_PENDING', expiresAt: '2000-01-01', refundStatus }), true);
      assert.match(flow.bankRefundMessage(refundStatus, 3500), /3\.500/);
    }
    assert.match(flow.bankRefundMessage('PENDING_MANUAL_REFUND', 2000), /hoàn thủ công/);
    assert.match(flow.storeFailureMessage('SENDER_ACCOUNT_UNVERIFIABLE'), /PayOS\/ngân hàng/);
  });
}

for (const prefix of ['../src/', '../frontend/src/']) {
  test(`${prefix}store transfer instructions expose valid PayOS checkout link and hide expired or untrusted links`, () => {
    const source = readFileSync(new URL(prefix + 'components/common/BankingPrimitives.tsx', import.meta.url), 'utf8');
    const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText;
    const exports = {}; vm.runInNewContext(code, { exports, URL, Date, require: name => name.endsWith('/banking-flow') ? banking : require(name) });
    const render = value => renderToStaticMarkup(React.createElement(exports.BankTransferInstructions, { receipt: value }));
    const withPayos = render({ amount: 2000, referenceCode: 'VERIFY_ABC', expiresAt: future, checkoutUrl: 'https://pay.payos.vn/web/store123', recipientBankBin: '970422', recipientBankName: 'MBBank', recipientAccountNumber: '0012345678', recipientAccountHolder: 'PLATFORM' });
    assert.match(withPayos, /https:\/\/pay\.payos\.vn\/web\/store123/);
    assert.match(withPayos, /Mở thanh toán PayOS/);
    const expiredPayos = render({ amount: 2000, referenceCode: 'VERIFY_ABC', expiresAt: '2000-01-01', checkoutUrl: 'https://pay.payos.vn/web/store123' });
    assert.doesNotMatch(expiredPayos, /Mở thanh toán PayOS/);
    const evilPayos = render({ amount: 2000, referenceCode: 'VERIFY_ABC', expiresAt: future, checkoutUrl: 'https://payos.vn.evil.invalid/store123' });
    assert.doesNotMatch(evilPayos, /Mở thanh toán PayOS/);
  });
}
