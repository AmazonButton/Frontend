export const TOPUP_MIN = 10_000;
export const TOPUP_MAX = 50_000_000;
export function validTopupAmount(amount: number) {
  return Number.isSafeInteger(amount) && amount >= TOPUP_MIN && amount <= TOPUP_MAX;
}
export function suggestedTopup(total: number, balance: number) {
  return Math.min(TOPUP_MAX, Math.max(TOPUP_MIN, Math.ceil(total - balance)));
}
export function codDebtMessage(balance: number) {
  if (balance <= -100_000) return 'Cửa hàng đang bị tạm khóa nhận đơn COD mới, vui lòng nạp bù ví';
  if (balance <= -80_000) return 'Đang nợ hoa hồng COD. Sắp chạm hạn mức khóa COD (-100.000đ), vui lòng nạp bù ví.';
  if (balance < 0) return 'Đang nợ hoa hồng COD';
  return '';
}
export function walletTransactionLabel(type: string) {
  if (type === 'COD_COMMISSION_DEBIT') return 'Khấu trừ hoa hồng đơn COD';
  if (type === 'WALLET_TOPUP') return 'Nạp tiền vào ví qua PayOS';
  if (type === 'RENTAL_CASH_COLLECTION_OFFSET') return 'Cấn trừ ví thu tiền cọc thuê nút tại quầy';
  if (type === 'STORE_RENTAL_DEPOSIT_REFUND') return 'Hoàn tiền cọc thuê nút cho khách hàng';
  return '';
}
