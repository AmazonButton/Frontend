import 'reflect-metadata';
import assert from 'node:assert/strict';
import test from 'node:test';
import { assertRentalPickupWithinRadius } from '../src/rentals/rental-pickup-eligibility';
import { RentalsService } from '../src/rentals/rentals.service';
import { RentalsRepository } from '../src/rentals/rentals.repository';
import { handoverRentalButtonsInTx } from '../src/rentals/rental-handover.transaction';

const origin = { latitude: 10.8, longitude: 106.7 };
const address = { ...origin, addressId: 5n, addressDetail: 'Test address' };
test('Pickup accepts distances below and at 5 km, and rejects just outside', () => {
  for (const distance of [0, 4.999, 5, 5.001, 10]) {
    const store = { latitude: origin.latitude + distance / 6371 * 180 / Math.PI, longitude: origin.longitude };
    if (distance <= 5) assert.doesNotThrow(() => assertRentalPickupWithinRadius(origin, store));
    else assert.throws(() => assertRentalPickupWithinRadius(origin, store));
  }
});
test('Missing and invalid persisted GPS cannot become zero coordinates', () => {
  for (const latitude of [null, undefined, '', NaN, 91]) {
    assert.throws(() => assertRentalPickupWithinRadius({ latitude, longitude: 106 }, origin));
  }
  assert.throws(() => assertRentalPickupWithinRadius(origin, { latitude: null, longitude: null }));
});
test('Address lookup always includes customer ownership', async () => {
  const reads: any[] = [];
  const repo = new RentalsRepository({ customerAddress: { findFirst: async (query: any) => { reads.push(query); return null; } } } as any);
  await repo.findCustomerDefaultRentalAddress(7n, 5n);
  await repo.findCustomerDefaultRentalAddress(7n);
  assert.deepEqual(reads[0].where, { customerId: 7n, addressId: 5n });
  assert.deepEqual(reads[1].where, { customerId: 7n, isDefault: true });
});
function service(savedAddress: any, store = { ...origin, status: 'ACTIVE' }) {
  let created: any;
  const repo = {
    findRentalById: async () => null,
    findPackageById: async () => ({ isActive: true, depositFee: 200000, buttonQuantity: 1 }),
    findCustomerDefaultRentalAddress: async () => savedAddress,
    findActiveStoreById: async () => store,
    createRental: async (data: any) => { created = data; return { ...data, rentalId: 1n }; },
  };
  return { svc: new RentalsService(repo as any), get created() { return created; } };
}
const request = { packageId: '1', pickupStoreId: '2', addressId: '5', paymentMethod: 'PAYOS' as const };
test('Customer creation rejects cash, missing address, missing GPS, missing store and outside radius before creating a contract', async () => {
  for (const [savedAddress, store, input] of [
    [address, undefined, { ...request, paymentMethod: 'CASH_STORE' }],
    [null, undefined, request],
    [{ ...address, latitude: null }, undefined, request],
    [address, undefined, { ...request, pickupStoreId: undefined }],
    [address, { latitude: 11.8, longitude: 106.7, status: 'ACTIVE' }, request],
  ] as any[]) {
    const app = service(savedAddress, store);
    await assert.rejects(() => app.svc.createRentalContract('7', input));
    assert.equal(app.created, undefined);
  }
});
test('Eligible creation uses the stored address and creates an unpaid deposit contract', async () => {
  const app = service(address);
  await app.svc.createRentalContract('7', { ...request, deliveryAddress: 'Forged client address' });
  assert.equal(app.created.deliveryAddress, address.addressDetail);
  assert.equal(app.created.paymentMethod, 'PAYOS');
  assert.equal(app.created.status, 'PENDING_PAYMENT');
  assert.equal(Number(app.created.depositAmount), 200000);
});
test('Paid rent cannot bypass an unpaid device deposit at handover', async () => {
  const tx = { $queryRawUnsafe: async (sql: string) => {
    if (sql.includes('extension_months')) return [{ extension_months: 0 }];
    if (sql.includes('initial_rent_months')) return [{ initial_rent_months: 1 }];
    if (sql.includes('COUNT(*)')) return [{ count: 0 }];
    throw Error('Unexpected query');
  } };
  await assert.rejects(() => handoverRentalButtonsInTx(tx as any, 1n, {}, undefined, {
    rental: { status: 'PENDING_HANDOVER', button_quantity: 1, fulfillment_store_id: 2n, deposit_amount: 200000, months_rented: 1 },
    buttons: [{ rental_id: 1n, custody_store_id: 2n, inventory_state: 'ASSIGNED_TO_RENTAL' }],
  }), /thanh toán tiền cọc/);
});
