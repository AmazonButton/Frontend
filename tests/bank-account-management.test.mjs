import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
const ts = createRequire(import.meta.url)('typescript');
const compile = source => ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX } }).outputText;
const nodes = node => node && typeof node === 'object' ? [node, ...[node.props?.children].flat(Infinity).flatMap(nodes)] : [];
const text = node => node == null || typeof node === 'boolean' ? '' : typeof node !== 'object' ? String(node) : [node.props?.children].flat(Infinity).map(text).join('');
function load(file, imports = {}, globals = {}, extra = '') {
  const exports = {};
  vm.runInNewContext(compile(readFileSync(file, 'utf8') + extra), { exports, URL, URLSearchParams, TextEncoder, ...globals, require: name => { if (!(name in imports)) throw Error(name); return imports[name]; } });
  return exports;
}
for (const root of ['src', 'frontend/src']) {
  const finance = load(`${root}/services/store-finance-flow.ts`);
  const banking = load(`${root}/services/banking-flow.ts`);
  function screen(mode, options = {}) {
    let index = 0, dirty = true, tree, rows = [{ id: '18', storeId: '12', bankBin: '970422', bankName: 'Bank', accountName: 'TEST OWNER', accountNumberMasked: '******123', verificationStatus: 'PENDING', isDefault: false }];
    const slots = [], jobs = [], calls = [];
    const react = {
      useState(value) { const key = index++; slots[key] ??= { value }; return [slots[key].value, next => { slots[key].value = typeof next === 'function' ? next(slots[key].value) : next; dirty = true; }]; },
      useRef(value) { return slots[index++] ??= { current: value }; },
      useCallback(fn, deps) { const key = index++; if (!slots[key] || deps.some((v, i) => v !== slots[key].deps[i])) slots[key] = { fn, deps }; return slots[key].fn; },
      useEffect(fn, deps) { const key = index++; if (!slots[key] || deps.some((v, i) => v !== slots[key].deps[i])) { slots[key] = { deps }; jobs.push(fn); } },
    };
    const ok = data => ({ data: { success: true, data } });
    const api = {
      get: async path => { calls.push({ method: 'get', path }); return ok(path === '/banks' ? [{ bin: '970422', name: 'Bank', shortName: 'Bank', code: 'BANK' }] : rows); },
      post: async (path, body) => { calls.push({ method: 'post', path, body }); if (options.save) await options.save(); rows = [{ ...rows[0], isDefault: body.isDefault }]; return ok(rows[0]); },
      patch: async path => { calls.push({ method: 'patch', path }); rows = [{ ...rows[0], isDefault: true }]; return ok(rows[0]); },
      delete: async path => { calls.push({ method: 'delete', path }); if (options.remove) await options.remove(); rows = []; return ok({ success: true }); },
    };
    const jsx = (type, props) => ({ type, props });
    const exports = load(`${root}/components/common/BankAccountManager.tsx`, {
      react, 'react/jsx-runtime': { jsx, jsxs: jsx }, '../../services/api': { api }, '../../services/banking-flow': banking,
      '../../services/store-finance-flow': finance, '../../hooks/useDashboardRefresh': { useDashboardRefresh() {} },
      '../../services/wallet.service': { walletService: { async updateBankAccount(body, storeId) { calls.push({ method: 'put', path: '/store/wallet/bank-account', body, storeId }); if (options.save) await options.save(); rows = [{ ...rows[0], isDefault: true }]; return { success: true, data: {} }; } } },
    });
    const app = {
      calls, get text() { return text(tree); }, get nodes() { return nodes(tree); },
      async flush() { for (let i = 0; i < 25; i++) { if (dirty) { dirty = false; index = 0; tree = exports.BankAccountManager({ mode, storeId: '12', initiallyOpen: options.initiallyOpen, onAccountsChanged: options.onAccountsChanged }); jobs.splice(0).forEach(fn => fn()); } await Promise.resolve(); } },
      button(label) { const found = nodes(tree).find(node => node.type === 'button' && text(node) === label); assert.ok(found, label); return found; },
      async click(label) { const button = this.button(label); assert.equal(Boolean(button.props.disabled), false, label); await button.props.onClick(); await this.flush(); },
      async fill(label, value) { const node = nodes(tree).find(node => node.props?.['aria-label'] === label); assert.ok(node, label); node.props.onChange({ target: { value } }); await this.flush(); },
      async submit() { await nodes(tree).find(node => node.type === 'form').props.onSubmit({ preventDefault() {} }); await this.flush(); },
    };
    return app;
  }
  test(`${root}: embedded store bank form saves the holder name and notifies the wallet`, async () => {
    let changed = 0;
    const app = screen('store', { initiallyOpen: true, onAccountsChanged: () => { changed++; } });
    await app.flush();
    await app.fill('Ngân hàng', '970422'); await app.fill('Số tài khoản', '0012345678'); await app.fill('Tên chủ tài khoản', 'Test Owner');
    app.nodes.filter(node => node.type === 'input' && node.props.type === 'checkbox').at(-1).props.onChange({ target: { checked: true } });
    await app.flush();
    await app.nodes.find(node => node.type === 'form').props.onSubmit({ preventDefault() {} }); await app.flush();
    assert.equal(changed, 1);
    assert.equal(app.calls.find(call => call.method === 'put').body.accountHolderName, 'TEST OWNER');
  });
  for (const mode of ['customer', 'store']) {
    test(`${root}: ${mode} account configuration has no verification requests or UI`, async () => {
      const app = screen(mode); await app.flush();
      assert.doesNotMatch(app.text, /xác minh|2\.000|QR|chuyển khoản 2/i);
      await app.click('Đặt mặc định'); await app.click('Xác nhận');
      assert.equal(app.calls.filter(call => call.method === 'patch').length, 1);
      assert.match(app.text, /Đã đặt tài khoản nhận tiền mặc định/);
      assert.equal(app.calls.some(call => /verification|lookup/.test(call.path)), false);
    });
    test(`${root}: ${mode} saves account directly once and preserves leading zeroes`, async () => {
      const app = screen(mode); await app.flush(); await app.click('Thêm tài khoản');
      await app.fill('Ngân hàng', '970422'); await app.fill('Số tài khoản', '0012345678'); await app.fill('Tên chủ tài khoản', 'Test Owner');
      assert.equal(app.button('Lưu tài khoản').props.disabled, true);
      const checkboxes = app.nodes.filter(node => node.type === 'input' && node.props.type === 'checkbox');
      checkboxes.at(-1).props.onChange({ target: { checked: true } }); await app.flush();
      const submit = app.nodes.find(node => node.type === 'form').props.onSubmit;
      await Promise.all([submit({ preventDefault() {} }), submit({ preventDefault() {} })]); await app.flush();
      const mutations = app.calls.filter(call => call.method !== 'get');
      assert.equal(mutations.length, 1);
      assert.equal(mutations[0].path, mode === 'store' ? '/store/wallet/bank-account' : '/customers/me/bank-accounts');
      assert.equal(mutations[0].body.accountNumber, '0012345678');
      assert.match(app.text, /Đã lưu tài khoản ngân hàng nhận tiền/);
      assert.equal(app.calls.some(call => /verification|lookup/.test(call.path)), false);
    });
    test(`${root}: ${mode} account delete conflict is shown without retrying or false success`, async () => {
      const app = screen(mode, { remove: async () => { throw { response: { status: 409, data: { message: 'Tài khoản đang có khoản hoàn chưa tất toán' } } }; } });
      await app.flush(); await app.click('Xóa tài khoản'); await app.click('Xác nhận');
      assert.equal(app.calls.filter(call => call.method === 'delete').length, 1);
      assert.match(app.text, /khoản hoàn chưa tất toán/);
      assert.doesNotMatch(app.text, /Đã xóa tài khoản ngân hàng/);
    });
  }
  test(`${root}: customer default accepts configured unverified account and rejects a wrong account`, async () => {
    let response = { id: '18', verificationStatus: 'PENDING', isDefault: true };
    const flow = banking.createBankingFlow({ patch: async () => ({ data: { success: true, data: response } }) });
    assert.equal((await flow.setDefaultCustomerAccount('18')).id, '18');
    response = { ...response, id: '19' };
    await assert.rejects(flow.setDefaultCustomerAccount('18'), /Chưa xác nhận/);
  });
  test(`${root}: account pages do not mount removed verification workspaces`, () => {
    for (const page of ['customer/CustomerBankingPage.tsx', 'store/StoreFinancePage.tsx']) {
      const source = readFileSync(`${root}/pages/${page}`, 'utf8');
      assert.doesNotMatch(source, /initiateCustomerVerification|createVerification|customerHistory|customerStatus|StoreBankVerificationHistory|BankPaymentQr|BankTransferInstructions/);
    }
  });
  test(`${root}: subscription workspace keeps current plan and fee history without bank requests`, async () => {
    let index = 0, dirty = true, tree;
    const slots = [], jobs = [], calls = [];
    const react = {
      useState(value) { const key = index++; slots[key] ??= { value }; return [slots[key].value, next => { slots[key].value = typeof next === 'function' ? next(slots[key].value) : next; dirty = true; }]; },
      useRef(value) { return slots[index++] ??= { current: value }; },
      useCallback(fn) { return fn; },
      useEffect(fn, deps) { const key = index++; if (!slots[key]) { slots[key] = { deps }; jobs.push(fn); } },
    };
    const jsx = (type, props) => ({ type, props });
    const api = { get: async path => { calls.push(path); return { data: { success: true, data: { subscriptionId: '99', storeId: '12', status: 'ACTIVE', startDate: new Date(Date.now() - 86400000).toISOString(), endDate: new Date(Date.now() + 86400000).toISOString(), plan: { planName: 'Gói thử', price: 150000, durationDays: 30, maxProducts: 100 } } } }; } };
    const exports = load(`${root}/pages/store/StoreFinancePage.tsx`, {
      react, 'react/jsx-runtime': { jsx, jsxs: jsx }, 'framer-motion': { motion: new Proxy({}, { get: (_, name) => String(name) }), useReducedMotion: () => true },
      'react-router-dom': { useLocation: () => ({ hash: '' }) }, 'lucide-react': {}, '../../context/AuthContext': { useAuth: () => ({ user: { role: 'STORE_OWNER', id: '7', storeId: '12' } }) },
      '../../services/api': { api }, '../operations/OperationPrimitives': { card: 'card' }, '../../components/common/BankAccountManager': { BankAccountManager: 'accounts' },
      '../../components/store/StoreSubscriptionPayments': { StoreSubscriptionPayments: 'payments' }, '../../components/store/StoreRegisteredPeriods': { StoreRegisteredPeriods: 'periods' },
      '../../services/store-finance-flow': finance, '../../services/store-subscription-overview': load(`${root}/services/store-subscription-overview.ts`),
    }, { window: { setInterval: () => 1, clearInterval() {} } }, '\nexports.SubscriptionWorkspace = StoreSubscriptionWorkspace;');
    for (let i = 0; i < 15; i++) { if (dirty) { dirty = false; index = 0; tree = exports.SubscriptionWorkspace({ scope: '7:12', storeId: '12', view: 'current', canManageBanks: true }); jobs.splice(0).forEach(fn => fn()); } await Promise.resolve(); }
    assert.match(text(tree), /Gói thử/);
    assert.match(text(tree), /150\.000/);
    assert.ok(nodes(tree).some(node => node.type === 'payments'));
    assert.ok(nodes(tree).some(node => node.type === 'periods'));
    assert.deepEqual(calls, ['/store/subscriptions/current']);
  });
}
