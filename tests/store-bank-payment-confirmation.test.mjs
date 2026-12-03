import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const ts = createRequire(import.meta.url)('typescript');

for (const root of ['backend', 'Backend-latest']) {
  test(`${root}: authenticated paid result survives reconciliation failure without claiming ownership`, async () => {
    const source = readFileSync(new URL(`../${root}/src/bank-verification/bank-verification.service.ts`, import.meta.url), 'utf8');
    const compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, experimentalDecorators: true } }).outputText;
    const exports = {};
    let provider = { orderCode: 901, amountPaid: 2000, status: 'PAID', transactions: [{ reference: 'test-transfer', amount: 2000, transactionDateTime: '2026-12-03T00:00:00Z' }] };
    vm.runInNewContext(compiled, { exports, AbortController, setTimeout, clearTimeout,
      process: { env: { PAYOS_CLIENT_ID: 'test-only', PAYOS_API_KEY: 'test-only' } },
      fetch: async () => ({ ok: true, json: async () => ({ code: '00', data: provider }) }),
      require: name => name === '@nestjs/common' ? {
        Injectable: () => value => value, Inject: () => () => {}, Optional: () => () => {},
        Logger: class { warn() {} },
      } : {},
    });
    const row = { id: 21n, bankAccountId: 31n, providerTransactionId: '901', status: 'PENDING', referenceCode: 'VERIFY_TEST', bankAccount: { storeId: 12n } };
    const service = new exports.BankVerificationService({}, { findVerificationTransactionById: async () => row }, {});
    let checkedOwner = false, reconciliations = 0;
    service.verifyStoreOwnership = async () => { checkedOwner = true; };
    service.formatVerificationTransaction = tx => ({ status: tx.status, actualAmount: null });
    service.handleVerificationWebhook = async () => { reconciliations++; throw Error('test schema failure'); };
    const paid = await service.getVerificationTransactionById('21', 7n);
    assert.equal(checkedOwner, true);
    assert.equal(reconciliations, 1);
    assert.equal(paid.paymentStatus, 'PAID');
    assert.equal(paid.paymentReceivedAmount, 2000);
    assert.equal(paid.status, 'PENDING');
    for (const change of [{ orderCode: 902 }, { amountPaid: 0 }, { amountPaid: -1 }, { amountPaid: '2000' }, { status: 'PENDING' }]) {
      const original = provider; provider = { ...original, ...change };
      const result = await service.getVerificationTransactionById('21', 7n);
      assert.equal(result.paymentStatus, 'PENDING');
      provider = original;
    }
  });
}
