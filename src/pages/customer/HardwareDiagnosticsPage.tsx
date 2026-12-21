import React, { useState } from 'react';
import { Bluetooth, Cpu, Monitor, Volume2, Keyboard, CheckCircle2, AlertTriangle } from 'lucide-react';
import {
  BLE_CHAR_DIAGNOSTICS_UUID,
  connectBleForKeymap,
  sendBleDiagnosticsCmd,
} from '../../services/device-keymap';
import { bleService } from '../../services/device-connection';
import { toast } from '../../context/ToastContext';

const KEYPAD_KEYS = [
  '1', '2', '3', 'A',
  '4', '5', '6', 'B',
  '7', '8', '9', 'C',
  '*', '0', '#', 'D',
  'BOOT', 'EXT',
];

export const HardwareDiagnosticsPage: React.FC = () => {
  const [bleBusy, setBleBusy] = useState(false);
  const [bleServer, setBleServer] = useState<any>(null);
  const [deviceInfo, setDeviceInfo] = useState<any>(null);
  const [testedKeys, setTestedKeys] = useState<Record<string, boolean>>({});
  const [diagLog, setDiagLog] = useState<string[]>([]);

  const pushLog = (msg: string) => {
    setDiagLog((prev) => [`[${new Date().toLocaleTimeString('vi-VN')}] ${msg}`, ...prev].slice(0, 20));
  };

  const handleConnectBle = async () => {
    setBleBusy(true);
    try {
      const conn = await connectBleForKeymap(navigator);
      setBleServer(conn.server);
      setDeviceInfo(conn.info);
      pushLog(`Đã kết nối BLE ${conn.info?.deviceId || 'SOB'} (Firmware ${conn.info?.firmware || '—'})`);
      try {
        const service = await bleService(conn.server);
        const diagChar = await service.getCharacteristic(BLE_CHAR_DIAGNOSTICS_UUID);
        await diagChar.startNotifications();
        diagChar.addEventListener('characteristicvaluechanged', (ev: any) => {
          const text = new TextDecoder().decode(ev?.target?.value).trim();
          if (!text) return;
          pushLog(`FFF5 Notify: ${text}`);
          const upper = text.toUpperCase();
          KEYPAD_KEYS.forEach((k) => {
            if (upper === k || upper === `KEY:${k}` || upper.includes(`KEY_${k}`)) {
              setTestedKeys((prev) => ({ ...prev, [k]: true }));
            }
          });
        });
      } catch {
        // Device may not expose notify on FFF5 in older firmware
      }
      toast.success('Đã kết nối BLE sẵn sàng kiểm tra phần cứng FFF5');
    } catch (err: any) {
      const msg = err?.message || 'Không thể kết nối Bluetooth. Vui lòng dùng Chrome hoặc Edge có bật Bluetooth.';
      pushLog(`Lỗi BLE: ${msg}`);
      toast.error(msg);
    } finally {
      setBleBusy(false);
    }
  };

  const handleRunTest = async (cmd: string, label: string) => {
    if (!bleServer?.connected) {
      toast.warning('Vui lòng kết nối BLE với nút bấm trước (giữ phím A 5 giây trên nút).');
      return;
    }
    setBleBusy(true);
    try {
      const res = await sendBleDiagnosticsCmd(bleServer, cmd);
      pushLog(`Gửi ${label} (${cmd}) qua FFF5 -> ${res || 'OK'}`);
      toast.success(`Đã gửi lệnh ${label} qua BLE FFF5`);
    } catch (err: any) {
      const msg = err?.message || `Không thể gửi lệnh ${label} qua FFF5.`;
      pushLog(`Lỗi ${label}: ${msg}`);
      toast.error(msg);
    } finally {
      setBleBusy(false);
    }
  };

  const testedCount = Object.values(testedKeys).filter(Boolean).length;

  return (
    <div className="max-w-5xl mx-auto space-y-5">
      <div className="rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Cpu className="w-5 h-5 text-[#0E6BA8]" />
              <span>Kiểm tra phần cứng (18 phím · OLED · Buzzer qua BLE FFF5)</span>
            </h1>
            <p className="text-xs text-slate-500 mt-1">
              Mở trên Chrome hoặc Edge có bật Bluetooth. Giữ phím <strong>A</strong> 5 giây để bật BLE, hoặc giữ <strong>D</strong> 3 giây trên nút để vào chế độ test 18 phím cứng (giữ <strong>*</strong> 3 giây để thoát).
            </p>
          </div>
          <button
            type="button"
            disabled={bleBusy}
            onClick={() => void handleConnectBle()}
            className="inline-flex items-center gap-2 rounded-xl bg-[#0E6BA8] hover:bg-[#0B5586] px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 cursor-pointer shrink-0"
          >
            <Bluetooth className="w-4 h-4" />
            <span>{bleServer?.connected ? `Đã kết nối (${deviceInfo?.deviceId || 'BLE'})` : 'Kết nối BLE (FFF5)'}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <button
            type="button"
            disabled={bleBusy}
            onClick={() => void handleRunTest('TEST_OLED', 'Test màn hình OLED/LCD')}
            className="flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-sky-50 px-4 py-3 text-xs font-semibold text-slate-800 cursor-pointer"
          >
            <Monitor className="w-4 h-4 text-[#0E6BA8]" />
            <span>Test màn hình OLED / LCD</span>
          </button>
          <button
            type="button"
            disabled={bleBusy}
            onClick={() => void handleRunTest('TEST_BUZZER', 'Test loa Buzzer')}
            className="flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-sky-50 px-4 py-3 text-xs font-semibold text-slate-800 cursor-pointer"
          >
            <Volume2 className="w-4 h-4 text-[#0E6BA8]" />
            <span>Test loa Buzzer</span>
          </button>
          <button
            type="button"
            disabled={bleBusy}
            onClick={() => {
              setTestedKeys({});
              void handleRunTest('TEST_KEYPAD', 'Chế độ test 18 phím');
            }}
            className="flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-sky-50 px-4 py-3 text-xs font-semibold text-slate-800 cursor-pointer"
          >
            <Keyboard className="w-4 h-4 text-[#0E6BA8]" />
            <span>Bắt đầu test 18 phím ({testedCount}/18)</span>
          </button>
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">
            Trạng thái 18 phím cứng ({testedCount}/18 đã nhận tín hiệu)
          </h2>
          <button
            type="button"
            onClick={() => setTestedKeys({})}
            className="text-xs font-semibold text-[#0E6BA8] hover:underline cursor-pointer"
          >
            Đặt lại bảng phím
          </button>
        </div>
        <div className="grid grid-cols-4 gap-2.5">
          {KEYPAD_KEYS.map((key) => {
            const passed = Boolean(testedKeys[key]);
            const isWide = key === 'BOOT' || key === 'EXT';
            return (
              <button
                key={key}
                type="button"
                onClick={() => setTestedKeys((prev) => ({ ...prev, [key]: !prev[key] }))}
                className={`${isWide ? 'col-span-2' : ''} rounded-xl border px-3 py-3 text-center text-xs font-bold transition-colors cursor-pointer ${
                  passed
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <div className="flex items-center justify-center gap-1">
                  {passed && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />}
                  <span>{key}</span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 space-y-2">
        <h3 className="text-xs font-bold text-slate-700 dark:text-zinc-300 uppercase tracking-wider">
          Nhật ký kiểm tra BLE (FFF5)
        </h3>
        {diagLog.length === 0 ? (
          <p className="text-xs text-slate-500 flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />
            <span>Chưa có tín hiệu. Kết nối BLE hoặc giữ phím D 3 giây trên nút để kiểm tra.</span>
          </p>
        ) : (
          <div className="rounded-xl bg-slate-950 text-slate-100 p-3 font-mono text-[11px] space-y-1 max-h-48 overflow-y-auto">
            {diagLog.map((line, i) => (
              <div key={i}>{line}</div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
