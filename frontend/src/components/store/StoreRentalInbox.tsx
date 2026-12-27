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
  const [viewTab, setViewTab] = useState<'CONTRACTS' | 'BUTTON_HISTORY'>('CONTRACTS');
  const [historySearch, setHistorySearch] = useState('');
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

  const buttonHistoryRows = rows.flatMap((row) => {
    const btns = Array.isArray(row.buttons) ? row.buttons : [];
    const returnsList = Array.isArray(row.returns) ? row.returns : [];
    return btns.map((b: any, idx: number) => {
      const btnId = String(b.buttonId || b.id || '');
      const matchedReturn = returnsList.find((rt) => String(rt.buttonId) === btnId);
      const code = String(b.deviceId || b.buttonCode || b.code || `#${btnId || idx + 1}`);
      const name = String(b.buttonName || b.name || 'Nút bấm IoT');
      const handedAt = b.handedOverAt || b.assignedAt || row.startDate || row.createdAt;
      const returnedAt = matchedReturn?.receivedAt || matchedReturn?.inspectedAt || row.returnedAt || b.returnedAt;
      const stRaw = String(matchedReturn?.status || b.status || row.status || '').toUpperCase();
      return {
        key: `${row.rentalId}-${btnId || code}-${idx}`,
        buttonCode: code,
        buttonName: name,
        customerName: row.recipientName || (row as any).customer?.fullName || 'Khách hàng',
        customerPhone: row.recipientPhone || (row as any).customer?.phoneNumber || '—',
        rentalCode: row.rentalCode || `#${row.rentalId}`,
        rentalId: String(row.rentalId),
        handedAt,
        returnedAt,
        status: stRaw,
        contract: row,
      };
    });
  });
  const mergedHistoryRows = rows.flatMap((row) => {
    const btns = Array.isArray(row.buttons) ? row.buttons : [];
    const returnsList = Array.isArray(row.returns) ? row.returns : [];
    const byCode = new Map<string, any>();
    btns.forEach((b: any, idx: number) => {
      const btnId = String(b.buttonId || b.id || '');
      const matchedReturn = returnsList.find((rt) => String(rt.buttonId) === btnId);
      const code = String(b.deviceId || b.buttonCode || b.code || `#${btnId || idx + 1}`);
      const handedAt = b.handedOverAt || b.assignedAt || row.startDate || row.createdAt;
      const returnedAt = matchedReturn?.receivedAt || matchedReturn?.inspectedAt || row.returnedAt || b.returnedAt;
      const stRaw = String(matchedReturn?.status || b.status || row.status || '').toUpperCase();
      byCode.set(code, {
        key: `${row.rentalId}-${btnId || code}-${idx}`,
        buttonCode: code,
        buttonName: String(b.buttonName || b.name || 'Nút bấm IoT'),
        customerName: row.recipientName || (row as any).customer?.fullName || 'Khách hàng',
        customerPhone: row.recipientPhone || (row as any).customer?.phoneNumber || '—',
        rentalCode: row.rentalCode || `#${row.rentalId}`,
        rentalId: String(row.rentalId),
        handedAt,
        returnedAt,
        status: stRaw,
        contract: row,
      });
    });
    returnsList.forEach((rt: any, idx: number) => {
      const code = String(rt.deviceId || rt.buttonCode || `#${rt.buttonId || idx + 1}`);
      if (byCode.has(code)) return;
      byCode.set(code, {
        key: `${row.rentalId}-ret-${rt.buttonId || code}-${idx}`,
        buttonCode: code,
        buttonName: String(rt.customName || 'Nút bấm IoT'),
        customerName: row.recipientName || (row as any).customer?.fullName || 'Khách hàng',
        customerPhone: row.recipientPhone || (row as any).customer?.phoneNumber || '—',
        rentalCode: row.rentalCode || `#${row.rentalId}`,
        rentalId: String(row.rentalId),
        handedAt: row.startDate || row.createdAt,
        returnedAt: rt.receivedAt || rt.inspectedAt || row.returnedAt,
        status: String(rt.status || row.status || '').toUpperCase(),
        contract: row,
      });
    });
    return Array.from(byCode.values());
  });
  void buttonHistoryRows;
  const filteredButtonHistoryRows = mergedHistoryRows.filter((item) => {
    const q = historySearch.trim().toLowerCase();
    if (!q) return true;
    return (
      item.buttonCode.toLowerCase().includes(q) ||
      item.customerName.toLowerCase().includes(q) ||
      item.customerPhone.toLowerCase().includes(q) ||
      item.rentalCode.toLowerCase().includes(q)
    );
  });

  const formatDateTime = (val?: string | null) =>
    val && Number.isFinite(Date.parse(val))
      ? new Date(val).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' })
      : '—';

  return <section className="overflow-hidden rounded-2xl border border-zinc-200 bg-white dark:border-zinc-700 dark:bg-zinc-900">
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-100 p-4 dark:border-zinc-800">
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-xl bg-slate-100 p-1 dark:bg-zinc-800">
          <button
            type="button"
            onClick={() => setViewTab('CONTRACTS')}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${viewTab === 'CONTRACTS' ? 'bg-sky-500 text-white shadow-sm' : 'text-slate-600 hover:text-slate-900 dark:text-zinc-300'}`}
          >
            Hợp đồng thuê nút ({total})
          </button>
          <button
            type="button"
            onClick={() => setViewTab('BUTTON_HISTORY')}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${viewTab === 'BUTTON_HISTORY' ? 'bg-sky-500 text-white shadow-sm' : 'text-slate-600 hover:text-slate-900 dark:text-zinc-300'}`}
          >
            Lịch sử nút đã giao ({filteredButtonHistoryRows.length})
          </button>
        </div>
        {paidPendingPickupCount > 0 && (
          <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">
            {paidPendingPickupCount} chờ nhận nút trên trang này
          </span>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        {viewTab === 'BUTTON_HISTORY' ? (
          <input
            type="text"
            value={historySearch}
            onChange={(e) => setHistorySearch(e.target.value)}
            placeholder="Tìm mã nút, tên, SĐT khách..."
            className="min-h-10 rounded-xl border border-zinc-200 bg-white px-3 text-sm text-slate-900 outline-none focus:ring-2 focus:ring-[#287DA8] dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
          />
        ) : (
          <>
            <label htmlFor="store-rental-payment-method-filter" className="sr-only">Lọc hình thức thanh toán thuê nút</label>
            <select id="store-rental-payment-method-filter" name="paymentMethodFilter" aria-label="Lọc hình thức thanh toán thuê nút" value={method} onChange={e => { setMethod(e.target.value); setPage(1); }} className="min-h-10 rounded-xl border border-zinc-200 bg-white px-3 text-sm text-slate-900 outline-none focus:ring-2 focus:ring-[#287DA8] dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"><option value="" className="bg-white text-slate-900 dark:bg-zinc-900 dark:text-zinc-100">Tất cả hình thức</option><option value="CASH_STORE" className="bg-white text-slate-900 dark:bg-zinc-900 dark:text-zinc-100">Tiền mặt tại quầy</option><option value="PAYOS" className="bg-white text-slate-900 dark:bg-zinc-900 dark:text-zinc-100">Chuyển khoản</option></select>
          </>
        )}
        <button type="button" disabled={loading} onClick={() => void load()} className="min-h-10 rounded-xl border border-zinc-200 px-3 py-2 text-sm font-medium transition hover:bg-slate-50 disabled:opacity-50 dark:border-zinc-700 dark:hover:bg-zinc-800">{loading ? 'Đang tải…' : 'Tải lại'}</button>
      </div>
    </div>
    {error && <p role="alert" className="m-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{error}</p>}
    {viewTab === 'BUTTON_HISTORY' ? (
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs text-slate-500 dark:bg-zinc-800/60 dark:text-zinc-400">
            <tr>
              <th className="px-5 py-3 font-medium">Mã nút đã giao</th>
              <th className="px-5 py-3 font-medium">Khách hàng</th>
              <th className="px-5 py-3 font-medium">Hợp đồng</th>
              <th className="px-5 py-3 font-medium">Thời gian giao / trả</th>
              <th className="px-5 py-3 font-medium">Tình trạng</th>
              <th className="px-5 py-3 font-medium text-right">Chi tiết</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
            {filteredButtonHistoryRows.map((item) => {
              const durationLabel = (() => {
                if (!item.handedAt) return '—';
                const s = Date.parse(item.handedAt);
                const e = item.returnedAt ? Date.parse(item.returnedAt) : Date.now();
                if (!Number.isFinite(s) || !Number.isFinite(e) || e < s) return '—';
                const mins = Math.floor((e - s) / 60000);
                const d = Math.floor(mins / 1440);
                const h = Math.floor((mins % 1440) / 60);
                const m = mins % 60;
                const parts: string[] = [];
                if (d > 0) parts.push(`${d} ngày`);
                if (h > 0) parts.push(`${h} giờ`);
                if (m > 0 || parts.length === 0) parts.push(`${m} phút`);
                return parts.join(' ');
              })();
              const statusLabel = ({
                ACTIVE: 'Đang sử dụng',
                PENDING_RECEIPT: 'Chờ thu hồi',
                RETURN_REQUESTED: 'Khách yêu cầu trả',
                RECEIVED: 'Đã thu hồi nút',
                RETURNED: 'Đã trả nút',
                REFUNDED: 'Đã hoàn cọc',
                TERMINATED: 'Đã kết thúc',
                EXPIRED: 'Hết hạn',
                CANCELLED: 'Đã hủy',
              } as Record<string, string>)[item.status] || 'Đang sử dụng';
              return (
                <tr key={item.key} className="hover:bg-slate-50/60 dark:hover:bg-zinc-800/30">
                  <td className="px-5 py-3.5">
                    <p className="font-mono font-bold text-slate-900 dark:text-white">{item.buttonCode}</p>
                    <p className="text-xs text-zinc-500">{item.buttonName}</p>
                  </td>
                  <td className="px-5 py-3.5">
                    <p className="font-medium text-slate-900 dark:text-white">{item.customerName}</p>
                    <p className="text-xs text-zinc-500">{item.customerPhone}</p>
                  </td>
                  <td className="px-5 py-3.5 font-mono text-xs text-slate-700 dark:text-zinc-300">
                    #{item.rentalCode}
                  </td>
                  <td className="px-5 py-3.5 text-xs text-zinc-600 dark:text-zinc-400">
                    <div>Giao: {formatDateTime(item.handedAt)}</div>
                    {item.returnedAt && <div>Trả: {formatDateTime(item.returnedAt)}</div>}
                    <div className="text-[11px] font-semibold text-sky-700 dark:text-sky-400 mt-0.5">
                      Thời lượng: {durationLabel}{!item.returnedAt ? ' (đang dùng)' : ''}
                    </div>
                  </td>
                  <td className="px-5 py-3.5">
                    <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                      item.status === 'ACTIVE'
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                        : ['RECEIVED', 'RETURNED', 'REFUNDED'].includes(item.status)
                          ? 'bg-sky-100 text-sky-800 dark:bg-sky-950/40 dark:text-sky-300'
                          : 'bg-slate-100 text-slate-700 dark:bg-zinc-800 dark:text-zinc-300'
                    }`}>
                      {statusLabel}
                    </span>
                  </td>
                  <td className="px-5 py-3.5 text-right">
                    <button
                      type="button"
                      onClick={() => setSelectedId(item.rentalId)}
                      className="rounded-full border border-[#287DA8]/20 bg-[#287DA8]/5 px-3.5 py-1.5 text-xs font-semibold text-[#287DA8] hover:bg-[#287DA8] hover:text-white transition cursor-pointer"
                    >
                      Xem hợp đồng
                    </button>
                  </td>
                </tr>
              );
            })}
            {filteredButtonHistoryRows.length === 0 && (
              <tr>
                <td colSpan={6} className="p-6 text-center text-zinc-500">
                  {loading ? 'Đang tải lịch sử nút đã giao…' : 'Chưa ghi nhận nút nào đã giao cho khách hàng trên trang này.'}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    ) : (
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
    )}
    <div className="flex items-center justify-between gap-3 border-t border-zinc-100 p-4 text-xs dark:border-zinc-800"><span>{total} hợp đồng · Trang {page}/{pages}</span><div className="flex gap-2"><button type="button" disabled={loading || page <= 1} onClick={() => setPage(page - 1)} className="rounded-lg border p-2 disabled:opacity-40">Trước</button><button type="button" disabled={loading || page >= pages} onClick={() => setPage(page + 1)} className="rounded-lg border p-2 disabled:opacity-40">Sau</button></div></div>
    {selectedContract && <StoreRentalContractDialog key={selectedId} contract={selectedContract} onRefundDeposit={onRefundDeposit} onClose={() => setSelectedId('')} />}
  </section>;
};
