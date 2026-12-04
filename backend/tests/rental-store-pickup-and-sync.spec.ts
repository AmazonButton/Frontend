import 'reflect-metadata';
import assert from 'node:assert/strict';
import { ForbiddenException } from '@nestjs/common';
import { RentalsService } from '../src/rentals/rentals.service';
import { StoreCashService } from '../src/store-cash/store-cash.service';

async function runTests() {
  console.log('Running rental-store-pickup-and-sync.spec.ts...');

  // 1. Customer online checkout requires PayOS prepayment before store pickup.
  {
    const mockRepo: any = { findRentalById: async () => null, createRental: async () => assert.fail('Cash checkout must not create a rental') };
    const svc = new RentalsService(mockRepo);
    await assert.rejects(() => svc.createRentalContract('77', { packageId: '1', pickupStoreId: '12', paymentMethod: 'CASH_STORE' }),
      (error: any) => error.getResponse().errorCode === 'RENTAL_PREPAYMENT_REQUIRED');
    console.log('Customer cash checkout is rejected before contract creation');
  }

  // 2. BOLA: Store B cannot list Store A rentals via listStoreRentals
  {
    const mockRepo: any = {
      findRentalById: async () => null,
      findActiveStoreById: async (storeId: bigint) => ({ storeId, status: 'ACTIVE' }),
      listStoreRentals: async () => ({
        items: [],
        pagination: { page: 1, pageSize: 20, total: 0, totalPages: 1 },
      }),
    };
    const svc = new RentalsService(mockRepo);
    await assert.rejects(
      () => svc.listStoreRentals('12', { role: 'STORE_OWNER', userId: '900', storeId: '99' }, {}),
      (err: any) => err instanceof ForbiddenException,
    );
    const ok = await svc.listStoreRentals('12', { role: 'STORE_OWNER', userId: '501', storeId: '12' }, {});
    assert.equal(ok.pagination.total, 0);
    console.log('✓ GET /stores/:storeId/rentals enforces strict BOLA store isolation');
  }

  // 3. StoreCashService.collectCash emits RENTAL_CASH_COLLECTED + RENTAL_HANDOVER_COMPLETED (when IMMEDIATE)
  {
    const storeWs: any[] = [];
    const custWs: any[] = [];
    const notifs: any[] = [];

    const mockCashRepo: any = {
      collect: async () => ({
        idempotent: false,
        receipt: {
          id: BigInt(700),
          chargeId: BigInt(999),
          voucherId: BigInt(55),
          collectingStoreId: BigInt(12),
          amount: 215_000,
          createdAt: new Date(),
        },
        context: { customerUserId: '770', collectingStoreId: '12', affectedButtonIds: ['1'] },
      }),
    };
    const mockEvents: any = {
      emitToStore: (storeId: string, event: string, payload: any) => storeWs.push({ storeId, event, payload }),
      emitToCustomer: (customerId: string, event: string, payload: any) => custWs.push({ customerId, event, payload }),
    };
    const mockNotif: any = {
      dispatchRentalEventNotification: async (args: any) => notifs.push(args),
    };
    const mockPrisma: any = {
      buttonRental: {
        findUnique: async () => ({
          rentalId: BigInt(88),
          rentalCode: 'RNT-CASH-01',
          customerId: BigInt(77),
          paymentMethod: 'CASH_STORE',
          status: 'ACTIVE',
          customer: { userId: BigInt(770) },
          fulfillmentStore: { ownerUserId: BigInt(501) },
        }),
      },
    };

    const cashSvc = new StoreCashService(mockCashRepo, undefined, mockEvents, mockNotif, mockPrisma);
    const out = await cashSvc.collectCash('12', '88', { chargeId: '999', voucherToken: 'tok', handover: 'IMMEDIATE' } as any, { userId: '501', role: 'STORE_OWNER' });
    assert.equal(out.success, true);
    assert.deepEqual(storeWs.map((e) => e.event), ['RENTAL_CASH_COLLECTED', 'RENTAL_HANDOVER_COMPLETED']);
    assert.deepEqual(custWs.map((e) => e.event), ['RENTAL_CASH_COLLECTED', 'RENTAL_HANDOVER_COMPLETED']);
    assert.equal(notifs.length, 2);
    console.log('✓ StoreCashService.collectCash emits RENTAL_CASH_COLLECTED + RENTAL_HANDOVER_COMPLETED to store & customer');
  }

  console.log('All rental-store-pickup-and-sync tests passed!');
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
