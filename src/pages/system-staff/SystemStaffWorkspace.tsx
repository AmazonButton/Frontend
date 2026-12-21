import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  Activity,
  BatteryWarning,
  Boxes,
  Cpu,
  FileText,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Wifi,
} from 'lucide-react';
import { api } from '../../services/api';
import { PlatformDevicesWorkspace } from '../../components/devices/PlatformDevicesWorkspace';
import { ReturnInspectionPanel } from '../../components/devices/ReturnInspectionPanel';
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
        const rentRes = await api.get('/rentals', { ...reqConfig, params: { limit: 100 } }).catch(() => ({ data: { data: [] } }));
        const rows = Array.isArray(rentRes.data?.data) ? rentRes.data.data : [];
        setContracts(rows);
      }
    } catch (err: any) {
      setLoadError(
        err?.response?.data?.message || 'Không tải được dữ liệu thiết bị từ máy chủ.'
      );
    } finally {
      setLoading(false);
    }
  }, [section]);

  useEffect(() => {
    void fetchHardwareData();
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
      <header className="rounded-2xl border border-slate-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 shadow-2xs space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-sky-50 dark:bg-sky-950/50 px-2.5 py-0.5 text-[11px] font-semibold text-[#0E6BA8] dark:text-sky-300 border border-sky-200/80 dark:border-sky-800">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                Kỹ thuật hệ thống · SYSTEM_STAFF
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
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0E6BA8] hover:bg-[#0B5586] px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition-colors cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Tải lại dữ liệu</span>
            </button>
          </div>
        </div>

        {/* Clean Segmented Module Switcher + Live Fleet KPIs */}
        <div className="flex flex-col 2xl:flex-row 2xl:items-center justify-between gap-3 pt-3 border-t border-slate-100 dark:border-zinc-800">
          <nav aria-label="Phân hệ kỹ thuật" className="inline-flex flex-wrap items-center gap-1.5 rounded-xl bg-slate-100/80 dark:bg-zinc-800/70 p-1">
            {[
              { to: '/system-staff/devices', key: 'DEVICES', label: 'Kho nút bấm trống', icon: Cpu },
              { to: '/system-staff/allocated', key: 'ALLOCATED', label: 'Nút đã cấp & Khôi phục', icon: Boxes },
              { to: '/system-staff/contracts', key: 'CONTRACTS', label: 'Hợp đồng nút bấm', icon: FileText },
              { to: '/system-staff/diagnostics', key: 'DIAGNOSTICS', label: 'Báo lỗi mạch & BLE', icon: Activity },
              { to: '/system-staff/inspection-warranty', key: 'INSPECTION_WARRANTY', label: 'Kiểm tra & Bảo hành trả', icon: ShieldCheck },
              { to: '/system-staff/returns', key: 'RETURNS', label: 'Nhận nút trả', icon: RotateCcw },
            ].map((item) => {
              const Icon = item.icon;
              const active = section === item.key;
              return (
                <Link
                  key={item.key}
                  to={item.to}
                  className={`relative inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-[color,transform] duration-150 active:scale-[0.97] ${
                    active
                      ? 'text-[#0E6BA8] dark:text-sky-400'
                      : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="staff-module-pill"
                      transition={{ type: 'spring', stiffness: 460, damping: 34, mass: 0.8 }}
                      className="absolute inset-0 rounded-lg bg-white dark:bg-zinc-900 shadow-xs pointer-events-none"
                    />
                  )}
                  <Icon className="w-3.5 h-3.5 relative z-10" />
                  <span className="relative z-10">{item.label}</span>
                </Link>
              );
            })}
          </nav>

          {fleetStats && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 shrink-0">
              <div className="flex items-center gap-2 rounded-xl border border-slate-200/70 dark:border-zinc-800 bg-slate-50/60 dark:bg-zinc-800/40 px-3 py-1.5">
                <Cpu className="w-3.5 h-3.5 text-[#0E6BA8] shrink-0" />
                <div>
                  <p className="text-[10px] text-slate-500 leading-none">Tổng kho</p>
                  <p className="text-xs font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">{fleetStats.total}</p>
                </div>
              </div>
              <div className="flex items-center gap-2 rounded-xl border border-slate-200/70 dark:border-zinc-800 bg-slate-50/60 dark:bg-zinc-800/40 px-3 py-1.5">
                <Boxes className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                <div>
                  <p className="text-[10px] text-slate-500 leading-none">Chưa cấp phát</p>
                  <p className="text-xs font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">{fleetStats.unassigned}</p>
                </div>
              </div>
              <div className="flex items-center gap-2 rounded-xl border border-slate-200/70 dark:border-zinc-800 bg-slate-50/60 dark:bg-zinc-800/40 px-3 py-1.5">
                <Wifi className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <div>
                  <p className="text-[10px] text-slate-500 leading-none">Đang online</p>
                  <p className="text-xs font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">{fleetStats.online}</p>
                </div>
              </div>
              <div className="flex items-center gap-2 rounded-xl border border-slate-200/70 dark:border-zinc-800 bg-slate-50/60 dark:bg-zinc-800/40 px-3 py-1.5">
                <BatteryWarning className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                <div>
                  <p className="text-[10px] text-slate-500 leading-none">Pin yếu</p>
                  <p className="text-xs font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">{fleetStats.lowBattery}</p>
                </div>
              </div>
            </div>
          )}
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
          <div className="rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 space-y-3">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Danh sách hợp đồng nút bấm ({contracts.length})
            </h2>
            {contracts.length === 0 ? (
              <p className="text-xs text-slate-500">Chưa có hợp đồng thuê nút nào.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 dark:bg-zinc-800/60 text-slate-500 uppercase text-[10px]">
                    <tr>
                      <th className="py-2.5 px-3">Mã hợp đồng</th>
                      <th className="py-2.5 px-3">Khách hàng</th>
                      <th className="py-2.5 px-3">Gói thuê</th>
                      <th className="py-2.5 px-3">Trạng thái</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                    {contracts.map((c: any) => {
                      const st = String(c.status || '').toUpperCase();
                      const label =
                        st === 'ACTIVE'
                          ? 'Đang kích hoạt'
                          : st === 'PENDING_HANDOVER'
                            ? 'Chờ bàn giao'
                            : st === 'PENDING_PAYMENT'
                              ? 'Chờ thanh toán'
                              : st === 'RETURN_REQUESTED'
                                ? 'Chờ trả nút'
                                : st || '—';
                      return (
                        <tr key={c.rentalId || c.id}>
                          <td className="py-2.5 px-3 font-mono font-semibold text-slate-900 dark:text-white">
                            {c.rentalCode || `#${c.rentalId || c.id}`}
                          </td>
                          <td className="py-2.5 px-3 text-slate-700 dark:text-zinc-300">
                            {c.customer?.fullName || c.customerName || '—'}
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
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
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
