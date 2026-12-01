import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
const require = createRequire(import.meta.url);
const ts = require('typescript');
function moduleAt(path, dependencies = {}, globals = {}) {
  const code = ts.transpileModule(readFileSync(path, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const exports = {};
  vm.runInNewContext(code, { exports, require: name => {
    if (!(name in dependencies)) throw Error('Unexpected import: ' + name);
    return dependencies[name];
  }, ...globals });
  return exports;
}
for (const root of ['src', 'frontend/src']) {
  const policy = moduleAt(`${root}/services/store-wallet-policy.ts`);
  test(`${root}: topup limits reject fractions, invalid values and values outside PayOS range`, () => {
    for (const value of [10000, 200000, 50000000]) assert.equal(policy.validTopupAmount(value), true);
    for (const value of [0, -1, 9999, 50000001, 10000.1, NaN, Infinity, '200000']) assert.equal(policy.validTopupAmount(value), false);
  });
  test(`${root}: COD warnings respect exact debt thresholds`, () => {
    assert.equal(policy.codDebtMessage(0), '');
    assert.equal(policy.codDebtMessage(50000), '');
    assert.equal(policy.codDebtMessage(-1), 'Đang nợ hoa hồng COD');
    assert.match(policy.codDebtMessage(-79999), /Đang nợ/);
    assert.match(policy.codDebtMessage(-80000), /Sắp chạm/);
    assert.match(policy.codDebtMessage(-99999), /Sắp chạm/);
    assert.match(policy.codDebtMessage(-100000), /tạm khóa/);
    assert.match(policy.codDebtMessage(-200000), /tạm khóa/);
  });
  test(`${root}: cash collection topup covers COD debt before rental cost`, () => {
    assert.equal(policy.suggestedTopup(200000, -80000), 280000);
    assert.equal(policy.suggestedTopup(200000, 195000), 10000);
    assert.equal(policy.suggestedTopup(51000000, -100000), 50000000);
  });
  test(`${root}: topup sends exact contract and same idempotency key for retries`, async () => {
    const calls = [];
    const { walletService } = moduleAt(`${root}/services/wallet.service.ts`, {
      './api': { api: { post: async (...args) => { calls.push(args); return { data: { success: true, data: { amount: 200000 } } }; } } },
      './store-wallet-policy': policy,
      './wallet-api-data': moduleAt(`${root}/services/wallet-api-data.ts`),
    }, { window: { location: { origin: 'https://shop.example' } } });
    for (let index = 0; index < 2; index++) await walletService.topup(200000, 'same-uuid');
    assert.equal(calls.length, 2);
    for (const [path, body, config] of calls) {
      assert.equal(path, '/store/wallet/topup');
      assert.equal(body.amount, 200000);
      assert.equal(body.returnUrl, 'https://shop.example/store/wallet?topup=success');
      assert.equal(body.cancelUrl, 'https://shop.example/store/wallet?topup=cancel');
      assert.equal(config.headers['x-idempotency-key'], 'same-uuid');
    }
    await assert.rejects(walletService.topup(9999, 'key'));
    await assert.rejects(walletService.topup(200000, ''));
    assert.equal(calls.length, 2);
  });
  test(`${root}: manager login lands on wallet without opening other store or admin pages`, () => {
    const authority = moduleAt(`${root}/utils/authority.ts`);
    assert.equal(authority.isActiveRole('STORE_MANAGER'), true);
    assert.equal(authority.getRoleHomePath('STORE_MANAGER'), '/store/wallet');
    for (const pathname of ['/store/dashboard', '/store/finance', '/admin/dashboard', '/driver']) assert.equal(authority.resolvePostLoginRedirect('STORE_MANAGER', { pathname }), '/store/wallet');
    assert.equal(authority.resolvePostLoginRedirect('STORE_MANAGER', { pathname: '/store/wallet', search: '?topup=success' }), '/store/wallet?topup=success');
    assert.equal(authority.getDefaultCapabilities('STORE_MANAGER').managePayoutsAndWithdrawals, false);
  });
  test(`${root}: COD rejection provides a PayOS suggestion without retrying the order`, () => {
    const checkout = moduleAt(`${root}/services/marketplace-checkout.ts`);
    const error = checkout.extractStoreOrderError({ response: { status: 400, data: { errorCode: 'STORE_COD_CREDIT_LIMIT_EXCEEDED', message: 'Internal credit limit exceeded' } } });
    assert.equal(error.errorCode, 'STORE_COD_CREDIT_LIMIT_EXCEEDED');
    assert.match(error.message, /Vui lòng chọn thanh toán online qua PayOS/);
  });
}
