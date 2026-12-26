import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
const ts = createRequire(import.meta.url)('typescript');
const text = node => node == null || typeof node === 'boolean' ? '' : typeof node !== 'object' ? String(node) : [node.props?.children].flat(Infinity).map(text).join('');
const nodes = node => node && typeof node === 'object' ? [node, ...[node.props?.children].flat(Infinity).flatMap(nodes)] : [];
const jsx = (type, props) => ({ type, props });
function moduleAt(path, imports, globals = {}) {
  const exports = {};
  const code = ts.transpileModule(readFileSync(path, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020 } }).outputText;
  vm.runInNewContext(code, { exports, ...globals, require: name => {
    if (name === 'react/jsx-runtime') return { jsx, jsxs: jsx };
    if (name in imports) return imports[name];
    throw Error('Unexpected dependency: ' + name);
  } });
  return exports;
}

for (const root of ['src', 'frontend/src']) {
  const helper = moduleAt(`${root}/services/store-rental-refund-display.ts`, {});
  const paid = { rentalId: '123', rentalCode: 'RNT-TEST', status: 'CANCELLED', paymentMethod: 'PAYOS', paymentStatus: 'PAID', recipientName: 'Khách thử nghiệm', fulfillmentStoreId: '12', totalPayableAmount: 215000, rentFeeAmount: 15000, depositAmount: 200000 };
  function dialog(contract) {
    const { StoreRentalContractDialog } = moduleAt(`${root}/components/store/StoreRentalContractDialog.tsx`, {
      react: { useRef: value => ({ current: value }), useEffect() {} },
      'react-dom': { createPortal: value => value },
      '../../services/store-rental-refund-display': helper,
    }, { document: { body: {} } });
    return StoreRentalContractDialog({ contract, onClose() {} });
  }
  test(`${root}: cancelled bank payment displays platform PayOS refund note without store cash button`, () => {
    assert.equal(helper.cancelledTransferState(paid), 'paid');
    assert.match(text(dialog(paid)), /Khách đã thanh toán chuyển khoản PayOS/);
    assert.match(text(dialog(paid)), /Hệ thống \/ Admin sẽ đối soát chi hoàn cọc qua PayOS Payout/);
    assert.match(text(dialog(paid)), /cửa hàng không hoàn tiền mặt tại quầy/);
    assert.doesNotMatch(text(dialog(paid)), /liên hệ quản trị viên/);
    assert.equal(nodes(dialog(paid)).filter(node => node.type === 'button' && /bàn giao|hoàn tiền/i.test(text(node))).length, 0);
    const pending = { ...paid, paymentStatus: 'PENDING' };
    assert.equal(helper.cancelledTransferState(pending), 'unconfirmed');
    assert.match(text(dialog(pending)), /Chưa có xác nhận khách đã thanh toán tiền cọc thành công/);
    assert.doesNotMatch(text(dialog(pending)), /Khách đã thanh toán chuyển khoản/);
    assert.equal(helper.cancelledTransferState({ ...paid, status: 'ACTIVE' }), null);
    assert.equal(helper.cancelledTransferState({ ...paid, paymentMethod: 'CASH_STORE' }), null);
    assert.match(text(dialog({ ...paid, paymentMethod: 'CASH_STORE' })), /Khách đã thanh toán tiền cọc tại cửa hàng/);
    assert.equal(helper.cancelledTransferState({ ...paid, chargeStatus: 'REFUNDED' }), 'refunded');
    assert.doesNotMatch(text(dialog({ ...paid, paymentStatus: 'REFUNDED' })), /Chưa thể chi trả/);
  });
  test(`${root}: viewing cancelled contract opens a dialog without calling the handover API`, async () => {
    let cursor = 0, dirty = true, tree;
    const slots = [], effects = [], reads = [];
    const react = {
      useState(value) { const index = cursor++; slots[index] ??= { value }; return [slots[index].value, next => { slots[index].value = typeof next === 'function' ? next(slots[index].value) : next; dirty = true; }]; },
      useRef(value) { return slots[cursor++] ??= { current: value }; },
      useCallback(fn, deps) { const index = cursor++; if (!slots[index] || deps.some((value, i) => value !== slots[index].deps[i])) slots[index] = { fn, deps }; return slots[index].fn; },
      useEffect(fn, deps) { const index = cursor++; if (!slots[index] || deps.some((value, i) => value !== slots[index].deps[i])) { slots[index] = { deps }; effects.push(fn); } },
    };
    const active = { ...paid, rentalId: '124', status: 'PENDING_PAYMENT', paymentMethod: 'CASH_STORE', paymentStatus: 'PENDING' };
    const { StoreRentalInbox } = moduleAt(`${root}/components/store/StoreRentalInbox.tsx`, {
      react,
      '../../services/api': { api: { get: async path => { reads.push(path); return { data: [paid, active] }; } } },
      '../../services/rental-store-sync': { rentalStorePage: data => ({ items: data, total: data.length, totalPages: 1 }) },
      '../../hooks/useDashboardRefresh': { useDashboardRefresh() {} },
      './StoreRentalContractDialog': { StoreRentalContractDialog: 'contract-dialog' },
      '../../services/store-rental-refund-display': helper,
    });
    const flush = async () => { for (let i = 0; i < 12; i++) { if (dirty) { dirty = false; cursor = 0; tree = StoreRentalInbox({ storeId: '12' }); effects.splice(0).forEach(fn => fn()); } await Promise.resolve(); } };
    await flush();
    const view = () => nodes(tree).filter(node => node.type === 'button' && text(node) === 'Xem hợp đồng');
    view()[0].props.onClick(); await flush();
    let detail = nodes(tree).find(node => node.type === 'contract-dialog');
    assert.equal(detail.props.contract.rentalId, paid.rentalId);
    assert.deepEqual(reads, ['/stores/12/rentals']);
    detail.props.onClose(); await flush();
    assert.equal(nodes(tree).some(node => node.type === 'contract-dialog'), false);
    view()[1].props.onClick(); await flush();
    detail = nodes(tree).find(node => node.type === 'contract-dialog');
    assert.equal(detail.props.contract.rentalId, active.rentalId);
    assert.doesNotMatch(text(dialog(detail.props.contract)), /Kiểm tra bàn giao/);
    detail.props.onClose(); await flush();
    assert.equal(nodes(tree).some(node => node.type === 'contract-dialog'), false);
  });
}
