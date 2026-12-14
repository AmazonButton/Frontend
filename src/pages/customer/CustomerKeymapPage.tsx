import React, { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Bluetooth, Cpu, Grid3x3, RefreshCw } from 'lucide-react';
import { api } from '../../services/api';
import { normalizeDevice } from '../../services/device-connection';
import { connectBleForKeymap, syncBleKeymap } from '../../services/device-keymap';
import { KeymapConfiguratorPanel } from '../../components/devices/KeymapConfiguratorPanel';
import { toast } from '../../context/ToastContext';

export const CustomerKeymapPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const [devices, setDevices] = useState<any[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [selectedDevice, setSelectedDevice] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const [bleBusy, setBleBusy] = useState(false);

  const loadDevices = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get('/devices', { params: { limit: 50 } });
      const raw = Array.isArray(res.data?.data)
        ? res.data.data
        : Array.isArray(res.data?.data?.items)
          ? res.data.data.items
          : [];
      const list = raw.map(normalizeDevice);
      setDevices(list);

      const paramId = searchParams.get('deviceId') || '';
      const target =
        list.find((d: any) => String(d.deviceId || d.id) === paramId) || list[0] || null;
      if (target) {
        const tid = String(target.deviceId || target.id);
        setSelectedId(tid);
      } else {
        setSelectedId('');
        setSelectedDevice(null);
      }
    } catch {
      toast.error('Không thể tải danh sách nút bấm.');
    } finally {
      setLoading(false);
    }
  }, [searchParams]);

  const loadSelectedDetail = useCallback(async (id: string) => {
    if (!id) {
      setSelectedDevice(null);
      return;
    }
    try {
      const res = await api.get(`/devices/${encodeURIComponent(id)}`);
      const raw = res.data?.data ?? res.data;
      setSelectedDevice(normalizeDevice(raw));
    } catch {
      // fallback to list item if detail fetch fails
    }
  }, []);

  useEffect(() => {
    void loadDevices();
  }, [loadDevices]);

  useEffect(() => {
    if (selectedId) {
      void loadSelectedDetail(selectedId);
    }
  }, [selectedId, loadSelectedDetail]);

  const handleSelectDevice = (id: string) => {
    setSelectedId(id);
    setSearchParams({ deviceId: id }, { replace: true });
  };

  const handleSyncBleFff6 = async () => {
    setBleBusy(true);
    let server: any = null;
    try {
      const conn = await connectBleForKeymap(navigator);
      server = conn.server;
      await syncBleKeymap(server, 'SYNC');
      toast.success('Đã gửi lệnh đồng bộ Keymap (FFF6) xuống nút qua Bluetooth!');
    } catch (err: any) {
      toast.error(err?.message || 'Không thể đồng bộ BLE. Hãy giữ phím A 5 giây trên nút trước.');
    } finally {
      try {
        server?.disconnect?.();
      } catch {}
      setBleBusy(false);
    }
  };

  return (
    <div className="max-w-6xl mx-auto space-y-5">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold text-[#0E6BA8] mb-1">
            <Grid3x3 className="w-3.5 h-3.5" />
            <span>Tùy chỉnh phím đặt hàng 1–9</span>
          </div>
          <h1 className="text-xl font-bold text-slate-900">Cấu hình 9 phím nút bấm</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Chọn chế độ mặc định chia đều 1, 2, 3... theo cửa hàng hoặc cá nhân hóa riêng từng phím.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadDevices()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Tải lại</span>
          </button>
          <button
            type="button"
            disabled={bleBusy || !selectedDevice}
            onClick={() => void handleSyncBleFff6()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0E6BA8] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0B5586] disabled:opacity-50 cursor-pointer"
          >
            <Bluetooth className="w-3.5 h-3.5" />
            <span>{bleBusy ? 'Đang đồng bộ BLE...' : 'Đồng bộ BLE ngay (FFF6)'}</span>
          </button>
        </div>
      </div>

      {/* Device selector bar */}
      {devices.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white p-3.5">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 mr-1">
            <Cpu className="w-3.5 h-3.5 text-[#0E6BA8]" />
            Nút đang chọn:
          </span>
          {devices.map((d) => {
            const did = String(d.deviceId || d.id);
            const active = did === selectedId;
            return (
              <button
                key={did}
                type="button"
                onClick={() => handleSelectDevice(did)}
                className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
                  active
                    ? 'bg-[#0E6BA8] text-white shadow-2xs'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200/70'
                }`}
              >
                {d.customName || d.buttonName || did} ({did})
              </button>
            );
          })}
        </div>
      )}

      {/* Main Content */}
      {loading ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center text-xs text-slate-500">
          Đang tải danh sách nút bấm...
        </div>
      ) : !selectedDevice ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center space-y-3">
          <p className="text-sm font-bold text-slate-800">Bạn chưa có nút bấm nào</p>
          <p className="text-xs text-slate-500">
            Hãy ghép nối nút bấm hoặc đăng ký thuê nút để bắt đầu cấu hình 9 phím đặt hàng.
          </p>
          <Link
            to="/customer/home"
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0E6BA8] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0B5586]"
          >
            Về trang Nút của tôi
          </Link>
        </div>
      ) : (
        <KeymapConfiguratorPanel
          device={selectedDevice}
          onSaved={async () => {
            await loadSelectedDetail(selectedId);
          }}
        />
      )}
    </div>
  );
};
