import { api } from './api';
import type { PaymentRefundObligation } from './admin-payment-refunds';

export interface StoreRefund extends PaymentRefundObligation {
  storeId?: string | number;
  canPayout: boolean;
  blockedReasonMessage?: string;
  fundingSource: 'PLATFORM_ESCROW' | 'STORE_WALLET';
  requiredWalletFundingAmount?: number;
  shortfallAmount?: number;
  availableBalance?: number;
}
function body(response: any) {
  if (response.data?.success === false) throw new Error(response.data.message || 'Không thể tải hoàn tiền.');
  return response.data;
}
function detail(response: any, id: string): StoreRefund {
  const value = body(response)?.data;
  const item = value?.obligation ?? value;
  if (!item || String(item.obligationId) !== id) throw new Error('Phản hồi hoàn tiền không khớp yêu cầu. Vui lòng tải lại.');
  return item;
}
const base = '/store/payment-refunds/obligations';
export const storePaymentRefunds = {
  async list(page: number, status?: string) {
    const value = body(await api.get(base, { params: status ? { page, pageSize: 20, status } : { page, pageSize: 20 } }));
    if (!Array.isArray(value?.data)) throw new Error('Danh sách hoàn tiền chưa hợp lệ.');
    return { items: value.data as StoreRefund[], total: Number(value.pagination?.totalItems ?? value.pagination?.total ?? value.total ?? value.data.length) };
  },
  async get(id: string) { return detail(await api.get(`${base}/${encodeURIComponent(id)}`), id); },
  async payout(id: string, note: string, key: string) {
    return detail(await api.post(`${base}/${encodeURIComponent(id)}/payout`, { note }, { headers: { 'x-idempotency-key': key } }), id);
  },
  async sync(id: string) { return detail(await api.post(`${base}/${encodeURIComponent(id)}/sync`), id); },
  async getOrder(orderId: string | number) {
    const res = await api.get(`/orders/${encodeURIComponent(String(orderId))}`);
    return res.data?.data ?? res.data ?? null;
  },
};
export function refundStatus(status: string) {
  return ({ READY_FOR_PAYOUT: 'Sẵn sàng chi trả', PENDING_RECIPIENT_VERIFICATION: 'Chờ xử lý hoàn tiền', REFUNDED: 'Đã hoàn tiền', PROCESSING_PAYOUT: 'Đang xử lý, chờ PayOS xác nhận', PENDING_RECONCILIATION: 'Chờ PayOS đối soát', PENDING: 'Chờ xử lý', FAILED: 'Chi trả thất bại', REJECTED: 'Đã từ chối' } as Record<string, string>)[status] || status;
}
