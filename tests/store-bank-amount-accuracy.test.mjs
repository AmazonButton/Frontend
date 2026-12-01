import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';
import vm from 'node:vm';

const ts = createRequire(import.meta.url)('typescript');
for (const root of ['../src/', '../frontend/src/']) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(readFileSync(new URL(`${root}services/banking-flow.ts`, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText, { exports });

  test(`${root}unknown bank money never becomes a zero balance`, () => {
    for (const value of [null, undefined, '', '  ', false, true, [], {}, NaN, Infinity, 'not money', '9007199254740993']) {
      assert.equal(exports.bankMoney(value), '—');
    }
    assert.equal(exports.bankMoney(0), '0 ₫');
    assert.equal(exports.bankMoney('2000'), '2.000 ₫');
    assert.equal(exports.bankMoney(5000), '5.000 ₫');
  });

  test(`${root}refund text does not invent an amount, deadline or completion`, () => {
    const pending = exports.bankRefundMessage('PENDING_REFUND');
    assert.doesNotMatch(pending, /2\.000|12|24/);
    assert.match(pending, /chưa xác nhận tiền đã về/);
    const processing = exports.bankRefundMessage('PROCESSING_REFUND', 5000);
    assert.match(processing, /5\.000/);
    assert.match(processing, /chưa xác nhận tiền đã về/);
    assert.doesNotMatch(processing, /đã xác nhận hoàn/);
    assert.match(exports.bankRefundMessage('REFUNDED', 5000), /đã xác nhận hoàn 5\.000/);
  });
}
