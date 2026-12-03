import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { getShippingContactErrors, normalizeShippingContact } from '../src/services/shipping-contact-validation.ts';
import { normalizeOrder } from '../src/services/order-events.ts';
import { groupCartByStore, extractStoreOrderError, STORE_ORDER_BLOCKED_CODES } from '../src/services/marketplace-checkout.ts';
const ts = createRequire(import.meta.url)('typescript');

for (const prefix of ['src', 'frontend/src']) {
  const source = readFileSync(new URL(`../${prefix}/pages/customer/ShopPage.tsx`, import.meta.url), 'utf8');
  const ast = ts.createSourceFile('ShopPage.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let handler;
  const visit = node => {
    if (ts.isVariableDeclaration(node) && node.name.getText(ast) === 'executeCheckout') handler = node.initializer.getText(ast);
    ts.forEachChild(node, visit);
  };
  visit(ast);
  assert.ok(handler);
  const code = ts.transpileModule(`(${handler})`, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
  async function checkout({ method = 'COD', location = null, guest = false, reject = false } = {}) {
    const state = { calls: [], notices: [], receipt: null, payment: null };
    const form = { customerName: 'Test Recipient', customerPhone: '0900000000', deliveryAddress: '12 Test Street, Test Ward, Test City', paymentMethod: method };
    let cart = [{ product: { id: '1', storeId: '3', price: 2000, name: 'Test Product', store: { name: 'Test Store' } }, quantity: 1, selected: true }];
    const context = {
      busy: false, form, currentSelectedAddress: null, isManualAddress: true, deliveryLocation: location,
      selectedCart: cart, selectedStore: '3', user: guest ? null : { id: 'distance-test', role: 'CUSTOMER' },
      getShippingContactErrors, normalizeShippingContact, normalizeOrder, groupCartByStore, extractStoreOrderError, STORE_ORDER_BLOCKED_CODES,
      hasPendingMarketplaceCheckout: () => false,
      localStorage: { getItem: () => guest ? null : 'synthetic-token' }, isTokenExpired: () => false,
      sessionStorage: { setItem() {} },
      window: { location: { hostname: 'smart-order-button.vercel.app', origin: 'https://smart-order-button.vercel.app' } },
      document: { getElementById: () => null },
      setContactTouched() {}, setBusy() {}, setCheckoutOpen() {}, setCartOpen() {}, publishOrderEvent() {}, setCoordMissingPrompt() {},
      setNotice: message => state.notices.push(message), setReceipt: receipt => { state.receipt = receipt; },
      setCart: update => { cart = update(cart); }, setPayosModalData: data => { state.payment = data; },
      api: { post: async (path, payload) => {
        state.calls.push({ path, payload });
        if (path === '/storefront/orders') {
          if (reject) throw { response: { status: 409, data: { errorCode: 'ADDRESS_OUTSIDE_DELIVERY_AREA', message: 'Old server radius policy' } } };
          return { data: { data: { id: '17', orderNumber: 'WEB-TEST', totalAmount: 2000, paymentMethod: method, paymentStatus: 'UNPAID', ...form } } };
        }
        assert.equal(path, '/payments/payos/create-link');
        return { data: { data: { checkoutUrl: 'https://pay.payos.vn/test-checkout', amount: 2000 } } };
      } },
    };
    await vm.runInNewContext(code, context)();
    return { ...state, cart };
  }
  test(`${prefix}: guest COD submits an address without GPS or radius checks`, async () => {
    const result = await checkout({ guest: true });
    assert.equal(result.calls[0].path, '/storefront/orders');
    assert.equal(result.calls[0].payload.latitude, undefined);
    assert.equal(result.receipt.id, '17');
  });
  test(`${prefix}: distant address reaches order creation and PayOS without a 5 km gate`, async () => {
    const result = await checkout({ method: 'PAYOS', location: { lat: 21.028, lng: 105.834 } });
    assert.deepEqual(result.calls.map(call => call.path), ['/storefront/orders', '/payments/payos/create-link']);
    assert.equal(result.calls[0].payload.latitude, 21.028);
    assert.equal(result.calls[0].payload.longitude, 105.834);
    assert.equal(result.payment.orderId, '17');
  });
  test(`${prefix}: backend radius rejection stays a failed order and preserves the cart`, async () => {
    const result = await checkout({ reject: true });
    assert.equal(result.calls.length, 1);
    assert.equal(result.receipt, null);
    assert.equal(result.cart.length, 1);
    assert.match(result.notices.at(-1), /máy chủ vẫn giới hạn khoảng cách/);
  });
}
