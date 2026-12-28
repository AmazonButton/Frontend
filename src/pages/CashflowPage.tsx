import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { RefreshCw, ArrowLeft, Calendar } from 'lucide-react';
import { ResponsiveContainer, CartesianGrid, XAxis, YAxis, Tooltip, Legend, AreaChart, Area } from 'recharts';
import { api, apiSessionMarker } from '../services/api';
import { useAuth } from '../context/AuthContext';

type Field = [string, string];
const number = (value: unknown): number | null => (typeof value === 'number' || typeof value === 'string' && value.trim() !== '') && Number.isFinite(Number(value)) ? Number(value) : null;
const money = (value: unknown) => number(value) === null ? '—' : `${Number(value).toLocaleString('vi-VN', { maximumFractionDigits: 2 })} ₫`;
const at = (value: any, path: string) => path.split('.').reduce((result, key) => result?.[key], value);
const date = (value: any) => value && Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : '—';
const inputDate = (value: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(value);
const storeKpis: Field[] = [
  ['sales.realizedRevenue', 'Doanh thu đã thực hiện'], ['sales.platformCommission', 'Hoa hồng nền tảng (1%)'],
  ['sales.netRevenue', 'Doanh thu sau hoa hồng'], ['paymentChannels.codCollectedAmount', 'Đã thu COD'],
  ['walletCurrent.availableBalance', 'Ví khả dụng hiện tại'], ['walletCurrent.frozenBalance', 'Ví đang phong tỏa'],
  ['withdrawals.succeededAmount', 'Đã rút thành công'], ['serviceTotal', 'Tổng chi dịch vụ'],
];
const labels: Record<string, string> = {
  orderPayosReceiptsTotal: 'Tổng tiền đơn hàng nhận qua PayOS',
  orderPayosValidAmount: 'Tiền PayOS hợp lệ của đơn hàng',
  orderPayosExcessAmount: 'Tiền khách chuyển thừa qua PayOS',
  billingPayosReceiptsTotal: 'Tổng tiền dịch vụ nhận qua PayOS',
  storeBankVerifyInboundTotal: 'Tiền xác minh ngân hàng cửa hàng đã nhận',
  customerBankVerifyInboundTotal: 'Tiền xác minh ngân hàng khách hàng đã nhận',
  totalRealCashInflow: 'Tổng tiền thực nhận',
  orderRevenueCreditedToWallets: 'Doanh thu đơn hàng đã ghi có ví cửa hàng',
  subscriptionPaidByWallet: 'Phí gói dịch vụ thanh toán bằng ví',
  storeCashWalletOffset: 'Tiền thu hộ đã đối trừ ví',
  commissionTotal: 'Tổng hoa hồng',
  commissionFromPayos: 'Hoa hồng từ đơn thanh toán PayOS',
  commissionFromCod: 'Hoa hồng từ đơn thanh toán tiền mặt',
  subscriptionFeeTotal: 'Tổng phí gói dịch vụ',
  rentalFeeCustomer: 'Phí thuê nút khách hàng trả',
  rentalFeeStore: 'Phí thuê nút cửa hàng trả',
  depositDeductions: 'Tiền khấu trừ cọc',
  totalPlatformRevenue: 'Tổng doanh thu nền tảng',
  codCollectedByStores: 'Tiền mặt từ đơn hàng cửa hàng đã thu',
  rentalCashCollectedByStores: 'Tiền thuê nút cửa hàng đã thu hộ',
  totalStoreCashCollected: 'Tổng tiền mặt cửa hàng đã thu',
  totalRealCashOutflow: 'Tổng tiền thực chi',
  orderRefundsAmount: 'Tiền hoàn đơn hàng',
  depositRefundsAmount: 'Tiền hoàn cọc',
  withdrawalPayoutsAmount: 'Tiền rút đã chi trả',
  bankVerificationRefundsAmount: 'Tiền hoàn xác minh ngân hàng',
  billingOverpaymentRefundsAmount: 'Tiền thừa đã hoàn thực tế',
  pendingWithdrawalsAmount: 'Tiền rút đang chờ',
  pendingOrderRefundsAmount: 'Tiền hoàn đơn hàng đang chờ',
  pendingDepositRefundsAmount: 'Tiền hoàn cọc đang chờ',
  pendingBankVerificationRefundsAmount: 'Tiền hoàn xác minh đang chờ',
  realCashInflow: 'Tiền thực nhận', realCashOutflow: 'Tiền thực chi',
  internalLedgerMovements: 'Biến động nội bộ ví', platformRevenue: 'Doanh thu nền tảng',
  storeCashCollected: 'Tiền mặt cửa hàng đã thu', pendingObligations: 'Nghĩa vụ đang chờ',
  totalOrders: 'Tổng đơn hàng', deliveredOrders: 'Đơn đã giao', cancelledOrders: 'Đơn đã hủy', gmv: 'Tổng giá trị đặt hàng', cancelledAmount: 'Giá trị đơn đã hủy',
  realizedRevenue: 'Doanh thu đã thực hiện', platformCommission: 'Hoa hồng nền tảng', netRevenue: 'Doanh thu sau hoa hồng',
  websiteRevenue: 'Doanh thu website', iotButtonRevenue: 'Doanh thu nút bấm', codCollectedAmount: 'Đã thu COD',
  payosPaidAmount: 'Đã thanh toán PayOS', payosCreditedToWalletAmount: 'Đã ghi có ví', payosPendingSettlementAmount: 'Chờ quyết toán PayOS',
  availableBalance: 'Số dư khả dụng', frozenBalance: 'Số dư phong tỏa', openingBalance: 'Số dư đầu kỳ', closingBalance: 'Số dư cuối kỳ',
  totalCredit: 'Tổng ghi có', totalDebit: 'Tổng ghi nợ', succeededAmount: 'Rút tiền thành công',
  subscriptionPayosAmount: 'Gói dịch vụ qua PayOS', subscriptionWalletAmount: 'Gói dịch vụ qua ví', rentalFeeByStoreAmount: 'Phí thuê nút cửa hàng trả',
  resolvedObligationsAmount: 'Đã xử lý nghĩa vụ', paidAmount: 'Đã thanh toán', refundedAmount: 'Đã hoàn', pendingRefundAmount: 'Chờ hoàn',
  pendingAmount: 'Đang chờ', processingAmount: 'Đang xử lý', refundReservedAmount: 'Dự trữ hoàn tiền', totalAmount: 'Tổng tiền',
  total: 'Tổng', amount: 'Số tiền', count: 'Số lượng', orderCount: 'Số đơn', totalCount: 'Tổng số',
  orders: 'Đơn hàng', wallets: 'Ví cửa hàng', deposits: 'Tiền cọc', payouts: 'Chi trả', withdrawals: 'Rút tiền',
  overpayments: 'Tiền thừa', bankVerification: 'Xác minh ngân hàng', storeWalletsFrozen: 'Ví cửa hàng phong tỏa',
  orderRefunds: 'Hoàn tiền đơn hàng', billingOverpayment: 'Nghĩa vụ tiền thừa', subscription: 'Gói dịch vụ', rental: 'Thuê nút',
};
const panel = 'rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm shadow-slate-900/[0.02] dark:border-slate-800 dark:bg-slate-900';
const control = 'min-h-10 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900 disabled:opacity-40';

// Only render amounts supplied by the API. Missing data is never interpreted as zero.
function Breakdown({ value }: { value: any }) {
  if (value == null) return <p className="text-sm text-slate-500">Chưa nhận được dữ liệu mục này.</p>;
  if (typeof value !== 'object') return <p className="font-semibold">{money(value)}</p>;
  return <dl className="grid gap-x-6 sm:grid-cols-2">{Object.entries(value).filter(([key, item]) => item != null && typeof item !== 'boolean' && !Array.isArray(item) && !['asOf', 'timezone', 'periodBoundary'].includes(key)).map(([key, item]) => <div key={key} className={`border-b border-slate-100 py-3 dark:border-slate-800 ${typeof item === 'object' ? 'sm:col-span-2' : ''}`}><dt className="text-xs text-slate-500 dark:text-slate-400">{labels[key] || key.replace(/([a-z])([A-Z])/g, '$1 $2')}</dt><dd className="mt-1.5 text-sm font-semibold tabular-nums">{typeof item === 'object' ? <Breakdown value={item} /> : /count$|orders$|quantity$/i.test(key) ? `${Number(item).toLocaleString('vi-VN')}${/orders$/i.test(key) ? ' đơn' : ''}` : number(item) !== null ? money(item) : String(item)}</dd></div>)}</dl>;
}

const detailColumns: Record<string, Field[]> = {
  ledger: [['createdAt', 'Thời gian'], ['type', 'Loại giao dịch'], ['amount', 'Số tiền'], ['balanceBefore', 'Số dư trước'], ['balanceAfter', 'Số dư sau'], ['referenceId', 'Tham chiếu']],
  withdrawals: [['createdAt', 'Yêu cầu lúc'], ['requestedAmount', 'Yêu cầu rút'], ['transferredAmount', 'Đã chuyển'], ['bankAccountMasked', 'Tài khoản nhận'], ['status', 'Trạng thái'], ['processedAt', 'Xử lý lúc'], ['failureReason', 'Lý do lỗi'], ['refundedToWallet', 'Đã trả về ví']],
  'store-cash': [['createdAt', 'Thời gian'], ['voucherCode', 'Phiếu thu'], ['rentalId', 'Hợp đồng'], ['collectorName', 'Người thu'], ['offsetAmount', 'Tiền đối trừ'], ['reconciliationStatus', 'Đối soát']],
  orders: [['orderCode', 'Mã đơn'], ['storeName', 'Cửa hàng'], ['totalAmount', 'Giá trị'], ['paymentMethod', 'Thanh toán'], ['paymentStatus', 'Trạng thái tiền'], ['orderStatus', 'Trạng thái đơn']],
  wallets: [['storeName', 'Cửa hàng'], ['balance', 'Số dư khả dụng'], ['frozenBalance', 'Đang tạm giữ'], ['ledgerSum', 'Tổng sổ cái'], ['discrepancy', 'Chênh lệch']],
  deposits: [['rentalCode', 'Hợp đồng'], ['amount', 'Số tiền'], ['status', 'Trạng thái'], ['createdAt', 'Thời gian']],
  payouts: [['referenceId', 'Tham chiếu'], ['requestedAmount', 'Yêu cầu'], ['transferredAmount', 'Đã chuyển'], ['status', 'Trạng thái'], ['processedAt', 'Xử lý lúc']],
  overpayments: [['referenceId', 'Tham chiếu'], ['amount', 'Số tiền'], ['status', 'Trạng thái'], ['createdAt', 'Thời gian']],
  'bank-verifications': [['referenceId', 'Tham chiếu'], ['amount', 'Số tiền'], ['status', 'Trạng thái'], ['createdAt', 'Thời gian']],
};
const statusLabels: Record<string, string> = { MATCHED: 'Đã khớp', UNMATCHED: 'Chưa khớp', PENDING: 'Đang chờ', PROCESSING: 'Đang xử lý', SUCCESS: 'Thành công', SUCCEEDED: 'Thành công', FAILED: 'Thất bại', PAID: 'Đã thanh toán', REFUNDED: 'Đã hoàn', COMPLETED: 'Hoàn tất', CANCELLED: 'Đã hủy', ORDER_REVENUE: 'Doanh thu đơn hàng', SUBSCRIPTION_PAYMENT: 'Phí gói dịch vụ', WALLET_TOPUP: 'Nạp tiền ví', COD_COMMISSION_DEBIT: 'Khấu trừ hoa hồng COD', STORE_RENTAL_DEPOSIT_REFUND: 'Hoàn cọc thuê nút', WITHDRAWAL_DEBIT: 'Rút tiền', WITHDRAWAL_REFUND: 'Hoàn rút tiền', RENTAL_CASH_COLLECTION_OFFSET: 'Đối trừ thu hộ', COD: 'Tiền mặt', PAYOS: 'PayOS' };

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
    ? 'Vui lòng chọn đầy đủ Từ ngày và Đến ngày.'
    : fromDate > toDate
      ? 'Từ ngày không được lớn hơn Đến ngày.'
      : fromDate > today || toDate > today
        ? 'Không thể chọn ngày ở tương lai.'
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
      if (body?.success === false || body?.data == null) throw new Error('Dữ liệu phản hồi chưa hợp lệ.');
      if (details) {
        const items = Array.isArray(body.data) ? body.data : body.data.items;
        if (!Array.isArray(items) || !body.pagination) throw new Error('Chưa nhận được danh sách và thông tin phân trang hợp lệ.');
        setRows(items); setPagination(body.pagination);
      } else {
        if (typeof body.data !== 'object' || Array.isArray(body.data)) throw new Error('Chưa nhận được báo cáo hợp lệ.');
        setSummary(body.data);
      }
    }).catch(err => { if (current() && !controller.signal.aborted) setError(typeof err.response?.data?.message === 'string' ? err.response.data.message : err.message || 'Không tải được dữ liệu.'); })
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
  const tabs = admin ? [['overview', 'Tổng quan'], ['inflow', 'Khoản thu'], ['outflow', 'Khoản chi'], ['revenue', 'Doanh thu nền tảng'], ['obligations', 'Nghĩa vụ'], ['details', 'Đối soát']] : [['overview', 'Tổng quan'], ['wallet', 'Ví trong kỳ'], ['channels', 'Kênh thanh toán'], ['products', 'Sản phẩm & danh mục'], ['details', 'Sổ giao dịch']];
  const groups: Record<string, Field[]> = admin ? {
    overview: [['realCashInflow', 'Tiền thực nhận'], ['internalLedgerMovements', 'Biến động nội bộ ví'], ['platformRevenue', 'Doanh thu nền tảng'], ['storeCashCollected', 'COD & thu hộ tại shop']],
    inflow: [['realCashInflow', 'Tiền thực nhận có chứng từ PayOS']],
    outflow: [['realCashOutflow', 'Tiền thực chi'], ['billingOverpayment.resolvedObligationsAmount', 'Đã xử lý nghĩa vụ tiền thừa']],
    revenue: [['platformRevenue', 'Doanh thu nền tảng']],
    obligations: [['pendingObligations', 'Nghĩa vụ đang chờ (toàn bộ thời gian)']],
  } : {
    overview: [['sales', 'Doanh thu bán hàng']], wallet: [['walletPeriod', 'Biến động ví trong kỳ'], ['walletCurrent', 'Số dư ví hiện tại']],
    channels: [['paymentChannels', 'PayOS & COD'], ['bankVerification', 'Xác minh ngân hàng'], ['serviceCosts', 'Chi phí dịch vụ']],
  };
  return <div className="mx-auto max-w-7xl space-y-5 text-slate-900 dark:text-slate-100">
    <header className="flex flex-wrap items-center justify-between gap-3"><div><Link to={admin ? '/admin/dashboard?section=ANALYTICS' : '/store/analytics'} className="mb-2 inline-flex items-center gap-1 text-sm text-sky-700 dark:text-sky-300"><ArrowLeft size={16} />Báo cáo doanh thu</Link><h1 className="text-2xl font-bold">Dòng tiền & đối soát</h1><p className="mt-1 text-sm text-slate-500">Tiền thực thu, doanh thu và nghĩa vụ được trình bày riêng.</p></div><button type="button" onClick={refresh} disabled={loading || invalidRange} className={control}><RefreshCw size={15} className={`mr-2 inline ${loading ? 'animate-spin' : ''}`} />Làm mới</button></header>
    <div className={`${panel} flex flex-col gap-3`}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-sm font-medium">Từ ngày<div className="relative mt-1"><button type="button" onClick={() => fromInputRef.current?.showPicker?.()} aria-label="Mở lịch Từ ngày" className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-[#0E6BA8] cursor-pointer"><Calendar size={15} /></button><input name="cashflowpage-tu-ngay-1" ref={fromInputRef} aria-label="Từ ngày" type="date" style={{ colorScheme: 'light' }} value={fromDate} max={toDate && toDate <= today ? toDate : today} onChange={event => { setFromDate(event.target.value); setPage(1); }} className={`${control} block pl-9 ${invalidRange ? '!border-rose-400 focus:!border-rose-500' : ''}`} /></div></label>
          <label className="text-sm font-medium">Đến ngày<div className="relative mt-1"><button type="button" onClick={() => toInputRef.current?.showPicker?.()} aria-label="Mở lịch Đến ngày" className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-[#0E6BA8] cursor-pointer"><Calendar size={15} /></button><input name="cashflowpage-den-ngay-2" ref={toInputRef} aria-label="Đến ngày" type="date" style={{ colorScheme: 'light' }} value={toDate} min={fromDate || undefined} max={today} onChange={event => { setToDate(event.target.value); setPage(1); }} className={`${control} block pl-9 ${invalidRange ? '!border-rose-400 focus:!border-rose-500' : ''}`} /></div></label>
          <label className="text-sm font-medium">Gộp theo<select name="cashflowpage-select-3" value={groupBy} onChange={event => { setGroupBy(event.target.value); setPage(1); }} className={`${control} mt-1 block`}>{[['day', 'Ngày'], ['week', 'Tuần'], ['month', 'Tháng'], ['year', 'Năm']].map(([value, text]) => <option key={value} value={value}>{text}</option>)}</select></label>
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
                {days} ngày qua
              </button>
            );
          })}
          <span className="text-xs text-slate-400 ml-1">UTC+7</span>
        </div>
      </div>
    </div>
    {invalidRange && <p role="alert" className="text-xs font-medium text-rose-600">{dateError}</p>}
    <div className="flex flex-wrap items-center justify-between gap-3">
      <nav aria-label="Báo cáo dòng tiền" className="inline-flex flex-wrap items-center gap-1.5 rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-slate-100/70 dark:bg-slate-900/70 p-1.5 overflow-x-auto">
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
          <Link to="/store/finance" className="hover:underline">Gói dịch vụ & ngân hàng ↗</Link>
          <Link to="/store/devices" className="hover:underline">Nút IoT ↗</Link>
        </div>
      )}
    </div>
    {loading && <p role="status" className={panel}>Đang tải dữ liệu hệ thống…</p>}
    {error && <div role="alert" className={`${panel} text-rose-600`}>{error}<button type="button" onClick={refresh} className="ml-3 font-semibold underline">Thử lại</button></div>}
    {!loading && !error && summary && <>
      <p className="text-xs text-slate-500">Cập nhật: {date(summary.asOf)} · Kỳ báo cáo: {date(summary.periodBoundary?.from)} → trước {date(summary.periodBoundary?.toExclusive)}</p>
      {!admin && tab === 'overview' && <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{storeKpis.map(([path, label]) => <div className={panel} key={path}><p className="text-xs text-slate-500">{label}</p><p className="mt-3 text-2xl font-bold tracking-tight tabular-nums text-[#287da8] dark:text-sky-300">{money(path === 'serviceTotal' ? serviceTotal : at(summary, path))}</p></div>)}</div>}
      {tab === 'overview' && <section className={panel}><h2 className="mb-4 font-semibold">Diễn biến trong kỳ</h2>{!admin && <div className="mb-4 flex justify-end gap-1"><button type="button" aria-pressed={chartMode === 'total'} onClick={() => setChartMode('total')} className={`rounded-lg px-3 py-1.5 text-xs ${chartMode === 'total' ? 'bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-200' : 'text-slate-500'}`}>{'T\u1ed5ng doanh thu'}</button><button type="button" aria-pressed={chartMode === 'channels'} onClick={() => setChartMode('channels')} className={`rounded-lg px-3 py-1.5 text-xs ${chartMode === 'channels' ? 'bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-200' : 'text-slate-500'}`}>{'Theo k\u00eanh'}</button></div>}{chartRows.length ? <div className="h-80 sm:h-96"><ResponsiveContainer width="100%" height="100%"><AreaChart data={chartRows} margin={{ top: 16, right: 12, bottom: 8, left: 8 }}><defs>{series.map((key, index) => <linearGradient key={key} id={`cashflow-${key}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={['#287da8', '#10b981', '#f59e0b'][index]} stopOpacity={0.32} /><stop offset="95%" stopColor={['#287da8', '#10b981', '#f59e0b'][index]} stopOpacity={0.02} /></linearGradient>)}</defs><CartesianGrid strokeDasharray="4 5" vertical={false} stroke="#94a3b8" strokeOpacity={0.18} /><XAxis dataKey="label" axisLine={false} tickLine={false} minTickGap={40} tick={{ fontSize: 11, fill: '#64748b' }} tickMargin={12} /><YAxis axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: '#64748b' }} tickFormatter={value => new Intl.NumberFormat('vi-VN', { notation: 'compact', maximumFractionDigits: 1 }).format(value)} width={60} /><Tooltip contentStyle={{ borderRadius: 12, border: '1px solid #e2e8f0', boxShadow: '0 8px 24px #0f172a14', color: '#0f172a' }} formatter={(value: any) => money(value)} /><Legend />{series.map((key, index) => <Area type="monotone" strokeWidth={2.5} fill={`url(#cashflow-${key})`} activeDot={{ r: 5, strokeWidth: 3, stroke: '#fff' }} key={key} dataKey={key} name={labels[key] || (key === 'realCashInflow' ? 'Tiền thực nhận' : 'Tiền thực chi')} stroke={['#287da8', '#10b981', '#f59e0b'][index]} dot={false} connectNulls={false} />)}</AreaChart></ResponsiveContainer></div> : <p className="text-sm text-slate-500">API chưa trả chuỗi dữ liệu trong kỳ.</p>}</section>}
      <div className="grid gap-4 md:grid-cols-2">{(groups[tab] || []).map(([key, label], index, list) => <section key={key} className={`${panel} ${list.length % 2 === 1 && index === list.length - 1 ? 'md:col-span-2' : ''}`}><h2 className="mb-3 font-semibold">{label}</h2><Breakdown value={at(summary, key)} /></section>)}</div>
      {tab === 'wallet' && summary.walletPeriod?.hasOpeningBalanceHistory === false && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200">Ví mới hoặc chưa có lịch sử trước kỳ báo cáo.</p>}
      {admin && tab === 'obligations' && <p className="text-sm text-slate-500">Nghĩa vụ đang chờ không chịu bộ lọc ngày. Không cộng lại tiền rút đang chờ với phần ví đã phong tỏa.</p>}
      {tab === 'products' && <div className="grid gap-4 md:grid-cols-2">{[['byProduct', 'Theo sản phẩm'], ['byCategory', 'Theo danh mục']].map(([key, title]) => <section className={panel} key={key}><h2 className="mb-3 font-semibold">{title}</h2>{Array.isArray(summary[key]) && summary[key].length ? summary[key].map((item: any, index: number) => <div key={index} className="border-b py-3 dark:border-slate-800"><p className="font-medium">{item.productName || item.categoryName || item.name || '—'}</p><Breakdown value={Object.fromEntries(Object.entries(item).filter(([field]) => !/name|id/i.test(field)))} /></div>) : <p className="text-sm text-slate-500">Chưa nhận được dữ liệu mục này.</p>}</section>)}</div>}
    </>}
    {details && <section className={panel}>
      <div className="mb-4 flex flex-wrap gap-2"><label className="text-sm">Bảng chi tiết<select name="cashflowpage-bang-chi-tiet-4" aria-label="Bảng chi tiết" value={detailType} onChange={event => { setDetailType(event.target.value); setFilter(''); setPage(1); }} className={`${control} ml-2`}>{(admin ? [['orders', 'Đơn hàng'], ['wallets', 'Ví'], ['deposits', 'Tiền cọc'], ['payouts', 'Chi trả'], ['overpayments', 'Tiền thừa'], ['bank-verifications', 'Xác minh ngân hàng'], ['store-cash', 'Thu hộ tại shop']] : [['ledger', 'Sổ giao dịch'], ['withdrawals', 'Rút tiền'], ['store-cash', 'Thu hộ tại shop']]).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>{!admin && detailType !== 'store-cash' && <label className="text-sm">Lọc<select name="cashflowpage-loc-giao-dich-5" aria-label="Lọc giao dịch" value={filter} onChange={event => { setFilter(event.target.value); setPage(1); }} className={`${control} ml-2`}><option value="">Tất cả</option>{(detailType === 'ledger' ? ['ORDER_REVENUE', 'SUBSCRIPTION_PAYMENT', 'WALLET_TOPUP', 'COD_COMMISSION_DEBIT', 'STORE_RENTAL_DEPOSIT_REFUND', 'WITHDRAWAL_DEBIT', 'WITHDRAWAL_REFUND', 'RENTAL_CASH_COLLECTION_OFFSET'] : ['PENDING', 'PROCESSING', 'SUCCEEDED', 'FAILED']).map(value => <option key={value} value={value}>{statusLabels[value]}</option>)}</select></label>}</div>
      {!loading && !error && <><div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr>{detailColumns[detailType].map(([key, label]) => <th key={key} className="whitespace-nowrap border-b p-3 dark:border-slate-700">{label}</th>)}</tr></thead><tbody>{rows.map((row, index) => <tr key={row.id || index}>{detailColumns[detailType].map(([key]) => <td key={key} className="border-b p-3 dark:border-slate-800">{row[key] == null ? '—' : /At$/.test(key) ? date(row[key]) : /amount|balance/i.test(key) ? money(row[key]) : typeof row[key] === 'boolean' ? row[key] ? 'Có' : 'Không' : statusLabels[row[key]] || String(row[key])}</td>)}</tr>)}</tbody></table></div>{rows.length === 0 && <p className="py-8 text-center text-sm text-slate-500">Không có giao dịch phù hợp trong kỳ.</p>}<nav aria-label="Trang giao dịch" className="mt-4 flex items-center justify-center gap-3"><button type="button" disabled={page <= 1} onClick={() => setPage(value => value - 1)} className={control}>‹ Trước</button><span>Trang {page} / {Math.max(1, pagination?.totalPages || 1)}</span><button type="button" disabled={page >= (pagination?.totalPages || 1)} onClick={() => setPage(value => value + 1)} className={control}>Sau ›</button></nav></>}
    </section>}
  </div>;
};
