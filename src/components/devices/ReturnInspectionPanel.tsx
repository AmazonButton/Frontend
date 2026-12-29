import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Activity,
  AlertCircle,
  Bluetooth,
  CheckCircle2,
  ClipboardCheck,
  Cpu,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  Sparkles,
  Wallet,
  X,
} from 'lucide-react';
import { api } from '../../services/api';
import { connectBleForKeymap, pingBleHealth } from '../../services/device-keymap';
import { toast } from '../../context/ToastContext';

export interface ReturnRequestItem {
  returnId: string;
  returnCode: string;
  rentalId: string | null;
  rentalCode?: string | null;
  rentalStatus?: string | null;
  buttonId: string;
  deviceId?: string | null;
  buttonCode?: string | null;
  customName?: string | null;
  inventoryState?: string | null;
  status: 'PENDING_RECEIPT' | 'RECEIVED' | string;
  inspectionNote?: string | null;
  receivedAt?: string | null;
  inspectedAt?: string | null;
  createdAt?: string | null;
  customerName?: string | null;
  customerPhone?: string | null;
  store?: { storeId: string; name: string; code: string } | null;
  depositAmount?: number | null;
  depositRefund?: {
    refundId: string;
    refundCode: string;
    status: string;
    refundAmount: number;
    deductionAmount?: number;
    deductionPercent?: number;
    refundPercent?: number;
    damageCondition?: string;
  } | null;
}

const isCanceledRequest = (err: any, signal: AbortSignal): boolean =>
  signal.aborted || err?.name === 'CanceledError' || err?.code === 'ERR_CANCELED';

const INSPECTION_PRESETS = [
  'Thiết bị hoạt động tốt, đủ phụ kiện, nhận trả hoàn tất',
  'Vỏ trầy xước nhẹ, nút bấm & kết nối hoạt động bình thường',
];

const RETURN_GRADE_GROUPS = {
  LEVEL_A: {
    label: 'Mức A · Nguyên vẹn / Lỗi NSX',
    desc: 'Thiết bị còn tốt, đủ phụ kiện, hoặc lỗi tự nhiên từ NSX / sự cố mạng không gây hỏng — Khấu trừ 0% (Hoàn 100% cọc)',
    condition: 'GOOD' as const,
    deductionPercent: 0,
  },
  LEVEL_B: {
    label: 'Mức B · Hư hỏng nhẹ',
    desc: 'Trầy xước bề mặt, cấn móp nhẹ vỏ nhưng nút bấm & kết nối vẫn hoạt động — Khấu trừ 30% (Hoàn 70% cọc)',
    condition: 'MINOR_DAMAGE' as const,
    deductionPercent: 30,
  },
  LEVEL_C: {
    label: 'Mức C · Hư hỏng nặng',
    desc: 'Nứt vỡ lớn, hỏng phím/mạch chức năng, vẫn thu hồi được thiết bị gốc — Khấu trừ 70% (Hoàn 30% cọc)',
    condition: 'SEVERE_DAMAGE' as const,
    deductionPercent: 70,
  },
  LEVEL_D: {
    label: 'Mức D · Hư hỏng hoàn toàn / Mất thiết bị',
    desc: 'Vào nước chập cháy không sửa được, mất linh kiện hoặc không thu hồi được nút — Khấu trừ 100% (Hoàn 0% cọc)',
    condition: 'SEVERE_DAMAGE' as const,
    deductionPercent: 100,
  },
};

type ReturnGradeGroup = keyof typeof RETURN_GRADE_GROUPS;

export const ReturnInspectionPanel: React.FC<{
  onConfirmed?: () => Promise<void> | void;
  refreshSignal?: number;
}> = ({
  onConfirmed,
  refreshSignal = 0,
}) => {
  const [items, setItems] = useState<ReturnRequestItem[]>([]);
  const [statusFilter, setStatusFilter] = useState<'PENDING_RECEIPT' | 'RECEIVED' | 'ALL'>(
    'PENDING_RECEIPT'
  );
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalItems, setTotalItems] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [inspectingItem, setInspectingItem] = useState<ReturnRequestItem | null>(null);
  const [inspectionNote, setInspectionNote] = useState('');
  const [gradeGroup, setGradeGroup] = useState<ReturnGradeGroup>('LEVEL_A');
  const [condition, setCondition] = useState<'GOOD' | 'MINOR_DAMAGE' | 'SEVERE_DAMAGE'>('GOOD');
  const [deductionPercent, setDeductionPercent] = useState<number>(0);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [confirmResult, setConfirmResult] = useState<any | null>(null);
  const [diagBusy, setDiagBusy] = useState(false);
  const [autoDiagnosis, setAutoDiagnosis] = useState<{
    source: 'BLE' | 'CLOUD' | 'DEAD';
    suggestedGrade: ReturnGradeGroup;
    summary: string;
    details: Array<{ label: string; value: string; ok: boolean }>;
  } | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const genRef = useRef(0);

  const loadReturns = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const gen = ++genRef.current;

    setLoading(true);
    setLoadError('');
    try {
      const res = await api.get('/rentals/returns', {
        params: {
          page,
          pageSize: 12,
          status: statusFilter,
          ...(search.trim() ? { search: search.trim() } : {}),
        },
        signal: controller.signal,
      });
      if (controller.signal.aborted || gen !== genRef.current) return;
      if (res.data?.success && Array.isArray(res.data.data)) {
        const p = res.data.pagination || {};
        setItems(res.data.data);
        setTotalItems(Number(p.totalItems ?? res.data.data.length));
        setTotalPages(Math.max(1, Number(p.totalPages || 1)));
      }
    } catch (err: any) {
      if (isCanceledRequest(err, controller.signal) || gen !== genRef.current) return;
      setLoadError(
        err?.response?.data?.message || 'Không tải được danh sách phiếu trả nút từ máy chủ.'
      );
    } finally {
      if (gen === genRef.current) setLoading(false);
    }
  }, [page, search, statusFilter]);

  useEffect(() => {
    void loadReturns();
  }, [loadReturns]);

  const initialSignalRef = useRef(refreshSignal);
  useEffect(() => {
    if (refreshSignal !== initialSignalRef.current) {
      initialSignalRef.current = refreshSignal;
      void loadReturns();
    }
  }, [refreshSignal, loadReturns]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const openInspectModal = (item: ReturnRequestItem) => {
    setInspectingItem(item);
    setInspectionNote(
      item.inspectionNote || 'Thiết bị hoạt động tốt, đủ phụ kiện, nhận trả hoàn tất'
    );
    setGradeGroup('LEVEL_A');
    setCondition('GOOD');
    setDeductionPercent(0);
    setSubmitError('');
    setConfirmResult(null);
    setAutoDiagnosis(null);
  };

  const applySuggestedGrade = (grade: ReturnGradeGroup, note: string) => {
    const cfg = RETURN_GRADE_GROUPS[grade];
    setGradeGroup(grade);
    setCondition(cfg.condition);
    setDeductionPercent(cfg.deductionPercent);
    setInspectionNote(note);
  };

  const handleAutoDiagnoseBle = async () => {
    if (!inspectingItem || diagBusy) return;
    setDiagBusy(true);
    let server: any = null;
    try {
      const conn = await connectBleForKeymap(navigator);
      server = conn.server;
      const raw = await pingBleHealth(server, 5500);
      const parsed: Record<string, string> = {};
      if (raw.startsWith('HEALTH:')) {
        raw.split('|').forEach((part) => {
          if (part.startsWith('HEALTH:')) parsed.STATUS = part.replace('HEALTH:', '');
          else {
            const [k, v] = part.split('=');
            if (k && v !== undefined) parsed[k] = v;
          }
        });
      }
      const statusOk = parsed.STATUS ? parsed.STATUS === 'OK' : raw.includes('OK');
      const bat = parsed.BAT || '—';
      const wifiOk = parsed.WIFI === '1';
      const stuck = parsed.STUCK || 'NONE';
      const hasStuckKey = stuck !== 'NONE' && stuck !== '';
      const hardwareHealthy = statusOk && !hasStuckKey;

      const suggestedGrade: ReturnGradeGroup = hardwareHealthy ? 'LEVEL_A' : 'LEVEL_C';
      const summary = hardwareHealthy
        ? 'Mạch khỏe mạnh (BLE, phím ma trận & nguồn ổn định) → Gợi ý Mức A (nếu vỏ không trầy/nứt).'
        : `Phát hiện lỗi phần cứng (${hasStuckKey ? `Kẹt phím ${stuck}` : 'Mạch báo lỗi'}) → Gợi ý Mức C.`;
      const autoNote = hardwareHealthy
        ? `[AUTO-BLE OK] Mạch phản hồi tốt · Pin ${bat} · Wi-Fi ${wifiOk ? 'OK' : 'Chưa kết nối'} · Phím kẹt: Không. Thiết bị hoạt động bình thường.`
        : `[AUTO-BLE LỖI] ${hasStuckKey ? `Phát hiện kẹt phím ${stuck}` : 'Mạch báo lỗi phần cứng'} · Pin ${bat} · Wi-Fi ${wifiOk ? 'OK' : 'Chưa kết nối'}.`;

      setAutoDiagnosis({
        source: 'BLE',
        suggestedGrade,
        summary,
        details: [
          { label: 'BLE / Nguồn', value: statusOk ? 'Hoạt động' : 'Lỗi mạch', ok: statusOk },
          { label: 'Pin', value: bat, ok: true },
          { label: 'Wi-Fi', value: wifiOk ? 'Đã kết nối' : 'Chưa kết nối', ok: wifiOk },
          { label: 'Phím 4×4', value: hasStuckKey ? `Kẹt ${stuck}` : 'Bình thường', ok: !hasStuckKey },
        ],
      });
      applySuggestedGrade(suggestedGrade, autoNote);
      if (hardwareHealthy) {
        toast.success('Chẩn đoán BLE xong: Mạch hoạt động tốt — Đã gợi ý Mức A.');
      } else {
        toast.warning('Chẩn đoán BLE phát hiện lỗi phần cứng — Đã gợi ý Mức C.');
      }
    } catch (err: any) {
      const msg = String(err?.message || '');
      const userCanceled = msg.toLowerCase().includes('hủy') || msg.toLowerCase().includes('cancel');
      if (userCanceled) {
        toast.info('Đã hủy chọn thiết bị Bluetooth.');
      } else {
        toast.error(msg || 'Không kết nối được Bluetooth để kiểm tra mạch.');
      }
    } finally {
      try {
        server?.disconnect?.();
      } catch {}
      setDiagBusy(false);
    }
  };

  const handleAutoDiagnoseCloud = async () => {
    if (!inspectingItem || diagBusy) return;
    const targetId = String(inspectingItem.deviceId || inspectingItem.buttonId || '');
    if (!targetId) return;
    setDiagBusy(true);
    try {
      const res = await api.get(`/devices/${encodeURIComponent(targetId)}`);
      const dev = res.data?.data || res.data || {};
      const online = dev.isOnline !== false && String(dev.connectionStatus || '').toUpperCase() !== 'OFFLINE';
      const batVal = dev.batteryLevel ?? dev.telemetry?.batteryLevel;
      const batNum = batVal != null ? Number(batVal) : null;
      const fault =
        String(dev.healthStatus || '').toUpperCase() === 'FAULT' ||
        ['FAULT', 'FAULTY', 'ERROR', 'MAINTENANCE'].includes(String(dev.status || '').toUpperCase());

      const suggestedGrade: ReturnGradeGroup = fault ? 'LEVEL_C' : 'LEVEL_A';
      const summary = fault
        ? 'Cloud ghi nhận thiết bị đang báo lỗi phần cứng → Gợi ý Mức C (khuyên test thêm BLE).'
        : online
          ? 'Thiết bị đang Online & không ghi nhận lỗi trên Cloud → Gợi ý Mức A (kiểm tra thêm ngoại quan).'
          : 'Thiết bị đang Offline trên Cloud — khuyên giữ phím A 5s để test BLE trực tiếp trên tay.';
      const autoNote = fault
        ? `[AUTO-CLOUD CẢNH BÁO] Thiết bị ${targetId} đang có cờ lỗi phần cứng (${dev.healthStatus || dev.status}) · Pin ${batNum != null ? `${batNum}%` : '—'}.`
        : `[AUTO-CLOUD] Thiết bị ${targetId}: ${online ? 'Đang Online' : 'Offline'} · Pin ${batNum != null ? `${batNum}%` : '—'} · Không ghi nhận lỗi hệ thống.`;

      setAutoDiagnosis({
        source: 'CLOUD',
        suggestedGrade,
        summary,
        details: [
          { label: 'Kết nối Cloud', value: online ? 'Online' : 'Offline', ok: online },
          { label: 'Pin gần nhất', value: batNum != null ? `${batNum}%` : '—', ok: batNum == null || batNum > 20 },
          { label: 'Cảnh báo mạch', value: fault ? 'Có lỗi' : 'Bình thường', ok: !fault },
        ],
      });
      if (fault || online) {
        applySuggestedGrade(suggestedGrade, autoNote);
      } else {
        setInspectionNote(autoNote);
      }
      toast.success('Đã đối chiếu dữ liệu chẩn đoán từ Cloud!');
    } catch {
      toast.error('Không lấy được dữ liệu chẩn đoán Cloud của thiết bị này.');
    } finally {
      setDiagBusy(false);
    }
  };

  const handleMarkDeadDevice = () => {
    setAutoDiagnosis({
      source: 'DEAD',
      suggestedGrade: 'LEVEL_D',
      summary: 'Thiết bị không lên nguồn / không phản hồi BLE → Gợi ý Mức D (Hư hỏng hoàn toàn).',
      details: [
        { label: 'Nguồn & BLE', value: 'Không phản hồi', ok: false },
        { label: 'Khuyến nghị', value: 'Mức D (Khấu trừ 100%)', ok: false },
      ],
    });
    applySuggestedGrade(
      'LEVEL_D',
      '[KIỂM ĐỊNH LỖI] Thiết bị không lên nguồn, không bật được Bluetooth BLE để chẩn đoán — hư hỏng hoàn toàn.',
    );
  };

  const handleConfirmReceipt = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inspectingItem || submitting) return;
    setSubmitting(true);
    setSubmitError('');
    try {
      const groupPrefix = `[${RETURN_GRADE_GROUPS[gradeGroup].label.split('·')[0].trim()}]`;
      const rawNote = inspectionNote.trim() || 'Thiết bị hoạt động tốt, nhận trả hoàn tất';
      const finalNote = rawNote.startsWith('[Mức ') ? rawNote : `${groupPrefix} ${rawNote}`;
      const res = await api.post(
        `/rentals/returns/${encodeURIComponent(inspectingItem.returnId)}/confirm-receipt`,
        {
          inspectionNote: finalNote,
          condition,
          deductionPercent,
          autoPayout: false,
        }
      );
      if (res.data?.success === false) {
        setSubmitError(res.data?.message || 'Không thể xác nhận tiếp nhận nút trả.');
        return;
      }
      setConfirmResult(res.data?.data || { status: 'RECEIVED' });
      const storeLabel = inspectingItem.store?.name ? ` tại ${inspectingItem.store.name}` : '';
      if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('smart-order:device-fault-popup', {
            detail: {
              deviceId: inspectingItem.deviceId || `#${inspectingItem.buttonId}`,
              alertType: 'RETURN_RECEIPT_CONFIRMED',
              buttonName: inspectingItem.deviceId || `#${inspectingItem.buttonId}`,
              message: `Đã thu hồi nút${storeLabel} · Khấu trừ ${deductionPercent}% (Hoàn ${100 - deductionPercent}% tiền cọc trực tiếp).`,
            },
          }),
        );
      }
      toast.success('Đã xác nhận thu hồi nút & ghi nhận đã hoàn cọc.');
      await loadReturns();
      if (onConfirmed) await onConfirmed();
    } catch (err: any) {
      const msg =
        err?.response?.data?.message ||
        'Mất kết nối hoặc chưa nhận được phản hồi xác nhận. Ghi chú của bạn vẫn được giữ nguyên để thử lại.';
      setSubmitError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const portalTarget =
    typeof document !== 'undefined' ? document.getElementById('modal-root') || document.body : null;

  return (
    <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl p-5 shadow-sm space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-zinc-100 dark:border-zinc-800">
        <div className="flex items-start gap-3">
          <div className="w-8 h-8 rounded-lg bg-sky-50 dark:bg-sky-950/60 text-[#0E6BA8] dark:text-sky-400 flex items-center justify-center shrink-0">
            <ClipboardCheck className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-zinc-900 dark:text-white flex flex-wrap items-center gap-2">
              <span>Tiếp nhận & Kiểm tra Nút Khách trả</span>
              <span className="px-2 py-0.5 rounded text-[10px] font-medium bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400 border border-zinc-200 dark:border-zinc-700">
                {totalItems} phiếu
              </span>
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
              Ghi nhận tình trạng hư hỏng phần cứng khi thu hồi nút tại nhà khách để nhập lại kho và chốt số tiền hoàn cọc trực tiếp (không chi qua PayOS).
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void loadReturns()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 cursor-pointer disabled:opacity-50 shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Tải lại</span>
        </button>
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { key: 'PENDING_RECEIPT', label: 'Chờ kiểm nhận' },
            { key: 'RECEIVED', label: 'Đã nhận về kho' },
            { key: 'ALL', label: 'Tất cả' },
          ].map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => {
                setStatusFilter(tab.key as any);
                setPage(1);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                statusFilter === tab.key
                  ? 'bg-[#0E6BA8] text-white border-[#0E6BA8]'
                  : 'border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative">
          <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input name="returninspectionpanel-tim-ma-phieu-ma-nut-ma-hd-1"
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Tìm mã phiếu, mã nút, mã HĐ..."
            aria-label="Tìm phiếu trả nút"
            className="pl-8 pr-3 py-1.5 rounded-lg text-xs border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#0E6BA8] w-full sm:w-64"
          />
        </div>
      </div>

      {loadError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700 dark:border-rose-800 dark:bg-rose-950/30 dark:text-rose-300"
        >
          <span className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{loadError}</span>
          </span>
          <button
            type="button"
            onClick={() => void loadReturns()}
            className="px-2.5 py-1 rounded bg-white dark:bg-zinc-900 border border-rose-300 dark:border-rose-700 font-semibold cursor-pointer"
          >
            Thử lại
          </button>
        </div>
      )}

      {!loading && items.length === 0 ? (
        <div className="p-8 border border-dashed border-zinc-200 dark:border-zinc-800 rounded-xl text-center space-y-2 bg-zinc-50/50 dark:bg-zinc-900/50">
          <RotateCcw className="w-7 h-7 text-zinc-400 mx-auto" />
          <p className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
            {search.trim()
              ? 'Không tìm thấy phiếu trả nút nào khớp từ khóa'
              : statusFilter === 'PENDING_RECEIPT'
                ? 'Không có nút khách trả nào đang chờ kiểm nhận'
                : 'Chưa có yêu cầu trả nút nào'}
          </p>
          {search.trim() && (
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setPage(1);
              }}
              className="px-3 py-1 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-white dark:hover:bg-zinc-800 cursor-pointer"
            >
              Xóa bộ lọc tìm kiếm
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          <div className="overflow-x-auto border border-zinc-200 dark:border-zinc-800 rounded-lg">
            <table className="w-full text-left text-xs">
              <thead className="bg-zinc-50 dark:bg-zinc-800/60 border-b border-zinc-200 dark:border-zinc-800 text-zinc-500 dark:text-zinc-400 font-semibold text-[10px]">
                <tr>
                  <th className="py-2.5 px-3">Mã phiếu / HĐ</th>
                  <th className="py-2.5 px-3">Nút bấm</th>
                  <th className="py-2.5 px-3">Khách hàng</th>
                  <th className="py-2.5 px-3">Kho tiếp nhận</th>
                  <th className="py-2.5 px-3">Trạng thái phần cứng</th>
                  <th className="py-2.5 px-3">Kết quả hoàn cọc</th>
                  <th className="py-2.5 px-3 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {items.map((item) => {
                  const isPending = item.status === 'PENDING_RECEIPT';
                  return (
                    <tr
                      key={item.returnId}
                      className="hover:bg-zinc-50/80 dark:hover:bg-zinc-800/40 transition-colors"
                    >
                      <td className="py-2.5 px-3">
                        <div className="font-semibold text-zinc-900 dark:text-white">
                          {item.returnCode}
                        </div>
                        <div className="text-[11px] text-zinc-500">
                          HĐ: {item.rentalCode || (item.rentalId ? `#${item.rentalId}` : 'Gắn trực tiếp')}
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-semibold text-zinc-900 dark:text-white inline-flex items-center gap-1">
                          <Cpu className="w-3.5 h-3.5 text-[#0E6BA8]" />
                          <span>{item.deviceId || `#${item.buttonId}`}</span>
                        </div>
                        {item.buttonCode && (
                          <div className="text-[11px] text-zinc-500">Code: {item.buttonCode}</div>
                        )}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="text-zinc-800 dark:text-zinc-200 font-medium">
                          {item.customerName || 'Khách thuê nút'}
                        </div>
                        {item.customerPhone && (
                          <div className="text-[11px] text-zinc-500">{item.customerPhone}</div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-zinc-700 dark:text-zinc-300">
                        <div className="font-medium text-zinc-800 dark:text-zinc-200">Kho Nút Bấm Trống</div>
                        {item.store?.name && (
                          <div className="text-[11px] text-zinc-500">Từ: {item.store.name}</div>
                        )}
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                            isPending
                              ? 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800'
                              : 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
                          }`}
                        >
                          {isPending ? 'Chờ kiểm nhận' : 'Đã nhận về kho'}
                        </span>
                      </td>
                      <td className="py-2.5 px-3">
                        {item.depositRefund ? (
                          <div className="space-y-0.5">
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800">
                              <Wallet className="w-3 h-3" />
                              <span>
                        {({
                          REFUNDED: 'Đã hoàn cọc',
                          COMPLETED: 'Đã hoàn cọc',
                          PENDING_APPROVAL: 'Chờ duyệt hoàn cọc',
                          PENDING_PAYOUT: 'Chờ chi hoàn cọc',
                          PROCESSING: 'Đang xử lý hoàn cọc',
                          APPROVED: 'Đã duyệt hoàn cọc',
                          FAILED: 'Lỗi hoàn cọc',
                          REJECTED: 'Từ chối hoàn cọc',
                        } as Record<string, string>)[String(item.depositRefund.status || '').toUpperCase()] || 'Đang xử lý hoàn cọc'}
                      </span>
                            </span>
                            <div className="text-[11px] text-zinc-700 dark:text-zinc-300 font-medium tabular-nums">
                              Hoàn {item.depositRefund.refundPercent ?? (100 - (item.depositRefund.deductionPercent ?? 0))}% · {item.depositRefund.refundAmount.toLocaleString('vi-VN')} ₫
                            </div>
                            <div className="text-[10px] text-zinc-500 tabular-nums">
                              Hư hỏng/khấu trừ: {item.depositRefund.deductionPercent ?? 0}% · {item.depositRefund.refundCode}
                            </div>
                          </div>
                        ) : (
                          <span className="text-[11px] text-zinc-500 tabular-nums">
                            {item.depositAmount
                              ? `Cọc giữ: ${item.depositAmount.toLocaleString('vi-VN')} ₫`
                              : 'Chờ kiểm nhận'}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => openInspectModal(item)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                            isPending
                              ? 'bg-[#0E6BA8] hover:bg-[#0B5586] text-white'
                              : 'border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800'
                          }`}
                        >
                          {isPending ? 'Kiểm tra & Nhận nút' : 'Xem kết quả'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {totalPages > 1 && (
            <div className="flex items-center justify-between text-xs text-zinc-500">
              <span>
                Trang {page} / {totalPages}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={loading || page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="px-2.5 py-1 rounded border border-zinc-200 dark:border-zinc-700 disabled:opacity-40 cursor-pointer"
                >
                  Trước
                </button>
                <button
                  type="button"
                  disabled={loading || page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="px-2.5 py-1 rounded border border-zinc-200 dark:border-zinc-700 disabled:opacity-40 cursor-pointer"
                >
                  Sau
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {inspectingItem &&
        portalTarget &&
        createPortal(
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-sm">
            <div className="relative w-full max-w-lg rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-5 shadow-2xl space-y-4">
              <div className="flex items-start justify-between gap-3 border-b border-zinc-100 dark:border-zinc-800 pb-3">
                <div>
                  <h3 className="text-sm font-bold text-zinc-900 dark:text-white">
                    Kiểm tra & Tiếp nhận Nút Trả [{inspectingItem.returnCode}]
                  </h3>
                  <p className="text-xs text-zinc-500 mt-0.5">
                    Nút: <strong>{inspectingItem.deviceId}</strong> · HĐ:{' '}
                    <strong>{inspectingItem.rentalCode || (inspectingItem.rentalId ? `#${inspectingItem.rentalId}` : 'Gắn trực tiếp')}</strong>
                  </p>
                </div>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setInspectingItem(null)}
                  aria-label="Đóng hộp thoại"
                  className="p-1 rounded-lg text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {confirmResult ? (
                <div className="space-y-3">
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 dark:border-emerald-800 dark:bg-emerald-950/30 p-3.5 space-y-2 text-xs">
                    <div className="flex items-center gap-2 font-semibold text-emerald-800 dark:text-emerald-300">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>Kết quả kỹ thuật: Đã thu hồi thiết bị về kho</span>
                    </div>
                    <p className="text-emerald-700 dark:text-emerald-400">
                      Nút <strong>{inspectingItem.deviceId}</strong> đã chuyển về trạng thái kho{' '}
                      <strong>
                    {({
                      IN_WAREHOUSE: 'Trong kho trống',
                      ALLOCATED_TO_STORE: 'Đã cấp cho cửa hàng',
                      ASSIGNED_TO_CUSTOMER: 'Đang gắn cho khách',
                      MAINTENANCE: 'Đang bảo trì',
                      FAULTY: 'Lỗi phần cứng',
                    } as Record<string, string>)[String(confirmResult.button?.inventoryState || 'ALLOCATED_TO_STORE').toUpperCase()] || 'Đã cập nhật kho'}
                  </strong>.
                    </p>
                  </div>

                  <div className="rounded-xl border border-sky-200 bg-sky-50/70 dark:border-sky-800 dark:bg-sky-950/30 p-3.5 space-y-1.5 text-xs">
                    {confirmResult.depositRefund ? (
                      <>
                        <div className="flex items-center gap-2 font-semibold text-sky-800 dark:text-sky-300">
                          <Wallet className="w-4 h-4 shrink-0" />
                          <span>
                            Trạng thái cọc: {confirmResult.depositRefund.status === 'REFUNDED' ? 'Đã hoàn cọc' : (confirmResult.depositRefund.status || 'REFUNDED')}
                          </span>
                        </div>
                        <p className="text-sky-700 dark:text-sky-400">
                          Phiếu <strong>{confirmResult.depositRefund.refundCode || 'đã được chốt'}</strong> —{' '}
                          Khấu trừ <strong>{confirmResult.depositRefund.deductionPercent ?? deductionPercent}%</strong>,{' '}
                          hoàn trực tiếp cho khách{' '}
                          <strong>
                            {confirmResult.depositRefund.refundPercent ?? (100 - deductionPercent)}% (
                            {Number(confirmResult.depositRefund.amount ?? 0).toLocaleString('vi-VN')} ₫)
                          </strong>
                          .
                        </p>
                      </>
                    ) : (
                      <div className="flex items-center gap-2 font-semibold text-sky-800 dark:text-sky-300">
                        <Wallet className="w-4 h-4 shrink-0" />
                        <span>Nút gắn trực tiếp — Không có khoản cọc thuê nút cần hoàn trả.</span>
                      </div>
                    )}
                  </div>

                  <div className="flex justify-end pt-2">
                    <button
                      type="button"
                      onClick={() => setInspectingItem(null)}
                      className="px-4 py-2 rounded-lg bg-[#0E6BA8] text-white text-xs font-semibold cursor-pointer"
                    >
                      Quay về danh sách trả nút
                    </button>
                  </div>
                </div>
              ) : inspectingItem.status === 'PENDING_RECEIPT' ? (
                <form onSubmit={handleConfirmReceipt} className="space-y-3.5">
                  <div className="rounded-lg bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-200 dark:border-zinc-800 p-3 text-xs space-y-1">
                    <div>
                      Khách hàng: <strong>{inspectingItem.customerName || 'Khách hàng'}</strong>{' '}
                      {inspectingItem.customerPhone ? `(${inspectingItem.customerPhone})` : ''}
                    </div>
                    <div>
                      Kho tiếp nhận: <strong>Kho Nút Bấm Trống (Hệ thống)</strong>
                      {inspectingItem.store?.name ? ` · Thu hồi từ: ${inspectingItem.store.name}` : ''}
                    </div>
                  </div>

                  {/* Công cụ tự động chẩn đoán mạch & gợi ý Mức A/B/C/D */}
                  <div className="rounded-xl border border-sky-200/80 dark:border-sky-900/50 bg-sky-50/50 dark:bg-sky-950/20 p-3 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-white">
                        <Sparkles className="w-3.5 h-3.5 text-[#0E6BA8]" />
                        <span>Tự động chẩn đoán lỗi &amp; Gợi ý mức độ</span>
                      </div>
                      <span className="text-[10.5px] text-slate-500 dark:text-zinc-400">
                        Giữ phím A 5s trên nút để test BLE
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={diagBusy || submitting}
                        onClick={() => void handleAutoDiagnoseBle()}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#0E6BA8] hover:bg-[#0B5586] disabled:opacity-50 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer shadow-2xs"
                      >
                        <Bluetooth className={`w-3.5 h-3.5 ${diagBusy ? 'animate-pulse' : ''}`} />
                        <span>{diagBusy ? 'Đang kiểm tra...' : 'Test mạch qua BLE'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={diagBusy || submitting}
                        onClick={() => void handleAutoDiagnoseCloud()}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-slate-50 dark:hover:bg-zinc-800 disabled:opacity-50 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-zinc-200 cursor-pointer"
                      >
                        <Activity className="w-3.5 h-3.5 text-emerald-600" />
                        <span>Check tín hiệu Cloud</span>
                      </button>
                      <button
                        type="button"
                        disabled={diagBusy || submitting}
                        onClick={handleMarkDeadDevice}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 dark:border-rose-900/50 bg-rose-50/80 dark:bg-rose-950/30 hover:bg-rose-100 disabled:opacity-50 px-3 py-1.5 text-xs font-semibold text-rose-700 dark:text-rose-300 cursor-pointer"
                      >
                        <ShieldAlert className="w-3.5 h-3.5" />
                        <span>Không lên nguồn</span>
                      </button>
                    </div>

                    {autoDiagnosis && (
                      <div
                        className={`rounded-lg border p-2.5 text-xs space-y-2 ${
                          autoDiagnosis.suggestedGrade === 'LEVEL_A'
                            ? 'border-emerald-200 bg-emerald-50/80 text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-200'
                            : autoDiagnosis.suggestedGrade === 'LEVEL_C'
                              ? 'border-amber-200 bg-amber-50/80 text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200'
                              : 'border-rose-200 bg-rose-50/80 text-rose-900 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-200'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-bold">
                            Gợi ý: {RETURN_GRADE_GROUPS[autoDiagnosis.suggestedGrade].label}
                          </span>
                          <span className="text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded bg-white/80 dark:bg-zinc-900/60 border border-current/20">
                            {autoDiagnosis.source}
                          </span>
                        </div>
                        <p className="text-[11px] leading-snug">{autoDiagnosis.summary}</p>
                        <div className="flex flex-wrap gap-1.5">
                          {autoDiagnosis.details.map((d) => (
                            <span
                              key={d.label}
                              className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10.5px] font-semibold border ${
                                d.ok
                                  ? 'bg-white/90 dark:bg-zinc-900/60 border-emerald-200 text-emerald-800 dark:text-emerald-300'
                                  : 'bg-white/90 dark:bg-zinc-900/60 border-rose-200 text-rose-700 dark:text-rose-300'
                              }`}
                            >
                              {d.label}: {d.value}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="return-condition"
                      className="block text-xs font-semibold text-zinc-700 dark:text-zinc-200"
                    >
                      Đánh giá mức độ thiết bị (Mức A / B / C / D)
                    </label>
                    <select
                      id="return-condition"
                      disabled={submitting}
                      value={gradeGroup}
                      onChange={(e) => {
                        const nextGroup = e.target.value as ReturnGradeGroup;
                        const cfg = RETURN_GRADE_GROUPS[nextGroup];
                        setGradeGroup(nextGroup);
                        setCondition(cfg.condition);
                        setDeductionPercent(cfg.deductionPercent);
                      }}
                      className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#0E6BA8]"
                    >
                      <option value="LEVEL_A">Mức A · Nguyên vẹn / Lỗi NSX — Khấu trừ 0% (Hoàn 100%)</option>
                      <option value="LEVEL_B">Mức B · Hư hỏng nhẹ — Khấu trừ 30% (Hoàn 70%)</option>
                      <option value="LEVEL_C">Mức C · Hư hỏng nặng — Khấu trừ 70% (Hoàn 30%)</option>
                      <option value="LEVEL_D">Mức D · Hư hỏng hoàn toàn / Mất thiết bị — Khấu trừ 100% (Hoàn 0%)</option>
                    </select>
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                      {RETURN_GRADE_GROUPS[gradeGroup].desc}
                    </p>
                  </div>

                  {/* Công cụ tự động chẩn đoán mạch & gợi ý Mức A/B/C/D */}
                  <div className="rounded-xl border border-sky-200/80 dark:border-sky-900/50 bg-sky-50/50 dark:bg-sky-950/20 p-3 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-white">
                        <Sparkles className="w-3.5 h-3.5 text-[#0E6BA8]" />
                        <span>Tự động chẩn đoán lỗi &amp; Gợi ý mức độ</span>
                      </div>
                      <span className="text-[10.5px] text-slate-500 dark:text-zinc-400">
                        Giữ phím A 5s trên nút để test BLE
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={diagBusy || submitting}
                        onClick={() => void handleAutoDiagnoseBle()}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#0E6BA8] hover:bg-[#0B5586] disabled:opacity-50 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer shadow-2xs"
                      >
                        <Bluetooth className={`w-3.5 h-3.5 ${diagBusy ? 'animate-pulse' : ''}`} />
                        <span>{diagBusy ? 'Đang kiểm tra...' : 'Test mạch qua BLE'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={diagBusy || submitting}
                        onClick={() => void handleAutoDiagnoseCloud()}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-slate-50 dark:hover:bg-zinc-800 disabled:opacity-50 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-zinc-200 cursor-pointer"
                      >
                        <Activity className="w-3.5 h-3.5 text-emerald-600" />
                        <span>Check tín hiệu Cloud</span>
                      </button>
                      <button
                        type="button"
                        disabled={diagBusy || submitting}
                        onClick={handleMarkDeadDevice}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 dark:border-rose-900/50 bg-rose-50/80 dark:bg-rose-950/30 hover:bg-rose-100 disabled:opacity-50 px-3 py-1.5 text-xs font-semibold text-rose-700 dark:text-rose-300 cursor-pointer"
                      >
                        <ShieldAlert className="w-3.5 h-3.5" />
                        <span>Không lên nguồn</span>
                      </button>
                    </div>

                    {autoDiagnosis && (
                      <div
                        className={`rounded-lg border p-2.5 text-xs space-y-2 ${
                          autoDiagnosis.suggestedGrade === 'LEVEL_A'
                            ? 'border-emerald-200 bg-emerald-50/80 text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-200'
                            : autoDiagnosis.suggestedGrade === 'LEVEL_C'
                              ? 'border-amber-200 bg-amber-50/80 text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200'
                              : 'border-rose-200 bg-rose-50/80 text-rose-900 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-200'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-bold">
                            Gợi ý: {RETURN_GRADE_GROUPS[autoDiagnosis.suggestedGrade].label}
                          </span>
                          <span className="text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded bg-white/80 dark:bg-zinc-900/60 border border-current/20">
                            {autoDiagnosis.source}
                          </span>
                        </div>
                        <p className="text-[11px] leading-snug">{autoDiagnosis.summary}</p>
                        <div className="flex flex-wrap gap-1.5">
                          {autoDiagnosis.details.map((d) => (
                            <span
                              key={d.label}
                              className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10.5px] font-semibold border ${
                                d.ok
                                  ? 'bg-white/90 dark:bg-zinc-900/60 border-emerald-200 text-emerald-800 dark:text-emerald-300'
                                  : 'bg-white/90 dark:bg-zinc-900/60 border-rose-200 text-rose-700 dark:text-rose-300'
                              }`}
                            >
                              {d.label}: {d.value}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="return-inspection-note"
                      className="block text-xs font-semibold text-zinc-700 dark:text-zinc-200"
                    >
                      Biên bản kiểm tra phần cứng
                    </label>
                    <div className="flex flex-wrap gap-1.5">
                      {INSPECTION_PRESETS.map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          disabled={submitting}
                          onClick={() => setInspectionNote(preset)}
                          className="px-2 py-1 rounded text-[11px] bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-300 cursor-pointer"
                        >
                          {preset}
                        </button>
                      ))}
                    </div>
                    <textarea
                      id="return-inspection-note"
                      rows={3}
                      maxLength={500}
                      required
                      disabled={submitting}
                      value={inspectionNote}
                      onChange={(e) => setInspectionNote(e.target.value)}
                      className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-xs text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-[#0E6BA8]"
                      placeholder="Nhập tình trạng nút bấm, phụ kiện khi tiếp nhận..."
                    />
                  </div>

                  {(() => {
                    const depositAmt = Number(inspectingItem.depositAmount || 0);
                    const deductAmt = Math.round((depositAmt * deductionPercent) / 100);
                    const refundAmt = Math.max(0, depositAmt - deductAmt);
                    return (
                      <div className="rounded-lg border border-amber-200 bg-amber-50/70 dark:border-amber-800 dark:bg-amber-950/30 p-2.5 text-[11px] text-amber-900 dark:text-amber-200 space-y-1">
                        <div className="flex items-start gap-2">
                          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                          {inspectingItem.rentalId ? (
                            <span>
                              Ghi nhận khấu trừ hư hỏng <strong>{deductionPercent}%</strong> (hoàn{' '}
                              <strong>{100 - deductionPercent}%</strong> cọc), khôi phục cài đặt gốc nút về{' '}
                              <strong>Kho Nút Bấm Trống</strong> và chốt trạng thái{' '}
                              <strong>Đã hoàn cọc</strong> (tiền mặt trực tiếp tại nhà khách, không chi PayOS).
                            </span>
                          ) : (
                            <span>
                              Nút gắn trực tiếp không qua hợp đồng thuê: xác nhận sẽ ghi nhận tình trạng phần cứng, khôi phục cài đặt gốc và đưa về <strong>Kho Nút Bấm Trống</strong> (không phát sinh hoàn cọc).
                            </span>
                          )}
                        </div>
                        {depositAmt > 0 && (
                          <div className="pl-6 tabular-nums font-medium">
                            Tiền cọc nút: {depositAmt.toLocaleString('vi-VN')} ₫ · Khấu trừ:{' '}
                            {deductAmt.toLocaleString('vi-VN')} ₫ ·{' '}
                            <span className="text-emerald-700 dark:text-emerald-300 font-bold">
                              Hoàn khách: {refundAmt.toLocaleString('vi-VN')} ₫
                            </span>
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  {submitError && (
                    <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-800 dark:bg-rose-950/30 dark:text-rose-300">
                      {submitError}
                    </div>
                  )}

                  <div className="flex justify-end gap-2 pt-2 border-t border-zinc-100 dark:border-zinc-800">
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => setInspectingItem(null)}
                      className="px-3.5 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-zinc-600 dark:text-zinc-300 cursor-pointer disabled:opacity-50"
                    >
                      Hủy
                    </button>
                    <button
                      type="submit"
                      disabled={submitting}
                      className="px-4 py-2 rounded-lg bg-[#0E6BA8] hover:bg-[#0B5586] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                    >
                      {submitting ? 'Đang xác nhận...' : 'Xác nhận tiếp nhận về kho'}
                    </button>
                  </div>
                </form>
              ) : (
                <div className="space-y-3 text-xs">
                  <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 p-3 space-y-1.5">
                    <div>
                      Trạng thái trả: <strong>Đã kiểm nhận</strong>
                    </div>
                    <div>
                      Ghi chú kiểm tra: <span>{inspectingItem.inspectionNote || '—'}</span>
                    </div>
                    {inspectingItem.depositRefund && (
                      <div className="space-y-1">
                        <div>
                          Trạng thái hoàn cọc:{' '}
                          <strong>
                            {inspectingItem.depositRefund.status === 'REFUNDED'
                              ? 'Đã hoàn cọc'
                              : inspectingItem.depositRefund.status}{' '}
                            ({inspectingItem.depositRefund.refundCode})
                          </strong>
                        </div>
                        <div className="tabular-nums">
                          Khấu trừ hư hỏng: <strong>{inspectingItem.depositRefund.deductionPercent ?? 0}%</strong> ·{' '}
                          Hoàn khách:{' '}
                          <strong className="text-emerald-700 dark:text-emerald-400">
                            {inspectingItem.depositRefund.refundPercent ?? (100 - (inspectingItem.depositRefund.deductionPercent ?? 0))}% (
                            {inspectingItem.depositRefund.refundAmount.toLocaleString('vi-VN')} ₫)
                          </strong>
                        </div>
                      </div>
                    )}
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => setInspectingItem(null)}
                      className="px-4 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-semibold cursor-pointer"
                    >
                      Đóng
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>,
          portalTarget
        )}
    </div>
  );
};
