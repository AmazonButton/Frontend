import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import type { CustomerRentalContract } from '../../services/rentals.service';
import { cancelledRentalRefundState } from '../../services/store-rental-refund-display';

const money = (value: unknown) => value != null && Number.isFinite(Number(value)) ? Number(value).toLocaleString('vi-VN') + ' ₫' : 'Chưa có dữ liệu';
const date = (value?: string) => value && Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleDateString('vi-VN') : 'Chưa có dữ liệu';

export const StoreRentalContractDialog: React.FC<{
  contract: CustomerRentalContract;
  onClose: () => void;
  onRefundDeposit?: (contract: CustomerRentalContract) => void;
}> = ({ contract, onClose, onRefundDeposit }) => {
  const dialog = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const previousFocus = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialog.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); close.current(); }
      if (event.key !== 'Tab') return;
      const targets = dialog.current?.querySelectorAll<HTMLElement>('button:not([disabled]), [href], [tabindex="0"]');
      if (!targets?.length) return;
      const first = targets[0], last = targets[targets.length - 1];
      if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog.current)) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && (document.activeElement === last || document.activeElement === dialog.current)) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => { document.body.style.overflow = previousOverflow; document.removeEventListener('keydown', onKeyDown); previousFocus?.focus(); };
  }, []);
  const refund = cancelledRentalRefundState(contract);
  const statusUpper = String(contract.status || '').toUpperCase();
  const status = ({ PENDING_PAYMENT: 'Chờ thanh toán', PENDING_HANDOVER: 'Chờ nhận nút', PAID_PENDING_HANDOVER: 'Đã thanh toán · Chờ nhận nút', PAID: 'Đã thanh toán', ACTIVE: 'Đang sử dụng', CANCELLED: 'Đã hủy', EXPIRED: 'Hết hạn', OVERDUE: 'Quá hạn', TERMINATED: 'Đã kết thúc' } as Record<string, string>)[statusUpper] || 'Đang cập nhật';
  const payment = ({ PAID: 'Đã thanh toán', PENDING: 'Chờ thanh toán', UNPAID: 'Chưa thanh toán', REFUNDED: 'Đã hoàn tiền', CANCELLED: 'Đã hủy khoản thu' } as Record<string, string>)[String(contract.paymentStatus || contract.chargeStatus || '').toUpperCase()] || 'Chưa có xác nhận thanh toán';
  return createPortal(
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm" onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
      <div ref={dialog} role="dialog" aria-modal="true" aria-labelledby="store-rental-detail-title" tabIndex={-1} className="flex max-h-[94vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white text-zinc-900 shadow-xl outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100">
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-zinc-100 bg-slate-50/70 p-5 dark:border-zinc-800 dark:bg-zinc-800/40">
          <div className="min-w-0"><p className="mb-1 text-xs font-medium text-zinc-500">Chi tiết hợp đồng thuê nút</p><h2 id="store-rental-detail-title" className="break-words text-lg font-bold tracking-tight">#{contract.rentalCode || contract.rentalId}</h2><span className={`mt-2 inline-flex rounded-full border px-2.5 py-1 text-xs font-medium ${statusUpper === 'ACTIVE' ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300' : statusUpper === 'CANCELLED' ? 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300' : 'border-zinc-200 bg-white dark:border-zinc-700 dark:bg-zinc-900'}`}>{status}</span></div>
          <button type="button" onClick={onClose} aria-label="Đóng chi tiết hợp đồng" className="min-h-10 shrink-0 rounded-xl border border-zinc-200 px-3 text-xs font-semibold transition hover:bg-slate-100 dark:border-zinc-700 dark:hover:bg-zinc-800">Đóng</button>
        </div>
        <div className="min-h-0 space-y-4 overflow-y-auto p-5 sm:p-6">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <section aria-label="Thông tin khách hàng" className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900/60">
            <h3 className="mb-3 text-xs font-bold uppercase tracking-wide text-zinc-500">Khách hàng</h3>
            <dl className="space-y-3 text-sm">
              <div className="rounded-lg bg-slate-50/80 p-3 dark:bg-zinc-800/40">
                <dt className="text-xs text-zinc-500">Khách hàng</dt>
                <dd className="mt-1 font-medium">{contract.recipientName || 'Chưa có dữ liệu'}</dd>
                <dd className="mt-0.5 text-xs text-zinc-600 dark:text-zinc-300 tabular-nums">{contract.recipientPhone || 'Chưa có số điện thoại'}</dd>
              </div>
              <div className="rounded-lg bg-slate-50/80 p-3 dark:bg-zinc-800/40">
                <dt className="text-xs text-zinc-500">Địa chỉ</dt>
                <dd className="mt-1 break-words text-xs leading-relaxed">{contract.deliveryAddress || (contract as any).customerAddress || (contract as any).address?.fullAddress || 'Chưa có dữ liệu'}</dd>
              </div>
            </dl>
          </section>
          <section aria-label="Thông tin gói thuê" className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900/60">
            <h3 className="mb-3 text-xs font-bold uppercase tracking-wide text-zinc-500">Gói thuê &amp; thiết bị</h3>
            <dl className="grid grid-cols-2 gap-3 text-sm">
              <div className="col-span-2 rounded-lg bg-slate-50/80 p-3 dark:bg-zinc-800/40">
                <dt className="text-xs text-zinc-500">Gói thuê</dt>
                <dd className="mt-1 font-semibold">{contract.package?.packageName || contract.package?.name || 'Gói thuê nút'}</dd>
              </div>
              <div className="rounded-lg bg-slate-50/80 p-3 dark:bg-zinc-800/40">
                <dt className="text-xs text-zinc-500">Số lượng nút</dt>
                <dd className="mt-1 font-medium">{contract.package?.buttonQuantity ?? (contract as any).buttonQuantity ?? '—'} nút</dd>
              </div>
              <div className="rounded-lg bg-slate-50/80 p-3 dark:bg-zinc-800/40">
                <dt className="text-xs text-zinc-500">Ngày bắt đầu</dt>
                <dd className="mt-1 text-xs font-medium">{date(contract.startDate)} · Dùng đến khi trả nút</dd>
              </div>
              {contract.note && (
                <div className="col-span-2 rounded-lg bg-slate-50/80 p-3 dark:bg-zinc-800/40">
                  <dt className="text-xs text-zinc-500">Ghi chú</dt>
                  <dd className="mt-1 break-words text-xs">{contract.note}</dd>
                </div>
              )}
            </dl>
          </section>
        </div>
        <section aria-label="Thông tin thanh toán" className="rounded-xl border border-zinc-200 bg-slate-50/90 p-4 dark:border-zinc-800 dark:bg-zinc-800/40">
          <h3 className="mb-3 text-xs font-bold uppercase tracking-wide text-zinc-500">Thanh toán</h3>
          <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
            <div className="rounded-lg border border-zinc-200/70 bg-white p-3 dark:border-zinc-700/60 dark:bg-zinc-900">
              <dt className="text-xs text-zinc-500">Hình thức thanh toán</dt>
              <dd className="mt-1 font-medium">{contract.paymentMethod === 'PAYOS' ? 'Chuyển khoản' : contract.paymentMethod === 'CASH_STORE' ? 'Tiền mặt tại cửa hàng' : 'Chưa có dữ liệu'}</dd>
            </div>
            <div className="rounded-lg border border-zinc-200/70 bg-white p-3 dark:border-zinc-700/60 dark:bg-zinc-900">
              <dt className="text-xs text-zinc-500">Trạng thái thanh toán</dt>
              <dd className="mt-1 font-semibold">{payment}</dd>
            </div>
            <div className="rounded-lg border border-zinc-200/70 bg-white p-3 dark:border-zinc-700/60 dark:bg-zinc-900">
              <dt className="text-xs text-zinc-500">Tiền thuê</dt>
              <dd className="mt-1 font-medium tabular-nums">{money(contract.rentFeeAmount ?? contract.totalRentAmount)}</dd>
            </div>
            <div className="rounded-lg border border-zinc-200/70 bg-white p-3 dark:border-zinc-700/60 dark:bg-zinc-900">
              <dt className="text-xs text-zinc-500">Tiền cọc</dt>
              <dd className="mt-1 font-semibold tabular-nums">{money(contract.depositAmount)}</dd>
            </div>
            <div className="col-span-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-sky-200/80 bg-sky-50/70 px-4 py-3 sm:col-span-4 dark:border-sky-900 dark:bg-sky-950/30">
              <dt className="font-semibold text-zinc-800 dark:text-zinc-200">Tổng tiền theo hợp đồng</dt>
              <dd className="text-lg font-bold tabular-nums text-[#287DA8] dark:text-sky-300">{money(contract.totalPayableAmount)}</dd>
            </div>
          </dl>
        </section>
        {refund && (() => {
          const refundsList = Array.isArray(contract.refunds) ? contract.refunds : [];
          const pendingRefund: any =
            refundsList.find((r: any) => ['PENDING_PAYOUT', 'PROCESSING_PAYOUT', 'PENDING_RECONCILIATION'].includes(String(r?.status || '').toUpperCase())) ||
            refundsList[0] ||
            (contract as any).refund;
          const payoutError = String(pendingRefund?.payoutError || pendingRefund?.failureReason || '').trim();
          const refundCode = String(pendingRefund?.refundCode || '').trim();
          return (
            <section aria-label="Hoàn tiền thuê nút đã hủy" className="mt-5 space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
              <h3 className="font-semibold">Hoàn tiền thuê nút đã hủy</h3>
              {refund === 'refunded' ? <p>Hệ thống ghi nhận khoản thanh toán đã được hoàn tiền.</p> : refund === 'pending' ? (
                <div className="space-y-1.5">
                  <p>Lệnh hoàn cọc đang được xử lý. Hệ thống sẽ cập nhật khi có xác nhận chi trả; không cần gửi lại lệnh hoàn tiền.</p>
                  {(refundCode || payoutError) && (
                    <div className="rounded-lg border border-amber-300/70 bg-white/80 px-3 py-2 text-xs text-amber-950 dark:border-amber-800 dark:bg-zinc-900/70 dark:text-amber-100 space-y-1">
                      {refundCode && <p>Mã phiếu hoàn: <strong className="font-mono">{refundCode}</strong></p>}
                      {payoutError && <p>Lý do đối soát: <strong className="break-words">{payoutError}</strong></p>}
                    </div>
                  )}
                </div>
              ) : refund === 'paid' ? (
                <>
                  <p>
                    {contract.paymentMethod === 'CASH_STORE'
                      ? 'Khách đã thanh toán tiền cọc tại cửa hàng và hợp đồng đã hủy. Chủ cửa hàng thực hiện hoàn tiền mặt cho khách.'
                      : 'Khách đã thanh toán chuyển khoản PayOS trực tiếp với Hệ thống và hợp đồng đã hủy trước khi nhận nút. Hệ thống / Admin sẽ đối soát chi hoàn cọc qua PayOS Payout; cửa hàng không hoàn tiền mặt tại quầy.'}
                  </p>
                  {contract.paymentMethod === 'CASH_STORE' && onRefundDeposit ? (
                    <div className="pt-1">
                      <button
                        type="button"
                        onClick={() => { onClose(); onRefundDeposit(contract); }}
                        className="min-h-9 rounded-xl bg-amber-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-amber-700"
                      >
                        Hoàn tiền cọc cho khách
                      </button>
                    </div>
                  ) : contract.paymentMethod === 'CASH_STORE' ? (
                    <p>Chưa có dữ liệu khoản hoàn và điều kiện chi trả cho hợp đồng này. Chưa thể chi trả hoàn tiền tại đây.</p>
                  ) : null}
                </>
              ) : <p>Chưa có xác nhận khách đã thanh toán tiền cọc thành công. Chủ cửa hàng cần đối soát giao dịch trước khi xử lý hoàn tiền.</p>}
            </section>
          );
        })()}
        </div>
      </div>
    </div>, document.body,
  );
};
