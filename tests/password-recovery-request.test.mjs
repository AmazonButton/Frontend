import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
const ts = createRequire(import.meta.url)('typescript');
for (const prefix of ['src', 'frontend/src']) {
  const source = readFileSync(new URL(`../${prefix}/pages/auth/ForgotPasswordPage.tsx`, import.meta.url), 'utf8');
  const ast = ts.createSourceFile('ForgotPasswordPage.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let handler;
  const visit = node => {
    if (ts.isVariableDeclaration(node) && node.name.getText(ast) === 'handleRequestOtp') handler = node.initializer.getText(ast);
    ts.forEachChild(node, visit);
  };
  visit(ast);
  const code = ts.transpileModule(`(${handler})`, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
  async function run(error) {
    const state = { step: 'EMAIL', error: null, loading: false, calls: [] };
    const request = vm.runInNewContext(code, {
      loading: false, email: ' TEST@EXAMPLE.INVALID ',
      setError: value => { state.error = value; }, setLoading: value => { state.loading = value; },
      setStep: value => { state.step = value; }, setCooldown() {}, setOtpCode() {},
      api: { post: async (...args) => { state.calls.push(args); if (error) throw error; return { data: { success: true } }; } },
    });
    await request(); return state;
  }
  test(`${prefix}: OTP request waits for server confirmation with a bounded mail-delivery timeout`, async () => {
    const result = await run();
    assert.equal(result.calls[0][0], '/auth/forgot-password');
    assert.equal(result.calls[0][1].email, 'test@example.invalid');
    assert.equal(result.calls[0][2].timeout, 50000);
    assert.equal(result.step, 'VERIFY_OTP');
    assert.equal(result.loading, false);
  });
  test(`${prefix}: timeout or proxy failure does not claim OTP delivery or retry the POST`, async () => {
    for (const error of [{ code: 'ECONNABORTED' }, { response: { status: 502, data: { errorCode: 'DEV_PROXY_UPSTREAM_UNAVAILABLE' } } }]) {
      const result = await run(error);
      assert.equal(result.calls.length, 1);
      assert.equal(result.step, 'EMAIL');
      assert.equal(result.loading, false);
      assert.match(result.error, /Chưa nhận được phản hồi/);
      assert.match(result.error, /Thư rác/);
    }
  });
  test(`${prefix}: server validation and rate-limit messages remain visible`, async () => {
    const result = await run({ response: { status: 429, data: { message: 'Test resend cooldown' } } });
    assert.equal(result.error, 'Test resend cooldown');
    assert.equal(result.calls.length, 1);
  });
}
