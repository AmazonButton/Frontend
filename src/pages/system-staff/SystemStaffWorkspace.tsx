import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Clock, History, Plus, RefreshCw, ShieldAlert, X } from 'lucide-react';
import { api } from '../../services/api';
import { getSocket } from '../../services/socket';
import { PlatformDevicesWorkspace } from '../../components/devices/PlatformDevicesWorkspace';
import { ReturnInspectionPanel } from '../../components/devices/ReturnInspectionPanel';
import { StaffRentalCreateModal } from '../../components/devices/StaffRentalCreateModal';
import { WarrantyPanel } from '../../components/devices/WarrantyPanel';
import { StaffDiagnosticsPage } from './StaffDiagnosticsPage';
import { StaffButtonInspectionPage } from './StaffButtonInspectionPage';

interface FleetStatsSummary {
  total: number;
  unassigned: number;
  online: number;
  lowBattery: number;
}

export type SystemStaffSection =
  | 'DEVICES'
  | 'ALLOCATED'
  | 'CONTRACTS'
  | 'DIAGNOSTICS'
  | 'INSPECTION_WARRANTY'
  | 'RETURNS';

export const SystemStaffWorkspace: React.FC<{ section: SystemStaffSection }> = ({
  section,
}) => {
  const [unassignedDevices, setUnassignedDevices] = useState<any[]>([]);
  const [allDevices, setAllDevices] = useState<any[]>([]);
  const [stores, setStores] = useState<any[]>([]);
  const [contracts, setContracts] = useState<any[]>([]);
  const [historySearch, setHistorySearch] = useState('');
  const [createRentalOpen, setCreateRentalOpen] = useState(false);
  const [activatingContract, setActivatingContract] = useState<any | null>(null);
  const [fleetStats, setFleetStats] = useState<FleetStatsSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [refreshSignal, setRefreshSignal] = useState(0);
  const [historyTargetCode, setHistoryTargetCode] = useState<string | null>(null);
  const [historyModalData, setHistoryModalData] = useState<any | null>(null);
  const [historyModalLoading, setHistoryModalLoading] = useState(false);
  const [historyModalError, setHistoryModalError] = useState('');

  const formatTimeVi = (raw?: string | null) =>
    raw && Number.isFinite(Date.parse(raw))
      ? new Date(raw).toLocaleString('vi-VN', {
        timeZone: 'Asia/Ho_Chi_Minh',
        hour: '2-digit',
        minute: '2-digit',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      })
      : '—';

  const formatDurationVi = (seconds?: number | null) => {
    const s = Math.max(0, Math.floor(Number(seconds || 0)));
    const mins = Math.floor(s / 60);
    const d = Math.floor(mins / 1440);
    const h = Math.floor((mins % 1440) / 60);
    const m = mins % 60;
    const parts: string[] = [];
    if (d > 0) parts.push(`${d} ngày`);
    if (h > 0) parts.push(`${h} giờ`);
    if (m > 0 || parts.length === 0) parts.push(`${m} phút`);
    return parts.join(' ');
  };

  const openButtonLifecycleModal = async (code: string) => {
    if (!code) return;
    setHistoryTargetCode(code);
    setHistoryModalData(null);
    setHistoryModalError('');
    setHistoryModalLoading(true);
    try {
      const res = await api.get(`/devices/${encodeURIComponent(code)}/history`);
      if (res.data?.success) setHistoryModalData(res.data.data);
      else setHistoryModalError(res.data?.message || 'Không tải được vòng đời nút bấm.');
    } catch (err: any) {
      setHistoryModalError(err?.response?.data?.message || 'Không tải được vòng đời nút bấm.');
    } finally {
      setHistoryModalLoading(false);
    }
  };

  const fetchHardwareData = useCallback(async (forceRefresh = false) => {
    setLoading(true);
    setLoadError('');
    try {
      const reqConfig = forceRefresh ? { headers: { 'x-no-cache': '1' } } : undefined;
      const statsRes = await api
        .get('/devices/fleet/stats', reqConfig)
        .catch(() => ({ data: { success: false, data: null } }));
      setAllDevices([]);
      setStores([]);
      const rawStats = statsRes.data?.data;
      if (rawStats && typeof rawStats === 'object') {
        setFleetStats({
          total: Number(rawStats.total ?? rawStats.totalDevices ?? rawStats.totalButtons ?? 0),
          unassigned: Number(rawStats.unassigned ?? rawStats.inWarehouse ?? rawStats.available ?? 0),
          online: Number(rawStats.online ?? rawStats.active ?? rawStats.onlineDevices ?? 0),
          lowBattery: Number(rawStats.lowBattery ?? rawStats.lowBatteryCount ?? 0),
        });
      }
      setUnassignedDevices([]);
      if (section === 'CONTRACTS') {
        const [storesRes, adminRentRes] = await Promise.all([
          api
            .get('/stores', { ...reqConfig, params: { limit: 100 } })
            .catch(() => ({ data: { data: [] } })),
          api
            .get('/admin/rentals', { ...reqConfig, params: { page: 1, pageSize: 100 } })
            .catch(() => null),
        ]);
        const rawStores = Array.isArray(storesRes.data?.data)
          ? storesRes.data.data
          : Array.isArray(storesRes.data?.data?.items)
            ? storesRes.data.data.items
            : [];
        setStores(rawStores);
        const adminRows = Array.isArray(adminRentRes?.data?.data)
          ? adminRentRes.data.data
          : Array.isArray(adminRentRes?.data?.data?.items)
            ? adminRentRes.data.data.items
            : null;
        if (adminRows) {
          setContracts(adminRows);
        } else {
          // Fallback cho SYSTEM_STAFF (khi /admin/rentals chỉ mở cho ADMIN):
          // tổng hợp hợp đồng từ /rentals/returns và các thiết bị đang gắn rental
          const [returnsRes, devicesRes] = await Promise.all([
            api.get('/rentals/returns', { ...reqConfig, params: { limit: 100 } }).catch(() => ({ data: { data: [] } })),
            api.get('/devices', { ...reqConfig, params: { limit: 100 } }).catch(() => ({ data: { data: [] } })),
          ]);
          const returnRows = Array.isArray(returnsRes.data?.data) ? returnsRes.data.data : [];
          const deviceRows = Array.isArray(devicesRes.data?.data) ? devicesRes.data.data : [];
          const byRentalId = new Map<string, any>();
          const seenDeviceIds = new Set<string>();
          for (const r of returnRows) {
            const rentalObj = r.rental || r;
            const rid = String(r.rentalId || rentalObj.rentalId || rentalObj.id || '');
            const bObj = rentalObj.button || r.button;
            const devKey = String(bObj?.deviceId || bObj?.buttonId || r.deviceId || r.buttonId || '');
            if (devKey) seenDeviceIds.add(devKey);
            if (!rid) continue;
            byRentalId.set(rid, {
              ...rentalObj,
              id: rid,
              rentalId: rid,
              rentalCode: rentalObj.rentalCode || r.rentalCode || `RNT-${rid}`,
              status: rentalObj.status || r.status || 'RETURN_REQUESTED',
              customer: rentalObj.customer || r.customer,
              store: rentalObj.store || r.store,
              button: bObj,
            });
          }
          for (const d of deviceRows) {
            const rentalObj = d.currentRental || d.rental || d.activeRental;
            const hasCustomer = Boolean(d.customerId || d.customer?.customerId || d.customer?.fullName);
            const rid = String(d.rentalId || rentalObj?.rentalId || rentalObj?.id || '');
            const devKey = String(d.deviceId || d.buttonId || d.id || '');
            if ((!rid && !hasCustomer) || (devKey && seenDeviceIds.has(devKey))) continue;
            const mapKey = rid || `dev:${devKey}`;
            if (byRentalId.has(mapKey)) continue;
            if (devKey) seenDeviceIds.add(devKey);
            byRentalId.set(mapKey, {
              ...(rentalObj || {}),
              id: mapKey,
              rentalId: rid || devKey,
              rentalCode: rentalObj?.rentalCode || (rid ? `RNT-${rid}` : `HD-${d.deviceId || d.buttonCode}`),
              status: rentalObj?.status || (d.status === 'ACTIVE' ? 'ACTIVE' : d.status || 'ACTIVE'),
              customer: rentalObj?.customer || d.customer,
              store: rentalObj?.store || d.store || d.custodyStore,
              button: d,
            });
          }
          setContracts(Array.from(byRentalId.values()));
        }
      } else if (section === 'INSPECTION_WARRANTY') {
        const [devicesRes, storesRes] = await Promise.all([
          api.get('/devices', { ...reqConfig, params: { limit: 100 } }).catch(() => ({ data: { data: [] } })),
          api.get('/stores', { ...reqConfig, params: { limit: 100 } }).catch(() => ({ data: { data: [] } })),
        ]);
        const deviceRows = Array.isArray(devicesRes.data?.data)
          ? devicesRes.data.data
          : Array.isArray(devicesRes.data?.data?.items)
            ? devicesRes.data.data.items
            : [];
        const rawStores = Array.isArray(storesRes.data?.data)
          ? storesRes.data.data
          : Array.isArray(storesRes.data?.data?.items)
            ? storesRes.data.data.items
            : [];
        setAllDevices(deviceRows);
        setStores(rawStores);
      }
    } catch (err: any) {
      setLoadError(
        err?.response?.data?.message || 'Không tải được dữ liệu thiết bị từ máy chủ.'
      );
    } finally {
      setLoading(false);
    }
  }, [section]);

  const realtimeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    void fetchHardwareData();
  }, [fetchHardwareData]);

  useEffect(() => {
    const socket = getSocket();
    if (!socket) return;
    const onRealtimeUpdate = () => {
      if (realtimeTimerRef.current) clearTimeout(realtimeTimerRef.current);
      realtimeTimerRef.current = setTimeout(() => {
        void fetchHardwareData(true);
      }, 150);
    };
    const events = [
      'DEVICE_HEARTBEAT',
      'DEVICE_PROVISIONED',
      'DEVICE_FACTORY_RESET',
      'device:online',
      'device:offline',
      'device:configured',
      'DEVICE_FAULT_ALERT',
      'RENTAL_CREATED',
      'RENTAL_ACTIVATED',
      'RENTAL_CANCELLED',
      'RENTAL_RETURN_REQUESTED',
      'RENTAL_RETURN_CONFIRMED',
    ];
    const onRentalOrHardwareRealtime = () => {
      setRefreshSignal((s) => s + 1);
      onRealtimeUpdate();
    };
    events.forEach((ev) => socket.on(ev, onRentalOrHardwareRealtime));
    return () => {
      if (realtimeTimerRef.current) clearTimeout(realtimeTimerRef.current);
      events.forEach((ev) => socket.off(ev, onRentalOrHardwareRealtime));
    };
  }, [fetchHardwareData]);

  const sectionMeta =
    section === 'DEVICES'
      ? {
        title: 'Kho nút bấm trống',
        desc: 'Quản lý kho trung tâm, tạo lô mới, nhập CSV và cấp phát nút bấm trống về đại lý.',
      }
      : section === 'ALLOCATED'
        ? {
          title: 'Nút đã cấp & Khôi phục về kho',
          desc: 'Theo dõi nút đã bàn giao cho cửa hàng/khách thuê. Bắt buộc hoàn tất trả nút trước khi khôi phục về kho trống.',
        }
        : section === 'CONTRACTS'
          ? {
            title: 'Hợp đồng nút bấm',
            desc: 'Theo dõi trạng thái các hợp đồng thuê nút bấm đang kích hoạt, chờ bàn giao hoặc chờ thu hồi.',
          }
          : section === 'DIAGNOSTICS'
            ? {
              title: 'Báo lỗi mạch & Kiểm tra BLE',
              desc: 'Theo dõi thiết bị pin yếu, mất kết nối và kiểm tra nhanh phần cứng ESP32-S3 qua BLE (FFF0–FFF6).',
            }
            : section === 'INSPECTION_WARRANTY'
              ? {
                title: 'Kiểm định nút thu hồi',
                desc: 'Đánh giá ngoại quan, kiểm tra phần cứng thiết bị thu hồi về kho và lập biên bản phân loại tình trạng A/B/C/D.',
              }
              : {
                title: 'Nhận nút trả & Kiểm tra thu hồi',
                desc: 'Kiểm tra ngoại quan theo chuẩn Nhóm A/B/C/D khi thu hồi nút và chốt hoàn cọc trực tiếp.',
              };

  return (
    <div className="max-w-7xl mx-auto space-y-5">
      {/* Executive Header Card */}
      <header className="rounded-2xl border border-slate-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 shadow-sm space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-sky-50 dark:bg-sky-950/50 px-2.5 py-0.5 text-[11px] font-semibold text-[#0E6BA8] dark:text-sky-300 border border-sky-200/80 dark:border-sky-800">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                Kỹ thuật hệ thống · Nhân viên kỹ thuật
              </span>
            </div>
            <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
              {sectionMeta.title}
            </h1>
            <p className="text-xs text-slate-500 dark:text-zinc-400 max-w-2xl">
              {sectionMeta.desc}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void fetchHardwareData(true)}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0E6BA8] hover:bg-[#0B5586] px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition-colors cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Tải lại dữ liệu</span>
            </button>
          </div>
        </div>
      </header>

      {fleetStats && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-3.5 shadow-sm">
            <div className="text-[11px] font-medium text-slate-500 dark:text-zinc-400">Tổng nút hệ thống</div>
            <div className="mt-1 text-xl font-bold tabular-nums text-slate-900 dark:text-white">{fleetStats.total}</div>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-3.5 shadow-sm">
            <div className="text-[11px] font-medium text-slate-500 dark:text-zinc-400">Trong kho trống</div>
            <div className="mt-1 text-xl font-bold tabular-nums text-sky-700 dark:text-sky-400">{fleetStats.unassigned}</div>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-3.5 shadow-sm">
            <div className="text-[11px] font-medium text-slate-500 dark:text-zinc-400">Đang hoạt động</div>
            <div className="mt-1 text-xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">{fleetStats.online}</div>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-3.5 shadow-sm">
            <div className="text-[11px] font-medium text-slate-500 dark:text-zinc-400">Cảnh báo pin yếu</div>
            <div className={`mt-1 text-xl font-bold tabular-nums ${fleetStats.lowBattery > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-900 dark:text-white'}`}>
              {fleetStats.lowBattery}
            </div>
          </div>
        </div>
      )}

      {loadError && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-xs text-rose-700 dark:text-rose-300"
        >
          <ShieldAlert className="w-4 h-4 shrink-0" />
          <span>{loadError}</span>
        </div>
      )}

      <div key={section} className="motion-view-enter">
        {section === 'DEVICES' ? (
          <PlatformDevicesWorkspace
            unassignedDevices={unassignedDevices}
            allDevices={allDevices}
            stores={stores}
            onRefresh={fetchHardwareData}
            viewMode="WAREHOUSE"
          />
        ) : section === 'ALLOCATED' ? (
          <PlatformDevicesWorkspace
            unassignedDevices={unassignedDevices}
            allDevices={allDevices}
            stores={stores}
            onRefresh={fetchHardwareData}
            viewMode="ALLOCATED"
          />
        ) : section === 'CONTRACTS' ? (
          <div className="space-y-5">
            <div className="rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  Danh sách hợp đồng nút bấm ({contracts.length})
                </h2>
                <span className="text-[11px] text-slate-500 dark:text-zinc-400">
                  Chế độ xem &amp; đối chiếu vòng đời (hợp đồng thu tiền mặt tại quầy do Chủ cửa hàng thao tác)
                </span>
              </div>
              {contracts.length === 0 ? (
                <p className="text-xs text-slate-500">Chưa có hợp đồng thuê nút nào.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 dark:bg-zinc-800/60 text-slate-500 uppercase text-[10px]">
                      <tr>
                        <th className="py-2.5 px-3">Mã hợp đồng</th>
                        <th className="py-2.5 px-3">Nút đã giao</th>
                        <th className="py-2.5 px-3">Khách hàng</th>
                        <th className="py-2.5 px-3">Gói thuê</th>
                        <th className="py-2.5 px-3">Trạng thái</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                      {contracts.map((c: any) => {
                        const st = String(c.status || '').toUpperCase();
                        const statusMap: Record<string, string> = {
                          ACTIVE: 'Đang kích hoạt',
                          PENDING_HANDOVER: 'Chờ bàn giao',
                          PENDING_PAYMENT: 'Chờ thanh toán',
                          PAID: 'Đã thanh toán cọc',
                          RETURN_REQUESTED: 'Chờ trả nút',
                          RETURNED: 'Đã trả nút',
                          EXPIRED: 'Hết hạn',
                          CANCELLED: 'Đã hủy',
                          TERMINATED: 'Đã kết thúc',
                          ALLOCATED_TO_STORE: 'Đã cấp cho cửa hàng',
                          IN_WAREHOUSE: 'Trong kho trống',
                          MAINTENANCE: 'Đang bảo trì',
                          DISABLED: 'Tạm khóa',
                        };
                        const label = statusMap[st] || 'Đang xử lý';
                        const btnList = Array.isArray(c.buttons) ? c.buttons : c.button ? [c.button] : [];
                        const btnLabel = btnList
                          .map((b: any) => b?.deviceId || b?.buttonCode || b?.code)
                          .filter(Boolean)
                          .join(', ') || 'Chưa gắn nút';
                        return (
                          <tr key={c.rentalId || c.id}>
                            <td className="py-2.5 px-3 font-mono font-semibold text-slate-900 dark:text-white">
                              {c.rentalCode || `#${c.rentalId || c.id}`}
                            </td>
                            <td className="py-2.5 px-3 font-mono text-sky-700 dark:text-sky-300 font-semibold">
                              {btnLabel}
                            </td>
                            <td className="py-2.5 px-3 text-slate-700 dark:text-zinc-300">
                              {c.customer?.fullName || c.customerName || c.recipientName || '—'}
                            </td>
                            <td className="py-2.5 px-3 text-slate-600 dark:text-zinc-400">
                              {c.package?.name || c.packageName || `${c.buttonQuantity || 1} nút`}
                            </td>
                            <td className="py-2.5 px-3">
                              <span
                                className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold ${st === 'ACTIVE'
                                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                    : 'bg-amber-50 text-amber-700 border border-amber-200'
                                  }`}
                              >
                                {label}
                              </span>
                              {['PAID', 'PENDING_HANDOVER', 'PAID_PENDING_HANDOVER'].includes(st) && (
                                <button
                                  type="button"
                                  onClick={() => setActivatingContract(c)}
                                  className="ml-2 rounded-full bg-emerald-500 hover:bg-emerald-600 px-2.5 py-0.5 text-[10px] font-semibold text-white transition cursor-pointer"
                                >
                                  Gắn nút &amp; Kích hoạt
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {(() => {
              const q = historySearch.trim().toLowerCase();
              const fmtTime = (val?: string | null) =>
                val && Number.isFinite(Date.parse(val))
                  ? new Date(val).toLocaleString('vi-VN', {
                    timeZone: 'Asia/Ho_Chi_Minh',
                    hour: '2-digit',
                    minute: '2-digit',
                    day: '2-digit',
                    month: '2-digit',
                    year: 'numeric',
                  })
                  : '—';
              const handoverRows = contracts
                .flatMap((c: any) => {
                  const btns = Array.isArray(c.buttons) ? c.buttons : c.button ? [c.button] : [];
                  const returnsList = Array.isArray(c.returns) ? c.returns : [];
                  const resolvedStore = String(
                    c.fulfillmentStore?.storeName ||
                    c.fulfillmentStore?.name ||
                    c.store?.storeName ||
                    c.store?.name ||
                    '—'
                  );
                  const customerName = String(c.customer?.fullName || c.customerName || c.recipientName || '—');
                  const customerPhone = String(c.customer?.phoneNumber || c.customer?.phone || c.recipientPhone || '—');
                  const rentalCode = String(c.rentalCode || `#${c.rentalId || c.id}`);
                  const stFallback = String(c.status || '').toUpperCase();
                  const mapByCode = new Map<string, any>();

                  btns.forEach((b: any, idx: number) => {
                    const code = String(b?.deviceId || b?.buttonCode || b?.code || '');
                    if (!code) return;
                    const matchedRet = returnsList.find(
                      (rt: any) => String(rt.buttonId) === String(b.buttonId || b.id) || String(rt.deviceId || '') === code
                    );
                    const storeName = String(
                      b?.store?.storeName || b?.store?.name || b?.custodyStore?.storeName || b?.custodyStore?.name || resolvedStore
                    );
                    const handedAt = b?.handedOverAt || b?.assignedAt || c.startDate || c.createdAt;
                    const returnedAt = matchedRet?.receivedAt || matchedRet?.inspectedAt || c.returnedAt || c.receivedAt || c.inspectedAt || b?.returnedAt || null;
                    const sMs = handedAt ? Date.parse(handedAt) : NaN;
                    const eMs = returnedAt ? Date.parse(returnedAt) : Date.now();
                    const durSec = Number.isFinite(sMs) && Number.isFinite(eMs) && eMs >= sMs ? Math.floor((eMs - sMs) / 1000) : null;
                    mapByCode.set(code, {
                      key: `${c.rentalId || c.id}-${code}-${idx}`,
                      code,
                      customerName,
                      customerPhone,
                      storeName,
                      rentalCode,
                      handedAt,
                      returnedAt,
                      durationLabel: durSec !== null ? formatDurationVi(durSec) : '—',
                      status: String(matchedRet?.status || b?.status || stFallback).toUpperCase(),
                    });
                  });

                  returnsList.forEach((rt: any, idx: number) => {
                    const code = String(rt?.deviceId || rt?.buttonCode || '');
                    if (!code || mapByCode.has(code)) return;
                    const handedAt = c.startDate || c.createdAt;
                    const returnedAt = rt?.receivedAt || rt?.inspectedAt || c.returnedAt || null;
                    const sMs = handedAt ? Date.parse(handedAt) : NaN;
                    const eMs = returnedAt ? Date.parse(returnedAt) : Date.now();
                    const durSec = Number.isFinite(sMs) && Number.isFinite(eMs) && eMs >= sMs ? Math.floor((eMs - sMs) / 1000) : null;
                    mapByCode.set(code, {
                      key: `${c.rentalId || c.id}-ret-${code}-${idx}`,
                      code,
                      customerName,
                      customerPhone,
                      storeName: resolvedStore,
                      rentalCode,
                      handedAt,
                      returnedAt,
                      durationLabel: durSec !== null ? formatDurationVi(durSec) : '—',
                      status: String(rt?.status || stFallback).toUpperCase(),
                    });
                  });

                  return Array.from(mapByCode.values());
                })
                .filter((r) => {
                  if (!q) return true;
                  return (
                    r.code.toLowerCase().includes(q) ||
                    r.customerName.toLowerCase().includes(q) ||
                    r.customerPhone.toLowerCase().includes(q) ||
                    r.storeName.toLowerCase().includes(q) ||
                    r.rentalCode.toLowerCase().includes(q)
                  );
                });
              const statusLabels: Record<string, string> = {
                ACTIVE: 'Đang sử dụng',
                RETURN_REQUESTED: 'Chờ thu hồi',
                PENDING_RECEIPT: 'Chờ thu hồi',
                RECEIVED: 'Đã thu hồi nút',
                RETURNED: 'Đã trả nút',
                REFUNDED: 'Đã hoàn cọc',
                TERMINATED: 'Đã kết thúc',
                EXPIRED: 'Hết hạn',
                CANCELLED: 'Đã hủy',
              };
              return (
                <div className="rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                        Lịch sử từng giao nút cho khách hàng ({handoverRows.length})
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                        Tra cứu từng mã nút đã bàn giao cho khách hàng, cửa hàng phụ trách và trạng thái thu hồi.
                      </p>
                    </div>
                    <input
                      type="text"
                      value={historySearch}
                      onChange={(e) => setHistorySearch(e.target.value)}
                      placeholder="Tìm mã nút, khách, SĐT, cửa hàng..."
                      className="min-h-9 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 text-xs text-slate-800 dark:text-zinc-100 outline-none focus:ring-2 focus:ring-[#0E6BA8]"
                    />
                  </div>
                  {handoverRows.length === 0 ? (
                    <p className="text-xs text-slate-500">Chưa có lịch sử bàn giao nút cho khách hàng.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs text-left">
                        <thead className="bg-slate-50 dark:bg-zinc-800/60 text-slate-500 uppercase text-[10px]">
                          <tr>
                            <th className="py-2.5 px-3">Mã nút</th>
                            <th className="py-2.5 px-3">Khách hàng</th>
                            <th className="py-2.5 px-3">Cửa hàng</th>
                            <th className="py-2.5 px-3">Hợp đồng</th>
                            <th className="py-2.5 px-3">Thời gian giao / trả</th>
                            <th className="py-2.5 px-3">Trạng thái</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                          {handoverRows.map((r) => (
                            <tr key={r.key}>
                              <td className="py-2.5 px-3 font-mono font-bold text-sky-700 dark:text-sky-300">
                                <button
                                  type="button"
                                  onClick={() => void openButtonLifecycleModal(r.code)}
                                  className="inline-flex items-center gap-1 hover:underline cursor-pointer"
                                  title="Xem vòng đời và tất cả khách từng sử dụng nút này"
                                >
                                  <History className="w-3.5 h-3.5 shrink-0" />
                                  <span>{r.code}</span>
                                </button>
                              </td>
                              <td className="py-2.5 px-3">
                                <div className="font-semibold text-slate-900 dark:text-white">{r.customerName}</div>
                                <div className="text-[11px] text-slate-500">{r.customerPhone}</div>
                              </td>
                              <td className="py-2.5 px-3 text-slate-700 dark:text-zinc-300">{r.storeName}</td>
                              <td className="py-2.5 px-3 font-mono text-slate-600 dark:text-zinc-400">{r.rentalCode}</td>
                              <td className="py-2.5 px-3 text-slate-600 dark:text-zinc-400">
                                <div>Giao: {fmtTime(r.handedAt)}</div>
                                {r.returnedAt && <div>Trả: {fmtTime(r.returnedAt)}</div>}
                                <div className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                                  Thời lượng: {r.durationLabel}{!r.returnedAt ? ' (đang dùng)' : ''}
                                </div>
                              </td>
                              <td className="py-2.5 px-3">
                                <span
                                  className={`inline-flex rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${r.status === 'ACTIVE'
                                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                      : ['RECEIVED', 'RETURNED', 'REFUNDED'].includes(r.status)
                                        ? 'bg-sky-50 text-sky-700 border border-sky-200'
                                        : 'bg-amber-50 text-amber-700 border border-amber-200'
                                    }`}
                                >
                                  {statusLabels[r.status] || 'Đang sử dụng'}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              );
            })()}
            <StaffRentalCreateModal
              open={createRentalOpen}
              stores={stores}
              initialContractToActivate={activatingContract}
              onClose={() => {
                setCreateRentalOpen(false);
                setActivatingContract(null);
              }}
              onSuccess={() => fetchHardwareData(true)}
            />
          </div>
        ) : section === 'DIAGNOSTICS' ? (
          <StaffDiagnosticsPage />
        ) : section === 'INSPECTION_WARRANTY' ? (
          <div className="space-y-6">
            <StaffButtonInspectionPage onConfirmed={fetchHardwareData} refreshSignal={refreshSignal} />
            <div className="rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 shadow-sm">
              <WarrantyPanel
                mode="admin"
                devices={allDevices}
                stores={stores}
                onRefreshDevices={fetchHardwareData}
              />
            </div>
          </div>
        ) : (
          <ReturnInspectionPanel onConfirmed={fetchHardwareData} refreshSignal={refreshSignal} />
        )}
      </div>

      {historyTargetCode && createPortal(
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-slate-950/75 backdrop-blur-sm cursor-pointer"
            onClick={() => setHistoryTargetCode(null)}
          />
          <div className="relative z-10 w-full max-w-2xl rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 p-5 shadow-2xl max-h-[88vh] flex flex-col gap-4">
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 dark:border-zinc-800 pb-3">
              <div className="flex items-center gap-2">
                <History className="w-4 h-4 text-[#0E6BA8]" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Vòng đời từng khách hàng của nút {historyTargetCode}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setHistoryTargetCode(null)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                aria-label="Đóng"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {historyModalLoading ? (
              <p className="py-10 text-center text-xs text-slate-500">Đang tải lịch sử vòng đời thiết bị...</p>
            ) : historyModalError ? (
              <p className="rounded-xl bg-rose-50 p-3 text-xs text-rose-700 dark:bg-rose-950/30 dark:text-rose-300">{historyModalError}</p>
            ) : historyModalData && (
              <div className="overflow-y-auto space-y-3 pr-1 text-xs">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div className="rounded-xl border border-slate-200 dark:border-zinc-800 p-2.5">
                    <div className="text-[11px] text-slate-500">Khách đã dùng</div>
                    <div className="text-base font-bold text-slate-900 dark:text-white">{historyModalData.summary?.uniqueCustomersCount ?? 0}</div>
                  </div>
                  <div className="rounded-xl border border-slate-200 dark:border-zinc-800 p-2.5">
                    <div className="text-[11px] text-slate-500">Lượt giao / thuê</div>
                    <div className="text-base font-bold text-slate-900 dark:text-white">{historyModalData.summary?.totalUsageSessions ?? 0}</div>
                  </div>
                  <div className="rounded-xl border border-slate-200 dark:border-zinc-800 p-2.5">
                    <div className="text-[11px] text-slate-500">Tổng thời gian dùng</div>
                    <div className="text-sm font-bold text-emerald-700 dark:text-emerald-400">{formatDurationVi(historyModalData.summary?.totalUsageSeconds)}</div>
                  </div>
                  <div className="rounded-xl border border-slate-200 dark:border-zinc-800 p-2.5">
                    <div className="text-[11px] text-slate-500">Số lần thu hồi</div>
                    <div className="text-base font-bold text-slate-900 dark:text-white">{historyModalData.summary?.totalReturns ?? 0}</div>
                  </div>
                </div>
                <div className="space-y-2">
                  <h4 className="font-bold text-slate-800 dark:text-zinc-200 flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-[#0E6BA8]" />
                    <span>Danh sách lượt sử dụng ({historyModalData.usageSessions?.length || 0})</span>
                  </h4>
                  {(!historyModalData.usageSessions || historyModalData.usageSessions.length === 0) ? (
                    <p className="text-slate-500 py-3">Chưa có lượt sử dụng nào được ghi nhận.</p>
                  ) : historyModalData.usageSessions.map((sess: any, idx: number) => (
                    <div key={`${sess.rentalId}-${idx}`} className="rounded-xl border border-slate-200 dark:border-zinc-800 p-3 space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-slate-900 dark:text-white">
                          {sess.customerName || 'Khách hàng'} {sess.customerPhone ? `· ${sess.customerPhone}` : ''}
                        </span>
                        <span className="font-mono text-[11px] font-semibold text-[#0E6BA8]">#{sess.rentalCode}</span>
                      </div>
                      <div className="text-[11px] text-slate-600 dark:text-zinc-400 flex flex-wrap gap-x-4 gap-y-0.5">
                        <span>Cửa hàng: <strong>{sess.storeName || '—'}</strong></span>
                        <span>Giao: {sess.handedOverAt ? formatTimeVi(sess.handedOverAt) : '—'}</span>
                        <span>Trả: {sess.returnedAt ? formatTimeVi(sess.returnedAt) : 'Đang sử dụng'}</span>
                        <span className="font-semibold text-emerald-700 dark:text-emerald-400">Thời lượng: {formatDurationVi(sess.durationSeconds)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};
