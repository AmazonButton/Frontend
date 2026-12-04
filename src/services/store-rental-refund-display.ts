import type { CustomerRentalContract } from './rentals.service';

// Display only: an intended payment method is not proof that money was received.
export function cancelledRentalRefundState(row: CustomerRentalContract): 'paid' | 'pending' | 'refunded' | 'unconfirmed' | null {
  if (String(row.status).toUpperCase() !== 'CANCELLED') return null;
  const states = [row.paymentStatus, row.chargeStatus].map(value => String(value || '').toUpperCase());
  const refunds = row.refunds || [];
  const refundedAmount = refunds.filter(item => item.status === 'REFUNDED').reduce((sum, item) => sum + Number(item.amount || 0), 0);
  const deposit = Number(row.depositAmount);
  if (deposit > 0 && Math.max(refundedAmount, Number(row.depositBreakdown?.refundedAmount || 0)) >= deposit) return 'refunded';
  if (states.some(state => ['REFUND_PENDING', 'PENDING_PAYOUT', 'PROCESSING_PAYOUT'].includes(state))
    || refunds.some(item => ['PENDING_PAYOUT', 'PROCESSING_PAYOUT', 'PENDING_RECONCILIATION'].includes(item.status))) return 'pending';
  if (states.includes('REFUNDED')) return 'refunded';
  return states.includes('PAID') ? 'paid' : 'unconfirmed';
}

export function cancelledTransferState(row: CustomerRentalContract) {
  return row.paymentMethod === 'PAYOS' ? cancelledRentalRefundState(row) : null;
}
