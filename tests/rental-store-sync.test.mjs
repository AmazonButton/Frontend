import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rentalOrderPayload, rentalStorePage, RENTAL_STORE_EVENTS, rentalEventMessage } from '../src/services/rental-store-sync.ts';

test('rental order sends the chosen store, payment choice and contact snapshot, excludes client money and addressId', () => {
  for (const paymentMethod of ['CASH_STORE', 'PAYOS']) {
    const input = { packageId: '3', monthsRented: 1, addressId: '42', pickupStoreId: '12', paymentMethod, recipientName: ' Khách A ', recipientPhone: '0912345678', deliveryAddress: ' Địa chỉ ', note: ' Đến quầy ', totalAmount: 1, depositFee: 1 };
    assert.deepEqual(rentalOrderPayload(input), { packageId: 3, monthsRented: 1, pickupStoreId: '12', paymentMethod, recipientName: 'Khách A', recipientPhone: '0912345678', deliveryAddress: 'Địa chỉ', note: 'Đến quầy' });
  }
  assert.throws(() => rentalOrderPayload({ packageId: 3, monthsRented: 1, paymentMethod: 'PAYOS' }));
  assert.throws(() => rentalOrderPayload({ packageId: 3, monthsRented: 1, pickupStoreId: '12', paymentMethod: 'COD' }));
});
test('store inbox uses server pagination and rejects cross-store contracts instead of showing them', () => {
  const body = { success: true, data: [{ rentalId: '10', fulfillmentStoreId: '12', recipientName: 'Khách A', paymentStatus: 'PENDING_CASH' }], pagination: { page: 1, pageSize: 20, total: 25, totalPages: 2 } };
  const result = rentalStorePage(body, '12');
  assert.equal(result.total, 25); assert.equal(result.totalPages, 2); assert.equal(result.items[0].recipientName, 'Khách A');
  assert.throws(() => rentalStorePage(body, '13'));
  assert.throws(() => rentalStorePage({ ...body, success: false }, '12'));
  assert.throws(() => rentalStorePage({ ...body, pagination: undefined }, '12'));
});
test('official notifications distinguish a cash visit from confirmed payment', () => {
  assert.ok(RENTAL_STORE_EVENTS.includes('RENTAL_REFUND_PENDING'));
  assert.ok(RENTAL_STORE_EVENTS.includes('RENTAL_REFUNDED'));
  assert.ok(RENTAL_STORE_EVENTS.includes('RENTAL_RETURN_REQUESTED'));
  assert.match(rentalEventMessage('RENTAL_REFUND_PENDING'), /chờ đối soát/);
  assert.match(rentalEventMessage('RENTAL_CASH_VISIT_CREATED'), /sẽ đến/);
  assert.match(rentalEventMessage('RENTAL_PAYMENT_CONFIRMED'), /đã thanh toán/);
  assert.match(rentalEventMessage('RENTAL_HANDOVER_COMPLETED'), /Đã bàn giao/);
});
