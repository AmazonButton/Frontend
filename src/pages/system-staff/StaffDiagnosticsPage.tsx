import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Activity, BatteryWarning, Bluetooth, RefreshCw, ShieldAlert, WifiOff } from 'lucide-react';
import { api } from '../../services/api';
import { getSocket } from '../../services/socket';
import { connectBleForKeymap, pingBleHealth, sendBleCloudUrl, syncBleKeymap } from '../../services/device-keymap';
import { toast } from '../../context/ToastContext';

const DEVICE_STATUS_VI: Record<string, string> = {
  ACTIVE: 'Đang hoạt động',
  INACTIVE: 'Ngưng hoạt động',
  PENDING: 'Chờ xử lý',
  PENDING_PAIRING: 'Chờ ghép nối',
  PAIRED: 'Đã ghép nối',
  ONLINE: 'Đang kết nối',
  OFFLINE: 'Mất kết nối',
  FAULT: 'Lỗi mạch',
  FAULTY: 'Lỗi phần cứng',
  ERROR: 'Có sự cố',
  MAINTENANCE: 'Đang bảo trì',
  DISABLED: 'Tạm khóa',
  IN_WAREHOUSE: 'Trong kho trống',
  ALLOCATED_TO_STORE: 'Đã cấp cửa hàng',
  ASSIGNED_TO_CUSTOMER: 'Đang gắn khách hàng',
  RETURNED: 'Đã thu hồi',
};

const getHealthBadge = (d: any) => {
  const health = String(d.healthStatus || '').toUpperCase();
  const st = String(d.status || '').toUpperCase();
  const bat = Number(d.batteryLevel ?? d.telemetry?.batteryLevel ?? 100);
  if (health === 'FAULT' || st === 'FAULT' || st === 'FAULTY' || st === 'ERROR') {
    return { label: 'Lỗi mạch', cls: 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300' };
  }
  if (st === 'MAINTENANCE' || st === 'DISABLED') {
    return { label: DEVICE_STATUS_VI[st], cls: 'bg-slate-100 text-slate-700 dark:bg-zinc-800 dark:text-zinc-300' };
  }
  if (Number.isFinite(bat) && bat <= 20) {
    return { label: 'Pin yếu', cls: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300' };
  }
  return { label: 'Mạch tốt', cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300' };
};

export const StaffDiagnosticsPage: React.FC = () => {
  const [devices, setDevices] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [bleUrl, setBleUrl] = useState('http://10.1.151.23:3000');
  const [bleBusy, setBleBusy] = useState(false);
  const [bleInfo, setBleInfo] = useState<string | null>(null);
  const [healthResult, setHealthResult] = useState<Record<string, string> | null>(null);
  const [checkingCloudId, setCheckingCloudId] = useState<string | null>(null);

  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadDiagnostics = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await api.get('/devices', { params: { limit: 100 } });
      const rows = Array.isArray(res.data?.data) ? res.data.data : [];
      setDevices(rows);
    } catch {
      if (!silent) setDevices([]);
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDiagnostics();
  }, [loadDiagnostics]);

  useEffect(() => {
    const socket = getSocket();
    if (!socket) return;

    const scheduleSilentRefresh = () => {
      if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current);
      refreshTimerRef.current = setTimeout(() => {
        void loadDiagnostics(true);
      }, 150);
    };

    const applyRealtimePatch = (payload: any, forcedOnline?: boolean) => {
      const targetId = String(payload?.deviceId || payload?.buttonId || payload?.id || '').trim();
      if (targetId) {
        setDevices((prev) =>
          prev.map((d) => {
            const did = String(d.deviceId || d.buttonId || d.id || '').trim();
            if (did !== targetId) return d;
            const nextOnline =
              forcedOnline !== undefined
                ? forcedOnline
                : payload?.isOnline !== undefined
                  ? Boolean(payload.isOnline)
                  : true;
            return {
              ...d,
              isOnline: nextOnline,
              connectionStatus: nextOnline ? 'ONLINE' : 'OFFLINE',
              batteryLevel: payload?.batteryLevel ?? payload?.battery ?? d.batteryLevel,
              wifiRSSI: payload?.wifiRSSI ?? payload?.wifiRssi ?? payload?.rssi ?? d.wifiRSSI,
              healthStatus: payload?.faultType || payload?.faultCode ? 'FAULT' : d.healthStatus,
              lastSeenAt: payload?.lastSeenAt || payload?.timestamp || new Date().toISOString(),
            };
          }),
        );
      }
      scheduleSilentRefresh();
    };

    const onOnlineEvt = (p: any) => applyRealtimePatch(p, true);
    const onOfflineEvt = (p: any) => applyRealtimePatch(p, false);
    const onTelemetryEvt = (p: any) => applyRealtimePatch(p);
    const onFaultEvt = (p: any) => applyRealtimePatch({ ...(p || {}), faultType: p?.faultType || 'FAULT' });

    socket.on('DEVICE_HEARTBEAT', onOnlineEvt);
    socket.on('DEVICE_PROVISIONED', onOnlineEvt);
    socket.on('device:online', onOnlineEvt);
    socket.on('device:offline', onOfflineEvt);
    socket.on('device:configured', onTelemetryEvt);
    socket.on('DEVICE_FAULT_ALERT', onFaultEvt);

    return () => {
      if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current);
      socket.off('DEVICE_HEARTBEAT', onOnlineEvt);
      socket.off('DEVICE_PROVISIONED', onOnlineEvt);
      socket.off('device:online', onOnlineEvt);
      socket.off('device:offline', onOfflineEvt);
      socket.off('device:configured', onTelemetryEvt);
      socket.off('DEVICE_FAULT_ALERT', onFaultEvt);
    };
  }, [loadDiagnostics]);

  const activeDevices = devices.filter((d) => {
    const st = String(d.status || '').toUpperCase();
    return st === 'ACTIVE' || Boolean(d.customerId || d.customer?.customerId);
  });

  const issueDevices = devices.filter((d) => {
    const bat = Number(d.batteryLevel ?? d.telemetry?.batteryLevel ?? 100);
    const offline = d.isOnline === false || String(d.connectionStatus || '').toUpperCase() === 'OFFLINE';
    const fault = String(d.healthStatus || '').toUpperCase() === 'FAULT' || ['FAULT', 'FAULTY', 'ERROR', 'MAINTENANCE', 'DISABLED'].includes(String(d.status || '').toUpperCase());
    return (Number.isFinite(bat) && bat <= 20) || offline || fault;
  });

  const statusCounts = {
    total: devices.length,
    active: activeDevices.length,
    online: devices.filter((d) => d.isOnline === true || String(d.connectionStatus || '').toUpperCase() === 'ONLINE').length,
    offline: devices.filter((d) => d.isOnline === false || String(d.connectionStatus || '').toUpperCase() === 'OFFLINE').length,
    lowBattery: devices.filter((d) => {
      const bat = Number(d.batteryLevel ?? d.telemetry?.batteryLevel ?? 100);
      return Number.isFinite(bat) && bat <= 20;
    }).length,
    faultOrMaintenance: devices.filter((d) =>
      String(d.healthStatus || '').toUpperCase() === 'FAULT' ||
      ['FAULT', 'FAULTY', 'ERROR', 'MAINTENANCE', 'DISABLED'].includes(String(d.status || '').toUpperCase())
    ).length,
    warehouseOrAllocated: devices.filter((d) =>
      ['IN_WAREHOUSE', 'ALLOCATED_TO_STORE'].includes(String(d.status || d.inventoryState || '').toUpperCase())
    ).length,
  };

  const handleTestBleAndUrl = async () => {
    setBleBusy(true);
    setBleInfo(null);
    let server: any = null;
    try {
      const conn = await connectBleForKeymap(navigator);
      server = conn.server;
      const sent = await sendBleCloudUrl(server, bleUrl);
      await syncBleKeymap(server, 'SYNC');
      const summary = `Thiết bị ${conn.info?.deviceId || 'N/A'} · Firmware ${conn.info?.firmware || '—'} · Đã đẩy URL:${sent} & đồng bộ FFF6.`;
      setBleInfo(summary);
      toast.success('Kiểm tra BLE & đồng bộ FFF2/FFF6 thành công!');
    } catch (err: any) {
      const msg = err?.message || 'Không thể kết nối BLE. Vui lòng dùng Chrome/Edge có bật Bluetooth.';
      setBleInfo(msg);
      toast.error(msg);
    } finally {
      try { server?.disconnect?.(); } catch {}
      setBleBusy(false);
    }
  };

  const handlePingBleHealth = async () => {
    setBleBusy(true);
    setBleInfo(null);
    setHealthResult(null);
    let server: any = null;
    try {
      const conn = await connectBleForKeymap(navigator);
      server = conn.server;
      const raw = await pingBleHealth(server, 5500);
      if (raw.startsWith('HEALTH:')) {
        const parsed: Record<string, string> = {};
        raw.split('|').forEach((part) => {
          if (part.startsWith('HEALTH:')) parsed.STATUS = part.replace('HEALTH:', '');
          else {
            const [k, v] = part.split('=');
            if (k && v !== undefined) parsed[k] = v;
          }
        });
        setHealthResult(parsed);
        const ok = parsed.STATUS === 'OK';
        setBleInfo(
          `Mạch ${conn.info?.deviceId || 'N/A'}: ${ok ? 'Đang hoạt động tốt' : 'Phát hiện lỗi phần cứng'} · Pin ${parsed.BAT || '—'} · Wi-Fi ${parsed.WIFI === '1' ? 'OK' : 'Chưa kết nối'} · Phím kẹt: ${parsed.STUCK || 'NONE'}.`
        );
        if (ok) toast.success('Mạch phản hồi hoạt động tốt!');
        else toast.error('Mạch báo có lỗi phần cứng! Kiểm tra chi tiết bên dưới.');
      } else {
        setBleInfo(`Phản hồi từ mạch: ${raw}`);
      }
    } catch (err: any) {
      const msg = err?.message || 'Không thể kết nối BLE để kiểm tra mạch.';
      setBleInfo(msg);
      toast.error(msg);
    } finally {
      try { server?.disconnect?.(); } catch {}
      setBleBusy(false);
    }
  };

  const handleCheckCloudSignal = async (device: any) => {
    const targetId = String(device.id || device.deviceId || '');
    if (!targetId) return;
    setCheckingCloudId(targetId);
    try {
      const res = await api.get(`/devices/${targetId}`);
      const updated = res.data?.data || res.data;
      if (updated) {
        setDevices((prev) => prev.map((d) => (String(d.id || d.deviceId) === targetId ? { ...d, ...updated } : d)));
        const online = updated.isOnline !== false && String(updated.connectionStatus || '').toUpperCase() !== 'OFFLINE';
        const bat = updated.batteryLevel ?? updated.telemetry?.batteryLevel ?? '—';
        toast.success(`${updated.deviceId || updated.buttonCode}: ${online ? 'Đang hoạt động' : 'Mất kết nối'} · Pin ${bat}%`);
      }
    } catch {
      toast.error('Không kiểm tra được tín hiệu máy chủ của thiết bị này.');
    } finally {
      setCheckingCloudId(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Bluetooth className="w-4 h-4 text-[#0E6BA8]" />
              <span>Kiểm tra nhanh mạch &amp; kết nối không dây</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Giữ phím A 5 giây trên thiết bị để bật Bluetooth, sau đó kết nối bằng Chrome/Edge để đọc thông tin mạch, cập nhật địa chỉ máy chủ và đồng bộ cấu hình.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadDiagnostics()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-zinc-200 hover:bg-slate-50 dark:hover:bg-zinc-800 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Quét lại thiết bị</span>
          </button>
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={bleUrl}
            onChange={(e) => setBleUrl(e.target.value)}
            placeholder="http://10.1.151.23:3000"
            className="flex-1 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-xs font-mono text-slate-800 dark:text-zinc-100"
          />
          <button
            type="button"
            disabled={bleBusy}
            onClick={() => void handleTestBleAndUrl()}
            className="rounded-xl bg-[#0E6BA8] hover:bg-[#0B5586] px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 cursor-pointer"
          >
            {bleBusy ? 'Đang kết nối Bluetooth...' : 'Kết nối Bluetooth · Cập nhật & Đồng bộ'}
          </button>
          <button
            type="button"
            disabled={bleBusy}
            onClick={() => void handlePingBleHealth()}
            className="rounded-xl border border-emerald-600 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 dark:border-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 px-4 py-2 text-xs font-semibold disabled:opacity-50 cursor-pointer"
          >
            Kiểm tra tình trạng mạch (Gửi tín hiệu)
          </button>
        </div>
        {bleInfo && <p className="text-xs font-medium text-slate-700 dark:text-zinc-300">{bleInfo}</p>}
        {healthResult && (
          <div className={`rounded-xl border p-3 text-xs grid grid-cols-2 sm:grid-cols-4 gap-2 ${healthResult.STATUS === 'OK' ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200' : 'border-rose-200 bg-rose-50/70 text-rose-900 dark:border-rose-800 dark:bg-rose-950/30 dark:text-rose-200'}`}>
            <div><span className="opacity-75">Trạng thái:</span> <strong>{healthResult.STATUS === 'OK' ? 'Hoạt động tốt' : 'Có lỗi'}</strong></div>
            <div><span className="opacity-75">Pin:</span> <strong>{healthResult.BAT || '—'} ({healthResult.VOLT || '—'})</strong></div>
            <div><span className="opacity-75">Wi-Fi:</span> <strong>{healthResult.WIFI === '1' ? `Đang kết nối (${healthResult.RSSI || ''} dBm)` : 'Chưa kết nối'}</strong></div>
            <div><span className="opacity-75">Phím / OLED:</span> <strong>{healthResult.STUCK === 'NONE' ? 'Phím tốt' : `Kẹt ${healthResult.STUCK}`} · {healthResult.OLED === '1' ? 'Màn hình tốt' : 'Lỗi màn hình'}</strong></div>
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
        {[
          { label: 'Đang hoạt động', val: statusCounts.active, cls: 'text-emerald-700 bg-emerald-50/70 border-emerald-200 dark:bg-emerald-950/30 dark:border-emerald-800/70 dark:text-emerald-300' },
          { label: 'Đang kết nối', val: statusCounts.online, cls: 'text-sky-700 bg-sky-50/70 border-sky-200 dark:bg-sky-950/30 dark:border-sky-800/70 dark:text-sky-300' },
          { label: 'Mất kết nối', val: statusCounts.offline, cls: 'text-amber-700 bg-amber-50/70 border-amber-200 dark:bg-amber-950/30 dark:border-amber-800/70 dark:text-amber-300' },
          { label: 'Pin yếu (≤ 20%)', val: statusCounts.lowBattery, cls: 'text-orange-700 bg-orange-50/70 border-orange-200 dark:bg-orange-950/30 dark:border-orange-800/70 dark:text-orange-300' },
          { label: 'Lỗi / Bảo trì', val: statusCounts.faultOrMaintenance, cls: 'text-rose-700 bg-rose-50/70 border-rose-200 dark:bg-rose-950/30 dark:border-rose-800/70 dark:text-rose-300' },
          { label: 'Trong kho / Đã cấp', val: statusCounts.warehouseOrAllocated, cls: 'text-slate-700 bg-slate-50/80 border-slate-200 dark:bg-zinc-800/60 dark:border-zinc-700 dark:text-zinc-200' },
        ].map((item) => (
          <div key={item.label} className={`rounded-xl border px-3 py-2.5 text-xs ${item.cls}`}>
            <div className="opacity-80 text-[11px]">{item.label}</div>
            <div className="text-base font-bold tabular-nums mt-0.5">{item.val}</div>
          </div>
        ))}
      </div>

      <div className="rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 space-y-3">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <Activity className="w-4 h-4 text-emerald-600" />
          <span>Thiết bị đang hoạt động ({activeDevices.length})</span>
        </h3>
        {activeDevices.length === 0 ? (
          <p className="text-xs text-slate-500">Chưa có thiết bị nào đang hoạt động hoặc gắn khách hàng.</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {activeDevices.map((d) => {
              const bat = d.batteryLevel ?? d.telemetry?.batteryLevel;
              const rssi = d.wifiRSSI ?? d.telemetry?.wifiRSSI;
              const rawSt = String(d.status || '').toUpperCase();
              const isOff = d.isOnline === false || String(d.connectionStatus || '').toUpperCase() === 'OFFLINE';
              const healthBadge = getHealthBadge(d);
              return (
                <div key={`active-${d.deviceId || d.id}`} className="rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/40 dark:bg-emerald-950/20 p-3.5 text-xs space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 font-bold text-slate-900 dark:text-white">
                    <span>{d.deviceId || d.buttonCode}</span>
                    <button
                      type="button"
                      disabled={checkingCloudId === String(d.id || d.deviceId)}
                      onClick={() => void handleCheckCloudSignal(d)}
                      className="rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2 py-0.5 text-[11px] font-semibold text-[#0E6BA8] hover:bg-slate-50 cursor-pointer"
                    >
                      {checkingCloudId === String(d.id || d.deviceId) ? 'Đang kiểm tra...' : 'Kiểm tra tín hiệu'}
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                      {DEVICE_STATUS_VI[rawSt] || 'Đang hoạt động'}
                    </span>
                    <span className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold ${isOff ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300' : 'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300'}`}>
                      {isOff ? 'Mất kết nối' : 'Đang kết nối'}
                    </span>
                    <span className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold ${healthBadge.cls}`}>
                      {healthBadge.label}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-slate-600 dark:text-zinc-400">
                    {d.customer?.fullName && <span>Khách: <strong>{d.customer.fullName}</strong></span>}
                    {bat !== undefined && bat !== null && <span>Pin: <strong>{bat}%</strong></span>}
                    {rssi !== undefined && rssi !== null && <span>Wi-Fi: <strong>{rssi} dBm</strong></span>}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 space-y-3">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <Activity className="w-4 h-4 text-[#0E6BA8]" />
          <span>Thiết bị cảnh báo pin yếu / mất kết nối ({issueDevices.length})</span>
        </h3>
        {issueDevices.length === 0 ? (
          <p className="text-xs text-slate-500">Chưa ghi nhận thiết bị nào báo lỗi mạch hoặc pin yếu (&le; 20%).</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {issueDevices.map((d) => {
              const bat = d.batteryLevel ?? d.telemetry?.batteryLevel;
              const rawSt = String(d.status || '').toUpperCase();
              const healthBadge = getHealthBadge(d);
              return (
                <div key={d.deviceId || d.id} className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/50 dark:bg-amber-950/30 p-3.5 text-xs space-y-1.5">
                  <div className="flex items-center justify-between font-bold text-slate-900 dark:text-white">
                    <span>{d.deviceId || d.buttonCode}</span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={checkingCloudId === String(d.id || d.deviceId)}
                        onClick={() => void handleCheckCloudSignal(d)}
                        className="rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2 py-0.5 text-[11px] font-semibold text-[#0E6BA8] hover:bg-slate-50 cursor-pointer"
                      >
                        {checkingCloudId === String(d.id || d.deviceId) ? 'Đang kiểm tra...' : 'Kiểm tra tín hiệu'}
                      </button>
                      <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-300">
                        <ShieldAlert className="w-3.5 h-3.5" />
                        {DEVICE_STATUS_VI[rawSt] || 'Cần kiểm tra'}
                      </span>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-slate-600 dark:text-zinc-400">
                    <span className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold ${healthBadge.cls}`}>
                      {healthBadge.label}
                    </span>
                    {bat !== undefined && bat !== null && (
                      <span className="inline-flex items-center gap-1">
                        <BatteryWarning className="w-3.5 h-3.5 text-amber-600" />
                        Pin: {bat}%
                      </span>
                    )}
                    {d.isOnline === false && (
                      <span className="inline-flex items-center gap-1 text-rose-600">
                        <WifiOff className="w-3.5 h-3.5" />
                        Mất kết nối
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
