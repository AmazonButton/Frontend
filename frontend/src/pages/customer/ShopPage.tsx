import { displayProductImage } from '../../data/productImages';
import { StoreInfoModal } from '../../components/customer/StoreInfoModal';
import { useProductDiscounts } from '../../hooks/useProductDiscounts';
import { discountedPrice } from '../../services/product-discounts';
import { DiscountPrice } from '../../components/products/DiscountPrice';
import { subscribeCatalogChanges } from '../../services/catalog-sync';
import React, { useEffect, useMemo, useState, useCallback, useRef } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import { ArrowRight, Banknote, CheckCircle2, Lock, MapPin, Minus, PackageCheck, Plus, RefreshCw, Search, ShoppingBag, ShoppingCart, Store, Trash2, Truck, X } from 'lucide-react';
import { api, apiSessionMarker, isTokenExpired } from '../../services/api';
import { getSocket } from '../../services/socket';
import { toast } from '../../context/ToastContext';
import { PayOSCancelRecoveryModal, PayOSRecoveryOrder } from '../../components/orders/PayOSCancelRecoveryModal';
import { PayOSOrderQrModal } from '../../components/orders/PayOSOrderQrModal';
import { normalizeOrder, publishOrderEvent } from '../../services/order-events';
import { StorefrontReceipt } from '../../components/orders/StorefrontReceipt';
import { MarketplaceReceipt } from '../../components/orders/MarketplaceReceipt';
import {
  checkoutAcrossStores,
  extractStoreOrderError,
  groupCartByStore,
  hasPendingMarketplaceCheckout,
  STORE_ORDER_BLOCKED_CODES,
} from '../../services/marketplace-checkout';
import type { MarketplaceCheckoutResult } from '../../services/marketplace-checkout';
import { Order } from '../../types';
import { getShippingContactErrors, normalizeShippingContact, ShippingContactField } from '../../services/shipping-contact-validation';

import { DeliveryAddressMap } from '../../components/orders/DeliveryAddressMap';
import { readDeliveryLocation, type DeliveryLocation } from '../../services/delivery-location';
import {
  resolveStoreCoordinates,
  evaluateStoreDistance,
  type StoreDistanceInfo,
} from '../../services/store-distance';
import { useAuth } from '../../context/AuthContext';
import { PageBackButton } from '../../components/common/PageBackButton';

const deliveryHeroBackground = '/assets/products/delivery-hero-pastel.png';

type Product = { id: string; storeId: string; name: string; brand: string; category: string; unit: string; price: number; stock: number; reservedStock: number; imageUrl?: string; store: { id: string; name: string } };
type CartLine = { product: Product; quantity: number; selected: boolean };
const CART_KEY = 'sob_storefront_cart_v1';
const vndFormatter = new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND', maximumFractionDigits: 0 });
const money = (value: number) => vndFormatter.format(value);

const loadCart = (): CartLine[] => {
  try {
    const saved = JSON.parse(localStorage.getItem(CART_KEY) || '[]');
    return Array.isArray(saved) ? saved.map((line) => ({ ...line, selected: line.selected !== false })) : [];
  } catch {
    return [];
  }
};

const getInitialStorefrontCatalog = (): Product[] => {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      const raw = window.sessionStorage.getItem('sob_cached_catalog_v1') || window.localStorage?.getItem?.('sob_cached_catalog_v1');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    }
  } catch {}
  return [];
};

export const ShopPage: React.FC = () => {
  const { user } = useAuth();
  const reduceMotion = useReducedMotion();
  const location = useLocation();
  const [products, setProducts] = useState<Product[]>(getInitialStorefrontCatalog);
  const [cart, setCart] = useState<CartLine[]>(loadCart);
  const discountProductIds = useMemo(
    () => [...products.map((product) => product.id), ...cart.map((line) => line.product.id)],
    [products, cart]
  );
  const { discounts, now: discountNow } = useProductDiscounts(discountProductIds);
  const currentPrices = useMemo(() => new Map(products.map((product) => [product.id, product.price])), [products]);
  const cartByProductId = useMemo(() => new Map(cart.map((item) => [item.product.id, item])), [cart]);
  const basePrice = useCallback((product: Product) => currentPrices.get(product.id) ?? product.price, [currentPrices]);
  const salePrice = useCallback((product: Product) => discountedPrice(basePrice(product), discounts[product.id], discountNow), [basePrice, discounts, discountNow]);
  const [search, setSearch] = useState(() => {
    if (typeof window !== 'undefined') {
      return new URLSearchParams(window.location.search).get('search') || '';
    }
    return '';
  });
  const [category, setCategory] = useState('Tất cả');
  const [loading, setLoading] = useState(() => products.length === 0);
  const [error, setError] = useState('');
  const [cartOpen, setCartOpen] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [payosModalData, setPayosModalData] = useState<{
    orderId: string;
    orderNumber: string;
    amount: number;
    qrCode?: string;
    checkoutUrl?: string;
    paymentLinkId?: string;
    order?: Order;
  } | null>(null);
  const [flyingProduct, setFlyingProduct] = useState<{ product: Product; x: number; y: number; targetX: number; targetY: number; reverse?: boolean } | null>(null);
  const isCustomerLoggedIn = typeof window !== 'undefined' && Boolean(localStorage.getItem('smart_order_token'));
  const [form, setForm] = useState({
    customerName: '',
    customerPhone: '',
    deliveryAddress: '',
    paymentMethod: isCustomerLoggedIn ? 'PAYOS' : 'CASH_ON_DELIVERY',
  });
  const addressSelectionVersion = useRef(0);
  const [distancesLoading, setDistancesLoading] = useState(false);
  const [deliveryLocation, setDeliveryLocation] = useState<DeliveryLocation | null>(null);
  const [savedAddresses, setSavedAddresses] = useState<any[]>([]);
  const [selectedSavedAddressId, setSelectedSavedAddressId] = useState<string>('');
  const [isManualAddress, setIsManualAddress] = useState<boolean>(false);
  const [showAddressModal, setShowAddressModal] = useState<boolean>(false);
  const [confirmAddressOpen, setConfirmAddressOpen] = useState<boolean>(false);
  const [deliveryQuote, setDeliveryQuote] = useState<{
    status: 'idle' | 'loading' | 'eligible' | 'out_of_range' | 'missing_coords' | 'unavailable';
    distanceKm?: number;
    maxDistanceKm?: number;
    message?: string;
  }>({ status: 'idle' });
  const [storeDistances, setStoreDistances] = useState<Record<string, StoreDistanceInfo>>({});
  const [onlyNearby, setOnlyNearby] = useState(false);
  const [coordMissingPrompt, setCoordMissingPrompt] = useState(false);
  const [cartBump, setCartBump] = useState(false);
  const [selectedStoreInfo, setSelectedStoreInfo] = useState<any | null>(null);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [recoveryOrder, setRecoveryOrder] = useState<PayOSRecoveryOrder | null>(null);
  const [receipt, setReceipt] = useState<Order | null>(null);
  const cancelledPayosOrderIdRef = React.useRef<string | null>(null);
  const [marketplaceResult, setMarketplaceResult] = useState<MarketplaceCheckoutResult | null>(null);
  const [rejectedStoreAlert, setRejectedStoreAlert] = useState<{ storeId: string; storeName: string; message: string; errorCode?: string } | null>(null);
  const removeStoreFromCart = (storeIdToRemove: string) => {
    setCart((old) => old.filter((line) => String(line.product.storeId) !== String(storeIdToRemove)));
    setRejectedStoreAlert((prev) => (prev && prev.storeId === String(storeIdToRemove) ? null : prev));
    setMarketplaceResult((prev) =>
      prev ? { ...prev, failed: prev.failed.filter((f) => String(f.storeId) !== String(storeIdToRemove)) } : null
    );
    setNotice('Đã xóa các sản phẩm của cửa hàng không còn nhận đơn khỏi giỏ hàng.');
  };
  const [contactTouched, setContactTouched] = useState<Record<ShippingContactField, boolean>>({ customerName: false, customerPhone: false, deliveryAddress: false });
  const contactErrors = getShippingContactErrors(form);
  const visibleContactError = (field: ShippingContactField) => contactTouched[field] ? contactErrors[field] : undefined;
  const touchContact = (field: ShippingContactField) => setContactTouched((previous) => ({ ...previous, [field]: true }));

  useEffect(() => { localStorage.setItem(CART_KEY, JSON.stringify(cart)); window.dispatchEvent(new Event('sob_cart_updated')); }, [cart]);

  useEffect(() => {
    const openCart = () => setCartOpen(true);
    window.addEventListener('sob_open_cart', openCart);
    return () => window.removeEventListener('sob_open_cart', openCart);
  }, []);

  const scrollToCatalog = () => {
    const catalogElement = document.getElementById('storefront-catalog');
    if (!catalogElement) return;
    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const headerOffset = 76;
    const elementPosition = catalogElement.getBoundingClientRect().top;
    const offsetPosition = elementPosition + window.pageYOffset - headerOffset;
    window.scrollTo({
      top: offsetPosition,
      behavior: prefersReducedMotion ? 'auto' : 'smooth',
    });
  };
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const searchParam = params.get('search');
    if (searchParam !== null) {
      setSearch(searchParam);
      const timer = setTimeout(() => {
        scrollToCatalog();
      }, 150);
      return () => clearTimeout(timer);
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
    const status = params.get('payos_status');
    const isCancelledPayOS = status === 'cancelled' || params.get('cancel') === 'true' || params.get('status') === 'CANCELLED';
    const orderIdParam = params.get('orderId') || params.get('orderCode');

    if (params.get('cart') === 'open') setCartOpen(true);
    if (status === 'success') {
      const effectiveOrderId = orderIdParam;
      if (effectiveOrderId) {
        api.get(`/orders/${effectiveOrderId}`)
          .then((res) => {
            const raw = res.data?.data || res.data;
            if (raw) {
              const normalized = normalizeOrder(raw);
              setReceipt({
                ...normalized,
                paymentStatus: 'PAID',
              });
              setNotice(`Đơn hàng #${normalized.orderNumber} đã thanh toán PayOS thành công! Cửa hàng đang chuẩn bị sản phẩm.`);
            }
          })
          .catch(() => {
            setNotice('PayOS đã xác nhận thanh toán thành công! Bạn có thể kiểm tra chi tiết trong Lịch sử đơn hàng.');
          });
      } else {
        setNotice('PayOS đã xác nhận thanh toán thành công!');
      }
      try {
        window.history.replaceState({}, '', window.location.pathname);
      } catch {}
    }
    if (isCancelledPayOS) {
      let pendingData: PayOSRecoveryOrder | null = null;
      try {
        const cached = sessionStorage.getItem('pending_payos_order');
        if (cached) {
          const parsed = JSON.parse(cached);
          if (!orderIdParam || String(parsed.orderId) === String(orderIdParam)) {
            pendingData = parsed;
          }
        }
      } catch {}

      const effectiveOrderId = orderIdParam || pendingData?.orderId;
      if (effectiveOrderId) {
        api.get(`/orders/${effectiveOrderId}`)
          .then((res) => {
            const rawServerOrder = res.data?.data || res.data;
            const serverOrder = rawServerOrder ? normalizeOrder(rawServerOrder) : null;
            if (serverOrder && serverOrder.orderStatus !== 'CANCELLED' && serverOrder.paymentStatus !== 'PAID') {
              setRecoveryOrder({
                orderId: serverOrder.id || serverOrder.orderId || effectiveOrderId,
                orderNumber: serverOrder.orderNumber || serverOrder.orderCode || pendingData?.orderNumber,
                totalAmount: serverOrder.totalAmount || pendingData?.totalAmount,
                customerName: serverOrder.customerName || pendingData?.customerName,
                customerPhone: serverOrder.customerPhone || pendingData?.customerPhone,
                items: serverOrder.items?.map((it: any) => ({
                  productName: it.productName || it.name,
                  quantity: it.quantity,
                  price: it.price || it.unitPrice,
                })) || pendingData?.items,
                createdAt: serverOrder.createdAt || pendingData?.createdAt,
              });
            }
          })
          .catch(() => {
            if (pendingData) {
              setRecoveryOrder(pendingData);
            }
          });
      } else if (pendingData) {
        setRecoveryOrder(pendingData);
      }

      setNotice('Bạn vừa rời cổng thanh toán PayOS. Đơn hàng của bạn đang được giữ ở trạng thái Chờ thanh toán.');
      try {
        window.history.replaceState({}, '', window.location.pathname);
      } catch {}
    }
  }, [location.search]);
  const fetchCatalog = useCallback((forceFresh = false) => {
    api.get('/products/storefront/catalog', {
      params: { search: search.trim() || undefined },
      ...(forceFresh ? { headers: { 'x-no-cache': '1' } } : {}),
    })
      .then(({ data }) => {
        const list = (data.data || []).map((p: any) => ({
          ...p,
          category: typeof p.category === 'object' && p.category !== null
            ? (p.category.categoryName || p.category.name || 'Nhu yếu phẩm')
            : (typeof p.category === 'string' ? p.category : 'Nhu yếu phẩm'),
        }));
        setProducts((previous) => JSON.stringify(previous) === JSON.stringify(list) ? previous : list);
        if (!search.trim()) {
          try {
            if (typeof window !== 'undefined' && window.sessionStorage) {
              window.sessionStorage.setItem('sob_cached_catalog_v1', JSON.stringify(list));
              window.localStorage?.setItem?.('sob_cached_catalog_v1', JSON.stringify(list));
            }
          } catch {}
        }
      })
      .catch(() => { setError('Không tải được sản phẩm. Vui lòng thử lại sau.'); })
      .finally(() => { setLoading(false); });
  }, [search]);

  useEffect(() => {
    if (products.length === 0) setLoading(true);
    if (!search.trim()) {
      fetchCatalog();
      return;
    }
    const timer = window.setTimeout(() => {
      fetchCatalog();
    }, 220);
    return () => window.clearTimeout(timer);
  }, [fetchCatalog, search]);

  useEffect(() => {
    const socket = getSocket();
    const handleProductToast = (payload: any) => {
      const pName = payload?.product?.name || payload?.product?.productName;
      if (pName) {
        toast.info(`Cửa hàng vừa cập nhật: ${pName}!`, { title: 'Hàng mới trên kệ 🛍️', duration: 4000 });
      }
    };
    const unsubscribeCatalog = subscribeCatalogChanges(socket, () => fetchCatalog(true));
    socket.on('PRODUCT_CREATED', handleProductToast);
    socket.on('PRODUCT_UPDATED', handleProductToast);
    socket.on('CATALOG_UPDATED', handleProductToast);
    return () => {
      unsubscribeCatalog();
      socket.off('PRODUCT_CREATED', handleProductToast);
      socket.off('PRODUCT_UPDATED', handleProductToast);
      socket.off('CATALOG_UPDATED', handleProductToast);
    };
  }, [fetchCatalog]);

  useEffect(() => {
    const socket = getSocket();
    const handleOrderPaymentUpdate = (payload: any) => {
      const incoming = payload?.order || payload;
      const pId = String(incoming?.orderId || incoming?.id || '');
      const pCode = String(incoming?.orderNumber || incoming?.orderCode || '');
      setReceipt((prev) => {
        if (!prev) return prev;
        const currentId = String(prev.id);
        const currentCode = String(prev.orderNumber || prev.id);
        if ((pId && currentId === pId) || (pCode && currentCode === pCode)) {
          return {
            ...prev,
            paymentStatus: incoming?.paymentStatus || 'PAID',
            status: incoming?.orderStatus || incoming?.status || (prev.status === 'PENDING' ? 'CONFIRMED' : prev.status),
            orderStatus: incoming?.orderStatus || incoming?.status || (prev.orderStatus === 'PENDING' ? 'CONFIRMED' : prev.orderStatus),
          };
        }
        return prev;
      });
    };
    socket.on('ORDER_PAYMENT_CONFIRMED', handleOrderPaymentUpdate);
    socket.on('ORDER_STATUS_CHANGED', handleOrderPaymentUpdate);
    return () => {
      socket.off('ORDER_PAYMENT_CONFIRMED', handleOrderPaymentUpdate);
      socket.off('ORDER_STATUS_CHANGED', handleOrderPaymentUpdate);
    };
  }, []);

  useEffect(() => {
    if (!receipt || ['PAID', 'COMPLETED', 'SUCCESS', 'SUCCEEDED'].includes(String(receipt.paymentStatus || '').toUpperCase())) return;
    let active = true;
    const syncReceiptPayment = async () => {
      try {
        const res = await api.get(`/orders/${receipt.id}`);
        const data = res.data?.data || res.data;
        if (active && ['PAID', 'COMPLETED', 'SUCCESS', 'SUCCEEDED'].includes(String(data?.paymentStatus || '').toUpperCase())) {
          setReceipt((prev) => (prev ? { ...prev, paymentStatus: 'PAID', status: data.orderStatus || data.status || prev.status, orderStatus: data.orderStatus || data.status || prev.orderStatus } : null));
        }
      } catch {}
    };
    void syncReceiptPayment();
    const interval = setInterval(() => void syncReceiptPayment(), 4000);
    return () => { active = false; clearInterval(interval); };
  }, [receipt?.id, receipt?.paymentStatus]);

  useEffect(() => {
    if (!isCustomerLoggedIn || user?.role !== 'CUSTOMER') return;
    let active = true;
    const fetchAddresses = () => {
      const selectionVersion = addressSelectionVersion.current;
      api.get('/customer-addresses')
        .then(async (res) => {
          const list = res.data?.data ?? res.data ?? [];
          if (active && selectionVersion === addressSelectionVersion.current && Array.isArray(list) && list.length > 0) {
            setSavedAddresses(list);
            const defaultAddr = selectedSavedAddressId
              ? list.find((a: any) => String(a.id || a.addressId || a.customerAddressId) === selectedSavedAddressId)
              : list.find((a: any) => a.isDefault || a.is_default) || list[0];
            if (defaultAddr && !isManualAddress) {
              const idVal = String(defaultAddr.id || defaultAddr.addressId || defaultAddr.customerAddressId);
              setSelectedSavedAddressId(idVal);
              const text = defaultAddr.addressDetail || defaultAddr.fullAddress || [defaultAddr.streetAddress || defaultAddr.addressLine, defaultAddr.ward, defaultAddr.district, defaultAddr.city].filter(Boolean).join(', ') || defaultAddr.address_detail || '';
              setForm((prev) => ({
                ...prev,
                deliveryAddress: text || prev.deliveryAddress,
                customerName: defaultAddr.recipientName || defaultAddr.recipient_name || prev.customerName,
                customerPhone: defaultAddr.phone || defaultAddr.recipientPhone || prev.customerPhone,
              }));
              const savedPoint = readDeliveryLocation(defaultAddr.latitude ?? defaultAddr.lat, defaultAddr.longitude ?? defaultAddr.lng);
              let lat = savedPoint?.lat ?? NaN;
              let lng = savedPoint?.lng ?? NaN;
              if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) {
                const resolved = await resolveStoreCoordinates({ address: text });
                if (resolved) {
                  lat = resolved.lat;
                  lng = resolved.lng;
                }
              }
              if (active && selectionVersion === addressSelectionVersion.current && Number.isFinite(lat) && Number.isFinite(lng) && (lat !== 0 || lng !== 0)) {
                setDeliveryLocation((previous) => previous?.lat === lat && previous?.lng === lng ? previous : { lat, lng });
              }
            }
          }
        })
        .catch(() => {});
    };

    fetchAddresses();
    window.addEventListener('sob_default_address_changed', fetchAddresses);
    const handleAddressStorage = (event: StorageEvent) => {
      if (event.key === 'sob_last_address_update' || event.key === null) fetchAddresses();
    };
    window.addEventListener('storage', handleAddressStorage);
    window.addEventListener('focus', fetchAddresses);
    return () => {
      active = false;
      window.removeEventListener('sob_default_address_changed', fetchAddresses);
      window.removeEventListener('storage', handleAddressStorage);
      window.removeEventListener('focus', fetchAddresses);
    };
  }, [isCustomerLoggedIn, user?.role, selectedSavedAddressId, isManualAddress]);

  // Compute Store Distances for all products in catalog
  useEffect(() => {
    if (!deliveryLocation) {
      setDistancesLoading(false);
      setStoreDistances({});
      return;
    }

    let active = true;
    const selectionVersion = addressSelectionVersion.current;
    setDistancesLoading(true);
    const computeDistances = async () => {
      const uniqueStores = new Map<string, any>();
      products.forEach((p) => {
        if (p.storeId && !uniqueStores.has(String(p.storeId))) {
          uniqueStores.set(String(p.storeId), {
            id: p.storeId,
            name: p.store?.name,
            address: (p.store as any)?.address,
            latitude: (p.store as any)?.latitude,
            longitude: (p.store as any)?.longitude,
          });
        }
      });

      if (uniqueStores.size === 0) { setDistancesLoading(false); return; }

      const results: Record<string, StoreDistanceInfo> = {};
      const entries = Array.from(uniqueStores.entries());

      await Promise.all(
        entries.map(async ([storeId, storeData]) => {
          try {
            const coords = await resolveStoreCoordinates(storeData);
            const distInfo = evaluateStoreDistance(deliveryLocation, coords);
            results[storeId] = distInfo;
          } catch {
            results[storeId] = evaluateStoreDistance(deliveryLocation, null);
          }
        })
      );

      if (active && selectionVersion === addressSelectionVersion.current) {
        setDistancesLoading(false);
        setStoreDistances(results);
      }
    };

    void computeDistances();
    return () => {
      active = false;
    };
  }, [products, deliveryLocation]);

  const categories = useMemo(() => ['Tất cả', ...Array.from(new Set(products.map((p) => p.category).filter(Boolean)))], [products]);
  const shownProducts = useMemo(
    () => products.filter((p) => {
      const matchCat = category === 'Tất cả' || p.category === category;
      if (!matchCat) return false;
      if (onlyNearby) {
        const d = storeDistances[String(p.storeId)];
        return d ? d.isNearby : false;
      }
      return true;
    }),
    [products, category, onlyNearby, storeDistances]
  );
  const cartCount = cart.reduce((sum, line) => sum + line.quantity, 0);
  const selectedCart = useMemo(() => cart.filter((line) => line.selected !== false), [cart]);
  const selectedCount = selectedCart.reduce((sum, line) => sum + line.quantity, 0);
  const subtotal = selectedCart.reduce((sum, line) => sum + basePrice(line.product) * line.quantity, 0);
  const total = selectedCart.reduce((sum, line) => sum + salePrice(line.product) * line.quantity, 0);
  const savings = subtotal - total;
  const selectedStore = selectedCart[0]?.product.storeId;

  useEffect(() => {
    if (!checkoutOpen || !selectedStore) {
      setDeliveryQuote({ status: 'idle' });
      return;
    }
    const addrText = form.deliveryAddress.trim();
    const effectiveLocation = deliveryLocation || (() => {
      const sa = savedAddresses.find(
        (a) => String(a.addressId || a.id || a.customerAddressId) === String(selectedSavedAddressId)
      );
      if (sa?.latitude != null && sa?.longitude != null) {
        return { lat: Number(sa.latitude), lng: Number(sa.longitude) };
      }
      return null;
    })();

    if (!effectiveLocation && addrText.length < 6) {
      setDeliveryQuote({ status: 'idle' });
      return;
    }

    if (!effectiveLocation) {
      setDeliveryQuote({
        status: 'missing_coords',
        message: 'Địa chỉ chưa có tọa độ GPS (bắt buộc để tính bán kính 5 km)',
      });
      return;
    }

    let active = true;
    const timer = window.setTimeout(async () => {
      if (!active) return;
      setDeliveryQuote((prev) => ({ ...prev, status: 'loading' }));

      try {
        // 1. Resolve store coordinates
        let storeCoords: { lat: number; lng: number } | null = null;
        try {
          const storeRes = await api.get('/stores', { params: { limit: 50 } });
          const storeList = storeRes.data?.data?.items || storeRes.data?.data || [];
          const matched = storeList.find(
            (s: any) => String(s.storeId || s.id) === String(selectedStore)
          );
          if (matched?.latitude != null && matched?.longitude != null) {
            storeCoords = { lat: Number(matched.latitude), lng: Number(matched.longitude) };
          }
        } catch {
          // fallback: try finding from product object
        }

        if (!active) return;

        if (!storeCoords) {
          // Store doesn't have GPS in DB yet: allow graceful acceptance
          setDeliveryQuote({
            status: 'eligible',
            distanceKm: undefined,
            maxDistanceKm: 5,
            message: 'Cửa hàng đang xử lý theo bán kính khu vực.',
          });
          return;
        }

        // 2. Calculate distance via Goong Distance Matrix (or Haversine fallback)
        let distanceKm: number | null = null;
        const key = import.meta.env.VITE_GOONG_API_KEY?.trim();
        if (key) {
          try {
            const url = `https://rsapi.goong.io/DistanceMatrix?origins=${storeCoords.lat},${storeCoords.lng}&destinations=${effectiveLocation.lat},${effectiveLocation.lng}&vehicle=bike&api_key=${key}`;
            const matrixRes = await fetch(url, { signal: AbortSignal.timeout(5000) });
            if (matrixRes.ok) {
              const matrixData = await matrixRes.json();
              const elem = matrixData.rows?.[0]?.elements?.[0];
              if (elem && elem.status === 'OK' && typeof elem.distance?.value === 'number') {
                distanceKm = Math.round((elem.distance.value / 1000) * 10) / 10;
              }
            }
          } catch {
            // fallback to Haversine below
          }
        }

        if (distanceKm === null) {
          // Haversine Great Circle distance
          const R = 6371;
          const dLat = ((effectiveLocation.lat - storeCoords.lat) * Math.PI) / 180;
          const dLon = ((effectiveLocation.lng - storeCoords.lng) * Math.PI) / 180;
          const a =
            Math.sin(dLat / 2) * Math.sin(dLat / 2) +
            Math.cos((storeCoords.lat * Math.PI) / 180) *
              Math.cos((effectiveLocation.lat * Math.PI) / 180) *
              Math.sin(dLon / 2) *
              Math.sin(dLon / 2);
          distanceKm = Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 10) / 10;
        }

        if (!active) return;

        const maxDistanceKm = 5;
        const eligible = distanceKm <= maxDistanceKm;
        setDeliveryQuote({
          status: eligible ? 'eligible' : 'out_of_range',
          distanceKm,
          maxDistanceKm,
          message: eligible
            ? undefined
            : `Khoảng cách giao hàng là ${distanceKm.toFixed(1)} km, vượt quá bán kính giao hàng 5 km của cửa hàng.`,
        });
      } catch {
        if (!active) return;
        setDeliveryQuote({ status: 'unavailable' });
      }
    }, 400);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [checkoutOpen, selectedStore, form.deliveryAddress, deliveryLocation, selectedSavedAddressId, savedAddresses]);

  const currentSelectedAddress = useMemo(() => {
    if (isManualAddress || !selectedSavedAddressId) return null;
    return savedAddresses.find(
      (a) => String(a.id || a.addressId || a.customerAddressId) === String(selectedSavedAddressId)
    ) || null;
  }, [isManualAddress, selectedSavedAddressId, savedAddresses]);

  const handleSelectSavedAddress = async (addr: any) => {
    const selectionVersion = ++addressSelectionVersion.current;
    setDeliveryLocation(null);
    setStoreDistances({});
    setDistancesLoading(true);
    const idVal = String(addr.id || addr.addressId || addr.customerAddressId);
    setSelectedSavedAddressId(idVal);
    setIsManualAddress(false);
    const text = addr.addressDetail || addr.fullAddress || [addr.streetAddress || addr.addressLine, addr.ward, addr.district, addr.city].filter(Boolean).join(', ') || addr.address_detail || '';
    setForm((prev) => ({
      ...prev,
      deliveryAddress: text || prev.deliveryAddress,
      customerName: addr.recipientName || addr.recipient_name || prev.customerName,
      customerPhone: addr.phone || addr.recipientPhone || prev.customerPhone,
    }));
    const savedPoint = readDeliveryLocation(addr.latitude ?? addr.lat, addr.longitude ?? addr.lng);
    let lat = savedPoint?.lat ?? NaN;
    let lng = savedPoint?.lng ?? NaN;
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) {
      const resolved = await resolveStoreCoordinates({ address: text });
      if (resolved) {
        lat = resolved.lat;
        lng = resolved.lng;
      }
    }
    if (selectionVersion !== addressSelectionVersion.current) return;
    if (Number.isFinite(lat) && Number.isFinite(lng) && (lat !== 0 || lng !== 0)) {
      setDeliveryLocation({ lat, lng });
    } else {
      setDeliveryLocation(null);
      setDistancesLoading(false);
    }
    setCoordMissingPrompt(false);
    setShowAddressModal(false);
  };

  const handleMakeAddressDefault = async (addr: any) => {
    const idVal = String(addr.id || addr.addressId || addr.customerAddressId);
    try {
      await api.patch(`/customer-addresses/${idVal}`, { isDefault: true });
      toast.success('Đã đặt làm địa chỉ giao hàng mặc định.');
      setSavedAddresses((prev) =>
        prev.map((a) => {
          const aId = String(a.id || a.addressId || a.customerAddressId);
          return { ...a, isDefault: aId === idVal };
        })
      );
      await handleSelectSavedAddress({ ...addr, isDefault: true });
      window.dispatchEvent(new CustomEvent('sob_default_address_changed', { detail: { addressId: idVal } }));
      try { localStorage.setItem('sob_last_address_update', String(Date.now())); } catch {}
    } catch {
      toast.error('Không thể đặt địa chỉ mặc định lúc này.');
    }
  };

  const handleUseNewAddress = () => {
    ++addressSelectionVersion.current;
    setStoreDistances({});
    setDistancesLoading(false);
    setIsManualAddress(true);
    setSelectedSavedAddressId('');
    setDeliveryLocation(null);
    setForm((prev) => ({
      ...prev,
      deliveryAddress: '',
    }));
    setShowAddressModal(false);
  };

  const handleRevertToSaved = () => {
    setIsManualAddress(false);
    const defaultAddr = savedAddresses.find((a: any) => a.isDefault || a.is_default) || savedAddresses[0];
    if (defaultAddr) {
      handleSelectSavedAddress(defaultAddr);
    }
  };

  const cartGroups = useMemo(() => groupCartByStore(cart), [cart]);
  const selectedGroups = useMemo(() => groupCartByStore(selectedCart), [selectedCart]);
  // The existing API validates each store's order separately during checkout.
  const cartStore: string | undefined = undefined;
  const changeQuantity = (product: Product, delta: number) => setCart((old) => {
    const line = old.find((item) => item.product.id === product.id);
    if (!line && delta > 0) {
      return [...old, { product, quantity: 1, selected: true }];
    }
    return old.map((item) => item.product.id === product.id ? { ...item, quantity: Math.max(0, item.quantity + delta) } : item).filter((item) => item.quantity > 0);
  });
  const removeCartItem = (productId: string) => setCart((old) => old.filter((item) => item.product.id !== productId));
  const decreaseQuantityWithAnimation = (product: Product, event: React.MouseEvent<HTMLButtonElement>) => {
    const source = event.currentTarget.getBoundingClientRect();
    const target = document.querySelector<HTMLElement>(`[data-product-card="${CSS.escape(String(product.id))}"]`);
    const destination = target?.getBoundingClientRect();
    if (destination) setFlyingProduct({ product, x: source.left + source.width / 2, y: source.top + source.height / 2, targetX: destination.left + Math.min(destination.width / 2, 80), targetY: destination.top + Math.min(destination.height / 2, 80), reverse: true });
    changeQuantity(product, -1);
    setCartBump(true);
    window.setTimeout(() => setCartBump(false), 400);
  };
  const toggleCartSelection = (product: Product) => setCart((old) => {
    const target = old.find((line) => line.product.id === product.id);
    if (!target || target.selected) return old.map((line) => line.product.id === product.id ? { ...line, selected: false } : line);
    return old.map((line) => line.product.id === product.id ? { ...line, selected: true } : line);
  });
  const buyNow = (product: Product) => {
    setCart((old) => {
      const current = old.find((line) => line.product.id === product.id);
      if (current) return old.map((line) => line.product.id === product.id ? { ...line, selected: true, quantity: Math.min(product.stock - product.reservedStock, line.quantity + 1) } : { ...line, selected: false });
      return [...old.map((line) => ({ ...line, selected: false })), { product, quantity: 1, selected: true }];
    });
    setCartOpen(true);
  };
  const addWithAnimation = (product: Product, event: React.MouseEvent<HTMLButtonElement>) => {
    changeQuantity(product, 1);
    const target = document.querySelector<HTMLElement>('[data-cart-target="true"]');
    const rect = target?.getBoundingClientRect();
    setFlyingProduct({ product, x: event.clientX, y: event.clientY, targetX: rect ? rect.left + rect.width / 2 : window.innerWidth - 32, targetY: rect ? rect.top + rect.height / 2 : 32 });
    setCartBump(true);
    setTimeout(() => setCartBump(false), 400);
  };

  const executeCheckout = async () => {
    if (busy) return;
    const effectiveAddress =
      form.deliveryAddress.trim() ||
      (currentSelectedAddress
        ? (currentSelectedAddress.addressDetail ||
            currentSelectedAddress.fullAddress ||
            [currentSelectedAddress.streetAddress || currentSelectedAddress.addressLine, currentSelectedAddress.ward, currentSelectedAddress.district, currentSelectedAddress.city].filter(Boolean).join(', ') ||
            currentSelectedAddress.address_detail ||
            '')
        : '');
    const normalizedForm = effectiveAddress && effectiveAddress !== form.deliveryAddress
      ? { ...form, deliveryAddress: effectiveAddress }
      : form;
    const contact = normalizeShippingContact(normalizedForm);
    const errors = getShippingContactErrors(normalizedForm);
    setContactTouched({ customerName: true, customerPhone: true, deliveryAddress: true });
    const invalidField = (Object.keys(errors) as ShippingContactField[])[0];
    if (invalidField) {
      setNotice(errors[invalidField] || 'Vui lòng kiểm tra thông tin người nhận.');
      document.getElementById(`checkout-${invalidField}`)?.focus();
      return;
    }
    const cart = selectedCart;
    const checkoutGroups = groupCartByStore(selectedCart);
    if (!selectedCart.length) { setNotice('Hãy chọn ít nhất một sản phẩm để thanh toán.'); return; }
    if (selectedCart.some((line) => !/^\d+$/.test(String(line.product.id)) || !/^\d+$/.test(String(line.product.storeId)))) {
      setCart((old) => old.filter((line) => !line.selected));
      setCheckoutOpen(false);
      setCartOpen(false);
      setNotice('Giỏ hàng có sản phẩm cũ không còn tồn tại trên hệ thống. Giỏ hàng đã được làm mới; vui lòng chọn lại sản phẩm thực tế.');
      return;
    }
    const token = typeof window !== 'undefined' ? localStorage.getItem('smart_order_token') : null;
    if (form.paymentMethod === 'PAYOS' && (!token || isTokenExpired(token))) {
      setNotice('Cổng thanh toán trực tuyến PayOS yêu cầu tài khoản khách hàng. Quý khách vui lòng đăng nhập hoặc chọn "Tiền mặt khi nhận hàng (COD)" để hoàn tất đơn ngay.');
      return;
    }

    const rawAddrId = currentSelectedAddress && !isManualAddress
      ? (currentSelectedAddress.id || currentSelectedAddress.addressId || currentSelectedAddress.customerAddressId)
      : undefined;
    const parsedAddrId = rawAddrId !== undefined && rawAddrId !== null && String(rawAddrId).trim() !== ''
      ? (/^\d+$/.test(String(rawAddrId)) ? Number(rawAddrId) : String(rawAddrId))
      : undefined;
    const rawLat = deliveryLocation?.lat ?? (currentSelectedAddress && !isManualAddress ? Number(currentSelectedAddress.latitude ?? currentSelectedAddress.lat) : NaN);
    const rawLng = deliveryLocation?.lng ?? (currentSelectedAddress && !isManualAddress ? Number(currentSelectedAddress.longitude ?? currentSelectedAddress.lng) : NaN);
    const hasValidCoords = Number.isFinite(rawLat) && Number.isFinite(rawLng) && (rawLat !== 0 || rawLng !== 0);
    const shippingGeo: { addressId?: number | string; latitude?: number; longitude?: number } = {
      ...(parsedAddrId !== undefined ? { addressId: parsedAddrId } : {}),
      ...(hasValidCoords ? { latitude: rawLat, longitude: rawLng } : {}),
    };

    if (checkoutGroups.length > 1 || (user?.id && hasPendingMarketplaceCheckout(user.id, sessionStorage))) {
      if (!token || isTokenExpired(token) || user?.role !== 'CUSTOMER') {
        setNotice('Vui lòng đăng nhập bằng tài khoản khách hàng để đặt hàng từ nhiều cửa hàng.');
        return;
      }
      setBusy(true); setNotice(''); setReceipt(null); setMarketplaceResult(null);
      const checkoutSession = apiSessionMarker();
      try {
        const result = await checkoutAcrossStores({
          lines: selectedCart,
          contact: { ...contact, ...shippingGeo, paymentMethod: form.paymentMethod },
          accountId: user.id,
          post: (path, payload, config) => api.post(path, payload, config),
          storage: sessionStorage,
          isSessionCurrent: () => apiSessionMarker() === checkoutSession,
          onPlaced: (entry, purchased) => {
            if (apiSessionMarker() !== checkoutSession) return;
            const quantities = new Map(purchased.map((line) => [line.product.id, line.quantity]));
            setCart((old) => old.map((line) => ({
              ...line, quantity: line.quantity - (quantities.get(line.product.id) || 0),
            })).filter((line) => line.quantity > 0));
            publishOrderEvent('ORDER_CREATED', { order: normalizeOrder(entry.order) });
          },
        });
        if (apiSessionMarker() !== checkoutSession) return;
        if (result.failed.some(entry => entry.errorCode === 'STORE_COD_CREDIT_LIMIT_EXCEEDED')) {
          setForm(previous => ({ ...previous, paymentMethod: 'PAYOS' }));
          setNotice('Cửa hàng tạm thời không hỗ trợ thanh toán tiền mặt (COD) cho đơn hàng này. Vui lòng chọn thanh toán online qua PayOS cho các đơn chưa đặt.');
        }
        setMarketplaceResult(result);
        setCheckoutOpen(false); setCartOpen(false);
      } finally { setBusy(false); }
      return;
    }

    setBusy(true); setNotice(''); setReceipt(null);
    let placedOrder: Order | null = null;
    try {
      const orderIdempKey = `ord-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
      const response = await api.post('/storefront/orders', {
        storeId: selectedStore,
        items: selectedCart.map(({ product, quantity }) => ({ productId: product.id, quantity })),
        ...contact,
        ...shippingGeo,
        paymentMethod: form.paymentMethod,
      }, {
        headers: {
          'x-idempotency-key': orderIdempKey,
        }
      });
      const order = normalizeOrder(response.data?.data || response.data);
      placedOrder = order;
      setCart((old) => old.filter((line) => !line.selected));
      setCheckoutOpen(false);
      setCartOpen(false);
      publishOrderEvent('ORDER_CREATED', { order });
      if (form.paymentMethod === 'PAYOS') {
        // The deployed API validates this DTO strictly. Customer information is
        // already stored on the order, so only send fields required to create
        // the PayOS payment link; otherwise it rejects buyerName/buyerPhone
        // before returning the checkout URL.
        const isAllowedDomain =
          window.location.hostname === 'smartorder.vn' ||
          window.location.hostname.endsWith('.smartorder.vn');

        const paymentPayload: any = {
          orderId: order.id,
          amount: order.totalAmount,
          description: `Thanh toan don ${order.orderNumber || order.id}`.slice(0, 25),
        };

        if (isAllowedDomain) {
          paymentPayload.returnUrl = `${window.location.origin}/shop?payos_status=success&orderId=${encodeURIComponent(order.id)}`;
          paymentPayload.cancelUrl = `${window.location.origin}/shop?payos_status=cancelled&orderId=${encodeURIComponent(order.id)}`;
        }

        // Keep recovery information even if creating the payment link fails.
        try {
            sessionStorage.setItem('pending_payos_order', JSON.stringify({
              orderId: order.id,
              orderNumber: order.orderNumber,
              totalAmount: order.totalAmount,
              customerName: order.customerName || contact.customerName,
              customerPhone: order.customerPhone || contact.customerPhone,
              deliveryAddress: order.deliveryAddress || contact.deliveryAddress,
              items: cart.map((line) => ({
                productName: line.product.name,
                quantity: line.quantity,
                price: line.product.price,
              })),
              createdAt: new Date().toISOString(),
            }));
        } catch {}
        const payosIdempKey = `pay-${order.id}-${Date.now()}`;
        const payment = await api.post('/payments/payos/create-link', paymentPayload, {
          headers: {
            'x-idempotency-key': payosIdempKey,
          }
        });
        const checkoutUrl = payment.data?.data?.checkoutUrl || payment.data?.checkoutUrl;
        const qrCode = payment.data?.data?.qrCode || payment.data?.qrCode;
        const paymentLinkId = payment.data?.data?.paymentLinkId || payment.data?.paymentLinkId;
        const oAmount = Number(payment.data?.data?.amount || payment.data?.amount || order.totalAmount);
        const oCode = payment.data?.data?.orderCode || payment.data?.orderCode || order.orderNumber || order.id;

        if (typeof setPayosModalData === 'function' && (qrCode || checkoutUrl)) {
          setPayosModalData({
            orderId: String(order.id),
            orderNumber: String(oCode),
            amount: oAmount,
            qrCode,
            checkoutUrl,
            paymentLinkId,
            order,
          });
          return;
        }

        if (typeof checkoutUrl === 'string' && checkoutUrl.trim()) {
          window.location.assign(checkoutUrl);
          return;
        }
        throw new Error('PayOS chưa trả về liên kết thanh toán.');
      }
      setReceipt(order);
      setCart((old) => old.filter((line) => !line.selected)); setCheckoutOpen(false); setCartOpen(false);
      setNotice(`Đặt hàng thành công! Mã đơn ${order.orderNumber}. Thanh toán tiền mặt khi nhận hàng.`);
    } catch (e: any) {
      const errorData = e?.response?.data;
      if (e?.response?.status === 400 && errorData?.errorCode === 'STORE_COD_CREDIT_LIMIT_EXCEEDED') {
        setNotice('Cửa hàng tạm thời không hỗ trợ thanh toán tiền mặt (COD) cho đơn hàng này. Vui lòng chọn thanh toán online qua PayOS.');
        setForm(previous => ({ ...previous, paymentMethod: 'PAYOS' }));
        return;
      }
      const fallbackMsg = Array.isArray(errorData?.errors) && errorData.errors.length
        ? errorData.errors.join('; ')
        : (errorData?.message || e?.message || 'Đặt hàng chưa thành công. Vui lòng thử lại.');
      const parsed = typeof extractStoreOrderError === 'function'
        ? extractStoreOrderError(e)
        : { errorCode: errorData?.errorCode || errorData?.code, message: fallbackMsg };
      const blockedCodes = typeof STORE_ORDER_BLOCKED_CODES !== 'undefined'
        ? STORE_ORDER_BLOCKED_CODES
        : new Set(['STORE_SUBSCRIPTION_EXPIRED', 'STORE_INACTIVE', 'STORE_CUSTOMER_BLOCKED']);

      if (placedOrder && form.paymentMethod === 'PAYOS') {
        setReceipt(placedOrder);
        setNotice(
          form.paymentMethod === 'PAYOS'
            ? `Đơn #${placedOrder.orderNumber} đã được tạo nhưng chưa mở được PayOS: ${parsed.message} Vui lòng tiếp tục thanh toán từ lịch sử đơn hàng, không đặt lại đơn.`
            : `Đơn #${placedOrder.orderNumber} đã được tạo thành công (COD). Chưa mở được PayOS: ${parsed.message}. Quý khách có thể thanh toán tiền mặt cho shipper hoặc mở lại mã QR từ chi tiết đơn hàng.`
        );
      } else {
        setNotice(parsed.message);
        if (parsed.errorCode === 'ADDRESS_COORDINATES_MISSING' || /ADDRESS_COORDINATES_MISSING|tọa độ/i.test(parsed.message || '')) {
          setCoordMissingPrompt(true);
        }
        if (parsed.errorCode && blockedCodes.has(parsed.errorCode) && selectedStore && typeof setRejectedStoreAlert === 'function') {
          const storeLabel = selectedCart[0]?.product?.store?.name || `Cửa hàng #${selectedStore}`;
          setRejectedStoreAlert({
            storeId: String(selectedStore),
            storeName: storeLabel,
            message: parsed.message,
            errorCode: parsed.errorCode,
          });
          setCheckoutOpen(false);
          setCartOpen(true);
        }
      }
    } finally { setBusy(false); }
  };

  const checkout = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (currentSelectedAddress && !isManualAddress) {
      const effectiveAddress =
        form.deliveryAddress.trim() ||
        currentSelectedAddress.addressDetail ||
        currentSelectedAddress.fullAddress ||
        [currentSelectedAddress.streetAddress || currentSelectedAddress.addressLine, currentSelectedAddress.ward, currentSelectedAddress.district, currentSelectedAddress.city].filter(Boolean).join(', ') ||
        currentSelectedAddress.address_detail ||
        '';
      if (effectiveAddress && effectiveAddress !== form.deliveryAddress) {
        setForm((prev) => ({ ...prev, deliveryAddress: effectiveAddress }));
      }
      setConfirmAddressOpen(true);
      return;
    }
    await executeCheckout();
  };

  return (
    <motion.main
      initial={user?.role === 'CUSTOMER' ? false : { opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: 'easeOut' }}
      className={`min-h-screen bg-[#f7f8fa] text-slate-900 ${user?.role === 'CUSTOMER' ? 'customer-ui customer-shop' : ''}`}
    >
    {flyingProduct && <motion.div
      key={`${flyingProduct.product.id}-${flyingProduct.x}-${flyingProduct.y}`}
      initial={{ left: flyingProduct.x - 24, top: flyingProduct.y - 24, opacity: 1, scale: 1 }}
      animate={{ left: flyingProduct.targetX - 24, top: flyingProduct.targetY - 24, opacity: 0.15, scale: 0.25, rotate: flyingProduct.reverse ? -360 : 360 }}
      transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
      onAnimationComplete={() => setFlyingProduct(null)}
      className="pointer-events-none fixed z-[100] h-12 w-12 overflow-hidden rounded-xl border-2 border-[#287DA8] bg-white shadow-xl"
    >
      {flyingProduct.product.imageUrl ? <img src={displayProductImage(flyingProduct.product.imageUrl)} alt="" crossOrigin="anonymous" referrerPolicy="no-referrer" loading="lazy" className="h-full w-full object-cover" /> : <span className="grid h-full place-items-center text-xl">🛍️</span>}
    </motion.div>}
    {/* Full-Bleed / Edge-to-Edge Hero Banner */}
    <section
      className="shop-hero relative w-full overflow-hidden border-b border-sky-100/70 bg-[#eaf7f8] bg-cover bg-[center_right] sm:bg-center bg-no-repeat"
      style={{ backgroundImage: `url("${deliveryHeroBackground}")` }}
    >
      {/* Subtle Gradient Overlay: Soft pastel-tinted on left, smoothly transparent on right to reveal illustration */}
      <div
        className="shop-hero-overlay pointer-events-none absolute inset-0 bg-gradient-to-r from-[#eaf7f8]/98 via-[#eaf7f8]/85 to-transparent sm:from-[#eaf7f8]/95 sm:via-[#eaf7f8]/75 sm:to-transparent lg:w-[68%]"
        aria-hidden="true"
      />

      <div className="relative mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        {user?.role === 'CUSTOMER' && <nav aria-label="Điều hướng trang" className="shop-hero-back relative z-10 flex pt-3 sm:pt-4">
          <PageBackButton />
        </nav>}
        <div className="relative z-10 flex min-h-[340px] items-center py-10 sm:min-h-[380px] sm:py-14 lg:min-h-[420px] lg:py-16">
          <motion.div
            initial={reduceMotion ? false : "hidden"}
            animate="visible"
            variants={{
              hidden: { opacity: 0 },
              visible: {
                opacity: 1,
                transition: { staggerChildren: 0.1, delayChildren: 0.05 },
              },
            }}
            className="max-w-[580px]"
          >
            {/* Label */}
            <motion.p
              variants={{ hidden: { opacity: 0, y: 15 }, visible: { opacity: 1, y: 0, transition: { duration: 0.45, ease: [0.22, 1, 0.36, 1] } } }}
              className="mb-3 flex items-center gap-2 text-xs font-bold tracking-[0.15em] text-[#0E6BA8] uppercase"
            >
              <ShoppingBag size={15} className="shrink-0" />
              <span>CỬA HÀNG TRỰC TUYẾN</span>
            </motion.p>

            {/* Headline */}
            <motion.h1
              variants={{ hidden: { opacity: 0, y: 20 }, visible: { opacity: 1, y: 0, transition: { duration: 0.55, ease: [0.22, 1, 0.36, 1] } } }}
              className="text-3xl font-bold tracking-tight text-[#0c2340] sm:text-4xl lg:text-[44px] leading-[1.15] sm:leading-[1.18]"
            >
              Mua sắm dễ dàng, giao tận nhà
            </motion.h1>

            {/* Description */}
            <motion.p
              variants={{ hidden: { opacity: 0, y: 15 }, visible: { opacity: 1, y: 0, transition: { duration: 0.5, ease: [0.22, 1, 0.36, 1] } } }}
              className="mt-3 text-base leading-relaxed text-slate-600 sm:mt-4 sm:text-lg sm:leading-relaxed"
            >
              Hàng thiết yếu từ các cửa hàng đối tác, đặt mua nhanh chóng chỉ trong vài bước.
            </motion.p>

            {/* Actions: Primary CTA + Secondary Benefit */}
            <motion.div
              variants={{ hidden: { opacity: 0, y: 15 }, visible: { opacity: 1, y: 0, transition: { duration: 0.5, ease: [0.22, 1, 0.36, 1] } } }}
              className="mt-6 flex flex-wrap items-center gap-4 sm:mt-8 sm:gap-6"
            >
              <motion.button
                whileHover={reduceMotion ? undefined : { scale: 1.03 }}
                whileTap={reduceMotion ? undefined : { scale: 0.97 }}
                type="button"
                onClick={scrollToCatalog}
                className="group inline-flex items-center gap-2 rounded-xl bg-[#287DA8] px-5 py-3 text-sm font-semibold text-white shadow-sm transition-colors duration-200 hover:bg-[#1e688e] hover:shadow-md focus:outline-none focus:ring-2 focus:ring-[#287DA8]/50 focus:ring-offset-2 sm:px-6 sm:py-3.5 sm:text-base"
              >
                <span>Khám phá sản phẩm</span>
                <ArrowRight
                  size={18}
                  className="transition-transform duration-200 group-hover:translate-x-1"
                  aria-hidden="true"
                />
              </motion.button>

              <motion.div
                whileHover={reduceMotion ? undefined : { scale: 1.02 }}
                className="flex items-center gap-2 text-xs font-medium text-slate-600 sm:text-sm"
              >
                <span className="grid h-8 w-8 place-items-center rounded-full bg-sky-100/90 text-[#287DA8]">
                  <Truck size={16} />
                </span>
                <span>Giao hàng tận nơi</span>
              </motion.div>
            </motion.div>
          </motion.div>
        </div>
      </div>
    </section>

    <section data-page-motion id="storefront-catalog" className="shop-catalog mx-auto max-w-7xl px-4 pb-12 pt-8 sm:px-6 lg:px-8">

      {/* Delivery Destination Status Bar */}
      {isCustomerLoggedIn && (
        <div className="shop-destination mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-gradient-to-r from-slate-50/90 to-white p-3.5 sm:px-4 sm:py-3 shadow-2xs backdrop-blur-xs text-xs text-slate-600">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-[#287DA8]/10 text-[#287DA8]">
              <MapPin size={15} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[11px] font-medium text-slate-400 uppercase tracking-wider">Giao đến</span>
                {deliveryLocation ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.2 text-[10.5px] font-semibold text-emerald-700 border border-emerald-200/60">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                    Đã định vị GPS
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.2 text-[10.5px] font-medium text-amber-700 border border-amber-200/60">
                    Chưa có GPS
                  </span>
                )}
              </div>
              <p className="font-semibold text-slate-800 truncate max-w-xs sm:max-w-md md:max-w-xl text-xs sm:text-sm">
                {form.deliveryAddress || 'Chưa thiết lập địa chỉ nhận hàng'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
            {savedAddresses.length > 0 && (
              <button
                type="button"
                onClick={() => setShowAddressModal(true)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#287DA8] hover:bg-slate-50 transition cursor-pointer shadow-2xs"
              >
                Đổi địa chỉ ({savedAddresses.length})
              </button>
            )}
            <Link
              to="/customer/profile?tab=ADDRESSES"
              className="text-xs text-slate-400 hover:text-slate-600 hover:underline transition"
            >
              Quản lý sổ địa chỉ →
            </Link>
          </div>
        </div>
      )}

      <div className="shop-tools mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Sản phẩm dành cho bạn</h2>
          <p className="mt-1 text-sm text-slate-500">Giá và tình trạng hàng được cập nhật từ cửa hàng.</p>
        </div>
        <div className="shop-search-cart flex gap-2">
          <label className="flex min-w-0 flex-1 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2.5 transition focus-within:border-[#287DA8] focus-within:ring-2 focus-within:ring-[#287DA8]/10 sm:w-72">
            <Search size={18} className="shrink-0 text-slate-400"/>
            <input
              aria-label="Tìm sản phẩm"
              className="w-full bg-transparent text-sm outline-none"
              placeholder="Tìm sản phẩm..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="text-slate-400 hover:text-slate-600 transition-colors"
                title="Xóa bộ lọc tìm kiếm"
              >
                <X size={16} />
              </button>
            )}
          </label>
          
        </div>
      </div>

      <div aria-label="Danh mục sản phẩm" className="shop-categories mb-5 flex items-center gap-2 overflow-auto pb-1">
        {deliveryLocation && (
          <button
            type="button"
            onClick={() => setOnlyNearby((prev) => !prev)}
            aria-pressed={onlyNearby}
            className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-2 text-xs font-medium transition-all cursor-pointer ${
              onlyNearby
                ? 'bg-[#287DA8] text-white shadow-xs'
                : 'bg-white text-slate-700 ring-1 ring-slate-200 hover:text-[#287DA8] hover:ring-sky-300'
            }`}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${onlyNearby ? 'bg-white' : 'bg-emerald-500'}`} />
            Gần tôi (≤ 5km)
          </button>
        )}
        {categories.map((item) => (
          <motion.button
            key={item}
            layout
            whileHover={{ y: -2 }}
            whileTap={{ scale: 0.95 }}
            transition={{ duration: 0.15 }}
            onClick={() => setCategory(item)}
            aria-pressed={category === item}
            className={`whitespace-nowrap rounded-full px-4 py-2 text-sm font-medium transition-colors ${
              category === item
                ? 'bg-[#287DA8] text-white shadow-xs'
                : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:text-[#287DA8] hover:ring-sky-300'
            }`}
          >
            {item}
          </motion.button>
        ))}
      </div>
      <AnimatePresence>
        {notice && (
          <motion.div
            initial={{ opacity: 0, y: -10, height: 0 }}
            animate={{ opacity: 1, y: 0, height: 'auto' }}
            exit={{ opacity: 0, y: -10, height: 0 }}
            transition={{ duration: 0.25 }}
            className="mb-5 flex items-start justify-between gap-3 overflow-hidden rounded-xl border border-teal-200 bg-[#EAF4F9] p-4 text-sm text-teal-900"
          >
            <span>{notice}</span>
            <button onClick={() => setNotice('')} aria-label="Đóng thông báo" className="text-teal-700 hover:text-teal-900">
              <X size={17}/>
            </button>
          </motion.div>
        )}
      </AnimatePresence>
      {error && <div className="rounded-2xl bg-white p-10 text-center text-sm text-rose-600">{error}</div>}
      {loading && (
        <div className="shop-products grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
          {Array.from({ length: 8 }, (_, i) => (
            <div key={`shop-skeleton-${i}`} className="h-72 animate-pulse rounded-2xl bg-white/80 border border-slate-100 shadow-xs" />
          ))}
        </div>
      )}
      {!loading && !error && shownProducts.length === 0 && (
        <motion.div
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          className="rounded-2xl bg-white p-12 text-center text-slate-500 shadow-xs border border-slate-100"
        >
          <span className="text-4xl block mb-2">🔍</span>
          Chưa có sản phẩm phù hợp.
        </motion.div>
      )}
      {!loading && shownProducts.length > 0 && <div className="shop-products grid grid-cols-1 sm:grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">{shownProducts.map((product) => {
        const line = cartByProductId.get(product.id);
        const stock = Math.max(0, product.stock - product.reservedStock);
        const dist = storeDistances[String(product.storeId)];
        return <article data-product-card={String(product.id)} key={product.id} className="shop-product group overflow-hidden rounded-2xl border border-slate-100 bg-white shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
          <button type="button" onClick={() => setSelectedProduct(product)} className="shop-product-image relative block aspect-square w-full overflow-hidden bg-slate-50 text-left">
            {product.imageUrl ? <img src={displayProductImage(product.imageUrl)} alt={product.name} crossOrigin="anonymous" referrerPolicy="no-referrer" loading="lazy" className="h-full w-full object-cover transition group-hover:scale-[1.03]"/> : <div className="grid h-full place-items-center text-5xl">🛍️</div>}
          </button>
          <div className="shop-product-info p-3 sm:p-4"><div className="mb-2 flex flex-wrap items-center gap-2"><button type="button" onClick={() => setSelectedStoreInfo({ ...product.store, storeId: product.storeId })} className="flex min-w-0 items-start gap-1.5 break-words text-left text-sm font-semibold text-[#287DA8] hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#287DA8]"><Store size={15} className="mt-0.5 shrink-0" aria-hidden="true"/>{product.store.name}</button>{dist?.distanceKm != null ? <span className={'shop-distance-badge inline-flex shrink-0 items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] ' + (dist.distanceKm <= 5 ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-red-200 bg-red-50 text-red-700')} title="Khoảng cách ước tính đến vị trí giao hàng"><MapPin size={12} className="shrink-0" aria-hidden="true"/><span>Cách <strong className="text-xs font-semibold tabular-nums">{dist.distanceKm.toLocaleString('vi-VN', { maximumFractionDigits: 1 })} km</strong></span></span> : <span className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2 py-1 text-xs text-slate-600"><MapPin size={14} className="shrink-0" aria-hidden="true"/>{distancesLoading ? 'Đang tính khoảng cách…' : deliveryLocation ? 'Chưa xác định khoảng cách' : 'Chọn vị trí để xem km'}</span>}</div><h3 className="mt-1 min-h-10 text-sm font-semibold"><button type="button" onClick={() => setSelectedProduct(product)} className="break-words text-left hover:text-[#287DA8] hover:underline">Sản phẩm: {product.name}</button></h3><p className="mt-1 whitespace-normal break-words text-xs text-slate-500">Thương hiệu: {product.brand?.trim() || 'Chưa cập nhật'}</p><div className="shop-product-actions mt-3 flex items-end justify-between gap-2"><div><p className="text-base font-bold text-[#287DA8]">{<DiscountPrice price={basePrice(product)} discounts={discounts[product.id]} now={discountNow}/>}</p><p className="text-[11px] text-slate-400">Còn {stock} {product.unit || 'sản phẩm'}</p></div><button type="button" onClick={() => buyNow(product)} disabled={!stock} className="shop-buy-now mt-2 w-auto shrink-0 rounded-lg border bg-[#287DA8] px-2 py-1.5 text-xs font-semibold text-white hover:bg-[#206588] disabled:cursor-not-allowed disabled:opacity-40">Mua ngay</button>{line ? <div className="shop-quantity flex items-center gap-2 rounded-lg bg-[#EAF4F9] p-1"><button onClick={() => changeQuantity(product,-1)} className="grid h-7 w-7 place-items-center rounded-md text-[#287DA8] hover:bg-white"><Minus size={15}/></button><span className="min-w-4 text-center text-sm font-semibold">{line.quantity}</span><button disabled={line.quantity >= stock} onClick={() => changeQuantity(product,1)} className="grid h-7 w-7 place-items-center rounded-md text-[#287DA8] hover:bg-white disabled:opacity-40"><Plus size={15}/></button></div> : <button disabled={!stock || (!!cartStore && cartStore !== product.storeId)} title={cartStore && cartStore !== product.storeId ? 'Hoàn tất giỏ hiện tại trước khi chọn cửa hàng khác' : ''} onClick={(event) => addWithAnimation(product, event)} aria-label={`Th?m ${product.name} v?o gi?`} className="shop-add grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#287DA8] text-white hover:bg-[#206588] disabled:cursor-not-allowed disabled:bg-slate-300"><Plus size={18}/></button>}</div></div>
        </article>;
      })}</div>}
      <p className="mt-8 text-center text-xs text-slate-400">Bạn có thể xem sản phẩm mà không cần tài khoản. Đơn hàng trực tuyến sẽ được gửi trực tiếp đến cửa hàng bán sản phẩm.</p>
    </section>

    {/* Product detail — opened from a product image or name */}
    <AnimatePresence>
      {selectedStoreInfo && <StoreInfoModal store={selectedStoreInfo} onClose={() => setSelectedStoreInfo(null)} />}

      {selectedProduct && (() => {
        const stock = Math.max(0, selectedProduct.stock - selectedProduct.reservedStock);
        const quantity = cart.find((item) => item.product.id === selectedProduct.id)?.quantity || 0;
        return (
          <div className="fixed inset-0 z-[70] overflow-y-auto p-3 sm:p-6" role="dialog" aria-modal="true" aria-label={`Chi tiết ${selectedProduct.name}`}>
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 bg-slate-950/55 backdrop-blur-sm" onClick={() => setSelectedProduct(null)} />
            <motion.div initial={{ opacity: 0, y: 24, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 16, scale: 0.97 }} transition={{ type: 'spring', damping: 28, stiffness: 300 }} className="relative mx-auto flex min-h-full max-w-5xl items-center">
              <div className="relative my-auto grid w-full overflow-hidden rounded-3xl bg-white shadow-2xl md:grid-cols-2">
                <button type="button" onClick={() => setSelectedProduct(null)} className="absolute right-4 top-4 z-10 grid h-9 w-9 place-items-center rounded-full bg-white/95 text-slate-500 shadow-sm transition hover:bg-slate-100 hover:text-slate-900" aria-label="Đóng chi tiết sản phẩm"><X size={19}/></button>
                <div className="flex min-h-[300px] items-center justify-center bg-slate-50 p-8 sm:min-h-[500px] sm:p-12">
                  {selectedProduct.imageUrl ? <img src={displayProductImage(selectedProduct.imageUrl)} alt={selectedProduct.name} crossOrigin="anonymous" referrerPolicy="no-referrer" className="max-h-[430px] w-full object-contain" /> : <span className="text-7xl">🛍️</span>}
                </div>
                <div className="flex flex-col p-6 sm:p-9">
                  <div className="mb-4 flex flex-wrap items-center gap-2">
                    <button type="button" onClick={() => setSelectedStoreInfo({ ...selectedProduct.store, storeId: selectedProduct.storeId })} className="flex items-center gap-1.5 text-left text-xs font-semibold uppercase tracking-wide text-[#287DA8] hover:underline">
                      <Store size={15}/>{selectedProduct.store.name}
                    </button>
                    {(() => {
                      const pDist = storeDistances[String(selectedProduct.storeId)];
                      if (!pDist || pDist.distanceKm == null) return null;
                      return (
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium tabular-nums ${
                            pDist.isNearby
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200/60'
                              : 'bg-slate-100 text-slate-600 border border-slate-200/60'
                          }`}
                          title={pDist.statusText}
                        >
                          <span className={`h-1.5 w-1.5 rounded-full ${pDist.isNearby ? 'bg-emerald-500' : 'bg-slate-400'}`} />
                          Cách {pDist.formattedDistance} · {pDist.statusText}
                        </span>
                      );
                    })()}
                  </div>
                  <p className="text-sm font-medium text-slate-500">{selectedProduct.category}{selectedProduct.brand ? ` · ${selectedProduct.brand}` : ''}</p>
                  <h2 className="mt-2 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">{selectedProduct.name}</h2>
                  <p className="mt-4 text-3xl font-bold text-[#287DA8]">{<DiscountPrice price={basePrice(selectedProduct)} discounts={discounts[selectedProduct.id]} now={discountNow}/>}</p>
                  <div className="mt-5 rounded-2xl bg-slate-50 p-4 text-sm leading-6 text-slate-600">
                    <p>Đơn vị: <strong className="text-slate-800">{selectedProduct.unit || 'Sản phẩm'}</strong></p>
                    <p className="mt-1">Sản phẩm được cung cấp bởi {selectedProduct.store.name}, cập nhật tồn kho theo thời gian thực.</p>
                  </div>
                  <div className="mt-5 flex items-center gap-2 text-sm"><PackageCheck size={18} className={stock ? 'text-emerald-600' : 'text-rose-500'} /><span className={stock ? 'text-emerald-700' : 'text-rose-600'}>{stock ? `Còn hàng · ${stock} ${selectedProduct.unit || 'sản phẩm'}` : 'Tạm hết hàng'}</span></div>
                  <div className="mt-auto grid gap-3 pt-8 sm:grid-cols-2">
                    {quantity > 0 ? <div className="flex items-center justify-center gap-4 rounded-xl border border-[#287DA8]/25 bg-[#EAF4F9] py-3"><button type="button" onClick={() => changeQuantity(selectedProduct, -1)} className="grid h-8 w-8 place-items-center rounded-lg bg-white text-[#287DA8] shadow-sm"><Minus size={17}/></button><span className="min-w-5 text-center font-bold">{quantity}</span><button type="button" disabled={quantity >= stock} onClick={() => changeQuantity(selectedProduct, 1)} className="grid h-8 w-8 place-items-center rounded-lg bg-white text-[#287DA8] shadow-sm disabled:opacity-40"><Plus size={17}/></button></div> : <button type="button" disabled={!stock || (!!cartStore && cartStore !== selectedProduct.storeId)} onClick={() => changeQuantity(selectedProduct, 1)} className="inline-flex items-center justify-center gap-2 rounded-xl border border-[#287DA8] py-3 font-semibold text-[#287DA8] transition hover:bg-[#EAF4F9] disabled:cursor-not-allowed disabled:opacity-40"><ShoppingCart size={18}/>Thêm vào giỏ</button>}
                    <button type="button" disabled={!stock} onClick={() => { buyNow(selectedProduct); setSelectedProduct(null); }} className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#287DA8] py-3 font-semibold text-white shadow-sm transition hover:bg-[#206588] disabled:cursor-not-allowed disabled:opacity-40">Mua ngay <ArrowRight size={18}/></button>
                  </div>
                </div>
              </div>
            </motion.div>
          </div>
        );
      })()}
    </AnimatePresence>

    {/* Cart Drawer */}
    <AnimatePresence>
      {cartOpen && (
        <div className="fixed inset-0 z-50 overflow-hidden">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25 }}
            className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs"
            onClick={() => setCartOpen(false)}
          />

          <motion.aside
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'spring', damping: 28, stiffness: 280 }}
            onClick={(e) => e.stopPropagation()}
            className="absolute right-0 top-0 flex h-full w-full max-w-md flex-col bg-white shadow-2xl"
          >
            <div className="flex items-center justify-between border-b p-5">
              <div>
                <h2 className="text-lg font-bold">Giỏ hàng</h2>
                <p className="text-xs text-slate-500">{cartCount} sản phẩm</p>
              </div>
              <motion.button
                whileHover={{ scale: 1.1, rotate: 90 }}
                whileTap={{ scale: 0.9 }}
                transition={{ duration: 0.2 }}
                onClick={() => setCartOpen(false)}
                aria-label="Đóng giỏ hàng"
                className="grid h-8 w-8 place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X size={18} />
              </motion.button>
            </div>

            <div className="flex-1 overflow-auto p-5">
              {rejectedStoreAlert && (
                <div role="alert" className="mb-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs leading-5 text-rose-900 space-y-2">
                  <p className="font-semibold">{rejectedStoreAlert.storeName}: Không thể đặt hàng</p>
                  <p>{rejectedStoreAlert.message}</p>
                  <button
                    type="button"
                    onClick={() => removeStoreFromCart(rejectedStoreAlert.storeId)}
                    className="inline-flex items-center rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700"
                  >
                    Xóa sản phẩm của cửa hàng này khỏi giỏ
                  </button>
                </div>
              )}
              {cart.length > 0 && (
                <div className="mb-3 rounded-xl border border-sky-100 bg-sky-50 p-3 text-xs leading-5 text-slate-600">
                  Tích chọn sản phẩm từ nhiều cửa hàng để đặt cùng lúc. Mỗi cửa hàng sẽ nhận một đơn riêng; thanh toán và giao hàng được xử lý theo từng đơn.
                </div>
              )}
              {cart.length === 0 ? (
                <div className="py-16 text-center">
                  <span className="text-5xl">🛍️</span>
                  <p className="mt-3 text-sm text-slate-500">Giỏ hàng của bạn đang trống.</p>
                </div>
              ) : (
                <AnimatePresence initial={false}>
                  <label key="select-all-stores" className="mb-3 flex cursor-pointer items-center gap-2 text-sm font-semibold">
                    <input type="checkbox" checked={cart.every((line) => line.selected)} onChange={(event) => setCart((old) => old.map((line) => ({ ...line, selected: event.target.checked })))} className="h-4 w-4 accent-[#287DA8]" />
                    Chọn tất cả ({cartGroups.length} cửa hàng)
                  </label>
                  {cartGroups.map((group) => {
                    const isAllGroupSelected = group.lines.length > 0 && group.lines.every((line) => line.selected);
                    const groupTotal = group.lines.reduce((sum, line) => sum + salePrice(line.product) * line.quantity, 0);

                    return (
                    <motion.section layout key={group.storeId} className="mb-4 overflow-hidden rounded-xl border border-slate-200 bg-white p-3 shadow-xs">
                      <div className="flex items-center justify-between border-b pb-2.5">
                        <label className="flex cursor-pointer items-center gap-2 text-sm font-bold text-slate-800">
                          <input
                            type="checkbox"
                            checked={isAllGroupSelected}
                            onChange={(event) =>
                              setCart((old) =>
                                old.map((line) =>
                                  String(line.product.storeId) === group.storeId
                                    ? { ...line, selected: event.target.checked }
                                    : line
                                )
                              )
                            }
                            className="h-4 w-4 accent-[#287DA8]"
                          />
                          <Store size={15} className="text-[#287DA8] shrink-0" />
                          <span className="truncate max-w-[150px]" title={group.storeName}>{group.storeName}</span>
                          {(() => {
                            const gDist = storeDistances[group.storeId];
                            if (!gDist || gDist.distanceKm == null) return null;
                            return (
                              <span
                                className={`inline-flex items-center gap-1 text-[11px] font-semibold tabular-nums ${
                                  gDist.isNearby ? 'text-emerald-700' : 'text-slate-500'
                                }`}
                                title={gDist.statusText}
                              >
                                <span className={`h-1.5 w-1.5 rounded-full ${gDist.isNearby ? 'bg-emerald-500' : 'bg-slate-300'}`} />
                                {gDist.formattedDistance}
                              </span>
                            );
                          })()}
                        </label>
                        <button
                          type="button"
                          onClick={() =>
                            setCart((old) =>
                              old.map((line) => ({
                                ...line,
                                selected: String(line.product.storeId) === group.storeId,
                              }))
                            )
                          }
                          title="Bỏ chọn các cửa hàng khác, chỉ chọn cửa hàng này"
                          className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
                        >
                          Chỉ chọn quán này
                        </button>
                      </div>
                  {group.lines.map(({ product, quantity, selected }) => (
                    <motion.div
                      layout
                      key={product.id}
                      initial={{ opacity: 0, height: 0, y: 15 }}
                      animate={{ opacity: 1, height: 'auto', y: 0 }}
                      exit={{ opacity: 0, height: 0, x: -30 }}
                      transition={{ duration: 0.25 }}
                      className="flex gap-3 border-b py-3.5"
                    >
                      <label className="flex shrink-0 cursor-pointer items-center" title="Chọn sản phẩm để thanh toán">
                        <input
                          type="checkbox"
                          checked={selected}
                          onChange={() => toggleCartSelection(product)}
                          className="h-4 w-4 accent-[#287DA8]"
                        />
                      </label>
                      <div className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-xl bg-slate-50 border border-slate-100">
                        {product.imageUrl ? (
                          <img src={displayProductImage(product.imageUrl)} alt="" crossOrigin="anonymous" referrerPolicy="no-referrer" loading="lazy" className="h-full w-full object-cover" />
                        ) : (
                          '🛍️'
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold">{product.name}</p>
                        <p className="text-xs text-slate-500">{product.store.name}</p>
                        <div className="mt-1.5 flex items-center justify-between">
                          <b className="text-sm text-[#287DA8]">{<DiscountPrice price={basePrice(product)} quantity={quantity} discounts={discounts[product.id]} now={discountNow}/>}</b>
                          <div className="flex items-center gap-1.5">
                            <motion.button
                              whileTap={{ scale: 0.8 }}
                              onClick={() => changeQuantity(product, -1)}
                              className="grid h-6 w-6 place-items-center rounded-md text-slate-600 hover:bg-slate-100 cursor-pointer"
                            >
                              <Minus size={13} />
                            </motion.button>
                            <span className="text-xs font-medium min-w-4 text-center">{quantity}</span>
                            <motion.button
                              whileTap={{ scale: 0.8 }}
                              onClick={() => changeQuantity(product, 1)}
                              className="grid h-6 w-6 place-items-center rounded-md text-slate-600 hover:bg-slate-100 cursor-pointer"
                            >
                              <Plus size={13} />
                            </motion.button>
                            <motion.button
                              whileTap={{ scale: 0.8 }}
                              onClick={() => removeCartItem(product.id)}
                              aria-label={`Xóa ${product.name}`}
                              title="Xóa sản phẩm"
                              className="ml-1 grid h-6 w-6 place-items-center rounded-md text-slate-400 hover:bg-rose-50 hover:text-rose-600 transition-colors cursor-pointer"
                            >
                              <Trash2 size={14} />
                            </motion.button>
                          </div>
                        </div>
                      </div>
                    </motion.div>
                  ))}
                      <div className="mt-2.5 pt-1.5 flex items-center justify-between text-xs">
                        <span className="text-slate-500">
                          Tiền hàng: <b className="text-slate-800 font-semibold">{money(groupTotal)}</b>
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setCart((old) =>
                              old.map((line) => ({
                                ...line,
                                selected: String(line.product.storeId) === group.storeId,
                              }))
                            );
                            setCartOpen(false);
                            setCheckoutOpen(true);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg bg-[#287DA8] px-2.5 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-[#206588] cursor-pointer"
                        >
                          Mua riêng quán này <ArrowRight size={13} />
                        </button>
                      </div>
                    </motion.section>
                    );
                  })}
                </AnimatePresence>
              )}
            </div>

            <div className="border-t p-5 bg-slate-50/50">
              {cartGroups.length > 1 && selectedGroups.length > 1 && (
                <div className="mb-3 rounded-xl border border-sky-200 bg-sky-50/80 p-2.5 text-[11px] leading-relaxed text-sky-900">
                  💡 <b>Mẹo quản lý:</b> Bạn đang chọn {selectedGroups.length} cửa hàng. Bạn có thể bấm <b>"Mua riêng quán này"</b> ở từng cửa hàng phía trên để thanh toán và nhận đơn riêng dễ dàng hơn!
                </div>
              )}
              {selectedGroups.length === 1 && cartGroups.length > 1 && (
                <div className="mb-3 rounded-xl border border-emerald-200 bg-emerald-50/80 p-2.5 text-xs text-emerald-800 flex items-center justify-between">
                  <span className="truncate max-w-[240px]">✓ <b>Đang thanh toán riêng:</b> {selectedGroups[0].storeName}</span>
                  <span className="font-bold text-[#287DA8]">{money(total)}</span>
                </div>
              )}
              {savings > 0 && <div className="mb-3 space-y-2 text-sm"><div className="flex justify-between text-slate-500"><span>Tiền hàng trước giảm</span><span>{money(subtotal)}</span></div><div className="flex justify-between text-emerald-700"><span>Ưu đãi sản phẩm · Tự động áp dụng</span><span>−{money(savings)}</span></div></div>}<div className="mb-4 flex justify-between text-sm">
                <span className="text-slate-600">Tổng cộng</span>
                <b className="text-lg text-[#287DA8]">{money(total)}</b>
              </div>
              <motion.button
                whileHover={{ scale: 1.02 }}
                whileTap={{ scale: 0.98 }}
                disabled={!selectedCart.length}
                onClick={() => setCheckoutOpen(true)}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#287DA8] py-3 font-semibold text-white shadow-sm transition hover:bg-[#206588] disabled:bg-slate-300 disabled:cursor-not-allowed cursor-pointer"
              >
                {selectedGroups.length === 1
                  ? `Thanh toán riêng: ${selectedGroups[0].storeName} (${money(total)})`
                  : `Thanh toán ${selectedCount} sản phẩm đã chọn`} <ArrowRight size={17} />
              </motion.button>
              {cart.length > 0 && (
                <button
                  onClick={() => setCart([])}
                  className="mt-3 w-full text-center text-xs text-slate-400 hover:text-rose-600 transition-colors cursor-pointer"
                >
                  Xóa toàn bộ giỏ
                </button>
              )}
            </div>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>

    {/* Checkout Modal */}
    <AnimatePresence>
      {checkoutOpen && (
        <div className="fixed inset-0 z-[60] grid place-items-center overflow-auto p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs"
            onClick={() => !busy && setCheckoutOpen(false)}
          />

          <motion.form
            initial={{ opacity: 0, scale: 0.92, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.92, y: 16 }}
            transition={{ type: 'spring', damping: 26, stiffness: 300 }}
            onSubmit={checkout}
            noValidate
            onClick={(e) => e.stopPropagation()}
            className="relative z-10 my-auto flex max-h-[calc(100dvh-2rem)] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-slate-100 bg-white shadow-2xl"
          >
            <div className="flex shrink-0 items-start justify-between gap-4 border-b border-slate-100 px-5 py-5 sm:px-7">
              <div>
                <h2 className="text-xl font-bold text-slate-900">Thông tin giao hàng</h2>
                <p className="mt-1 text-sm text-slate-500">{selectedGroups.length > 1 ? `${selectedGroups.length} cửa hàng · ${selectedGroups.length} đơn hàng riêng` : `Đơn hàng từ ${selectedCart[0]?.product.store.name || ''}`}</p>
              </div>
              <motion.button
                whileHover={{ scale: 1.1, rotate: 90 }}
                whileTap={{ scale: 0.9 }}
                transition={{ duration: 0.2 }}
                type="button"
                onClick={() => setCheckoutOpen(false)}
                aria-label="Đóng"
                className="grid h-8 w-8 place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X size={18} />
              </motion.button>
            </div>

            <div className="grid min-h-0 gap-6 overflow-y-auto p-5 sm:p-7 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] lg:overflow-hidden">
            <div className="grid min-w-0 content-start gap-4 sm:grid-cols-2 lg:overflow-y-auto lg:pr-2">
              {currentSelectedAddress && !isManualAddress ? (
                /* =================== SHOPEE STYLE: SAVED / DEFAULT ADDRESS CARD =================== */
                <div className="min-w-0 sm:col-span-2 space-y-3">
                  <div className="rounded-2xl border border-sky-200 bg-gradient-to-b from-sky-50/70 via-sky-50/30 to-white p-4 sm:p-5 shadow-xs">
                    <div className="flex items-center justify-between pb-3 border-b border-sky-100">
                      <div className="flex items-center gap-2">
                        <MapPin className="h-4 w-4 text-rose-500" />
                        <span className="text-sm font-bold text-slate-900 tracking-tight">Địa chỉ nhận hàng</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowAddressModal(true)}
                        className="text-xs font-bold text-[#0E6BA8] hover:text-[#084b75] hover:underline cursor-pointer flex items-center gap-1"
                      >
                        Thay đổi
                      </button>
                    </div>

                    <div className="pt-3 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="space-y-1.5 flex-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-slate-900">{form.customerName}</span>
                          <span className="text-xs font-semibold text-slate-500 tabular-nums">({form.customerPhone})</span>
                          {currentSelectedAddress.isDefault && (
                            <span className="rounded border border-rose-500 bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-600">
                              Mặc định
                            </span>
                          )}
                          {deliveryLocation ? (
                            <span className="rounded border border-emerald-500 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 inline-flex items-center gap-1">
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                              Đã ghim GPS
                            </span>
                          ) : (
                            <span className="rounded border border-amber-400 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-700">
                              Chưa có GPS
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-700 leading-relaxed font-normal">
                          {form.deliveryAddress}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowAddressModal(true)}
                        className="self-start sm:self-center shrink-0 rounded-lg border border-[#0E6BA8] bg-white px-3 py-1.5 text-xs font-semibold text-[#0E6BA8] hover:bg-sky-50 hover:border-[#084b75] transition-colors cursor-pointer shadow-2xs"
                      >
                        Đổi địa chỉ
                      </button>
                    </div>

                    <div className="mt-3 pt-2.5 border-t border-sky-100 flex items-center gap-1.5 text-[11px] text-slate-500">
                      <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span>Địa chỉ được cố định từ Sổ địa chỉ (không cho sửa tay). Để giao nơi khác, vui lòng bấm <strong>"Đổi địa chỉ"</strong>.</span>
                    </div>
                  </div>

                  {/* Bản đồ Goong hiển thị đúng vị trí của địa chỉ mặc định */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs text-slate-600">
                      <span className="font-semibold flex items-center gap-1 text-slate-700">
                        <MapPin className="w-3.5 h-3.5 text-emerald-600" />
                        Vị trí giao hàng trên bản đồ Goong:
                      </span>
                      {deliveryLocation && (
                        <span className="font-mono text-[11px] text-slate-400">
                          {deliveryLocation.lat.toFixed(6)}, {deliveryLocation.lng.toFixed(6)}
                        </span>
                      )}
                    </div>
                    <DeliveryAddressMap
                      address={form.deliveryAddress}
                      location={deliveryLocation}
                      onSelect={() => {}}
                    />
                  </div>

                  {/* Delivery Range Indicators */}
                  {deliveryQuote.status === 'loading' && (
                    <p className="mt-1.5 text-xs text-slate-500">Đang kiểm tra khoảng cách giao hàng (bán kính ≤ 5 km)...</p>
                  )}
                  {deliveryQuote.status === 'eligible' && (
                    <div className="mt-1.5 flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-800">
                      <MapPin className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                      <span>
                        Trong phạm vi giao hàng{deliveryQuote.distanceKm !== undefined ? ` (${deliveryQuote.distanceKm.toFixed(1)} km / ≤ ${deliveryQuote.maxDistanceKm || 5} km)` : ' (≤ 5 km)'}.
                      </span>
                    </div>
                  )}
                  {deliveryQuote.status === 'out_of_range' && (
                    <div className="mt-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                      <p className="font-semibold">
                        Ngoài phạm vi giao hàng{deliveryQuote.distanceKm !== undefined ? ` (${deliveryQuote.distanceKm.toFixed(1)} km > ${deliveryQuote.maxDistanceKm || 5} km)` : ' (> 5 km)'}
                      </p>
                      <p className="mt-0.5 text-[11px]">{deliveryQuote.message || 'Vui lòng chọn địa chỉ gần cửa hàng hơn hoặc đổi cửa hàng khác.'}</p>
                    </div>
                  )}
                  {(deliveryQuote.status === 'missing_coords' || coordMissingPrompt) && (
                    <div className="mt-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 space-y-1">
                      <p className="font-semibold">Địa chỉ chưa có tọa độ GPS (bắt buộc để tính bán kính 5 km)</p>
                      <p className="text-[11px]">Hãy bấm vào bản đồ hoặc cập nhật tọa độ trong Sổ địa chỉ.</p>
                      {isCustomerLoggedIn && (
                        <Link to="/customer/profile?tab=ADDRESSES" className="inline-block font-semibold text-[#0E6BA8] hover:underline">
                          Mở Sổ địa chỉ & ghim GPS →
                        </Link>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                /* =================== MANUAL ENTRY MODE =================== */
                <>
                  {isCustomerLoggedIn && savedAddresses.length > 0 && (
                    <div className="sm:col-span-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 rounded-xl border border-sky-200 bg-sky-50/70 p-3">
                      <span className="text-xs text-slate-700 font-medium">
                        Bạn đang ở chế độ <strong>nhập địa chỉ giao hàng mới</strong>.
                      </span>
                      <button
                        type="button"
                        onClick={handleRevertToSaved}
                        className="text-xs font-bold text-[#0E6BA8] hover:underline cursor-pointer self-start sm:self-auto"
                      >
                        ← Dùng lại địa chỉ mặc định ({savedAddresses.length})
                      </button>
                    </div>
                  )}

                  <div>
                    <label htmlFor="checkout-customerName" className="mb-1.5 block text-sm font-medium text-slate-800">Họ và tên người nhận <span className="text-rose-600">*</span></label>
                    <input
                      id="checkout-customerName"
                      name="customerName"
                      autoComplete="shipping name"
                      required
                      maxLength={100}
                      value={form.customerName}
                      onChange={(e) => setForm({ ...form, customerName: e.target.value })}
                      onBlur={() => touchContact('customerName')}
                      aria-invalid={Boolean(visibleContactError('customerName'))}
                      aria-describedby="checkout-name-hint checkout-name-error"
                      placeholder="Họ và tên người nhận"
                      className={`w-full rounded-xl border px-4 py-3 text-sm outline-none transition focus:ring-2 ${visibleContactError('customerName') ? 'border-rose-500 focus:border-rose-500 focus:ring-rose-500/10' : 'border-slate-200 focus:border-teal-600 focus:ring-teal-600/10'}`}
                    />
                    <p id="checkout-name-hint" className="mt-1 text-xs text-slate-500">Nhập đầy đủ họ và tên của người trực tiếp nhận hàng.</p>
                    {visibleContactError('customerName') && <p id="checkout-name-error" role="alert" className="mt-1 text-xs text-rose-600">{visibleContactError('customerName')}</p>}
                  </div>

                  <div>
                    <label htmlFor="checkout-customerPhone" className="mb-1.5 block text-sm font-medium text-slate-800">Số điện thoại người nhận <span className="text-rose-600">*</span></label>
                    <input
                      id="checkout-customerPhone"
                      name="customerPhone"
                      autoComplete="shipping tel-national"
                      inputMode="numeric"
                      required
                      type="tel"
                      maxLength={20}
                      value={form.customerPhone}
                      onChange={(e) => setForm({ ...form, customerPhone: e.target.value })}
                      onBlur={() => touchContact('customerPhone')}
                      aria-invalid={Boolean(visibleContactError('customerPhone'))}
                      aria-describedby="checkout-phone-hint checkout-phone-error"
                      placeholder="Số điện thoại"
                      className={`w-full rounded-xl border px-4 py-3 text-sm outline-none transition focus:ring-2 ${visibleContactError('customerPhone') ? 'border-rose-500 focus:border-rose-500 focus:ring-rose-500/10' : 'border-slate-200 focus:border-teal-600 focus:ring-teal-600/10'}`}
                    />
                    <p id="checkout-phone-hint" className="mt-1 text-xs text-slate-500">Dùng số di động Việt Nam gồm 10 chữ số.</p>
                    {visibleContactError('customerPhone') && <p id="checkout-phone-error" role="alert" className="mt-1 text-xs text-rose-600">{visibleContactError('customerPhone')}</p>}
                  </div>

                  <div className="min-w-0 sm:col-span-2">
                    <label htmlFor="checkout-deliveryAddress" className="mb-1.5 block text-sm font-medium text-slate-800">Địa chỉ nhận hàng mới <span className="text-rose-600">*</span></label>
                    <textarea
                      id="checkout-deliveryAddress"
                      name="deliveryAddress"
                      autoComplete="shipping street-address"
                      required
                      maxLength={255}
                      value={form.deliveryAddress}
                      onChange={(e) => { ++addressSelectionVersion.current; setStoreDistances({}); setDistancesLoading(false); setForm((previous) => ({ ...previous, deliveryAddress: e.target.value })); setIsManualAddress(true); setDeliveryLocation(null); setSelectedSavedAddressId(''); }}
                      onBlur={() => touchContact('deliveryAddress')}
                      aria-invalid={Boolean(visibleContactError('deliveryAddress'))}
                      aria-describedby="checkout-address-hint checkout-address-error"
                      placeholder="Nhập số nhà, tên đường, phường/xã..."
                      rows={3}
                      className={`w-full resize-none rounded-xl border px-4 py-3 text-sm outline-none transition focus:ring-2 ${visibleContactError('deliveryAddress') ? 'border-rose-500 focus:border-rose-500 focus:ring-rose-500/10' : 'border-slate-200 focus:border-teal-600 focus:ring-teal-600/10'}`}
                    />
                    <DeliveryAddressMap
                      address={form.deliveryAddress}
                      location={deliveryLocation}
                      onSelect={(address, point) => {
                        ++addressSelectionVersion.current;
                        setStoreDistances({});
                        setForm((previous) => ({ ...previous, deliveryAddress: address }));
                        setDeliveryLocation(point);
                        setCoordMissingPrompt(false);
                      }}
                    />
                    {deliveryQuote.status === 'loading' && (
                      <p className="mt-1.5 text-xs text-slate-500">Đang kiểm tra khoảng cách giao hàng (bán kính ≤ 5 km)...</p>
                    )}
                    {deliveryQuote.status === 'eligible' && (
                      <div className="mt-1.5 flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-800">
                        <MapPin className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                        <span>
                          Trong phạm vi giao hàng{deliveryQuote.distanceKm !== undefined ? ` (${deliveryQuote.distanceKm.toFixed(1)} km / ≤ ${deliveryQuote.maxDistanceKm || 5} km)` : ' (≤ 5 km)'}.
                        </span>
                      </div>
                    )}
                    {deliveryQuote.status === 'out_of_range' && (
                      <div className="mt-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                        <p className="font-semibold">
                          Ngoài phạm vi giao hàng{deliveryQuote.distanceKm !== undefined ? ` (${deliveryQuote.distanceKm.toFixed(1)} km > ${deliveryQuote.maxDistanceKm || 5} km)` : ' (> 5 km)'}
                        </p>
                        <p className="mt-0.5 text-[11px]">{deliveryQuote.message || 'Vui lòng chọn địa chỉ gần cửa hàng hơn hoặc đổi cửa hàng khác.'}</p>
                      </div>
                    )}
                    {(deliveryQuote.status === 'missing_coords' || coordMissingPrompt) && (
                      <div className="mt-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 space-y-1">
                        <p className="font-semibold">Địa chỉ chưa có tọa độ GPS (bắt buộc để tính bán kính 5 km)</p>
                        <p className="text-[11px]">Hãy bấm vào bản đồ bên trên để ghim vị trí chính xác, hoặc cập nhật tọa độ trong Sổ địa chỉ.</p>
                      </div>
                    )}
                    <p id="checkout-address-hint" className="mt-1 text-xs text-slate-500">Ghi rõ số nhà/đường hoặc thôn/ấp, phường/xã và tỉnh/thành phố. Thêm tòa nhà, tầng, căn hộ nếu có.</p>
                    {visibleContactError('deliveryAddress') && <p id="checkout-address-error" role="alert" className="mt-1 text-xs text-rose-600">{visibleContactError('deliveryAddress')}</p>}
                  </div>
                </>
              )}
              <p className="rounded-lg bg-sky-50 p-3 text-xs leading-relaxed text-slate-600 sm:col-span-2">Vui lòng kiểm tra chính xác họ tên, số điện thoại và địa chỉ của người nhận trước khi đặt hàng để cửa hàng liên hệ và giao đúng người.</p>
            </div>

            <div className="flex min-w-0 flex-col rounded-2xl border border-slate-100 bg-slate-50/80 p-4 sm:p-5 lg:overflow-y-auto">
            <div>
              <p className="mb-2 text-sm font-semibold text-slate-800">Phương thức thanh toán</p>
              <motion.label
                whileHover={{ scale: 1.01 }}
                whileTap={{ scale: 0.99 }}
                className={`mb-2 flex cursor-pointer items-center gap-3 rounded-xl border p-3 transition-colors ${
                  form.paymentMethod === 'PAYOS' ? 'border-teal-600 bg-[#EAF4F9]' : 'border-slate-200 hover:bg-slate-50'
                }`}
              >
                <input
                  type="radio"
                  name="payment"
                  checked={form.paymentMethod === 'PAYOS'}
                  onChange={() => setForm({ ...form, paymentMethod: 'PAYOS' })}
                  className="accent-[#287DA8]"
                />
                <span className="flex-1">
                  <div className="flex items-center justify-between">
                    <b className="block text-sm text-slate-900">Thanh toán trực tuyến PayOS</b>
                    {!isCustomerLoggedIn && (
                      <span className="rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700">
                        Cần đăng nhập
                      </span>
                    )}
                  </div>
                  <small className="text-slate-500">Quét mã VietQR / Chuyển khoản ngân hàng</small>
                </span>
              </motion.label>
              <div
                className={`rounded-xl border transition-colors ${
                  form.paymentMethod === 'CASH_ON_DELIVERY' ? 'border-[#287DA8] bg-[#EAF4F9]/60 shadow-xs' : 'border-slate-200 hover:bg-slate-50'
                }`}
              >
                <motion.label
                  whileHover={{ scale: 1.005 }}
                  whileTap={{ scale: 0.995 }}
                  className="flex cursor-pointer items-center gap-3 p-3"
                >
                  <input
                    type="radio"
                    name="payment"
                    checked={form.paymentMethod === 'CASH_ON_DELIVERY'}
                    onChange={() => setForm({ ...form, paymentMethod: 'CASH_ON_DELIVERY' })}
                    className="accent-[#287DA8]"
                  />
                  <span className="flex-1">
                    <div className="flex items-center justify-between">
                      <b className="block text-sm text-slate-900">Tiền mặt khi nhận hàng (COD)</b>
                    </div>
                    <small className="text-slate-500">Thanh toán tiền mặt khi nhận hàng</small>
                  </span>
                </motion.label>

                <AnimatePresence>
                  {form.paymentMethod === 'CASH_ON_DELIVERY' && (
                    <motion.div
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={{ opacity: 0, height: 0 }}
                      transition={{ duration: 0.24, ease: 'easeOut' }}
                      className="overflow-hidden border-t border-slate-200/60 bg-slate-50/70 p-3 pt-2.5 rounded-b-xl space-y-2.5"
                    >
                      <div className="flex items-center gap-2 rounded-xl bg-white p-2.5 text-[11.5px] text-slate-600 border border-slate-200/70">
                        <Banknote size={15} className="text-slate-400 shrink-0" />
                        <span>Vui lòng chuẩn bị tiền mặt thanh toán cho shipper khi nhận hàng.</span>
                      </div>                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>

            <div className="mt-5 border-t border-slate-200 pt-4 lg:mt-auto lg:pt-5">
            {selectedGroups.length > 1 && <div className="mb-4 space-y-2 rounded-xl bg-sky-50 p-3 text-xs text-slate-600">
              {selectedGroups.map((group) => <div key={group.storeId} className="flex justify-between gap-3"><span>{group.storeName}</span><b>{money(group.lines.reduce((sum, line) => sum + salePrice(line.product) * line.quantity, 0))}</b></div>)}
              <p className="border-t border-sky-100 pt-2">{form.paymentMethod === 'PAYOS' ? 'Sau khi đặt hàng, thanh toán PayOS riêng cho từng đơn trong lịch sử đơn hàng.' : 'Thanh toán COD riêng khi nhận hàng của từng cửa hàng.'}</p>
            </div>}
            {savings > 0 && <div className="mb-3 space-y-2 text-sm"><div className="flex justify-between text-slate-500"><span>Tiền hàng trước giảm</span><span>{money(subtotal)}</span></div><div className="flex justify-between text-emerald-700"><span>Ưu đãi sản phẩm · Tự động áp dụng</span><span>−{money(savings)}</span></div></div>}<div className="flex items-center justify-between gap-3 text-sm">
              <span className="text-slate-600">Tổng thanh toán</span>
              <b className="text-lg text-[#287DA8]">{money(total)}</b>
            </div>

            {notice && (
              <div role="alert" className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700">
                {notice}
              </div>
            )}

            <motion.button
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.98 }}
              disabled={busy}
              className="mt-4 w-full rounded-xl bg-[#287DA8] py-3 font-bold text-white shadow-sm transition hover:bg-[#206588] disabled:opacity-60 flex items-center justify-center gap-2 cursor-pointer"
            >
              {selectedGroups.length > 1 ? (
                busy ? 'Đang đặt hàng tại các cửa hàng...' : `Đặt ${selectedGroups.length} đơn hàng`
              ) : busy ? (
                form.paymentMethod === 'PAYOS'
                  ? 'Đang chuyển đến PayOS...'
                  : 'Đang đặt hàng...'
              ) : form.paymentMethod === 'PAYOS' ? (
                'Thanh toán PayOS'

              ) : (
                'Xác nhận đặt hàng'
              )}
            </motion.button>
            <p className="mt-3 flex items-center justify-center gap-1 text-center text-[11px] text-slate-400">
              <CheckCircle2 size={13} className="text-teal-600" />
              Thông tin đơn hàng được gửi an toàn đến cửa hàng
            </p>
            </div>
            </div>
            </div>
          </motion.form>

          {/* Modal Xác nhận địa chỉ giao hàng hiện tại trước khi thanh toán */}
          {confirmAddressOpen && currentSelectedAddress && !isManualAddress && (
            <div className="fixed inset-0 z-[75] flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4">
              <div
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl space-y-4 motion-view-enter"
              >
                <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-100">
                  <div>
                    <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                      <MapPin className="w-4.5 h-4.5 text-[#0E6BA8]" />
                      Xác nhận địa chỉ giao hàng
                    </h3>
                    <p className="text-xs text-slate-500 mt-1">
                      Bạn xác nhận đặt hàng và thanh toán với địa chỉ nhận hàng hiện tại?
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setConfirmAddressOpen(false)}
                    className="text-slate-400 hover:text-slate-600 p-1 rounded-lg hover:bg-slate-100 transition cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <div className="rounded-xl border border-sky-200 bg-sky-50/60 p-3.5 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-slate-900">{form.customerName}</span>
                    <span className="text-xs font-semibold text-slate-600 tabular-nums">({form.customerPhone})</span>
                    {currentSelectedAddress.isDefault && (
                      <span className="rounded border border-rose-500 bg-rose-50 px-1.5 py-0.5 text-[10px] font-bold text-rose-600">
                        Mặc định
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-700 leading-relaxed">
                    {form.deliveryAddress ||
                      currentSelectedAddress.addressDetail ||
                      currentSelectedAddress.fullAddress ||
                      [currentSelectedAddress.streetAddress || currentSelectedAddress.addressLine, currentSelectedAddress.ward, currentSelectedAddress.district, currentSelectedAddress.city].filter(Boolean).join(', ') ||
                      currentSelectedAddress.address_detail}
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmAddressOpen(false);
                      setShowAddressModal(true);
                    }}
                    className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition cursor-pointer"
                  >
                    Đổi địa chỉ
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmAddressOpen(false)}
                    className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 transition cursor-pointer"
                  >
                    Hủy
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setConfirmAddressOpen(false);
                      void executeCheckout();
                    }}
                    className="rounded-xl bg-[#287DA8] px-4 py-2 text-xs font-bold text-white hover:bg-[#206588] disabled:opacity-60 transition cursor-pointer"
                  >
                    {busy ? 'Đang xử lý...' : 'Xác nhận thanh toán'}
                  </button>
                </div>
              </div>
            </div>
          )}

        </div>
      )}
    </AnimatePresence>

    {/* Modal Shopee Style: Danh sách địa chỉ của tôi */}
    {showAddressModal && (
      <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4">
        <div
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl space-y-4 max-h-[85vh] flex flex-col motion-view-enter"
        >
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <div>
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <MapPin className="w-4.5 h-4.5 text-rose-500" />
                Địa chỉ nhận hàng của tôi
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">Chọn địa chỉ đã lưu hoặc tạo địa chỉ giao hàng mới</p>
            </div>
            <button
              type="button"
              onClick={() => setShowAddressModal(false)}
              className="text-slate-400 hover:text-slate-600 p-1 rounded-lg hover:bg-slate-100 transition cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="space-y-2.5 overflow-y-auto flex-1 pr-1">
            {savedAddresses.map((addr) => {
              const idVal = String(addr.id || addr.addressId || addr.customerAddressId);
              const isSelected = idVal === selectedSavedAddressId && !isManualAddress;
              const text = addr.addressDetail || addr.fullAddress || [addr.streetAddress || addr.addressLine, addr.ward, addr.district, addr.city].filter(Boolean).join(', ') || addr.address_detail || '';
              const hasGps = Number.isFinite(Number(addr.latitude ?? addr.lat)) && Number.isFinite(Number(addr.longitude ?? addr.lng));
              const lat = Number(addr.latitude ?? addr.lat);
              const lng = Number(addr.longitude ?? addr.lng);

              return (
                <div
                  key={idVal}
                  onClick={() => handleSelectSavedAddress(addr)}
                  className={`cursor-pointer rounded-xl border p-3.5 transition-all ${
                    isSelected
                      ? 'border-[#0E6BA8] bg-sky-50/70 ring-1 ring-[#0E6BA8]/30 shadow-xs'
                      : 'border-slate-200 hover:border-slate-300 hover:bg-slate-50/50'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <div className="mt-1 shrink-0">
                      <div className={`w-4 h-4 rounded-full border flex items-center justify-center ${
                        isSelected ? 'border-[#0E6BA8] bg-[#0E6BA8]' : 'border-slate-300 bg-white'
                      }`}>
                        {isSelected && <div className="w-1.5 h-1.5 rounded-full bg-white" />}
                      </div>
                    </div>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-slate-900 text-xs sm:text-sm">
                          {addr.recipientName || user?.fullName}
                        </span>
                        <span className="text-xs text-slate-500 font-medium">
                          ({addr.phone || user?.phone})
                        </span>
                        {addr.isDefault ? (
                          <span className="rounded border border-rose-500 bg-rose-50 px-1.5 py-0.5 text-[10px] font-bold text-rose-600">
                            Mặc định
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleMakeAddressDefault(addr);
                            }}
                            className="rounded border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-medium text-slate-600 hover:border-[#0E6BA8] hover:text-[#0E6BA8] hover:bg-sky-50/50 transition cursor-pointer"
                          >
                            Đặt làm mặc định
                          </button>
                        )}
                        {hasGps && (
                          <span className="rounded border border-emerald-500 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                            GPS hợp lệ
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-600 leading-relaxed font-normal">
                        {text}
                      </p>
                      {hasGps && (
                        <p className="text-[10.5px] font-mono text-slate-400">
                          Tọa độ: {lat.toFixed(5)}, {lng.toFixed(5)}
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row gap-2">
            <button
              type="button"
              onClick={handleUseNewAddress}
              className="flex-1 flex items-center justify-center gap-1.5 rounded-xl border border-dashed border-slate-300 py-2.5 text-xs font-semibold text-slate-700 hover:border-[#0E6BA8] hover:text-[#0E6BA8] hover:bg-sky-50 transition cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Giao đến địa chỉ mới (Nhập thủ công)
            </button>
            <Link
              to="/customer/profile?tab=ADDRESSES"
              onClick={() => setShowAddressModal(false)}
              className="shrink-0 text-center rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-medium text-slate-600 hover:bg-slate-100 transition"
            >
              Quản lý Sổ địa chỉ
            </Link>
          </div>
        </div>
      </div>
    )}

    <PayOSCancelRecoveryModal
      isOpen={!!recoveryOrder}
      order={recoveryOrder}
      onClose={() => setRecoveryOrder(null)}
      onSwitchedToCod={(orderId) => {
        try { sessionStorage.removeItem('pending_payos_order'); } catch {}
        setRecoveryOrder(null);
        setNotice(`Đơn hàng #${recoveryOrder?.orderNumber || orderId} đã được chuyển sang thanh toán Tiền mặt khi nhận hàng (COD)!`);
      }}
      onCancelled={(orderId) => {
        publishOrderEvent('ORDER_CANCELLED', { orderId, orderNumber: recoveryOrder?.orderNumber, status: 'CANCELLED', reason: 'Khách hàng hủy thanh toán PayOS' });
        try { sessionStorage.removeItem('pending_payos_order'); } catch {}
        setRecoveryOrder(null);
        setNotice(`Đơn hàng #${recoveryOrder?.orderNumber || orderId} đã được hủy theo yêu cầu của bạn.`);
      }}
    />
    {receipt && (
      <StorefrontReceipt
        order={receipt}
        loggedIn={isCustomerLoggedIn}
        paymentError={
          receipt.paymentMethod === 'PAYOS' &&
          receipt.paymentStatus !== 'PAID' &&
          notice &&
          !/thành công|Đã hủy đơn hàng/i.test(notice)
            ? notice
            : undefined
        }
        onClose={() => setReceipt(null)}
        onPayAhead={async (orderToPay) => {
          const oId = String(orderToPay.id);
          const oCode = orderToPay.orderNumber || oId;
          const oAmount = Number(orderToPay.totalAmount || 0);
          try {
            toast.info('Đang tạo mã QR PayOS...');
            const res = await api.post('/payments/payos/create-link', { orderId: oId });
            const data = res.data?.data || res.data;
            let payosAmount = Number(data?.amount);
            const checkoutUrl = typeof data?.checkoutUrl === 'string' ? data.checkoutUrl.trim() : '';
            let qrCode = typeof data?.qrCode === 'string' ? data.qrCode.trim() : '';
            const paymentLinkId = data?.paymentLinkId;
            if (!Number.isSafeInteger(oAmount) || oAmount <= 0) {
              throw new Error('Đơn hàng chưa có tổng tiền hợp lệ.');
            }
            // Reused pending links can omit qrCode in create-link. Fetch the
            // PayOS request details by link ID so the modal receives the QR
            // payload belonging to this exact payment request.
            if (!qrCode && paymentLinkId) {
              const detailsResponse = await api.get(`/payments/payos/payment-requests/${encodeURIComponent(paymentLinkId)}`);
              const details = detailsResponse.data?.data?.data || detailsResponse.data?.data || detailsResponse.data;
              const detailsAmount = Number(details?.amount);
              const detailsQrCode = typeof details?.qrCode === 'string' ? details.qrCode.trim() : '';
              if (Number.isFinite(detailsAmount)) payosAmount = detailsAmount;
              if (detailsQrCode) qrCode = detailsQrCode;
            }
            if (payosAmount !== oAmount) {
              throw new Error(`Số tiền PayOS (${Number.isFinite(payosAmount) ? payosAmount.toLocaleString('vi-VN') : 'không xác định'} ₫) không khớp tổng tiền đơn hàng (${oAmount.toLocaleString('vi-VN')} ₫).`);
            }
            if (!qrCode) {
              throw new Error(checkoutUrl
                ? 'PayOS chưa trả về dữ liệu QR cho liên kết này. Hãy mở liên kết PayOS để hoàn tất thanh toán.'
                : 'PayOS chưa trả về mã QR hoặc liên kết thanh toán.');
            }
            setPayosModalData({
              orderId: oId,
              orderNumber: String(data?.orderCode || oCode),
              amount: payosAmount,
              qrCode,
              checkoutUrl: checkoutUrl || undefined,
              paymentLinkId,
              order: orderToPay,
            });
          } catch (err: any) {
            toast.error(err.response?.data?.message || err.message || 'Không thể mở mã QR PayOS lúc này.');
          }
        }}
      />
    )}
    {marketplaceResult && <MarketplaceReceipt result={marketplaceResult} onRemoveStore={removeStoreFromCart} onClose={() => {
      if (marketplaceResult.failed.length) setCartOpen(true);
      setMarketplaceResult(null);
    }} onPayOrder={async (placed) => {
      const oId = String(placed.id || placed.orderId);
      const oCode = placed.orderNumber || placed.orderCode || oId;
      const oAmount = Number(placed.totalAmount || 0);
      try {
        toast.info('Đang tạo mã quét QR PayOS...');
        const res = await api.post('/payments/payos/create-link', { orderId: oId });
        const data = res.data?.data || res.data;
        if (data?.checkoutUrl || data?.qrCode) {
          setPayosModalData({
            orderId: oId,
            orderNumber: String(data.orderCode || oCode),
            amount: Number(data.amount || oAmount),
            qrCode: data.qrCode,
            checkoutUrl: data.checkoutUrl,
            paymentLinkId: data.paymentLinkId,
            order: placed,
          });
        }
      } catch (err: any) {
        toast.error(err.response?.data?.message || 'Không thể mở mã QR PayOS lúc này.');
      }
    }} />}
    {payosModalData && (
      <PayOSOrderQrModal
        isOpen={Boolean(payosModalData)}
        onClose={() => {
          if (cancelledPayosOrderIdRef.current && String(cancelledPayosOrderIdRef.current) === String(payosModalData?.orderId)) {
            cancelledPayosOrderIdRef.current = null;
            setPayosModalData(null);
            return;
          }
          setReceipt((prev) => {
            if (
              prev &&
              String(prev.id) === String(payosModalData?.orderId) &&
              ['PAID', 'COMPLETED', 'SUCCESS', 'SUCCEEDED'].includes(String(prev.paymentStatus || '').toUpperCase())
            ) {
              return prev;
            }
            return payosModalData?.order || prev;
          });
          setPayosModalData(null);
        }}
        orderId={payosModalData.orderId}
        orderNumber={payosModalData.orderNumber}
        amount={payosModalData.amount}
        qrCode={payosModalData.qrCode}
        checkoutUrl={payosModalData.checkoutUrl}
        paymentLinkId={payosModalData.paymentLinkId}
        onSuccess={() => {
          const completedOrder: Order = normalizeOrder({
            ...(payosModalData.order || {
              id: payosModalData.orderId,
              orderNumber: payosModalData.orderNumber,
              totalAmount: payosModalData.amount,
              paymentMethod: 'PAYOS',
              customerName: form.customerName,
              customerPhone: form.customerPhone,
              deliveryAddress: form.deliveryAddress,
              items: [],
              orderStatus: 'CONFIRMED',
              paymentStatus: 'PAID',
              createdAt: new Date().toISOString(),
            }),
            paymentStatus: 'PAID',
            orderStatus: 'CONFIRMED',
            status: 'CONFIRMED',
          });
          setPayosModalData(null);
          setCart((old) => old.filter((line) => !line.selected));
          setReceipt(completedOrder);
          setNotice(`Đơn hàng #${payosModalData.orderNumber} đã thanh toán PayOS thành công! Cửa hàng đang chuẩn bị sản phẩm.`);
        }}
        onCancelled={() => {
          cancelledPayosOrderIdRef.current = String(payosModalData.orderId);
          setPayosModalData(null);
          setReceipt(null);
          setNotice(`Đã hủy đơn hàng #${payosModalData.orderNumber}.`);
        }}
      />
    )}
    {busy && form.paymentMethod === 'PAYOS' && (
      <div role="status" aria-live="polite" className="fixed inset-0 z-[110] grid place-items-center bg-slate-900/45 p-4">
        <div className="flex items-center gap-3 rounded-2xl bg-white p-6 text-sm font-semibold text-slate-800 shadow-xl">
          <RefreshCw aria-hidden="true" className="h-5 w-5 animate-spin text-[#287DA8]" />
          {selectedGroups.length > 1 ? 'Đang tạo đơn riêng cho từng cửa hàng…' : 'Đang chuyển đến trang thanh toán PayOS…'}
        </div>
      </div>
    )}
  </motion.main>
  );
};
