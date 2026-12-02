import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, ExternalLink, Loader2, RefreshCw, XCircle } from 'lucide-react';
import { api } from '../../services/api';
import { financeError } from '../../services/store-finance-flow';
import { createStorePlanFlow, eligibleStorePayosPlan, storePlanCheckoutUrl, type StoreServicePlan } from '../../services/store-service-plans';
import { getApiRetryUntil } from '../../services/request-backoff';
import { BankError, BankPaymentQr, BankCopy, bankButton } from '../common/BankingPrimitives';
import { primaryButton } from '../../pages/operations/OperationPrimitives';
import { subscriptionMoney } from '../../services/store-subscription-overview';
import { notifyCatalogChanged } from '../../services/catalog-sync';

const flow = createStorePlanFlow(api);
type Payment = { planId: string; chargeId?: string; checkoutUrl?: string; amount?: number; qrCode?: string; orderCode?: string };
export const StorePlanPayosPayment: React.FC<{
  scope: string; storeId: string | null; selected: StoreServicePlan | null; catalog: StoreServicePlan[];
  disabled: boolean; isWalletBusy: () => boolean; onOutstandingChange: (planId: string | null) => void; onConfirmed: () => void;
}> = ({ scope, storeId, selected, catalog, disabled, isWalletBusy, onOutstandingChange, onConfirmed }) => {
  const key = `smart_order_service_payos:${scope}`;
  const [payment, setPayment] = useState<Payment | null>(() => {
    try { const item = JSON.parse(sessionStorage.getItem(key) || 'null'); return item && /^[1-9]\d*$/.test(item.planId) ? item : null; } catch { return null; }
  });
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [manualChecking, setManualChecking] = useState(false);
  const [error, setError] = useState('');
  const running = useRef(false);
  const alive = useRef(true);
  const confirmed = useRef(false);
  const confirmedCallback = useRef(onConfirmed); confirmedCallback.current = onConfirmed;
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const save = (value: Payment | null) => {
    setPayment(value);
    try { if (value) sessionStorage.setItem(key, JSON.stringify(value)); else sessionStorage.removeItem(key); } catch { /* Memory fallback. */ }
  };
  useEffect(() => { onOutstandingChange(payment?.planId || null); }, [payment, onOutstandingChange]);
  const check = useCallback(async (manual = false) => {
    if (!payment?.chargeId || !storeId || running.current) return;
    running.current = true; setBusy(true); setManualChecking(manual);
    try {
      const result = await flow.charge(storeId, payment.chargeId);
      if (!alive.current) return;
      setStatus(result.status); setError('');
      if (result.status === 'PAID' && !confirmed.current) { confirmed.current = true; save(null); notifyCatalogChanged(); confirmedCallback.current(); }
      else if (['CANCELLED', 'CANCELED', 'EXPIRED', 'FAILED'].includes(result.status)) save(null);
    } catch (error) { if (alive.current) setError(financeError(error)); }
    finally { running.current = false; if (alive.current) { setBusy(false); setManualChecking(false); } }
  }, [payment?.chargeId, storeId]);
  useEffect(() => { if (payment?.chargeId) void check(); }, [check]);
  useEffect(() => {
    if (!payment?.chargeId || error || status !== 'PENDING') return;
    const update = () => { if (document.visibilityState === 'visible' && !getApiRetryUntil()) void check(); };
    const timer = window.setInterval(update, 15000); window.addEventListener('focus', update);
    return () => { window.clearInterval(timer); window.removeEventListener('focus', update); };
  }, [payment?.chargeId, status, error, check]);
  const start = async () => {
    if (!storeId || !selected || disabled || isWalletBusy() || payment || running.current || !eligibleStorePayosPlan(catalog, selected.planId)) return;
    running.current = true; setBusy(true); setError(''); confirmed.current = false;
    // Persist an unresolved attempt BEFORE POST: renew-charge does not have an
    // idempotent create contract. Never automatically repeat this request.
    onOutstandingChange(selected.planId);
    let dispatched = false;
    try {
      const latest = await flow.plans();
      if (!alive.current) return;
      if (!eligibleStorePayosPlan(latest, selected.planId)) throw new Error('Gói thanh toán qua PayOS vừa thay đổi. Vui lòng tải lại danh mục.');
      const returnUrl = `${window.location.origin}/store/service-plans`;
      save({ planId: selected.planId });
      dispatched = true;
      const result = await flow.createPayosCharge(returnUrl, returnUrl, selected.planId);
      if (!alive.current) return;
      save({ ...result, planId: selected.planId });
      setStatus('PENDING');
    } catch (error) { if (alive.current) { if (!dispatched) { save(null); onOutstandingChange(null); } setError(financeError(error)); } }
    finally { running.current = false; if (alive.current) setBusy(false); }
  };
  const cancel = () => {
    if (busy) return;
    save(null);
    setStatus(null);
    setError('');
    onOutstandingChange(null);
  };
  const eligible = selected && eligibleStorePayosPlan(catalog, selected.planId);
  const checkoutUrl = (status === 'PENDING' || (!status && payment?.checkoutUrl)) && !error ? storePlanCheckoutUrl(payment?.checkoutUrl) : null;
  if (!eligible && !payment && status !== 'PAID') return null;
  return <section className="rounded-2xl border border-sky-200 bg-sky-50/40 p-3 text-zinc-900 dark:border-sky-900 dark:bg-sky-950/20 dark:text-zinc-100" aria-label="Thanh toán gói dịch vụ qua PayOS">
    <div className={payment ? 'hidden' : 'flex items-center justify-between gap-2'}>
      <h2 className="font-semibold text-zinc-900 dark:text-zinc-100">Thanh toán trực tiếp qua PayOS</h2>
      <span className="rounded-full bg-sky-100 px-2.5 py-0.5 text-xs font-semibold text-sky-800 dark:bg-sky-900/60 dark:text-sky-300">Cổng thanh toán QR</span>
    </div>
    <p className={payment ? 'hidden' : 'mt-2 text-sm leading-6 text-zinc-500 dark:text-zinc-400'}>
      {eligible ? `${selected!.planName} · ${subscriptionMoney(selected!.price)} / ${selected!.durationDays} ngày. Hỗ trợ quét mã QR ngân hàng hoặc chuyển khoản trực tiếp.` : 'Theo dõi yêu cầu thanh toán gói duy trì gian hàng đã tạo.'}
    </p>

    {selected && !payment && status !== 'PAID' && (
      <div className="mt-4 grid grid-cols-3 gap-3 rounded-xl border border-sky-200/60 bg-white/80 p-3.5 text-center dark:border-sky-800/60 dark:bg-zinc-900/80">
        <div>
          <span className="text-xs text-zinc-500 dark:text-zinc-400">Gói dịch vụ</span>
          <p className="mt-1 font-semibold text-zinc-900 dark:text-zinc-100 text-sm truncate">{selected.planName}</p>
        </div>
        <div>
          <span className="text-xs text-zinc-500 dark:text-zinc-400">Số tiền thanh toán</span>
          <p className="mt-1 font-bold text-[#287DA8] dark:text-sky-300 text-sm">{subscriptionMoney(selected.price)}</p>
        </div>
        <div>
          <span className="text-xs text-zinc-500 dark:text-zinc-400">Thời hạn</span>
          <p className="mt-1 text-sm font-medium text-zinc-700 dark:text-zinc-300">{selected.durationDays} ngày</p>
        </div>
      </div>
    )}

    <div className="mt-3"><BankError message={error} /></div>

    {busy && !payment && (
      <div className="mt-4 flex items-center gap-3 rounded-xl border border-sky-200 bg-white p-4 shadow-sm dark:border-sky-800 dark:bg-zinc-900">
        <Loader2 size={20} className="motion-safe:animate-spin text-[#287DA8]" />
        <div>
          <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">Đang khởi tạo thanh toán PayOS...</p>
          <p className="text-xs text-zinc-500">Hệ thống đang kết nối đến cổng thanh toán PayOS để tạo mã thanh toán. Vui lòng đợi trong giây lát.</p>
        </div>
      </div>
    )}

    {status === 'PAID' && (
      <div className="mt-4 flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-300">
        <CheckCircle2 size={20} className="text-emerald-600" />
        <div>
          <p className="text-sm font-semibold">Thanh toán thành công!</p>
          <p className="text-xs">Server đã xác nhận khoản thu đã thanh toán. Đang cập nhật thời hạn gói của cửa hàng.</p>
        </div>
      </div>
    )}

    {payment && !payment.chargeId && !busy && (
      <p role="alert" className="mt-3 text-sm leading-6 text-amber-900 dark:text-amber-300">
        Yêu cầu tạo thanh toán chưa có kết quả xác nhận. Không tạo hoặc thanh toán thêm yêu cầu khác; hãy kiểm tra gói đã đăng ký và liên hệ hỗ trợ để lấy lại khoản thu.
      </p>
    )}

    {payment?.chargeId && status !== 'PAID' && (
      <div className="rounded-xl border border-sky-100 bg-white/90 p-3 shadow-sm dark:border-sky-900/60 dark:bg-zinc-900/90">
        <div className="flex items-center justify-between text-xs text-zinc-500">
          <span className="font-mono">Mã khoản thu: #{payment.chargeId}</span>
          <span className="inline-flex items-center gap-1.5 font-medium text-sky-700 dark:text-sky-300">
            <span className="h-2 w-2 rounded-full bg-sky-500 motion-safe:animate-pulse" />
            {status === 'PENDING' ? 'Đang chờ thanh toán' : 'Đang kiểm tra trạng thái'}
          </span>
        </div>
        <p className="mt-2 text-xl font-bold tabular-nums text-zinc-900 dark:text-zinc-100">
          {subscriptionMoney(payment.amount || selected?.price || 0)}
        </p>
        {payment.qrCode ? <div className="mt-3 grid items-center gap-5 sm:grid-cols-[auto_minmax(0,1fr)]">
          <div className="mx-auto rounded-2xl border-2 border-dashed border-sky-200 bg-white p-2 [&>div]:mt-0"><BankPaymentQr value={payment.qrCode} /></div>
          <div className="space-y-3">
          <p className="text-sm font-semibold">{selected?.planName || 'Thanh toán gói dịch vụ'}</p>
          <p className="text-sm text-zinc-500">Mở ứng dụng ngân hàng hoặc ví để quét mã thanh toán</p>
          {payment.orderCode && <p className="mt-2 text-xs">Mã thanh toán: <BankCopy value={payment.orderCode} label="mã thanh toán" /></p>}
          <p role="status" className="mt-2 text-xs text-zinc-500">Tự động cập nhật khi hệ thống xác nhận thanh toán.</p>
          </div>
        </div> : <p role="alert" className="mt-3 text-sm text-amber-700">Hệ thống chưa cung cấp mã QR cho khoản thu này. Vui lòng mở trang thanh toán bên dưới để kiểm tra.</p>}
      </div>
    )}

    <div className="mt-3 flex flex-wrap gap-2">
      {!payment && eligible && status !== 'PAID' && (
        <button type="button" disabled={busy || disabled} className={`${primaryButton} min-h-11 text-sm`} onClick={start}>
          {busy && <Loader2 size={16} className="motion-safe:animate-spin" />}
          Tạo thanh toán PayOS
        </button>
      )}
      {checkoutUrl && (
        <a href={checkoutUrl} target="_blank" rel="noopener noreferrer" className={`${primaryButton} min-h-11 text-sm`}>
          Mở thanh toán PayOS
          <ExternalLink size={16} />
        </a>
      )}
      {payment?.chargeId && (
        <button type="button" disabled={busy} className={bankButton} onClick={() => void check(true)}>
          <RefreshCw size={16} className={manualChecking ? 'motion-safe:animate-spin' : ''} />
          Kiểm tra thanh toán
        </button>
      )}
      {payment && status !== 'PAID' && (
        <button type="button" disabled={busy} className={bankButton} onClick={cancel}>
          <XCircle size={16} />
          Hủy thanh toán
        </button>
      )}
    </div>
    <p className="mt-3 text-xs leading-5 text-zinc-500 dark:text-zinc-400">
      Chỉ thanh toán một yêu cầu. Gói có hiệu lực theo xác nhận từ hệ thống; tạo liên kết hoặc quay lại từ PayOS chưa phải là xác nhận đã thanh toán.
    </p>
  </section>;
};
