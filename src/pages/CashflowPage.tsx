import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { RefreshCw, ArrowLeft, Calendar } from 'lucide-react';
import { ResponsiveContainer, CartesianGrid, XAxis, YAxis, Tooltip, Legend, AreaChart, Area } from 'recharts';
import { api, apiSessionMarker } from '../services/api';
import { useAuth } from '../context/AuthContext';

type Field = [string, string];
const number = (value: unknown): number | null => (typeof value === 'number' || typeof value === 'string' && value.trim() !== '') && Number.isFinite(Number(value)) ? Number(value) : null;
const money = (value: unknown) => number(value) === null ? 'â€”' : `${Number(value).toLocaleString('vi-VN', { maximumFractionDigits: 2 })} â‚«`;
const at = (value: any, path: string) => path.split('.').reduce((result, key) => result?.[key], value);
const date = (value: any) => value && Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : 'â€”';
const inputDate = (value: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(value);
const storeKpis: Field[] = [
  ['sales.realizedRevenue', 'Doanh thu Ä‘Ã£ thá»±c hiá»‡n'], ['sales.platformCommission', 'Hoa há»“ng ná»n táº£ng (1%)'],
  ['sales.netRevenue', 'Doanh thu sau hoa há»“ng'], ['paymentChannels.codCollectedAmount', 'ÄÃ£ thu COD'],
  ['walletCurrent.availableBalance', 'VÃ­ kháº£ dá»¥ng hiá»‡n táº¡i'], ['walletCurrent.frozenBalance', 'VÃ­ Ä‘ang phong tá»a'],
  ['withdrawals.succeededAmount', 'ÄÃ£ rÃºt thÃ nh cÃ´ng'], ['serviceTotal', 'Tá»•ng chi dá»‹ch vá»¥'],
];
const labels: Record<string, string> = {
  orderPayosReceiptsTotal: 'Tá»•ng tiá»n Ä‘Æ¡n hÃ ng nháº­n qua PayOS',
  orderPayosValidAmount: 'Tiá»n PayOS há»£p lá»‡ cá»§a Ä‘Æ¡n hÃ ng',
  orderPayosExcessAmount: 'Tiá»n khÃ¡ch chuyá»ƒn thá»«a qua PayOS',
  billingPayosReceiptsTotal: 'Tá»•ng tiá»n dá»‹ch vá»¥ nháº­n qua PayOS',
  storeBankVerifyInboundTotal: 'Tiá»n xÃ¡c minh ngÃ¢n hÃ ng cá»­a hÃ ng Ä‘Ã£ nháº­n',
  customerBankVerifyInboundTotal: 'Tiá»n xÃ¡c minh ngÃ¢n hÃ ng khÃ¡ch hÃ ng Ä‘Ã£ nháº­n',
  totalRealCashInflow: 'Tá»•ng tiá»n thá»±c nháº­n',
  orderRevenueCreditedToWallets: 'Doanh thu Ä‘Æ¡n hÃ ng Ä‘Ã£ ghi cÃ³ vÃ­ cá»­a hÃ ng',
  subscriptionPaidByWallet: 'PhÃ­ gÃ³i dá»‹ch vá»¥ thanh toÃ¡n báº±ng vÃ­',
  storeCashWalletOffset: 'Tiá»n thu há»™ Ä‘Ã£ Ä‘á»‘i trá»« vÃ­',
  commissionTotal: 'Tá»•ng hoa há»“ng',
  commissionFromPayos: 'Hoa há»“ng tá»« Ä‘Æ¡n thanh toÃ¡n PayOS',
  commissionFromCod: 'Hoa há»“ng tá»« Ä‘Æ¡n thanh toÃ¡n tiá»n máº·t',
  subscriptionFeeTotal: 'Tá»•ng phÃ­ gÃ³i dá»‹ch vá»¥',
  rentalFeeCustomer: 'PhÃ­ thuÃª nÃºt khÃ¡ch hÃ ng tráº£',
  rentalFeeStore: 'PhÃ­ thuÃª nÃºt cá»­a hÃ ng tráº£',
  depositDeductions: 'Tiá»n kháº¥u trá»« cá»c',
  totalPlatformRevenue: 'Tá»•ng doanh thu ná»n táº£ng',
  codCollectedByStores: 'Tiá»n máº·t tá»« Ä‘Æ¡n hÃ ng cá»­a hÃ ng Ä‘Ã£ thu',
  rentalCashCollectedByStores: 'Tiá»n thuÃª nÃºt cá»­a hÃ ng Ä‘Ã£ thu há»™',
  totalStoreCashCollected: 'Tá»•ng tiá»n máº·t cá»­a hÃ ng Ä‘Ã£ thu',
  totalRealCashOutflow: 'Tá»•ng tiá»n thá»±c chi',
  orderRefundsAmount: 'Tiá»n hoÃ n Ä‘Æ¡n hÃ ng',
  depositRefundsAmount: 'Tiá»n hoÃ n cá»c',
  withdrawalPayoutsAmount: 'Tiá»n rÃºt Ä‘Ã£ chi tráº£',
  bankVerificationRefundsAmount: 'Tiá»n hoÃ n xÃ¡c minh ngÃ¢n hÃ ng',
  billingOverpaymentRefundsAmount: 'Tiá»n thá»«a Ä‘Ã£ hoÃ n thá»±c táº¿',
  pendingWithdrawalsAmount: 'Tiá»n rÃºt Ä‘ang chá»',
  pendingOrderRefundsAmount: 'Tiá»n hoÃ n Ä‘Æ¡n hÃ ng Ä‘ang chá»',
  pendingDepositRefundsAmount: 'Tiá»n hoÃ n cá»c Ä‘ang chá»',
  pendingBankVerificationRefundsAmount: 'Tiá»n hoÃ n xÃ¡c minh Ä‘ang chá»',
  realCashInflow: 'Tiá»n thá»±c nháº­n', realCashOutflow: 'Tiá»n thá»±c chi',
  internalLedgerMovements: 'Biáº¿n Ä‘á»™ng ná»™i bá»™ vÃ­', platformRevenue: 'Doanh thu ná»n táº£ng',
  storeCashCollected: 'Tiá»n máº·t cá»­a hÃ ng Ä‘Ã£ thu', pendingObligations: 'NghÄ©a vá»¥ Ä‘ang chá»',
  totalOrders: 'Tá»•ng Ä‘Æ¡n hÃ ng', deliveredOrders: 'ÄÆ¡n Ä‘Ã£ giao', cancelledOrders: 'ÄÆ¡n Ä‘Ã£ há»§y', gmv: 'Tá»•ng giÃ¡ trá»‹ Ä‘áº·t hÃ ng', cancelledAmount: 'GiÃ¡ trá»‹ Ä‘Æ¡n Ä‘Ã£ há»§y',
  realizedRevenue: 'Doanh thu Ä‘Ã£ thá»±c hiá»‡n', platformCommission: 'Hoa há»“ng ná»n táº£ng', netRevenue: 'Doanh thu sau hoa há»“ng',
  websiteRevenue: 'Doanh thu website', iotButtonRevenue: 'Doanh thu nÃºt báº¥m', codCollectedAmount: 'ÄÃ£ thu COD',
  payosPaidAmount: 'ÄÃ£ thanh toÃ¡n PayOS', payosCreditedToWalletAmount: 'ÄÃ£ ghi cÃ³ vÃ­', payosPendingSettlementAmount: 'Chá» quyáº¿t toÃ¡n PayOS',
  availableBalance: 'Sá»‘ dÆ° kháº£ dá»¥ng', frozenBalance: 'Sá»‘ dÆ° phong tá»a', openingBalance: 'Sá»‘ dÆ° Ä‘áº§u ká»³', closingBalance: 'Sá»‘ dÆ° cuá»‘i ká»³',
  totalCredit: 'Tá»•ng ghi cÃ³', totalDebit: 'Tá»•ng ghi ná»£', succeededAmount: 'RÃºt tiá»n thÃ nh cÃ´ng',
  subscriptionPayosAmount: 'GÃ³i dá»‹ch vá»¥ qua PayOS', subscriptionWalletAmount: 'GÃ³i dá»‹ch vá»¥ qua vÃ­', rentalFeeByStoreAmount: 'PhÃ­ thuÃª nÃºt cá»­a hÃ ng tráº£',
  resolvedObligationsAmount: 'ÄÃ£ xá»­ lÃ½ nghÄ©a vá»¥', paidAmount: 'ÄÃ£ thanh toÃ¡n', refundedAmount: 'ÄÃ£ hoÃ n', pendingRefundAmount: 'Chá» hoÃ n',
  pendingAmount: 'Äang chá»', processingAmount: 'Äang xá»­ lÃ½', refundReservedAmount: 'Dá»± trá»¯ hoÃ n tiá»n', totalAmount: 'Tá»•ng tiá»n',
  total: 'Tá»•ng', amount: 'Sá»‘ tiá»n', count: 'Sá»‘ lÆ°á»£ng', orderCount: 'Sá»‘ Ä‘Æ¡n', totalCount: 'Tá»•ng sá»‘',
  orders: 'ÄÆ¡n hÃ ng', wallets: 'VÃ­ cá»­a hÃ ng', deposits: 'Tiá»n cá»c', payouts: 'Chi tráº£', withdrawals: 'RÃºt tiá»n',
  overpayments: 'Tiá»n thá»«a', bankVerification: 'XÃ¡c minh ngÃ¢n hÃ ng', storeWalletsFrozen: 'VÃ­ cá»­a hÃ ng phong tá»a',
  orderRefunds: 'HoÃ n tiá»n Ä‘Æ¡n hÃ ng', billingOverpayment: 'NghÄ©a vá»¥ tiá»n thá»«a', subscription: 'GÃ³i dá»‹ch vá»¥', rental: 'ThuÃª nÃºt',
};
const panel = 'rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm shadow-slate-900/[0.02] dark:border-slate-800 dark:bg-slate-900';
const control = 'min-h-10 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900 disabled:opacity-40';

// Only render amounts supplied by the API. Missing data is never interpreted as zero.
function Breakdown({ value }: { value: any }) {
  if (value == null) return <p className="text-sm text-slate-500">ChÆ°a nháº­n Ä‘Æ°á»£c dá»¯ liá»‡u má»¥c nÃ y.</p>;
  if (typeof value !== 'object') return <p className="font-semibold">{money(value)}</p>;
  return <dl className="grid gap-x-6 sm:grid-cols-2">{Object.entries(value).filter(([key, item]) => item != null && typeof item !== 'boolean' && !Array.isArray(item) && !['asOf', 'timezone', 'periodBoundary'].includes(key)).map(([key, item]) => <div key={key} className={`border-b border-slate-100 py-3 dark:border-slate-800 ${typeof item === 'object' ? 'sm:col-span-2' : ''}`}><dt className="text-xs text-slate-500 dark:text-slate-400">{labels[key] || key.replace(/([a-z])([A-Z])/g, '$1 $2')}</dt><dd className="mt-1.5 text-sm font-semibold tabular-nums">{typeof item === 'object' ? <Breakdown value={item} /> : /count$|orders$|quantity$/i.test(key) ? `${Number(item).toLocaleString('vi-VN')}${/orders$/i.test(key) ? ' Ä‘Æ¡n' : ''}` : number(item) !== null ? money(item) : String(item)}</dd></div>)}</dl>;
}

const detailColumns: Record<string, Field[]> = {
  ledger: [['createdAt', 'Thá»i gian'], ['type', 'Loáº¡i giao dá»‹ch'], ['amount', 'Sá»‘ tiá»n'], ['balanceBefore', 'Sá»‘ dÆ° trÆ°á»›c'], ['balanceAfter', 'Sá»‘ dÆ° sau'], ['referenceId', 'Tham chiáº¿u']],
  withdrawals: [['createdAt', 'YÃªu cáº§u lÃºc'], ['requestedAmount', 'YÃªu cáº§u rÃºt'], ['transferredAmount', 'ÄÃ£ chuyá»ƒn'], ['bankAccountMasked', 'TÃ i khoáº£n nháº­n'], ['status', 'Tráº¡ng thÃ¡i'], ['processedAt', 'Xá»­ lÃ½ lÃºc'], ['failureReason', 'LÃ½ do lá»—i'], ['refundedToWallet', 'ÄÃ£ tráº£ vá» vÃ­']],
  'store-cash': [['createdAt', 'Thá»i gian'], ['voucherCode', 'Phiáº¿u thu'], ['rentalId', 'Há»£p Ä‘á»“ng'], ['collectorName', 'NgÆ°á»i thu'], ['offsetAmount', 'Tiá»n Ä‘á»‘i trá»«'], ['reconciliationStatus', 'Äá»‘i soÃ¡t']],
  orders: [['orderCode', 'MÃ£ Ä‘Æ¡n'], ['storeName', 'Cá»­a hÃ ng'], ['totalAmount', 'GiÃ¡ trá»‹'], ['paymentMethod', 'Thanh toÃ¡n'], ['paymentStatus', 'Tráº¡ng thÃ¡i tiá»n'], ['orderStatus', 'Tráº¡ng thÃ¡i Ä‘Æ¡n']],
  wallets: [['storeName', 'Cá»­a hÃ ng'], ['balance', 'Sá»‘ dÆ° kháº£ dá»¥ng'], ['frozenBalance', 'Äang táº¡m giá»¯'], ['ledgerSum', 'Tá»•ng sá»• cÃ¡i'], ['discrepancy', 'ChÃªnh lá»‡ch']],
  deposits: [['rentalCode', 'Há»£p Ä‘á»“ng'], ['amount', 'Sá»‘ tiá»n'], ['status', 'Tráº¡ng thÃ¡i'], ['createdAt', 'Thá»i gian']],
  payouts: [['referenceId', 'Tham chiáº¿u'], ['requestedAmount', 'YÃªu cáº§u'], ['transferredAmount', 'ÄÃ£ chuyá»ƒn'], ['status', 'Tráº¡ng thÃ¡i'], ['processedAt', 'Xá»­ lÃ½ lÃºc']],
  overpayments: [['referenceId', 'Tham chiáº¿u'], ['amount', 'Sá»‘ tiá»n'], ['status', 'Tráº¡ng thÃ¡i'], ['createdAt', 'Thá»i gian']],
  'bank-verifications': [['referenceId', 'Tham chiáº¿u'], ['amount', 'Sá»‘ tiá»n'], ['status', 'Tráº¡ng thÃ¡i'], ['createdAt', 'Thá»i gian']],
};
const statusLabels: Record<string, string> = { MATCHED: 'ÄÃ£ khá»›p', UNMATCHED: 'ChÆ°a khá»›p', PENDING: 'Äang chá»', PROCESSING: 'Äang xá»­ lÃ½', SUCCESS: 'ThÃ nh cÃ´ng', SUCCEEDED: 'ThÃ nh cÃ´ng', FAILED: 'Tháº¥t báº¡i', PAID: 'ÄÃ£ thanh toÃ¡n', REFUNDED: 'ÄÃ£ hoÃ n', COMPLETED: 'HoÃ n táº¥t', CANCELLED: 'ÄÃ£ há»§y', ORDER_REVENUE: 'Doanh thu Ä‘Æ¡n hÃ ng', SUBSCRIPTION_PAYMENT: 'PhÃ­ gÃ³i dá»‹ch vá»¥', WITHDRAWAL_DEBIT: 'RÃºt tiá»n', WITHDRAWAL_REFUND: 'HoÃ n rÃºt tiá»n', RENTAL_CASH_COLLECTION_OFFSET: 'Äá»‘i trá»« thu há»™', COD: 'Tiá»n máº·t', PAYOS: 'PayOS' };

export const CashflowPage: React.FC = () => {
  const { user } = useAuth();
  const admin = ['ADMIN', 'SUPER_ADMIN', 'SYSTEM_ADMIN'].includes(user?.role || '');
  const base = admin ? '/admin/analytics/cashflow' : '/analytics/cashflow';
  const [fromDate, setFromDate] = useState(() => inputDate(new Date(Date.now() - 29 * 86400000)));
  const [toDate, setToDate] = useState(() => inputDate(new Date()));
  const [groupBy, setGroupBy] = useState('day');
  const [tab, setTab] = useState('overview');
  const [detailType, setDetailType] = useState(admin ? 'orders' : 'ledger');
  const [filter, setFilter] = useState('');
  const [page, setPage] = useState(1);
  const [summary, setSummary] = useState<any>(null);
  const [rows, setRows] = useState<any[]>([]);
  const [pagination, setPagination] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const [chartMode, setChartMode] = useState('total');
  const request = useRef(0);
  const manualRefresh = useRef(false);
  const fromInputRef = useRef<HTMLInputElement>(null);
  const toInputRef = useRef<HTMLInputElement>(null);
  const details = tab === 'details';
  const today = inputDate(new Date());
  const dateError = !fromDate || !toDate
    ? 'Vui lÃ²ng chá»n Ä‘áº§y Ä‘á»§ Tá»« ngÃ y vÃ  Äáº¿n ngÃ y.'
    : fromDate > toDate
      ? 'Tá»« ngÃ y khÃ´ng Ä‘Æ°á»£c lá»›n hÆ¡n Äáº¿n ngÃ y.'
      : fromDate > today || toDate > today
        ? 'KhÃ´ng thá»ƒ chá»n ngÃ y á»Ÿ tÆ°Æ¡ng lai.'
        : '';
  const invalidRange = Boolean(dateError);
  useEffect(() => {
    const version = ++request.current;
    const scope = apiSessionMarker();
    const current = () => version === request.current && scope === apiSessionMarker();
    const controller = new AbortController();
    setSummary(null); setRows([]); setPagination(null); setError('');
    if (invalidRange) { setLoading(false); return; }
    setLoading(true);
    const params: any = { fromDate, toDate, groupBy };
    if (manualRefresh.current) params.refresh = true;
    manualRefresh.current = false;
    let endpoint = base;
    if (details) {
      endpoint = admin ? '/admin/analytics/reconciliation' : `${base}/${detailType}`;
      Object.assign(params, { page, pageSize: 20 });
      if (admin) params.type = detailType;
      else if (filter) params[detailType === 'ledger' ? 'type' : 'status'] = filter;
    }
    api.get(endpoint, { params, signal: controller.signal }).then(response => {
      if (!current()) return;
      const body = response.data;
      if (body?.success === false || body?.data == null) throw new Error('Dá»¯ liá»‡u pháº£n há»“i chÆ°a há»£p lá»‡.');
      if (details) {
        const items = Array.isArray(body.data) ? body.data : body.data.items;
        if (!Array.isArray(items) || !body.pagination) throw new Error('ChÆ°a nháº­n Ä‘Æ°á»£c danh sÃ¡ch vÃ  thÃ´ng tin phÃ¢n trang há»£p lá»‡.');
        setRows(items); setPagination(body.pagination);
      } else {
        if (typeof body.data !== 'object' || Array.isArray(body.data)) throw new Error('ChÆ°a nháº­n Ä‘Æ°á»£c bÃ¡o cÃ¡o há»£p lá»‡.');
        setSummary(body.data);
      }
    }).catch(err => { if (current() && !controller.signal.aborted) setError(typeof err.response?.data?.message === 'string' ? err.response.data.message : err.message || 'KhÃ´ng táº£i Ä‘Æ°á»£c dá»¯ liá»‡u.'); })
      .finally(() => { if (current()) setLoading(false); });
    return () => { request.current++; controller.abort(); };
  }, [base, admin, fromDate, toDate, groupBy, details, detailType, filter, page, revision, invalidRange, user?.id]);
  const refresh = () => { manualRefresh.current = true; setRevision(value => value + 1); };
  const costs = summary?.serviceCosts;
  const serviceValues = ['subscriptionPayosAmount', 'subscriptionWalletAmount', 'rentalFeeByStoreAmount'].map(key => number(costs?.[key]));
  const serviceTotal = serviceValues.every(value => value !== null) ? serviceValues.reduce<number>((total, value) => total + value!, 0) : null;
  const timeline = Array.isArray(summary?.timeline) ? summary.timeline : [];
  const series = admin ? ['realCashInflow', 'realCashOutflow'] : chartMode === 'total' ? ['realizedRevenue'] : ['websiteRevenue', 'iotButtonRevenue'];
  const chartRows = timeline.map((item: any) => {
    const label = item.period || item.date || item.bucket || '';
    return { ...item, label: label.includes('T') && Number.isFinite(Date.parse(label)) ? new Date(label).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : label, ...Object.fromEntries(series.map(key => [key, number(item[key])])) };
  });
  const tabs = admin ? [['overview', 'Tá»•ng quan'], ['inflow', 'Khoáº£n thu'], ['outflow', 'Khoáº£n chi'], ['revenue', 'Doanh thu ná»n táº£ng'], ['obligations', 'NghÄ©a vá»¥'], ['details', 'Äá»‘i soÃ¡t']] : [['overview', 'Tá»•ng quan'], ['wallet', 'VÃ­ trong ká»³'], ['channels', 'KÃªnh thanh toÃ¡n'], ['products', 'Sáº£n pháº©m & danh má»¥c'], ['details', 'Sá»• giao dá»‹ch']];
  const groups: Record<string, Field[]> = admin ? {
    overview: [['realCashInflow', 'Tiá»n thá»±c nháº­n'], ['internalLedgerMovements', 'Biáº¿n Ä‘á»™ng ná»™i bá»™ vÃ­'], ['platformRevenue', 'Doanh thu ná»n táº£ng'], ['storeCashCollected', 'COD & thu há»™ táº¡i shop']],
    inflow: [['realCashInflow', 'Tiá»n thá»±c nháº­n cÃ³ chá»©ng tá»« PayOS']],
    outflow: [['realCashOutflow', 'Tiá»n thá»±c chi'], ['billingOverpayment.resolvedObligationsAmount', 'ÄÃ£ xá»­ lÃ½ nghÄ©a vá»¥ tiá»n thá»«a']],
    revenue: [['platformRevenue', 'Doanh thu ná»n táº£ng']],
    obligations: [['pendingObligations', 'NghÄ©a vá»¥ Ä‘ang chá» (toÃ n bá»™ thá»i gian)']],
  } : {
    overview: [['sales', 'Doanh thu bÃ¡n hÃ ng']], wallet: [['walletPeriod', 'Biáº¿n Ä‘á»™ng vÃ­ trong ká»³'], ['walletCurrent', 'Sá»‘ dÆ° vÃ­ hiá»‡n táº¡i']],
    channels: [['paymentChannels', 'PayOS & COD'], ['bankVerification', 'XÃ¡c minh ngÃ¢n hÃ ng'], ['serviceCosts', 'Chi phÃ­ dá»‹ch vá»¥']],
  };
  return <div className="mx-auto max-w-7xl space-y-5 text-slate-900 dark:text-slate-100">
    <header className="flex flex-wrap items-center justify-between gap-3"><div><Link to={admin ? '/admin/dashboard?section=ANALYTICS' : '/store/analytics'} className="mb-2 inline-flex items-center gap-1 text-sm text-sky-700 dark:text-sky-300"><ArrowLeft size={16} />BÃ¡o cÃ¡o doanh thu</Link><h1 className="text-2xl font-bold">DÃ²ng tiá»n & Ä‘á»‘i soÃ¡t</h1><p className="mt-1 text-sm text-slate-500">Tiá»n thá»±c thu, doanh thu vÃ  nghÄ©a vá»¥ Ä‘Æ°á»£c trÃ¬nh bÃ y riÃªng.</p></div><button type="button" onClick={refresh} disabled={loading || invalidRange} className={control}><RefreshCw size={15} className={`mr-2 inline ${loading ? 'animate-spin' : ''}`} />LÃ m má»›i</button></header>
    <div className={`${panel} flex flex-col gap-3`}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-sm font-medium">Tá»« ngÃ y<div className="relative mt-1"><button type="button" onClick={() => fromInputRef.current?.showPicker?.()} aria-label="Má»Ÿ lá»‹ch Tá»« ngÃ y" className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-[#0E6BA8] cursor-pointer"><Calendar size={15} /></button><input name="cashflowpage-tu-ngay-1" ref={fromInputRef} aria-label="Tá»« ngÃ y" type="date" style={{ colorScheme: 'light' }} value={fromDate} max={toDate && toDate <= today ? toDate : today} onChange={event => { setFromDate(event.target.value); setPage(1); }} className={`${control} block pl-9 ${invalidRange ? '!border-rose-400 focus:!border-rose-500' : ''}`} /></div></label>
          <label className="text-sm font-medium">Äáº¿n ngÃ y<div className="relative mt-1"><button type="button" onClick={() => toInputRef.current?.showPicker?.()} aria-label="Má»Ÿ lá»‹ch Äáº¿n ngÃ y" className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-[#0E6BA8] cursor-pointer"><Calendar size={15} /></button><input name="cashflowpage-den-ngay-2" ref={toInputRef} aria-label="Äáº¿n ngÃ y" type="date" style={{ colorScheme: 'light' }} value={toDate} min={fromDate || undefined} max={today} onChange={event => { setToDate(event.target.value); setPage(1); }} className={`${control} block pl-9 ${invalidRange ? '!border-rose-400 focus:!border-rose-500' : ''}`} /></div></label>
          <label className="text-sm font-medium">Gá»™p theo<select name="cashflowpage-select-3" value={groupBy} onChange={event => { setGroupBy(event.target.value); setPage(1); }} className={`${control} mt-1 block`}>{[['day', 'NgÃ y'], ['week', 'Tuáº§n'], ['month', 'ThÃ¡ng'], ['year', 'NÄƒm']].map(([value, text]) => <option key={value} value={value}>{text}</option>)}</select></label>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {[7, 30, 90].map(days => {
            const expectedFrom = inputDate(new Date(Date.now() - (days - 1) * 86400000));
            const isActivePreset = fromDate === expectedFrom && toDate === today;
            return (
              <button
                key={days}
                type="button"
                onClick={() => { setFromDate(expectedFrom); setToDate(today); setPage(1); }}
                className={`rounded-xl border px-3 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                  isActivePreset
                    ? 'border-[#0E6BA8] bg-sky-50 text-[#0E6BA8] dark:border-sky-700 dark:bg-sky-950/40 dark:text-sky-300'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                {days} ngÃ y qua
              </button>
            );
          })}
          <span className="text-xs text-slate-400 ml-1">UTC+7</span>
        </div>
      </div>
    </div>
    {invalidRange && <p role="alert" className="text-xs font-medium text-rose-600">{dateError}</p>}
    <div className="flex flex-wrap items-center justify-between gap-3">
      <nav aria-label="BÃ¡o cÃ¡o dÃ²ng tiá»n" className="inline-flex flex-wrap items-center gap-1.5 rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-slate-100/70 dark:bg-slate-900/70 p-1.5 overflow-x-auto">
        {tabs.map(([key, text]) => (
          <button
            type="button"
            key={key}
            aria-pressed={tab === key}
            onClick={() => { setTab(key); setPage(1); }}
            className={`shrink-0 rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
              tab === key
                ? 'bg-[#0E6BA8] text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-300 hover:bg-white/80 dark:hover:bg-slate-800'
            }`}
          >
            {text}
          </button>
        ))}
      </nav>
      {!admin && (
        <div className="flex items-center gap-4 text-xs font-medium text-sky-700 dark:text-sky-300">
          <Link to="/store/finance" className="hover:underline">GÃ³i dá»‹ch vá»¥ & ngÃ¢n hÃ ng â†—</Link>
          <Link to="/store/devices" className="hover:underline">NÃºt IoT â†—</Link>
        </div>
      )}
    </div>
    {loading && <p role="status" className={panel}>Äang táº£i dá»¯ liá»‡u há»‡ thá»‘ngâ€¦</p>}
    {error && <div role="alert" className={`${panel} text-rose-600`}>{error}<button type="button" onClick={refresh} className="ml-3 font-semibold underline">Thá»­ láº¡i</button></div>}
    {!loading && !error && summary && <>
      <p className="text-xs text-slate-500">Cáº­p nháº­t: {date(summary.asOf)} Â· Ká»³ bÃ¡o cÃ¡o: {date(summary.periodBoundary?.from)} â†’ trÆ°á»›c {date(summary.periodBoundary?.toExclusive)}</p>
      {!admin && tab === 'overview' && <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{storeKpis.map(([path, label]) => <div className={panel} key={path}><p className="text-xs text-slate-500">{label}</p><p className="mt-3 text-2xl font-bold tracking-tight tabular-nums text-[#287da8] dark:text-sky-300">{money(path === 'serviceTotal' ? serviceTotal : at(summary, path))}</p></div>)}</div>}
      {tab === 'overview' && <section className={panel}><h2 className="mb-4 font-semibold">Diá»…n biáº¿n trong ká»³</h2>{!admin && <div className="mb-4 flex justify-end gap-1"><button type="button" aria-pressed={chartMode === 'total'} onClick={() => setChartMode('total')} className={`rounded-lg px-3 py-1.5 text-xs ${chartMode === 'total' ? 'bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-200' : 'text-slate-500'}`}>{'T\u1ed5ng doanh thu'}</button><button type="button" aria-pressed={chartMode === 'channels'} onClick={() => setChartMode('channels')} className={`rounded-lg px-3 py-1.5 text-xs ${chartMode === 'channels' ? 'bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-200' : 'text-slate-500'}`}>{'Theo k\u00eanh'}</button></div>}{chartRows.length ? <div className="h-80 sm:h-96"><ResponsiveContainer width="100%" height="100%"><AreaChart data={chartRows} margin={{ top: 16, right: 12, bottom: 8, left: 8 }}><defs>{series.map((key, index) => <linearGradient key={key} id={`cashflow-${key}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={['#287da8', '#10b981', '#f59e0b'][index]} stopOpacity={0.32} /><stop offset="95%" stopColor={['#287da8', '#10b981', '#f59e0b'][index]} stopOpacity={0.02} /></linearGradient>)}</defs><CartesianGrid strokeDasharray="4 5" vertical={false} stroke="#94a3b8" strokeOpacity={0.18} /><XAxis dataKey="label" axisLine={false} tickLine={false} minTickGap={40} tick={{ fontSize: 11, fill: '#64748b' }} tickMargin={12} /><YAxis axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: '#64748b' }} tickFormatter={value => new Intl.NumberFormat('vi-VN', { notation: 'compact', maximumFractionDigits: 1 }).format(value)} width={60} /><Tooltip contentStyle={{ borderRadius: 12, border: '1px solid #e2e8f0', boxShadow: '0 8px 24px #0f172a14', color: '#0f172a' }} formatter={(value: any) => money(value)} /><Legend />{series.map((key, index) => <Area type="monotone" strokeWidth={2.5} fill={`url(#cashflow-${key})`} activeDot={{ r: 5, strokeWidth: 3, stroke: '#fff' }} key={key} dataKey={key} name={labels[key] || (key === 'realCashInflow' ? 'Tiá»n thá»±c nháº­n' : 'Tiá»n thá»±c chi')} stroke={['#287da8', '#10b981', '#f59e0b'][index]} dot={false} connectNulls={false} />)}</AreaChart></ResponsiveContainer></div> : <p className="text-sm text-slate-500">API chÆ°a tráº£ chuá»—i dá»¯ liá»‡u trong ká»³.</p>}</section>}
      <div className="grid gap-4 md:grid-cols-2">{(groups[tab] || []).map(([key, label], index, list) => <section key={key} className={`${panel} ${list.length % 2 === 1 && index === list.length - 1 ? 'md:col-span-2' : ''}`}><h2 className="mb-3 font-semibold">{label}</h2><Breakdown value={at(summary, key)} /></section>)}</div>
      {tab === 'wallet' && summary.walletPeriod?.hasOpeningBalanceHistory === false && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">VÃ­ má»›i hoáº·c chÆ°a cÃ³ lá»‹ch sá»­ trÆ°á»›c ká»³ bÃ¡o cÃ¡o.</p>}
      {admin && tab === 'obligations' && <p className="text-sm text-slate-500">NghÄ©a vá»¥ Ä‘ang chá» khÃ´ng chá»‹u bá»™ lá»c ngÃ y. KhÃ´ng cá»™ng láº¡i tiá»n rÃºt Ä‘ang chá» vá»›i pháº§n vÃ­ Ä‘Ã£ phong tá»a.</p>}
      {tab === 'products' && <div className="grid gap-4 md:grid-cols-2">{[['byProduct', 'Theo sáº£n pháº©m'], ['byCategory', 'Theo danh má»¥c']].map(([key, title]) => <section className={panel} key={key}><h2 className="mb-3 font-semibold">{title}</h2>{Array.isArray(summary[key]) && summary[key].length ? summary[key].map((item: any, index: number) => <div key={index} className="border-b py-3 dark:border-slate-800"><p className="font-medium">{item.productName || item.categoryName || item.name || 'â€”'}</p><Breakdown value={Object.fromEntries(Object.entries(item).filter(([field]) => !/name|id/i.test(field)))} /></div>) : <p className="text-sm text-slate-500">ChÆ°a nháº­n Ä‘Æ°á»£c dá»¯ liá»‡u má»¥c nÃ y.</p>}</section>)}</div>}
    </>}
    {details && <section className={panel}>
      <div className="mb-4 flex flex-wrap gap-2"><label className="text-sm">Báº£ng chi tiáº¿t<select name="cashflowpage-bang-chi-tiet-4" aria-label="Báº£ng chi tiáº¿t" value={detailType} onChange={event => { setDetailType(event.target.value); setFilter(''); setPage(1); }} className={`${control} ml-2`}>{(admin ? [['orders', 'ÄÆ¡n hÃ ng'], ['wallets', 'VÃ­'], ['deposits', 'Tiá»n cá»c'], ['payouts', 'Chi tráº£'], ['overpayments', 'Tiá»n thá»«a'], ['bank-verifications', 'XÃ¡c minh ngÃ¢n hÃ ng'], ['store-cash', 'Thu há»™ táº¡i shop']] : [['ledger', 'Sá»• giao dá»‹ch'], ['withdrawals', 'RÃºt tiá»n'], ['store-cash', 'Thu há»™ táº¡i shop']]).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>{!admin && detailType !== 'store-cash' && <label className="text-sm">Lá»c<select name="cashflowpage-loc-giao-dich-5" aria-label="Lá»c giao dá»‹ch" value={filter} onChange={event => { setFilter(event.target.value); setPage(1); }} className={`${control} ml-2`}><option value="">Táº¥t cáº£</option>{(detailType === 'ledger' ? ['ORDER_REVENUE', 'SUBSCRIPTION_PAYMENT', 'WITHDRAWAL_DEBIT', 'WITHDRAWAL_REFUND', 'RENTAL_CASH_COLLECTION_OFFSET'] : ['PENDING', 'PROCESSING', 'SUCCESS', 'FAILED']).map(value => <option key={value} value={value}>{statusLabels[value]}</option>)}</select></label>}</div>
      {!loading && !error && <><div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr>{detailColumns[detailType].map(([key, label]) => <th key={key} className="whitespace-nowrap border-b p-3 dark:border-slate-700">{label}</th>)}</tr></thead><tbody>{rows.map((row, index) => <tr key={row.id || index}>{detailColumns[detailType].map(([key]) => <td key={key} className="border-b p-3 dark:border-slate-800">{row[key] == null ? 'â€”' : /At$/.test(key) ? date(row[key]) : /amount|balance/i.test(key) ? money(row[key]) : typeof row[key] === 'boolean' ? row[key] ? 'CÃ³' : 'KhÃ´ng' : statusLabels[row[key]] || String(row[key])}</td>)}</tr>)}</tbody></table></div>{rows.length === 0 && <p className="py-8 text-center text-sm text-slate-500">KhÃ´ng cÃ³ giao dá»‹ch phÃ¹ há»£p trong ká»³.</p>}<nav aria-label="Trang giao dá»‹ch" className="mt-4 flex items-center justify-center gap-3"><button type="button" disabled={page <= 1} onClick={() => setPage(value => value - 1)} className={control}>â€¹ TrÆ°á»›c</button><span>Trang {page} / {Math.max(1, pagination?.totalPages || 1)}</span><button type="button" disabled={page >= (pagination?.totalPages || 1)} onClick={() => setPage(value => value + 1)} className={control}>Sau â€º</button></nav></>}
    </section>}
  </div>;
};
