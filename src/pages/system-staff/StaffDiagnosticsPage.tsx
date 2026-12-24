import React, { useCallback, useEffect, useState } from 'react';
import { Activity, BatteryWarning, Bluetooth, RefreshCw, ShieldAlert, WifiOff } from 'lucide-react';
import { api } from '../../services/api';
import { connectBleForKeymap, pingBleHealth, sendBleCloudUrl, syncBleKeymap } from '../../services/device-keymap';
import { toast } from '../../context/ToastContext';

export const StaffDiagnosticsPage: React.FC = () => {
  const [devices, setDevices] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [bleUrl, setBleUrl] = useState('http://10.1.151.23:3000');
  const [bleBusy, setBleBusy] = useState(false);
  const [bleInfo, setBleInfo] = useState<string | null>(null);
  const [healthResult, setHealthResult] = useState<Record<string, string> | null>(null);
  const [checkingCloudId, setCheckingCloudId] = useState<string | null>(null);

  const loadDiagnostics = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get('/devices', { params: { limit: 100 } });
      const rows = Array.isArray(res.data?.data) ? res.data.data : [];
      setDevices(rows);
    } catch {
      setDevices([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDiagnostics();
  }, [loadDiagnostics]);

  const activeDevices = devices.filter((d) => {
    const st = String(d.status || '').toUpperCase();
    return st === 'ACTIVE' || Boolean(d.customerId || d.customer?.customerId);
  });

  const issueDevices = devices.filter((d) => {
    const bat = Number(d.batteryLevel ?? d.telemetry?.batteryLevel ?? 100);
    const offline = d.isOnline === false || String(d.connectionStatus || '').toUpperCase() === 'OFFLINE';
    const fault = String(d.healthStatus || '').toUpperCase() === 'FAULT' || String(d.status || '').toUpperCase() === 'ERROR';
    return (Number.isFinite(bat) && bat <= 20) || offline || fault;
  });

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
              const isOff = d.isOnline === false || String(d.connectionStatus || '').toUpperCase() === 'OFFLINE';
              return (
                <div key={`active-${d.deviceId || d.id}`} className="rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/40 dark:bg-emerald-950/20 p-3.5 text-xs space-y-1.5">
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
                      <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${isOff ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'}`}>
                        {isOff ? 'Chờ kết nối' : 'Đang hoạt động'}
                      </span>
                    </div>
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
              const statusVi: Record<string, string> = {
                ACTIVE: 'Đang hoạt động',
                ONLINE: 'Đang kết nối',
                OFFLINE: 'Mất kết nối',
                FAULT: 'Lỗi mạch',
                ERROR: 'Có sự cố',
                MAINTENANCE: 'Đang bảo trì',
                DISABLED: 'Tạm khóa',
                IN_WAREHOUSE: 'Trong kho trống',
                ALLOCATED_TO_STORE: 'Đã cấp cửa hàng',
              };
              return (
                <div key={d.deviceId || d.id} className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/50 dark:bg-amber-950/30 p-3.5 text-xs space-y-1">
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
                      {statusVi[rawSt] || 'Cần kiểm tra'}
                    </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 text-slate-600 dark:text-zinc-400">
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
