import React, { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../services/api';
import { rentalStorePage } from '../../services/rental-store-sync';
import { useDashboardRefresh } from '../../hooks/useDashboardRefresh';
import type { CustomerRentalContract } from '../../services/rentals.service';

const money = (value: unknown) => Number.isFinite(Number(value)) ? Number(value).toLocaleString('vi-VN') + ' ₫' : '—';
export const StoreRentalInbox: React.FC<{ storeId: string; onSelect: (row: CustomerRentalContract) => void }> = ({ storeId, onSelect }) => {
  const [rows, setRows] = useState<CustomerRentalContract[]>([]);
  const [page, setPage] = useState(1);
  const [method, setMethod] = useState('');
  const [total, setTotal] = useState(0);
  const [pages, setPages] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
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
  useEffect(() => { void load(); return () => { sequence.current++; }; }, [load]);
  useDashboardRefresh(() => load(true), `store-rental-inbox:${storeId}:${page}:${method}`);
  return <section className="overflow-hidden rounded-2xl border border-zinc-200 bg-white dark:border-zinc-700 dark:bg-zinc-900">
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-100 p-4 dark:border-zinc-800">
      <h2 className="font-semibold">Hợp đồng thuê nút tại cửa hàng ({total})</h2>
      <div className="flex flex-wrap gap-2">
        <select name="storerentalinbox-loc-hinh-thuc-thanh-toan-thu-1" aria-label="Lọc hình thức thanh toán thuê nút" value={method} onChange={e => { setMethod(e.target.value); setPage(1); }} className="rounded-lg border border-zinc-200 bg-transparent p-2 text-sm"><option value="">Tất cả hình thức</option><option value="CASH_STORE">Trả tiền mặt tại quầy</option><option value="PAYOS">Chuyển khoản</option></select>
        <button type="button" disabled={loading} onClick={() => void load()} className="rounded-lg border border-zinc-200 px-3 py-2 text-sm disabled:opacity-50">{loading ? 'Đang tải…' : 'Tải lại'}</button>
      </div>
    </div>
    {error && <p role="alert" className="m-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{error}</p>}
    <div className="overflow-x-auto"><table className="w-full min-w-[850px] text-left text-sm">
      <thead className="bg-slate-50 text-xs text-slate-600 dark:bg-zinc-800 dark:text-zinc-300"><tr>{['Hợp đồng / Gói thuê', 'Khách hàng', 'Thanh toán', 'Trạng thái', 'Chi tiết'].map(label => <th key={label} className="p-4">{label}</th>)}</tr></thead>
      <tbody>{rows.map(row => <tr key={String(row.rentalId)} className="border-t border-zinc-100 align-top dark:border-zinc-800">
        <td className="p-4"><p className="font-semibold">#{row.rentalCode}</p><p className="mt-1">{row.package?.packageName || 'Gói thuê nút'}</p><p className="mt-1 text-xs text-zinc-500">{row.monthsRented} tháng · {row.package?.buttonQuantity ?? (row as any).buttonQuantity ?? '—'} nút</p></td>
        <td className="max-w-xs space-y-1 p-4"><p className="font-semibold">{row.recipientName || 'Chưa có tên người nhận'}</p><p>{row.recipientPhone || 'Chưa có số điện thoại'}</p><p className="break-words text-xs text-zinc-500">{row.deliveryAddress || 'Chưa có địa chỉ'}</p>{row.note && <p className="break-words text-xs">Ghi chú: {row.note}</p>}</td>
        <td className="space-y-1 p-4"><p>{row.paymentMethod === 'CASH_STORE' ? 'Tiền mặt tại cửa hàng' : row.paymentMethod === 'PAYOS' ? 'Chuyển khoản' : 'Chưa có hình thức'}</p><p className="whitespace-nowrap font-semibold">{money(row.totalPayableAmount)}</p><p className="text-xs text-zinc-500">Tiền thuê: {money(row.rentFeeAmount)}</p><p className="text-xs text-zinc-500">Tiền cọc: {money(row.depositAmount)}</p></td>
        <td className="p-4">{row.paymentStatus === 'PAID' && row.status === 'PENDING_HANDOVER' ? 'Đã thanh toán, chờ nhận nút' : ({ PENDING_PAYMENT: row.paymentMethod === 'CASH_STORE' ? 'Chờ khách đến trả tiền mặt' : 'Chờ chuyển khoản', PENDING_HANDOVER: 'Chờ nhận nút', PAID: 'Đã thanh toán', ACTIVE: 'Đang sử dụng', CANCELLED: 'Đã hủy', EXPIRED: 'Hết hạn', TERMINATED: 'Đã kết thúc' } as Record<string, string>)[row.status] || 'Đang cập nhật'}</td>
        <td className="p-4"><button type="button" onClick={() => onSelect(row)} className="rounded-lg bg-[#287DA8] px-3 py-2 text-xs font-semibold text-white">Xem hợp đồng</button></td>
      </tr>)}{!rows.length && <tr><td colSpan={5} className="p-6 text-center text-zinc-500">{loading ? 'Đang tải hợp đồng…' : error ? 'Chưa xác nhận được danh sách.' : 'Chưa có hợp đồng phù hợp.'}</td></tr>}</tbody>
    </table></div>
    <div className="flex items-center justify-between gap-3 border-t border-zinc-100 p-4 text-xs dark:border-zinc-800"><span>{total} hợp đồng · Trang {page}/{pages}</span><div className="flex gap-2"><button type="button" disabled={loading || page <= 1} onClick={() => setPage(page - 1)} className="rounded-lg border p-2 disabled:opacity-40">Trước</button><button type="button" disabled={loading || page >= pages} onClick={() => setPage(page + 1)} className="rounded-lg border p-2 disabled:opacity-40">Sau</button></div></div>
  </section>;
};
