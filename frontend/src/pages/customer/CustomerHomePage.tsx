import React, { Suspense, useRef, useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { createDeviceTelemetry, deviceRuntime, evaluateDeviceInactivity, LIVE_HARDWARE_SIGNAL_EVENTS, normalizeHardwareSignalPayload } from '../../services/device-runtime';
import { api, apiSessionMarker } from '../../services/api';
import { connectBle, createDevicePageLoader, assertDeviceScope, upsertScopedDevice, normalizeDevice, readDeviceCache, saveDeviceCache, readScopedDevice, saveCustomerDeviceConfig, sendBleWifi, rescanBleWifiNetworks } from '../../services/device-connection';
import { getApiRetryUntil } from '../../services/request-backoff';
import { mergeOrderUpdate, normalizeOrder } from '../../services/order-events';
import { deviceDashboardMetrics } from '../../services/dashboard-metrics';
import { useAuth } from '../../context/AuthContext';
import { toast } from '../../context/ToastContext';
import { useSound } from '../../context/OrderSoundContext';
import { subscribeToCustomer, getSocket } from '../../services/socket';
import { Device, Order, Product } from '../../types';
import { Radio, ShoppingBag, ShoppingCart, Clock, CheckCircle2, AlertCircle, X, ChevronRight, MapPin, Truck, RefreshCw, Battery, Wifi, Zap, Sparkles, Plus, Share2, QrCode, WifiOff, Key, Camera, Hash, Check, Lightbulb, Bluetooth, Sliders, Power, Edit3, Settings, ChevronDown, RotateCcw, Store, Unlink2, Trash2, Volume2, VolumeX, Cpu } from 'lucide-react';
import confetti from 'canvas-confetti';
import { Floating3DCard } from '../../components/3d/Floating3DCard';

const WhiteDeviceAirPodsModal = React.lazy(() => import('../../components/devices/WhiteDeviceAirPodsModal').then(m => ({ default: m.WhiteDeviceAirPodsModal })));
import { OrderSuccessModal } from '../../components/orders/OrderSuccessModal';
import { CustomerStoreSelectorModal, StoreItem } from '../../components/customer/CustomerStoreSelectorModal';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';
import { useProductDiscounts } from '../../hooks/useProductDiscounts';
import { discountedPrice } from '../../services/product-discounts';
import type { DeliveryLocation } from '../../services/delivery-location';
import {
  resolveStoreCoordinates,
  evaluateStoreDistance,
  type StoreDistanceInfo,
} from '../../services/store-distance';


// ─────────────────────────────────────────────
// DeviceCardUI — Apple Home style card
// ─────────────────────────────────────────────
interface DeviceCardUIProps {
  dev: Device;
  productImg: string;
  name: string;
  productDesc?: string;
  priceStr: string | null;
  runtime: ReturnType<typeof deviceRuntime>;
  error?: string;
  battery: number | null;
  rssi: number | null;
  isPressing: boolean;
  simulatingId: string | null;
  onOrder: (id: string) => void;
  onSimulate: (id: string) => void;
  onConfigOpen: (dev: Device) => void;
  onWifiOpen: (dev: Device) => void;
  onUnclaim: (dev: Device) => void;
}

const DeviceCardUI: React.FC<DeviceCardUIProps> = ({
  dev, productImg, name, productDesc, priceStr, runtime, error, battery, rssi,
  isPressing, simulatingId,
  onOrder, onSimulate, onConfigOpen, onWifiOpen, onUnclaim,
}) => {
  const [expanded, setExpanded] = React.useState(false);
  const cfg = dev.configuration;

  return (
    <motion.div
      layout
      whileHover={{ y: -1 }}
      whileTap={{ scale: 0.99 }}
      transition={{ type: 'spring', stiffness: 300, damping: 25 }}
      className={`device-card relative bg-white rounded-xl overflow-hidden shadow-xs border transition-all ${isPressing
          ? 'border-amber-300 shadow-amber-100 shadow-lg ring-2 ring-amber-200'
          : 'border-slate-200/80 hover:shadow-md hover:border-slate-300'
        }`}
      style={{ willChange: 'transform' }}
    >
      {/* Product Image on soft bg-slate-50 */}
      <div className="device-card-media relative h-36 bg-slate-50/70 border-b border-slate-100 flex items-center justify-center overflow-hidden">

        <img
          src={productImg}
          alt={name}
          crossOrigin="anonymous"
          referrerPolicy="no-referrer"
          loading="lazy"
          className="h-full w-full object-contain p-4 mix-blend-multiply transition-transform duration-300 hover:scale-105"
          onError={(e) => { (e.target as HTMLImageElement).src = '/assets/products/vinhhao.png'; }}
        />
        <AnimatePresence>
          {isPressing && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 bg-amber-400/20 flex items-center justify-center backdrop-blur-xs"
            >
              <Radio className="w-8 h-8 text-amber-600 animate-pulse" />
            </motion.div>
          )}
        </AnimatePresence>

        {/* Subtle Gear/Settings Icon in Top Right Corner */}
        <motion.button
          whileTap={{ scale: 0.92 }}
          onClick={(e) => {
            e.stopPropagation();
            setExpanded((v) => !v);
          }}
          aria-expanded={expanded}
          className={`device-settings absolute top-2.5 right-2.5 w-7 h-7 rounded-full flex items-center justify-center shadow-xs border transition-all z-10 cursor-pointer ${expanded
              ? 'bg-sky-50 border-sky-300 text-[#0E6BA8]'
              : 'bg-white/95 backdrop-blur-sm border-slate-200/90 text-slate-400 hover:text-slate-700 hover:border-slate-300'
            }`}
          title={expanded ? 'Đóng cài đặt' : 'Cài đặt thiết bị'}
        >
          <Settings className="w-3.5 h-3.5" />
        </motion.button>
      </div>

      {/* Info & Primary Action */}
      <div className="device-card-info p-4 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-slate-900 tracking-tight">{name}</h3>
            <p className="text-xs text-slate-500 mt-0.5 truncate">
              {productDesc || cfg?.product?.name || 'Nút bấm thông minh 1 chạm'}
            </p>
            {dev.customerChildLock && (
              <span className="inline-flex items-center gap-1 mt-1 text-[10px] font-medium text-amber-700 bg-amber-50 dark:bg-amber-950/40 dark:text-amber-300 px-1.5 py-0.5 rounded border border-amber-200 dark:border-amber-900">
                👶 Đang bật khóa trẻ em
              </span>
            )}
          </div>
          <div className="inline-flex items-center gap-2 shrink-0 rounded-full bg-slate-100/90 border border-slate-200/70 px-2.5 py-1">
            <span
              className={`w-2 h-2 rounded-full ${dev.customerChildLock
                  ? 'bg-amber-400'
                  : dev.status === 'DISABLED'
                    ? 'bg-rose-400'
                    : runtime.running
                      ? 'bg-emerald-500'
                      : 'bg-slate-400'
                }`}
              title={runtime.hint || runtime.label}
            />
            <span className="device-state text-[11px] font-semibold text-slate-600">{runtime.label}</span>
            <span className="text-[11px] font-semibold text-slate-600 tabular-nums border-l border-slate-200 pl-2"><Battery className="inline h-3.5 w-3.5 mr-0.5 text-emerald-600" />{battery == null ? '—' : `${battery}%`}</span>
          </div>
        </div>

        {runtime.hint && <p className="text-[11px] leading-4 text-slate-500">{runtime.hint}</p>}
        {error && <p role="alert" className="text-xs leading-5 text-amber-700">{error}</p>}

        {/* Price summary display (web orders are placed on /shop; button triggers physical orders) */}
        <div className="w-full py-2.5 px-3.5 rounded-xl bg-gradient-to-r from-sky-50/75 to-slate-50 border border-sky-200/60 text-slate-700 text-xs font-medium flex items-center justify-between gap-2">
          <span className="text-slate-500">Ước tính mỗi lần bấm</span>
          <span className="font-bold text-[#0E6BA8] tabular-nums">
            {priceStr || 'Chưa gán sản phẩm'}
          </span>
        </div>

        {/* Expandable Settings Drawer */}
        <AnimatePresence initial={false}>
          {expanded && (
            <motion.div
              key="drawer"
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ type: "spring", bounce: 0, duration: 0.3 }}
              className="overflow-hidden"
            >
              <div className="pt-3 border-t border-slate-100 space-y-2.5">
                {/* Gesture guide as crisp tinted pills */}
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="px-2.5 py-0.5 rounded-full border border-sky-200/80 bg-sky-50/80 text-[10px] text-[#0E6BA8] font-semibold">
                    1 chạm: Đặt đơn
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full border border-rose-200/80 bg-rose-50/70 text-[10px] text-rose-700 font-semibold">
                    2 chạm: Hủy đơn
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full border border-emerald-200/80 bg-emerald-50/70 text-[10px] text-emerald-700 font-semibold">
                    Giữ 5s: Wi-Fi
                  </span>
                </div>

                {/* Even 3-column action row */}
                <div className="grid grid-cols-3 gap-2 pt-0.5">
                  <motion.button
                    whileTap={{ scale: 0.96 }}
                    type="button"
                    onClick={() => onConfigOpen(dev)}
                    className="px-2.5 py-2 rounded-xl border border-[#0E6BA8] bg-[#0E6BA8] hover:bg-[#0B5585] text-white text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer shadow-xs"
                  >
                    <Sliders className="w-3.5 h-3.5 shrink-0" />
                    <span>Cấu hình</span>
                  </motion.button>
                  <motion.button
                    whileTap={{ scale: 0.96 }}
                    type="button"
                    onClick={() => onWifiOpen(dev)}
                    className="px-2.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 hover:border-[#0E6BA8]/50 hover:text-[#0E6BA8] text-slate-700 text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer shadow-2xs group"
                  >
                    <Wifi className="w-3.5 h-3.5 text-slate-400 group-hover:text-[#0E6BA8] transition-colors shrink-0" />
                    <span>Wi-Fi</span>
                  </motion.button>
                  <Link
                    to={`/customer/devices/${dev.deviceId}`}
                    title="Xem chi tiết phần cứng & telemetry"
                    className="px-2.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 hover:border-[#0E6BA8]/50 hover:text-[#0E6BA8] text-slate-700 text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-colors shadow-2xs"
                  >
                    <Cpu className="w-3.5 h-3.5 shrink-0" />
                    <span>Chi tiết</span>
                  </Link>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </motion.div>
  );
};

export const CustomerHomePage: React.FC = () => {
  const { user } = useAuth();
  return <CustomerHomeWorkspace key={`${user?.id}:${user?.customerProfileId}`} />;
};
const CustomerHomeWorkspace: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { playOrderChime, playCancelChime, isSoundEnabled, toggleSound } = useSound();
  const [devices, setDevices] = useState<Device[]>(() => { try { return readDeviceCache(sessionStorage, user); } catch { return []; } });
  const [orders, setOrders] = useState<Order[]>(() => { try { const raw = typeof window !== 'undefined' ? window.sessionStorage?.getItem('sob_cached_cust_orders') : null; if (raw) { const p = JSON.parse(raw); if (Array.isArray(p) && p.length > 0) return p; } } catch { } return []; });
  const [orderListReady, setOrderListReady] = useState(orders.length > 0);
  const [ordersLoading, setOrdersLoading] = useState(orders.length === 0);
  const [loading, setLoading] = useState(devices.length === 0);
  const [showAirPodsModal, setShowAirPodsModal] = useState(false);

  // Store Selector Modal (GPS Radius & Store Code)
  const [showStoreModal, setShowStoreModal] = useState(false);
  const [selectedStore, setSelectedStore] = useState<StoreItem | null>(() => {
    try {
      const cached = localStorage.getItem('smart_order_customer_store');
      if (cached) return JSON.parse(cached);
    } catch { }
    return null;
  });
  const [customerLocation, setCustomerLocation] = useState<DeliveryLocation | null>(null);
  const [customerAddresses, setCustomerAddresses] = useState<any[]>([]);
  const [selectedStoreDistance, setSelectedStoreDistance] = useState<StoreDistanceInfo | null>(null);

  // Load customer default address GPS
  useEffect(() => {
    let active = true;
    const fetchDefaultAddress = () => {
      api.get('/customer-addresses')
        .then(async (res) => {
          const list = res.data?.data ?? res.data ?? [];
          if (active && Array.isArray(list)) {
            setCustomerAddresses(list);
          }
          if (active && Array.isArray(list) && list.length > 0) {
            const def = list.find((a: any) => a.isDefault || a.is_default) || list[0];
            let lat = Number(def.latitude ?? def.lat);
            let lng = Number(def.longitude ?? def.lng);
            if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) {
              const text = def.addressDetail || def.fullAddress || [def.streetAddress, def.ward, def.district, def.city].filter(Boolean).join(', ') || '';
              const resolved = await resolveStoreCoordinates({ address: text });
              if (resolved) {
                lat = resolved.lat;
                lng = resolved.lng;
              }
            }
            if (Number.isFinite(lat) && Number.isFinite(lng) && (lat !== 0 || lng !== 0)) {
              setCustomerLocation({ lat, lng });
            }
          }
        })
        .catch(() => { });
    };

    fetchDefaultAddress();
    window.addEventListener('sob_default_address_changed', fetchDefaultAddress);
    window.addEventListener('storage', fetchDefaultAddress);
    window.addEventListener('focus', fetchDefaultAddress);
    return () => {
      active = false;
      window.removeEventListener('sob_default_address_changed', fetchDefaultAddress);
      window.removeEventListener('storage', fetchDefaultAddress);
      window.removeEventListener('focus', fetchDefaultAddress);
    };
  }, []);

  // Compute selectedStore distance
  useEffect(() => {
    if (!customerLocation || !selectedStore) {
      setSelectedStoreDistance(null);
      return;
    }
    let active = true;
    resolveStoreCoordinates(selectedStore).then((coords) => {
      if (active) {
        setSelectedStoreDistance(evaluateStoreDistance(customerLocation, coords));
      }
    });
    return () => { active = false; };
  }, [customerLocation, selectedStore]);

  // Device Onboarding (Code / QR) Modal state
  const [showAddModal, setShowAddModal] = useState(false);
  const [addStep, setAddStep] = useState(1);
  const [addTab, setAddTab] = useState<'CODE' | 'QR_SCAN'>('CODE');
  const [deviceCodeInput, setDeviceCodeInput] = useState('');
  const [customDeviceName, setCustomDeviceName] = useState('');
  const [foundDevice, setFoundDevice] = useState<any | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [addQrInput, setAddQrInput] = useState('');
  const [addSubmitting, setAddSubmitting] = useState(false);

  // Customer Dashboard KPI & Detailed Analytics (Item 12.1)
  const [customerDashboard, setCustomerDashboard] = useState<any | null>(null);
  const [analyticsOpen, setAnalyticsOpen] = useState(false);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  const [analyticsDetail, setAnalyticsDetail] = useState<{
    orders?: any;
    devices?: any;
    rentals?: any;
  } | null>(null);

  useEffect(() => {
    if (!user) return;
    let active = true;
    api
      .get('/customers/me/dashboard')
      .then((res) => {
        if (active && res.data?.data) setCustomerDashboard(res.data.data);
        else if (active && res.data && res.data.ordersSummary) setCustomerDashboard(res.data);
      })
      .catch(() => { });
    return () => {
      active = false;
    };
  }, [user?.id]);

  const handleToggleDetailedAnalytics = async () => {
    const next = !analyticsOpen;
    setAnalyticsOpen(next);
    if (next && !analyticsDetail) {
      setAnalyticsLoading(true);
      try {
        const [oRes, dRes, rRes] = await Promise.allSettled([
          api.get('/customers/me/analytics/orders'),
          api.get('/customers/me/analytics/devices'),
          api.get('/customers/me/analytics/rentals'),
        ]);
        setAnalyticsDetail({
          orders: oRes.status === 'fulfilled' ? (oRes.value.data?.data ?? oRes.value.data) : null,
          devices: dRes.status === 'fulfilled' ? (dRes.value.data?.data ?? dRes.value.data) : null,
          rentals: rRes.status === 'fulfilled' ? (rRes.value.data?.data ?? rRes.value.data) : null,
        });
      } finally {
        setAnalyticsLoading(false);
      }
    }
  };

  // Device Transfer & Change Wi-Fi Modals
  const [transferringDevice, setTransferringDevice] = useState<Device | null>(null);
  const [transferResult, setTransferResult] = useState<any | null>(null);
  const [changeWifiDevice, setChangeWifiDevice] = useState<Device | null>(null);
  const [showWifiWebModal, setShowWifiWebModal] = useState<boolean>(false);
  const [wifiSsidInput, setWifiSsidInput] = useState('Home_WiFi_2.4G');
  const [wifiPasswordInput, setWifiPasswordInput] = useState('');
  const [showWifiPassword, setShowWifiPassword] = useState(false);
  const [wifiUpdating, setWifiUpdating] = useState(false);
  const [wifiSuccessMsg, setWifiSuccessMsg] = useState<string | null>(null);
  const [wifiErrorMsg, setWifiErrorMsg] = useState<string | null>(null);
  const [wifiPanelTab, setWifiPanelTab] = useState<'BLE' | 'USB' | 'SELECT'>('BLE');
  const [connectedBleDevice, setConnectedBleDevice] = useState<any>(null);
  const [bleWifiNetworks, setBleWifiNetworks] = useState<string[]>([]);
  const [isRescanningWifi, setIsRescanningWifi] = useState(false);
  const [bleGattServer, setBleGattServer] = useState<any>(null);
  const [isBleScanning, setIsBleScanning] = useState(false);
  const [wifiSelectedDevId, setWifiSelectedDevId] = useState<string>('');
  const [wifiCodeInput, setWifiCodeInput] = useState<string>('');
  const [wifiLookupLoading, setWifiLookupLoading] = useState<boolean>(false);
  const [wifiLookupError, setWifiLookupError] = useState<string | null>(null);
  const [wifiLookupFoundDev, setWifiLookupFoundDev] = useState<any | null>(null);

  // Active Cancel Countdown & Success Modal state
  const [activeCancelOrder, setActiveCancelOrder] = useState<Order | null>(null);
  const [activeSuccessOrder, setActiveSuccessOrder] = useState<Order | null>(null);
  const [showSuccessModal, setShowSuccessModal] = useState<boolean>(false);
  const [secondsRemaining, setSecondsRemaining] = useState<number>(0);

  // Realtime button press & alerts state
  const [isPressing, setIsPressing] = useState<boolean>(false);
  const [pressingDeviceId, setPressingDeviceId] = useState<string | null>(null);
  const [cancelToast, setCancelToast] = useState<string | null>(null);
  const [throttledNotice, setThrottledNotice] = useState<string | null>(null);

  // Customer Self-Config Modal state
  const [configModalDevice, setConfigModalDevice] = useState<Device | null>(null);
  const [configCustomName, setConfigCustomName] = useState('');
  const [configStoreId, setConfigStoreId] = useState('');
  const [configAddressId, setConfigAddressId] = useState('');
  const [configProductId, setConfigProductId] = useState('');
  const [configQuantity, setConfigQuantity] = useState(1);
  const [configStatus, setConfigStatus] = useState<'ACTIVE' | 'DISABLED'>('ACTIVE');
  const [configChildLock, setConfigChildLock] = useState<boolean>(false);
  const [configLoading, setConfigLoading] = useState(false);
  const [configSuccessMsg, setConfigSuccessMsg] = useState<string | null>(null);
  const [configError, setConfigError] = useState<string | null>(null);
  const [availableProducts, setAvailableProducts] = useState<Product[]>([]);
  const [availableStores, setAvailableStores] = useState<any[]>([]);
  const { discounts, now: discountNow } = useProductDiscounts([
    ...devices.map(device => device.configuration?.productId || device.productId || device.configuration?.product?.id || device.product?.id || ''),
    ...availableProducts.map(product => product.id),
  ]);
  const [unclaimingDevice, setUnclaimingDevice] = useState<Device | null>(null);
  const [unclaimLoading, setUnclaimLoading] = useState(false);

  // Lock background body scroll whenever any inline modal is open
  const isAnyInlineModalOpen = Boolean(
    configModalDevice ||
    changeWifiDevice ||
    showWifiWebModal ||
    transferringDevice ||
    unclaimingDevice ||
    showAddModal
  );
  useBodyScrollLock(isAnyInlineModalOpen);

  const [homeDevicesReady, setHomeDevicesReady] = useState(devices.length > 0);
  const [homeDataError, setHomeDataError] = useState('');
  const deviceLoader = useRef(createDevicePageLoader());
  const deviceRevision = useRef(0);
  const deviceTelemetry = useRef(createDeviceTelemetry());
  const [deviceNow, setDeviceNow] = useState(Date.now);
  useEffect(() => { const timer = window.setInterval(() => setDeviceNow(Date.now()), 5000); return () => window.clearInterval(timer); }, []);
  const dataFailures = useRef(new Set<string>());
  const productsLoaded = useRef(false);
  useEffect(() => { deviceLoader.current = createDevicePageLoader(); return () => deviceLoader.current.dispose(); }, []);
  const fetchData = async (isPolling = false) => {
    const loader = deviceLoader.current; const scope = apiSessionMarker(); const revision = deviceRevision.current;
    const valid = () => loader.valid() && apiSessionMarker() === scope;
    const report = (key: string, failed: boolean) => { if (!valid()) return; if (failed) dataFailures.current.add(key); else dataFailures.current.delete(key); setHomeDataError(dataFailures.current.size ? 'Chưa cập nhật đủ dữ liệu. Các mục đã tải vẫn được giữ lại.' : ''); };
    const jobs = [async () => {
      try { const res = await api.get('/devices'); if (!res.data?.success || !Array.isArray(res.data.data)) throw new Error('Invalid devices'); if (!valid() || revision !== deviceRevision.current) return; const rows = deviceTelemetry.current.merge<Device>(res.data.data.map((raw: any) => assertDeviceScope(raw, user))); setDevices(rows); setHomeDevicesReady(true); try { saveDeviceCache(sessionStorage, user, rows); } catch { } report('devices', false); }
      catch { report('devices', true); } finally { if (valid()) setLoading(false); }
    }, async () => {
      try {
        const ordRes = await api.get('/orders'); if (!ordRes.data?.success || !Array.isArray(ordRes.data.data)) throw new Error('Invalid orders'); if (!valid()) return;
        const fetchedOrders: Order[] = ordRes.data.data.map(normalizeOrder);
        setOrderListReady(true); setOrders(fetchedOrders); try { if (typeof window !== 'undefined' && window.sessionStorage) window.sessionStorage.setItem('sob_cached_cust_orders', JSON.stringify(fetchedOrders)); } catch { }

        // Check activeCancelOrder: if status is no longer PENDING (e.g. accepted by store/shipper), clear immediately!
        setActiveCancelOrder((current) => {
          if (!current) return null;
          const fresh = fetchedOrders.find(
            (o) => o.id === current.id || o.orderNumber === current.orderNumber
          );
          if (!fresh || fresh.status !== 'PENDING') {
            setSecondsRemaining(0);
            return null;
          }
          return fresh;
        });

        // Also update activeSuccessOrder status if modal is open
        setActiveSuccessOrder((current) => {
          if (!current) return null;
          const fresh = fetchedOrders.find(
            (o) => o.id === current.id || o.orderNumber === current.orderNumber
          );
          if (fresh) {
            return mergeOrderUpdate(current, fresh);
          }
          return current;
        });
        report('orders', false);
      } catch { report('orders', true); } finally { if (valid()) setOrdersLoading(false); }
    }];
    if (!productsLoaded.current || !isPolling) jobs.push(async () => {
      try { const res = await api.get('/products'); if (!res.data?.success || !Array.isArray(res.data.data)) throw new Error('Invalid products'); if (!valid()) return; setAvailableProducts(res.data.data); productsLoaded.current = true; report('products', false); }
      catch { report('products', true); }
    });
    return loader.run(jobs);
  };

  const customerDeviceMetrics = { ...deviceDashboardMetrics(devices), active: devices.filter(device => deviceRuntime(device, deviceNow).running).length };
  const customerId = user?.customerProfileId || (user as any)?.customerProfile?.id;

  useEffect(() => {
    deviceTelemetry.current.seed(devices);
    fetchData();

    if (customerId) {
      subscribeToCustomer(customerId);
    }
    if (user?.id && user.id !== customerId) {
      subscribeToCustomer(user.id);
    }

    const socket = getSocket();

    const handleOrderCreated = (data: any) => {
      const hardwareDeviceId = data?.order?.deviceId || data?.deviceId;
      const fromHardware = Boolean(
        data?.source === 'IOT_BUTTON' ||
        data?.order?.orderSource === 'IOT_BUTTON' ||
        data?.order?.source === 'IOT_BUTTON' ||
        data?.battery !== undefined ||
        data?.batteryLevel !== undefined
      );
      if (hardwareDeviceId && fromHardware) {
        handleDeviceHeartbeat({ ...data, deviceId: hardwareDeviceId });
      }
      // 1. Phát âm thanh chuông Ting Ting thông báo
      playOrderChime(true);

      // Keep visual feedback active on the button card for 2.5s
      setIsPressing(true);
      if (data.order?.deviceId || data.deviceId) {
        setPressingDeviceId(data.order?.deviceId || data.deviceId);
      }
      setTimeout(() => {
        setIsPressing(false);
        setPressingDeviceId(null);
      }, 2500);

      fetchData();

      if (data.order) {
        setActiveSuccessOrder(normalizeOrder(data.order));
        setActiveCancelOrder(normalizeOrder(data.order));
        setShowSuccessModal(true);
        setSecondsRemaining(data.cancelWindowSeconds || 120);
      }
    };

    const handleOrderUpdated = (data?: any) => {
      fetchData();

      const updatedOrder = data?.order || data;
      if (updatedOrder && updatedOrder.status && updatedOrder.status !== 'PENDING') {
        setActiveCancelOrder((current) => {
          if (!current) return null;
          if (current.id === updatedOrder.id || current.orderNumber === updatedOrder.orderNumber) {
            setSecondsRemaining(0);
            return null; // DISMISS IMMEDIATELY WHEN STORE ACCEPTS!
          }
          return current;
        });

        setActiveSuccessOrder((current) => {
          if (current && (current.id === updatedOrder.id || current.orderNumber === updatedOrder.orderNumber)) {
            return mergeOrderUpdate(current, updatedOrder);
          }
          return current;
        });
      }
    };

    const handleDeviceHeartbeat = (data: any) => {
      deviceTelemetry.current.record(normalizeHardwareSignalPayload(data));
      setDevices(previous => {
        const next = deviceTelemetry.current.merge(previous);
        try { saveDeviceCache(sessionStorage, user, next); } catch { }
        return next;
      });
    };

    const handleButtonPressing = (data: any) => {
      handleDeviceHeartbeat(data);
      setIsPressing(true);
      setPressingDeviceId(data.deviceId);
      setTimeout(() => {
        setIsPressing(false);
        setPressingDeviceId(null);
      }, 2500);
    };

    const handleButtonReleased = (data?: any) => {
      if (data?.deviceId) handleDeviceHeartbeat(data);
      setIsPressing(false);
      setPressingDeviceId(null);
    };

    const handleOrderCancelled = (data: any) => {
      setIsPressing(false);
      setPressingDeviceId(null);
      setActiveCancelOrder(null);
      setShowSuccessModal(false);
      playCancelChime();
      setCancelToast(`Đơn hàng #${data.order?.orderNumber || ''} đã được HỦY THÀNH CÔNG qua nút bấm ESP32!`);
      fetchData();
      setTimeout(() => setCancelToast(null), 7000);
    };

    const handleOrderThrottled = (data: any) => {
      setIsPressing(false);
      setPressingDeviceId(null);
      setThrottledNotice(data.message || 'Đơn hàng gần đây đang được xử lý, tránh bấm lặp lại trong 30 giây.');
      setTimeout(() => setThrottledNotice(null), 6000);
    };

    const handleDeviceClaimed = (event?: any) => {
      deviceRevision.current++;
      const raw = event?.detail?.device;
      if (raw) { try { const saved = assertDeviceScope(raw, user); setDevices(previous => { const next = upsertScopedDevice(previous, saved, user); try { saveDeviceCache(sessionStorage, user, next); } catch { } return next; }); setHomeDevicesReady(true); } catch { } }
      void fetchData();
    };
    const handleSocketReconnect = () => {
      if (document.visibilityState === 'visible' && !getApiRetryUntil()) void fetchData(true);
    };
    window.addEventListener('sob_device_claimed_success', handleDeviceClaimed);

    socket.on('connect', handleSocketReconnect);
    socket.on('ORDER_CREATED', handleOrderCreated);
    socket.on('ORDER_STATUS_CHANGED', handleOrderUpdated);
    socket.on('ORDER_CONFIRMED', handleOrderUpdated);
    socket.on('ORDER_DELIVERED', handleOrderUpdated);
    socket.on('ORDER_PAYMENT_CONFIRMED', handleOrderUpdated);
    socket.on('ORDER_PAYMENT_METHOD_CHANGED', handleOrderUpdated);
    socket.on('ORDER_PAYMENT_CHANGED', handleOrderUpdated);
    socket.on('ORDER_REFUNDED', handleOrderUpdated);
    socket.on('order:status_changed', handleOrderUpdated);
    socket.on('order:updated', handleOrderUpdated);
    socket.on('ORDER_CANCELLED', handleOrderCancelled);
    LIVE_HARDWARE_SIGNAL_EVENTS.forEach(event => {
      if (event !== 'BUTTON_PRESSING' && event !== 'BUTTON_RELEASED') {
        socket.on(event, handleDeviceHeartbeat);
      }
    });
    socket.on('BUTTON_PRESSING', handleButtonPressing);
    socket.on('BUTTON_RELEASED', handleButtonReleased);
    socket.on('ORDER_DUPLICATE_THROTTLED', handleOrderThrottled);
    socket.on('device:online', handleDeviceClaimed);
    socket.on('device:offline', handleDeviceClaimed);
    socket.on('device:claimed', handleDeviceClaimed);
    socket.on('DEVICE_UPDATED', handleDeviceClaimed);
    socket.on('device:wifi_changed', handleDeviceClaimed);
    socket.on('DEVICE_PROVISIONED', handleDeviceClaimed);
    socket.on('device:product_changed', handleDeviceClaimed);
    socket.on('device:configured', handleDeviceClaimed);
    socket.on('device:deleted', handleDeviceClaimed);

    // Background polling ensures real-time parity even if WebSocket drops
    const pollInterval = setInterval(() => {
      if (document.visibilityState === 'visible' && !getApiRetryUntil()) void fetchData(true);
    }, 15000);

    return () => {
      clearInterval(pollInterval);
      window.removeEventListener('sob_device_claimed_success', handleDeviceClaimed);
      socket.off('connect', handleSocketReconnect);
      socket.off('ORDER_CREATED', handleOrderCreated);
      socket.off('ORDER_STATUS_CHANGED', handleOrderUpdated);
      socket.off('ORDER_CONFIRMED', handleOrderUpdated);
      socket.off('ORDER_DELIVERED', handleOrderUpdated);
      socket.off('ORDER_PAYMENT_CONFIRMED', handleOrderUpdated);
      socket.off('ORDER_PAYMENT_METHOD_CHANGED', handleOrderUpdated);
      socket.off('ORDER_PAYMENT_CHANGED', handleOrderUpdated);
      socket.off('ORDER_REFUNDED', handleOrderUpdated);
      socket.off('order:status_changed', handleOrderUpdated);
      socket.off('order:updated', handleOrderUpdated);
      socket.off('ORDER_CANCELLED', handleOrderCancelled);
      LIVE_HARDWARE_SIGNAL_EVENTS.forEach(event => {
        if (event !== 'BUTTON_PRESSING' && event !== 'BUTTON_RELEASED') {
          socket.off(event, handleDeviceHeartbeat);
        }
      });
      socket.off('BUTTON_PRESSING', handleButtonPressing);
      socket.off('BUTTON_RELEASED', handleButtonReleased);
      socket.off('ORDER_DUPLICATE_THROTTLED', handleOrderThrottled);
      socket.off('device:online', handleDeviceClaimed);
      socket.off('device:offline', handleDeviceClaimed);
      socket.off('device:claimed', handleDeviceClaimed);
      socket.off('DEVICE_UPDATED', handleDeviceClaimed);
      socket.off('device:wifi_changed', handleDeviceClaimed);
      socket.off('DEVICE_PROVISIONED', handleDeviceClaimed);
      socket.off('device:product_changed', handleDeviceClaimed);
      socket.off('device:configured', handleDeviceClaimed);
      socket.off('device:deleted', handleDeviceClaimed);
    };
  }, [user, customerId]);

  // Cancellation countdown timer
  useEffect(() => {
    if (!activeCancelOrder || secondsRemaining <= 0) return;

    // Check if activeCancelOrder is still PENDING
    const matched = orders.find(
      (o) => o.id === activeCancelOrder.id || o.orderNumber === activeCancelOrder.orderNumber
    );
    if (matched && matched.status !== 'PENDING') {
      setActiveCancelOrder(null);
      setSecondsRemaining(0);
      return;
    }

    const interval = setInterval(() => {
      setSecondsRemaining((prev) => {
        if (prev <= 1) {
          clearInterval(interval);
          setActiveCancelOrder(null);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(interval);
  }, [activeCancelOrder, secondsRemaining, orders]);

  // App-triggered Quick Reorder
  const handleQuickReorder = async (deviceId: string) => {
    const targetDev = devices.find(d => d.deviceId === deviceId);
    const state = deviceRuntime(targetDev);
    if (!state.canOrder) { setDeviceErrors(prev => ({ ...prev, [deviceId]: state.hint })); return; }
    setDeviceErrors(prev => ({ ...prev, [deviceId]: '' }));
    try {
      const defaultAddr = customerAddresses.find((a: any) => a.isDefault || a.is_default) || customerAddresses[0];
      const resolvedAddressId =
        (targetDev as any)?.addressId ||
        (targetDev as any)?.address?.addressId ||
        defaultAddr?.addressId ||
        defaultAddr?.id;
      const res = await api.post('/orders/quick-reorder', {
        deviceId,
        ...(resolvedAddressId ? { addressId: String(resolvedAddressId) } : {}),
      });
      if (!res.data?.success) throw new Error(res.data?.message || 'Không thể tạo đơn hàng');
      if (res.data.success) {
        const { order, cancelWindowSeconds } = res.data.data;
        setActiveSuccessOrder(normalizeOrder(order));
        setActiveCancelOrder(normalizeOrder(order));
        setShowSuccessModal(true);
        setSecondsRemaining(cancelWindowSeconds || 120);
        fetchData();
      }
    } catch (err: any) {
      setDeviceErrors(prev => ({ ...prev, [deviceId]: err.response?.data?.message || err.message || 'Không thể tạo đơn hàng' }));
    }
  };

  const handleCancelOrder = async (orderId: string, orderNumber?: string) => {
    // Optimistic UI: immediately mark this order as CANCELLED in local state
    setOrders((prev) =>
      prev.map((o) => (o.id === orderId ? { ...o, status: 'CANCELLED' } : o))
    );
    if (activeCancelOrder?.id === orderId) {
      setActiveCancelOrder(null);
    }

    try {
      const res = await api.post(`/orders/${orderId}/cancel`, {
        reason: 'Khách hàng hủy đơn',
      });
      if (res.data.success) {
        toast.success(`Đã hủy đơn hàng #${orderNumber || orderId.slice(0, 8)} thành công!`);
        fetchData();
      }
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Không thể hủy đơn hàng');
      fetchData();
    }
  };

  const handleOrderCancelledModalClosed = (orderNumber: string) => {
    setCancelToast(`Đơn hàng #${orderNumber} đã được hủy thành công`);
    setTimeout(() => {
      setCancelToast(null);
    }, 4000);
  };

  const [deviceErrors, setDeviceErrors] = useState<Record<string, string>>({});
  const [simulatingDeviceId, setSimulatingDeviceId] = useState<string | null>(null);

  const handleSimulatePress = async (deviceId: string) => {
    const state = deviceRuntime(devices.find(d => d.deviceId === deviceId));
    if (!state.canOrder) { setDeviceErrors(prev => ({ ...prev, [deviceId]: state.hint })); return; }
    setDeviceErrors(prev => ({ ...prev, [deviceId]: '' }));
    setSimulatingDeviceId(deviceId);
    try {
      const res = await api.post(`/devices/${deviceId}/simulate-press`, { pressType: 'DOUBLE_PRESS' });
      if (!res.data?.success) throw new Error(res.data?.message || 'Mô phỏng bấm nút thất bại');
      if (res.data.success) {
        fetchData();
      }
    } catch (err: any) {
      setDeviceErrors(prev => ({ ...prev, [deviceId]: err.response?.data?.message || err.message || 'Mô phỏng bấm nút thất bại' }));
    } finally {
      setSimulatingDeviceId(null);
    }
  };

  const handleSimulateHold = async (deviceId: string) => {
    try {
      await api.post(`/devices/${deviceId}/simulate-press`, { pressType: 'LONG_PRESS' });
    } catch (_e) {
      // simulate-hold is a dev test utility, errors are non-critical
    }
  };

  // Tra cứu thiết bị theo mã số hoặc chuỗi QR
  const handleLookupCode = async (codeToSearch?: string) => {
    const code = (codeToSearch !== undefined ? codeToSearch : deviceCodeInput).trim();
    if (!code) {
      setLookupError('Vui lòng nhập mã số hoặc quét mã QR');
      return;
    }
    setAddSubmitting(true);
    setLookupError(null);
    try {
      // 1. Thử gọi /devices/lookup-code
      const res = await api.post('/devices/lookup-code', { code });
      if (res.data.success && res.data.data) {
        const dev = res.data.data;
        setFoundDevice(dev);
        setCustomDeviceName(dev.customName || `Nút ${dev.product?.name || 'Đặt Hàng'}`);
        setAddStep(2);
        return;
      }
    } catch (err: any) {
      // 2. Thử fallback qua /provisioning/session
      try {
        const provRes = await api.post('/provisioning/session', { code, qrPayload: code });
        if (provRes.data.success && provRes.data.data) {
          const dev = provRes.data.data;
          setFoundDevice(dev);
          setCustomDeviceName(dev.customName || `Nút ${dev.product?.name || 'Đặt Hàng'}`);
          setAddStep(2);
          return;
        }
      } catch { }
      setLookupError(err.response?.data?.message || `Không tìm thấy thiết bị nào với mã "${code}". Vui lòng kiểm tra lại mã số trên thiết bị.`);
    } finally {
      setAddSubmitting(false);
    }
  };

  // Xác nhận liên kết thiết bị vào tài khoản khách hàng (Không cần MAC)
  const handleConfirmPair = async () => {
    if (!foundDevice) return;
    setAddSubmitting(true);
    try {
      const res = await api.post('/devices/configure-by-code', {
        code: foundDevice.pairingCode || foundDevice.deviceId,
        customName: customDeviceName,
      });
      if (res.data.success) {
        confetti({ particleCount: 75, spread: 65, origin: { y: 0.5 } });
        setAddStep(3);
        fetchData();
        return;
      }
    } catch (err: any) {
      alert(err.response?.data?.message || 'Không thể liên kết thiết bị vào tài khoản');
    } finally {
      setAddSubmitting(false);
    }
  };

  const handleCameraScanned = (scannedText: string) => {
    if (scannedText) {
      handleLookupCode(scannedText);
    }
  };

  // Tra cứu mã số thiết bị trong modal đổi Wi-Fi
  const handleLookupWifiCode = async (codeToLookup?: string) => {
    const code = (codeToLookup !== undefined ? codeToLookup : wifiCodeInput).trim();
    if (!code) return;
    setWifiLookupLoading(true);
    setWifiLookupError(null);
    try {
      const res = await api.post('/devices/lookup-code', { code });
      if (res.data.success && res.data.data) {
        setWifiLookupFoundDev(res.data.data);
        setChangeWifiDevice(res.data.data);
        setWifiSelectedDevId(res.data.data.deviceId);
        return;
      }
    } catch (e: any) {
      try {
        const provRes = await api.post('/provisioning/session', { code, qrPayload: code });
        if (provRes.data.success && provRes.data.data) {
          setWifiLookupFoundDev(provRes.data.data);
          setChangeWifiDevice(provRes.data.data);
          setWifiSelectedDevId(provRes.data.data.deviceId);
          return;
        }
      } catch { }
      setWifiLookupError(`Không tìm thấy nút bấm với mã "${code}". Vui lòng kiểm tra lại.`);
    } finally {
      setWifiLookupLoading(false);
    }
  };

  // Kết nối Web Bluetooth
  const wifiOperation = useRef(false);
  const handleConnectBluetooth = async () => {
    if (wifiOperation.current) return;
    wifiOperation.current = true; setIsBleScanning(true); setWifiErrorMsg(null);
    let connection: any = null;
    try {
      connection = await connectBle(navigator);
      const saved = await readScopedDevice(api, connection.info.deviceId, user);
      if (!deviceLoader.current.valid()) { connection.hardware.gatt.disconnect(); return; }
      setConnectedBleDevice(connection.hardware); setBleGattServer(connection.server);
      if (Array.isArray(connection.networks)) setBleWifiNetworks(connection.networks);
      setChangeWifiDevice(saved); setWifiLookupFoundDev(saved); setWifiSelectedDevId(saved.deviceId);
    } catch (error: any) { connection?.hardware?.gatt?.disconnect(); if (error.name !== 'NotFoundError') setWifiErrorMsg(error.response?.data?.message || error.message || 'Chưa kết nối được đúng nút.'); }
    finally { wifiOperation.current = false; if (deviceLoader.current.valid()) setIsBleScanning(false); }
  };

  const handleRescanWifi = async () => {
    const srv = bleGattServer || connectedBleDevice?.gatt;
    if (!srv) {
      await handleConnectBluetooth();
      return;
    }
    setIsRescanningWifi(true);
    setWifiErrorMsg(null);
    try {
      const list = await rescanBleWifiNetworks(srv);
      setBleWifiNetworks(list);
      if (list.length === 0) {
        setWifiErrorMsg('Nút chưa quét thấy mạng Wi-Fi 2.4GHz nào gần đây. Bạn có thể bấm Quét lại hoặc nhập tay.');
      }
    } catch (err: any) {
      setWifiErrorMsg(err?.message || 'Không quét được Wi-Fi từ nút BLE.');
    } finally {
      setIsRescanningWifi(false);
    }
  };

  // Cập nhật cấu hình Wi-Fi trực tiếp trên Web / BLE / USB
  const handleSaveAndProvisionWifi = async () => {
    if (wifiOperation.current) return;
    const target = changeWifiDevice || wifiLookupFoundDev || devices.find(d => d.deviceId === wifiSelectedDevId) || (wifiPanelTab === 'SELECT' ? devices[0] : null);
    if (!target?.deviceId || !wifiSsidInput.trim()) { setWifiErrorMsg('Chọn đúng nút đã ghép nối và nhập tên Wi-Fi.'); return; }
    wifiOperation.current = true; setWifiUpdating(true); setWifiErrorMsg(null); setWifiSuccessMsg(null);
    try {
      const saved = await readScopedDevice(api, target.deviceId, user);
      if (!deviceLoader.current.valid()) return;
      if (wifiPanelTab === 'BLE') {
        await sendBleWifi(bleGattServer || connectedBleDevice?.gatt, saved.deviceId, wifiSsidInput, wifiPasswordInput);
      } else if (wifiPanelTab === 'USB') {
        if (!(navigator as any).serial) throw new Error('Trình duyệt chưa hỗ trợ USB Serial.');
        if (/[:\r\n]/.test(wifiSsidInput) || /[\r\n]/.test(wifiPasswordInput)) throw new Error('Thông tin Wi-Fi không được chứa xuống dòng; tên Wi-Fi không được chứa dấu hai chấm.');
        const port = await (navigator as any).serial.requestPort();
        await port.open({ baudRate: 115200 });
        try { const writer = port.writable.getWriter(); try { await writer.write(new TextEncoder().encode('WIFI:' + wifiSsidInput.trim() + ':' + wifiPasswordInput + '\n')); } finally { writer.releaseLock(); } } finally { await port.close(); }
      } else throw new Error('Chọn Bluetooth hoặc USB để truyền cấu hình tới nút. Chỉ chọn nút trên web chưa thay đổi Wi-Fi trong phần cứng.');
      if (!deviceLoader.current.valid()) return;
      setWifiPasswordInput('');
      setWifiSuccessMsg('Đã gửi cấu hình qua ' + (wifiPanelTab === 'USB' ? 'cổng USB bạn chọn; cần kiểm tra đúng nút vật lý' : 'Bluetooth tới nút ' + saved.deviceId) + '. Chờ nút khởi động lại và cập nhật kết nối Internet. Nút, cửa hàng và sản phẩm vẫn được giữ nguyên.');
      void fetchData(true);
    } catch (error: any) { if (deviceLoader.current.valid()) setWifiErrorMsg(error.response?.data?.message || error.message || 'Chưa gửi được cấu hình Wi-Fi.'); }
    finally { wifiOperation.current = false; if (deviceLoader.current.valid()) setWifiUpdating(false); }
  };

  const handleSaveWifiOnWeb = async (devToConfig?: Device | null) => {
    return handleSaveAndProvisionWifi();
  };

  // Transfer device submit
  const handleTransferSubmit = async () => {
    if (!transferringDevice) return;
    try {
      const res = await api.post(`/devices/${transferringDevice.deviceId}/transfer`);
      if (res.data.success) {
        setTransferResult(res.data.data);
        fetchData();
      }
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Không thể chuyển nhượng');
    }
  };

  // Unclaim device (Gỡ / Hủy liên kết nút bấm khỏi tài khoản cá nhân)
  const handleUnclaimSubmit = async () => {
    if (!unclaimingDevice) return;
    const removedDeviceId = unclaimingDevice.deviceId;
    const removedLabel = unclaimingDevice.customName || removedDeviceId;
    setUnclaimLoading(true);
    try {
      const res = await api.post(`/devices/${removedDeviceId}/unclaim`);
      if (res.data?.success) {
        setDevices((prev) => {
          const next = prev.filter((d) => d.deviceId !== removedDeviceId);
          try {
            saveDeviceCache(sessionStorage, user, next);
          } catch { }
          return next;
        });
        toast.success(`Đã hủy liên kết nút ${removedLabel} thành công!`);
        setUnclaimingDevice(null);
        setConfigModalDevice(null);
        await fetchData();
      }
    } catch (err: any) {
      toast.error(err.response?.data?.message || 'Không thể hủy liên kết thiết bị');
    } finally {
      setUnclaimLoading(false);
    }
  };

  // Open & Save Customer Self-Config Modal
  const openConfigModal = (dev: Device) => {
    const defaultAddr = customerAddresses.find((a: any) => a.isDefault || a.is_default) || customerAddresses[0];
    setConfigModalDevice(dev);
    setConfigCustomName(dev.customName || dev.configuration?.customName || '');
    setConfigStoreId(String(dev.storeId || ''));
    setConfigAddressId(
      String(
        (dev as any).addressId ||
        (dev as any).address?.addressId ||
        defaultAddr?.addressId ||
        defaultAddr?.id ||
        '',
      ),
    );
    setConfigProductId(dev.configuration?.productId || dev.productId || '');
    setConfigQuantity(dev.configuration?.defaultQuantity || (dev as any).products?.[0]?.quantity || 1);
    setConfigStatus(dev.status === 'ACTIVE' ? 'ACTIVE' : 'DISABLED');
    setConfigChildLock(dev.customerChildLock === true);
    setConfigSuccessMsg(null);
    setConfigError(null);
  };

  // Load active stores list when device config modal opens so store switching shows all stores
  useEffect(() => {
    if (!configModalDevice) return;
    let active = true;
    (async () => {
      try {
        const res = await api.get('/stores', { params: { pageSize: 50 } });
        const rows = res.data?.data?.items || res.data?.data || [];
        if (active && Array.isArray(rows)) {
          setAvailableStores(rows.filter((s: any) => !s?.status || s.status === 'ACTIVE'));
        }
      } catch {
        // Fallback to stores derived from availableProducts
      }
    })();
    return () => {
      active = false;
    };
  }, [configModalDevice]);

  const handleSaveConfig = async () => {
    if (!configModalDevice) return;
    if (configCustomName.trim().length > 100) {
      setConfigError('Tên vị trí nút bấm tối đa 100 ký tự');
      return;
    }
    if (!configProductId) {
      setConfigError('Vui lòng chọn sản phẩm gán cho nút');
      return;
    }
    if (!Number.isSafeInteger(configQuantity) || configQuantity < 1 || configQuantity > 99) {
      setConfigError('Số lượng mỗi lần bấm phải là số nguyên từ 1 đến 99');
      return;
    }
    if (configAddressId) {
      const selectedAddr = customerAddresses.find(
        (a: any) => String(a.addressId || a.id) === String(configAddressId),
      );
      if (selectedAddr) {
        const lat = Number(selectedAddr.latitude ?? selectedAddr.lat);
        const lng = Number(selectedAddr.longitude ?? selectedAddr.lng);
        if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) {
          setConfigError('Địa chỉ giao hàng đã chọn chưa có tọa độ GPS hợp lệ (Cần ghim GPS trong Hồ sơ → Sổ địa chỉ)');
          return;
        }
      }
    }
    setConfigLoading(true);
    setConfigError(null);
    try {
      const updatedDev = await saveCustomerDeviceConfig(
        api,
        configModalDevice.deviceId,
        configProductId,
        configQuantity,
        configCustomName,
        user,
        () => deviceLoader.current.valid(),
        configStoreId || String(configModalDevice.storeId || ''),
        configAddressId || undefined,
      );
      if (deviceLoader.current.valid()) {
        setConfigSuccessMsg('Máy chủ đã lưu cấu hình cửa hàng, sản phẩm, địa chỉ và số lượng cho nút này.');
        setDevices(prev => prev.map(d => d.deviceId === updatedDev.deviceId ? updatedDev : d));
        await fetchData();
        setTimeout(() => {
          setConfigModalDevice(null);
          setConfigSuccessMsg(null);
        }, 800);
      }
    } catch (err: any) {
      const code = err.response?.data?.errorCode || err.response?.data?.code;
      const msg = err.response?.data?.message || err.message || 'Không thể lưu cấu hình nút';
      setConfigError(
        code === 'ADDRESS_COORDINATES_MISSING' || /ADDRESS_COORDINATES_MISSING|tọa độ/i.test(msg)
          ? `${msg} (Cần ghim GPS trong Hồ sơ → Sổ địa chỉ)`
          : msg
      );
    } finally {
      setConfigLoading(false);
    }
  };

  return (
    <div className="customer-ui customer-devices min-h-screen bg-[#FBFBFC]">
      <div className="devices-content max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-8">
        {/* Order Success Modal (Apple iOS / Airbnb "Digital Receipt" Experience) */}
        <OrderSuccessModal
          isOpen={showSuccessModal && !!activeSuccessOrder}
          order={activeSuccessOrder}
          secondsRemaining={secondsRemaining}
          onClose={() => {
            setShowSuccessModal(false);
            setActiveSuccessOrder(null);
          }}
          onCancelOrder={(orderId, orderNum) => {
            handleCancelOrder(orderId, orderNum);
          }}
          onCancelledClosed={(orderNum) => {
            handleOrderCancelledModalClosed(orderNum);
          }}
          onReorder={(deviceId) => {
            if (deviceId) {
              handleQuickReorder(deviceId);
            } else if (devices.length > 0) {
              handleQuickReorder(devices[0].deviceId);
            }
          }}
        />



        {/* ── PART 1: Greeting & Minimalist Linear Status Bar ── */}
        <motion.div
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
          data-page-motion
          className="space-y-4"
        >
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <p className="customer-eyebrow">Thiết bị cá nhân</p>
              <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-slate-900">Nút của tôi</h1>
              <p className="devices-greeting">Xin chào, {user?.fullName || 'Cư Dân'}. Quản lý nút bấm và đặt lại sản phẩm quen dùng.</p>
              <div className="flex flex-wrap items-center gap-2 mt-1.5 text-xs text-slate-500">
                <span className="text-slate-500 flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-[#0E6BA8] shrink-0" />
                  {(() => {
                    const defAddr =
                      customerAddresses.find((a: any) => a.isDefault || a.is_default) ||
                      customerAddresses[0];
                    const addrText = defAddr
                      ? defAddr.addressDetail ||
                      defAddr.fullAddress ||
                      [defAddr.streetAddress, defAddr.ward, defAddr.district, defAddr.city]
                        .filter(Boolean)
                        .join(', ')
                      : '';
                    if (addrText) {
                      return (
                        <span>
                          Giao mặc định: <strong className="text-slate-700 font-medium">{addrText}</strong>
                        </span>
                      );
                    }
                    return (
                      <Link to="/customer/profile?tab=ADDRESSES" className="text-[#0E6BA8] hover:underline">
                        Chưa có địa chỉ giao mặc định (Cập nhật tại Sổ địa chỉ)
                      </Link>
                    );
                  })()}
                </span>
              </div>
            </div>

            {/* Header Action Buttons */}
            <div className="flex items-center gap-2.5 self-start sm:self-center flex-wrap">
              <button
                type="button"
                onClick={toggleSound}
                className={`inline-flex items-center gap-2 px-3 py-2 border text-xs font-semibold rounded-lg transition-colors ${isSoundEnabled ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'}`}
                title={isSoundEnabled ? 'Tắt âm thanh thông báo đơn hàng' : 'Bật âm thanh thông báo đơn hàng'}
              >
                {isSoundEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
                <span className="hidden sm:inline">Âm thanh {isSoundEnabled ? 'đang bật' : 'đang tắt'}</span>
              </button>
              <motion.button
                whileTap={{ scale: 0.98 }}
                onClick={() => setShowAirPodsModal(true)}
                className="inline-flex items-center gap-2 px-3.5 py-2 bg-[#0E6BA8] hover:bg-[#0B5586] text-white text-xs font-semibold rounded-lg transition-all duration-150 active:scale-[0.98] shadow-xs cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                <span>Thêm nút mới</span>
              </motion.button>
            </div>
          </div>

          {homeDataError && <p role="status" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800">{homeDataError}</p>}
          {/* Minimalist Linear/Stripe Status Bar */}
          <div className="devices-status flex flex-wrap items-center gap-4 py-2.5 px-4 bg-slate-50 border border-slate-200/80 rounded-xl text-xs text-slate-600">
            <span className="inline-flex items-center gap-2 font-medium">
              <span className={`w-2 h-2 rounded-full inline-block shrink-0 ${homeDevicesReady && customerDeviceMetrics.active > 0 ? "bg-emerald-500 motion-safe:animate-pulse" : "bg-slate-300"}`} />
              <span className="tabular-nums font-semibold text-slate-800">
                {!homeDevicesReady ? '—' : customerDeviceMetrics.active}/{!homeDevicesReady ? '—' : customerDeviceMetrics.total}
              </span>{' '}
              thiết bị đang hoạt động
            </span>
            <span className="text-slate-300">·</span>
            <span className="inline-flex items-center gap-1.5 font-medium">
              <Battery className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span>Pin trung bình</span>
              <span className="tabular-nums font-semibold text-slate-800">
                {!homeDevicesReady || customerDeviceMetrics.averageBattery === null ? '—' : customerDeviceMetrics.averageBattery + '%'}
              </span>
            </span>
            <span className="text-slate-300 hidden sm:inline">·</span>
            <span className="text-slate-400 hidden sm:inline">
              Tự động đồng bộ qua Wi-Fi 2.4GHz & Bluetooth
            </span>
          </div>

          {/* Customer Personal KPI Strip & Detailed Analytics (Item 12.1) */}
          {customerDashboard && (
            <div className="space-y-2.5">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <Link
                  to="/customer/orders"
                  className="rounded-xl border border-slate-200/80 bg-white p-3.5 hover:border-[#0E6BA8]/40 transition-colors"
                >
                  <p className="text-[11px] font-medium text-slate-500">Đơn hàng của tôi</p>
                  <p className="mt-1 text-lg font-bold text-slate-900 tabular-nums">
                    {customerDashboard.ordersSummary?.total ?? 0}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    {customerDashboard.ordersSummary?.pending ?? 0} chờ xử lý · {customerDashboard.ordersSummary?.delivering ?? 0} đang giao
                  </p>
                </Link>

                <Link
                  to="/customer/orders?status=COMPLETED"
                  className="rounded-xl border border-slate-200/80 bg-white p-3.5 hover:border-[#0E6BA8]/40 transition-colors"
                >
                  <p className="text-[11px] font-medium text-slate-500">Tổng chi tiêu</p>
                  <p className="mt-1 text-lg font-bold text-[#0E6BA8] tabular-nums">
                    {new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND', maximumFractionDigits: 0 }).format(
                      Number(customerDashboard.ordersSummary?.totalSpent || 0)
                    )}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    {Array.isArray(customerDashboard.connectedStores) ? customerDashboard.connectedStores.length : 0} cửa hàng đã kết nối
                  </p>
                </Link>

                <div className="rounded-xl border border-slate-200/80 bg-white p-3.5">
                  <p className="text-[11px] font-medium text-slate-500">Thiết bị IoT</p>
                  <p className="mt-1 text-lg font-bold text-slate-900 tabular-nums">
                    {customerDashboard.devices?.active ?? 0}/{customerDashboard.devices?.total ?? 0}
                  </p>
                  <p className={`mt-0.5 text-[11px] ${(customerDashboard.devices?.lowBattery ?? 0) > 0 ? 'text-amber-600 font-semibold' : 'text-slate-500'}`}>
                    {(customerDashboard.devices?.lowBattery ?? 0) > 0
                      ? `${customerDashboard.devices.lowBattery} thiết bị pin yếu`
                      : 'Pin thiết bị ổn định'}
                  </p>
                </div>

                <Link
                  to="/customer/rentals"
                  className="rounded-xl border border-slate-200/80 bg-white p-3.5 hover:border-[#0E6BA8]/40 transition-colors"
                >
                  <p className="text-[11px] font-medium text-slate-500">Hợp đồng thuê nút</p>
                  <p className="mt-1 text-lg font-bold text-slate-900 tabular-nums">
                    {customerDashboard.rentals?.active ?? 0}/{customerDashboard.rentals?.total ?? 0}
                  </p>
                  <p className={`mt-0.5 text-[11px] ${(customerDashboard.rentals?.expiringSoon ?? 0) > 0 ? 'text-amber-600 font-semibold' : 'text-slate-500'}`}>
                    {(customerDashboard.rentals?.expiringSoon ?? 0) > 0
                      ? `${customerDashboard.rentals.expiringSoon} gói sắp hết hạn`
                      : 'Xem chi tiết gói thuê →'}
                  </p>
                </Link>
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => void handleToggleDetailedAnalytics()}
                  className="text-xs font-semibold text-[#0E6BA8] hover:underline inline-flex items-center gap-1"
                >
                  <span>{analyticsOpen ? 'Thu gọn thống kê chi tiết' : 'Xem thống kê chi tiết'}</span>
                  <ChevronDown className={`w-3.5 h-3.5 transition-transform ${analyticsOpen ? 'rotate-180' : ''}`} />
                </button>
              </div>

              {analyticsOpen && (
                <div className="rounded-2xl border border-slate-200 bg-white p-4 grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                  {analyticsLoading ? (
                    <p className="col-span-3 py-4 text-center text-slate-500">Đang tải thống kê chi tiết...</p>
                  ) : (
                    <>
                      <div className="space-y-2">
                        <p className="font-bold text-slate-800">Sản phẩm đặt nhiều</p>
                        {(analyticsDetail?.orders?.topProducts || []).slice(0, 4).length === 0 ? (
                          <p className="text-slate-400">Chưa có dữ liệu đơn hàng.</p>
                        ) : (
                          <ul className="space-y-1.5">
                            {(analyticsDetail?.orders?.topProducts || []).slice(0, 4).map((p: any, idx: number) => (
                              <li key={idx} className="flex items-center justify-between text-slate-600">
                                <span className="truncate pr-2">{p.productName}</span>
                                <span className="font-semibold text-slate-900 shrink-0">{p.totalQuantity} lần</span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                      <div className="space-y-2">
                        <p className="font-bold text-slate-800">Tình trạng thiết bị</p>
                        {(analyticsDetail?.devices?.devices || []).slice(0, 4).length === 0 ? (
                          <p className="text-slate-400">Chưa có thiết bị nào.</p>
                        ) : (
                          <ul className="space-y-1.5">
                            {(analyticsDetail?.devices?.devices || []).slice(0, 4).map((d: any) => (
                              <li key={d.deviceId} className="flex items-center justify-between text-slate-600">
                                <Link to={`/customer/devices/${d.deviceId}`} className="truncate pr-2 text-[#0E6BA8] hover:underline">
                                  {d.buttonName || d.buttonCode || `#${d.deviceId}`}
                                </Link>
                                <span className="font-semibold text-slate-800 shrink-0">
                                  Pin {d.batteryLevel !== null && d.batteryLevel !== undefined ? `${d.batteryLevel}%` : '—'}
                                </span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                      <div className="space-y-2">
                        <p className="font-bold text-slate-800">Phân bổ hợp đồng thuê</p>
                        {(analyticsDetail?.rentals?.rentals || []).slice(0, 4).length === 0 ? (
                          <p className="text-slate-400">Chưa có hợp đồng thuê nào.</p>
                        ) : (
                          <ul className="space-y-1.5">
                            {(analyticsDetail?.rentals?.rentals || []).slice(0, 4).map((r: any) => (
                              <li key={r.rentalId} className="flex items-center justify-between text-slate-600">
                                <span className="truncate pr-2">{r.packageName || `Hợp đồng #${r.rentalId}`}</span>
                                <span className="font-semibold text-slate-900 shrink-0">{{ ACTIVE: 'Đang hoạt động', PENDING_HANDOVER: 'Chờ bàn giao', PENDING_PAYMENT: 'Chờ thanh toán', RETURN_REQUESTED: 'Chờ thu hồi', RETURNED: 'Đã trả nút', CANCELLED: 'Đã hủy', EXPIRED: 'Hết hạn' }[String(r.status || '').toUpperCase()] || r.status}</span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
          )}
        </motion.div>

        {/* Cancelled Toast at Bottom-Right */}
        <AnimatePresence>
          {cancelToast && (
            <motion.div
              initial={{ opacity: 0, y: 16, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 12, scale: 0.96 }}
              transition={{ duration: 0.2 }}
              className="fixed bottom-6 right-6 z-50 flex items-center gap-2.5 px-4 py-3 bg-slate-900 text-white rounded-xl shadow-xl text-xs font-medium border border-slate-800"
            >
              <div className="w-5 h-5 rounded-full bg-slate-800 flex items-center justify-center shrink-0">
                <RotateCcw className="w-3 h-3 text-slate-300" />
              </div>
              <span className="tabular-nums">{cancelToast}</span>
              <button
                onClick={() => setCancelToast(null)}
                className="ml-2 text-slate-400 hover:text-white p-0.5 rounded cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </motion.div>
          )}
          {throttledNotice && (
            <motion.div
              initial={{ opacity: 0, y: -12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -12 }}
              className="fixed top-4 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2.5 px-4 py-3 bg-amber-500 text-white rounded-2xl shadow-xl text-xs font-medium"
            >
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{throttledNotice}</span>
              <button onClick={() => setThrottledNotice(null)} className="ml-2 opacity-70 hover:opacity-100"><X className="w-3.5 h-3.5" /></button>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Cancel grace banner - Only visible while order is strictly PENDING (chưa tiếp nhận) */}
        <AnimatePresence>
          {!showSuccessModal &&
            activeCancelOrder &&
            secondsRemaining > 0 &&
            (orders.find((o) => o.id === activeCancelOrder.id || o.orderNumber === activeCancelOrder.orderNumber)?.status || activeCancelOrder.status) === 'PENDING' && (
              <motion.div
                initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }}
                className="flex items-center justify-between px-4 py-2.5 bg-white border border-slate-200/90 rounded-xl shadow-xs text-xs"
              >
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse shrink-0" />
                  <span className="text-slate-600 font-medium">
                    Đơn #{activeCancelOrder.orderNumber} — Hủy miễn phí trong{' '}
                    <span className="font-bold text-slate-900 tabular-nums">
                      {secondsRemaining}s
                    </span>
                  </span>
                </div>
                <button
                  onClick={() => handleCancelOrder(activeCancelOrder.id)}
                  className="px-3 py-1 text-rose-500 hover:text-rose-600 border border-rose-200 hover:bg-rose-50 rounded-lg text-xs font-medium transition-colors cursor-pointer"
                >
                  Hủy đơn
                </button>
              </motion.div>
            )}
        </AnimatePresence>

        {/* ── PART 2: Device Grid ── */}
        <motion.div
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.24, delay: 0.04, ease: [0.22, 1, 0.36, 1] }}
          data-page-motion
          className="pt-2"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
            <div className="flex items-baseline gap-2">
              <h2 className="text-base font-semibold text-slate-900 tracking-tight">
                Nút Đặt Hàng
              </h2>
              {devices.length > 0 && (
                <span className="text-slate-400 font-normal text-xs tabular-nums">
                  ({devices.length} thiết bị)
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => navigate('/customer/rentals')}
                className="text-xs text-[#0E6BA8] hover:text-[#0b5586] font-semibold flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-sky-50 hover:bg-sky-100 dark:bg-sky-950/40 dark:hover:bg-sky-900/50 transition-colors cursor-pointer"
              >
                <Cpu className="w-3.5 h-3.5" />
                <span>Thuê nút bấm mới</span>
              </button>
              <button
                type="button"
                onClick={() => setShowAirPodsModal(true)}
                className="text-xs text-slate-700 dark:text-zinc-300 hover:text-slate-900 dark:hover:text-white font-medium flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 transition-colors cursor-pointer"
              >
                <Bluetooth className="w-3.5 h-3.5 text-blue-500" />
                <span>Ghép nối Bluetooth</span>
              </button>
            </div>
          </div>

          {loading ? (
            <div className="py-16 text-center text-slate-400 text-sm">
              <div className="w-5 h-5 border-2 border-slate-300 border-t-[#0E6BA8] rounded-full animate-spin mx-auto mb-3" />
              Đang tải dữ liệu thiết bị...
            </div>
          ) : !homeDevicesReady ? <div role="status" className="py-12 text-center text-sm text-amber-800 dark:text-amber-300">Chưa đọc được danh sách nút từ hệ thống. Thiết bị đã lưu không bị xóa. <button type="button" onClick={() => void fetchData()} className="ml-2 font-semibold underline">Tải lại danh sách</button></div> : devices.length === 0 ? (
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className="py-16 text-center bg-white border border-slate-200/80 rounded-xl"
            >
              <div className="w-12 h-12 mx-auto rounded-xl bg-slate-100 flex items-center justify-center text-slate-400 mb-4">
                <Radio className="w-5 h-5" />
              </div>
              <p className="text-sm font-medium text-slate-700 mb-1">Chưa có nút bấm nào</p>
              <p className="text-xs text-slate-400 mb-4 max-w-sm mx-auto">
                Đăng ký gói thuê nút bấm thông minh giao tận nhà hoặc kết nối nút hiện có qua Bluetooth.
              </p>
              <div className="flex items-center justify-center gap-2.5 flex-wrap">
                <motion.button
                  whileTap={{ scale: 0.98 }}
                  onClick={() => navigate('/customer/rentals')}
                  className="px-4 py-2 bg-[#0E6BA8] hover:bg-[#0B5586] text-white rounded-lg text-xs font-semibold inline-flex items-center gap-2 transition-all duration-150 active:scale-[0.98] shadow-xs cursor-pointer"
                >
                  <Cpu className="w-3.5 h-3.5" />
                  Đăng ký thuê nút mới
                </motion.button>
                <motion.button
                  whileTap={{ scale: 0.98 }}
                  onClick={() => setShowAirPodsModal(true)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-semibold inline-flex items-center gap-2 transition-all duration-150 active:scale-[0.98] shadow-xs cursor-pointer"
                >
                  <Bluetooth className="w-3.5 h-3.5 text-blue-500" />
                  Ghép nối Bluetooth
                </motion.button>
              </div>
            </motion.div>
          ) : (
            <>
              {(() => {
                const attentionDevices = devices
                  .map((d) => ({ dev: d, health: evaluateDeviceInactivity(d, deviceNow) }))
                  .filter(({ health }) => health.staleHeartbeat || health.prolongedInactive || health.lowBattery);
                if (attentionDevices.length === 0) return null;
                const hasOffline = attentionDevices.some(({ health }) => health.staleHeartbeat);
                const preview = attentionDevices
                  .slice(0, 2)
                  .map(({ dev: d, health }) => `${d.customName || d.deviceId} (${health.summary || `Pin ${health.batteryLevel}%`})`)
                  .join(' · ');
                return (
                  <div
                    role="status"
                    className={`mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${hasOffline
                        ? 'border-rose-200 bg-rose-50 text-rose-800'
                        : 'border-amber-200 bg-amber-50 text-amber-800'
                      }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      <span className="leading-5">
                        <strong>Kiểm tra hoạt động ({attentionDevices.length} nút):</strong>{' '}
                        {preview}
                        {attentionDevices.length > 2 ? ` (+${attentionDevices.length - 2} nút khác)` : ''} — quá 2 phút mất tín hiệu, 24 giờ không hoạt động hoặc pin ≤ 20%.
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => void fetchData()}
                      className="font-semibold underline underline-offset-2 shrink-0 cursor-pointer"
                    >
                      Kiểm tra lại
                    </button>
                  </div>
                );
              })()}
              <div className="devices-grid grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 items-start">
                {devices.map((dev) => {
                  const cfg = dev.configuration;
                  const product = cfg?.product || dev.product;
                  const runtime = deviceRuntime(dev, deviceNow);
                  const battery = dev.batteryLevel ?? null;
                  const rssi = dev.wifiRSSI ?? null;
                  const isPressing = pressingDeviceId === dev.deviceId;
                  const getCleanProductCutout = (p?: Product | null): string => {
                    if (p?.imageUrl && !p.imageUrl.includes('photo-1548839140-29a749e1bc4e') && !p.imageUrl.includes('photo-1586201375761-83865001e31c')) {
                      return p.imageUrl;
                    }
                    const n = (p?.name || '').toLowerCase();
                    const c = (p?.category || '').toLowerCase();
                    if (n.includes('gas') || n.includes('petrolimex') || n.includes('saigon') || n.includes('total')) {
                      return '/assets/products/Petrolimex.png';
                    }
                    if (n.includes('gạo') || n.includes('rice') || n.includes('st25')) {
                      return '/assets/products/rice-st25.png';
                    }
                    if (n.includes('giấy') || n.includes('toilet') || n.includes('tissue')) {
                      return '/assets/products/toilet-paper.jpg';
                    }
                    if (n.includes('nước') || n.includes('lavie') || n.includes('vĩnh') || n.includes('ion') || n.includes('satori') || n.includes('water') || c.includes('nước')) {
                      return '/assets/products/vinhhao.png';
                    }
                    return '/assets/products/vinhhao.png';
                  };

                  const name = dev.customName || cfg?.customName || 'Nút Đặt Hàng';
                  const quantity = Number(
                    (dev as any).products?.[0]?.quantity ??
                    cfg?.defaultQuantity ??
                    (dev as any).defaultQuantity ??
                    1,
                  );
                  // Button orders snapshot percentage discounts to two decimal places.
                  const unitPrice = product ? discountedPrice(product.price, discounts[product.id], discountNow, 2) : 0;
                  const totalPrice = unitPrice * quantity;
                  const priceStr = product
                    ? quantity > 1
                      ? `${Number(totalPrice || 0).toLocaleString('vi-VN')} ₫ (${quantity} × ${Number(unitPrice || 0).toLocaleString('vi-VN')} ₫/sp)`
                      : `${Number(totalPrice || 0).toLocaleString('vi-VN')} ₫ / 1 sản phẩm`
                    : null;

                  const productDesc = product
                    ? `${product.name}${product.unit ? ` (${product.unit})` : ''}${quantity > 1 ? ` × ${quantity}` : ''}`
                    : (cfg?.customName || dev.customName || 'Nút bấm thông minh 1 chạm');

                  const productImg = getCleanProductCutout(product);

                  return (
                    <DeviceCardUI
                      key={dev.id}
                      dev={dev}
                      productImg={productImg}
                      name={name}
                      productDesc={productDesc}
                      priceStr={priceStr}
                      runtime={runtime}
                      error={deviceErrors[dev.deviceId]}
                      battery={battery}
                      rssi={rssi}
                      isPressing={isPressing}
                      simulatingId={simulatingDeviceId}
                      onOrder={handleQuickReorder}
                      onSimulate={handleSimulatePress}
                      onConfigOpen={openConfigModal}
                      onWifiOpen={setChangeWifiDevice}
                      onUnclaim={setUnclaimingDevice}
                    />
                  );
                })}
              </div>
            </>
          )}
        </motion.div>

        {/* ── PART 3: Order History (Clean Flat List, Linear/Stripe Style) ── */}
        <motion.div
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.24, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
          data-page-motion
          className="pt-4"
        >
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-baseline gap-2.5">
              <h2 className="text-base font-semibold text-slate-900 tracking-tight">Lịch sử đặt hàng</h2>
              <span className="text-xs text-slate-400 tabular-nums">5 đơn gần nhất</span>
            </div>
          </div>
          {!orderListReady ? <div role="status" className="py-10 text-center text-sm text-slate-500">{ordersLoading ? 'Đang tải lịch sử đơn hàng…' : 'Chưa đọc được lịch sử đơn hàng.'}{!ordersLoading && <button type="button" onClick={() => void fetchData()} className="ml-2 font-semibold text-[#287DA8] underline">Tải lại</button>}</div> : orders.length === 0 ? (
            <div className="py-12 text-center bg-white border border-slate-200/80 rounded-xl">
              <ShoppingBag className="w-8 h-8 text-slate-300 mx-auto mb-2.5" />
              <p className="text-sm font-medium text-slate-600">Chưa có đơn hàng nào</p>
              <p className="text-xs text-slate-400 mt-0.5">Bấm nút đặt hàng thông minh để tạo đơn đầu tiên của bạn.</p>
            </div>
          ) : (
            <div className="bg-white border border-slate-200/80 rounded-xl divide-y divide-slate-100 overflow-hidden shadow-2xs">
              {orders.slice(0, 5).map((order, idx) => {
                const isPending = order.status === 'PENDING';
                const statusConfig: Record<string, { label: string; dot: string; ring: string; text: string }> = {
                  PENDING: { label: 'Chờ xác nhận', dot: 'bg-amber-400', ring: 'bg-amber-50 border-amber-200', text: 'text-amber-700' },
                  CONFIRMED: { label: 'Đã tiếp nhận', dot: 'bg-emerald-500', ring: 'bg-emerald-50 border-emerald-200', text: 'text-emerald-700' },
                  PREPARING: { label: 'Đang chuẩn bị', dot: 'bg-violet-500', ring: 'bg-violet-50 border-violet-200', text: 'text-violet-700' },
                  SHIPPING: { label: 'Đang giao', dot: 'bg-sky-500', ring: 'bg-sky-50 border-sky-200', text: 'text-sky-700' },
                  COMPLETED: { label: 'Đã giao', dot: 'bg-emerald-500', ring: 'bg-emerald-50 border-emerald-200', text: 'text-emerald-700' },
                  CANCELLED: { label: 'Đã hủy', dot: 'bg-rose-500', ring: 'bg-rose-50 border-rose-200', text: 'text-rose-700' },
                };
                const s = statusConfig[order.status] || { label: order.status, dot: 'bg-slate-300', ring: 'bg-slate-50 border-slate-200', text: 'text-slate-500' };
                const formattedDate = new Date(order.createdAt).toLocaleDateString('vi-VN');
                const formattedTime = new Date(order.createdAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });

                return (
                  <motion.div
                    key={order.id}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: idx * 0.04 }}
                    className={`px-5 py-4 transition-colors hover:bg-slate-50/60 ${isPending ? 'bg-amber-50/30' : ''}`}
                  >
                    <div className="flex items-center justify-between gap-4">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2.5 flex-wrap">
                          <span className="text-xs font-semibold text-slate-800 tabular-nums">#{order.orderNumber}</span>
                          <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium border ${s.ring} ${s.text}`}>
                            <span className={`w-1.5 h-1.5 rounded-full ${s.dot} ${order.status === 'PENDING' ? 'animate-pulse' : ''}`} />
                            {s.label}
                          </span>
                        </div>
                        <div className="mt-1 space-y-0.5">
                          {(Array.isArray(order.items) ? order.items : []).map((it, itemIdx) => (
                            <div key={it.id || it.productId || (it as any).orderItemId || itemIdx} className="text-xs text-slate-600">
                              <span>{it.quantity}× {it.productName || (it as any).name}</span>
                            </div>
                          ))}
                        </div>
                        <div className="flex items-center gap-2 mt-1.5">
                          <span className="text-[11px] text-slate-400 tabular-nums">
                            {formattedDate} · {formattedTime}
                          </span>
                        </div>
                      </div>
                      <div className="text-right shrink-0 flex flex-col items-end justify-center">
                        <span className="text-sm font-semibold text-slate-900 tabular-nums">
                          {Number(order.totalAmount || (order as any).total_amount || 0).toLocaleString('vi-VN')} ₫
                        </span>
                        {isPending ? (
                          <div className="flex items-center gap-1.5 mt-2">
                            <motion.button
                              whileTap={{ scale: 0.95 }}
                              onClick={() => {
                                setActiveSuccessOrder(order);
                                setShowSuccessModal(true);
                                setSecondsRemaining(0);
                              }}
                              className="bg-[#0E6BA8] hover:bg-[#0B5586] text-white px-2.5 py-1 rounded-lg text-xs font-semibold flex items-center gap-1 transition-all shadow-2xs cursor-pointer"
                            >
                              <QrCode className="w-3 h-3" />
                              <span>Thanh toán</span>
                            </motion.button>
                            <motion.button
                              whileTap={{ scale: 0.95 }}
                              onClick={() => handleCancelOrder(order.id)}
                              className="text-rose-500 bg-rose-50 hover:bg-rose-100 border border-rose-200 px-2 py-1 rounded-lg text-xs font-medium flex items-center gap-1 transition-all active:scale-[0.97] cursor-pointer"
                            >
                              <X className="w-3 h-3" />
                              Hủy
                            </motion.button>
                          </div>
                        ) : (
                          <motion.button
                            whileTap={{ scale: 0.95 }}
                            onClick={() => {
                              setActiveSuccessOrder(order);
                              setShowSuccessModal(true);
                              setSecondsRemaining(0);
                            }}
                            className="mt-2 text-slate-500 hover:text-slate-800 bg-slate-50 hover:bg-slate-100 border border-slate-200/80 px-2.5 py-1 rounded-lg text-xs font-medium flex items-center gap-1 transition-all cursor-pointer"
                          >
                            <span>Xem hóa đơn</span>
                          </motion.button>
                        )}
                      </div>
                    </div>
                  </motion.div>
                );
              })}
            </div>
          )}
        </motion.div>

        {/* ========================================================================= */}
        {/* 2. BẢNG CẤU HÌNH MẠNG WI-FI (Linear / Apple Home Design System)          */}
        {/* ========================================================================= */}
        {createPortal(
          <AnimatePresence>
            {changeWifiDevice && (
              <motion.div
                key="wifi-modal-wrapper"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.24, ease: 'easeOut' }}
                className="fixed inset-0 z-[100] flex items-center justify-center p-4 overscroll-contain responsive-modal overflow-y-auto"
              >
                {/* Smooth Backdrop */}
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.24, ease: 'easeOut' }}
                  onClick={() => {
                    setChangeWifiDevice(null);
                    setShowWifiWebModal(false);
                    setWifiSuccessMsg(null);
                    setWifiErrorMsg(null);
                  }}
                  className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm cursor-pointer"
                />

                {/* Smooth Modal Dialog */}
                <motion.div
                  initial={{ opacity: 0, scale: 0.92, y: 22 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.94, y: 14 }}
                  transition={{
                    type: 'spring',
                    damping: 30,
                    stiffness: 300,
                    mass: 0.85,
                  }}
                  className="relative max-h-[90vh] w-full max-w-lg flex flex-col bg-white dark:bg-[#101014] rounded-2xl shadow-[0_25px_60px_-15px_rgba(0,0,0,0.3)] border border-slate-200/80 dark:border-zinc-800 overflow-hidden z-10"
                >
                  {/* Header cố định */}
                  <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 dark:border-zinc-800 shrink-0">
                    <div>
                      <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                        Cấu hình mạng Wi-Fi nút bấm
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Thiết lập mạng Wi-Fi 2.4GHz để nút bấm gửi đơn hàng tức thì
                      </p>
                    </div>
                    <button
                      onClick={() => {
                        setChangeWifiDevice(null);
                        setShowWifiWebModal(false);
                        setWifiSuccessMsg(null);
                        setWifiErrorMsg(null);
                      }}
                      className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-lg hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                    >
                      <X className="w-5 h-5" />
                    </button>
                  </div>

                  {/* Nội dung ở giữa cuộn được */}
                  <div className="p-6 overflow-y-auto space-y-4 flex-1 overscroll-contain" data-scrollable="true">
                    {/* Alert thông báo */}
                    {wifiSuccessMsg && (
                      <div className="p-3 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/50 rounded-lg text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
                        <span>{wifiSuccessMsg}</span>
                      </div>
                    )}
                    {wifiErrorMsg && (
                      <div className="p-3 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 rounded-lg text-xs text-rose-600 dark:text-rose-400 flex items-center gap-2">
                        <AlertCircle className="w-4 h-4 shrink-0" />
                        <span>{wifiErrorMsg}</span>
                      </div>
                    )}

                    {/* 3. Khối kết nối thiết bị ("Thiết bị kết nối") */}
                    <div>
                      <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                        Thiết bị kết nối
                      </label>
                      {!(connectedBleDevice || changeWifiDevice || wifiLookupFoundDev || (wifiPanelTab === 'SELECT' && wifiSelectedDevId)) ? (
                        <div className="border border-slate-200 dark:border-zinc-800 rounded-lg p-3.5 flex items-center justify-between bg-slate-50/50 dark:bg-zinc-900/50">
                          <span className="text-sm text-slate-500 dark:text-slate-400">
                            Chưa kết nối nút bấm
                          </span>
                          <button
                            type="button"
                            onClick={handleConnectBluetooth}
                            disabled={isBleScanning}
                            className="bg-white dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-zinc-700 px-3 py-1.5 rounded-lg text-sm font-medium shadow-xs transition-colors cursor-pointer"
                          >
                            {isBleScanning ? 'Đang quét...' : 'Quét thiết bị'}
                          </button>
                        </div>
                      ) : (
                        <div className="border border-slate-200 dark:border-zinc-800 rounded-lg p-3.5 flex items-center justify-between bg-slate-50/50 dark:bg-zinc-900/50">
                          <div className="flex items-center gap-2.5">
                            <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                            <div>
                              <div className="font-semibold text-slate-900 dark:text-white tabular-nums text-sm">
                                {(changeWifiDevice || wifiLookupFoundDev)?.deviceId || wifiSelectedDevId || 'Chưa xác nhận mã nút'}
                              </div>
                              <div className="text-xs text-slate-500 dark:text-slate-400">
                                Đã chọn nút · Bluetooth cần được xác nhận trước khi nạp
                              </div>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              if (wifiPanelTab !== 'SELECT') {
                                handleConnectBluetooth();
                              }
                            }}
                            className="text-xs font-medium text-[#0E6BA8] hover:underline cursor-pointer"
                          >
                            Đổi thiết bị
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Lựa chọn nút khi ở tab SELECT */}
                    {wifiPanelTab === 'SELECT' && (
                      <div>
                        <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                          Chọn nút bấm cần nạp Wi-Fi
                        </label>
                        <select name="customerhomepage-select-1"
                          value={wifiSelectedDevId || changeWifiDevice?.deviceId || (devices[0]?.deviceId || '')}
                          onChange={(e) => {
                            setWifiSelectedDevId(e.target.value);
                            const d = devices.find((x) => x.deviceId === e.target.value);
                            if (d) setChangeWifiDevice(d);
                          }}
                          className="w-full bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-lg px-3.5 py-2 text-sm text-slate-900 dark:text-white tabular-nums focus:border-[#0E6BA8] focus:ring-2 focus:ring-[#0E6BA8]/20 focus:outline-none transition-colors"
                        >
                          {devices.map((d) => (
                            <option key={d.id} value={d.deviceId}>
                              {d.deviceId} — {d.customName || d.product?.name || 'Smart Button'}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    {/* Thông tin hỗ trợ khi ở tab USB */}
                    {wifiPanelTab === 'USB' && (
                      <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                        Cắm nút ESP32 qua cáp USB vào máy tính. Nhập thông tin Wi-Fi bên dưới và bấm <strong>Lưu & Nạp Wi-Fi</strong> để chọn cổng COM nạp tốc độ cao.
                      </p>
                    )}

                    {/* 4. Form nhập Wi-Fi chuẩn Linear (không lồng hộp) */}
                    <div className="space-y-3.5 pt-1">
                      <div>
                        <div className="flex items-center justify-between mb-1.5">
                          <label className="block text-sm font-medium text-slate-700 dark:text-slate-300">
                            Tên mạng Wi-Fi (2.4GHz)
                          </label>
                          <button
                            type="button"
                            onClick={() => void handleRescanWifi()}
                            disabled={isRescanningWifi || isBleScanning}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-[#0E6BA8] hover:underline disabled:opacity-50 cursor-pointer"
                          >
                            <RefreshCw className={`w-3 h-3 ${(isRescanningWifi || isBleScanning) ? 'animate-spin' : ''}`} />
                            <span>{isRescanningWifi || isBleScanning ? 'Đang quét Wi-Fi...' : 'Quét Wi-Fi từ nút'}</span>
                          </button>
                        </div>
                        {bleWifiNetworks.length > 0 && (
                          <div className="mb-2.5 max-h-44 overflow-y-auto rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-900/60 p-2 space-y-1.5">
                            {bleWifiNetworks.map((ssid) => {
                              const active = wifiSsidInput === ssid;
                              return (
                                <button
                                  key={ssid}
                                  type="button"
                                  onClick={() => setWifiSsidInput(ssid)}
                                  className={`w-full flex items-center justify-between gap-2.5 rounded-lg border px-3.5 py-2.5 text-sm font-medium text-left transition-colors cursor-pointer ${active
                                      ? 'border-[#0E6BA8] bg-[#0E6BA8] text-white shadow-xs'
                                      : 'border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-slate-700 dark:text-slate-200 hover:border-[#0E6BA8]/60 hover:text-[#0E6BA8]'
                                    }`}
                                >
                                  <span className="inline-flex items-center gap-2.5 min-w-0">
                                    <Wifi className="w-4 h-4 shrink-0" />
                                    <span className="truncate">{ssid}</span>
                                  </span>
                                  {active && <span className="text-xs font-semibold shrink-0">Đang chọn</span>}
                                </button>
                              );
                            })}
                          </div>
                        )}
                        <input name="customerhomepage-nhap-ten-wi-fi-vd-home-wifi--2"
                          type="text"
                          value={wifiSsidInput}
                          onChange={(e) => setWifiSsidInput(e.target.value)}
                          placeholder="Nhập tên Wi-Fi (VD: Home_WiFi_2.4G)"
                          className="w-full bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-lg px-3.5 py-2 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-[#0E6BA8] focus:ring-2 focus:ring-[#0E6BA8]/20 focus:outline-none transition-colors"
                        />
                      </div>

                      <div>
                        <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                          Mật khẩu Wi-Fi
                        </label>
                        <div className="relative">
                          <input name="customerhomepage-nhap-mat-khau-wi-fi-3"
                            type={showWifiPassword ? 'text' : 'password'}
                            value={wifiPasswordInput}
                            onChange={(e) => setWifiPasswordInput(e.target.value)}
                            placeholder="Nhập mật khẩu Wi-Fi"
                            className="w-full bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-lg px-3.5 py-2 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-[#0E6BA8] focus:ring-2 focus:ring-[#0E6BA8]/20 focus:outline-none pr-14 transition-colors"
                          />
                          <button
                            type="button"
                            onClick={() => setShowWifiPassword(!showWifiPassword)}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 cursor-pointer"
                          >
                            {showWifiPassword ? 'Ẩn' : 'Hiện'}
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Footer cố định */}
                  <div className="flex items-center justify-end gap-2.5 px-6 py-4 border-t border-slate-100 dark:border-zinc-800 bg-slate-50/50 dark:bg-zinc-900/50 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setChangeWifiDevice(null);
                        setShowWifiWebModal(false);
                        setWifiSuccessMsg(null);
                        setWifiErrorMsg(null);
                      }}
                      className="px-4 py-2 rounded-lg text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                    >
                      Hủy
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveAndProvisionWifi}
                      disabled={wifiUpdating}
                      className="px-5 py-2 rounded-lg text-sm font-medium text-white bg-[#0E6BA8] hover:bg-[#0B5586] shadow-sm transition-all active:scale-[0.98] disabled:opacity-60 flex items-center justify-center gap-2 cursor-pointer"
                    >
                      {wifiUpdating ? (
                        <>
                          <RefreshCw className="w-4 h-4 animate-spin" />
                          <span>Đang nạp Wi-Fi...</span>
                        </>
                      ) : (
                        <span>Lưu & Nạp Wi-Fi</span>
                      )}
                    </button>
                  </div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}

        {/* ========================================================================= */}
        {/* 3. TRANSFER DEVICE MODAL (CHUYỂN NHƯỢNG NÚT SANG CHỦ MỚI)                */}
        {/* ========================================================================= */}
        {createPortal(
          <AnimatePresence>
            {transferringDevice && (
              <motion.div
                key="transfer-modal-wrapper"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
                className="fixed inset-0 z-[100] flex items-center justify-center p-4 overscroll-contain responsive-modal overflow-y-auto"
              >
                {/* Smooth Backdrop */}
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.24, ease: 'easeOut' }}
                  onClick={() => setTransferringDevice(null)}
                  className="fixed inset-0 bg-slate-950/65 backdrop-blur-sm cursor-pointer"
                />

                {/* Smooth Modal Dialog */}
                <motion.div
                  initial={{ opacity: 0, scale: 0.93, y: 20 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.94, y: 14 }}
                  transition={{
                    type: 'spring',
                    damping: 28,
                    stiffness: 320,
                    mass: 0.8,
                  }}
                  className="relative w-full max-w-md bg-white dark:bg-[#101014] rounded-2xl shadow-[0_25px_60px_-15px_rgba(0,0,0,0.3)] p-6 border border-slate-200/80 dark:border-zinc-800 space-y-4 z-10"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Share2 className="w-5 h-5 text-indigo-500 dark:text-rose-400" />
                      <h3 className="text-base font-bold text-slate-900 dark:text-white">Chuyển Nhượng Nút Bấm</h3>
                    </div>
                    <button onClick={() => setTransferringDevice(null)} className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-white cursor-pointer">
                      <X className="w-5 h-5" />
                    </button>
                  </div>

                  {!transferResult ? (
                    <div className="space-y-3">
                      <p className="text-xs text-slate-600 dark:text-zinc-400">
                        Khi bạn chuyển nhượng nút <strong>{transferringDevice.deviceId}</strong>, bạn sẽ mất quyền điều khiển nút này. Hệ thống sẽ sinh mã QR mới để người nhận quét và sở hữu.
                      </p>
                      <button
                        onClick={handleTransferSubmit}
                        className="w-full py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 dark:bg-gradient-to-r dark:from-red-600 dark:to-rose-600 dark:hover:from-red-500 dark:hover:to-rose-500 text-white font-bold text-xs active:scale-[0.98] transition-all cursor-pointer shadow-sm"
                      >
                        XÁC NHẬN CHUYỂN NHƯỢNG
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-3 text-center">
                      <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto" />
                      <h4 className="text-sm font-bold text-slate-900 dark:text-white">Đã Tạo Mã Chuyển Nhượng Mới!</h4>
                      <p className="text-xs text-slate-500 tabular-nums break-all p-3 rounded-xl bg-slate-50 dark:bg-black/50 border border-slate-200 dark:border-zinc-800 text-left">
                        {transferResult.qrPayload}
                      </p>
                      <p className="text-[11px] text-slate-400">
                        Hãy gửi mã này cho chủ mới để họ quét trong ứng dụng Smart Order.
                      </p>
                      <button
                        onClick={() => setTransferringDevice(null)}
                        className="px-6 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-600 dark:bg-gradient-to-r dark:from-red-600 dark:to-rose-600 text-slate-950 dark:text-white font-bold text-xs active:scale-[0.98] transition-all cursor-pointer shadow-sm"
                      >
                        ĐÓNG
                      </button>
                    </div>
                  )}
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}

        {/* ========================================================================= */}
        {/* 4. USER TỰ CẤU HÌNH NÚT BẤM MODAL (Linear / Stripe Design System)         */}
        {/* ========================================================================= */}
        {createPortal(
          <AnimatePresence>
            {configModalDevice && (
              <motion.div
                key="config-modal-wrapper"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.24, ease: 'easeOut' }}
                className="fixed inset-0 z-[100] flex items-center justify-center p-4 overscroll-contain responsive-modal overflow-y-auto"
              >
                {/* Smooth Backdrop */}
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.24, ease: 'easeOut' }}
                  onClick={() => setConfigModalDevice(null)}
                  className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm cursor-pointer"
                />

                {/* Smooth Modal Dialog */}
                <motion.div
                  initial={{ opacity: 0, scale: 0.92, y: 22 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.94, y: 14 }}
                  transition={{
                    type: 'spring',
                    damping: 30,
                    stiffness: 300,
                    mass: 0.85,
                  }}
                  className="relative w-full max-w-lg bg-white dark:bg-[#101014] rounded-2xl shadow-[0_25px_60px_-15px_rgba(0,0,0,0.3)] border border-slate-200/80 dark:border-zinc-800 p-6 space-y-5 z-10 overflow-hidden"
                >
                  {/* Header */}
                  <div className="flex items-start justify-between pb-3 border-b border-slate-100 dark:border-zinc-800">
                    <div className="space-y-1">
                      <h3 className="text-lg font-semibold text-slate-900 dark:text-white">
                        Cấu hình nút bấm
                      </h3>
                      <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 flex-wrap">
                        <span className="bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-slate-300 px-2 py-0.5 rounded text-xs font-medium tabular-nums">
                          {configModalDevice.deviceId || 'BTN-8829-WTR'}
                        </span>
                        <span>·</span>
                        <span className="inline-flex items-center gap-1 font-medium text-slate-700 dark:text-slate-300">
                          <Battery className="w-3.5 h-3.5 text-emerald-500" />
                          <span className="tabular-nums">Pin {configModalDevice.batteryLevel ?? 100}%</span>
                        </span>
                        <span>·</span>
                        <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                          {deviceRuntime(devices.find(d => d.deviceId === configModalDevice.deviceId) || configModalDevice, deviceNow).label}
                        </span>
                      </div>
                    </div>
                    <button
                      onClick={() => setConfigModalDevice(null)}
                      className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-lg hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors"
                    >
                      <X className="w-5 h-5" />
                    </button>
                  </div>

                  {/* Error / Success Alerts */}
                  {configError && (
                    <div className="p-3 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 rounded-lg text-xs text-rose-600 dark:text-rose-400 space-y-1.5">
                      <div className="flex items-center gap-2">
                        <AlertCircle className="w-4 h-4 shrink-0" />
                        <span>{configError}</span>
                      </div>
                      {/GPS|tọa độ|Sổ địa chỉ/i.test(configError) && (
                        <Link
                          to="/customer/profile?tab=ADDRESSES"
                          className="inline-block font-semibold text-[#0E6BA8] hover:underline pl-6"
                        >
                          Cập nhật tọa độ GPS tại Sổ địa chỉ →
                        </Link>
                      )}
                    </div>
                  )}
                  {configSuccessMsg && (
                    <div className="p-3 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/50 rounded-lg text-xs text-emerald-600 dark:text-emerald-400 flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>{configSuccessMsg}</span>
                    </div>
                  )}

                  {/* Form Fields */}
                  <div className="space-y-4">
                    {/* 1. Tên vị trí nút bấm */}
                    <div>
                      <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                        Tên vị trí nút bấm
                      </label>
                      <input name="customerhomepage-vi-du-nuoc-bep-nuoc-phong-kh-4"
                        type="text"
                        value={configCustomName}
                        onChange={(e) => setConfigCustomName(e.target.value)}
                        placeholder="Ví dụ: Nước Bếp, Nước Phòng Khách, Gas Kho..."
                        className="w-full px-3.5 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-slate-200/90 dark:border-zinc-800 text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0E6BA8]/20 focus:border-[#0E6BA8] transition-all"
                      />
                    </div>

                    {/* 2. Cửa hàng cung cấp (hỗ trợ đổi sang cửa hàng khác) */}
                    <div>
                      <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                        Cửa hàng cung cấp
                      </label>
                      <select name="customerhomepage-select-5"
                        value={configStoreId || String(configModalDevice.storeId || '')}
                        onChange={async (e) => {
                          const nextStoreId = e.target.value;
                          setConfigStoreId(nextStoreId);
                          setConfigError(null);
                          let storeProds = availableProducts.filter((p) => String(p.storeId) === String(nextStoreId));
                          if (storeProds.length === 0 && nextStoreId) {
                            try {
                              const res = await api.get('/products', { params: { storeId: nextStoreId, pageSize: 50 } });
                              const fetched = res.data?.data?.items || res.data?.data || [];
                              if (Array.isArray(fetched) && fetched.length > 0) {
                                setAvailableProducts((prev) => {
                                  const existingIds = new Set(prev.map((p) => String(p.id)));
                                  return [...prev, ...fetched.filter((p: any) => !existingIds.has(String(p.id)))];
                                });
                                storeProds = fetched;
                              }
                            } catch { }
                          }
                          setConfigProductId(storeProds[0] ? String(storeProds[0].id) : '');
                        }}
                        className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-slate-200/90 dark:border-zinc-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0E6BA8]/20 focus:border-[#0E6BA8] transition-all"
                      >
                        {(() => {
                          const selectedAddr = customerAddresses.find(
                            (a: any) => String(a.addressId || a.id) === String(configAddressId),
                          ) || customerAddresses.find((a: any) => a.isDefault) || customerAddresses[0];
                          const aLat = Number(selectedAddr?.latitude ?? selectedAddr?.lat);
                          const aLng = Number(selectedAddr?.longitude ?? selectedAddr?.lng);
                          const hasAddrCoords = Number.isFinite(aLat) && Number.isFinite(aLng) && (aLat !== 0 || aLng !== 0);

                          const storeMeta = new Map<string, { name: string; lat?: number; lng?: number }>();
                          for (const st of availableStores) {
                            const sid = String(st?.storeId || st?.id || '');
                            if (!sid) continue;
                            const stName = st.storeName || st.name || '';
                            if (/E2E |AUDIT STORE|TEST STORE/i.test(stName)) continue;
                            const sLat = Number(st?.latitude);
                            const sLng = Number(st?.longitude);
                            storeMeta.set(sid, {
                              name: stName || `Cửa hàng #${sid}`,
                              ...(Number.isFinite(sLat) && Number.isFinite(sLng) ? { lat: sLat, lng: sLng } : {}),
                            });
                          }
                          for (const p of availableProducts) {
                            if (!p.storeId) continue;
                            const sid = String(p.storeId);
                            if (!storeMeta.has(sid)) {
                              const sLat = Number((p as any).store?.latitude);
                              const sLng = Number((p as any).store?.longitude);
                              storeMeta.set(sid, {
                                name: (p as any).store?.name || (p as any).storeName || `Cửa hàng #${sid}`,
                                ...(Number.isFinite(sLat) && Number.isFinite(sLng) ? { lat: sLat, lng: sLng } : {}),
                              });
                            }
                          }

                          const options: Array<{ sid: string; label: string }> = [];
                          for (const [sid, meta] of storeMeta.entries()) {
                            if (hasAddrCoords) {
                              if (!Number.isFinite(meta.lat) || !Number.isFinite(meta.lng)) continue;
                              const dist = evaluateStoreDistance({ lat: aLat, lng: aLng }, { lat: meta.lat!, lng: meta.lng! });
                              if (!dist.isNearby) continue;
                              options.push({
                                sid,
                                label: dist.distanceKm != null ? `${meta.name} (${dist.distanceKm.toFixed(1)} km)` : meta.name,
                              });
                            } else {
                              options.push({ sid, label: meta.name });
                            }
                          }

                          if (options.length === 0) {
                            return (
                              <option value="" disabled>
                                {hasAddrCoords
                                  ? 'Không có cửa hàng nào trong bán kính 5 km'
                                  : 'Chưa có cửa hàng khả dụng'}
                              </option>
                            );
                          }
                          return options.map((opt) => (
                            <option key={opt.sid} value={opt.sid}>
                              {opt.label}
                            </option>
                          ));
                        })()}
                      </select>
                      {(() => {
                        const activeSid = String(configStoreId || configModalDevice.storeId || '');
                        const targetStore = availableStores.find((s: any) => String(s?.storeId || s?.id) === activeSid);
                        const selectedAddr = customerAddresses.find(
                          (a: any) => String(a.addressId || a.id) === String(configAddressId),
                        );
                        if (!targetStore || !selectedAddr) return null;
                        const sLat = Number(targetStore.latitude);
                        const sLng = Number(targetStore.longitude);
                        const aLat = Number(selectedAddr.latitude ?? selectedAddr.lat);
                        const aLng = Number(selectedAddr.longitude ?? selectedAddr.lng);
                        if (!Number.isFinite(sLat) || !Number.isFinite(sLng) || !Number.isFinite(aLat) || !Number.isFinite(aLng)) return null;
                        const dist = evaluateStoreDistance({ lat: aLat, lng: aLng }, { lat: sLat, lng: sLng });
                        if (dist.isNearby || dist.distanceKm == null) return null;
                        return (
                          <p className="mt-1.5 text-[11px] font-medium text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 rounded-md px-2.5 py-1.5">
                            Cửa hàng này cách địa chỉ đã chọn {dist.distanceKm.toFixed(1)} km (vượt bán kính 5 km khi bấm nút).
                          </p>
                        );
                      })()}
                    </div>

                    {/* 3 & 4. Sản phẩm và Số lượng trên cùng 1 hàng ngang */}
                    <div>
                      <div className="grid grid-cols-12 gap-3">
                        {/* Cột trái (col-span-8): Sản phẩm tự động đặt */}
                        <div className="col-span-8">
                          <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                            Sản phẩm tự động đặt
                          </label>
                          <select name="customerhomepage-select-6"
                            value={configProductId}
                            onChange={(e) => setConfigProductId(e.target.value)}
                            className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-slate-200/90 dark:border-zinc-800 text-slate-900 dark:text-white tabular-nums focus:outline-none focus:ring-2 focus:ring-[#0E6BA8]/20 focus:border-[#0E6BA8] transition-all"
                          >
                            <option value="">-- Chọn sản phẩm --</option>
                            {availableProducts.filter(p => String(p.storeId) === String(configStoreId || configModalDevice.storeId)).map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name} {p.unit ? `(${p.unit})` : ''} — {discountedPrice(p.price, discounts[p.id], discountNow).toLocaleString('vi-VN')} đ
                              </option>
                            ))}
                          </select>
                        </div>

                        {/* Cột phải (col-span-4): Số lượng bộ đếm [- 1 +] liền khối */}
                        <div className="col-span-4">
                          <label className="block text-sm font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                            Số lượng
                          </label>
                          <div className="flex items-center justify-between border border-slate-200 dark:border-zinc-800 rounded-lg h-10 px-1 bg-white dark:bg-zinc-900">
                            <motion.button
                              whileTap={{ scale: 0.9 }}
                              type="button"
                              onClick={() => setConfigQuantity((prev) => Math.max(1, prev - 1))}
                              className="hover:bg-slate-100 dark:hover:bg-zinc-800 rounded-md w-8 h-8 flex items-center justify-center text-slate-600 dark:text-slate-300 transition-colors cursor-pointer"
                            >
                              -
                            </motion.button>
                            <input
                              type="number"
                              min={1}
                              max={99}
                              aria-label="Số lượng sản phẩm"
                              value={configQuantity}
                              onChange={(e) => {
                                const raw = parseInt(e.target.value, 10);
                                if (Number.isNaN(raw)) {
                                  setConfigQuantity(1);
                                } else {
                                  setConfigQuantity(Math.max(1, Math.min(99, raw)));
                                }
                              }}
                              className="w-14 bg-transparent text-center font-medium tabular-nums text-slate-900 dark:text-white text-sm outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                            />
                            <motion.button
                              whileTap={{ scale: 0.9 }}
                              type="button"
                              onClick={() => setConfigQuantity((prev) => Math.min(99, prev + 1))}
                              className="hover:bg-slate-100 dark:hover:bg-zinc-800 rounded-md w-8 h-8 flex items-center justify-center text-slate-600 dark:text-slate-300 transition-colors cursor-pointer"
                            >
                              +
                            </motion.button>
                          </div>
                        </div>
                      </div>

                      {/* Dòng chú thích nhỏ bên dưới hàng */}
                      <p className="text-xs text-slate-400 dark:text-slate-500 mt-1.5">
                        Hệ thống sẽ tự động tạo đơn mặt hàng này ngay khi bạn nhấn nút vật lý.
                      </p>
                    </div>

                    {/* 4. Địa chỉ giao hàng riêng cho nút */}
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="block text-sm font-medium text-slate-700 dark:text-slate-300">
                          Địa chỉ giao hàng cho nút này
                        </label>
                        <Link
                          to="/customer/profile?tab=ADDRESSES"
                          className="text-xs font-medium text-[#0E6BA8] hover:underline"
                        >
                          Quản lý sổ địa chỉ
                        </Link>
                      </div>
                      <select name="customerhomepage-select-7"
                        value={configAddressId}
                        onChange={(e) => {
                          setConfigAddressId(e.target.value);
                          setConfigError(null);
                        }}
                        className="w-full px-3 py-2 text-sm rounded-lg bg-white dark:bg-zinc-900 border border-slate-200/90 dark:border-zinc-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0E6BA8]/20 focus:border-[#0E6BA8] transition-all"
                      >
                        {customerAddresses.length === 0 ? (
                          <option value="">Chưa có địa chỉ nào trong Sổ địa chỉ</option>
                        ) : (
                          customerAddresses.map((addr: any) => {
                            const aid = String(addr.addressId || addr.id);
                            const labelText =
                              addr.addressDetail ||
                              addr.fullAddress ||
                              [addr.streetAddress, addr.ward, addr.district, addr.city].filter(Boolean).join(', ') ||
                              `Địa chỉ #${aid}`;
                            const lat = Number(addr.latitude ?? addr.lat);
                            const lng = Number(addr.longitude ?? addr.lng);
                            const hasGps = Number.isFinite(lat) && Number.isFinite(lng) && (lat !== 0 || lng !== 0);
                            const tags = [
                              addr.isDefault || addr.is_default ? 'Mặc định' : '',
                              !hasGps ? 'Thiếu GPS' : '',
                            ]
                              .filter(Boolean)
                              .join(' · ');
                            return (
                              <option key={aid} value={aid}>
                                {tags ? `[${tags}] ` : ''}
                                {addr.recipientName ? `${addr.recipientName} — ` : ''}
                                {labelText}
                              </option>
                            );
                          })
                        )}
                      </select>
                    </div>

                    {/* 4. Khóa nút trẻ em (customerChildLock) */}
                    <div className="border-t border-slate-100 dark:border-zinc-800 pt-4 flex items-center justify-between">
                      <div>
                        <h4 className="text-sm font-medium text-slate-900 dark:text-white flex items-center gap-2">
                          <span>Khóa nút trẻ em</span>
                          {configChildLock && (
                            <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                              Đang khóa
                            </span>
                          )}
                        </h4>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          {configChildLock
                            ? 'Nút vật lý đang tạm ngừng nhận lệnh đặt. Bấm để mở lại cho phép đặt hàng.'
                            : 'Nút đang mở sẵn sàng. Bật khóa để tránh trẻ nhỏ hoặc vô tình bấm nút tạo đơn.'}
                        </p>
                      </div>
                      <motion.button
                        whileTap={{ scale: 0.92 }}
                        type="button"
                        onClick={async () => {
                          if (!configModalDevice) return;
                          const nextLock = !configChildLock;
                          setConfigChildLock(nextLock);
                          try {
                            await api.patch(`/devices/${configModalDevice.deviceId}`, {
                              canOrder: !nextLock,
                              customerChildLock: nextLock,
                            });
                            toast.success(nextLock ? 'Đã bật Khóa trẻ em cho nút' : 'Đã mở khóa trẻ em cho nút');
                            await fetchData(true);
                          } catch (err: any) {
                            setConfigChildLock(!nextLock);
                            toast.error(err.response?.data?.message || 'Không thể thay đổi trạng thái khóa trẻ em');
                          }
                        }}
                        aria-label="Khóa nút trẻ em"
                        title={configChildLock ? 'Bấm để mở khóa trẻ em' : 'Bấm để bật khóa trẻ em'}
                        className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${configChildLock ? 'bg-amber-500' : 'bg-slate-200 dark:bg-zinc-700'
                          }`}
                      >
                        <motion.span
                          layout
                          transition={{ type: 'spring', stiffness: 500, damping: 30 }}
                          className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 ${configChildLock ? 'translate-x-5' : 'translate-x-0'
                            }`}
                        />
                      </motion.button>
                    </div>
                  </div>

                  {/* Footer nút bấm */}
                  <div className="flex justify-end gap-2.5 pt-4 border-t border-slate-100 dark:border-zinc-800">
                    <button
                      type="button"
                      onClick={() => setConfigModalDevice(null)}
                      className="px-4 py-2 rounded-lg text-sm font-medium text-slate-600 dark:text-slate-300 bg-slate-100 hover:bg-slate-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 transition-colors cursor-pointer"
                    >
                      Hủy
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveConfig}
                      disabled={configLoading}
                      className="px-5 py-2 rounded-lg text-sm font-medium text-white bg-[#0E6BA8] hover:bg-[#0B5586] shadow-sm transition-all active:scale-[0.98] disabled:opacity-60 flex items-center justify-center gap-2 cursor-pointer"
                    >
                      {configLoading ? (
                        <>
                          <RefreshCw className="w-4 h-4 animate-spin" />
                          <span>Đang lưu...</span>
                        </>
                      ) : (
                        <span>Lưu cấu hình</span>
                      )}
                    </button>
                  </div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}

        {/* ========================================================================= */}
        {/* 5. UNCLAIM DEVICE CONFIRMATION MODAL                                     */}
        {/* ========================================================================= */}
        {createPortal(
          <AnimatePresence>
            {unclaimingDevice && (
              <motion.div
                key="unclaim-modal-wrapper"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                className="fixed inset-0 z-[110] flex items-center justify-center p-4 overscroll-contain responsive-modal overflow-y-auto"
              >
                {/* Backdrop */}
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  onClick={() => !unclaimLoading && setUnclaimingDevice(null)}
                  className="fixed inset-0 bg-slate-950/65 backdrop-blur-sm cursor-pointer"
                />

                {/* Dialog */}
                <motion.div
                  initial={{ opacity: 0, scale: 0.93, y: 16 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.95, y: 12 }}
                  transition={{ type: 'spring', damping: 28, stiffness: 350, mass: 0.8 }}
                  className="relative w-full max-w-md bg-white dark:bg-[#101014] rounded-2xl shadow-2xl p-6 border border-slate-200/90 dark:border-zinc-800 space-y-4 z-10"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200/60 dark:border-rose-900/50 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                      <Unlink2 className="w-5 h-5 stroke-[2]" />
                    </div>
                    <div>
                      <h3 className="text-base font-bold text-slate-900 dark:text-white">
                        Hủy liên kết nút bấm?
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-zinc-400">
                        Thiết bị: <span className="font-semibold text-slate-800 dark:text-zinc-200 tabular-nums">{unclaimingDevice.deviceId}</span>
                      </p>
                    </div>
                  </div>

                  <div className="text-xs text-slate-600 dark:text-zinc-300 leading-relaxed bg-slate-50 dark:bg-zinc-900/60 rounded-xl p-3 border border-slate-100 dark:border-zinc-800">
                    Nút <strong>"{unclaimingDevice.customName || unclaimingDevice.product?.name || 'Nút bấm'}"</strong> sẽ được gỡ khỏi danh sách thiết bị của gia đình bạn ngay lập tức. Sau khi gỡ, bạn hoặc người khác có thể quét mã QR trên nút để nhận lại quyền sở hữu bất cứ lúc nào.
                  </div>

                  <div className="flex items-center justify-end gap-2.5 pt-2">
                    <button
                      type="button"
                      disabled={unclaimLoading}
                      onClick={() => setUnclaimingDevice(null)}
                      className="px-4 py-2 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                    >
                      Giữ lại nút
                    </button>
                    <button
                      type="button"
                      disabled={unclaimLoading}
                      onClick={handleUnclaimSubmit}
                      className="px-4 py-2 rounded-lg text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 shadow-xs transition-all active:scale-[0.98] disabled:opacity-60 flex items-center gap-1.5 cursor-pointer"
                    >
                      {unclaimLoading ? (
                        <>
                          <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                          <span>Đang xử lý...</span>
                        </>
                      ) : (
                        <>
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Xác nhận hủy liên kết</span>
                        </>
                      )}
                    </button>
                  </div>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}

        {/* Apple-Style AirPods White Device Pairing Modal */}
        {showAirPodsModal && <Suspense fallback={<p role="status" className="fixed bottom-5 right-5 rounded-xl bg-white p-4 shadow-lg">Đang mở kết nối nút…</p>}><WhiteDeviceAirPodsModal
          isOpen={showAirPodsModal}
          onClose={() => setShowAirPodsModal(false)}
          availableProducts={availableProducts}
          onDeviceBound={() => {
            fetchData();
          }}
        /></Suspense>}

        {/* Customer Store Selector Modal (GPS Radius & Store Code Discovery) */}
        <CustomerStoreSelectorModal
          isOpen={showStoreModal}
          onClose={() => setShowStoreModal(false)}
          currentStoreCode={selectedStore?.code || 'STORE-NFHT4'}
          customerLocation={customerLocation}
          onStoreSelected={(store) => {
            setSelectedStore(store);
            try {
              localStorage.setItem('smart_order_customer_store', JSON.stringify(store));
            } catch { }
          }}
        />
      </div>

    </div>
  );
};
