import React from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Inbox,
  RefreshCw,
  WifiOff,
  XCircle,
} from 'lucide-react';

export type SmartStatusTone =
  | 'success'
  | 'warning'
  | 'danger'
  | 'info'
  | 'neutral';

const TONE_STYLES: Record<SmartStatusTone, string> = {
  success:
    'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/70',
  warning:
    'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/70',
  danger:
    'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800/70',
  info:
    'bg-sky-50 text-[#0E6BA8] border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800/70',
  neutral:
    'bg-slate-100 text-slate-700 border-slate-200 dark:bg-zinc-800 dark:text-zinc-300 dark:border-zinc-700',
};

const TONE_ICONS: Record<SmartStatusTone, React.ComponentType<{ className?: string }>> = {
  success: CheckCircle2,
  warning: AlertTriangle,
  danger: XCircle,
  info: Clock,
  neutral: WifiOff,
};

export interface SmartStatusBadgeProps {
  tone: SmartStatusTone;
  label: string;
  icon?: React.ComponentType<{ className?: string }>;
  className?: string;
}

/**
 * Accessible status badge: always conveys state with BOTH icon + text label
 * (never relies on color alone).
 */
export const SmartStatusBadge: React.FC<SmartStatusBadgeProps> = ({
  tone,
  label,
  icon,
  className = '',
}) => {
  const Icon = icon || TONE_ICONS[tone];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold whitespace-nowrap ${TONE_STYLES[tone]} ${className}`}
    >
      <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
};

export interface SmartKpiCardProps {
  label: string;
  value: React.ReactNode;
  hint?: string;
  icon?: React.ComponentType<{ className?: string }>;
  tone?: SmartStatusTone;
  className?: string;
}

export const SmartKpiCard: React.FC<SmartKpiCardProps> = ({
  label,
  value,
  hint,
  icon: Icon,
  tone = 'info',
  className = '',
}) => (
  <div
    className={`rounded-2xl border border-slate-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 sm:p-5 flex flex-col gap-2 shadow-2xs ${className}`}
  >
    <div className="flex items-center justify-between gap-2">
      <span className="text-xs font-medium text-slate-500 dark:text-zinc-400">
        {label}
      </span>
      {Icon && (
        <span
          className={`w-8 h-8 rounded-xl border flex items-center justify-center shrink-0 ${TONE_STYLES[tone]}`}
        >
          <Icon className="w-4 h-4" aria-hidden="true" />
        </span>
      )}
    </div>
    <div className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white tabular-nums">
      {value}
    </div>
    {hint && (
      <p className="mt-auto text-[11.5px] text-slate-500 dark:text-zinc-400">
        {hint}
      </p>
    )}
  </div>
);

export const SmartSkeletonCard: React.FC<{ count?: number; className?: string }> = ({
  count = 4,
  className = 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4',
}) => (
  <div className={className} role="status" aria-label="Đang tải dữ liệu">
    {Array.from({ length: count }, (_, idx) => (
      <div
        key={idx}
        className="rounded-2xl border border-slate-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 space-y-3 animate-pulse motion-reduce:animate-none"
      >
        <div className="h-3.5 w-24 rounded bg-slate-200 dark:bg-zinc-800" />
        <div className="h-7 w-32 rounded bg-slate-200 dark:bg-zinc-800" />
        <div className="h-3 w-full rounded bg-slate-100 dark:bg-zinc-800/70" />
      </div>
    ))}
  </div>
);

export const SmartSkeletonTable: React.FC<{ rows?: number }> = ({ rows = 5 }) => (
  <div
    className="rounded-2xl border border-slate-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 divide-y divide-slate-100 dark:divide-zinc-800 overflow-hidden"
    role="status"
    aria-label="Đang tải bảng dữ liệu"
  >
    {Array.from({ length: rows }, (_, idx) => (
      <div
        key={idx}
        className="flex items-center justify-between gap-4 px-5 py-4 animate-pulse motion-reduce:animate-none"
      >
        <div className="h-4 w-1/3 rounded bg-slate-200 dark:bg-zinc-800" />
        <div className="h-4 w-1/4 rounded bg-slate-100 dark:bg-zinc-800/70" />
        <div className="h-6 w-20 rounded-full bg-slate-200 dark:bg-zinc-800" />
      </div>
    ))}
  </div>
);

export interface SmartEmptyStateProps {
  title: string;
  description?: string;
  icon?: React.ComponentType<{ className?: string }>;
  action?: React.ReactNode;
}

export const SmartEmptyState: React.FC<SmartEmptyStateProps> = ({
  title,
  description,
  icon: Icon = Inbox,
  action,
}) => (
  <div className="rounded-2xl border border-dashed border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 p-8 sm:p-10 text-center space-y-3">
    <div className="mx-auto w-12 h-12 rounded-2xl bg-sky-50 dark:bg-sky-950/40 text-[#0E6BA8] dark:text-sky-400 flex items-center justify-center">
      <Icon className="w-6 h-6" aria-hidden="true" />
    </div>
    <div className="space-y-1 max-w-md mx-auto">
      <h3 className="text-sm font-bold text-slate-900 dark:text-white">{title}</h3>
      {description && (
        <p className="text-xs leading-relaxed text-slate-500 dark:text-zinc-400">
          {description}
        </p>
      )}
    </div>
    {action && <div className="pt-1 flex justify-center">{action}</div>}
  </div>
);

export interface SmartErrorStateProps {
  title?: string;
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
}

export const SmartErrorState: React.FC<SmartErrorStateProps> = ({
  title = 'Không thể tải dữ liệu',
  message,
  onRetry,
  retryLabel = 'Thử lại',
}) => (
  <div
    role="alert"
    className="rounded-2xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/25 p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
  >
    <div className="flex items-start gap-3">
      <AlertCircle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
      <div>
        <h3 className="text-sm font-bold text-rose-900 dark:text-rose-200">{title}</h3>
        <p className="text-xs text-rose-800/90 dark:text-rose-300 mt-0.5 leading-relaxed">
          {message}
        </p>
      </div>
    </div>
    {onRetry && (
      <button
        type="button"
        onClick={onRetry}
        className="inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[38px] rounded-xl bg-white dark:bg-zinc-900 border border-rose-200 dark:border-rose-800 px-4 py-2 text-xs font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-50 cursor-pointer shrink-0"
      >
        <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
        <span>{retryLabel}</span>
      </button>
    )}
  </div>
);

export interface SmartCountdownBannerProps {
  /** Remaining seconds derived from order.cancelWindowSeconds (default BE: 120s). */
  secondsLeft: number;
  orderCode: string;
  productName?: string;
  onCancel?: () => void;
  cancelling?: boolean;
}

export const SmartCountdownBanner: React.FC<SmartCountdownBannerProps> = ({
  secondsLeft,
  orderCode,
  productName,
  onCancel,
  cancelling = false,
}) => {
  if (secondsLeft <= 0) return null;
  const mins = Math.floor(secondsLeft / 60);
  const secs = secondsLeft % 60;
  const formatted = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;

  return (
    <div
      role="status"
      aria-live="polite"
      className="rounded-2xl border border-sky-200 bg-sky-50/85 dark:border-sky-800 dark:bg-sky-950/35 px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
    >
      <div className="flex items-start gap-3 min-w-0">
        <span className="w-9 h-9 rounded-xl bg-[#0E6BA8] text-white flex items-center justify-center shrink-0">
          <Clock className="w-4 h-4" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
            Đã tạo đơn <span className="font-mono">{orderCode}</span>
            {productName ? ` · ${productName}` : ''}
          </p>
          <p className="text-xs text-slate-600 dark:text-sky-200/80 mt-0.5">
            Nếu bấm nhầm, bạn có thể hủy trong{' '}
            <strong className="font-mono tabular-nums text-[#0E6BA8] dark:text-sky-300">
              {formatted}
            </strong>
            .
          </p>
        </div>
      </div>
      {onCancel && (
        <button
          type="button"
          disabled={cancelling}
          onClick={onCancel}
          className="inline-flex items-center justify-center min-h-[44px] sm:min-h-[38px] rounded-xl border border-rose-200 bg-white dark:bg-zinc-900 px-4 py-2 text-xs font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-50 disabled:opacity-50 cursor-pointer shrink-0"
        >
          {cancelling ? 'Đang hủy...' : 'Hủy đơn'}
        </button>
      )}
    </div>
  );
};
