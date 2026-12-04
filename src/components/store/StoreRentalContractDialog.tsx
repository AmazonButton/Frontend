import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import type { CustomerRentalContract } from '../../services/rentals.service';
import { cancelledTransferState } from '../../services/store-rental-refund-display';

const money = (value: unknown) => value != null && Number.isFinite(Number(value)) ? Number(value).toLocaleString('vi-VN') + ' ₫' : 'Chưa có dữ liệu';
const date = (value?: string) => value && Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleDateString('vi-VN') : 'Chưa có dữ liệu';

export const StoreRentalContractDialog: React.FC<{
  contract: CustomerRentalContract;
  onClose: () => void;
}> = ({ contract, onClose }) => {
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
  const refund = cancelledTransferState(contract);
  const status = ({ PENDING_PAYMENT: 'Chờ thanh toán', PENDING_HANDOVER: 'Chờ nhận nút', PAID_PENDING_HANDOVER: 'Đã thanh toán · Chờ nhận nút', PAID: 'Đã thanh toán', ACTIVE: 'Đang sử dụng', CANCELLED: 'Đã hủy', EXPIRED: 'Hết hạn', OVERDUE: 'Quá hạn', TERMINATED: 'Đã kết thúc' } as Record<string, string>)[String(contract.status).toUpperCase()] || 'Đang cập nhật';
  const payment = ({ PAID: 'Đã thanh toán', PENDING: 'Chờ thanh toán', UNPAID: 'Chưa thanh toán', REFUNDED: 'Đã hoàn tiền', CANCELLED: 'Đã hủy khoản thu' } as Record<string, string>)[String(contract.paymentStatus || contract.chargeStatus || '').toUpperCase()] || 'Chưa có xác nhận thanh toán';
  return createPortal(
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm" onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
      <div ref={dialog} role="dialog" aria-modal="true" aria-labelledby="store-rental-detail-title" tabIndex={-1} className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white text-zinc-900 shadow-xl outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100">
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-zinc-100 bg-slate-50/70 p-5 dark:border-zinc-800 dark:bg-zinc-800/40">
          <div className="min-w-0"><p className="mb-1 text-xs font-medium text-zinc-500">Chi tiết hợp đồng thuê nút</p><h2 id="store-rental-detail-title" className="break-words text-lg font-bold tracking-tight">#{contract.rentalCode || contract.rentalId}</h2><span className="mt-2 inline-flex rounded-full border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium dark:border-zinc-700 dark:bg-zinc-900">{status}</span></div>
          <button type="button" onClick={onClose} aria-label="Đóng chi tiết hợp đồng" className="min-h-10 shrink-0 rounded-xl border border-zinc-200 px-3 text-xs font-semibold transition hover:bg-slate-100 dark:border-zinc-700 dark:hover:bg-zinc-800">Đóng</button>
        </div>
        <div className="min-h-0 space-y-5 overflow-y-auto p-5 sm:p-6">
        <section aria-label="Thông tin khách hàng"><h3 className="mb-3 text-sm font-semibold">Khách hàng</h3><dl className="grid gap-4 text-sm sm:grid-cols-2">
          <div><dt className="text-zinc-500">Khách hàng</dt><dd className="mt-1">{contract.recipientName || 'Chưa có dữ liệu'}<br />{contract.recipientPhone || 'Chưa có số điện thoại'}</dd></div>
          <div><dt className="text-zinc-500">Địa chỉ</dt><dd className="mt-1 break-words">{contract.deliveryAddress || 'Chưa có dữ liệu'}</dd></div>
        </dl></section>
        <section aria-label="Thông tin gói thuê" className="border-t border-zinc-100 pt-5 dark:border-zinc-800"><h3 className="mb-3 text-sm font-semibold">Gói thuê &amp; thời hạn</h3><dl className="grid gap-4 text-sm sm:grid-cols-2">
          <div className="sm:col-span-2"><dt className="text-zinc-500">Gói thuê</dt><dd className="mt-1 font-medium">{contract.package?.packageName || contract.package?.name || 'Gói thuê nút'}</dd></div>
          <div><dt className="text-zinc-500">Thời gian thuê</dt><dd className="mt-1">{contract.monthsRented} tháng · {contract.package?.buttonQuantity ?? '—'} nút</dd></div>
          <div><dt className="text-zinc-500">Ngày bắt đầu / kết thúc</dt><dd className="mt-1">{date(contract.startDate)} / {date(contract.endDate)}</dd></div>
          {contract.note && <div className="sm:col-span-2"><dt className="text-zinc-500">Ghi chú</dt><dd className="mt-1 break-words">{contract.note}</dd></div>}
        </dl></section>
        <section aria-label="Thông tin thanh toán" className="rounded-xl border border-zinc-100 bg-slate-50 p-4 dark:border-zinc-800 dark:bg-zinc-800/40"><h3 className="mb-3 text-sm font-semibold">Thanh toán</h3><dl className="grid gap-4 text-sm sm:grid-cols-2">
          <div><dt className="text-zinc-500">Hình thức thanh toán</dt><dd className="mt-1">{contract.paymentMethod === 'PAYOS' ? 'Chuyển khoản' : contract.paymentMethod === 'CASH_STORE' ? 'Tiền mặt tại cửa hàng' : 'Chưa có dữ liệu'}</dd></div>
          <div><dt className="text-zinc-500">Trạng thái thanh toán</dt><dd className="mt-1 font-semibold">{payment}</dd></div>
          <div><dt className="text-zinc-500">Tiền thuê</dt><dd className="mt-1 tabular-nums">{money(contract.rentFeeAmount ?? contract.totalRentAmount)}</dd></div>
          <div><dt className="text-zinc-500">Tiền cọc</dt><dd className="mt-1 tabular-nums">{money(contract.depositAmount)}</dd></div>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-200 pt-3 sm:col-span-2 dark:border-zinc-700"><dt className="font-medium">Tổng tiền theo hợp đồng</dt><dd className="text-lg font-bold tabular-nums text-[#287DA8] dark:text-sky-300">{money(contract.totalPayableAmount)}</dd></div>
        </dl></section>
        {refund && <section aria-label="Hoàn tiền thuê nút đã hủy" className="mt-5 space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
          <h3 className="font-semibold">Hoàn tiền thuê nút đã hủy</h3>
          {refund === 'refunded' ? <p>Hệ thống ghi nhận khoản thanh toán đã được hoàn tiền.</p> : refund === 'paid' ? <><p>Khách đã thanh toán chuyển khoản và hợp đồng đã hủy. Chủ cửa hàng thực hiện hoàn tiền cho khách.</p><p>Chưa có dữ liệu khoản hoàn và điều kiện chi trả cho hợp đồng này. Chưa thể chi trả hoàn tiền tại đây.</p></> : <p>Chưa có xác nhận khách đã chuyển khoản thành công. Chủ cửa hàng cần đối soát giao dịch trước khi xử lý hoàn tiền.</p>}
        </section>}
        </div>
      </div>
    </div>, document.body,
  );
};
