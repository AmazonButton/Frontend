import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Battery,
  CheckCircle2,
  Cpu,
  Lock,
  MapPin,
  Package,
  Radio,
  RefreshCw,
  ShoppingCart,
  Store,
  Wifi,
  AlertTriangle,
  Bluetooth,
  Info,
  Hand,
  Grid3x3,
} from 'lucide-react';
import { api } from '../../services/api';
import { KeymapConfiguratorPanel } from '../../components/devices/KeymapConfiguratorPanel';
import { normalizeDevice } from '../../services/device-connection';
import {
  KEYPAD_GUIDE_ITEMS,
  connectBleForKeymap,
  isProductOutOfStock,
  normalizeKeymapProduct,
  normalizeStoreLink,
  sendBleCloudUrl,
  syncBleKeymap,
} from '../../services/device-keymap';
import { createDeviceTelemetry, deviceRuntime, LIVE_HARDWARE_SIGNAL_EVENTS, normalizeHardwareSignalPayload } from '../../services/device-runtime';
import { getApiRetryUntil } from '../../services/request-backoff';
import { rentalsService } from '../../services/rentals.service';
import { useAuth } from '../../context/AuthContext';
import { toast } from '../../context/ToastContext';
import { getSocket, subscribeToCustomer } from '../../services/socket';

const formatVnd = (amount: number) =>
  new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND', maximumFractionDigits: 0 }).format(Number(amount) || 0);

const rssiQualityLabel = (rssi: number | null) => {
  if (rssi === null || !Number.isFinite(rssi)) return 'Chưa có tín hiệu';
  if (rssi >= -60) return `Mạnh (${rssi} dBm)`;
  if (rssi >= -75) return `Ổn định (${rssi} dBm)`;
  return `Yếu (${rssi} dBm)`;
};

export const CustomerDeviceDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();

  const [device, setDevice] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [checkingPing, setCheckingPing] = useState(false);
  const [lastPingMessage, setLastPingMessage] = useState<string | null>(null);
  const [showKeymapEditor, setShowKeymapEditor] = useState(true);
  const deviceTelemetry = useRef(createDeviceTelemetry());
  const [deviceNow, setDeviceNow] = useState(Date.now);

  useEffect(() => {
    const timer = window.setInterval(() => setDeviceNow(Date.now()), 5000);
    return () => window.clearInterval(timer);
  }, []);

  const [showSimulateConfirm, setShowSimulateConfirm] = useState(false);
  const [simulatingOrder, setSimulatingOrder] = useState(false);
  const [showReturnConfirm, setShowReturnConfirm] = useState(false);
  const [submittingReturn, setSubmittingReturn] = useState(false);
  const [bleCloudUrl, setBleCloudUrl] = useState('http://10.1.151.23:3000');
  const [bleBusy, setBleBusy] = useState(false);
  const [bleStatusMsg, setBleStatusMsg] = useState<string | null>(null);

  const handleSendBleCloudUrl = async () => {
    setBleBusy(true);
    setBleStatusMsg(null);
    let server: any = null;
    try {
      const conn = await connectBleForKeymap(navigator);
      server = conn.server;
      const sentUrl = await sendBleCloudUrl(server, bleCloudUrl);
      setBleStatusMsg(`Đã gửi URL:${sentUrl} qua BLE FFF2 thành công.`);
      toast.success(`Đã đẩy Cloud URL (${sentUrl}) xuống nút qua BLE FFF2`);
    } catch (err: any) {
      const msg = err?.message || 'Không thể gửi Cloud URL qua BLE FFF2.';
      setBleStatusMsg(msg);
      toast.error(msg);
    } finally {
      try { server?.disconnect?.(); } catch {}
      setBleBusy(false);
    }
  };

  const handleSyncBleFff6 = async () => {
    setBleBusy(true);
    setBleStatusMsg(null);
    let server: any = null;
    try {
      const conn = await connectBleForKeymap(navigator);
      server = conn.server;
      await syncBleKeymap(server, 'SYNC');
      setBleStatusMsg('Đã gửi lệnh đồng bộ keymap FFF6. OLED sẽ cập nhật theo cấu hình mới.');
      toast.success('Đã đồng bộ cấu hình phím 1..9 qua BLE FFF6');
    } catch (err: any) {
      const msg = err?.message || 'Không thể đồng bộ BLE FFF6. Vui lòng dùng Chrome/Edge có bật Bluetooth.';
      setBleStatusMsg(msg);
      toast.error(msg);
    } finally {
      try { server?.disconnect?.(); } catch {}
      setBleBusy(false);
    }
  };

  const loadDevice = useCallback(async (isPing = false) => {
    if (!id) return;
    if (isPing) setCheckingPing(true);
    else setLoading(prev => prev && !device);
    setError('');
    try {
      const res = await api.get(`/devices/${encodeURIComponent(id)}`);
      const raw = res.data?.data ?? res.data;
      const normalized = normalizeDevice(raw);
      const merged = deviceTelemetry.current.merge([normalized])[0];
      setDevice(merged);
      if (isPing) {
        const b = merged.batteryLevel ?? merged.telemetry?.batteryLevel ?? null;
        const r = merged.telemetry?.wifiRssi ?? merged.wifiRSSI ?? merged.rssi ?? null;
        const msg = `Đã đồng bộ telemetry lúc ${new Date().toLocaleTimeString('vi-VN')}: Pin ${b !== null ? `${b}%` : '—'}, Wi-Fi ${rssiQualityLabel(r)}.`;
        setLastPingMessage(msg);
        toast.success('Kiểm tra kết nối phần cứng thành công (chưa tạo đơn hàng).');
      }
    } catch (err: any) {
      const status = err?.response?.status;
      const msg =
        status === 404
          ? 'Không tìm thấy thiết bị này hoặc thiết bị đã được gỡ khỏi hệ thống.'
          : status === 403
          ? 'Bạn không có quyền truy cập thiết bị này.'
          : err?.response?.data?.message || 'Không tải được thông tin thiết bị.';
      setError(msg);
      if (isPing) toast.error(msg);
    } finally {
      setLoading(false);
      setCheckingPing(false);
    }
  }, [id]);

  useEffect(() => {
    void loadDevice(false);
  }, [loadDevice]);

  useEffect(() => {
    if (!user?.customerProfileId) return;
    subscribeToCustomer(user.customerProfileId);
    const socket = getSocket();
    const matchesCurrentDevice = (payload: any) => {
      const targetId = payload?.deviceId || payload?.device?.deviceId || payload?.id;
      return !targetId || String(targetId) === String(id);
    };
    const onLiveSignal = (payload: any) => {
      if (!matchesCurrentDevice(payload)) return;
      deviceTelemetry.current.record(normalizeHardwareSignalPayload({ ...payload, deviceId: payload?.deviceId || id }));
      setDevice((previous: any) => (previous ? deviceTelemetry.current.merge([previous])[0] : previous));
    };
    const onDeviceEvent = (payload: any) => {
      if (matchesCurrentDevice(payload)) {
        void loadDevice(false);
      }
    };
    const refreshEvents = [
      'connect',
      'DEVICE_PROVISIONED',
      'DEVICE_UPDATED',
      'device:online',
      'device:offline',
      'device:wifi_changed',
      'device:product_changed',
      'device:configured',
      'device:deleted',
      'DEVICE_FACTORY_RESET',
    ] as const;

    LIVE_HARDWARE_SIGNAL_EVENTS.forEach(event => socket.on(event, onLiveSignal));
    refreshEvents.forEach(event => socket.on(event, onDeviceEvent));

    const pollInterval = window.setInterval(() => {
      if (document.visibilityState === 'visible' && !getApiRetryUntil()) {
        void loadDevice(false);
      }
    }, 10000);

    return () => {
      window.clearInterval(pollInterval);
      LIVE_HARDWARE_SIGNAL_EVENTS.forEach(event => socket.off(event, onLiveSignal));
      refreshEvents.forEach(event => socket.off(event, onDeviceEvent));
    };
  }, [user?.customerProfileId, id, loadDevice]);

  const handleRequestButtonReturn = async () => {
    if (!device || submittingReturn) return;
    setSubmittingReturn(true);
    try {
      const targetDeviceIdentifier = String(device.deviceId || id || device.buttonId || device.id || '').trim();
      if (!targetDeviceIdentifier) {
        toast.error('Không xác định được mã thiết bị để gửi yêu cầu trả nút.');
        return;
      }

      let res: any;
      try {
        res = await rentalsService.requestDeviceReturn(targetDeviceIdentifier);
      } catch (err: any) {
        // Fallback if an edge node has not yet rolled out /devices/:id/return-requests
        if (err?.response?.status !== 404) {
          throw err;
        }
        let targetButtonId = String(device.buttonId || device.id || '').trim();
        let targetRentalId = String(device.rentalId || device.rental?.rentalId || '').trim();
        if (!targetRentalId || !targetButtonId) {
          const myRentals = await rentalsService.getMyRentals();
          const devCode = String(device.deviceId || id || '').trim();
          const btnCode = String(device.buttonCode || '').trim();
          const matchedContract = myRentals.find((contract: any) =>
            Array.isArray(contract.buttons) &&
            contract.buttons.some(
              (btn: any) =>
                (targetButtonId && String(btn.buttonId || btn.id) === targetButtonId) ||
                (devCode && String(btn.deviceId || '') === devCode) ||
                (btnCode && String(btn.buttonCode || '') === btnCode)
            )
          );
          if (matchedContract) {
            targetRentalId = String(matchedContract.rentalId || matchedContract.id || '');
            const matchedBtn = matchedContract.buttons?.find(
              (btn: any) =>
                (targetButtonId && String(btn.buttonId || btn.id) === targetButtonId) ||
                (devCode && String(btn.deviceId || '') === devCode) ||
                (btnCode && String(btn.buttonCode || '') === btnCode)
            );
            if (!targetButtonId && matchedBtn) {
              targetButtonId = String(matchedBtn.buttonId || matchedBtn.id || '');
            }
          }
        }
        if (!targetRentalId || !targetButtonId) {
          throw err;
        }
        res = await rentalsService.requestReturn(targetRentalId, targetButtonId);
      }

      toast.success(res?.message || 'Đã gửi yêu cầu trả nút! Nhân viên sẽ tiếp nhận tại mục Nhận nút trả.');
      setShowReturnConfirm(false);
      await loadDevice(false);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err?.message || 'Không thể gửi yêu cầu trả nút lúc này.');
    } finally {
      setSubmittingReturn(false);
    }
  };

  const handleConfirmRealOrderPress = async () => {
    if (!id) return;
    setSimulatingOrder(true);
    try {
      const res = await api.post(
        `/devices/${encodeURIComponent(id)}/simulate-press`,
        {},
        {
          headers: {
            'Idempotency-Key': `sim-${id}-${Date.now()}`,
          },
        }
      );
      if (res.data?.success) {
        toast.success('Đã gửi lệnh đặt đơn thành công! Bạn có thể theo dõi tại Đơn hàng của tôi.');
        setShowSimulateConfirm(false);
        navigate('/customer/orders');
      } else {
        throw new Error(res.data?.message || 'Không thể đặt đơn từ nút bấm.');
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err?.message || 'Không thể đặt đơn thử trên thiết bị.');
    } finally {
      setSimulatingOrder(false);
    }
  };

  if (loading && !device) {
    return (
      <div className="max-w-4xl mx-auto px-4 sm:px-6 py-10">
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          Đang tải thông số phần cứng & cấu hình nút bấm...
        </div>
      </div>
    );
  }

  if (error && !device) {
    return (
      <div className="max-w-3xl mx-auto px-4 sm:px-6 py-10 space-y-4">
        <Link
          to="/customer/home"
          className="inline-flex items-center gap-2 text-xs font-semibold text-[#0E6BA8] hover:underline"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Quay lại Nút của tôi</span>
        </Link>
        <div className="rounded-2xl border border-rose-200 bg-rose-50/70 p-6 space-y-2">
          <div className="flex items-center gap-2 text-rose-700 font-semibold text-sm">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>Không thể mở chi tiết thiết bị</span>
          </div>
          <p className="text-xs text-rose-600">{error}</p>
        </div>
      </div>
    );
  }

  const runtime = device ? deviceRuntime(device, deviceNow) : null;
  const battery = device?.batteryLevel ?? device?.telemetry?.batteryLevel ?? null;
  const rssi = device?.telemetry?.wifiRssi ?? device?.wifiRSSI ?? device?.rssi ?? null;
  const unitPrice = Number(device?.product?.price || device?.deployedTemplate?.productPrice || 0);
  const qty = Number(
    device?.products?.[0]?.quantity ??
    device?.configuration?.defaultQuantity ??
    device?.defaultQuantity ??
    1,
  );

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="space-y-1">
          <Link
            to="/customer/home"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0E6BA8] hover:underline"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Quay lại Nút của tôi</span>
          </Link>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 flex items-center gap-2.5">
            <Cpu className="w-6 h-6 text-[#0E6BA8]" />
            <span>{device?.customName || device?.deviceName || device?.buttonCode || `Thiết bị #${id}`}</span>
          </h1>
          <p className="text-xs text-slate-500">
            Mã phần cứng: <span className="font-mono font-semibold text-slate-700">{device?.buttonCode || device?.serialNumber || device?.deviceId}</span>
            {device?.macAddress ? ` · MAC ${device.macAddress}` : ''}
          </p>
        </div>

        {/* Separated Hardware Check vs Real Simulate Order */}
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={checkingPing}
            onClick={() => void loadDevice(true)}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-2xs disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#0E6BA8] ${checkingPing ? 'animate-spin' : ''}`} />
            <span>{checkingPing ? 'Đang kiểm tra...' : 'Kiểm tra kết nối thiết bị'}</span>
          </button>

          <button
            type="button"
            disabled={!runtime?.canOrder}
            onClick={() => setShowSimulateConfirm(true)}
            className="inline-flex items-center gap-2 rounded-xl bg-[#0E6BA8] hover:bg-[#0B5586] px-4 py-2 text-xs font-semibold text-white shadow-xs disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <ShoppingCart className="w-3.5 h-3.5" />
            <span>Đặt đơn thử ngay</span>
          </button>
        </div>
      </div>

      {lastPingMessage && (
        <div className="flex items-center gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/80 px-4 py-3 text-xs text-emerald-800">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
          <div>
            <span className="font-semibold">{lastPingMessage}</span>
            <span className="block text-[11px] text-emerald-700 mt-0.5">
              Đây là kiểm tra telemetry trực tiếp, không tạo đơn hàng mới.
            </span>
          </div>
        </div>
      )}

      {device?.customerChildLock && (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-3 text-xs text-amber-900">
          <Lock className="w-4 h-4 shrink-0 text-amber-600 mt-0.5" />
          <div>
            <p className="font-semibold">Đang bật Khóa trẻ em (Child Lock)</p>
            <p className="text-[11px] text-amber-800 mt-0.5">
              Nút vật lý tạm thời không tự động phát sinh đơn khi trẻ nhỏ bấm nhầm. Bạn có thể tắt trong mục Cấu hình ở Trang chủ.
            </p>
          </div>
        </div>
      )}

      {/* Telemetry & Product Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {/* Hardware Telemetry */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4 shadow-2xs">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Radio className="w-4 h-4 text-[#0E6BA8]" />
              <span>Thông số & Telemetry phần cứng</span>
            </h2>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                runtime?.canOrder
                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                  : 'bg-amber-50 text-amber-700 border border-amber-200'
              }`}
            >
              {device?.status || 'UNKNOWN'}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="rounded-xl bg-slate-50 border border-slate-100 p-3">
              <div className="flex items-center gap-1.5 text-slate-500">
                <Battery className="w-3.5 h-3.5" />
                <span>Mức pin hiện tại</span>
              </div>
              <p className="mt-1 text-base font-bold text-slate-900 tabular-nums">
                {battery !== null ? `${battery}%` : 'Chưa báo cáo'}
              </p>
            </div>
            <div className="rounded-xl bg-slate-50 border border-slate-100 p-3">
              <div className="flex items-center gap-1.5 text-slate-500">
                <Wifi className="w-3.5 h-3.5" />
                <span>Cường độ Wi-Fi</span>
              </div>
              <p className="mt-1 text-sm font-bold text-slate-900 tabular-nums">{rssiQualityLabel(rssi)}</p>
            </div>
          </div>

          <dl className="divide-y divide-slate-100 text-xs">
            <div className="flex justify-between py-2">
              <dt className="text-slate-500">Mạng Wi-Fi đã cấu hình</dt>
              <dd className="font-semibold text-slate-800">{device?.wifiSsid || 'Chưa cấu hình / BLE'}</dd>
            </div>
            <div className="flex justify-between py-2">
              <dt className="text-slate-500">Phiên bản Firmware</dt>
              <dd className="font-mono font-semibold text-slate-800">{device?.firmwareVersion || 'v1.0.0'}</dd>
            </div>
            <div className="flex justify-between py-2">
              <dt className="text-slate-500">Đồng bộ lần cuối</dt>
              <dd className="font-medium text-slate-700">
                {device?.lastSeenAt ? new Date(device.lastSeenAt).toLocaleString('vi-VN') : 'Chưa ghi nhận'}
              </dd>
            </div>
          </dl>
        </div>

        {/* Assigned Product & Store */}
        <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4 shadow-2xs">
          <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <Package className="w-4 h-4 text-[#0E6BA8]" />
            <span>Sản phẩm & Cửa hàng đang gán</span>
          </h2>

          <div className="rounded-xl border border-slate-100 bg-slate-50 p-4 space-y-2 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500">Sản phẩm đặt nhanh</span>
              <span className="font-bold text-slate-900 flex items-center gap-1.5">
                <span>{device?.product?.name || device?.deployedTemplate?.productName || 'Chưa gán sản phẩm'}</span>
                {device?.product && isProductOutOfStock(device.product) && (
                  <span className="inline-flex items-center rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700">
                    Hết hàng
                  </span>
                )}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-500">Số lượng mỗi lần nhấn</span>
              <span className="font-semibold text-slate-800">
                {qty} {device?.product?.unit || 'đơn vị'}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-500">Ước tính mỗi đơn</span>
              <span className="font-bold text-[#0E6BA8] tabular-nums">
                {unitPrice > 0 ? formatVnd(unitPrice * qty) : 'Theo giá niêm yết'}
              </span>
            </div>
          </div>

          <div className="space-y-2 text-xs text-slate-600">
            <div className="flex items-start gap-2">
              <Store className="w-3.5 h-3.5 text-slate-400 mt-0.5 shrink-0" />
              <span>Cửa hàng phục vụ: <strong>{device?.store?.name || 'Chưa liên kết cửa hàng'}</strong></span>
            </div>
            <div className="flex items-start gap-2">
              <MapPin className="w-3.5 h-3.5 text-slate-400 mt-0.5 shrink-0" />
              <span>Địa chỉ giao hàng: {device?.deliveryAddress || device?.address?.addressDetail || device?.address?.fullAddress || 'Sử dụng địa chỉ mặc định trong hồ sơ'}</span>
            </div>
          </div>

          <div className="pt-2 flex flex-wrap items-center gap-2">
            <Link
              to="/customer/orders"
              className="rounded-lg border border-[#0E6BA8]/30 bg-[#0E6BA8]/5 px-3 py-1.5 text-xs font-semibold text-[#0E6BA8] hover:bg-[#0E6BA8]/10"
            >
              Xem lịch sử đơn hàng
            </Link>
            {String(device?.inventoryState || '').toUpperCase() === 'RETURN_IN_TRANSIT' ? (
              <Link
                to="/customer/rentals?tab=MY_RENTALS"
                className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-100"
              >
                Đã gửi yêu cầu trả nút · Chờ nhân viên thu hồi
              </Link>
            ) : (
              <button
                type="button"
                onClick={() => setShowReturnConfirm(true)}
                className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-100 cursor-pointer"
              >
                Gửi yêu cầu trả nút
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Keypad Keymap, Stock Status & BLE FFF2/FFF6 Sync */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4 shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <Bluetooth className="w-4 h-4 text-[#0E6BA8]" />
            <span>Đồng bộ BLE (FFF2 / FFF6) &amp; Tồn kho phím 1..9</span>
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowKeymapEditor((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0E6BA8] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0B5586] cursor-pointer"
            >
              <Grid3x3 className="w-3.5 h-3.5" />
              <span>{showKeymapEditor ? 'Đóng cấu hình 9 phím' : 'Cấu hình 9 phím (Mặc định / Cá nhân hóa)'}</span>
            </button>
          </div>
        </div>

        {showKeymapEditor && (
          <KeymapConfiguratorPanel
            device={device}
            onSaved={async () => {
              await loadDevice(false);
            }}
            onClose={() => setShowKeymapEditor(false)}
          />
        )}

        {!showKeymapEditor && (() => {
          const rawKeymaps = Array.isArray(device?.keymaps) ? device.keymaps : [];
          const storeLinks = Array.isArray(device?.storeLinks)
            ? device.storeLinks.map(normalizeStoreLink)
            : [];
          const keymapProducts = rawKeymaps.length > 0
            ? rawKeymaps.map((km: any, idx: number) => ({
                ...normalizeKeymapProduct(
                  {
                    productId: km.productId,
                    name: km.label || km.productName || 'Sản phẩm',
                    keyNumber: km.keyCode ?? km.key ?? idx + 1,
                    status: km.enabled === false ? 'INACTIVE' : 'ACTIVE',
                  },
                  idx,
                ),
                storeName: km.storeName || device?.activeStore?.name || device?.storeName,
                quantity: km.quantity ?? 1,
              }))
            : storeLinks.length > 0
              ? storeLinks.flatMap((s: any) => s.products.map((p: any) => ({ ...p, storeName: s.storeName })))
              : Array.isArray(device?.products)
                ? device.products.map((p: any, idx: number) => normalizeKeymapProduct(p, idx))
                : [];
          if (keymapProducts.length === 0) return null;
          return (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
              {keymapProducts.slice(0, 9).map((item: any, idx: number) => (
                <div
                  key={`${item.productId || idx}-${idx}`}
                  className={`rounded-xl border p-3 flex items-start justify-between gap-2 ${
                    item.isOutOfStock
                      ? 'border-rose-200 bg-rose-50/70'
                      : 'border-slate-200 bg-slate-50/70'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="font-bold text-slate-900 truncate">
                      Phím {item.keyNumber || idx + 1}: {item.name}
                    </p>
                    {item.storeName && (
                      <p className="text-[11px] text-slate-500 truncate">{item.storeName}</p>
                    )}
                    {item.stock !== null && (
                      <p className="text-[11px] text-slate-600 mt-0.5">Tồn kho: {item.stock}</p>
                    )}
                  </div>
                  {item.isOutOfStock && (
                    <span className="shrink-0 rounded-full bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white">
                      Hết hàng
                    </span>
                  )}
                </div>
              ))}
            </div>
          );
        })()}

        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={bleCloudUrl}
              onChange={(e) => setBleCloudUrl(e.target.value)}
              placeholder="http://10.1.151.23:3000"
              className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-mono text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#0E6BA8]/30"
            />
            <button
              type="button"
              disabled={bleBusy}
              onClick={() => void handleSendBleCloudUrl()}
              className="rounded-lg border border-[#0E6BA8] bg-white px-3.5 py-2 text-xs font-semibold text-[#0E6BA8] hover:bg-sky-50 disabled:opacity-50 cursor-pointer"
            >
              Đẩy Cloud URL (FFF2)
            </button>
            <button
              type="button"
              disabled={bleBusy}
              onClick={() => void handleSyncBleFff6()}
              className="rounded-lg bg-[#0E6BA8] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#0B5586] disabled:opacity-50 cursor-pointer"
            >
              Đồng bộ Keymap (FFF6)
            </button>
          </div>
          {bleStatusMsg && (
            <p className="text-[11px] font-medium text-slate-700">{bleStatusMsg}</p>
          )}
          <p className="text-[11px] text-slate-500">
            Sau khi đổi cửa hàng liên kết hoặc phím 1..9 trên Web, bấm <strong>Đồng bộ Keymap (FFF6)</strong> qua Bluetooth hoặc đợi nút tự đồng bộ <code>GET /api/v1/iot/config</code> để màn hình OLED cập nhật ngay.
          </p>
        </div>
      </div>

      {/* Keypad 4x4 & OLED Gesture Guide */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-3 shadow-2xs">
        <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
          <Hand className="w-4 h-4 text-[#0E6BA8]" />
          <span>Hướng dẫn thao tác phím cứng (ESP32-S3 + OLED + Keypad 4×4)</span>
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
          {KEYPAD_GUIDE_ITEMS.map((item) => {
            const boxStyle =
              item.tone === 'sky'
                ? 'bg-sky-50/70 border-sky-100 text-sky-900'
                : item.tone === 'emerald'
                  ? 'bg-emerald-50/70 border-emerald-100 text-emerald-900'
                  : item.tone === 'amber'
                    ? 'bg-amber-50/70 border-amber-100 text-amber-900'
                    : item.tone === 'rose'
                      ? 'bg-rose-50/70 border-rose-100 text-rose-900'
                      : 'bg-slate-50 border-slate-200/70 text-slate-900';
            return (
              <div key={item.keyLabel} className={`rounded-xl border p-3.5 space-y-1 ${boxStyle}`}>
                <p className="font-bold">
                  <span className="inline-block rounded bg-white/80 px-1.5 py-0.5 font-mono text-[11px] mr-1.5 border border-current/15">
                    {item.keyLabel}
                  </span>
                  {item.title}
                </p>
                <p className="opacity-85 leading-relaxed">{item.description}</p>
              </div>
            );
          })}
        </div>
        <div className="flex items-center gap-2 text-[11px] text-slate-500 pt-1">
          <Info className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          <span>Khi bấm phím 1..9 mà sản phẩm hết hàng hoặc nút bị khóa, thiết bị sẽ nháy LED Đỏ và báo trên màn hình OLED.</span>
        </div>
      </div>

      {/* Confirm Real Order Modal */}
      {showSimulateConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            onClick={() => !simulatingOrder && setShowSimulateConfirm(false)}
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs"
          />
          <div className="relative z-10 w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-600">
                <ShoppingCart className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900">Xác nhận tạo đơn hàng thử ngay?</h3>
                <p className="mt-1 text-xs leading-5 text-slate-600">
                  Thao tác này sẽ gửi <strong>1 đơn hàng thật</strong> tới cửa hàng{' '}
                  <strong>{device?.store?.name || 'đang liên kết'}</strong> cho sản phẩm{' '}
                  <strong>{device?.product?.name || device?.deployedTemplate?.productName || 'mặc định'}</strong> ({qty} sản phẩm).
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={simulatingOrder}
                onClick={() => setShowSimulateConfirm(false)}
                className="rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={simulatingOrder}
                onClick={() => void handleConfirmRealOrderPress()}
                className="rounded-lg bg-[#0E6BA8] hover:bg-[#0B5586] px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
              >
                {simulatingOrder ? 'Đang gửi lệnh...' : 'Xác nhận đặt đơn'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Button Return Request Modal */}
      {showReturnConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            onClick={() => !submittingReturn && setShowReturnConfirm(false)}
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs"
          />
          <div role="dialog" aria-modal="true" aria-label="Xác nhận gửi yêu cầu trả nút" className="relative z-10 w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
                <RefreshCw className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900">Xác nhận gửi yêu cầu trả nút?</h3>
                <p className="mt-1 text-xs leading-5 text-slate-600">
                  Yêu cầu trả nút <strong>{device?.deviceId || id}</strong> sẽ được gửi ngay sang bộ phận <strong>Nhận nút trả</strong>. Nhân viên sẽ đến thu hồi nút, kiểm tra tình trạng hư hỏng và hoàn cọc tiền mặt trực tiếp theo tỷ lệ nguyên vẹn.
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={submittingReturn}
                onClick={() => setShowReturnConfirm(false)}
                className="rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={submittingReturn}
                onClick={() => void handleRequestButtonReturn()}
                className="rounded-lg bg-amber-600 hover:bg-amber-700 px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
              >
                {submittingReturn ? 'Đang gửi yêu cầu...' : 'Xác nhận gửi yêu cầu trả nút'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
