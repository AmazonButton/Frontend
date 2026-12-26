import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Plus, RefreshCw, ShieldAlert } from 'lucide-react';
import { api } from '../../services/api';
import { getSocket } from '../../services/socket';
import { PlatformDevicesWorkspace } from '../../components/devices/PlatformDevicesWorkspace';
import { ReturnInspectionPanel } from '../../components/devices/ReturnInspectionPanel';
import { StaffRentalCreateModal } from '../../components/devices/StaffRentalCreateModal';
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
        const storesRes = await api
          .get('/stores', { ...reqConfig, params: { limit: 100 } })
          .catch(() => ({ data: { data: [] } }));
        const rawStores = Array.isArray(storesRes.data?.data)
          ? storesRes.data.data
          : Array.isArray(storesRes.data?.data?.items)
            ? storesRes.data.data.items
            : [];
        setStores(rawStores);
        const adminRentRes = await api
          .get('/admin/rentals', { ...reqConfig, params: { page: 1, pageSize: 100 } })
          .catch(() => null);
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
      'device:online',
      'device:offline',
      'device:configured',
      'DEVICE_FAULT_ALERT',
    ];
    events.forEach((ev) => socket.on(ev, onRealtimeUpdate));
    return () => {
      if (realtimeTimerRef.current) clearTimeout(realtimeTimerRef.current);
      events.forEach((ev) => socket.off(ev, onRealtimeUpdate));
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
                  title: 'Kiểm tra & Bảo hành trả thiết bị',
                  desc: 'Kiểm tra ngoại quan/phần cứng thiết bị khi thu hồi về máy, xác nhận lỗi và ghi phiếu bảo hành trả hàng.',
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
              <button
                type="button"
                onClick={() => setCreateRentalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-full bg-sky-500 hover:bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm shadow-sky-500/25 transition cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Tạo hồ sơ thuê nút</span>
              </button>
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
                              className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                st === 'ACTIVE'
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
                return btns.map((b: any, idx: number) => {
                  const code = String(b?.deviceId || b?.buttonCode || b?.code || '');
                  if (!code) return null;
                  const customerName = String(c.customer?.fullName || c.customerName || c.recipientName || '—');
                  const customerPhone = String(c.customer?.phoneNumber || c.customer?.phone || c.recipientPhone || '—');
                  const storeName = String(c.store?.storeName || c.store?.name || b?.store?.storeName || b?.store?.name || b?.custodyStore?.storeName || b?.custodyStore?.name || '—');
                  const rentalCode = String(c.rentalCode || `#${c.rentalId || c.id}`);
                  const handedAt = b?.handedOverAt || b?.assignedAt || c.startDate || c.createdAt;
                  const returnedAt = c.receivedAt || c.inspectedAt || b?.returnedAt;
                  const st = String(c.status || '').toUpperCase();
                  return {
                    key: `${c.rentalId || c.id}-${code}-${idx}`,
                    code,
                    customerName,
                    customerPhone,
                    storeName,
                    rentalCode,
                    handedAt,
                    returnedAt,
                    status: st,
                  };
                });
              })
              .filter((r: any): r is NonNullable<typeof r> => Boolean(r))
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
                            <td className="py-2.5 px-3 font-mono font-bold text-sky-700 dark:text-sky-300">{r.code}</td>
                            <td className="py-2.5 px-3">
                              <div className="font-semibold text-slate-900 dark:text-white">{r.customerName}</div>
                              <div className="text-[11px] text-slate-500">{r.customerPhone}</div>
                            </td>
                            <td className="py-2.5 px-3 text-slate-700 dark:text-zinc-300">{r.storeName}</td>
                            <td className="py-2.5 px-3 font-mono text-slate-600 dark:text-zinc-400">{r.rentalCode}</td>
                            <td className="py-2.5 px-3 text-slate-600 dark:text-zinc-400">
                              <div>Giao: {fmtTime(r.handedAt)}</div>
                              {r.returnedAt && <div>Trả: {fmtTime(r.returnedAt)}</div>}
                            </td>
                            <td className="py-2.5 px-3">
                              <span
                                className={`inline-flex rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                                  r.status === 'ACTIVE'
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
          <StaffButtonInspectionPage onConfirmed={fetchHardwareData} />
        ) : (
          <ReturnInspectionPanel onConfirmed={fetchHardwareData} />
        )}
      </div>
    </div>
  );
};
