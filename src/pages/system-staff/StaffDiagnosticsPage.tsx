import React, { useCallback, useEffect, useState } from 'react';
import { Activity, BatteryWarning, Bluetooth, RefreshCw, ShieldAlert, WifiOff } from 'lucide-react';
import { api } from '../../services/api';
import { connectBleForKeymap, sendBleCloudUrl, syncBleKeymap } from '../../services/device-keymap';
import { toast } from '../../context/ToastContext';

export const StaffDiagnosticsPage: React.FC = () => {
  const [devices, setDevices] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [bleUrl, setBleUrl] = useState('http://10.1.151.23:3000');
  const [bleBusy, setBleBusy] = useState(false);
  const [bleInfo, setBleInfo] = useState<string | null>(null);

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

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Bluetooth className="w-4 h-4 text-[#0E6BA8]" />
              <span>Kiểm tra nhanh mạch ESP32-S3 &amp; BLE (FFF0–FFF6)</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Giữ nút A 5 giây trên bàn phím cứng để bật BLE, sau đó kết nối bằng Chrome/Edge để đọc FFF1, đẩy Cloud URL (FFF2) và đồng bộ FFF6.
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
            {bleBusy ? 'Đang kết nối BLE...' : 'Kết nối BLE · Test FFF2 & FFF6'}
          </button>
        </div>
        {bleInfo && <p className="text-xs font-medium text-slate-700 dark:text-zinc-300">{bleInfo}</p>}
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
              return (
                <div key={d.deviceId || d.id} className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/50 dark:bg-amber-950/30 p-3.5 text-xs space-y-1">
                  <div className="flex items-center justify-between font-bold text-slate-900 dark:text-white">
                    <span>{d.deviceId || d.buttonCode}</span>
                    <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-300">
                      <ShieldAlert className="w-3.5 h-3.5" />
                      {d.status}
                    </span>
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
                        Offline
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
