import React, { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Bluetooth, Cpu, Grid3x3, RotateCcw, Wrench } from 'lucide-react';
import { api } from '../../services/api';
import { normalizeDevice } from '../../services/device-connection';
import { connectBleForKeymap, syncBleKeymap } from '../../services/device-keymap';
import { KeymapConfiguratorPanel } from '../../components/devices/KeymapConfiguratorPanel';
import { OledHardwarePreview, type PreviewKeySlot } from '../../components/devices/OledHardwarePreview';
import { HardwareDiagnosticsPage } from './HardwareDiagnosticsPage';
import { getSocket } from '../../services/socket';
import { toast } from '../../context/ToastContext';

export const CustomerKeymapPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get('tab');
  const activeTab: 'keymap' | 'diagnostics' =
    rawTab === 'diagnostics' ? 'diagnostics' : 'keymap';
  const [devices, setDevices] = useState<any[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [selectedDevice, setSelectedDevice] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const [reloading, setReloading] = useState(false);
  const [bleBusy, setBleBusy] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState<Date | null>(null);
  const [lastBleSyncedAt, setLastBleSyncedAt] = useState<Date | null>(null);
  const [draftState, setDraftState] = useState<{
    slots: PreviewKeySlot[];
    stores: Array<{ id: string; name: string }>;
    selectedStoreId: string;
    selectedKey?: number;
    isDirty: boolean;
  }>({ slots: [], stores: [], selectedStoreId: '', selectedKey: 1, isDirty: false });

  const loadDevices = useCallback(async () => {
    let hasCached = false;
    try {
      const rawCache = sessionStorage.getItem('sob_customer_devices_v1');
      if (rawCache) {
        const parsed = JSON.parse(rawCache);
        if (Array.isArray(parsed) && parsed.length > 0) {
          hasCached = true;
          setDevices(parsed);
          const paramId = searchParams.get('deviceId') || '';
          const target =
            parsed.find((d: any) => String(d.deviceId || d.id) === paramId) || parsed[0] || null;
          if (target) {
            const tid = String(target.deviceId || target.id);
            setSelectedId((prev) => prev || tid);
            setSelectedDevice((prev: any) => prev || target);
          }
          setLoading(false);
        }
      }
    } catch {}

    if (!hasCached) setLoading(true);
    try {
      const res = await api.get('/devices', { params: { limit: 50 } });
      const raw = Array.isArray(res.data?.data)
        ? res.data.data
        : Array.isArray(res.data?.data?.items)
          ? res.data.data.items
          : [];
      const list = raw.map(normalizeDevice);
      setDevices(list);
      try {
        sessionStorage.setItem('sob_customer_devices_v1', JSON.stringify(list));
      } catch {}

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
      if (!hasCached) toast.error('Không thể tải danh sách nút bấm.');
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
      const cachedDetail = sessionStorage.getItem(`sob_customer_device_v1:${id}`);
      if (cachedDetail) {
        const parsed = JSON.parse(cachedDetail);
        if (parsed && typeof parsed === 'object') setSelectedDevice(parsed);
      }
    } catch {}
    try {
      const res = await api.get(`/devices/${encodeURIComponent(id)}`);
      const raw = res.data?.data ?? res.data;
      const normalized = normalizeDevice(raw);
      setSelectedDevice(normalized);
      try {
        sessionStorage.setItem(`sob_customer_device_v1:${id}`, JSON.stringify(normalized));
      } catch {}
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

  // Tự động đồng bộ khi Mobile hoặc mạch (phím B/C) vừa cập nhật cấu hình
  useEffect(() => {
    const socket = getSocket();
    if (!socket || !selectedId) return;
    const onConfigured = (payload: any) => {
      const target = String(payload?.deviceId || payload?.id || '');
      if (target && target !== selectedId) return;
      if (!draftState.isDirty) {
        void loadSelectedDetail(selectedId);
      }
    };
    socket.on('device:configured', onConfigured);
    return () => {
      socket.off('device:configured', onConfigured);
    };
  }, [selectedId, draftState.isDirty, loadSelectedDetail]);

  const handleSelectDevice = (id: string) => {
    setSelectedId(id);
    const next = new URLSearchParams(searchParams);
    next.set('deviceId', id);
    setSearchParams(next, { replace: true });
  };

  const handleSwitchTab = (tab: 'keymap' | 'diagnostics') => {
    const next = new URLSearchParams(searchParams);
    next.set('tab', tab);
    setSearchParams(next, { replace: true });
  };

  const handleReloadConfig = async () => {
    setReloading(true);
    try {
      await loadDevices();
      if (selectedId) {
        await loadSelectedDetail(selectedId);
      }
      toast.success('Đã nạp lại cấu hình từ máy chủ!');
    } finally {
      setReloading(false);
    }
  };

  const handleSyncBleFff6 = async () => {
    setBleBusy(true);
    let server: any = null;
    try {
      const conn = await connectBleForKeymap(navigator);
      server = conn.server;
      await syncBleKeymap(server, 'SYNC');
      setLastBleSyncedAt(new Date());
      toast.success('Đã gửi lệnh đồng bộ cấu hình xuống nút qua Bluetooth!');
    } catch (err: any) {
      toast.error(err?.message || 'Không thể đồng bộ qua Bluetooth. Hãy giữ phím A 5 giây trên nút trước.');
    } finally {
      try {
        server?.disconnect?.();
      } catch {}
      setBleBusy(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto space-y-3">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold text-[#0E6BA8] mb-1">
            {activeTab === 'keymap' ? (
              <Grid3x3 className="w-3.5 h-3.5" />
            ) : (
              <Wrench className="w-3.5 h-3.5" />
            )}
            <span>Thiết bị IoT của bạn</span>
          </div>
          <h1 className="text-xl font-bold text-slate-900">Cấu hình &amp; Kiểm tra nút bấm</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Thiết lập 9 phím đặt hàng (Mặc định / Cá nhân hóa) và kiểm tra phần cứng qua Bluetooth.
          </p>
        </div>

        <div className="inline-flex flex-wrap rounded-xl bg-slate-200/75 p-1 text-xs">
          <button
            type="button"
            onClick={() => handleSwitchTab('keymap')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg font-semibold transition-all cursor-pointer ${
              activeTab === 'keymap'
                ? 'bg-white text-[#0E6BA8] shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Grid3x3 className="w-3.5 h-3.5" />
            <span>Cấu hình &amp; Xem trước OLED</span>
          </button>
          <button
            type="button"
            onClick={() => handleSwitchTab('diagnostics')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg font-semibold transition-all cursor-pointer ${
              activeTab === 'diagnostics'
                ? 'bg-white text-[#0E6BA8] shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Wrench className="w-3.5 h-3.5" />
            <span>Kiểm tra phần cứng</span>
          </button>
        </div>
      </div>

      {activeTab === 'diagnostics' ? (
        <HardwareDiagnosticsPage />
      ) : (
        <>
          {/* Device selector + quick hardware actions bar */}
          {devices.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-slate-200/90 bg-white px-3.5 py-2.5 shadow-sm">
              <div className="flex flex-wrap items-center gap-2">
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
                      className={`inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
                        active
                          ? 'bg-[#0E6BA8] text-white shadow-sm shadow-[#0E6BA8]/25'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200/70'
                      }`}
                    >
                      <span
                        className={`w-2 h-2 rounded-full ${
                          active ? 'bg-emerald-300' : 'bg-slate-400'
                        }`}
                      />
                      <span>
                        {d.customName || d.buttonName || did} ({did})
                      </span>
                    </button>
                  );
                })}
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={reloading}
                  onClick={() => void handleReloadConfig()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 hover:border-slate-300 disabled:opacity-50 cursor-pointer"
                >
                  <RotateCcw className={`w-3.5 h-3.5 ${reloading ? 'animate-spin' : ''}`} />
                  <span>{reloading ? 'Đang nạp...' : 'Nạp lại cấu hình'}</span>
                </button>
                <button
                  type="button"
                  disabled={bleBusy || !selectedDevice}
                  onClick={() => void handleSyncBleFff6()}
                  title="Giữ phím A 5 giây trên nút rồi bấm để đồng bộ ngay qua Bluetooth"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#0E6BA8] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0B5586] disabled:opacity-50 cursor-pointer shadow-sm shadow-[#0E6BA8]/25"
                >
                  <Bluetooth className="w-3.5 h-3.5" />
                  <span>{bleBusy ? 'Đang đồng bộ...' : 'Đồng bộ xuống nút'}</span>
                </button>
              </div>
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
            <div className="space-y-3">
              <KeymapConfiguratorPanel
                device={selectedDevice}
                reloading={reloading}
                onReload={handleReloadConfig}
                onDraftChange={setDraftState}
                onSaved={async () => {
                  setLastSavedAt(new Date());
                  await loadSelectedDetail(selectedId);
                }}
              />
              <OledHardwarePreview
                device={selectedDevice}
                slots={
                  draftState.slots.length > 0
                    ? draftState.slots
                    : Array.isArray(selectedDevice?.keymaps)
                      ? selectedDevice.keymaps.map((km: any) => ({
                          keyNum: Number(km?.keyCode ?? km?.key ?? 1),
                          storeId: String(km?.storeId ?? ''),
                          storeName: String(km?.storeName ?? km?.store?.name ?? ''),
                          productId: String(km?.productId ?? ''),
                          productName: String(km?.label ?? km?.product?.name ?? ''),
                          price: Number(km?.product?.price ?? 0),
                          qty: Number(km?.quantity ?? km?.qty ?? 1),
                          enabled: km?.enabled !== false,
                        }))
                      : []
                }
                stores={draftState.stores}
                activeStoreId={draftState.selectedStoreId || String(selectedDevice?.activeStoreId || '')}
                selectedKey={draftState.selectedKey}
                isDirty={draftState.isDirty}
                lastSavedAt={lastSavedAt}
                lastBleSyncedAt={lastBleSyncedAt}
                bleBusy={bleBusy}
                onSyncBle={handleSyncBleFff6}
              />
            </div>
          )}
        </>
      )}
    </div>
  );
};
