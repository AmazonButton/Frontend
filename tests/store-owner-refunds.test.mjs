import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
const require = createRequire(import.meta.url);
const ts = require('typescript');
for (const root of ['src', 'frontend/src']) {
  function load(handler) {
    const calls = [];
    const exports = {};
    const api = Object.fromEntries(['get', 'post'].map(method => [method, async (...args) => { calls.push({ method, args }); return { data: await handler(method, ...args) }; }]));
    const code = ts.transpileModule(readFileSync(`${root}/services/store-payment-refunds.ts`, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
    vm.runInNewContext(code, { exports, require: name => { assert.equal(name, './api'); return { api }; } });
    return { service: exports.storePaymentRefunds, calls, status: exports.refundStatus };
  }
  const escrow = { obligationId: '90071992547409931', refundAmount: 200000, status: 'PENDING', fundingSource: 'PLATFORM_ESCROW', canPayout: true, requiredWalletFundingAmount: 0, availableBalance: -100000 };
  test(`${root}: escrow can be refunded with a negative wallet; POST only sends note and UUID`, async () => {
    const app = load(() => ({ success: true, data: { ...escrow, status: 'PROCESSING_PAYOUT' } }));
    const key = '1fd2da82-c3e8-4b66-ad64-466639c90c1d';
    const result = await app.service.payout(escrow.obligationId, 'Khách hủy đơn', key);
    const call = app.calls[0];
    assert.equal(call.args[0], `/store/payment-refunds/obligations/${escrow.obligationId}/payout`);
    assert.deepEqual(JSON.parse(JSON.stringify(call.args[1])), { note: 'Khách hủy đơn' });
    assert.equal(call.args[2].headers['x-idempotency-key'], key);
    assert.equal(result.fundingSource, 'PLATFORM_ESCROW');
    assert.equal(result.requiredWalletFundingAmount, 0);
    assert.equal(result.status, 'PROCESSING_PAYOUT');
    assert.notEqual(app.status(result.status), 'Đã hoàn tiền');
  });
  test(`${root}: pagination and wallet funding constraints come from the server`, async () => {
    const item = { ...escrow, fundingSource: 'STORE_WALLET', requiredWalletFundingAmount: 200000, shortfallAmount: 300000, canPayout: false, blockedReasonMessage: 'Ví thiếu tiền' };
    const app = load((method, path) => ({ success: true, data: path.endsWith(escrow.obligationId) ? item : [item], pagination: { totalItems: 45 } }));
    const list = await app.service.list(2);
    assert.equal(list.total, 45);
    assert.equal(app.calls[0].args[1].params.page, 2);
    assert.equal(app.calls[0].args[1].params.pageSize, 20);
    const detail = await app.service.get(escrow.obligationId);
    assert.equal(detail.canPayout, false);
    assert.equal(detail.shortfallAmount, 300000);
  });
  test(`${root}: sync checks the existing obligation and preserves pending versus successful status`, async () => {
    const app = load(() => ({ success: true, data: { obligation: { ...escrow, status: 'REFUNDED' } } }));
    const result = await app.service.sync(escrow.obligationId);
    assert.equal(app.calls.length, 1);
    assert.equal(app.calls[0].args[0], `/store/payment-refunds/obligations/${escrow.obligationId}/sync`);
    assert.equal(app.calls[0].args.length, 1);
    assert.equal(result.status, 'REFUNDED');
    assert.equal(app.status(result.status), 'Đã hoàn tiền');
    assert.match(app.status('PENDING_RECONCILIATION'), /Chờ/);
  });
  test(`${root}: wrong ID, success false and insufficient funds cannot become a successful refund`, async () => {
    await assert.rejects(load(() => ({ success: true, data: { ...escrow, obligationId: 'another-id' } })).service.get(escrow.obligationId));
    await assert.rejects(load(() => ({ success: false, message: 'Không có quyền' })).service.get(escrow.obligationId));
    const failure = { response: { status: 409, data: { errorCode: 'STORE_WALLET_INSUFFICIENT_BALANCE' } } };
    const app = load(() => { throw failure; });
    await assert.rejects(app.service.payout(escrow.obligationId, '', 'uuid'), err => err === failure);
    assert.equal(app.calls.length, 1);
  });
  function screen(detail, payout, sync, browser = false) {
    const slots = [], jobs = [], calls = [], storage = new Map();
    const timers = new Map();
    let timerId = 0;
    const listReads = [];
    let currentDetail = detail, dashboardRefresh, syncCalls = 0;
    let index = 0, dirty = true, tree;
    const react = {
      useState(value) { const key = index++; slots[key] ??= { value: typeof value === 'function' ? value() : value }; return [slots[key].value, next => { slots[key].value = typeof next === 'function' ? next(slots[key].value) : next; dirty = true; }]; },
      useRef(value) { return slots[index++] ??= { current: value }; },
      useCallback(fn, deps) { const key = index++; if (!slots[key] || deps.some((v, i) => v !== slots[key].deps[i])) slots[key] = { fn, deps }; return slots[key].fn; },
      useEffect(fn, deps) { const key = index++; if (!slots[key] || deps.some((v, i) => v !== slots[key].deps[i])) { const previous = slots[key]; slots[key] = { deps }; jobs.push(() => { previous?.cleanup?.(); slots[key].cleanup = fn(); }); } },
    };
    const jsx = (type, props) => ({ type, props });
    const exports = {};
    const code = ts.transpileModule(readFileSync(`${root}/pages/store/StoreRefundsPage.tsx`, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText;
    vm.runInNewContext(code + '\nexports.Workspace = StoreRefundWorkspace;', {
      exports, crypto: { randomUUID: () => 'test-uuid' }, sessionStorage: { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key) },
      document: { body: {}, visibilityState: 'visible' },
      ...(browser ? { window: {
        setInterval(fn) { const id = ++timerId; timers.set(id, fn); return id; },
        clearInterval(id) { timers.delete(id); },
      } } : {}),
      require: name => {
        if (name === 'react') return react;
        if (name === 'react-dom') return { createPortal: value => value };
        if (name === 'lucide-react') return new Proxy({}, { get: (_, name) => `icon.${String(name)}` });
        if (name === 'react/jsx-runtime') return { jsx, jsxs: jsx };
        if (name.endsWith('/AuthContext')) return { useAuth: () => ({ user: { id: 'owner', storeId: 'store', role: 'STORE_OWNER' } }) };
        if (name.endsWith('/StoreWalletTopup')) return { StoreWalletTopup: 'topup' };
        if (name.endsWith('/useDashboardRefresh')) return { useDashboardRefresh(refresh) { dashboardRefresh = refresh; } };
        if (name.endsWith('/dashboard-metrics')) return { formatMetric: value => value == null ? '—' : String(value) };
        if (name.endsWith('/store-payment-refunds')) return { refundStatus: value => value, storePaymentRefunds: {
          list: async (...args) => { listReads.push(args); return { items: [currentDetail], total: 1 }; }, get: async () => currentDetail,
          payout: async (...args) => { calls.push(args); currentDetail = await (payout ? payout() : { ...detail, status: 'PROCESSING_PAYOUT', canPayout: false }); return currentDetail; },
          sync: async () => { syncCalls++; currentDetail = await (sync ? sync(syncCalls) : { ...detail, status: 'REFUNDED', canPayout: false }); return currentDetail; },
        } };
        throw Error('Unexpected import: ' + name);
      },
    });
    const nodes = value => value && typeof value === 'object' ? [value, ...[value.props?.children].flat(Infinity).flatMap(nodes)] : [];
    const text = value => value == null || typeof value === 'boolean' ? '' : typeof value !== 'object' ? String(value) : [value.props?.children].flat(Infinity).map(text).join('');
    return { calls, listReads, get syncCalls() { return syncCalls; }, get text() { return text(tree); }, get nodes() { return nodes(tree); },
      setDetail(next) { currentDetail = next; },
      async tick() { for (const fn of [...timers.values()]) fn(); await this.flush(); },
      async refresh() { await dashboardRefresh(); await this.flush(); },
      async flush() { for (let i = 0; i < 35; i++) { if (dirty) { dirty = false; index = 0; tree = exports.Workspace(); jobs.splice(0).forEach(fn => fn()); } await Promise.resolve(); } },
      button(label) { return nodes(tree).find(node => node.type === 'button' && text(node) === label); },
    };
  }
  test(`${root}: owner UI enables escrow refunds with negative balance, blocks duplicate clicks and only confirms REFUNDED`, async () => {
    let resolve;
    const promise = new Promise(done => { resolve = done; });
    const app = screen(escrow, () => promise, count => ({ ...escrow, status: count === 1 ? 'PENDING_RECONCILIATION' : 'REFUNDED', canPayout: false }));
    await app.flush(); app.button('Xem chi tiết').props.onClick(); await app.flush();
    assert.equal(app.button('Hoàn tiền cho khách').props.disabled, false);
    assert.match(app.text, /Tiền tạm giữ PayOS/);
    assert.doesNotMatch(app.text, /Ghi chú đối soát|Điều kiện chấp nhận chi trả hoàn tiền|Ghi chú khi hoàn tiền/);
    assert.equal(app.nodes.some(node => node.type === 'textarea'), false);
    const confirm = app.button('Hoàn tiền cho khách');
    const first = confirm.props.onClick(), second = confirm.props.onClick(); await app.flush();
    assert.equal(app.calls.length, 1);
    assert.equal(app.calls[0][0], escrow.obligationId);
    assert.equal(app.calls[0][1], '');
    assert.equal(app.calls[0][2], 'test-uuid');
    resolve({ ...escrow, status: 'PENDING_RECONCILIATION', canPayout: false }); await Promise.all([first, second]); await app.flush();
    assert.doesNotMatch(app.text, /Hoàn tiền cho khách thành công/);
    assert.equal(app.syncCalls, 0);
    await app.button('Đồng bộ trạng thái').props.onClick(); await app.flush();
    assert.doesNotMatch(app.text, /Hoàn tiền cho khách thành công/);
    await app.button('Đồng bộ trạng thái').props.onClick(); await app.flush();
    assert.match(app.text, /Hoàn tiền cho khách thành công/);
    assert.equal(app.nodes.some(node => node.props?.role === 'dialog'), false);
    assert.equal(app.button('Đã hoàn tiền').props['aria-selected'], true);
    assert.deepEqual(app.listReads.at(-1), [1, 'REFUNDED']);
  });
  test(`${root}: customer cancellation and store rejection both permit payout without a verified-bank gate`, async () => {
    for (const orderStatus of ['CANCELLED', 'REJECTED']) {
      const item = { ...escrow, orderId: '101', order: { orderId: '101', orderStatus, paymentStatus: 'PAID', storeId: 'store' }, recipientVerificationStatus: 'UNVERIFIED' };
      const app = screen(item, () => ({ ...item, status: 'REFUNDED', canPayout: false }));
      await app.flush(); app.button('Xem chi tiết').props.onClick(); await app.flush();
      assert.equal(app.button('Hoàn tiền cho khách').props.disabled, false);
      await app.button('Hoàn tiền cho khách').props.onClick(); await app.flush();
      assert.equal(app.calls.length, 1);
      assert.match(app.text, /Hoàn tiền cho khách thành công/);
    }
  });
  test(`${root}: default list includes refunds awaiting sender reconciliation without enabling payout`, async () => {
    const app = screen({ ...escrow, status: 'PENDING_RECIPIENT_VERIFICATION', canPayout: false, targetAccountName: null, targetAccountMasked: null, blockedReasonMessage: 'Chưa đủ thông tin tài khoản chuyển tiền' });
    await app.flush();
    assert.equal(app.listReads[0][1], undefined);
    assert.equal(app.button('Chi PayOS').props.disabled, true);
    assert.match(app.button('Chi PayOS').props.title, /Chưa đủ thông tin/);
    app.button('Chi PayOS').props.onClick();
    assert.equal(app.calls.length, 0);
    app.button('Xem chi tiết').props.onClick(); await app.flush();
    assert.equal(app.button('Hoàn tiền cho khách').props.disabled, true);
    assert.match(app.text, /Chưa đủ thông tin tài khoản chuyển tiền/);
    assert.equal(app.calls.length, 0);
  });
  test(`${root}: sender account remains visible while recipient reconciliation blocks payout`, async () => {
    const app = screen({ ...escrow, status: 'PENDING_RECIPIENT_VERIFICATION', canPayout: false, targetAccountName: null, targetAccountMasked: null, targetBankBin: null, receipt: { sourceAccountMasked: '******456', sourceBankBin: '970422' } });
    await app.flush();
    assert.match(app.text, /Tài khoản đã chuyển tiền/);
    assert.match(app.text, /\*{6}456/);
    assert.match(app.text, /970422/);
    assert.match(app.text, /Chưa xác định tài khoản nhận hoàn/);
    assert.equal(app.calls.length, 0);
    app.button('Xem chi tiết').props.onClick(); await app.flush();
    assert.equal(app.button('Hoàn tiền cho khách').props.disabled, true);
  });
  test(`${root}: payout awaiting recipient resolution does not sync a nonexistent payout`, async () => {
    const app = screen(escrow, () => ({ ...escrow, status: 'PENDING_RECIPIENT_VERIFICATION', canPayout: false }));
    await app.flush(); app.button('Xem chi tiết').props.onClick(); await app.flush();
    await app.button('Hoàn tiền cho khách').props.onClick(); await app.flush();
    assert.equal(app.calls.length, 1);
    assert.equal(app.syncCalls, 0);
    assert.equal(app.button('Hoàn tiền cho khách').props.disabled, true);
    assert.doesNotMatch(app.text, /Hoàn tiền cho khách thành công/);
    await app.button('Đồng bộ trạng thái').props.onClick(); await app.flush();
    assert.equal(app.syncCalls, 0);
    assert.equal(app.calls.length, 1);
  });
  test(`${root}: pending payout releases the UI without waiting for another sync request`, async () => {
    const app = screen(escrow, () => ({ ...escrow, status: 'PROCESSING_PAYOUT', canPayout: false }), () => new Promise(() => {}));
    await app.flush(); app.button('Xem chi tiết').props.onClick(); await app.flush();
    app.button('Hoàn tiền cho khách').props.onClick(); await app.flush();
    assert.equal(app.calls.length, 1);
    assert.equal(app.syncCalls, 0);
    assert.equal(app.button('Đóng').props.disabled, false);
    assert.equal(app.button('Hoàn tiền cho khách').props.disabled, true);
    assert.doesNotMatch(app.text, /Backend đã ghi nhận lệnh chi|Đang chờ kết quả PayOS/);
    assert.doesNotMatch(app.text, /Hoàn tiền cho khách thành công/);
  });
  test(`${root}: wallet shortfall follows backend canPayout and offers topup`, async () => {
    const app = screen({ ...escrow, fundingSource: 'STORE_WALLET', canPayout: false, shortfallAmount: 300000, blockedReasonMessage: 'Ví thiếu tiền' });
    await app.flush(); app.button('Xem chi tiết').props.onClick(); await app.flush();
    assert.equal(app.button('Hoàn tiền cho khách').props.disabled, true);
    assert.equal(app.nodes.find(node => node.type === 'topup').props.initialAmount, 300000);
    assert.match(app.text, /Ví thiếu tiền/);
    assert.equal(app.calls.length, 0);
  });
  test(`${root}: slow automatic reconciliation survives background reads and closes the completed dialog`, async () => {
    let resolveSync;
    const pending = { ...escrow, status: 'PENDING_RECONCILIATION', canPayout: false };
    const app = screen(pending, undefined, () => new Promise(resolve => { resolveSync = resolve; }), true);
    await app.flush(); app.button('Xem chi tiết').props.onClick(); await app.flush();
    await app.tick();
    assert.equal(app.syncCalls, 1);
    // Real HTTP reads return a new object even while the status stays unchanged.
    app.setDetail({ ...pending });
    await app.refresh();
    await app.tick();
    assert.equal(app.syncCalls, 1, 'Do not start another sync while the first is waiting');
    resolveSync({ ...escrow, status: 'REFUNDED', canPayout: false });
    await app.flush();
    assert.equal(app.nodes.some(node => node.props?.role === 'dialog'), false);
    assert.equal(app.button('Đã hoàn tiền').props['aria-selected'], true);
    assert.match(app.text, /Hoàn tiền cho khách thành công/);
    assert.equal(app.calls.length, 0);
    await app.tick();
    assert.equal(app.syncCalls, 1, 'Stop polling once completed');
  });
  test(`${root}: immediate confirmed payout closes the popup and opens completed refunds without another payout`, async () => {
    const app = screen(escrow, () => ({ ...escrow, status: 'REFUNDED', canPayout: false }));
    await app.flush(); app.button('Xem chi tiết').props.onClick(); await app.flush();
    app.button('Hoàn tiền cho khách').props.onClick(); await app.flush();
    assert.equal(app.calls.length, 1);
    assert.equal(app.syncCalls, 0);
    assert.equal(app.nodes.some(node => node.props?.role === 'dialog'), false);
    assert.equal(app.button('Đã hoàn tiền').props['aria-selected'], true);
    assert.match(app.text, new RegExp(`#${escrow.obligationId}`));
  });
  test(`${root}: background confirmed refund closes a pending popup using the existing read refresh`, async () => {
    const app = screen({ ...escrow, status: 'PENDING_RECONCILIATION', canPayout: false });
    await app.flush(); app.button('Xem chi tiết').props.onClick(); await app.flush();
    assert.equal(app.nodes.some(node => node.props?.role === 'dialog'), true);
    app.setDetail({ ...escrow, status: 'REFUNDED', canPayout: false });
    await app.refresh();
    assert.equal(app.nodes.some(node => node.props?.role === 'dialog'), false);
    assert.equal(app.button('Đã hoàn tiền').props['aria-selected'], true);
    assert.equal(app.calls.length, 0);
    assert.equal(app.syncCalls, 0);
  });
  test(`${root}: pending and failed results keep the popup open and never switch to refunded`, async () => {
    for (const status of ['PROCESSING_PAYOUT', 'PENDING_RECONCILIATION', 'FAILED', 'REJECTED']) {
      const app = screen(escrow, undefined, () => ({ ...escrow, status, canPayout: false }));
      await app.flush(); app.button('Xem chi tiết').props.onClick(); await app.flush();
      await app.button('Đồng bộ trạng thái').props.onClick(); await app.flush();
      assert.equal(app.nodes.some(node => node.props?.role === 'dialog'), true);
      assert.equal(app.button('Đã hoàn tiền').props['aria-selected'], false);
      assert.doesNotMatch(app.text, /Hoàn tiền cho khách thành công/);
      assert.equal(app.calls.length, 0);
    }
  });
  test(`${root}: previously refunded entries can still be inspected without auto-closing`, async () => {
    const app = screen({ ...escrow, status: 'REFUNDED', canPayout: false });
    await app.flush(); app.button('Xem chi tiết').props.onClick(); await app.flush();
    assert.equal(app.nodes.some(node => node.props?.role === 'dialog'), true);
    await app.refresh();
    assert.equal(app.nodes.some(node => node.props?.role === 'dialog'), true);
    assert.equal(app.calls.length, 0);
  });
}
