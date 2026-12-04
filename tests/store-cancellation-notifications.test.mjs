import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import test from 'node:test';
import { normalizeOrder, normalizeOrderEvent, ORDER_EVENT, orderEventKey } from '../src/services/order-events.ts';
import { getUserStoreId, reconcileOrders } from '../src/services/order-reconciliation.ts';
import { RENTAL_STORE_EVENTS, rentalEventMessage } from '../src/services/rental-store-sync.ts';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const source = readFileSync(new URL('../src/components/common/NotificationBellPopover.tsx', import.meta.url), 'utf8');
const ast = ts.createSourceFile('NotificationBellPopover.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
let effectBody;
let acceptBody;
const visit = (node) => {
  if (ts.isCallExpression(node) && node.expression.getText(ast) === 'useEffect' && node.arguments[0]?.getText(ast).includes('const handleStoreOrderCancelled')) effectBody = node.arguments[0].getText(ast);
  if (ts.isVariableDeclaration(node) && node.name.getText(ast) === 'acceptOrderEvent') acceptBody = node.initializer.getText(ast);
  ts.forEachChild(node, visit);
};
visit(ast);
assert.ok(effectBody && acceptBody, 'Exercise the actual notification effect and deduplication callback');
const evaluate = (code, context) => vm.runInNewContext(ts.transpileModule(`(() => { const callback = ${code}; return callback; })();`, {
  compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
}).outputText, context);

function harness(user = { id: '10', role: 'STORE_OWNER', storeId: '9' }) {
  const socket = new EventEmitter();
  const local = new EventEmitter();
  const state = { notifications: [], toasts: [], chimes: 0, subscriptions: [] };
  const context = {
    user, storeId: getUserStoreId(user), isStore: true, isCustomer: false, isAdmin: false,
    getSocket: () => socket, subscribeToStore: (id) => state.subscriptions.push(id),
    normalizeOrder, normalizeOrderEvent, orderEventKey, ORDER_EVENT, RENTAL_STORE_EVENTS, rentalEventMessage,
    seenOrderEvents: { current: new Set() },
    setNotifications: (update) => { state.notifications = update(state.notifications); },
    playCancelChime: () => { state.chimes++; }, playOrderChime() {}, announceStoreOrder() {},
    toast: { info: (message) => state.toasts.push(message), success: (message) => state.toasts.push(message), warning() {} },
    window: { addEventListener: (name, callback) => local.on(name, callback), removeEventListener: (name, callback) => local.off(name, callback) },
  };
  context.acceptOrderEvent = evaluate(acceptBody, context);
  const cleanup = evaluate(effectBody, context)();
  return { state, socket, local, cleanup };
}
const cancelledOrder = { id: '601', orderNumber: 'WEB-TEST-601', storeId: '9', status: 'CANCELLED', customerName: 'Test Recipient', customerPhone: '0900000000', deliveryAddress: 'Test destination', totalAmount: 2000 };

test('completed order appears once on the correct shop bell and listeners are cleaned up', () => {
  const owner = harness({ id: '10', role: 'STORE_OWNER', storeId: '9' });
  const other = harness({ id: '20', role: 'STORE_OWNER', storeId: '19' });
  const order = { ...cancelledOrder, status: 'DELIVERED' };
  for (const event of ['ORDER_STATUS_CHANGED', 'ORDER_DELIVERED', 'ORDER_COMPLETED']) {
    owner.socket.emit(event, { order }); other.socket.emit(event, { order });
  }
  assert.equal(owner.state.notifications.length, 1);
  assert.equal(owner.state.notifications[0].type, 'ORDER_DELIVERED');
  assert.equal(owner.state.notifications[0].isRead, false);
  assert.match(owner.state.notifications[0].title, /đã hoàn thành/);
  assert.equal(other.state.notifications.length, 0);
  owner.cleanup(); other.cleanup();
  owner.socket.emit('ORDER_DELIVERED', { order: { ...order, id: '602' } });
  assert.equal(owner.state.notifications.length, 1);
});

test('confirmed PayOS payment reaches only the owner of its shop', () => {
  const shopA = harness({ id: '10', role: 'STORE_OWNER', storeId: '9' });
  const shopB = harness({ id: '20', role: 'STORE_OWNER', storeId: '19' });
  const order = { ...cancelledOrder, status: 'CONFIRMED', paymentMethod: 'PAYOS', paymentStatus: 'PAID' };
  shopA.socket.emit('ORDER_PAYMENT_CONFIRMED', { order });
  shopB.socket.emit('ORDER_PAYMENT_CONFIRMED', { order });
  assert.equal(shopA.state.notifications.length, 1);
  assert.equal(shopA.state.notifications[0].type, 'ORDER_PAYMENT_CONFIRMED');
  assert.match(shopA.state.notifications[0].title, /thanh toán PayOS/);
  assert.equal(shopB.state.notifications.length, 0);
  shopA.cleanup(); shopB.cleanup();
});

test('a paid cancelled order tells the correct shop to reconcile its refund', () => {
  const shopA = harness({ id: '10', role: 'STORE_OWNER', storeId: '9' });
  const shopB = harness({ id: '20', role: 'STORE_OWNER', storeId: '19' });
  const order = { ...cancelledOrder, paymentMethod: 'PAYOS', paymentStatus: 'REFUND_PENDING' };
  shopA.socket.emit('ORDER_CANCELLED', { order });
  shopB.socket.emit('ORDER_CANCELLED', { order });
  assert.match(shopA.state.notifications[0].title, /cần đối soát hoàn tiền/);
  assert.match(shopA.state.notifications[0].itemsSummary, /Hoàn tiền đơn hủy/);
  assert.equal(shopB.state.notifications.length, 0);
  shopA.cleanup(); shopB.cleanup();
});

test('One customer buying from two stores produces a separate new-order alert for each owner', () => {
  const ownerA = harness({ id: '10', role: 'STORE_OWNER', storeId: '9' });
  const ownerB = harness({ id: '20', role: 'STORE_OWNER', storeId: '19' });
  const orders = [
    { ...cancelledOrder, id: '701', orderNumber: 'WEB-701', status: 'PENDING', customerId: 'same-customer', storeId: '9' },
    { ...cancelledOrder, id: '702', orderNumber: 'WEB-702', status: 'PENDING', customerId: 'same-customer', storeId: '19' },
  ];
  for (const order of orders) {
    ownerA.socket.emit('ORDER_CREATED', { order });
    ownerB.socket.emit('ORDER_CREATED', { order });
  }
  assert.deepEqual(Array.from(ownerA.state.notifications, ({ orderId }) => orderId), ['701']);
  assert.deepEqual(Array.from(ownerB.state.notifications, ({ orderId }) => orderId), ['702']);
  assert.equal(ownerA.state.toasts.length, 1);
  assert.equal(ownerB.state.toasts.length, 1);
  ownerA.cleanup(); ownerB.cleanup();
});

test('Socket and polling recovery deduplicate each store order independently', () => {
  const owner = harness();
  const order = { ...cancelledOrder, id: '703', orderNumber: 'WEB-703', status: 'PENDING' };
  owner.socket.emit('ORDER_CREATED', { order });
  const recovered = reconcileOrders(new Map(), [order]);
  recovered.events.forEach((detail) => owner.local.emit(ORDER_EVENT, { detail }));
  assert.equal(owner.state.notifications.length, 1);
  assert.equal(owner.state.toasts.length, 1);
  owner.cleanup();
});

test('A customer cancellation creates an unread store notification, toast and chime', () => {
  const app = harness();
  app.socket.emit('ORDER_CANCELLED', { order: cancelledOrder, reason: 'Customer cancelled' });
  assert.equal(app.state.notifications.length, 1);
  assert.equal(app.state.notifications[0].type, 'ORDER_CANCELLED');
  assert.equal(app.state.notifications[0].isRead, false);
  assert.equal(app.state.notifications[0].orderNumber, 'WEB-TEST-601');
  assert.equal(app.state.notifications[0].customerPhone, '0900000000');
  assert.ok(app.state.toasts[0].includes('Customer cancelled'));
  assert.equal(app.state.chimes, 1);
  app.cleanup();
});

test('An owner without top-level storeId still receives their authorized cancellation event', () => {
  for (const user of [{ id: '10', role: 'STORE_OWNER' }, { id: '10', role: 'STORE_OWNER', store: { storeId: '9' } }, { id: '10', role: 'STORE_MANAGER', store: { id: '9' } }]) {
    const app = harness(user);
    app.socket.emit('ORDER_CANCELLED', { order: cancelledOrder });
    assert.equal(app.state.notifications.length, 1);
    app.cleanup();
  }
});

test('Known store scope rejects another store and listener cleanup prevents future alerts', () => {
  const app = harness();
  app.socket.emit('ORDER_CANCELLED', { order: { ...cancelledOrder, storeId: '999' } });
  assert.equal(app.state.notifications.length, 0);
  app.cleanup();
  app.socket.emit('ORDER_CANCELLED', { order: cancelledOrder });
  assert.equal(app.state.notifications.length, 0);
});

test('Status, cancellation, alias and API-recovery events for the same cancellation notify only once', () => {
  const app = harness();
  app.socket.emit('ORDER_STATUS_CHANGED', { order: cancelledOrder });
  app.socket.emit('ORDER_CANCELLED', { order: cancelledOrder });
  app.socket.emit('order:cancelled', { order: cancelledOrder });
  app.local.emit(ORDER_EVENT, { detail: { type: 'ORDER_CANCELLED', payload: { order: cancelledOrder } } });
  assert.equal(app.state.notifications.length, 1);
  assert.equal(app.state.toasts.length, 1);
  assert.equal(app.state.chimes, 1);
  app.cleanup();
});

test('An order-list update produces the store alert when the socket event is missed', () => {
  const app = harness();
  const baseline = reconcileOrders(null, [{ ...cancelledOrder, status: 'PENDING' }]);
  assert.equal(baseline.events.length, 0);
  const changed = reconcileOrders(baseline.snapshot, [cancelledOrder]);
  changed.events.forEach((detail) => app.local.emit(ORDER_EVENT, { detail }));
  assert.equal(app.state.notifications[0].type, 'ORDER_CANCELLED');
  assert.equal(app.state.notifications[0].orderId, '601');
  assert.equal(reconcileOrders(changed.snapshot, [cancelledOrder]).events.length, 0);
  app.cleanup();
});

test('A history entry arriving first is replaced with one unread cancellation rather than hiding the alert', () => {
  const app = harness();
  app.state.notifications.push({ id: orderEventKey('ORDER_CANCELLED', cancelledOrder), isRead: true, type: 'ORDER_CANCELLED' });
  app.socket.emit('ORDER_CANCELLED', { order: cancelledOrder });
  assert.equal(app.state.notifications.length, 1);
  assert.equal(app.state.notifications[0].isRead, false);
  assert.equal(app.state.toasts.length, 1);
  app.cleanup();
});

test('The saved status snapshot recovers a cancellation after a token refresh or page reload', () => {
  const saved = JSON.stringify([...new Map([['601', 'PENDING']])]);
  const changed = reconcileOrders(new Map(JSON.parse(saved)), [cancelledOrder]);
  assert.equal(changed.events.length, 1);
  assert.equal(changed.events[0].type, 'ORDER_CANCELLED');
});

test('A previously unseen cancelled order produces no misleading order-created success alert', () => {
  const changed = reconcileOrders(new Map(), [cancelledOrder]);
  assert.deepEqual(changed.events.map(({ type }) => type), ['ORDER_CANCELLED']);
});
