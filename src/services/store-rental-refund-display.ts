import type { CustomerRentalContract } from './rentals.service';

// Display only: an intended payment method is not proof that money was received.
export function cancelledTransferState(row: CustomerRentalContract): 'paid' | 'refunded' | 'unconfirmed' | null {
  if (String(row.status).toUpperCase() !== 'CANCELLED' || row.paymentMethod !== 'PAYOS') return null;
  const states = [row.paymentStatus, row.chargeStatus].map(value => String(value || '').toUpperCase());
  if (states.includes('REFUNDED')) return 'refunded';
  return states.includes('PAID') ? 'paid' : 'unconfirmed';
}
