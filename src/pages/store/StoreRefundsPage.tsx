import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle2, Clock3, Eye, ReceiptText, RefreshCw, Send, ShoppingBag } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { StoreWalletTopup } from '../../components/store/StoreWalletTopup';
import { storePaymentRefunds, refundStatus, type StoreRefund } from '../../services/store-payment-refunds';
import { useDashboardRefresh } from '../../hooks/useDashboardRefresh';
import { formatMetric } from '../../services/dashboard-metrics';

const button = 'min-h-10 rounded-lg border border-zinc-200 px-4 py-2 text-sm font-semibold disabled:opacity-40 dark:border-zinc-700';
const refundDate = (value?: string) => value && Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: '2-digit' }) : '—';
export function StoreRefundsPage() {
  const { user } = useAuth();
  return user?.role === 'STORE_OWNER' ? <StoreRefundWorkspace key={`${user.id}:${user.storeId}`} /> : null;
}
function StoreRefundWorkspace() {
  const { user } = useAuth();
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState<'READY_FOR_PAYOUT' | 'REFUNDED' | 'PENDING_RECIPIENT_VERIFICATION' | ''>('');
  const [items, setItems] = useState<StoreRefund[]>([]);
  const [total, setTotal] = useState(0);
  const [selected, setSelected] = useState('');
  const [item, setItem] = useState<StoreRefund | null>(null);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [insufficient, setInsufficient] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const lock = useRef(false);
  const sequence = useRef(0);
  const alive = useRef(true);
  const completingRefund = useRef('');
  useEffect(() => { alive.current = true; return () => { alive.current = false; sequence.current++; }; }, []);
  const refresh = useCallback(async (silent = false) => {
    if (lock.current) return;
    const ticket = ++sequence.current;
    if (!silent) setLoading(true);
    setError('');
    try {
      const [list, detail] = await Promise.all([storePaymentRefunds.list(page, statusFilter || undefined), selected ? storePaymentRefunds.get(selected) : Promise.resolve(null)]);
      if (!alive.current || ticket !== sequence.current) return;
      setItems(list.items); setTotal(list.total); setItem(detail);
    } catch (err: any) { if (alive.current && ticket === sequence.current) { setError(err?.response?.data?.message || err.message); setItem(null); } }
    finally { if (alive.current && ticket === sequence.current) setLoading(false); }
  }, [page, selected, statusFilter]);
  useEffect(() => { void refresh(); }, [refresh]);
  useDashboardRefresh(() => refresh(true), `store-refunds:${user?.id}:${user?.storeId}`);
  useEffect(() => {
    // Presentation only: navigate after the existing API reports terminal success.
    // Previously completed refunds remain available for inspection in the dialog.
    if (!selected || completingRefund.current !== selected || !item
      || String(item.obligationId) !== selected || item.status !== 'REFUNDED') return;
    completingRefund.current = '';
    setSelected(''); setItem(null); setConfirm(false); setNote('');
    setInsufficient(false); setUncertain(false);
    setStatusFilter('REFUNDED'); setPage(1);
    setNotice(`Hoàn tiền cho khách thành công. Khoản hoàn #${selected} đã hoàn tất.`);
  }, [item, selected]);
  useEffect(() => {
    if (!selected || completingRefund.current !== selected || !item) return;
    if (!['PROCESSING_PAYOUT', 'PENDING_RECONCILIATION'].includes(item.status)) return;
    if (typeof window === 'undefined') return;
    let active = true;
    let syncing = false;
    const pollSync = async () => {
      if (!active || lock.current || syncing || document.visibilityState === 'hidden') return;
      syncing = true;
      try {
        const synced = await storePaymentRefunds.sync(selected);
        if (!active || !alive.current) return;
        setItem(synced);
        setItems(rows => rows.map(row => String(row.obligationId) === selected ? synced : row));
        if (['REFUNDED', 'FAILED', 'REJECTED'].includes(synced.status)) {
          sessionStorage.removeItem(`store-refund:${user?.id}:${user?.storeId}:${selected}`);
          setUncertain(false);
        }
      } catch {
        // Keep current status; next poll or manual sync will retry
      } finally {
        syncing = false;
      }
    };
    const timer = window.setInterval(() => { void pollSync(); }, 2500);
    return () => { active = false; window.clearInterval(timer); };
  }, [item, selected, user?.id, user?.storeId]);
  async function act(payout: boolean) {
    if (lock.current || !item || payout && item.canPayout !== true) return;
    lock.current = true; sequence.current++; setBusy(true); setError(''); setNotice('');
    const id = String(item.obligationId);
    completingRefund.current = item.status === 'REFUNDED' ? '' : id;
    const pendingKey = `store-refund:${user?.id}:${user?.storeId}:${id}`;
    try {
      if (payout) {
        if (sessionStorage.getItem(pendingKey)) { setUncertain(true); throw new Error('Yêu cầu trước chưa được xác nhận. Hãy đồng bộ trạng thái trước khi chi trả tiếp.'); }
        sessionStorage.setItem(pendingKey, crypto.randomUUID());
      }
      const needsPayoutSync = ['PROCESSING_PAYOUT', 'PENDING_RECONCILIATION'].includes(item.status);
      const result = payout ? await storePaymentRefunds.payout(id, note.trim(), sessionStorage.getItem(pendingKey)!) : needsPayoutSync ? await storePaymentRefunds.sync(id) : await storePaymentRefunds.get(id);
      if (!alive.current) return;
      setItem(result); setItems(rows => rows.map(row => String(row.obligationId) === id ? result : row));
      setConfirm(false);
      const terminal = ['REFUNDED', 'FAILED', 'REJECTED'].includes(result.status);
      setUncertain(!terminal && result.canPayout !== true);
      if (terminal || result.canPayout === true) sessionStorage.removeItem(pendingKey);
      setNotice(result.status === 'REFUNDED' ? 'Hoàn tiền cho khách thành công.' : refundStatus(result.status));
    } catch (err: any) {
      if (!alive.current) return;
      const code = err?.response?.data?.errorCode;
      const short = code === 'STORE_WALLET_INSUFFICIENT_BALANCE';
      setInsufficient(short);
      if (short) setItem(current => current ? { ...current, canPayout: false, blockedReasonMessage: err?.response?.data?.message || 'Ví chưa đủ tiền. Nạp tiền và tải lại trước khi hoàn.' } : current);
      setUncertain(!short);
      if (short) sessionStorage.removeItem(pendingKey);
      setConfirm(false);
      setError(err?.response?.data?.message || err.message || 'Chưa xác nhận được kết quả. Hãy đồng bộ trạng thái.');
    } finally { lock.current = false; if (alive.current) { setBusy(false); setLoading(false); } }
  }
  return <main className="mx-auto max-w-[1500px] space-y-5 p-4 text-zinc-900 dark:text-zinc-100">
    <header className="flex items-center justify-between gap-3"><div><h1 className="text-2xl font-bold">Hoàn tiền đơn hủy</h1><p className="mt-2 text-sm text-zinc-500">Hoàn tiền về tài khoản khách đã được đối soát theo giao dịch gốc.</p></div><button className={button} disabled={loading || busy} onClick={() => void refresh()}>Tải lại</button></header>
    <div role="tablist" aria-label="Lọc trạng thái hoàn tiền" className="flex flex-wrap gap-2">
      {([
        { key: '', label: 'Tất cả' },
        { key: 'READY_FOR_PAYOUT', label: 'Chờ hoàn tiền' },
        { key: 'REFUNDED', label: 'Đã hoàn tiền' },
        { key: 'PENDING_RECIPIENT_VERIFICATION', label: 'Chờ xử lý hoàn tiền' },
      ] as const).map(tab => (
        <button
          key={tab.key || 'ALL'}
          role="tab"
          aria-selected={statusFilter === tab.key}
          disabled={loading || busy}
          onClick={() => { setStatusFilter(tab.key); setPage(1); }}
          className={`min-h-9 rounded-xl px-4 py-1.5 text-sm font-semibold transition-colors disabled:opacity-40 ${statusFilter === tab.key ? 'bg-[#287DA8] text-white shadow-sm' : 'border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800'}`}
        >
          {tab.label}
        </button>
      ))}
    </div>
    {error && <p role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-700">{error}</p>}
    {notice && <p role="status" className="rounded-xl bg-sky-50 p-4 text-sm text-sky-800">{notice}</p>}
    <section aria-busy={loading} className="overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-sm dark:border-zinc-700 dark:bg-zinc-900">
      <div className="overflow-x-auto"><table className="w-full min-w-[1280px] text-left text-sm">
        <thead><tr className="border-b border-zinc-200 bg-slate-50 text-xs font-medium text-slate-600 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300"><th className="px-5 py-4 font-medium">Mã & Phân loại</th><th className="px-5 py-4 font-medium">Đơn hàng liên quan</th><th className="min-w-[240px] px-5 py-4 font-medium whitespace-nowrap">Tài khoản nhận tiền</th><th className="px-5 py-4 text-right font-medium">Số tiền hoàn</th><th className="px-5 py-4 text-center font-medium">Trạng thái</th><th className="px-5 py-4 text-right font-medium">Hành động</th></tr></thead>
        <tbody>{items.filter(row => !(row as any).storeId || !user?.storeId || String((row as any).storeId) === String(user.storeId)).map(row => {
          const completed = row.status === 'REFUNDED';
          const ready = !completed && row.canPayout === true;
          const statusLabel = completed ? 'Đã hoàn tất' : ready ? 'Sẵn sàng chi trả' : refundStatus(row.status);
          const StatusIcon = completed || ready ? CheckCircle2 : Clock3;
          const openDetail = (startConfirm = false) => { completingRefund.current = row.status === 'REFUNDED' ? '' : String(row.obligationId); if (selected === String(row.obligationId)) { void refresh(); } else { setSelected(String(row.obligationId)); setItem(null); } setConfirm(startConfirm); setInsufficient(false); setUncertain(false); setNote(''); setNotice(''); };
          return <tr key={row.obligationId} className={`border-b border-zinc-200/80 align-top transition-colors last:border-0 hover:bg-slate-50/70 dark:border-zinc-800 dark:hover:bg-zinc-800/50 ${selected === String(row.obligationId) ? 'bg-sky-50/40 dark:bg-sky-950/20' : ''}`}>
            <td className="px-5 py-5"><p className="font-bold">#{row.obligationId}</p><span className="mt-2 inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border border-zinc-200 px-2 py-1 text-xs font-medium dark:border-zinc-700"><ShoppingBag size={13} />Hoàn tiền đơn hàng</span><p className="mt-2 text-xs text-slate-500">{refundDate(row.createdAt)}</p></td>
            <td className="px-5 py-5"><span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-zinc-100 px-2 py-1 text-xs font-semibold dark:bg-zinc-800"><ReceiptText size={13} />{row.order?.orderCode || row.orderId || '—'}</span><p className="mt-2 text-xs text-slate-500">Thu: {refundDate(row.receipt?.receivedAt)}</p><p className="mt-1 text-xs text-slate-500">Biên lai {row.receiptId || row.receipt?.receiptId ? `#${row.receiptId || row.receipt?.receiptId}` : '—'}</p></td>
            <td className="px-5 py-5">
              <p className="text-xs font-medium text-slate-500">Tài khoản nhận hoàn</p>
              {row.targetAccountMasked ? <><p className="mt-1 font-semibold">{row.targetAccountName || 'Chưa có tên người nhận'}</p><p className="mt-1 whitespace-nowrap font-mono text-xs">{row.targetAccountMasked}</p><p className="mt-1 text-xs text-slate-500">BIN: {row.targetBankBin || 'Chưa có dữ liệu'}</p></> : <p className="mt-1 text-xs text-amber-700 dark:text-amber-300">Chưa xác định tài khoản nhận hoàn</p>}
              <div className="mt-3 border-t border-zinc-100 pt-2 dark:border-zinc-800">
                <p className="text-xs font-medium text-slate-500">Tài khoản đã chuyển tiền</p>
                {row.receipt?.sourceAccountMasked || row.receipt?.sourceBankBin ? <><p className="mt-1 whitespace-nowrap font-mono text-xs">{row.receipt.sourceAccountMasked || 'Chưa có số tài khoản nguồn'}</p><p className="mt-1 text-xs text-slate-500">BIN: {row.receipt.sourceBankBin || 'Chưa có ngân hàng nguồn'}</p></> : <p className="mt-1 text-xs text-slate-500">Backend chưa cung cấp thông tin tài khoản nguồn.</p>}
              </div>
            </td>
            <td className="px-5 py-5 text-right"><p className="whitespace-nowrap font-bold tabular-nums">{formatMetric(row.refundAmount, true)}</p><p className="mt-1 text-xs text-slate-500">{row.currency || 'VND'}</p></td>
            <td className="max-w-[280px] px-5 py-5 text-center"><span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1.5 text-xs font-semibold ${completed || ready ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300' : row.status === 'PENDING_RECIPIENT_VERIFICATION' ? 'border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-300' : row.status === 'FAILED' ? 'border-rose-200 bg-rose-50 text-rose-700' : 'border-amber-200 bg-amber-50 text-amber-800'}`}><StatusIcon size={14} />{statusLabel}</span><p className="mt-2 truncate text-xs text-slate-500" title={row.blockedReasonMessage || row.verificationNote || ''}>{row.blockedReasonMessage || row.verificationNote || 'Xem chi tiết đối soát tài khoản nhận tiền'}</p></td>
            <td className="px-5 py-5"><div className="flex items-center justify-end gap-2">{completed ? <span className="inline-flex min-h-10 items-center gap-2 whitespace-nowrap rounded-xl border border-emerald-200 bg-emerald-50 px-3 text-xs font-semibold text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"><CheckCircle2 size={15} />Đã hoàn tiền</span> : <><button className="inline-flex min-h-10 items-center gap-1.5 whitespace-nowrap rounded-xl bg-[#287DA8] px-3 py-2 text-xs font-semibold text-white shadow-sm hover:bg-[#1f6589] disabled:cursor-not-allowed disabled:opacity-40" disabled={busy || !ready} title={ready ? "Hoàn tiền qua PayOS" : row.blockedReasonMessage || "Chưa đủ điều kiện chi trả. Mở chi tiết để xem lý do."} onClick={() => { if (ready) openDetail(true); }}><Send size={14} />Chi PayOS</button><button className={`${button} inline-flex items-center gap-2 whitespace-nowrap !px-3 !text-xs`} disabled={busy} onClick={() => openDetail(false)}><RefreshCw size={14} />Đối soát</button></>}<button className={`${button} !px-3`} aria-label="Xem chi tiết" title="Xem chi tiết" disabled={busy} onClick={() => openDetail(false)}><Eye size={15} /><span className="sr-only">Xem chi tiết</span></button></div></td>
          </tr>;
        })}</tbody>
      </table></div>
      {!items.length && !loading && !error && <p className="p-8 text-center text-sm text-zinc-500">Chưa có khoản hoàn tiền.</p>}
    </section>
    <nav className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-zinc-200 bg-white px-5 py-3.5 text-sm shadow-sm dark:border-zinc-700 dark:bg-zinc-900"><span className="text-zinc-600 dark:text-zinc-300">Trang <strong className="font-semibold text-zinc-900 dark:text-zinc-100">{page}</strong> / {Math.max(1, Math.ceil(total / 20))} · {total} khoản hoàn</span><div className="flex items-center gap-2"><button className={button} disabled={page <= 1 || loading || busy} onClick={() => setPage(value => Math.max(1, value - 1))}>Trang trước</button><button className={button} disabled={page >= Math.max(1, Math.ceil(total / 20)) || loading || busy} onClick={() => setPage(value => value + 1)}>Trang sau</button></div></nav>
    {selected && createPortal(<div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/50 p-3 sm:p-6" onMouseDown={event => { if (event.target === event.currentTarget && !busy) { setSelected(''); setItem(null); } }}>
      <section role="dialog" aria-modal="true" aria-label={`Chi tiết đối soát hoàn tiền #${selected}`} className="flex max-h-[calc(100vh-2rem)] w-full max-w-6xl flex-col overflow-hidden rounded-2xl bg-white text-zinc-900 shadow-2xl dark:bg-zinc-900 dark:text-zinc-100" onKeyDown={event => { if (event.key === 'Escape' && !busy) { setSelected(''); setItem(null); } }}>
        <header className="flex shrink-0 items-center justify-between gap-4 px-6 py-5"><h2 className="text-lg font-bold sm:text-xl">Chi tiết đối soát hoàn tiền #{selected}</h2><button type="button" className="rounded-lg p-2 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800" aria-label="Đóng chi tiết" onClick={() => { if (!busy) { setSelected(''); setItem(null); } }}>✕</button></header>
        <div className="overflow-y-auto px-5 pb-5 sm:px-6">
          {!item ? <p role="status" className="py-12 text-center text-sm text-zinc-500">{error || 'Đang tải chi tiết hoàn tiền…'}</p> : <div className="grid gap-5 lg:grid-cols-2">
            <div className="space-y-5">
              {(() => { const ord = (item.order || {}) as any; return <section className="rounded-xl border border-zinc-200 bg-zinc-50/50 p-5 dark:border-zinc-700 dark:bg-zinc-800/50"><h3 className="border-b border-zinc-200 pb-3 font-semibold dark:border-zinc-700">▣ Đơn hàng & Người mua</h3><dl className="mt-4 grid gap-4 text-sm sm:grid-cols-2"><div><dt className="text-zinc-500">Mã đơn hàng:</dt><dd className="mt-1 font-semibold">{ord.orderNumber || ord.orderCode ? `#${ord.orderNumber || ord.orderCode}` : item.orderId ? `Đơn #${item.orderId}` : '—'}</dd></div><div><dt className="text-zinc-500">Thời gian đặt đơn:</dt><dd className="mt-1 font-medium">{refundDate(ord.createdAt || ord.orderDate)}</dd></div><div><dt className="text-zinc-500">Khách hàng đặt:</dt><dd className="mt-1 font-semibold">{ord.customer?.fullName || ord.customerName || 'Chưa ghi nhận'}</dd></div><div><dt className="text-zinc-500">Số điện thoại khách:</dt><dd className="mt-1 font-medium tabular-nums">{ord.customer?.phone || ord.customer?.phoneNumber || ord.customerPhone || '—'}</dd></div><div><dt className="text-zinc-500">Người nhận hàng:</dt><dd className="mt-1 font-medium">{ord.shippingRecipientName || '—'}</dd></div><div><dt className="text-zinc-500">Số điện thoại nhận:</dt><dd className="mt-1 font-medium tabular-nums">{ord.shippingPhone || ord.shippingRecipientPhone || '—'}</dd></div><div><dt className="text-zinc-500">Cửa hàng phục vụ:</dt><dd className="mt-1 font-medium">{ord.store?.name || ord.store?.storeName || ord.storeName || '—'}</dd></div><div><dt className="text-zinc-500">Địa chỉ giao:</dt><dd className="mt-1 font-medium">{ord.shippingAddress || '—'}</dd></div></dl>{Array.isArray(ord.items) && ord.items.length > 0 && <div className="mt-4 border-t border-zinc-200 pt-3 text-sm dark:border-zinc-700"><p className="text-zinc-500">Sản phẩm đã đặt ({ord.items.length}):</p><ul className="mt-2 space-y-1.5">{ord.items.map((orderItem: any, idx: number) => <li key={orderItem.id ?? idx} className="flex items-center justify-between gap-2 font-medium"><span>{orderItem.quantity ?? 1}× {orderItem.productName || orderItem.name || 'Sản phẩm'}</span><span className="tabular-nums">{formatMetric(orderItem.subtotal ?? (orderItem.unitPrice ?? 0) * (orderItem.quantity ?? 1), true)}</span></li>)}</ul></div>}</section>; })()}
              <section className="rounded-xl border border-sky-200 bg-sky-50/60 p-5 text-sky-950 dark:border-sky-900 dark:bg-sky-950/30 dark:text-sky-100"><h3 className="flex flex-wrap justify-between gap-2 border-b border-sky-200 pb-3 font-semibold dark:border-sky-900"><span>▣ Nguồn tiền đã thu qua PayOS</span><span className="text-xs font-normal">{item.receipt?.providerTransactionRef ? `GD: ${item.receipt.providerTransactionRef}` : ''}</span></h3><dl className="mt-4 grid gap-4 text-sm sm:grid-cols-2"><div><dt className="text-zinc-500 dark:text-sky-200">Số tiền khách đã trả:</dt><dd className="mt-1 font-semibold">{item.receipt?.amount == null ? '—' : formatMetric(item.receipt.amount, true)}</dd></div><div><dt className="text-zinc-500 dark:text-sky-200">Thời gian thanh toán PayOS:</dt><dd className="mt-1">{refundDate(item.receipt?.receivedAt)}</dd></div><div><dt className="text-zinc-500 dark:text-sky-200">Tài khoản nguồn khách chuyển:</dt><dd className="mt-1">{item.receipt?.sourceAccountMasked || '—'}</dd></div><div><dt className="text-zinc-500 dark:text-sky-200">Kênh thanh toán:</dt><dd className="mt-1">{(item.receipt?.channel || item.receipt?.provider) === 'ORDER_PAYMENT_LINK' ? 'Liên kết thanh toán PayOS' : (item.receipt?.channel || item.receipt?.provider) === 'PAYOS' ? 'PayOS' : (item.receipt?.channel || item.receipt?.provider) === 'BANK_TRANSFER' ? 'Chuyển khoản ngân hàng' : item.receipt?.channel || item.receipt?.provider || '—'}</dd></div></dl></section>
            </div>
            <section className="space-y-4 rounded-xl border border-zinc-200 bg-zinc-50/50 p-5 dark:border-zinc-700 dark:bg-zinc-800/50"><div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 pb-3 dark:border-zinc-700"><h3 className="font-semibold">▣ Kế hoạch chi trả hoàn tiền</h3><span className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700">Cần hoàn: {formatMetric(item.refundAmount, true)}</span></div><dl className="grid gap-4 text-sm sm:grid-cols-2"><div><dt className="text-zinc-500">Mã nghĩa vụ tài chính:</dt><dd className="mt-1 font-semibold">#{item.obligationId}</dd></div><div><dt className="text-zinc-500">Thời gian tạo yêu cầu hoàn:</dt><dd className="mt-1">{refundDate(item.createdAt)}</dd></div><div className="sm:col-span-2"><dt className="text-zinc-500">Trạng thái tiến trình:</dt><dd className="mt-1 font-semibold text-emerald-700">{refundStatus(item.status)}</dd></div><div className="sm:col-span-2"><dt className="text-zinc-500">Nguồn chi:</dt><dd className="mt-1 font-semibold">{item.fundingSource === 'PLATFORM_ESCROW' ? 'Tiền tạm giữ PayOS' : item.fundingSource === 'STORE_WALLET' ? 'Ví cửa hàng' : 'Chưa xác định'}</dd></div></dl>
              <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-700 dark:bg-zinc-900"><h4 className="text-xs font-bold uppercase tracking-wide text-zinc-500">Tài khoản đích nhận tiền hoàn</h4><dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2"><div><dt className="text-zinc-500">Chủ tài khoản:</dt><dd className="font-semibold">{item.targetAccountName || '—'}</dd></div><div><dt className="text-zinc-500">Số tài khoản / Ngân hàng:</dt><dd className="font-semibold">{item.targetAccountMasked || '—'} · {item.targetBankBin || '—'}</dd></div></dl></div>
              <div className="rounded-xl border border-sky-200 bg-sky-50 p-4 text-sm text-sky-900 dark:border-sky-900 dark:bg-sky-950/30 dark:text-sky-100"><h4 className="font-semibold">Ghi chú đối soát &amp; Hướng dẫn xử lý</h4><p className="mt-2">{(item.verificationNote ? String(item.verificationNote).replace(/\bVERIFIED\b/g, 'đã xác minh') : '') || item.blockedReasonMessage || (item.fundingSource === 'PLATFORM_ESCROW' ? 'Hoàn từ tiền tạm giữ PayOS; không trừ ví cửa hàng.' : `Số tiền cần tài trợ từ ví: ${formatMetric(item.requiredWalletFundingAmount, true)}`)}</p></div>
              {item.fundingSource === 'STORE_WALLET' && ((item.shortfallAmount ?? 0) > 0 || insufficient) && <div className="space-y-3 rounded-xl bg-amber-50 p-4 text-sm text-amber-900"><p>Ví cửa hàng chưa đủ tiền để hoàn. Số tiền thiếu: {formatMetric(item.shortfallAmount, true)}.</p><StoreWalletTopup initialAmount={Math.min(50000000, Math.max(10000, item.shortfallAmount || 10000))} onSuccess={() => void refresh()} /></div>}
              <div className="rounded-xl border border-zinc-200 bg-white p-4 text-xs text-zinc-600 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300">
                <h4 className="font-semibold text-zinc-900 dark:text-zinc-100">Điều kiện chấp nhận chi trả hoàn tiền</h4>
                <ul className="mt-2 space-y-1">
                  <li>{item.targetAccountName && item.targetAccountMasked ? '✓' : '•'} Thông tin tài khoản nhận hoàn tiền được hệ thống đối chiếu với giao dịch gốc.</li>
                  <li>{item.fundingSource === 'PLATFORM_ESCROW' || (item.fundingSource === 'STORE_WALLET' && (item.shortfallAmount ?? 0) === 0 && !insufficient) ? '✓' : '•'} Nguồn chi hợp lệ: {item.fundingSource === 'PLATFORM_ESCROW' ? 'Tiền tạm giữ PayOS (đủ điều kiện).' : item.fundingSource === 'STORE_WALLET' ? ((item.shortfallAmount ?? 0) > 0 || insufficient ? 'Ví cửa hàng chưa đủ số dư — cần nạp thêm.' : 'Ví cửa hàng đủ số dư.') : 'Chờ xác định nguồn chi.'}</li>
                  <li>{item.canPayout === true ? '✓ Sẵn sàng chi PayOS ngay.' : `• ${item.blockedReasonMessage || 'Đơn chưa ở trạng thái sẵn sàng chi trả.'}`}</li>
                  <li>✓ Ghi chú đối soát: không bắt buộc (tối đa 255 ký tự).</li>
                </ul>
              </div>
              <label className="block text-sm"><span className="flex items-center justify-between"><span>Ghi chú khi hoàn tiền</span><span className="text-xs text-zinc-400">{note.length}/255</span></span><textarea name="storerefundspage-nhap-ghi-chu-doi-soat-hoan-t-1" disabled={busy} maxLength={255} placeholder="Nhập ghi chú đối soát hoàn tiền (tùy chọn, tối đa 255 ký tự)…" value={note} onChange={event => setNote(event.target.value)} className="mt-2 block w-full rounded-lg border border-zinc-200 bg-white p-3 dark:border-zinc-700 dark:bg-zinc-900" /></label>
            </section>
          </div>}
        </div>
        {item && !busy && ['PROCESSING_PAYOUT', 'PENDING_RECONCILIATION'].includes(item.status) && <p role="status" className="shrink-0 border-t border-sky-100 bg-sky-50 px-6 py-3 text-sm text-sky-900 dark:border-sky-900 dark:bg-sky-950/30 dark:text-sky-100">Backend đã ghi nhận lệnh chi. Đang chờ kết quả PayOS; hệ thống sẽ cập nhật khi có xác nhận. Không gửi lại lệnh hoàn tiền.</p>}
        {item && <footer className="flex shrink-0 flex-wrap justify-end gap-3 border-t border-zinc-200 px-6 py-4 dark:border-zinc-700"><button className={button} disabled={busy} onClick={() => void act(false)}>Đồng bộ trạng thái</button><button className={`${button} border-[#287DA8] bg-[#287DA8] text-white`} disabled={busy || item.canPayout !== true || uncertain} onClick={() => void act(true)}>{busy ? 'Đang xử lý…' : 'Hoàn tiền cho khách'}</button><button className={button} disabled={busy} onClick={() => { setSelected(''); setItem(null); }}>Đóng</button></footer>}
      </section>
    </div>, document.body)}
  </main>;
}
