import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { useLocation } from 'react-router-dom';
import { CreditCard, Info, RefreshCw, WalletCards } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { api } from '../../services/api';
import { card } from '../operations/OperationPrimitives';
import { BankAccountManager } from '../../components/common/BankAccountManager';
import { StoreSubscriptionPayments } from '../../components/store/StoreSubscriptionPayments';
import { StoreRegisteredPeriods } from '../../components/store/StoreRegisteredPeriods';
import { createStoreFinanceFlow, financeError, financeStoreId } from '../../services/store-finance-flow';
import { subscriptionDateLabel, subscriptionMoney, subscriptionNumber, subscriptionOverview, validateStoreSubscription } from '../../services/store-subscription-overview';

const flow = createStoreFinanceFlow(api);
const secondaryButton = 'inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm font-medium text-zinc-700 disabled:opacity-40 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200';
export function financeViewForHash(hash: string, search = '') {
  if (hash === '#subscription-payments') return 'payments';
  if (['#store-bank-accounts', '#store-bank-verification-history', '#bank-verification-title'].includes(hash)) return 'banks';
  if (!hash && /(?:^|[?&])status=(success|cancelled)(?:&|$)/.test(search)) return 'banks';
  return 'current';
}
export const StoreFinancePage: React.FC = () => {
  const { user } = useAuth();
  const { hash, search = '' } = useLocation();
  const view = financeViewForHash(hash, search);
  const storeId = financeStoreId(user);
  const scope = String(user?.id || '') + ':' + String(storeId || '');
  if (view === 'banks') return <main className="mx-auto w-full max-w-6xl space-y-6 px-4 py-7 sm:px-6">{user?.role === 'STORE_OWNER' ? <BankAccountManager key={scope} mode="store" storeId={storeId} /> : <p>Tài khoản ngân hàng được quản lý bởi chủ cửa hàng.</p>}</main>;
  return <StoreSubscriptionWorkspace key={scope} scope={scope} storeId={storeId} view={view} canManageBanks={user?.role === 'STORE_OWNER'} />;
};
const StoreSubscriptionWorkspace: React.FC<{ scope: string; storeId: string | null; view: 'current' | 'payments'; canManageBanks: boolean }> = ({ scope, storeId, view, canManageBanks }) => {
  const [subscription, setSubscription] = useState<any>(null);
  const [subscriptionLoading, setSubscriptionLoading] = useState(true);
  const [subscriptionError, setSubscriptionError] = useState('');
  const [historyRefresh, setHistoryRefresh] = useState(0);
  const [now, setNow] = useState(Date.now());
  const subscriptionRequest = useRef(0);
  const reducedMotion = useReducedMotion();
  const loadSubscription = useCallback(async () => {
    const ticket = ++subscriptionRequest.current;
    setSubscriptionLoading(true);
    try {
      const next = validateStoreSubscription(await flow.currentSubscription(), storeId);
      if (ticket === subscriptionRequest.current) { setSubscription(next); setSubscriptionError(''); }
    } catch (error) { if (ticket === subscriptionRequest.current) setSubscriptionError(financeError(error, 'Chưa tải được gói dịch vụ.')); }
    finally { if (ticket === subscriptionRequest.current) setSubscriptionLoading(false); }
  }, [storeId]);
  useEffect(() => { void loadSubscription(); return () => { subscriptionRequest.current++; }; }, [loadSubscription]);
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 60000); return () => window.clearInterval(timer); }, []);
  const planOverview = subscriptionOverview(subscription, now);
  const price = subscriptionNumber(subscription?.plan?.price);
  const duration = subscriptionNumber(subscription?.plan?.durationDays);
  const maxProducts = subscriptionNumber(subscription?.plan?.maxProducts);
  const entrance = reducedMotion ? {} : { initial: { opacity: 0, y: 8 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.2 } };
  const heading = view === 'payments' ? { title: 'Chi phí & lịch sử đóng tiền', description: 'Xem các khoản phí và giao dịch đóng tiền đã được hệ thống ghi nhận.' } : { title: 'Gói đang dùng', description: 'Theo dõi gói hiện tại, thời hạn sử dụng và các kỳ đã đăng ký của gian hàng.' };
  return <main className="mx-auto w-full max-w-6xl space-y-6 px-4 py-7 sm:px-6"><header className="flex flex-wrap items-center justify-between gap-3"><div><h1 className="text-2xl font-bold">{heading.title}</h1><p className="mt-2 text-sm text-zinc-500">{heading.description}</p></div><button type="button" className={secondaryButton} disabled={subscriptionLoading} onClick={() => { void loadSubscription(); setHistoryRefresh(value => value + 1); }}><RefreshCw className="h-4 w-4" />Tải lại</button></header>
    <div data-finance-view="current" hidden={view !== 'current'} className="space-y-6">
    <section id="subscription-current" className="scroll-mt-24 grid gap-4" aria-label="Tổng quan tài chính">
      <motion.div {...entrance} className={`${card} min-w-0`} aria-busy={subscriptionLoading}>
        <div className="flex flex-wrap items-start justify-between gap-3"><div className="flex min-w-0 items-center gap-3"><div className="shrink-0 rounded-xl bg-sky-50 p-3 text-[#287DA8] dark:bg-sky-950/30"><WalletCards className="h-5 w-5" /></div><div className="min-w-0"><p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Gói thuê gian hàng hiện tại</p><h2 className="mt-1 break-words text-lg font-semibold text-zinc-900 dark:text-white">{subscriptionLoading && !subscription ? 'Đang tải gói dịch vụ…' : subscription?.plan?.planName || subscription?.planName || (subscriptionError ? 'Chưa tải được thông tin' : 'Chưa có gói đang hoạt động')}</h2>{subscription?.plan?.planCode && <p className="mt-1 text-xs text-zinc-400">{subscription.plan.planCode}</p>}</div></div>{!subscriptionLoading && !subscriptionError && <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${planOverview.urgent ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300' : planOverview.expiring ? 'bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300' : planOverview.state === 'ACTIVE' ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300' : 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300'}`}>{planOverview.label}</span>}</div>
        {subscriptionError && <div className="mt-4 text-sm text-rose-700 dark:text-rose-300"><p role="alert">{subscriptionError}</p><button type="button" onClick={() => void loadSubscription()} className="mt-2 font-semibold underline underline-offset-4">Thử lại</button></div>}
        {subscription && <>
          {!subscriptionError && (planOverview.expiring || planOverview.state === 'EXPIRED') && <div role="status" className={`mt-4 rounded-lg border p-3 text-sm leading-6 ${planOverview.urgent ? 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-200' : 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200'}`}><strong>{planOverview.state === 'EXPIRED' ? 'Gói đã đến hạn kết thúc.' : `Gói còn ${planOverview.days} ngày.`}</strong> Liên hệ quản trị viên để kiểm tra phương án gia hạn. Thời điểm hết hạn: {subscriptionDateLabel(subscription.endDate, true)}.</div>}
          <dl className="mt-5 grid grid-cols-2 gap-x-4 gap-y-5 border-t border-zinc-100 pt-4 text-sm dark:border-zinc-800 sm:grid-cols-3">
            <div><dt className="text-xs text-zinc-500 dark:text-zinc-400">Ngày bắt đầu</dt><dd className="mt-1 font-semibold text-zinc-900 dark:text-white">{subscriptionDateLabel(subscription.startDate)}</dd></div>
            <div><dt className="text-xs text-zinc-500 dark:text-zinc-400">Ngày hết hạn</dt><dd className="mt-1 font-semibold text-zinc-900 dark:text-white">{subscriptionDateLabel(subscription.endDate, true)}</dd></div>
            <div><dt className="text-xs text-zinc-500 dark:text-zinc-400">Thời gian còn lại</dt><dd className="mt-1 font-semibold tabular-nums text-[#287DA8] dark:text-sky-300">{planOverview.days === null ? '—' : `${planOverview.days} ngày`}</dd></div>
            <div><dt className="text-xs text-zinc-500 dark:text-zinc-400">Giá niêm yết hiện tại</dt><dd className="mt-1 font-semibold tabular-nums text-zinc-900 dark:text-white">{subscriptionMoney(price !== null && price >= 0 ? price : null)}</dd></div>
            <div><dt className="text-xs text-zinc-500 dark:text-zinc-400">Chu kỳ của gói</dt><dd className="mt-1 font-semibold text-zinc-900 dark:text-white">{duration !== null && duration > 0 ? `${duration} ngày` : '—'}</dd></div>
            <div><dt className="text-xs text-zinc-500 dark:text-zinc-400">Giới hạn sản phẩm</dt><dd className="mt-1 font-semibold text-zinc-900 dark:text-white">{maxProducts !== null && maxProducts >= 0 ? `${maxProducts.toLocaleString('vi-VN')} sản phẩm` : '—'}</dd></div>
          </dl>
          {planOverview.progress !== null && <div className="mt-5"><div className="mb-2 flex justify-between gap-2 text-xs text-zinc-500 dark:text-zinc-400"><span>{planOverview.state === 'UPCOMING' ? 'Kỳ sử dụng chưa bắt đầu' : 'Thời gian đã sử dụng trong kỳ'}</span><span className="tabular-nums">{Math.round(planOverview.progress)}%</span></div><div role="progressbar" aria-label="Thời gian gói đã sử dụng" aria-valuenow={Math.round(planOverview.progress)} aria-valuemin={0} aria-valuemax={100} className="h-1.5 overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800"><div className={`h-full rounded-full ${planOverview.urgent ? 'bg-rose-500' : planOverview.expiring ? 'bg-amber-500' : 'bg-[#287DA8]'}`} style={{ width: `${planOverview.progress}%` }} /></div></div>}
          {subscription.plan?.description && <p className="mt-4 text-sm leading-6 text-zinc-500 dark:text-zinc-400">{subscription.plan.description}</p>}
          <p className="mt-4 text-xs leading-5 text-zinc-500 dark:text-zinc-400">{subscription.subscriptionId ? `Mã đăng ký #${subscription.subscriptionId}` : 'Chưa có mã đăng ký'}{subscription.paymentMethod && ` · Phương thức đăng ký: ${{ WALLET: 'Ví cửa hàng', PAYOS: 'PayOS' }[subscription.paymentMethod as string] || subscription.paymentMethod}`}</p>
          <p className="mt-1 text-xs leading-5 text-zinc-400">Giá niêm yết có thể khác số tiền đã đóng. Xem giao dịch thực tế tại mục Chi phí & lịch sử đóng tiền.</p>
        </>}
        {!subscription && !subscriptionLoading && !subscriptionError && <p className="mt-4 text-sm leading-6 text-zinc-500 dark:text-zinc-400">Chưa có gói đang hoạt động được ghi nhận. Bạn có thể xem các lần đóng phí tại mục Chi phí & lịch sử đóng tiền.</p>}
        <p className="mt-5 flex gap-2 border-t border-zinc-100 pt-4 text-xs leading-5 text-zinc-500 dark:border-zinc-800 dark:text-zinc-400"><Info className="mt-0.5 h-4 w-4 shrink-0" />Trang hiển thị cảnh báo khi gói còn tối đa 7 ngày. Vui lòng liên hệ quản trị viên nếu cần gia hạn hoặc đổi gói.</p>
      </motion.div>
    </section>
    {view === 'current' && canManageBanks && storeId && <StoreRegisteredPeriods key={scope} storeId={storeId} refreshKey={historyRefresh} />}
    </div>
    <div data-finance-view="payments" hidden={view !== 'payments'}>
      <StoreSubscriptionPayments scope={scope} storeId={storeId} refreshKey={historyRefresh} />
    </div>
  </main>;
};
