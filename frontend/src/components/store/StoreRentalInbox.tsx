import React, { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../services/api';
import { rentalStorePage } from '../../services/rental-store-sync';
import { useDashboardRefresh } from '../../hooks/useDashboardRefresh';
import type { CustomerRentalContract } from '../../services/rentals.service';
import { StoreRentalContractDialog } from './StoreRentalContractDialog';
import { cancelledRentalRefundState } from '../../services/store-rental-refund-display';

const money = (value: unknown) => value != null && Number.isFinite(Number(value)) ? Number(value).toLocaleString('vi-VN') + ' ₫' : '—';
export const StoreRentalInbox: React.FC<{ storeId: string; refreshKey?: number; initialSelectedId?: string; onActivateContract?: (contract: CustomerRentalContract) => void; onRefundDeposit?: (contract: CustomerRentalContract) => void }> = ({ storeId, refreshKey = 0, initialSelectedId = '', onActivateContract, onRefundDeposit }) => {
  const [rows, setRows] = useState<CustomerRentalContract[]>([]);
  const [page, setPage] = useState(1);
  const [method, setMethod] = useState('');
  const [total, setTotal] = useState(0);
  const [pages, setPages] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const selectedContract = rows.find(row => String(row.rentalId) === selectedId);
  const handledInitialId = useRef('');
  useEffect(() => {
    const target = String(initialSelectedId || '').trim();
    if (!target || handledInitialId.current === target) return;
    const matched = rows.find(row => String(row.rentalId) === target || String(row.rentalCode || '') === target);
    if (matched) {
      handledInitialId.current = target;
      setSelectedId(String(matched.rentalId));
    }
  }, [initialSelectedId, rows]);
  const sequence = useRef(0);
  const load = useCallback(async (silent = false) => {
    const request = ++sequence.current;
    if (!silent) setLoading(true);
    try {
      const response = await api.get(`/stores/${encodeURIComponent(storeId)}/rentals`, { params: { page, pageSize: 20, ...(method ? { paymentMethod: method } : {}) } });
      const result = rentalStorePage(response.data, storeId);
      if (request !== sequence.current) return;
      if (page > Math.max(1, result.totalPages)) { setPage(Math.max(1, result.totalPages)); return; }
      setRows(result.items); setTotal(result.total); setPages(Math.max(1, result.totalPages)); setError('');
    } catch { if (request === sequence.current) setError('Chưa tải được hợp đồng của cửa hàng. Vui lòng thử lại.'); }
    finally { if (request === sequence.current) setLoading(false); }
  }, [storeId, page, method]);
  useEffect(() => { void load(); return () => { sequence.current++; }; }, [load, refreshKey]);
  useDashboardRefresh(() => load(true), `store-rental-inbox:${storeId}:${page}:${method}`);
  const paidPendingPickupCount = rows.filter(r => r.paymentStatus === 'PAID' && r.status === 'PENDING_HANDOVER').length;
  return <section className="overflow-hidden rounded-2xl border border-zinc-200 bg-white dark:border-zinc-700 dark:bg-zinc-900">
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-100 p-4 dark:border-zinc-800">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-semibold">Hợp đồng thuê nút <span className="ml-1 rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-500 dark:bg-zinc-800 dark:text-zinc-400">{total}</span></h2>
        {paidPendingPickupCount > 0 && (
          <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">
            {paidPendingPickupCount} chờ nhận nút trên trang này
          </span>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <label htmlFor="store-rental-payment-method-filter" className="sr-only">Lọc hình thức thanh toán thuê nút</label>
        <select id="store-rental-payment-method-filter" name="paymentMethodFilter" aria-label="Lọc hình thức thanh toán thuê nút" value={method} onChange={e => { setMethod(e.target.value); setPage(1); }} className="min-h-10 rounded-xl border border-zinc-200 bg-white px-3 text-sm text-slate-900 outline-none focus:ring-2 focus:ring-[#287DA8] dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"><option value="" className="bg-white text-slate-900 dark:bg-zinc-900 dark:text-zinc-100">Tất cả hình thức</option><option value="CASH_STORE" className="bg-white text-slate-900 dark:bg-zinc-900 dark:text-zinc-100">Tiền mặt tại quầy</option><option value="PAYOS" className="bg-white text-slate-900 dark:bg-zinc-900 dark:text-zinc-100">Chuyển khoản</option></select>
        <button type="button" disabled={loading} onClick={() => void load()} className="min-h-10 rounded-xl border border-zinc-200 px-3 py-2 text-sm font-medium transition hover:bg-slate-50 disabled:opacity-50 dark:border-zinc-700 dark:hover:bg-zinc-800">{loading ? 'Đang tải…' : 'Tải lại'}</button>
      </div>
    </div>
    {error && <p role="alert" className="m-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{error}</p>}
    <div className="overflow-x-auto"><table className="store-rental-inbox-table block w-full text-left text-sm lg:table">
      <caption className="sr-only">Danh sách hợp đồng thuê nút tại cửa hàng. Chọn Xem hợp đồng để mở chi tiết.</caption>
      <thead className="hidden bg-slate-50 text-xs text-slate-500 dark:bg-zinc-800/60 dark:text-zinc-400 lg:table-header-group"><tr>{['Hợp đồng / Gói thuê', 'Khách hàng', 'Thanh toán', 'Trạng thái', ''].map((label, index) => <th scope="col" key={index} className="px-5 py-3 font-medium">{label || <span className="sr-only">Thao tác</span>}</th>)}</tr></thead>
      <tbody className="block lg:table-row-group">{rows.map(row => <tr key={String(row.rentalId)} className="grid grid-cols-2 gap-x-3 border-t border-zinc-100 p-4 align-middle transition-colors hover:bg-slate-50/60 dark:border-zinc-800 dark:hover:bg-zinc-800/30 lg:table-row lg:p-0">
        <td className="col-span-2 block pb-3 lg:table-cell lg:px-5 lg:py-4"><p className="break-words font-semibold tracking-tight">#{row.rentalCode}</p><p className="mt-1 text-xs text-zinc-500">{row.package?.packageName || 'Gói thuê nút'} · {row.package?.buttonQuantity ?? (row as any).buttonQuantity ?? '—'} nút</p></td>
        <td className="block py-2 lg:table-cell lg:px-5 lg:py-4"><p className="font-medium">{row.recipientName || 'Chưa có tên người nhận'}</p><p className="mt-1 text-xs text-zinc-500">{row.recipientPhone || 'Chưa có số điện thoại'}</p></td>
        <td className="block py-2 text-right lg:table-cell lg:px-5 lg:py-4 lg:text-left"><p className="whitespace-nowrap font-semibold tabular-nums">{money(row.totalPayableAmount)}</p><p className="mt-1 text-xs text-zinc-500">{row.paymentMethod === 'CASH_STORE' ? 'Tiền mặt tại quầy' : row.paymentMethod === 'PAYOS' ? 'Chuyển khoản' : 'Chưa có hình thức'}</p></td>
        <td className="col-span-2 block py-2 lg:table-cell lg:px-5 lg:py-4">
          <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${
            row.status === 'CANCELLED'
              ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/40 dark:text-rose-300'
              : row.status === 'ACTIVE' || (row.paymentStatus === 'PAID' && row.status === 'PENDING_HANDOVER')
                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                : 'bg-slate-100 text-slate-700 dark:bg-zinc-800 dark:text-zinc-200'
          }`}>
            {row.paymentStatus === 'PAID' && row.status === 'PENDING_HANDOVER' ? 'Đã thanh toán, chờ nhận nút' : ({ PENDING_PAYMENT: row.paymentMethod === 'CASH_STORE' ? 'Chờ khách đến trả tiền mặt' : 'Chờ chuyển khoản', PENDING_HANDOVER: 'Chờ nhận nút', PAID: 'Đã thanh toán', ACTIVE: 'Đang sử dụng', CANCELLED: 'Đã hủy', EXPIRED: 'Hết hạn', TERMINATED: 'Đã kết thúc' } as Record<string, string>)[row.status] || 'Đang cập nhật'}
          </span>
          {cancelledRentalRefundState(row) === 'paid' && <p className="mt-2 max-w-48 text-xs font-semibold text-amber-700 dark:text-amber-300">Đã thu cọc · Cần đối soát hoàn tiền</p>}
          {cancelledRentalRefundState(row) === 'refunded' && <p className="mt-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300">Đã hoàn tiền</p>}
          {cancelledRentalRefundState(row) === 'pending' && <p className="mt-2 text-xs font-semibold text-sky-700 dark:text-sky-300">Đang xử lý hoàn cọc</p>}
          {cancelledRentalRefundState(row) === 'unconfirmed' && <p className="mt-2 max-w-48 text-xs text-zinc-500">Chưa có xác nhận thu cọc thành công</p>}
        </td>
        <td className="col-span-2 block pt-3 lg:table-cell lg:px-5 lg:py-4 lg:text-right">
          <div className="flex flex-wrap justify-end gap-2">
            {onActivateContract && ['PAID', 'PENDING_HANDOVER', 'PAID_PENDING_HANDOVER'].includes(String(row.status || '').toUpperCase()) && (
              <button type="button" onClick={() => onActivateContract(row)} className="min-h-10 whitespace-nowrap rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-emerald-700">Gắn nút &amp; Kích hoạt</button>
            )}
            <button type="button" aria-label={`Xem hợp đồng ${row.rentalCode || row.rentalId}`} onClick={() => setSelectedId(String(row.rentalId))} className="min-h-10 w-full whitespace-nowrap rounded-xl border border-[#287DA8]/20 bg-[#287DA8]/5 px-4 py-2 text-xs font-semibold text-[#287DA8] transition hover:border-[#287DA8] hover:bg-[#287DA8] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#287DA8] focus-visible:ring-offset-2 dark:bg-sky-950/30 dark:text-sky-300 lg:w-auto">Xem hợp đồng</button>
          </div>
        </td>
      </tr>)}{!rows.length && <tr><td colSpan={5} className="p-6 text-center text-zinc-500">{loading ? 'Đang tải hợp đồng…' : error ? 'Chưa xác nhận được danh sách.' : 'Chưa có hợp đồng phù hợp.'}</td></tr>}</tbody>
    </table></div>
    <div className="flex items-center justify-between gap-3 border-t border-zinc-100 p-4 text-xs dark:border-zinc-800"><span>{total} hợp đồng · Trang {page}/{pages}</span><div className="flex gap-2"><button type="button" disabled={loading || page <= 1} onClick={() => setPage(page - 1)} className="rounded-lg border p-2 disabled:opacity-40">Trước</button><button type="button" disabled={loading || page >= pages} onClick={() => setPage(page + 1)} className="rounded-lg border p-2 disabled:opacity-40">Sau</button></div></div>
    {selectedContract && <StoreRentalContractDialog key={selectedId} contract={selectedContract} onRefundDeposit={onRefundDeposit} onClose={() => setSelectedId('')} />}
  </section>;
};
