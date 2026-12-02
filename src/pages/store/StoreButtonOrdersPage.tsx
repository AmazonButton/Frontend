import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Cpu, RefreshCw, Search, Wallet } from 'lucide-react';
import { toast } from '../../context/ToastContext';
import { useAuth } from '../../context/AuthContext';
import { api } from '../../services/api';
import { rentalsService } from '../../services/rentals.service';
import { financeStoreId } from '../../services/store-finance-flow';
import { StoreWalletTopup } from '../../components/store/StoreWalletTopup';
import { useDashboardRefresh } from '../../hooks/useDashboardRefresh';

export const StoreButtonOrdersPage: React.FC = () => {
  const { user } = useAuth();
  const storeId = financeStoreId(user);
  const [orders, setOrders] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [ordersError, setOrdersError] = useState('');
  const [lookupId, setLookupId] = useState('');
  const [chargeId, setChargeId] = useState('');
  const [voucherToken, setVoucherToken] = useState('');
  const [preview, setPreview] = useState<any | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [selectedButtons, setSelectedButtons] = useState<string[]>([]);
  const [handoverMode, setHandoverMode] = useState<'IMMEDIATE' | 'DEFERRED'>('IMMEDIATE');
  const [submitting, setSubmitting] = useState(false);
  const [walletShortfall, setWalletShortfall] = useState<number | null>(null);
  const [receipt, setReceipt] = useState<any | null>(null);
  const [cashSlip, setCashSlip] = useState('');
  const [cashSlipError, setCashSlipError] = useState('');

  const loadOrders = useCallback(async (silent = false) => {
    if (!storeId) { setLoading(false); return; }
    if (!silent) setLoading(true);
    try {
      const res = await api.get(`/stores/${encodeURIComponent(storeId)}/rentals`);
      const list = Array.isArray(res.data?.data) ? res.data.data : Array.isArray(res.data?.data?.items) ? res.data.data.items : Array.isArray(res.data?.items) ? res.data.items : null;
      if (!list || res.data?.success === false) throw new Error('Danh sách hợp đồng từ hệ thống chưa hợp lệ.');
      setOrders(list);
      setOrdersError('');
    } catch (error: any) {
      setOrdersError(error?.response?.status === 404
        ? 'Hệ thống chưa cung cấp danh sách hợp đồng thuê của cửa hàng. Bạn có thể tiếp nhận phiếu khách xuất trình ở phần trên.'
        : 'Chưa tải được danh sách hợp đồng của cửa hàng. Vui lòng tải lại; danh sách trống chưa có nghĩa là không có đơn.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [storeId]);

  useEffect(() => { void loadOrders(false); }, [loadOrders]);
  useDashboardRefresh(() => loadOrders(true), `store-button-orders:${user?.id}:${storeId}`);

  const handlePreview = async (rentalIdToCheck: string) => {
    if (!storeId || !rentalIdToCheck.trim()) {
      toast.error('Vui lòng nhập mã hợp đồng thuê nút (rentalId).');
      return;
    }
    setPreviewLoading(true);
    setWalletShortfall(null);
    setReceipt(null);
    try {
      const data = await rentalsService.getHandoverPreview(storeId, rentalIdToCheck.trim());
      setPreview(data);
      const avail = Array.isArray(data?.availableButtons) ? data.availableButtons : [];
      const qty = Number(data?.buttonQuantity || 1);
      setSelectedButtons(avail.slice(0, qty).map((b: any) => String(b.buttonId || b.id)));
    } catch (err: any) {
      setPreview(null);
      toast.error(err?.response?.data?.message || 'Không tra cứu được hợp đồng hoặc kho nút bàn giao.');
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleConfirm = async () => {
    if (!storeId || !lookupId.trim()) return;
    if (handoverMode === 'IMMEDIATE' && selectedButtons.length === 0) {
      toast.error('Vui lòng chọn ít nhất 1 nút bấm trong kho để bàn giao.');
      return;
    }
    setSubmitting(true);
    setWalletShortfall(null);
    try {
      const payload = handoverMode === 'IMMEDIATE'
        ? { chargeId: chargeId.trim(), voucherToken: voucherToken.trim(), handover: 'IMMEDIATE' as const, buttonIds: selectedButtons }
        : { chargeId: chargeId.trim(), voucherToken: voucherToken.trim(), handover: 'DEFERRED' as const };
      const res = await rentalsService.confirmCashCollection(storeId, lookupId.trim(), payload);
      setReceipt(res);
      toast.success('Đã xác nhận thanh toán & bàn giao nút bấm thành công!');
      void loadOrders();
    } catch (err: any) {
      const msg = err?.response?.data?.message || err?.message || 'Không thể xác nhận bàn giao.';
      const shortfall = err?.response?.data?.shortfallAmount;
      if (shortfall && Number(shortfall) > 0) setWalletShortfall(Number(shortfall));
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  if (user?.role !== 'STORE_OWNER') return null;

  const readCashSlip = async () => {
    setCashSlipError('');
    try {
      const slip = JSON.parse(cashSlip.trim());
      if (!slip || !/^[1-9]\d*$/.test(String(slip.rentalId || '')) || !/^[1-9]\d*$/.test(String(slip.chargeId || '')) || !/^[a-f0-9]{64}$/.test(String(slip.voucherToken || ''))) {
        throw new Error('Phiếu không hợp lệ. Vui lòng dùng đầy đủ nội dung phiếu thanh toán tiền mặt của khách.');
      }
      setPreview(null); setReceipt(null);
      setLookupId(String(slip.rentalId)); setChargeId(String(slip.chargeId)); setVoucherToken(slip.voucherToken);
      await handlePreview(String(slip.rentalId));
    } catch (error) {
      setCashSlipError(error instanceof SyntaxError ? 'Nội dung phiếu chưa đúng định dạng. Hãy dán đầy đủ nội dung mã trên phiếu của khách.' : error instanceof Error ? error.message : 'Không thể đọc phiếu.');
    }
  };

  return (
    <main className="mx-auto max-w-[1400px] space-y-6 p-4 text-zinc-900 dark:text-zinc-100">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Cpu className="w-6 h-6 text-[#287DA8]" />
            <span>Đơn nút bấm trực tiếp</span>
          </h1>
          <p className="mt-1 text-sm text-zinc-500">
            Theo dõi đơn đặt/cọc nút bấm của khách hàng tại cửa hàng, kiểm tra thanh toán PayOS hoặc thu tiền mặt &amp; bàn giao nút.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadOrders()}
          disabled={loading}
          className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-zinc-200 bg-white px-4 py-2 text-sm font-semibold hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          <span>Tải lại</span>
        </button>
      </header>

      {/* Tra cứu & Bàn giao / Thu tiền nút bấm */}
      <section className="space-y-3 rounded-2xl border border-sky-200 bg-sky-50/60 p-5 dark:border-sky-900 dark:bg-sky-950/20">
        <h2 className="font-semibold">Tiếp nhận phiếu thanh toán tiền mặt</h2>
        <p className="text-sm text-zinc-600 dark:text-zinc-300">Khách mở phiếu trên trang hợp đồng thuê. Dán nội dung mã trên phiếu để điền thông tin và tra cứu hợp đồng. Bạn cũng có thể nhập ba mã ở phần bên dưới.</p>
        <label className="block text-sm font-medium">Nội dung phiếu của khách
          <textarea value={cashSlip} onChange={e => { setCashSlip(e.target.value); setCashSlipError(''); }} maxLength={2000} rows={3} autoComplete="off" spellCheck={false} placeholder="Dán nội dung phiếu thanh toán tiền mặt" className="mt-1 w-full rounded-xl border border-zinc-200 bg-white p-3 text-sm dark:border-zinc-700 dark:bg-zinc-900" />
        </label>
        {cashSlipError && <p role="alert" className="text-sm text-rose-700">{cashSlipError}</p>}
        <button type="button" onClick={() => void readCashSlip()} disabled={previewLoading || submitting || !cashSlip.trim()} className="rounded-xl bg-[#287DA8] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{previewLoading ? 'Đang tra cứu…' : 'Đọc phiếu và kiểm tra hợp đồng'}</button>
        <p className="text-xs text-zinc-500">Đọc phiếu chưa ghi nhận thanh toán. Chỉ xác nhận thu tiền sau khi nhận tiền mặt; hệ thống kiểm tra quyền xử lý của đúng cửa hàng.</p>
      </section>
      <section className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-700 dark:bg-zinc-900 space-y-4">
        <h2 className="text-base font-semibold">Tra cứu đơn thuê / cọc nút &amp; Bàn giao tại cửa hàng</h2>
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <input
            type="text"
            value={lookupId}
            onChange={(e) => setLookupId(e.target.value)}
            placeholder="Mã hợp đồng (rentalId) *"
            className="rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2 text-sm outline-none focus:border-[#287DA8] dark:border-zinc-700 dark:bg-zinc-800"
          />
          <input
            type="text"
            value={chargeId}
            onChange={(e) => setChargeId(e.target.value)}
            placeholder="Mã yêu cầu thu (chargeId nếu thu tiền mặt)"
            className="rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2 text-sm outline-none focus:border-[#287DA8] dark:border-zinc-700 dark:bg-zinc-800"
          />
          <input
            type="text"
            value={voucherToken}
            onChange={(e) => setVoucherToken(e.target.value)}
            placeholder="Mã voucher QR (nếu có)"
            className="rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2 text-sm outline-none focus:border-[#287DA8] dark:border-zinc-700 dark:bg-zinc-800"
          />
          <button
            type="button"
            disabled={previewLoading}
            onClick={() => void handlePreview(lookupId)}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#287DA8] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1f6589] disabled:opacity-50"
          >
            <Search className="w-4 h-4" />
            <span>{previewLoading ? 'Đang kiểm tra…' : 'Kiểm tra & Bàn giao'}</span>
          </button>
        </div>

        {preview && (
          <div className="rounded-xl border border-sky-200 bg-sky-50/60 p-4 space-y-3 dark:border-sky-900 dark:bg-sky-950/20">
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <p>Hợp đồng: <strong>#{preview.rentalId}</strong> · Trạng thái: <strong>{preview.status}</strong></p>
              <p>Số lượng nút cần bàn giao: <strong>{preview.buttonQuantity || 1}</strong></p>
            </div>
            <div className="flex flex-wrap gap-2 text-xs">
              <button
                type="button"
                onClick={() => setHandoverMode('IMMEDIATE')}
                className={`rounded-lg border px-3 py-1.5 font-semibold ${handoverMode === 'IMMEDIATE' ? 'border-[#287DA8] bg-[#287DA8] text-white' : 'border-zinc-200 bg-white dark:border-zinc-700 dark:bg-zinc-900'}`}
              >
                Bàn giao nút ngay tại cửa hàng
              </button>
              <button
                type="button"
                onClick={() => setHandoverMode('DEFERRED')}
                className={`rounded-lg border px-3 py-1.5 font-semibold ${handoverMode === 'DEFERRED' ? 'border-[#287DA8] bg-[#287DA8] text-white' : 'border-zinc-200 bg-white dark:border-zinc-700 dark:bg-zinc-900'}`}
              >
                Thu tiền trước, bàn giao sau
              </button>
            </div>
            {handoverMode === 'IMMEDIATE' && Array.isArray(preview.availableButtons) && (
              <div className="space-y-1.5 text-xs">
                <p className="font-semibold">Chọn nút bấm trong kho cửa hàng:</p>
                <div className="flex flex-wrap gap-2">
                  {preview.availableButtons.map((btn: any) => {
                    const bid = String(btn.buttonId || btn.id);
                    const checked = selectedButtons.includes(bid);
                    return (
                      <button
                        key={bid}
                        type="button"
                        onClick={() => setSelectedButtons(prev => checked ? prev.filter(x => x !== bid) : [...prev, bid])}
                        className={`rounded-lg border px-3 py-1.5 font-medium ${checked ? 'border-emerald-600 bg-emerald-50 text-emerald-700' : 'border-zinc-200 bg-white dark:border-zinc-700 dark:bg-zinc-900'}`}
                      >
                        {btn.serialNumber || btn.buttonCode || `#${bid}`}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            {walletShortfall && walletShortfall > 0 && (
              <div className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900 space-y-2">
                <p className="flex items-center gap-1.5 font-semibold">
                  <Wallet className="w-4 h-4" />
                  Ví cửa hàng chưa đủ tiền để thanh toán hộ. Thiếu: {walletShortfall.toLocaleString('vi-VN')} ₫
                </p>
                <StoreWalletTopup initialAmount={Math.max(10000, walletShortfall)} onSuccess={() => void handlePreview(lookupId)} />
              </div>
            )}
            {receipt && (
              <p className="flex items-center gap-1.5 text-sm font-semibold text-emerald-700">
                <CheckCircle2 className="w-4 h-4" />
                Đã xác nhận thu tiền &amp; bàn giao nút thành công!
              </p>
            )}
            <div className="flex justify-end">
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleConfirm()}
                className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {submitting ? 'Đang xử lý…' : 'Xác nhận thu tiền & Bàn giao nút'}
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Danh sách đơn đặt / cọc nút tại cửa hàng */}
      <section className="overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-sm dark:border-zinc-700 dark:bg-zinc-900">
        <div className="border-b border-zinc-200 px-5 py-4 dark:border-zinc-700">
          <h2 className="text-base font-semibold">Danh sách đơn đặt / cọc nút bấm ({orders.length})</h2>
        </div>
        <div className="overflow-x-auto">
          {ordersError && <p role="alert" className="m-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">{ordersError}</p>}
          <table className="w-full min-w-[820px] text-left text-sm">
            <thead>
              <tr className="border-b border-zinc-200 bg-slate-50 text-xs font-medium text-slate-600 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                <th className="px-5 py-3.5">Mã hợp đồng</th>
                <th className="px-5 py-3.5">Khách hàng</th>
                <th className="px-5 py-3.5">Gói thuê</th>
                <th className="px-5 py-3.5 text-right">Tổng tiền</th>
                <th className="px-5 py-3.5 text-center">Trạng thái</th>
                <th className="px-5 py-3.5 text-right">Hành động</th>
              </tr>
            </thead>
            <tbody>
              {orders.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-10 text-center text-zinc-500">
                    {loading ? 'Đang tải danh sách đơn nút bấm…' : ordersError ? 'Chưa có dữ liệu để hiển thị.' : 'Chưa có đơn đặt/cọc nút nào được ghi nhận cho cửa hàng này.'}
                  </td>
                </tr>
              ) : (
                orders.map((row: any) => {
                  const rid = String(row.rentalId || row.id || '');
                  return (
                    <tr key={rid} className="border-b border-zinc-200/80 last:border-0 hover:bg-slate-50/70 dark:border-zinc-800 dark:hover:bg-zinc-800/50">
                      <td className="px-5 py-4 font-semibold">#{row.rentalCode || rid}</td>
                      <td className="px-5 py-4">
                        <p className="font-medium">{row.recipientName || row.customer?.fullName || row.customer?.user?.fullName || 'Chưa có tên người nhận'}</p>
                        <p className="text-xs text-zinc-500">{row.recipientPhone || row.customer?.phone || row.customer?.user?.phone || 'Chưa có số điện thoại'}</p>
                        {(row.deliveryAddress || row.shippingAddress) && <p className="mt-1 max-w-xs break-words text-xs text-zinc-500">Địa chỉ: {row.deliveryAddress || row.shippingAddress}</p>}
                        {row.note && <p className="mt-1 max-w-xs break-words text-xs text-zinc-500">Ghi chú: {row.note}</p>}
                      </td>
                      <td className="px-5 py-4">{row.packageName || row.package?.packageName || 'Gói thuê nút'}</td>
                      <td className="px-5 py-4 text-right font-semibold tabular-nums">
                        {Number(row.totalAmount || row.totalRentAmount || 0).toLocaleString('vi-VN')} ₫
                      </td>
                      <td className="px-5 py-4 text-center">
                        <span className="inline-flex rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-xs font-semibold text-sky-700">
                          {({ PENDING_PAYMENT: 'Chờ thanh toán', PAID: 'Đã thanh toán', PENDING_HANDOVER: 'Chờ bàn giao', ACTIVE: 'Đang sử dụng', EXPIRED: 'Hết hạn', CANCELLED: 'Đã hủy', COMPLETED: 'Đã hoàn tất' } as Record<string, string>)[row.status] || 'Đang cập nhật'}
                        </span>
                        <p className="mt-1 text-xs text-zinc-500">{['CASH_STORE', 'CASH', 'COD'].includes(String(row.paymentMethod || '').toUpperCase()) ? 'Thanh toán tiền mặt tại cửa hàng' : String(row.paymentMethod || '').toUpperCase() === 'PAYOS' ? 'Chuyển khoản trực tuyến' : 'Chưa có thông tin cách thanh toán'}</p>
                      </td>
                      <td className="px-5 py-4 text-right">
                        <button
                          type="button"
                          onClick={() => { setLookupId(rid); void handlePreview(rid); }}
                          className="rounded-lg bg-[#287DA8] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1f6589]"
                        >
                          Bàn giao nút
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
};
