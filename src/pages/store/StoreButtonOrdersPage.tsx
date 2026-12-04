import React, { useState } from 'react';
import { CheckCircle2, Cpu, QrCode, Search, Wallet } from 'lucide-react';
import { toast } from '../../context/ToastContext';
import { useAuth } from '../../context/AuthContext';
import { rentalsService } from '../../services/rentals.service';
import { financeStoreId } from '../../services/store-finance-flow';
import { StoreWalletTopup } from '../../components/store/StoreWalletTopup';
import { StoreRentalInbox } from '../../components/store/StoreRentalInbox';

const ID_RE = /^[1-9]\d{0,18}$/;
const TOKEN_RE = /^[a-f0-9]{64}$/;

const rentalStatusLabel = (status?: string) => {
  const s = String(status || '').toUpperCase();
  return ({
    PENDING_PAYMENT: 'Chờ thanh toán',
    PAID_PENDING_HANDOVER: 'Đã thanh toán · Chờ bàn giao',
    PENDING_HANDOVER: 'Đã thanh toán · Chờ bàn giao',
    PAID: 'Đã thanh toán',
    ACTIVE: 'Đang hoạt động',
    CANCELLED: 'Đã hủy',
    EXPIRED: 'Hết hạn',
    OVERDUE: 'Quá hạn',
  } as Record<string, string>)[s] || status || '—';
};

export const StoreButtonOrdersPage: React.FC = () => {
  const { user } = useAuth();
  const storeId = financeStoreId(user);
  const [qrInput, setQrInput] = useState('');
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
  const [recentProcessed, setRecentProcessed] = useState<any[]>([]);

  const handleQrPaste = (raw: string) => {
    setQrInput(raw);
    try {
      const parsed = JSON.parse(raw.trim());
      if (parsed && typeof parsed === 'object') {
        const rid = String(parsed.rentalId || '');
        const cid = String(parsed.chargeId || '');
        const tok = String(parsed.voucherToken || parsed.token || '');
        if (rid) setLookupId(rid);
        if (cid) setChargeId(cid);
        if (tok) setVoucherToken(tok);
        if (ID_RE.test(rid)) void handlePreview(rid);
      }
    } catch {
      // Plain text input; user can fill fields manually.
    }
  };

  const handlePreview = async (rentalIdToCheck: string) => {
    const rid = rentalIdToCheck.trim();
    if (!storeId || !ID_RE.test(rid)) {
      toast.error('Mã hợp đồng (rentalId) phải là số nguyên dương.');
      return;
    }
    setPreviewLoading(true);
    setWalletShortfall(null);
    setReceipt(null);
    try {
      const data = await rentalsService.getHandoverPreview(storeId, rid);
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
    if (submitting) return;
    if (preview?.paymentStatus === 'PAID' || ['PAID', 'PENDING_HANDOVER', 'ACTIVE'].includes(String(preview?.status || '').toUpperCase())) {
      toast.error('Hợp đồng này đã thanh toán. Không xác nhận thu tiền mặt thêm lần nữa.');
      return;
    }
    const rid = lookupId.trim();
    const cid = chargeId.trim();
    const tok = voucherToken.trim();
    if (!storeId || !ID_RE.test(rid)) {
      toast.error('Mã hợp đồng (rentalId) không hợp lệ.');
      return;
    }
    if (!ID_RE.test(cid)) {
      toast.error('Mã khoản thu (chargeId) phải là số nguyên dương.');
      return;
    }
    if (!TOKEN_RE.test(tok)) {
      toast.error('Mã token QR (voucherToken) phải gồm đúng 64 ký tự hex (a-f, 0-9).');
      return;
    }
    if (handoverMode === 'IMMEDIATE' && selectedButtons.length === 0) {
      toast.error('Vui lòng chọn ít nhất 1 nút bấm trong kho để bàn giao.');
      return;
    }
    setSubmitting(true);
    setWalletShortfall(null);
    try {
      const payload = handoverMode === 'IMMEDIATE'
        ? { chargeId: cid, voucherToken: tok, handover: 'IMMEDIATE' as const, buttonIds: selectedButtons }
        : { chargeId: cid, voucherToken: tok, handover: 'DEFERRED' as const };
      const res = await rentalsService.confirmCashCollection(storeId, rid, payload);
      setReceipt(res);
      setRecentProcessed(prev => [{
        rentalId: rid,
        rentalCode: preview?.rentalCode || rid,
        chargeId: cid,
        handover: handoverMode,
        buttonCount: handoverMode === 'IMMEDIATE' ? selectedButtons.length : 0,
        receiptId: res?.receiptId || res?.id,
        at: new Date().toLocaleTimeString('vi-VN'),
      }, ...prev.filter(x => x.rentalId !== rid)]);
      toast.success('Đã xác nhận thu tiền & bàn giao nút bấm thành công!');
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

  return (
    <main className="mx-auto max-w-[1400px] space-y-6 p-4 text-zinc-900 dark:text-zinc-100">
      <header>
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <Cpu className="w-6 h-6 text-[#287DA8]" />
          <span>Đơn nút bấm trực tiếp</span>
        </h1>
        <p className="mt-1 text-sm text-zinc-500">
          Thu tiền mặt hộ khách tại quầy (trừ ví cửa hàng) &amp; bàn giao nút bấm từ kho cửa hàng theo đúng hợp đồng thuê.
        </p>
      </header>

      {storeId && <StoreRentalInbox key={storeId} storeId={storeId} onSelect={row => {
        setLookupId(String(row.rentalId)); setChargeId(String(row.chargeId || '')); setVoucherToken(''); setQrInput(''); setPreview(null); setReceipt(null);
        void handlePreview(String(row.rentalId));
      }} />}
      {/* Quét QR / Tra cứu hợp đồng & Bàn giao */}
      <section className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-700 dark:bg-zinc-900 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold flex items-center gap-2">
            <QrCode className="w-4 h-4 text-[#287DA8]" />
            <span>Tra cứu hợp đồng &amp; Bàn giao nút tại cửa hàng</span>
          </h2>
          <span className="text-xs text-zinc-500">Hỗ trợ dán trực tiếp dữ liệu QR Cash Voucher từ khách hàng</span>
        </div>

        <input name="storebuttonorderspage-dan-chuoi-json-tu-qr-cash-vo-1"
          type="text"
          value={qrInput}
          onChange={(e) => handleQrPaste(e.target.value)}
          placeholder='Dán chuỗi JSON từ QR Cash Voucher của khách (VD: {"rentalId":"...","chargeId":"...","voucherToken":"..."}) để tự điền nhanh'
          className="w-full rounded-xl border border-sky-200 bg-sky-50/40 px-3.5 py-2.5 text-xs font-mono outline-none focus:border-[#287DA8] dark:border-sky-900 dark:bg-sky-950/20"
        />

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <input name="storebuttonorderspage-ma-hop-dong-rentalid-2"
            type="text"
            value={lookupId}
            onChange={(e) => setLookupId(e.target.value)}
            placeholder="Mã hợp đồng (rentalId) *"
            className="rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2 text-sm outline-none focus:border-[#287DA8] dark:border-zinc-700 dark:bg-zinc-800"
          />
          <input name="storebuttonorderspage-ma-khoan-thu-chargeid-3"
            type="text"
            value={chargeId}
            onChange={(e) => setChargeId(e.target.value)}
            placeholder="Mã khoản thu (chargeId) *"
            className="rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2 text-sm outline-none focus:border-[#287DA8] dark:border-zinc-700 dark:bg-zinc-800"
          />
          <input name="storebuttonorderspage-token-qr-64-ky-tu-hex-4"
            type="text"
            value={voucherToken}
            onChange={(e) => setVoucherToken(e.target.value)}
            placeholder="Token QR (64 ký tự hex) *"
            className="rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2 text-sm font-mono outline-none focus:border-[#287DA8] dark:border-zinc-700 dark:bg-zinc-800"
          />
          <button
            type="button"
            disabled={previewLoading}
            onClick={() => void handlePreview(lookupId)}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#287DA8] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1f6589] disabled:opacity-50"
          >
            <Search className="w-4 h-4" />
            <span>{previewLoading ? 'Đang kiểm tra…' : 'Kiểm tra kho & hợp đồng'}</span>
          </button>
        </div>

        {preview && (
          <div className="rounded-xl border border-sky-200 bg-sky-50/60 p-4 space-y-4 dark:border-sky-900 dark:bg-sky-950/20">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-sky-200/80 pb-3 dark:border-sky-900/60">
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold text-zinc-900 dark:text-white">Hợp đồng #{preview.rentalCode || preview.rentalId}</span>
                <span className="rounded-full border border-sky-200 bg-white px-2.5 py-0.5 text-xs font-semibold text-[#287DA8] dark:border-sky-800 dark:bg-zinc-900">
                  {rentalStatusLabel(preview.status)}
                </span>
              </div>
              <button
                type="button"
                onClick={() => { setPreview(null); setReceipt(null); setWalletShortfall(null); }}
                className="text-xs font-semibold text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
              >
                Đóng tra cứu
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm">
              <div>
                <p className="text-xs text-zinc-500">Khách hàng / Người nhận</p>
                <p className="font-semibold">{preview.recipientName || preview.customer?.fullName || 'Chưa ghi nhận'}</p>
                {(preview.recipientPhone || preview.customer?.phone) && <p className="text-xs text-zinc-500 tabular-nums">{preview.recipientPhone || preview.customer?.phone}</p>}
              </div>
              <div>
                <p className="text-xs text-zinc-500">Gói thuê &amp; Tổng tiền</p>
                <p className="font-semibold">{preview.packageName || preview.package?.packageName || 'Gói thuê nút'}</p>
                {preview.totalAmount != null && <p className="text-xs font-semibold text-[#287DA8] tabular-nums">{Number(preview.totalAmount).toLocaleString('vi-VN')} ₫</p>}
              </div>
              <div>
                <p className="text-xs text-zinc-500">Số lượng nút cần bàn giao</p>
                <p className="font-semibold">{preview.buttonQuantity || 1} nút</p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2 text-xs">
              <button
                type="button"
                onClick={() => setHandoverMode('IMMEDIATE')}
                className={`rounded-lg border px-3 py-2 font-semibold ${handoverMode === 'IMMEDIATE' ? 'border-[#287DA8] bg-[#287DA8] text-white' : 'border-zinc-200 bg-white dark:border-zinc-700 dark:bg-zinc-900'}`}
              >
                Thu tiền &amp; Bàn giao nút ngay tại quầy
              </button>
              <button
                type="button"
                onClick={() => setHandoverMode('DEFERRED')}
                className={`rounded-lg border px-3 py-2 font-semibold ${handoverMode === 'DEFERRED' ? 'border-[#287DA8] bg-[#287DA8] text-white' : 'border-zinc-200 bg-white dark:border-zinc-700 dark:bg-zinc-900'}`}
              >
                Thu tiền trước, bàn giao nút sau
              </button>
            </div>

            {handoverMode === 'IMMEDIATE' && (
              <div className="space-y-2 text-xs">
                <p className="font-semibold">
                  Chọn nút bấm khả dụng trong kho cửa hàng ({Array.isArray(preview.availableButtons) ? preview.availableButtons.length : 0} nút):
                </p>
                {Array.isArray(preview.availableButtons) && preview.availableButtons.length > 0 ? (
                  <div className="flex flex-wrap gap-2">
                    {preview.availableButtons.map((btn: any) => {
                      const bid = String(btn.buttonId || btn.id);
                      const checked = selectedButtons.includes(bid);
                      return (
                        <button
                          key={bid}
                          type="button"
                          onClick={() => setSelectedButtons(prev => checked ? prev.filter(x => x !== bid) : [...prev, bid])}
                          className={`rounded-lg border px-3 py-1.5 font-medium ${checked ? 'border-emerald-600 bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300' : 'border-zinc-200 bg-white dark:border-zinc-700 dark:bg-zinc-900'}`}
                        >
                          {btn.serialNumber || btn.buttonCode || `#${bid}`}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-amber-700">Kho cửa hàng chưa có nút trống khả dụng để bàn giao ngay.</p>
                )}
              </div>
            )}

            {walletShortfall && walletShortfall > 0 && (
              <div className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900 space-y-2">
                <p className="flex items-center gap-1.5 font-semibold">
                  <Wallet className="w-4 h-4" />
                  Ví cửa hàng chưa đủ số dư để thanh toán hộ. Số tiền thiếu: {walletShortfall.toLocaleString('vi-VN')} ₫
                </p>
                <StoreWalletTopup initialAmount={Math.max(10000, walletShortfall)} onSuccess={() => void handlePreview(lookupId)} />
              </div>
            )}

            {receipt && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800 flex items-center gap-2 font-semibold">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>Đã thu tiền hộ &amp; ghi nhận biên lai #{receipt.receiptId || receipt.id || 'mới'} thành công!</span>
              </div>
            )}

            <div className="flex justify-end">
              <button
                type="button"
                disabled={submitting || preview?.paymentStatus === 'PAID' || ['PAID', 'PENDING_HANDOVER', 'ACTIVE'].includes(String(preview?.status || '').toUpperCase())}
                onClick={() => void handleConfirm()}
                className="rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {submitting ? 'Đang xử lý…' : 'Xác nhận thu tiền & Bàn giao nút'}
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Lịch sử xử lý trong phiên */}
      <section className="overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-sm dark:border-zinc-700 dark:bg-zinc-900">
        <div className="border-b border-zinc-200 px-5 py-4 dark:border-zinc-700">
          <h2 className="text-base font-semibold">Đơn nút bấm đã xử lý trong phiên ({recentProcessed.length})</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[700px] text-left text-sm">
            <thead>
              <tr className="border-b border-zinc-200 bg-slate-50 text-xs font-medium text-slate-600 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                <th className="px-5 py-3.5">Hợp đồng</th>
                <th className="px-5 py-3.5">Mã khoản thu</th>
                <th className="px-5 py-3.5">Hình thức bàn giao</th>
                <th className="px-5 py-3.5">Biên lai</th>
                <th className="px-5 py-3.5 text-right">Thời gian</th>
              </tr>
            </thead>
            <tbody>
              {recentProcessed.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-5 py-10 text-center text-zinc-500">
                    Nhập mã hợp đồng hoặc dán mã QR Cash Voucher ở trên để kiểm tra và bàn giao nút cho khách.
                  </td>
                </tr>
              ) : (
                recentProcessed.map((row) => (
                  <tr key={row.rentalId} className="border-b border-zinc-200/80 last:border-0 dark:border-zinc-800">
                    <td className="px-5 py-3.5 font-semibold">#{row.rentalCode}</td>
                    <td className="px-5 py-3.5 font-mono text-xs">#{row.chargeId}</td>
                    <td className="px-5 py-3.5">{row.handover === 'IMMEDIATE' ? `Bàn giao ngay (${row.buttonCount} nút)` : 'Bàn giao sau'}</td>
                    <td className="px-5 py-3.5 font-semibold text-emerald-700">#{row.receiptId || 'Đã ghi nhận'}</td>
                    <td className="px-5 py-3.5 text-right text-zinc-500">{row.at}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
};
