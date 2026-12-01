import assert from 'node:assert/strict';
import test from 'node:test';
import { loadCustomerOrderList } from '../src/services/customer-order-list.ts';
import { orderDashboardMetrics } from '../src/services/dashboard-metrics.ts';

const response = (data, page, totalItems, totalPages) => ({ data: { success: true, data, pagination: { page, totalItems, totalPages } } });

test('Counters use all API pages instead of stopping at the first 20 orders', async () => {
  const first = Array.from({ length: 20 }, (_, id) => ({ orderId: String(id), status: 'CANCELLED', totalAmount: 4000 }));
  const last = [{ orderId: '20', status: 'PENDING', totalAmount: 5000 }, { orderId: '21', status: 'DELIVERED', totalAmount: 6000 }];
  const calls = [];
  const orders = await loadCustomerOrderList({ get: async (_path, { params }) => { calls.push(params.page); return response(params.page === 1 ? first : last, params.page, 22, 2); } });
  assert.deepEqual(calls, [1, 2]);
  const summary = orderDashboardMetrics(orders);
  assert.equal(summary.total, 22);
  assert.equal(summary.active, 1);
  assert.equal(summary.completed, 1);
  assert.equal(summary.cancelled, 20);
});

test('Partial/duplicated pages cannot be published as a complete count', async () => {
  await assert.rejects(loadCustomerOrderList({ get: async (_path, { params }) => response([{ orderId: '1' }], params.page, 2, 2) }));
  await assert.rejects(loadCustomerOrderList({ get: async (_path, { params }) => { if (params.page === 2) throw Error('502'); return response([{ orderId: '1' }], 1, 2, 2); } }));
});

test('Switching accounts cancels the old list before another page is fetched', async () => {
  let current = true;
  const orders = await loadCustomerOrderList({ get: async () => { current = false; return response([{ orderId: '1' }], 1, 2, 2); } }, () => current);
  assert.equal(orders, null);
});

test('A genuinely empty account yields a valid zero count', async () => {
  const orders = await loadCustomerOrderList({ get: async () => response([], 1, 0, 0) });
  assert.equal(orderDashboardMetrics(orders).total, 0);
});

test('Shop totals include older completed orders and exclude cancelled/rejected amounts', async () => {
  const first = Array.from({ length: 20 }, (_, id) => ({ orderId: String(id), status: id % 2 ? 'REJECTED' : 'CANCELLED', totalAmount: 999999 }));
  const completed = [10000, 12000, 20000, 20000].map((totalAmount, index) => ({ orderId: String(index + 20), status: index % 2 ? 'COMPLETED' : 'DELIVERED', totalAmount }));
  const orders = await loadCustomerOrderList({ get: async (_path, { params }) => response(params.page === 1 ? first : completed, params.page, 24, 2) });
  const summary = orderDashboardMetrics(orders);
  assert.equal(summary.total, 24);
  assert.equal(summary.pending, 0);
  assert.equal(summary.completed, 4);
  assert.equal(summary.provisionalSales, 62000);
  assert.equal(summary.cancelled, 20);
  orders.push({ orderId: '24', status: 'PENDING', totalAmount: 5000 });
  assert.equal(orderDashboardMetrics(orders).pending, 1);
  assert.equal(orderDashboardMetrics(orders).provisionalSales, 67000);
});

test('Reports read every device and product page before publishing their counts', async () => {
  for (const [path, idField] of [['/devices', 'deviceId'], ['/products', 'productId']]) {
    const calls = [];
    const items = await loadCustomerOrderList({ get: async (requested, { params }) => {
      assert.equal(requested, path);
      calls.push(params.page);
      return response([{ [idField]: String(params.page) }], params.page, 2, 2);
    } }, () => true, path);
    assert.deepEqual(calls, [1, 2]);
    assert.equal(items.length, 2);
  }
});
