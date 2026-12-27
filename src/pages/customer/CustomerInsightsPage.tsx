import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowDownLeft,
  Calendar,
  CreditCard,
  RefreshCw,
  ShieldCheck,
  ShoppingBag,
  Store,
  Wallet,
} from 'lucide-react';
import { api } from '../../services/api';
import { useDashboardRefresh } from '../../hooks/useDashboardRefresh';
import {
  SmartEmptyState,
  SmartErrorState,
  SmartKpiCard,
  SmartSkeletonCard,
  SmartSkeletonTable,
  SmartStatusBadge,
} from '../../components/ui/SmartPrimitives';

const formatVnd = (amount: number) => {
  const safe = Number.isFinite(amount) ? amount : 0;
  return new Intl.NumberFormat('vi-VN', {
    style: 'currency',
    currency: 'VND',
    maximumFractionDigits: 0,
  }).format(safe);
};

const getAt = (obj: any, path: string): number => {
  if (!obj || typeof obj !== 'object') return 0;
  const val = path.split('.').reduce((acc: any, k) => (acc == null ? undefined : acc[k]), obj);
  const num = Number(val);
  return Number.isFinite(num) ? Math.max(0, num) : 0;
};

const parseValidTimestamp = (raw: unknown): number => {
  if (!raw || typeof raw !== 'string') return 0;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? ms : 0;
};

const toIsoDate = (d: Date) => d.toISOString().slice(0, 10);

const TYPE_LABELS: Record<string, string> = {
  ORDER_PURCHASE: 'Mua hàng',
  DEPOSIT_REFUND: 'Hoàn cọc thiết bị',
  ORDER_REFUND: 'Hoàn tiền đơn hàng',
};

const STATUS_LABELS: Record<string, string> = {
  UNPAID: 'Chưa thanh toán',
  PAID: 'Đã thanh toán',
  COMPLETED: 'Hoàn tất',
  SUCCESS: 'Thành công',
  SUCCEEDED: 'Thành công',
  REFUNDED: 'Đã hoàn tiền',
  PENDING: 'Đang chờ',
  PENDING_APPROVAL: 'Chờ duyệt',
  PENDING_PAYOUT: 'Chờ chi trả',
  PENDING_RECONCILIATION: 'Chờ đối soát',
  PROCESSING: 'Đang xử lý',
  FAILED: 'Thất bại',
  CANCELLED: 'Đã hủy',
  REJECTED: 'Từ chối',
};

const PAYMENT_METHOD_LABELS: Record<string, string> = {
  PAYOS: 'Chuyển khoản PayOS',
  PAYOS_PAYOUT: 'Chi hoàn PayOS',
  COD: 'Tiền mặt (COD)',
  CASH_STORE: 'Tiền mặt tại quầy',
};

export const CustomerInsightsPage: React.FC = () => {
  const [days, setDays] = useState<7 | 30 | 90>(30);
  const [sortOrder, setSortOrder] = useState<'desc' | 'asc'>('desc');
  const [typeFilter, setTypeFilter] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('');
  const [page, setPage] = useState(1);

  const [summary, setSummary] = useState<any | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(true);
  const [summaryError, setSummaryError] = useState<string | null>(null);

  const [transactions, setTransactions] = useState<any[]>([]);
  const [txTotalPages, setTxTotalPages] = useState(1);
  const [txLoading, setTxLoading] = useState(true);
  const [txError, setTxError] = useState<string | null>(null);

  const [stores, setStores] = useState<any[]>([]);

  const rangeParams = useCallback(() => {
    const end = new Date();
    const start = new Date();
    start.setDate(end.getDate() - days);
    return {
      fromDate: toIsoDate(start),
      toDate: toIsoDate(end),
      groupBy: days >= 90 ? 'week' : 'day',
    };
  }, [days]);

  const loadSummary = useCallback(async () => {
    setSummaryLoading(true);
    setSummaryError(null);
    try {
      const res = await api.get('/customers/me/analytics/cashflow', {
        params: rangeParams(),
      });
      setSummary(res.data?.data ?? res.data);
    } catch (err: any) {
      setSummaryError(
        err?.response?.data?.message || err?.message || 'Không thể tải thống kê chi tiêu.',
      );
    } finally {
      setSummaryLoading(false);
    }
  }, [rangeParams]);

  const loadTransactions = useCallback(async () => {
    const safeDays = ([7, 30, 90] as const).includes(days) ? days : 30;
    const safePage = Math.max(1, Math.floor(Number(page) || 1));
    const validType = typeFilter && Object.prototype.hasOwnProperty.call(TYPE_LABELS, typeFilter) ? typeFilter : '';
    const validMethod = paymentMethod && Object.prototype.hasOwnProperty.call(PAYMENT_METHOD_LABELS, paymentMethod) ? paymentMethod : '';
    setTxLoading(true);
    setTxError(null);
    try {
      const res = await api.get('/customers/me/analytics/cashflow/transactions', {
        params: {
          ...rangeParams(),
          page: safePage,
          pageSize: 15,
          ...(validType ? { type: validType } : {}),
          ...(validMethod ? { paymentMethod: validMethod } : {}),
        },
      });
      const payload = res.data?.data ?? res.data;
      const rawItems = Array.isArray(payload?.items)
        ? payload.items
        : Array.isArray(payload)
          ? payload
          : [];
      const validatedItems = rawItems
        .filter((item: any) => item && typeof item === 'object')
        .map((item: any) => ({
          ...item,
          amount: Number.isFinite(Number(item.amount)) ? Number(item.amount) : 0,
          _ts: parseValidTimestamp(item.date || item.createdAt),
        }))
        .sort((a: any, b: any) => (sortOrder === 'desc' ? b._ts - a._ts : a._ts - b._ts));
      const totalPages = Math.max(
        1,
        Math.floor(
          Number(
            res.data?.pagination?.totalPages ??
              payload?.pagination?.totalPages ??
              1,
          ) || 1,
        ),
      );
      setTransactions(validatedItems);
      setTxTotalPages(totalPages);
      if (safePage > totalPages) setPage(totalPages);
      if (safeDays !== days) setDays(safeDays);
    } catch (err: any) {
      setTxError(
        err?.response?.data?.message || err?.message || 'Không thể tải lịch sử giao dịch.',
      );
    } finally {
      setTxLoading(false);
    }
  }, [rangeParams, page, days, sortOrder, typeFilter, paymentMethod]);

  useDashboardRefresh(() => Promise.all([loadSummary(), loadTransactions()]), 'customer-insights');

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  useEffect(() => {
    void loadTransactions();
  }, [loadTransactions]);

  useEffect(() => {
    api
      .get('/stores', { params: { limit: 6 } })
      .then((res) => {
        const raw = Array.isArray(res.data?.data)
          ? res.data.data
          : Array.isArray(res.data?.data?.items)
            ? res.data.data.items
            : [];
        setStores(raw.slice(0, 6));
      })
      .catch(() => {});
  }, []);

  const paidOrders = getAt(summary, 'purchases.paidTotal');
  const rentalFees = getAt(summary, 'rentalFeesByCustomer');
  const heldDeposit = getAt(summary, 'deposits.heldAmount');
  const receivedBack = getAt(summary, 'totalReceivedBack');
  const unpaidOrders = getAt(summary, 'unpaid.unpaidOrdersAmount');
  const pendingRefunds =
    getAt(summary, 'orderRefunds.pendingVerificationAmount') +
    getAt(summary, 'orderRefunds.processingAmount') +
    getAt(summary, 'deposits.refundReservedAmount') +
    getAt(summary, 'bankVerification.pendingRefundAmount');

  return (
    <div className="max-w-6xl mx-auto space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-semibold text-[#0E6BA8]">Tài chính cá nhân</p>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">
            Thống kê chi tiêu
          </h1>
          <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
            Theo dõi tiền mua hàng, phí thuê nút bấm, tiền cọc đang giữ và hoàn tiền của bạn.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl bg-slate-200/75 dark:bg-zinc-800 p-1 text-xs">
            {([7, 30, 90] as const).map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => {
                  setDays(d);
                  setPage(1);
                }}
                className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 font-semibold transition-all cursor-pointer ${
                  days === d
                    ? 'bg-white dark:bg-zinc-900 text-[#0E6BA8] shadow-sm'
                    : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900'
                }`}
              >
                <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{d} ngày</span>
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => {
              void loadSummary();
              void loadTransactions();
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-zinc-200 hover:bg-slate-50 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Làm mới</span>
          </button>
        </div>
      </div>

      {/* KPI Summary Grid */}
      {summaryLoading ? (
        <SmartSkeletonCard count={4} />
      ) : summaryError ? (
        <SmartErrorState message={summaryError} onRetry={() => void loadSummary()} />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <SmartKpiCard
            label="Đã thanh toán đơn hàng"
            value={formatVnd(paidOrders)}
            hint={unpaidOrders > 0 ? `Chưa thanh toán: ${formatVnd(unpaidOrders)}` : 'Không có đơn nợ'}
            icon={ShoppingBag}
            tone="info"
          />
          <SmartKpiCard
            label="Phí thuê nút bấm"
            value={formatVnd(rentalFees)}
            hint={`Trong ${days} ngày gần nhất`}
            icon={CreditCard}
            tone="neutral"
          />
          <SmartKpiCard
            label="Tiền cọc đang giữ"
            value={formatVnd(heldDeposit)}
            hint="Hoàn lại 100% khi trả nút nguyên vẹn"
            icon={ShieldCheck}
            tone="warning"
          />
          <SmartKpiCard
            label="Đã nhận hoàn tiền"
            value={formatVnd(receivedBack)}
            hint={
              pendingRefunds > 0
                ? `Đang chờ xử lý: ${formatVnd(pendingRefunds)}`
                : 'Không có khoản hoàn đang treo'
            }
            icon={ArrowDownLeft}
            tone="success"
          />
        </div>
      )}

      {/* Transactions Filter & Table */}
      <section className="rounded-2xl border border-slate-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden shadow-sm">
        <div className="border-b border-slate-100 dark:border-zinc-800 px-5 py-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Wallet className="w-4 h-4 text-[#0E6BA8]" aria-hidden="true" />
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Lịch sử giao dịch
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Loại giao dịch"
              value={typeFilter}
              onChange={(e) => {
                setTypeFilter(e.target.value);
                setPage(1);
              }}
              className="rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-zinc-200"
            >
              <option value="">Tất cả loại</option>
              {Object.entries(TYPE_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
            <select
              aria-label="Thứ tự thời gian"
              value={sortOrder}
              onChange={(e) => {
                const next = e.target.value === 'asc' ? 'asc' : 'desc';
                setSortOrder(next);
              }}
              className="rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-zinc-200"
            >
              <option value="desc">Mới nhất trước</option>
              <option value="asc">Cũ nhất trước</option>
            </select>
            <select
              aria-label="Phương thức thanh toán"
              value={paymentMethod}
              onChange={(e) => {
                setPaymentMethod(e.target.value);
                setPage(1);
              }}
              className="rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-zinc-200"
            >
              <option value="">Mọi phương thức</option>
              <option value="PAYOS">Chuyển khoản PayOS</option>
              <option value="PAYOS_PAYOUT">Chi hoàn PayOS</option>
              <option value="COD">Tiền mặt (COD)</option>
              <option value="CASH_STORE">Tiền mặt tại quầy</option>
            </select>
          </div>
        </div>

        <div className="p-4 sm:p-5">
          {txLoading ? (
            <SmartSkeletonTable rows={5} />
          ) : txError ? (
            <SmartErrorState message={txError} onRetry={() => void loadTransactions()} />
          ) : transactions.length === 0 ? (
            <SmartEmptyState
              title="Chưa có giao dịch nào trong kỳ này"
              description="Khi bạn đặt đơn qua nút bấm, mua hàng tại Shop hoặc thanh toán phí thuê nút, giao dịch sẽ hiển thị tại đây."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-zinc-800 text-[11px] uppercase tracking-wider text-slate-500">
                    <th className="py-2.5 px-3 font-semibold">Thời gian</th>
                    <th className="py-2.5 px-3 font-semibold">Loại giao dịch</th>
                    <th className="py-2.5 px-3 font-semibold">Phương thức</th>
                    <th className="py-2.5 px-3 font-semibold">Trạng thái</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Số tiền</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                  {transactions.map((tx, idx) => {
                    const st = String(tx.status || '').toUpperCase();
                    const tone = ['PAID', 'COMPLETED', 'SUCCESS', 'SUCCEEDED', 'REFUNDED'].includes(st)
                      ? 'success'
                      : ['FAILED', 'CANCELLED', 'REJECTED'].includes(st)
                        ? 'danger'
                        : 'warning';
                    const rawType = String(tx.type || tx.transactionType || '');
                    const rawMethod = String(tx.paymentMethod || '').toUpperCase();
                    const txTime = tx.date || tx.createdAt;
                    const parsedTime = parseValidTimestamp(txTime);
                    return (
                      <tr key={tx.referenceCode || tx.id || tx.transactionId || idx} className="hover:bg-slate-50/70 dark:hover:bg-zinc-800/40">
                        <td className="py-3 px-3 whitespace-nowrap text-slate-600 dark:text-zinc-300">
                          {parsedTime > 0 ? new Date(parsedTime).toLocaleString('vi-VN') : '—'}
                        </td>
                        <td className="py-3 px-3 font-semibold text-slate-900 dark:text-white">
                          <span>{TYPE_LABELS[rawType] || rawType || 'Giao dịch'}</span>
                          {tx.storeName && (
                            <span className="block text-[11px] font-normal text-slate-500">
                              {tx.storeName}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-3 text-slate-600 dark:text-zinc-300">
                          {PAYMENT_METHOD_LABELS[rawMethod] || tx.paymentMethod || '—'}
                        </td>
                        <td className="py-3 px-3">
                          <SmartStatusBadge tone={tone} label={STATUS_LABELS[st] || 'Đang cập nhật'} />
                        </td>
                        <td className="py-3 px-3 text-right font-bold tabular-nums text-slate-900 dark:text-white">
                          {formatVnd(Number(tx.amount || 0))}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {txTotalPages > 1 && (
            <div className="mt-4 flex items-center justify-center gap-3 text-xs">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="rounded-xl border border-slate-200 dark:border-zinc-700 px-3 py-1.5 font-semibold disabled:opacity-40 cursor-pointer"
              >
                ‹ Trước
              </button>
              <span className="text-slate-500">
                Trang {page} / {txTotalPages}
              </span>
              <button
                type="button"
                disabled={page >= txTotalPages}
                onClick={() => setPage((p) => Math.min(txTotalPages, p + 1))}
                className="rounded-xl border border-slate-200 dark:border-zinc-700 px-3 py-1.5 font-semibold disabled:opacity-40 cursor-pointer"
              >
                Sau ›
              </button>
            </div>
          )}
        </div>
      </section>

      {/* Nearby / Active Stores Quick Summary */}
      {stores.length > 0 && (
        <section className="rounded-2xl border border-slate-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 space-y-3 shadow-sm">
          <div className="flex items-center gap-2">
            <Store className="w-4 h-4 text-[#0E6BA8]" aria-hidden="true" />
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Cửa hàng phục vụ trên hệ thống
            </h2>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {stores.map((st) => (
              <div
                key={st.storeId || st.id}
                className="rounded-xl border border-slate-200/80 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-800/40 p-3.5 text-xs space-y-1"
              >
                <p className="font-bold text-slate-900 dark:text-white truncate">
                  {st.name || st.storeName}
                </p>
                {st.address && (
                  <p className="text-slate-500 dark:text-zinc-400 line-clamp-1">{st.address}</p>
                )}
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
