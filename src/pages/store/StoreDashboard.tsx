import { formatVndInput, isWholeNumber, parseVndInput } from '../../utils/input-validation';
import { loadCustomerOrderList as loadCompleteOrderList } from '../../services/customer-order-list';
import { displayProductImage } from '../../data/productImages';
// @refresh reset
import './StoreDashboard.css';
import { deliveryMapUrl } from '../../services/delivery-location';
import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence, type Variants } from 'framer-motion';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';
import { api } from '../../services/api';
import { walletService } from '../../services/wallet.service';
import { driversService } from '../../services/drivers.service';
import { subscribeToStore, getSocket } from '../../services/socket';
import { useAuth } from '../../context/AuthContext';
import { useSound } from '../../context/OrderSoundContext';
import { toast } from '../../context/ToastContext';
import { Order } from '../../types';
import { mergeOrderUpdate, normalizeOrder, normalizeOrderEvent, ORDER_EVENT, publishOrderEvent } from '../../services/order-events';
import { orderDashboardMetrics, formatMetric } from '../../services/dashboard-metrics';
import { ShippingContact } from '../../components/orders/ShippingContact';
import { subscribeRentalChannelEvents } from '../../services/rental-notifications';
import { getUserStoreId } from '../../services/order-reconciliation';
import { mediaService } from '../../services/media.service';
import { useStoreListingAccess } from '../../hooks/useStoreListingAccess';
import { getStoreSuspendedNotice } from '../../services/store-status';
import {
  AlertTriangle,
  Wallet,
  ShoppingBag,
  Clock,
  CheckCircle2,
  XCircle,
  Truck,
  Phone,
  MapPin,
  Radio,
  DollarSign,
  TrendingUp,
  X,
  Volume2,
  Search,
  Filter,
  Boxes,
  Package,
  Camera,
  Plus,
  Save,
  Trash2,
  Check,
  ExternalLink,
  ChevronDown,
  ChevronUp,
  ChevronLeft,
  ChevronRight,
  Eye,
  RefreshCw,
} from 'lucide-react';
import { StoreCatalogItem, getStoreCatalog, saveStoreCatalog } from '../../data/storeProductsData';

// The collapsed chart must not pull the charting library into the orders load.
const AnalyticsChart = React.lazy(() => import('../../components/AnalyticsChart').then((module) => ({ default: module.AnalyticsChart })));
const DeliveryResultDialog = React.lazy(() => import('../operations/DriverDeliveryPage').then((module) => ({ default: module.DeliveryResultDialog })));

const viDayMonthFormatter = new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit' });

const ORDER_PRIORITY_MAP: Record<string, number> = {
  PENDING: 1,
  CONFIRMED: 2,
  PREPARING: 3,
  PROCESSING: 3,
  READY_FOR_DELIVERY: 3,
  SHIPPING: 4,
  OUT_FOR_DELIVERY: 4,
  DELIVERY_FAILED: 4,
  DELIVERED: 5,
  COMPLETED: 6,
  CANCELLED: 7,
  REJECTED: 8,
};

const isActivePriorityOrder = (status: string) =>
  !['COMPLETED', 'CANCELLED', 'REJECTED'].includes(String(status || '').toUpperCase());

const STORE_TABLE_CONTAINER_VARIANTS: Variants = {
  hidden: { opacity: 0 },
  show: {
    opacity: 1,
    transition: { duration: 0.12 },
  },
};

const STORE_TABLE_ROW_VARIANTS: Variants = {
  hidden: { opacity: 0, y: 6 },
  show: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.12, ease: 'easeOut' },
  },
};

const buildChartDataFromOrders = (orders: Order[]) => {
  const byDay = new Map<string, { date: string; rawDate: Date; revenue: number }>();

  orders.forEach((order) => {
    if (order.status === 'CANCELLED' || order.status === 'REJECTED') return;
    const rawDate = new Date(order.createdAt);
    if (Number.isNaN(rawDate.getTime())) return;
    const key = rawDate.toISOString().slice(0, 10);
    const current = byDay.get(key) || {
      date: viDayMonthFormatter.format(rawDate),
      rawDate,
      revenue: 0,
    };
    current.revenue += Number((order as any).totalAmount || 0);
    byDay.set(key, current);
  });

  return Array.from(byDay.values())
    .sort((a, b) => a.rawDate.getTime() - b.rawDate.getTime())
    .slice(-14)
    .map(({ date, revenue }) => ({ date, revenue }));
};

export const StoreDashboard: React.FC = () => {
  const location = useLocation();
  const { user, token, logout } = useAuth();
  const suspendedNotice = getStoreSuspendedNotice(user);
  const isSuspended = suspendedNotice.isSuspended;
  const [showSuspendedModal, setShowSuspendedModal] = useState<boolean>(() => isSuspended);

  useEffect(() => {
    if (isSuspended) {
      setShowSuspendedModal(true);
    }
  }, [isSuspended]);
  const listingAccess = useStoreListingAccess(user);
  const storeId = getUserStoreId(user);
  const { playOrderChime, announceStoreOrder, testStoreBankSpeaker } = useSound();

  const [orders, setOrders] = useState<Order[]>(() => {
    try {
      if (typeof window !== 'undefined') {
        const key = 'sob_cached_orders_' + (user?.storeId || 'store');
        const raw = window.localStorage?.getItem(key) || window.sessionStorage?.getItem(key) || window.sessionStorage?.getItem('sob_cached_store_orders');
        if (raw) {
          const p = JSON.parse(raw);
          if (Array.isArray(p) && p.length > 0) return p.map(normalizeOrder);
        }
      }
    } catch { }
    return [];
  });
  const latestOrdersRef = useRef(orders);
  latestOrdersRef.current = orders;
  const [pendingStatusUpdates, setPendingStatusUpdates] = useState<Record<string, string>>({});
  const [deliveryResult, setDeliveryResult] = useState<Order | null>(null);
  useEffect(() => { setDeliveryResult(null); }, [user?.id, token]);
  const statusUpdatesRef = useRef(new Map<string, { previous: Order; displayStatus: string }>());
  const orderListRevision = useRef(0);
  const [loading, setLoading] = useState(() => {
    try {
      if (typeof window !== 'undefined') {
        const key = 'sob_cached_orders_' + (user?.storeId || 'store');
        const raw = window.localStorage?.getItem(key) || window.sessionStorage?.getItem(key) || window.sessionStorage?.getItem('sob_cached_store_orders');
        return !raw;
      }
    } catch { }
    return true;
  });
  const [ordersReady, setOrdersReady] = useState(() => {
    try {
      if (typeof window !== 'undefined') {
        const key = 'sob_cached_orders_' + (user?.storeId || 'store');
        const raw = window.localStorage?.getItem(key) || window.sessionStorage?.getItem(key) || window.sessionStorage?.getItem('sob_cached_store_orders');
        return Boolean(raw);
      }
    } catch { }
    return false;
  });
  const [ordersError, setOrdersError] = useState('');
  const [walletBalance, setWalletBalance] = useState<number | null>(null);
  useEffect(() => {
    if (!storeId || !token) return;
    let active = true;
    walletService.getWallet()
      .then((res: any) => {
        if (!active) return;
        const w = res?.data ?? res;
        const raw = w?.availableBalance ?? w?.balance;
        if (raw !== undefined && raw !== null && Number.isFinite(Number(raw))) {
          setWalletBalance(Number(raw));
        }
      })
      .catch(() => {});
    return () => { active = false; };
  }, [storeId, token]);
  const [searchParams, setSearchParams] = useSearchParams();
  const [statusFilter, setStatusFilter] = useState<string>(() => searchParams.get('status') || 'ALL');
  const [recentMovedOrderId, setRecentMovedOrderId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState<string>(() => searchParams.get('q') || searchParams.get('order') || '');
  const [inspectedOrderId, setInspectedOrderId] = useState<string | null>(() => searchParams.get('id'));
  const [openedStatusSnapshot, setOpenedStatusSnapshot] = useState<string | null>(null);
  const handledDeepOrderRef = useRef<string | null>(null);

  useEffect(() => {
    const orderNumber = searchParams.get('order');
    if (orderNumber) {
      setSearchQuery(orderNumber);
      setStatusFilter('ALL');
    }
  }, [searchParams]);

  const [sortBy, setSortBy] = useState<'PRIORITY' | 'NEWEST' | 'OLDEST'>('PRIORITY');
  const [showChart, setShowChart] = useState(false);

  // Pagination state (15 orders per page)
  const PAGE_SIZE = 15;
  const [currentPage, setCurrentPage] = useState<number>(() => Math.max(1, Number(searchParams.get('page')) || 1));

  useEffect(() => {
    const next = new URLSearchParams();
    if (statusFilter && statusFilter !== 'ALL') next.set('status', statusFilter);
    if (searchQuery.trim()) next.set('q', searchQuery.trim());
    if (currentPage > 1) next.set('page', String(currentPage));
    if (inspectedOrderId) next.set('id', inspectedOrderId);
    if (next.toString() !== searchParams.toString()) {
      setSearchParams(next, { replace: true });
    }
  }, [statusFilter, searchQuery, currentPage, inspectedOrderId, setSearchParams, searchParams]);

  const inspectedOrder = useMemo(
    () => (inspectedOrderId ? orders.find((o) => String(o.id) === String(inspectedOrderId) || String(o.orderNumber) === String(inspectedOrderId)) || null : null),
    [orders, inspectedOrderId]
  );

  const handleCloseDetail = () => {
    setInspectedOrderId(null);
    setOpenedStatusSnapshot(null);
    if (searchParams.has('id')) {
      const next = new URLSearchParams(searchParams);
      next.delete('id');
      setSearchParams(next, { replace: true });
    }
  };

  useEffect(() => {
    const deepId = searchParams.get('id');
    if (!deepId) {
      handledDeepOrderRef.current = null;
      return;
    }
    if (!ordersReady) return;
    if (handledDeepOrderRef.current === deepId) return;

    const matched = orders.find(
      (o) => String(o.id) === String(deepId) || String(o.orderNumber) === String(deepId)
    );

    handledDeepOrderRef.current = deepId;

    if (matched) {
      setInspectedOrderId(String(matched.id));
      if (openedStatusSnapshot === null) {
        setOpenedStatusSnapshot(String(matched.orderStatus || matched.status || ''));
      }
    } else {
      toast.warning(`Không tìm thấy đơn hàng #${deepId} hoặc đơn thuộc cửa hàng khác.`);
      setInspectedOrderId(null);
      const next = new URLSearchParams(searchParams);
      next.delete('id');
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, ordersReady, orders, openedStatusSnapshot, setSearchParams]);
  const tableTopRef = useRef<HTMLDivElement>(null);

  // Inventory state with exact number input & image upload
  const [showInventoryModal, setShowInventoryModal] = useState<boolean>(false);
  useBodyScrollLock(showInventoryModal);
  const [inventoryList, setInventoryList] = useState<StoreCatalogItem[]>(() => getStoreCatalog());
  const [inventorySearch, setInventorySearch] = useState<string>('');
  const [inventoryCategory, setInventoryCategory] = useState<string>('Tất cả');
  const [showAddProductForm, setShowAddProductForm] = useState<boolean>(false);
  const [saveToast, setSaveToast] = useState<string | null>(null);

  // New product form
  const [newProdName, setNewProdName] = useState('');
  const [newProdBrand, setNewProdBrand] = useState('');
  const [newProdCategory, setNewProdCategory] = useState<StoreCatalogItem['category']>('Nước mắm');
  const [newProdUnit, setNewProdUnit] = useState('Chai 520ml');
  const [newProdPrice, setNewProdPrice] = useState<number>(45000);
  const [newProdStock, setNewProdStock] = useState<number>(50);
  const [newProdImage, setNewProdImage] = useState<string>('');

  // POD view modal state
  const [showPodModal, setShowPodModal] = useState<boolean>(false);
  const [podLoading, setPodLoading] = useState<boolean>(false);
  const [podData, setPodData] = useState<{
    orderId: string;
    orderStatus: string;
    viewUrl: string;
    expiresAt?: string;
    deliveredAt?: string;
    driver?: { fullName?: string; phone?: string };
    orderNote?: string;
  } | null>(null);

  const handleOpenPodModal = async (order: Order) => {
    setShowPodModal(true);
    setPodLoading(true);
    setPodData(null);
    try {
      const res = await mediaService.getPodView(order.id);
      if (res?.success && res?.data) {
        setPodData({
          ...res.data,
          orderNote: (order as any).orderNote || (order as any).failureNote,
        });
      } else {
        const fallbackUrl = (order as any).podImageUrl || (order as any).evidenceImageUrl;
        if (fallbackUrl) {
          setPodData({
            orderId: String(order.id),
            orderStatus: order.status,
            viewUrl: fallbackUrl,
            deliveredAt: (order as any).deliveredAt,
            orderNote: (order as any).orderNote || (order as any).failureNote,
          });
        } else {
          toast.error('Không tìm thấy ảnh bằng chứng cho đơn hàng này');
          setShowPodModal(false);
        }
      }
    } catch (err: any) {
      const fallbackUrl = (order as any).podImageUrl || (order as any).evidenceImageUrl;
      if (fallbackUrl) {
        setPodData({
          orderId: String(order.id),
          orderStatus: order.status,
          viewUrl: fallbackUrl,
          deliveredAt: (order as any).deliveredAt,
          orderNote: (order as any).orderNote || (order as any).failureNote,
        });
      } else {
        toast.error(err?.response?.data?.message || err?.message || 'Chưa thể tải ảnh bằng chứng giao hàng');
        setShowPodModal(false);
      }
    } finally {
      setPodLoading(false);
    }
  };

  const [newOrderAlert, setNewOrderAlert] = useState<any | null>(null);
  const [chartData, setChartData] = useState<any[]>([]);
  const cancelAlertTimerRef = useRef<NodeJS.Timeout | null>(null);
  const knownOrderIdsRef = useRef<Set<string>>(new Set());
  const hasLoadedOrdersRef = useRef(false);

  const [rejectingOrder, setRejectingOrder] = useState<Order | null>(null);
  const [rejectReason, setRejectReason] = useState<string>('Cửa hàng đã hết món / nguyên liệu');
  const [customRejectReason, setCustomRejectReason] = useState<string>('');
  const [isSubmittingReject, setIsSubmittingReject] = useState<boolean>(false);

  const handleOpenRejectModal = (order: Order) => {
    setRejectingOrder(order);
    setRejectReason('Cửa hàng đã hết món / nguyên liệu');
    setCustomRejectReason('');
  };

  const handleCloseRejectModal = () => {
    if (isSubmittingReject) return;
    setRejectingOrder(null);
    setRejectReason('Cửa hàng đã hết món / nguyên liệu');
    setCustomRejectReason('');
  };

  const handleConfirmReject = async () => {
    if (!rejectingOrder || isSubmittingReject) return;
    const finalReason = customRejectReason.trim() || (rejectReason === 'Lý do khác' ? '' : rejectReason.trim());
    if (!finalReason) {
      toast.error('Vui lòng chọn hoặc nhập lý do từ chối đơn hàng');
      return;
    }

    setIsSubmittingReject(true);
    const orderId = rejectingOrder.id;
    const orderNum = rejectingOrder.orderNumber;
    try {
      // Gọi API cập nhật trạng thái đơn sang 'REJECTED'
      const response = await api.patch(`/orders/${orderId}/status`, { status: 'REJECTED', reason: finalReason });
      const confirmedReason = response.data?.data?.failureNote || finalReason;

      try {
        localStorage.setItem(`sob_order_rejection_reason_${orderId}`, confirmedReason);
        if (orderNum) {
          localStorage.setItem(`sob_order_rejection_reason_${orderNum}`, confirmedReason);
        }
        if ((rejectingOrder as any).orderCode) {
          localStorage.setItem(`sob_order_rejection_reason_${(rejectingOrder as any).orderCode}`, confirmedReason);
        }
        const currentMap = JSON.parse(localStorage.getItem('sob_order_rejection_reasons_map') || '{}');
        currentMap[String(orderId)] = confirmedReason;
        if (orderNum) currentMap[String(orderNum)] = confirmedReason;
        if ((rejectingOrder as any).orderCode) currentMap[String((rejectingOrder as any).orderCode)] = confirmedReason;
        localStorage.setItem('sob_order_rejection_reasons_map', JSON.stringify(currentMap));
      } catch { }

      publishOrderEvent('ORDER_CANCELLED', {
        order: {
          ...rejectingOrder,
          status: 'REJECTED',
          orderStatus: 'REJECTED',
          cancellationReason: confirmedReason,
          cancelReason: confirmedReason,
          failureNote: confirmedReason,
        },
        reason: confirmedReason,
      });

      setOrders((current) =>
        current.map((o) =>
          o.id === orderId
            ? {
              ...o,
              status: 'REJECTED',
              orderStatus: 'REJECTED',
              cancellationReason: confirmedReason,
              cancelReason: confirmedReason,
              failureNote: confirmedReason,
            }
            : o
        )
      );

      setNewOrderAlert((currentAlert: any) => {
        if (!currentAlert) return null;
        if (currentAlert.orderId === orderId || (currentAlert.orderNumber && String(orderNum).includes(String(currentAlert.orderNumber)))) {
          return null;
        }
        return currentAlert;
      });

      if (inspectedOrder && inspectedOrder.id === orderId) {
        handleCloseDetail();
      }

      setRecentMovedOrderId(orderId);
      setStatusFilter('CANCELLED');
      toast.success(`Đã từ chối tiếp nhận đơn hàng #${orderNum}`);
      setRejectingOrder(null);
      void fetchOrders();
    } catch (err: any) {
      const apiMessage = err?.response?.data?.message;
      const errorMsg = Array.isArray(apiMessage) ? apiMessage.join('. ') : apiMessage || err?.message;
      const status = err?.response?.status;
      if (status === 400 || status === 403 || status === 404) {
        toast.error(errorMsg || 'Đơn hàng không còn ở trạng thái có thể từ chối. Danh sách đơn sẽ được cập nhật lại.');
      } else {
        toast.error(errorMsg || 'Không thể xác nhận từ chối đơn hàng lúc này. Vui lòng thử lại.');
      }
      void fetchOrders();
    } finally {
      setIsSubmittingReject(false);
    }
  };

  const triggerNewOrderAlert = (newOrder: any, normalizedEvent?: any) => {
    playOrderChime();
    const code = (newOrder as any)?.orderCode || newOrder?.orderNumber || newOrder?.id;
    toast.success(`Đã nhận đơn hàng mới #${code}!`);
    const rawNum =
      newOrder?.orderNumber ||
      newOrder?.orderCode ||
      (newOrder?.id ? String(newOrder.id).slice(-6) : 'SOB');
    const orderNumber = String(rawNum).replace(/^#/, '');
    if (cancelAlertTimerRef.current) clearTimeout(cancelAlertTimerRef.current);
    statusUpdatesRef.current.clear();
    setNewOrderAlert({
      type: 'CREATE',
      orderNumber,
      customerName: normalizedEvent?.customerName || newOrder?.customerName || newOrder?.customer?.user?.fullName || 'Khách hàng',
      customerPhone: newOrder?.customerPhone || normalizedEvent?.customerPhone,
      productName: normalizedEvent?.productName || newOrder?.items?.[0]?.product?.name || newOrder?.items?.[0]?.productName || 'Nhu yếu phẩm',
      quantity: normalizedEvent?.quantity || newOrder?.items?.[0]?.quantity || 1,
      totalAmount: newOrder?.totalAmount ?? normalizedEvent?.totalAmount,
      deliveryAddress: newOrder?.deliveryAddress || normalizedEvent?.deliveryAddress,
      orderId: newOrder?.id || normalizedEvent?.orderId || normalizedEvent?.id,
    });
  };

  const ordersReadRunning = useRef(false);
  const ordersRetryAt = useRef(0);
  const ordersReadNotified = useRef(false);
  const fetchOrders = async () => {
    if (ordersReadRunning.current || Date.now() < ordersRetryAt.current) return;
    ordersReadRunning.current = true;
    const revision = orderListRevision.current;
    try {
      const completeOrders = await loadCompleteOrderList(api, () => revision === orderListRevision.current);
      if (completeOrders === null || revision !== orderListRevision.current) return;
      if (Array.isArray(completeOrders)) {
        ordersRetryAt.current = 0; ordersReadNotified.current = false;
        setOrdersReady(true); setOrdersError('');
        const fetchedOrders: Order[] = completeOrders.map((raw: any) => {
          const order = normalizeOrder(raw);
          const pending = statusUpdatesRef.current.get(order.id);
          return pending ? { ...order, status: pending.displayStatus as Order['status'], orderStatus: pending.displayStatus } : order;
        });

        // Detect newly arrived PENDING orders when Socket.IO missed ORDER_CREATED
        if (hasLoadedOrdersRef.current) {
          const newlyArrived = fetchedOrders.find(
            (o) => o.id && !knownOrderIdsRef.current.has(String(o.id)) && String(o.status || '').toUpperCase() === 'PENDING'
          );
          if (newlyArrived) {
            triggerNewOrderAlert(newlyArrived);
          }
        }
        knownOrderIdsRef.current = new Set(fetchedOrders.map((o) => String(o.id)).filter(Boolean));
        hasLoadedOrdersRef.current = true;

        setOrders(fetchedOrders);
        setChartData(buildChartDataFromOrders(fetchedOrders));
        try {
          if (typeof window !== 'undefined') {
            const key = 'sob_cached_orders_' + (user?.storeId || 'store');
            window.localStorage?.setItem(key, JSON.stringify(fetchedOrders));
            window.sessionStorage?.setItem('sob_cached_store_orders', JSON.stringify(fetchedOrders));
          }
        } catch { }

        // Auto-dismiss newOrderAlert if the order has already been accepted (status !== 'PENDING')
        setNewOrderAlert((currentAlert: any) => {
          if (!currentAlert || currentAlert.type !== 'CREATE') return currentAlert;
          const matched = fetchedOrders.find(
            (o) =>
              (currentAlert.orderId && o.id === currentAlert.orderId) ||
              (currentAlert.orderNumber &&
                String(o.orderNumber || '').replace(/^#/, '') === String(currentAlert.orderNumber).replace(/^#/, ''))
          );
          if (matched && matched.status !== 'PENDING') {
            return null; // ALREADY ACCEPTED -> DISMISS IMMEDIATELY
          }
          return currentAlert;
        });
      } else {
        throw new Error('Invalid order list');
      }
    } catch (error: any) {
      if ([502, 503, 504].includes(error?.response?.status)) ordersRetryAt.current = Date.now() + 15000;
      setOrdersError('Chưa cập nhật được đơn hàng. Dữ liệu đã tải được giữ lại.');
      if (!ordersReadNotified.current) {
        toast.error('Không tải được dữ liệu đơn hàng. Vui lòng thử lại.');
        ordersReadNotified.current = true;
      }
    } finally {
      ordersReadRunning.current = false;
      setLoading(false);
    }
  };

  useEffect(() => {
    const activeToken = token || (typeof window !== 'undefined' ? localStorage.getItem('smart_order_token') : null);
    if (!activeToken) return;
    setPendingStatusUpdates({});
    fetchOrders();

    if (storeId) {
      subscribeToStore(storeId);
    }

    const socket = getSocket();

    const handleOrderCreated = (newOrderPayload: any) => {
      const normalizedEvent = normalizeOrderEvent(newOrderPayload);
      const newOrder = normalizedEvent.order || newOrderPayload;
      if (storeId && newOrder?.storeId && String(newOrder.storeId) !== storeId) return;

      const orderId = String(newOrder.id || newOrder.orderId || '');
      if (orderId) knownOrderIdsRef.current.add(orderId);
      hasLoadedOrdersRef.current = true;

      // 1. Chèn ngay đơn hàng mới lên đầu danh sách mà KHÔNG CẦN F5 tải lại trang
      setOrders((prevOrders) => {
        const exists = prevOrders.some(
          (o) => (orderId && o.id === orderId) || (newOrder.orderNumber && o.orderNumber === newOrder.orderNumber)
        );
        if (exists) return prevOrders;
        const safeOrder = {
          ...newOrder,
          items: Array.isArray(newOrder.items) ? newOrder.items : [],
        };
        return [safeOrder, ...prevOrders];
      });

      // 2. Phát âm thanh, toast & popup báo đơn mới
      ++orderListRevision.current;
      triggerNewOrderAlert(newOrder, normalizedEvent);

      fetchOrders();
    };

    const handleOrderCancelled = (payload: any) => {
      payload = normalizeOrderEvent(payload, 'ORDER_CANCELLED');
      if (storeId && payload.order.storeId && String(payload.order.storeId) !== storeId) return;
      const rawNum =
        payload.order?.orderNumber ||
        payload.orderNumber ||
        (payload.orderId ? String(payload.orderId).slice(-6) : (payload.id ? String(payload.id).slice(-6) : 'SOB'));
      const orderNumber = String(rawNum).replace(/^#/, '');

      setNewOrderAlert({
        customerName: payload.order.customerName,
        customerPhone: payload.order.customerPhone,
        deliveryAddress: payload.order.deliveryAddress,
        type: 'CANCEL',
        orderNumber,
        reason: payload.reason || payload.cancellationReason || 'Đơn hàng đã được hủy',
      });
      if (payload.order?.id) {
        setOrders((prev) =>
          prev.map((o) => (o.id === payload.order.id ? { ...o, status: 'CANCELLED' as any } : o))
        );
      }
      fetchOrders();

      if (cancelAlertTimerRef.current) clearTimeout(cancelAlertTimerRef.current);
      cancelAlertTimerRef.current = setTimeout(() => {
        setNewOrderAlert(null);
      }, 4000);
    };

    const handleOrderUpdated = (data?: any) => {
      if (['CANCELLED', 'REJECTED'].includes(normalizeOrderEvent(data).status)) {
        handleOrderCancelled(data);
        return;
      }
      const updated = data?.order || data;
      if (storeId && updated?.storeId && String(updated.storeId) !== storeId) return;
      const updatedId = String(updated?.id || updated?.orderId || '');
      if (updatedId) {
        setOrders((prev) =>
          prev.map((o) => (o.id === updatedId ? mergeOrderUpdate(o, { ...updated, id: updatedId }) : o))
        );
      }
      fetchOrders();

      if (updated && updated.status && updated.status !== 'PENDING') {
        setNewOrderAlert((currentAlert: any) => {
          // A cancellation alert must remain visible for its timer. A status
          // event normally follows ORDER_CANCELLED and previously cleared it
          // immediately before the user could see it.
          if (!currentAlert || currentAlert.type !== 'CREATE') return currentAlert;
          const matchId =
            currentAlert.orderId &&
            (currentAlert.orderId === updated.id || currentAlert.orderId === updated.orderId);
          const matchNum =
            currentAlert.orderNumber &&
            String(currentAlert.orderNumber).replace(/^#/, '') ===
            String(updated.orderNumber || '').replace(/^#/, '');
          if (matchId || matchNum) {
            return null; // DISMISS IMMEDIATELY WHEN STORE OR ANYONE ACCEPTS
          }
          return currentAlert;
        });
      }
    };

    const handleLocalEvent = (event: Event) => {
      const { type, payload } = (event as CustomEvent).detail;
      if (type === 'ORDER_CREATED') handleOrderCreated(payload);
      else if (type === 'ORDER_CANCELLED') handleOrderCancelled(payload);
      else handleOrderUpdated(payload);
    };
    window.addEventListener(ORDER_EVENT, handleLocalEvent);
    window.addEventListener('focus', fetchOrders);

    const unsubRentals = subscribeRentalChannelEvents({
      onRentalPurchased: (data) => {
        playOrderChime();
        toast.success(
          `Khách hàng ${data.customerName || 'Khách'} vừa đăng ký gói thuê ${data.packageName} (${data.buttonQuantity || 1} nút IoT)!`,
          { title: '📦 Đăng ký thuê nút mới!', duration: 7000 }
        );
      },
    });

    const handleDevicesAllocated = (payload: any) => {
      if (user?.storeId && payload?.storeId && String(user.storeId) !== String(payload.storeId)) {
        return;
      }
      fetchOrders();
      toast.success(
        payload.message || `Cửa hàng vừa nhận bàn giao ${payload.allocatedCount || ''} nút bấm mới vào kho!`,
        { title: '📦 Thiết bị mới về kho 🎉', duration: 7000 }
      );
    };

    socket.on('ORDER_CREATED', handleOrderCreated);
    socket.on('order:created', handleOrderCreated);
    socket.on('ORDER_STATUS_CHANGED', handleOrderUpdated);
    socket.on('ORDER_CONFIRMED', handleOrderUpdated);
    socket.on('ORDER_CLAIMED', handleOrderUpdated);
    socket.on('ORDER_READY_FOR_DELIVERY', handleOrderUpdated);
    socket.on('ORDER_DELIVERED', handleOrderUpdated);
    socket.on('ORDER_DELIVERY_FAILED', handleOrderUpdated);
    socket.on('ORDER_REFUNDED', handleOrderUpdated);
    socket.on('ORDER_PAYMENT_METHOD_CHANGED', handleOrderUpdated);
    socket.on('ORDER_PAYMENT_CHANGED', handleOrderUpdated);
    socket.on('ORDER_PAYMENT_CONFIRMED', (payload: any) => {
      handleOrderUpdated({ ...payload, paymentStatus: 'PAID' });
      const rawNum = payload?.order?.orderNumber || payload?.orderCode || payload?.orderId || '';
      const amount = payload?.amount ? Number(payload.amount).toLocaleString('vi-VN') + ' ₫' : '';
      toast.success(
        `Đơn hàng #${rawNum} đã thanh toán PayOS thành công ${amount ? `(${amount})` : ''}!`,
        { title: '💰 Khách đã thanh toán PayOS 🎉', duration: 6000 }
      );
    });
    socket.on('order:status_changed', handleOrderUpdated);
    socket.on('order:updated', handleOrderUpdated);
    socket.on('ORDER_CANCELLED', handleOrderCancelled);
    socket.on('DEVICES_ALLOCATED', handleDevicesAllocated);
    socket.on('devices:allocated', handleDevicesAllocated);

    // Socket.IO provides immediate updates; 5s fallback keeps Vercel/multi-instance dashboards synced.
    const pollTimer = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      fetchOrders();
    }, 5000);

    return () => {
      clearInterval(pollTimer);
      socket.off('ORDER_CREATED', handleOrderCreated);
      socket.off('order:created', handleOrderCreated);
      socket.off('ORDER_STATUS_CHANGED', handleOrderUpdated);
      socket.off('ORDER_CONFIRMED', handleOrderUpdated);
      socket.off('ORDER_CLAIMED', handleOrderUpdated);
      socket.off('ORDER_READY_FOR_DELIVERY', handleOrderUpdated);
      socket.off('ORDER_DELIVERED', handleOrderUpdated);
      socket.off('ORDER_DELIVERY_FAILED', handleOrderUpdated);
      socket.off('ORDER_REFUNDED', handleOrderUpdated);
      socket.off('ORDER_PAYMENT_METHOD_CHANGED', handleOrderUpdated);
      socket.off('ORDER_PAYMENT_CHANGED', handleOrderUpdated);
      socket.off('ORDER_PAYMENT_CONFIRMED', handleOrderUpdated);
      socket.off('order:status_changed', handleOrderUpdated);
      socket.off('order:updated', handleOrderUpdated);
      socket.off('ORDER_CANCELLED', handleOrderCancelled);
      socket.off('DEVICES_ALLOCATED', handleDevicesAllocated);
      socket.off('devices:allocated', handleDevicesAllocated);
      window.removeEventListener(ORDER_EVENT, handleLocalEvent);
      window.removeEventListener('focus', fetchOrders);
      unsubRentals();
      if (cancelAlertTimerRef.current) clearTimeout(cancelAlertTimerRef.current);
    };
  }, [user, token]);

  const handleUpdateStatus = async (orderId: string, nextStatus: string) => {
    if (statusUpdatesRef.current.has(orderId)) return;
    const previous = orders.find((order) => order.id === orderId);
    if (!previous) return;
    if (nextStatus === 'DELIVERED') {
      if (['SHIPPING', 'OUT_FOR_DELIVERY'].includes(String(previous.orderStatus || previous.status))) setDeliveryResult(previous);
      return;
    }
    if (nextStatus === 'DELIVERY_FAILED') {
      toast.error('Vui lòng ghi nhận kết quả tại mục Giao hàng với ảnh bằng chứng.');
      return;
    }
    if (nextStatus === 'SHIPPING' && previous.assignedDriverId && ['SHIPPING', 'OUT_FOR_DELIVERY'].includes(String(previous.orderStatus || previous.status))) {
      toast.error('Đơn hàng đã được nhận giao. Hãy tải lại để kiểm tra.');
      void fetchOrders(); return;
    }
    // Claim and settlement are shown only after the dedicated API confirms them.
    const displayStatus = ['SHIPPING', 'COMPLETED'].includes(nextStatus) ? String(previous.orderStatus || previous.status) : nextStatus;
    const operation = { previous, displayStatus };
    statusUpdatesRef.current.set(orderId, operation);
    ++orderListRevision.current;
    setPendingStatusUpdates((current) => ({ ...current, [orderId]: nextStatus }));
    // The row reads orderStatus first, so both aliases must change together.
    setOrders((prev) =>
      prev.map((o) => (o.id === orderId ? { ...o, status: displayStatus as Order['status'], orderStatus: displayStatus } : o))
    );

    setNewOrderAlert((currentAlert: any) => {
      if (!currentAlert) return null;
      const targetOrder = orders.find((o) => o.id === orderId);
      const matchId = currentAlert.orderId === orderId;
      const matchNum =
        targetOrder &&
        currentAlert.orderNumber &&
        String(targetOrder.orderNumber || '').replace(/^#/, '') === String(currentAlert.orderNumber).replace(/^#/, '');
      if (matchId || matchNum) {
        return null; // DISMISS IMMEDIATELY UPON ACCEPTING
      }
      return currentAlert;
    });

    try {
      let res: { data: any };
      if (nextStatus === 'SHIPPING') {
        let cur = String(previous.orderStatus || previous.status).toUpperCase();
        if (cur === 'PENDING') {
          await api.patch(`/orders/${orderId}/status`, { status: 'CONFIRMED' });
          cur = 'CONFIRMED';
        }
        if (cur === 'CONFIRMED') {
          await api.patch(`/orders/${orderId}/status`, { status: 'PREPARING' });
          cur = 'PREPARING';
        }
        if (cur === 'PREPARING' || cur === 'PROCESSING') {
          await api.patch(`/orders/${orderId}/status`, { status: 'READY_FOR_DELIVERY' });
          cur = 'READY_FOR_DELIVERY';
        }
        res = { data: await driversService.claimOrder(orderId, { publishEvent: false }) };
      } else {
        res = await api.patch(`/orders/${orderId}/status`, { status: nextStatus });
      }
      if (statusUpdatesRef.current.get(orderId) !== operation) return;
      ++orderListRevision.current;
      if (res.data.success) {
        const existingOrder = latestOrdersRef.current.find((order) => order.id === orderId) || previous;
        const returnedOrder = res.data.data || { id: orderId, status: nextStatus };
        const updatedOrder = existingOrder ? mergeOrderUpdate(existingOrder, returnedOrder) : normalizeOrder(returnedOrder);
        setOrders((current) => current.map((order) => order.id === orderId ? mergeOrderUpdate(order, returnedOrder) : order));
        publishOrderEvent(['CANCELLED', 'REJECTED'].includes(nextStatus) ? 'ORDER_CANCELLED' : 'ORDER_STATUS_CHANGED', { order: updatedOrder });
        setRecentMovedOrderId(orderId);
        if (['CONFIRMED', 'PREPARING', 'READY_FOR_DELIVERY'].includes(nextStatus)) {
          setStatusFilter('PREPARING');
        } else if (['SHIPPING', 'OUT_FOR_DELIVERY'].includes(nextStatus)) {
          setStatusFilter('OUT_FOR_DELIVERY');
        } else if (['COMPLETED', 'DELIVERED'].includes(nextStatus)) {
          setStatusFilter('COMPLETED');
        } else if (['CANCELLED', 'REJECTED'].includes(nextStatus)) {
          setStatusFilter('CANCELLED');
        }
        if (nextStatus === 'CONFIRMED') {
          toast.success('Đơn hàng đã được tiếp nhận.', { title: 'Đã nhận đơn', duration: 4000 });
        } else if (nextStatus === 'PREPARING') {
          toast.success('Đang chuẩn bị sản phẩm.', { title: 'Chuẩn bị hàng', duration: 4000 });
        } else if (nextStatus === 'READY_FOR_DELIVERY') {
          toast.success('Đơn hàng sẵn sàng để bắt đầu giao.', { title: 'Sẵn sàng giao', duration: 4000 });
        } else if (nextStatus === 'SHIPPING') {
          toast.success('Đơn hàng đang được giao đến khách hàng.', { title: 'Bắt đầu giao', duration: 4000 });
        } else if (nextStatus === 'COMPLETED') {
          toast.success('Đã giao thành công! Tiền đã cộng vào Ví Cửa Hàng.', { title: 'Giao thành công 🎉', duration: 5000 });
        }
      } else {
        throw new Error(res.data.message || 'Không thể cập nhật trạng thái');
      }
    } catch (e: any) {
      if (statusUpdatesRef.current.get(orderId) !== operation) return;
      statusUpdatesRef.current.delete(orderId);
      ++orderListRevision.current;
      // Restore status only; keep newer payment/contact data from socket events.
      setOrders((current) => current.map((order) => order.id === orderId && String(order.orderStatus || order.status) === displayStatus
        ? { ...order, status: previous.status, orderStatus: previous.orderStatus || previous.status }
        : order));
      toast.error(e.response?.data?.message || e.message || 'Không thể cập nhật trạng thái');
      void fetchOrders();
    } finally {
      // A response from an old page/session must not unlock a newer request.
      const activeOperation = statusUpdatesRef.current.get(orderId);
      if (activeOperation && activeOperation !== operation) return;
      if (statusUpdatesRef.current.get(orderId) === operation) statusUpdatesRef.current.delete(orderId);
      setPendingStatusUpdates((current) => {
        const next = { ...current };
        delete next[orderId];
        return next;
      });
    }
  };

  const showToast = (msg: string) => {
    setSaveToast(msg);
    setTimeout(() => setSaveToast(null), 3500);
  };

  // Handle Exact Stock Change (Direct manual input)
  const handleStockChange = (id: string, val: string | number) => {
    const num = Math.max(0, parseInt(String(val), 10) || 0);
    setInventoryList((prev) => {
      const updated = prev.map((item) => (item.id === id ? { ...item, stock: num } : item));
      saveStoreCatalog(updated);
      return updated;
    });
  };

  // Handle Image Upload for existing product
  const handleImageUpload = (id: string, e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onloadend = () => {
      const base64Url = reader.result as string;
      setInventoryList((prev) => {
        const updated = prev.map((item) => (item.id === id ? { ...item, imageUrl: base64Url } : item));
        saveStoreCatalog(updated);
        return updated;
      });
      showToast('Đã gắn ảnh mới cho sản phẩm thành công!');
    };
    reader.readAsDataURL(file);
  };

  // Handle Paste Image URL
  const handleImageUrlPrompt = (id: string, currentUrl: string) => {
    const url = prompt('Nhập đường link ảnh (URL) mới cho sản phẩm:', currentUrl);
    if (url && url.trim()) {
      setInventoryList((prev) => {
        const updated = prev.map((item) => (item.id === id ? { ...item, imageUrl: url.trim() } : item));
        saveStoreCatalog(updated);
        return updated;
      });
      showToast('Đã gắn link ảnh cho sản phẩm!');
    }
  };

  // Delete product from inventory
  const handleDeleteProduct = (id: string, name: string) => {
    if (confirm(`Bạn có chắc muốn xóa sản phẩm "${name}" khỏi kho cửa hàng?`)) {
      setInventoryList((prev) => {
        const updated = prev.filter((item) => item.id !== id);
        saveStoreCatalog(updated);
        return updated;
      });
      showToast(`Đã xóa sản phẩm "${name}" khỏi kho`);
    }
  };

  // Add new store product
  const handleAddNewProduct = () => {
    if (!isWholeNumber(newProdPrice) || !isWholeNumber(newProdStock)) {
      toast.error('Giá sản phẩm và tồn kho phải là số nguyên không âm.');
      return;
    }
    if (!newProdName.trim()) {
      alert('Vui lòng nhập tên sản phẩm');
      return;
    }
    const newProduct: StoreCatalogItem = {
      id: `custom-prod-${Date.now()}`,
      sku: `CUSTOM-${Date.now().toString().slice(-6)}`,
      name: newProdName.trim(),
      brand: newProdBrand.trim() || 'Cửa hàng',
      category: newProdCategory,
      unit: newProdUnit.trim() || 'Chai',
      price: newProdPrice || 0,
      stock: Math.max(0, newProdStock || 0),
      minStockAlert: 10,
      imageUrl: newProdImage.trim() || 'https://images.unsplash.com/photo-1615485290382-441e4d049cb5?auto=format&fit=crop&w=600&q=80',
      description: 'Sản phẩm do chủ cửa hàng thêm và quản lý trực tiếp.',
      badge: 'Sản phẩm quán',
      rating: 5.0,
    };

    setInventoryList((prev) => {
      const updated = [newProduct, ...prev];
      saveStoreCatalog(updated);
      return updated;
    });

    setNewProdName('');
    setNewProdBrand('');
    setNewProdImage('');
    setNewProdStock(50);
    setNewProdPrice(45000);
    setShowAddProductForm(false);
    showToast(`Đã thêm sản phẩm "${newProduct.name}" vào kho hàng!`);
  };

  // Filtered inventory list (memoized)
  const filteredInventory = useMemo(() => {
    const q = inventorySearch.toLowerCase().trim();
    return inventoryList.filter((item) => {
      const matchCategory = inventoryCategory === 'Tất cả' || item.category === inventoryCategory;
      const matchSearch =
        !q ||
        item.name.toLowerCase().includes(q) ||
        item.brand.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q);
      return matchCategory && matchSearch;
    });
  }, [inventoryList, inventoryCategory, inventorySearch]);

  // Metrics calculations (memoized single-pass)
  const { totalRevenue, pendingCount, inProgressCount, completedCount } = useMemo(() => {
    let pending = 0;
    let inProgress = 0;
    let completed = 0;
    for (const o of orders) {
      const st = o.status as string;
      if (st === 'PENDING') pending += 1;
      else if (st === 'CONFIRMED' || st === 'PREPARING' || st === 'OUT_FOR_DELIVERY' || st === 'SHIPPING' || st === 'READY_FOR_DELIVERY') inProgress += 1;
      else if (st === 'COMPLETED' || st === 'DELIVERED') completed += 1;
    }
    return {
      totalRevenue: orderDashboardMetrics(orders).provisionalSales,
      pendingCount: pending,
      inProgressCount: inProgress,
      completedCount: completed,
    };
  }, [orders]);

  const filteredOrders = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    const matched = orders.filter((o) => {
      const matchStatus =
        statusFilter === 'ALL' ||
        o.status === statusFilter ||
        (statusFilter === 'PREPARING' && ['CONFIRMED', 'PREPARING', 'READY_FOR_DELIVERY'].includes(o.status as string)) ||
        (statusFilter === 'CANCELLED' && ['CANCELLED', 'REJECTED'].includes(o.status as string)) ||
        (statusFilter === 'COMPLETED' && ['COMPLETED', 'DELIVERED'].includes(o.status as string)) ||
        (statusFilter === 'OUT_FOR_DELIVERY' && ['OUT_FOR_DELIVERY', 'SHIPPING', 'DELIVERY_FAILED'].includes(o.status as string));
      const matchSearch =
        !q ||
        (o.orderNumber && o.orderNumber.toLowerCase().includes(q)) ||
        (o.customerName && o.customerName.toLowerCase().includes(q)) ||
        (o.customerPhone && o.customerPhone.includes(q)) ||
        (o.deliveryAddress && o.deliveryAddress.toLowerCase().includes(q)) ||
        (Array.isArray(o.items) && o.items.some((it) => it.productName?.toLowerCase().includes(q)));
      return matchStatus && matchSearch;
    });
    const timestamps = new Map<Order, number>();
    for (const o of matched) {
      timestamps.set(o, Date.parse(o.createdAt) || 0);
    }
    return matched.sort((a, b) => {
      if (recentMovedOrderId) {
        if (a.id === recentMovedOrderId && b.id !== recentMovedOrderId) return -1;
        if (b.id === recentMovedOrderId && a.id !== recentMovedOrderId) return 1;
      }
      if (sortBy === 'PRIORITY') {
        const pA = ORDER_PRIORITY_MAP[a.status] || 99;
        const pB = ORDER_PRIORITY_MAP[b.status] || 99;
        if (pA !== pB) return pA - pB;
        return (timestamps.get(b) || 0) - (timestamps.get(a) || 0);
      }
      if (sortBy === 'NEWEST') {
        return (timestamps.get(b) || 0) - (timestamps.get(a) || 0);
      }
      return (timestamps.get(a) || 0) - (timestamps.get(b) || 0);
    });
  }, [orders, statusFilter, searchQuery, sortBy, recentMovedOrderId]);

  // Reset pagination to page 1 on filter or search changes (preserving ?page= on initial mount)
  const prevStoreFilterRef = useRef({ statusFilter, searchQuery, sortBy });
  useEffect(() => {
    const prev = prevStoreFilterRef.current;
    if (prev.statusFilter !== statusFilter || prev.searchQuery !== searchQuery || prev.sortBy !== sortBy) {
      prevStoreFilterRef.current = { statusFilter, searchQuery, sortBy };
      setCurrentPage(1);
    }
  }, [statusFilter, searchQuery, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filteredOrders.length / PAGE_SIZE));

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [totalPages, currentPage]);

  const startIndex = (currentPage - 1) * PAGE_SIZE;
  const endIndex = Math.min(startIndex + PAGE_SIZE, filteredOrders.length);
  const paginatedOrders = useMemo(
    () => filteredOrders.slice(startIndex, startIndex + PAGE_SIZE),
    [filteredOrders, startIndex]
  );

  const handlePageChange = (newPage: number) => {
    if (newPage < 1 || newPage > totalPages || newPage === currentPage) return;
    setCurrentPage(newPage);
    if (tableTopRef.current) {
      tableTopRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const getPageNumbers = () => {
    if (totalPages <= 7) {
      return Array.from({ length: totalPages }, (_, i) => i + 1);
    }
    const pages: (number | string)[] = [1];
    if (currentPage > 3) {
      pages.push('...');
    }
    const start = Math.max(2, currentPage - 1);
    const end = Math.min(totalPages - 1, currentPage + 1);
    for (let i = start; i <= end; i++) {
      pages.push(i);
    }
    if (currentPage < totalPages - 2) {
      pages.push('...');
    }
    pages.push(totalPages);
    return pages;
  };

  // Status presentation; existing status mappings and pulse are preserved.
  const renderStatus = (status: string) => {
    switch (status) {
      case 'PENDING':
        return (
          <span className="store-order-status store-order-status--pending">
            <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse shrink-0"></span>
            Chờ xác nhận
          </span>
        );
      case 'CONFIRMED':
        return (
          <span className="store-order-status store-order-status--confirmed">
            <span className="w-1.5 h-1.5 rounded-full bg-blue-500 shrink-0"></span>
            Đã tiếp nhận
          </span>
        );
      case 'PREPARING':
        return (
          <span className="store-order-status store-order-status--preparing">
            <span className="w-1.5 h-1.5 rounded-full bg-violet-500 shrink-0"></span>
            Đang chuẩn bị
          </span>
        );
      case 'READY_FOR_DELIVERY':
        return (
          <span className="store-order-status store-order-status--ready">
            <span className="w-1.5 h-1.5 rounded-full bg-sky-500 shrink-0"></span>
            Sẵn sàng giao
          </span>
        );
      case 'OUT_FOR_DELIVERY':
      case 'SHIPPING':
        return (
          <span className="store-order-status store-order-status--shipping">
            <span className="w-1.5 h-1.5 rounded-full bg-sky-500 shrink-0"></span>
            Đang giao
          </span>
        );
      case 'DELIVERED':
        return (
          <span className="store-order-status store-order-status--delivered">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0"></span>
            Đã giao · Chờ hoàn tất
          </span>
        );
      case 'COMPLETED':
        return (
          <span className="store-order-status store-order-status--completed">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0"></span>
            Đã giao
          </span>
        );
      case 'CANCELLED':
      case 'REJECTED':
        return (
          <span className="store-order-status store-order-status--cancelled">
            <span className="w-1.5 h-1.5 rounded-full bg-rose-500 shrink-0"></span>
            Đã hủy
          </span>
        );
      default:
        return (
          <span className="store-order-status store-order-status--unknown">
            <span className="w-1.5 h-1.5 rounded-full bg-zinc-400 shrink-0"></span>
            {status === 'DELIVERED' ? 'Đã giao' : status}
          </span>
        );
    }
  };

  // Hoisted motion physics for table rows (zero per-row stagger delay)
  const tableContainerVariants = STORE_TABLE_CONTAINER_VARIANTS;
  const tableRowVariants = STORE_TABLE_ROW_VARIANTS;

  const getOrderShortCode = (num?: string | null): string => {
    if (!num) return '';
    const clean = String(num).trim().replace(/^Đơn\s*#?/i, '').replace(/^#/, '');
    if (clean.includes('-')) {
      const parts = clean.split('-');
      return parts[parts.length - 1];
    }
    return clean.length > 6 ? clean.slice(-4) : clean;
  };

  const cleanOrderNumber = String(newOrderAlert?.orderNumber || '')
    .trim()
    .replace(/^Đơn\s*#?/i, '')
    .replace(/^#/, '');

  const alertShortCode = getOrderShortCode(cleanOrderNumber);

  // Look up if this order exists in current orders list and check its status
  const matchedAlertOrder = newOrderAlert?.type === 'CREATE'
    ? orders.find(
      (o) =>
        (newOrderAlert.orderId && o.id === newOrderAlert.orderId) ||
        (cleanOrderNumber && String(o.orderNumber || '').replace(/^#/, '') === cleanOrderNumber)
    )
    : undefined;

  // Strict rule: new order alert is ONLY visible while the order is PENDING (chưa tiếp nhận)
  const isAlertVisible = Boolean(
    newOrderAlert &&
    (newOrderAlert.type === 'CANCEL' || !matchedAlertOrder || matchedAlertOrder.status === 'PENDING')
  );

  return (
    <div className="store-orders w-full text-zinc-900 dark:text-zinc-100">

      {deliveryResult && <React.Suspense fallback={<div role="status" className="fixed inset-0 z-[110] grid place-items-center bg-zinc-950/30 text-sm text-white">Đang mở biểu mẫu giao hàng…</div>}>
        <DeliveryResultDialog key={deliveryResult.id} order={deliveryResult} mode="delivered"
          userId={String((user as any)?.userId || user?.id || '')} role={user?.role || ''}
          onClose={() => setDeliveryResult(null)}
          onDone={async message => { const doneId = deliveryResult.id; setDeliveryResult(null); setRecentMovedOrderId(doneId); setStatusFilter('COMPLETED'); toast.success(message, { title: 'Đã ghi nhận giao hàng' }); await fetchOrders(); }} />
      </React.Suspense>}

      {/* ── Page Header ── */}
      <div className="w-full">
        {/* Page Title Row */}
        <div className="store-orders-header">
          <div>
            <div className="store-orders-title-row">
              <h1 className="store-orders-title">
                Đơn Hàng Trực Tiếp
              </h1>
            </div>
          </div>
        </div>
      </div>

      {/* Cửa hàng bị ngừng hoạt động notice banner */}
      {isSuspended && (
        <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200 shadow-sm">
          <div className="flex items-start gap-3">
            <XCircle className="h-5 w-5 shrink-0 text-rose-600 dark:text-rose-400 mt-0.5" />
            <div className="flex-1">
              <div className="flex items-center gap-2">
                <h3 className="font-bold text-sm text-rose-900 dark:text-rose-100">
                  Tài khoản của bạn bị ngừng hoạt động
                </h3>
                <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-bold text-rose-700 dark:bg-rose-900/60 dark:text-rose-300">
                  TẠM NGỪNG HOẠT ĐỘNG
                </span>
              </div>
              <p className="mt-1 text-xs text-rose-800 dark:text-rose-300">
                {suspendedNotice.reason}
              </p>
              <p className="mt-1 text-[11px] text-rose-700/80 dark:text-rose-400/80">
                Cửa hàng hiện không thể nhận đơn hàng hoặc đăng bán sản phẩm lên sàn Smart Order Button. Hãy liên hệ với ban quản trị hệ thống để được hỗ trợ mở khóa.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowSuspendedModal(true)}
              className="shrink-0 rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 dark:border-rose-800 dark:bg-zinc-900 dark:text-rose-300 transition-colors cursor-pointer"
            >
              Xem chi tiết
            </button>
          </div>
        </div>
      )}

      {/* Modal popup cảnh báo tài khoản bị ngừng hoạt động */}
      {showSuspendedModal && isSuspended && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="relative w-full max-w-md rounded-2xl border border-rose-200 bg-white p-6 shadow-2xl dark:border-rose-900 dark:bg-zinc-900">
            <div className="flex items-center gap-3 text-rose-600 dark:text-rose-400">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-rose-100 dark:bg-rose-950/60">
                <XCircle className="h-6 w-6" />
              </div>
              <div>
                <h2 className="text-base font-bold text-zinc-900 dark:text-white">
                  Tài khoản của bạn bị ngừng hoạt động
                </h2>
                <p className="text-xs text-zinc-500">Thông báo từ Quản trị viên</p>
              </div>
            </div>
            <div className="mt-4 rounded-xl bg-rose-50 p-3.5 text-xs text-rose-900 dark:bg-rose-950/30 dark:text-rose-200">
              <p className="font-semibold">{suspendedNotice.reason}</p>
              <p className="mt-1.5 opacity-90">
                Cửa hàng {suspendedNotice.storeName ? `"${suspendedNotice.storeName}"` : ''} tạm thời bị khóa các tính năng bán hàng và nhận đơn trên sàn Smart Order Button.
              </p>
            </div>
            <p className="mt-3 text-xs text-zinc-500 dark:text-zinc-400">
              Nếu bạn có bất kỳ thắc mắc nào hoặc muốn mở lại hoạt động của cửa hàng, vui lòng liên hệ với ban quản trị hệ thống.
            </p>
            <div className="mt-5 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setShowSuspendedModal(false)}
                className="rounded-lg border border-zinc-200 bg-white px-4 py-2 text-xs font-semibold text-zinc-700 shadow-sm hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200 cursor-pointer"
              >
                Đã hiểu
              </button>
              <button
                type="button"
                onClick={() => void logout()}
                className="rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-rose-700 cursor-pointer"
              >
                Đăng xuất
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Cảnh báo ví cửa hàng đang âm (nợ COD / phí sàn) */}
      {walletBalance !== null && walletBalance < 0 && (
        <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <AlertTriangle className="h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" />
              <div>
                <h3 className="font-bold text-sm text-amber-900 dark:text-amber-100">
                  Số dư ví cửa hàng đang âm ({Math.abs(walletBalance).toLocaleString('vi-VN')} ₫)
                </h3>
                <p className="mt-1 text-xs text-amber-800 dark:text-amber-300">
                  {walletBalance <= -100000
                    ? 'Ví đã chạm hạn mức nợ tối đa (-100.000 ₫). Cửa hàng sẽ bị tạm hạn chế tạo hợp đồng thuê mới và duyệt hoàn tiền cho tới khi nạp bù ví.'
                    : 'Vui lòng nạp bù ví để tránh chạm hạn mức công nợ (-100.000 ₫) gây gián đoạn nhận tiền thu hộ và bàn giao nút.'}
                </p>
              </div>
            </div>
            <Link
              to="/store/analytics?tab=WALLET"
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition-colors"
            >
              <Wallet className="w-3.5 h-3.5" />
              <span>Nạp bù ví ngay</span>
            </Link>
          </div>
        </div>
      )}

      {/* ── Metrics Strip ── */}
      <div className="w-full">
        {ordersError && <p role="status" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800">{ordersError}</p>}
        <div className="store-orders-metrics">
          {[
            {
              label: 'Chờ xử lý',
              value: pendingCount,
              sub: 'cần xác nhận ngay',
              dot: 'bg-amber-500',
              urgent: pendingCount > 0,
              valueColor: pendingCount > 0 ? 'text-amber-700 dark:text-amber-300' : 'text-zinc-900 dark:text-zinc-100',
            },
            {
              label: 'Đang tiến hành',
              value: inProgressCount,
              sub: 'chuẩn bị & giao',
              dot: 'bg-[#287DA8]',
              urgent: false,
              valueColor: 'text-zinc-900 dark:text-zinc-100',
            },
            {
              label: 'Đã hoàn thành',
              value: completedCount,
              sub: 'giao thành công',
              dot: 'bg-[#4AA785]',
              urgent: false,
              valueColor: 'text-zinc-900 dark:text-zinc-100',
            },
            {
              label: 'Doanh số tạm tính',
              value: null,
              revenue: totalRevenue,
              sub: 'các đơn không bị hủy / từ chối',
              dot: null,
              urgent: false,
              valueColor: 'text-zinc-900 dark:text-zinc-100',
            },
          ].map((m) => (
            <div key={m.label} className="store-orders-metric">
              <div className="store-orders-metric-label-row">
                <span className="store-orders-metric-label">
                  {m.label}
                </span>
                {m.dot && (
                  <span className={`w-2 h-2 rounded-full ${m.dot} ${m.urgent ? 'animate-pulse' : ''}`}></span>
                )}
                {!m.dot && (
                  <DollarSign className="w-4 h-4 text-zinc-500 dark:text-zinc-400" />
                )}
              </div>
              {m.revenue !== undefined ? (
                <div className="store-orders-metric-value text-zinc-900 dark:text-zinc-100">
                  {formatMetric(!ordersReady ? null : m.revenue)}
                  {ordersReady && m.revenue !== null && <span className="store-orders-currency">₫</span>}
                </div>
              ) : (
                <div className={`store-orders-metric-value ${m.valueColor}`}>
                  {!ordersReady ? '—' : m.value}
                </div>
              )}
              <p className="store-orders-metric-description">{m.sub}</p>
            </div>
          ))}
        </div>
      </div>

      {/* ── Analytics Chart (Collapsible) ── */}
      {showChart && (
        <div className="w-full">
          <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-lg p-4">
            <div className="flex items-center justify-between mb-3">
              <div>
                <span className="text-[12.5px] font-bold text-zinc-900 dark:text-zinc-100">
                  Xu Hướng Đơn Hàng
                </span>
                <span className="ml-2 text-xs text-zinc-600 dark:text-zinc-400">7 ngày gần nhất</span>
              </div>
              <button
                type="button"
                onClick={() => setShowChart(false)}
                className="p-1 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-300 transition-colors"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <React.Suspense fallback={<div className="w-full h-72 flex items-center justify-center text-sm text-zinc-500" role="status">Đang tải biểu đồ...</div>}>
              <AnalyticsChart data={chartData} />
            </React.Suspense>
          </div>
        </div>
      )}

      {/* ── Orders Table Section ── */}
      <div className="store-orders-list">

        {/* Filter Bar */}
        <div className="store-orders-toolbar">
          {/* Status Tabs with Framer Motion layoutId gliding pill */}
          <div className="store-orders-tabs inline-flex flex-wrap items-center gap-1 rounded-2xl bg-slate-100/85 dark:bg-zinc-800/75 p-1 border border-slate-200/70 dark:border-zinc-700/60">
            {[
              { key: 'ALL', label: 'Tất cả', count: orders.length },
              { key: 'PENDING', label: 'Chờ xử lý', count: pendingCount, urgent: pendingCount > 0 },
              { key: 'PREPARING', label: 'Đang chuẩn bị', count: orders.filter(order => ['CONFIRMED', 'PREPARING', 'READY_FOR_DELIVERY'].includes(order.status as string)).length },
              { key: 'OUT_FOR_DELIVERY', label: 'Đang giao', count: orders.filter(order => ['OUT_FOR_DELIVERY', 'SHIPPING', 'DELIVERY_FAILED'].includes(order.status as string)).length },
              { key: 'COMPLETED', label: 'Đã giao', count: completedCount },
              { key: 'CANCELLED', label: 'Đã hủy', count: orders.filter(order => ['CANCELLED', 'REJECTED'].includes(order.status as string)).length },
            ].map((tab) => {
              const isActive = statusFilter === tab.key;
              return (
                <motion.button
                  key={tab.key}
                  type="button"
                  whileTap={{ scale: 0.97 }}
                  onClick={() => {
                    setRecentMovedOrderId(null);
                    setStatusFilter(tab.key);
                  }}
                  className={`store-orders-tab relative rounded-xl font-medium whitespace-nowrap transition-[color,transform] duration-150 flex items-center gap-2 z-10 cursor-pointer px-3.5 py-2 ${isActive
                      ? 'text-white font-semibold'
                      : 'text-slate-600 dark:text-zinc-300 hover:text-sky-600 dark:hover:text-white'
                    }`}
                >
                  {isActive && (
                    <motion.span
                      layoutId="activeStoreDashboardTab"
                      className="absolute inset-0 bg-sky-500 rounded-xl -z-10 shadow-sm shadow-sky-500/25 pointer-events-none"
                      transition={{ type: 'spring', stiffness: 420, damping: 32, mass: 0.85 }}
                    />
                  )}
                  <span>{tab.label}</span>
                  {tab.count !== undefined && (
                    <span
                      className={`store-orders-tab-count px-2 py-0.5 rounded-full text-[11px] leading-none transition-colors ${isActive
                          ? 'bg-white/25 text-white font-bold'
                          : (tab as any).urgent
                            ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 font-bold'
                            : 'bg-white/90 dark:bg-zinc-900 text-slate-600 dark:text-zinc-300 border border-slate-200/70 dark:border-zinc-700'
                        }`}
                    >
                      {tab.count}
                    </span>
                  )}
                </motion.button>
              );
            })}
          </div>

          {/* Search + Sort */}
          <div className="store-orders-search-sort">
            <div className="store-orders-search relative">
              <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input name="storedashboard-tim-kiem-don-hang-1"
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                aria-label="Tìm kiếm đơn hàng"
                placeholder="Tìm mã đơn, tên, SĐT, địa chỉ..."
                className="store-orders-input w-full transition-colors"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Xóa từ khóa tìm kiếm"
                  className="store-orders-search-clear absolute right-1 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-900 dark:hover:text-white"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            <select name="storedashboard-sap-xep-don-hang-2"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as any)}
              aria-label="Sắp xếp đơn hàng"
              className="store-orders-sort cursor-pointer"
            >
              <option value="PRIORITY">Ưu tiên xử lý</option>
              <option value="NEWEST">Mới nhất</option>
              <option value="OLDEST">Cũ nhất</option>
            </select>
          </div>
        </div>

        {/* Table */}
        <div ref={tableTopRef} className="store-orders-table-panel overflow-hidden scroll-mt-20">
          {loading && orders.length === 0 ? (
            <div className="store-orders-placeholder text-center">
              <div className="inline-flex items-center gap-2 text-sm text-zinc-600 dark:text-zinc-300">
                <span className="w-2 h-2 rounded-full bg-zinc-300 dark:bg-zinc-600 animate-pulse inline-block"></span>
                Đang tải dữ liệu đơn hàng...
              </div>
            </div>
          ) : filteredOrders.length === 0 ? (
            <div className="store-orders-placeholder text-center space-y-2">
              <ShoppingBag className="w-9 h-9 text-zinc-600 dark:text-zinc-400 mx-auto mb-3" />
              <p className="text-sm font-medium text-zinc-600 dark:text-zinc-300">
                Không có đơn hàng nào khớp với bộ lọc
              </p>
            </div>
          ) : (
            <>
              <div className="store-orders-table-scroll" tabIndex={0} role="region" aria-label="Danh sách đơn hàng, cuộn ngang để xem đầy đủ">
                <table className="store-orders-table w-full text-left border-collapse">
                  <caption className="sr-only">Đơn hàng với thông tin người nhận, giao hàng, thanh toán, trạng thái và thao tác</caption>
                  <thead>
                    <tr className="border-b border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-800/50">
                      <th scope="col" className="font-semibold">Mã đơn</th>
                      <th scope="col" className="font-semibold">Người nhận</th>
                      <th scope="col" className="font-semibold">Địa chỉ</th>
                      <th scope="col" className="font-semibold">Mặt hàng</th>
                      <th scope="col" className="font-semibold">Trạng thái</th>
                      <th scope="col" className="font-semibold text-right">Thao tác</th>
                    </tr>
                  </thead>
                  <motion.tbody
                    variants={tableContainerVariants}
                    initial="hidden"
                    animate="show"
                    className="divide-y divide-zinc-200/70 dark:divide-zinc-800 text-sm [&_td]:align-top"
                  >
                    {paginatedOrders.map((order, rowIdx) => {
                      const items = Array.isArray(order.items) ? order.items : [];
                      const firstItem = items[0];
                      const otherCount = Math.max(0, items.length - 1);
                      const confirmedStatus = String((order as any).orderStatus || order.status || '').toUpperCase();
                      const pendingStatus = pendingStatusUpdates[order.id];
                      const orderStatus = pendingStatus && pendingStatus !== 'COMPLETED' && !['COMPLETED', 'CANCELLED', 'REJECTED'].includes(confirmedStatus)
                        ? pendingStatus : confirmedStatus;
                      const isCancelled = ['CANCELLED', 'REJECTED'].includes(orderStatus);
                      const isPriorityActive = isActivePriorityOrder(orderStatus);
                      const prevOrder = rowIdx > 0 ? paginatedOrders[rowIdx - 1] : null;
                      const prevConfirmed = prevOrder ? String((prevOrder as any).orderStatus || prevOrder.status || '').toUpperCase() : '';
                      const prevPending = prevOrder ? pendingStatusUpdates[prevOrder.id] : '';
                      const prevStatus = prevPending && prevPending !== 'COMPLETED' && !['COMPLETED', 'CANCELLED', 'REJECTED'].includes(prevConfirmed)
                        ? prevPending : prevConfirmed;
                      const showPriorityHeader = sortBy === 'PRIORITY' && rowIdx === 0 && isPriorityActive;
                      const showHistoryDivider = sortBy === 'PRIORITY' && !isPriorityActive && (rowIdx === 0 || isActivePriorityOrder(prevStatus));
                      const paymentStatus = String(order.paymentStatus || (order as any).payment_status || '').toUpperCase();
                      const paymentMethod = String(order.paymentMethod || (order as any).payment_method || '').toUpperCase();
                      const isRecentMoved = recentMovedOrderId === order.id;
                      const showRecentDivider = isRecentMoved && rowIdx < paginatedOrders.length - 1;
                      return (
                        <React.Fragment key={order.id}>
                          {showPriorityHeader && (
                            <tr aria-hidden="true" className="bg-sky-50/75 dark:bg-sky-950/25 border-b border-sky-200/70 dark:border-sky-900/50">
                              <td colSpan={6} className="px-4 py-2 text-[11px] font-bold uppercase tracking-wider text-sky-700 dark:text-sky-300">
                                <span className="inline-flex items-center gap-2">
                                  <span className="w-2 h-2 rounded-full bg-sky-500 animate-pulse" />
                                  Đơn mới &amp; Cần xử lý ưu tiên trước
                                </span>
                              </td>
                            </tr>
                          )}
                          {showHistoryDivider && (
                            <tr aria-hidden="true" className="bg-slate-100/85 dark:bg-zinc-800/60 border-t-2 border-b border-slate-200 dark:border-zinc-700">
                              <td colSpan={6} className="px-4 py-2 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
                                Vách ngăn · Đơn đã hoàn tất / Đã hủy
                              </td>
                            </tr>
                          )}
                        <motion.tr
                          variants={tableRowVariants}
                          className={`transition-colors group ${
                            isRecentMoved
                              ? 'bg-sky-50/85 hover:bg-sky-100/75 dark:bg-sky-950/35 dark:hover:bg-sky-950/50'
                              : orderStatus === 'PENDING'
                                ? 'bg-amber-50/40 hover:bg-amber-50/70 dark:bg-amber-950/15 dark:hover:bg-amber-950/25'
                                : 'hover:bg-zinc-50/80 dark:hover:bg-zinc-800/30'
                          }`}
                        >
                          {/* Mã đơn / Giờ */}
                          <td className="store-orders-code-cell">
                            <div
                              className="flex flex-wrap items-center gap-1.5"
                              title={`Mã đầy đủ: #${order.orderNumber}`}
                            >
                              <span className="font-bold text-slate-900 dark:text-zinc-100">
                                #{getOrderShortCode(order.orderNumber)}
                              </span>
                              {order.orderNumber.includes('-') && (
                                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500 dark:bg-zinc-800 dark:text-zinc-400">
                                  {order.orderNumber.split('-')[0]}
                                </span>
                              )}
                              {isRecentMoved && (
                                <span className="rounded-full bg-sky-100 border border-sky-200 px-2 py-0.5 text-[10px] font-bold text-sky-700 dark:bg-sky-900/60 dark:border-sky-700 dark:text-sky-200">
                                  Mới chuyển
                                </span>
                              )}
                            </div>
                            <div className="store-orders-time mt-1">
                              {new Date(order.createdAt).toLocaleTimeString('vi-VN', {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                              {' · '}
                              {new Date(order.createdAt).toLocaleDateString('vi-VN', {
                                day: '2-digit',
                                month: '2-digit',
                              })}
                            </div>
                          </td>

                          {/* Người nhận ghi trên đơn hàng */}
                          <td className="store-orders-recipient-cell">
                            <div className="font-semibold text-sm text-zinc-900 dark:text-zinc-100 whitespace-normal break-words">
                              {order.customerName || 'Chưa có tên người nhận'}
                            </div>
                            <div className="store-orders-secondary flex items-center gap-1.5 mt-1">
                              <Phone className="w-3 h-3 shrink-0" />
                              {order.customerPhone ? <a href={`tel:${order.customerPhone}`} className="break-all hover:underline">{order.customerPhone}</a> : 'Chưa có số điện thoại'}
                            </div>
                          </td>

                          {/* Địa chỉ */}
                          <td className="store-orders-address-cell">
                            <div
                              className="whitespace-pre-line break-words text-[13px] leading-relaxed text-zinc-700 dark:text-zinc-300"
                              title={order.deliveryAddress}
                            >
                              {order.deliveryAddress || 'Chưa có địa chỉ giao hàng'}
                            </div>
                            {deliveryMapUrl(order) && <a href={deliveryMapUrl(order)!} target="_blank" rel="noopener noreferrer" className="mt-1 inline-block text-xs font-medium text-[#206588] dark:text-sky-300 hover:underline">Xem vị trí giao hàng</a>}
                            {order.device && (
                              <div className="store-orders-secondary flex items-center gap-1.5 mt-1">
                                <Radio className="w-3 h-3 text-emerald-600 shrink-0" />
                                {order.device.configuration?.customName || order.device.deviceId}
                              </div>
                            )}
                          </td>

                          {/* Mặt hàng */}
                          <td className="store-orders-product-cell">
                            <div className="text-sm text-zinc-900 dark:text-zinc-100 font-semibold break-words">
                              {firstItem ? `${firstItem.quantity}× ${firstItem.productName}` : 'Đơn hàng'}
                              {otherCount > 0 && (
                                <span className="text-xs text-zinc-600 dark:text-zinc-400 ml-1 font-normal">+{otherCount} món</span>
                              )}
                            </div>
                            <div className="store-orders-payment">
                              <span className="store-orders-amount">
                                {Number(order.totalAmount || (order as any).total_amount || 0).toLocaleString()} ₫
                              </span>
                              {paymentStatus === 'REFUND_PENDING' ? (
                                <span className="text-rose-600 dark:text-rose-400">Đã nhận tiền · Chờ hoàn PayOS</span>
                              ) : paymentStatus === 'REFUNDED' ? (
                                <span className="text-emerald-600 dark:text-emerald-400 font-medium">Đã hoàn tiền (PayOS)</span>
                              ) : isCancelled ? (
                                <span className="text-zinc-600 dark:text-zinc-400">Đơn đã hủy · Không cần thanh toán</span>
                              ) : paymentStatus === 'PAID' ? (
                                <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300 font-medium">
                                  <Check className="w-3 h-3" />
                                  {['CASH_ON_DELIVERY', 'COD'].includes(paymentMethod) ? 'Đã thu tiền mặt' : 'Đã thanh toán thành công'}
                                </span>
                              ) : ['CASH_ON_DELIVERY', 'COD'].includes(paymentMethod) ? (
                                <span className="text-amber-700 dark:text-amber-300 font-medium">COD · Chờ thu tiền khi giao</span>
                              ) : paymentMethod === 'PAYOS' ? (
                                <span className="text-amber-700 dark:text-amber-300 font-medium">Chờ thanh toán PayOS</span>
                              ) : (
                                <span className="text-zinc-600 dark:text-zinc-400">Chờ thanh toán</span>
                              )}
                            </div>
                          </td>

                          {/* Trạng thái */}
                          <td className="store-orders-status-cell">
                            <div className="flex flex-col gap-1.5 items-start">
                              {renderStatus(orderStatus)}
                            </div>
                          </td>

                          {/* Thao tác */}
                          <td className="store-orders-action-cell text-right whitespace-nowrap">
                            <fieldset disabled={Boolean(pendingStatusUpdates[order.id])} aria-busy={Boolean(pendingStatusUpdates[order.id])} className="m-0 min-w-0 border-0 p-0 disabled:opacity-60">
                              <div className="flex flex-col items-end gap-2">
                                {orderStatus === 'PENDING' && (
                                  <div className="flex items-center gap-1.5 justify-end">
                                    <motion.button
                                      type="button"
                                      whileTap={{ scale: 0.96 }}
                                      onClick={() => handleUpdateStatus(order.id, 'CONFIRMED')}
                                      className="store-orders-action px-4 bg-sky-500 hover:bg-sky-600 text-white font-semibold rounded-full shadow-sm shadow-sky-500/25 transition-all cursor-pointer"
                                    >
                                      Tiếp nhận
                                    </motion.button>
                                    <motion.button
                                      type="button"
                                      whileTap={{ scale: 0.96 }}
                                      onClick={() => handleOpenRejectModal(order)}
                                      className="store-orders-action px-4 border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-600 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300 dark:hover:bg-rose-900/60 font-semibold rounded-full shadow-sm transition-all cursor-pointer"
                                    >
                                      Từ chối
                                    </motion.button>
                                  </div>
                                )}
                                {(orderStatus === 'CONFIRMED' || orderStatus === 'PREPARING' || orderStatus === 'PROCESSING' || orderStatus === 'READY_FOR_DELIVERY') && (
                                  <div className="flex flex-wrap items-center gap-1.5 justify-end">
                                    <motion.button
                                      type="button"
                                      whileTap={{ scale: 0.96 }}
                                      onClick={() => handleUpdateStatus(order.id, 'SHIPPING')}
                                      className="store-orders-action px-4 bg-cyan-500 hover:bg-cyan-600 text-white font-semibold rounded-full shadow-sm shadow-cyan-500/25 transition-all cursor-pointer"
                                    >
                                      Bắt đầu giao
                                    </motion.button>
                                    {orderStatus === 'CONFIRMED' && String(order.paymentStatus || '').toUpperCase() === 'PAID' && !['COD', 'CASH_ON_DELIVERY'].includes(String(order.paymentMethod || '').toUpperCase()) && (
                                      <motion.button
                                        type="button"
                                        whileTap={{ scale: 0.96 }}
                                        onClick={() => handleOpenRejectModal(order)}
                                        className="store-orders-action px-4 border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-600 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300 font-semibold rounded-full transition-colors cursor-pointer"
                                      >
                                        Không tiếp nhận
                                      </motion.button>
                                    )}
                                  </div>
                                )}
                                {(orderStatus === 'OUT_FOR_DELIVERY' || orderStatus === 'SHIPPING') && (
                                  <span className="text-xs font-medium text-sky-600 dark:text-sky-300">
                                    Chờ tài xế giao hàng
                                  </span>
                                )}
                                {orderStatus === 'DELIVERED' && (
                                  <motion.button
                                    type="button"
                                    whileTap={{ scale: 0.96 }}
                                    onClick={() => handleUpdateStatus(order.id, 'COMPLETED')}
                                    className="store-orders-action px-4 bg-emerald-500 hover:bg-emerald-600 text-white font-semibold rounded-full shadow-sm shadow-emerald-500/25 transition-all cursor-pointer"
                                  >
                                    Hoàn tất đơn hàng
                                  </motion.button>
                                )}
                                {orderStatus === 'COMPLETED' && (
                                  <span className="text-xs text-emerald-700 dark:text-emerald-300 flex items-center justify-end gap-1 font-semibold">
                                    <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                                    Đã giao
                                  </span>
                                )}
                                {isCancelled && (
                                  <span className="text-xs text-zinc-600 dark:text-zinc-400">Đã hủy</span>
                                )}
                                <div className="flex items-center justify-end gap-3">
                                  {(orderStatus === 'DELIVERED' || orderStatus === 'COMPLETED' || orderStatus === 'DELIVERY_FAILED' || (order as any).podImageUrl) && (
                                    <button
                                      type="button"
                                      onClick={() => handleOpenPodModal(order)}
                                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#206588] dark:text-sky-400 hover:underline cursor-pointer whitespace-nowrap"
                                    >
                                      <Camera className="w-3.5 h-3.5" />
                                      Xem ảnh POD
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const targetId = String(order.id);
                                      handledDeepOrderRef.current = targetId;
                                      setInspectedOrderId(targetId);
                                      setOpenedStatusSnapshot(String(order.orderStatus || order.status || ''));
                                    }}
                                    className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-zinc-300 hover:text-[#206588] hover:underline cursor-pointer whitespace-nowrap"
                                  >
                                    <Eye className="w-3.5 h-3.5" />
                                    Chi tiết
                                  </button>
                                </div>
                              </div>
                            </fieldset>
                            {pendingStatusUpdates[order.id] && <span role="status" className="mt-1 block text-xs text-zinc-600 dark:text-zinc-400">Đang xác nhận…</span>}
                          </td>
                        </motion.tr>
                        {showRecentDivider && (
                          <tr aria-hidden="true">
                            <td colSpan={6} className="p-0">
                              <div className="h-[2px] bg-gradient-to-r from-sky-400 via-cyan-300 to-slate-200 dark:from-sky-500/70 dark:via-cyan-500/40 dark:to-zinc-800" />
                            </td>
                          </tr>
                        )}
                        </React.Fragment>
                      );
                    })}
                  </motion.tbody>
                </table>
              </div>

              {/* Pagination Bar */}
              <div className="store-orders-pagination border-t border-zinc-200 dark:border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="text-[13px] text-zinc-600 dark:text-zinc-400 tabular-nums">
                  Hiển thị{' '}
                  <span className="font-semibold text-slate-700 dark:text-zinc-200">
                    {filteredOrders.length === 0 ? 0 : startIndex + 1}–{endIndex}
                  </span>{' '}
                  trong tổng số{' '}
                  <span className="font-semibold text-slate-700 dark:text-zinc-200">
                    {filteredOrders.length}
                  </span>{' '}
                  đơn hàng
                </div>

                {totalPages > 1 && (
                  <div className="store-orders-page-controls flex items-center gap-1.5 ml-auto">
                    {/* Nút Trước */}
                    <button
                      type="button"
                      disabled={currentPage === 1}
                      onClick={() => handlePageChange(currentPage - 1)}
                      className="min-w-9 min-h-9 px-2.5 py-2 text-xs font-medium rounded-md text-slate-600 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-800 hover:text-slate-900 dark:hover:text-white disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer flex items-center gap-1 select-none"
                      title="Trang trước"
                      aria-label="Trang trước"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">Trước</span>
                    </button>

                    {/* Các nút số trang */}
                    <div className="flex items-center gap-1">
                      {getPageNumbers().map((page, idx) => {
                        if (page === '...') {
                          return (
                            <span
                              key={`ellipsis-${idx}`}
                              className="w-7 h-7 flex items-center justify-center text-xs text-slate-400 select-none"
                            >
                              …
                            </span>
                          );
                        }
                        const isCurrent = page === currentPage;
                        return (
                          <button
                            key={`page-${page}`}
                            type="button"
                            aria-label={`Trang ${page}`}
                            aria-current={isCurrent ? 'page' : undefined}
                            onClick={() => handlePageChange(Number(page))}
                            className={`min-w-9 h-9 px-2 text-xs font-medium rounded-md transition-colors cursor-pointer tabular-nums flex items-center justify-center select-none ${isCurrent
                                ? 'bg-[#206588] text-white shadow-sm font-semibold'
                                : 'text-slate-600 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-800 hover:text-slate-900 dark:hover:text-white'
                              }`}
                          >
                            {page}
                          </button>
                        );
                      })}
                    </div>

                    {/* Nút Sau */}
                    <button
                      type="button"
                      disabled={currentPage === totalPages}
                      onClick={() => handlePageChange(currentPage + 1)}
                      className="min-w-9 min-h-9 px-2.5 py-2 text-xs font-medium rounded-md text-slate-600 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-800 hover:text-slate-900 dark:hover:text-white disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer flex items-center gap-1 select-none"
                      title="Trang sau"
                      aria-label="Trang sau"
                    >
                      <span className="hidden sm:inline">Sau</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {/* ── Inventory Modal (Redesigned: Minimalist, Airy, Border-b List, Tabular Nums) ── */}
      {createPortal(
        <AnimatePresence>
          {showInventoryModal && (
            <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 sm:p-6 overscroll-contain responsive-modal overflow-y-auto">
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.22, ease: 'easeOut' }}
                className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm cursor-pointer"
                onClick={() => setShowInventoryModal(false)}
              />
              <motion.div
                initial={{ opacity: 0, scale: 0.93, y: 16 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95, y: 12 }}
                transition={{
                  type: 'spring',
                  damping: 28,
                  stiffness: 350,
                  mass: 0.8,
                }}
                className="relative z-10 w-full max-w-4xl bg-white dark:bg-[#0B0F17] rounded-xl border border-slate-200/80 dark:border-zinc-800 shadow-[0_20px_50px_rgba(0,0,0,0.12)] p-0 max-h-[88vh] flex flex-col overflow-hidden"
              >
                {/* 1. Modal Header */}
                <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 dark:border-zinc-800/80 bg-white dark:bg-[#0B0F17] shrink-0">
                  <div className="flex items-center gap-2.5">
                    <h3 className="text-base font-semibold text-[#0F172A] dark:text-zinc-100 tracking-tight">
                      Quản Lý Kho Hàng
                    </h3>
                    <span className="inline-flex items-center px-2 py-0.5 rounded-[6px] bg-[#F1F5F9] dark:bg-zinc-800 text-[11px] font-medium text-[#475569] dark:text-zinc-400 tabular-nums">
                      {filteredInventory.length} sản phẩm
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setShowAddProductForm(!showAddProductForm)}
                      className="px-3 py-1.5 rounded-lg bg-[#287DA8] hover:bg-[#206588] text-white text-xs font-medium shadow-sm transition-colors flex items-center gap-1.5 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>{showAddProductForm ? 'Ẩn Form' : 'Thêm Món'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setShowInventoryModal(false)}
                      className="w-8 h-8 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 flex items-center justify-center transition-colors cursor-pointer"
                      title="Đóng"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* 2. Filter Bar (Search + Categories) */}
                <div className="px-6 py-3 border-b border-slate-100 dark:border-zinc-800/80 bg-white dark:bg-[#0B0F17] flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 shrink-0">
                  {/* Search */}
                  <div className="relative flex-1">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                    <input name="storedashboard-tim-kiem-san-pham-thuong-hie-3"
                      type="text"
                      placeholder="Tìm kiếm sản phẩm, thương hiệu..."
                      value={inventorySearch}
                      onChange={(e) => setInventorySearch(e.target.value)}
                      className="w-full pl-9 pr-3 py-1.5 text-xs rounded-lg bg-[#F8FAFC] dark:bg-zinc-800/60 border border-slate-200/70 dark:border-zinc-700/80 text-[#0F172A] dark:text-zinc-100 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-[#287DA8] focus:ring-1 focus:ring-[#287DA8]/20 transition-all"
                    />
                  </div>

                  {/* Categories */}
                  <div className="flex items-center gap-1 overflow-x-auto scrollbar-none pb-0.5 sm:pb-0">
                    {['Tất cả', 'Nước mắm', 'Nước uống', 'Gas', 'Gạo', 'Dầu ăn & Gia vị'].map((cat) => {
                      const isCatActive = inventoryCategory === cat;
                      return (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => setInventoryCategory(cat)}
                          className={`px-2.5 py-1.5 rounded-lg text-xs font-medium shrink-0 transition-colors cursor-pointer ${isCatActive
                              ? 'bg-[#287DA8] text-white shadow-sm font-medium'
                              : 'text-[#64748B] dark:text-zinc-400 hover:text-[#0F172A] dark:hover:text-white hover:bg-slate-100 dark:hover:bg-zinc-800'
                            }`}
                        >
                          {cat}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Modal Body */}
                <div className="flex-1 overflow-y-auto">
                  {/* Toast Message */}
                  {saveToast && (
                    <div className="mx-6 mt-3 px-3.5 py-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200/80 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-xs font-medium flex items-center gap-2">
                      <Check className="w-3.5 h-3.5 shrink-0" />
                      <span>{saveToast}</span>
                    </div>
                  )}

                  {/* Collapsible Add Product Form */}
                  {showAddProductForm && (
                    <div className="mx-6 mt-4 p-4 bg-[#F8FAFC] dark:bg-zinc-800/40 border border-slate-200/80 dark:border-zinc-700 rounded-xl space-y-3.5">
                      <div className="flex items-center justify-between">
                        <h4 className="text-xs font-semibold text-[#0F172A] dark:text-zinc-200">
                          Thêm Nhu Yếu Phẩm Mới Vào Kho
                        </h4>
                        <button
                          type="button"
                          onClick={() => setShowAddProductForm(false)}
                          className="text-xs text-slate-400 hover:text-slate-600 dark:hover:text-zinc-300 cursor-pointer"
                        >
                          Đóng
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div className="sm:col-span-2 space-y-1">
                          <label className="text-[11px] font-medium text-slate-600 dark:text-zinc-400">Tên sản phẩm *</label>
                          <input name="storedashboard-vd-nuoc-mam-cot-nhi-ca-com-5-4"
                            type="text"
                            placeholder="VD: Nước Mắm Cốt Nhĩ Cá Cơm 500ml..."
                            value={newProdName}
                            onChange={(e) => setNewProdName(e.target.value)}
                            className="w-full px-3 py-1.5 text-xs rounded-lg bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-[#0F172A] dark:text-zinc-100 focus:outline-none focus:border-[#287DA8] transition-colors"
                          />
                        </div>

                        <div className="space-y-1">
                          <label className="text-[11px] font-medium text-slate-600 dark:text-zinc-400">Thương hiệu</label>
                          <input name="storedashboard-vd-khai-hoan-chinsu-5"
                            type="text"
                            placeholder="VD: Khải Hoàn, Chinsu..."
                            value={newProdBrand}
                            onChange={(e) => setNewProdBrand(e.target.value)}
                            className="w-full px-3 py-1.5 text-xs rounded-lg bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-[#0F172A] dark:text-zinc-100 focus:outline-none focus:border-[#287DA8] transition-colors"
                          />
                        </div>

                        <div className="space-y-1">
                          <label className="text-[11px] font-medium text-slate-600 dark:text-zinc-400">Danh mục</label>
                          <select name="storedashboard-select-6"
                            value={newProdCategory}
                            onChange={(e) => setNewProdCategory(e.target.value as any)}
                            className="w-full px-3 py-1.5 text-xs rounded-lg bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-[#0F172A] dark:text-zinc-100 focus:outline-none cursor-pointer"
                          >
                            <option value="Nước mắm">Nước mắm</option>
                            <option value="Nước uống">Nước uống</option>
                            <option value="Gas">Gas & Nhiên liệu</option>
                            <option value="Gạo">Gạo & Ngũ cốc</option>
                            <option value="Dầu ăn & Gia vị">Dầu ăn & Gia vị</option>
                            <option value="Nhu yếu phẩm">Nhu yếu phẩm khác</option>
                          </select>
                        </div>

                        <div className="space-y-1">
                          <label className="text-[11px] font-medium text-slate-600 dark:text-zinc-400">Đơn vị quy cách</label>
                          <input name="storedashboard-vd-chai-520ml-binh-20l-7"
                            type="text"
                            placeholder="VD: Chai 520ml, Bình 20L..."
                            value={newProdUnit}
                            onChange={(e) => setNewProdUnit(e.target.value)}
                            className="w-full px-3 py-1.5 text-xs rounded-lg bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-[#0F172A] dark:text-zinc-100 focus:outline-none focus:border-[#287DA8] transition-colors"
                          />
                        </div>

                        <div className="space-y-1">
                          <label className="text-[11px] font-medium text-slate-600 dark:text-zinc-400">Giá bán (₫)</label>
                          <input name="storedashboard-vd-20-000-8"
                            type="text"
                            inputMode="numeric"
                            value={formatVndInput(newProdPrice)}
                            onChange={(e) => setNewProdPrice(Number(parseVndInput(e.target.value) || 0))}
                            placeholder="VD: 20.000"
                            className="w-full px-3 py-1.5 text-xs rounded-lg bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-[#0F172A] dark:text-zinc-100 focus:outline-none tabular-nums" title="Nhập giá bằng đồng, là số nguyên không âm"
                          />
                        </div>

                        <div className="space-y-1">
                          <label className="text-[11px] font-medium text-slate-600 dark:text-zinc-400">Tồn kho ban đầu *</label>
                          <input name="storedashboard-number-9"
                            type="number"
                            min="0"
                            value={newProdStock}
                            onChange={(e) => setNewProdStock(Math.max(0, parseInt(e.target.value) || 0))}
                            className="w-full px-3 py-1.5 text-xs rounded-lg bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-[#0F172A] dark:text-zinc-100 focus:outline-none tabular-nums font-semibold" step="1" title="Nhập số lượng tồn kho là số nguyên không âm"
                          />
                        </div>

                        <div className="sm:col-span-2 space-y-1">
                          <label className="text-[11px] font-medium text-slate-600 dark:text-zinc-400">Ảnh sản phẩm</label>
                          <div className="flex items-center gap-2">
                            <input name="storedashboard-dan-lien-ket-anh-https-10"
                              type="text"
                              placeholder="Dán liên kết ảnh (https://...)"
                              value={newProdImage}
                              onChange={(e) => setNewProdImage(e.target.value)}
                              className="flex-1 px-3 py-1.5 text-xs rounded-lg bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700 text-[#0F172A] dark:text-zinc-100 focus:outline-none focus:border-[#287DA8] transition-colors"
                            />
                            <label className="px-3 py-1.5 rounded-lg bg-white dark:bg-zinc-800 hover:bg-slate-100 dark:hover:bg-zinc-700 text-slate-700 dark:text-zinc-300 text-xs font-medium cursor-pointer flex items-center gap-1.5 shrink-0 transition-colors border border-slate-200 dark:border-zinc-700">
                              <Camera className="w-3.5 h-3.5" />
                              <span>Tải Ảnh</span>
                              <input name="storedashboard-file-11"
                                type="file"
                                accept="image/*"
                                className="hidden"
                                onChange={(e) => {
                                  const file = e.target.files?.[0];
                                  if (file) {
                                    const r = new FileReader();
                                    r.onloadend = () => setNewProdImage(r.result as string);
                                    r.readAsDataURL(file);
                                  }
                                }}
                              />
                            </label>
                          </div>
                        </div>
                      </div>

                      <div className="flex justify-end gap-2 pt-1">
                        <button
                          type="button"
                          onClick={handleAddNewProduct}
                          className="px-4 py-1.5 rounded-lg bg-[#287DA8] hover:bg-[#206588] text-white text-xs font-medium shadow-sm transition-colors flex items-center gap-1.5 cursor-pointer"
                        >
                          <Save className="w-3.5 h-3.5" />
                          <span>Lưu Sản Phẩm</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {/* 3. Product List (Border-b Row list, No box-in-box) */}
                  <div className="divide-y divide-slate-100 dark:divide-zinc-800/60">
                    {filteredInventory.map((item) => (
                      <div
                        key={item.id}
                        className="px-6 py-3 flex items-center justify-between hover:bg-[#F8FAFC] dark:hover:bg-zinc-800/40 transition-colors group"
                      >
                        {/* Left: Image (48x48) + Info */}
                        <div className="flex items-center gap-3.5 min-w-0 pr-4">
                          {/* Product Thumbnail with subtle hover actions */}
                          <div className="relative shrink-0 w-12 h-12 rounded-[6px] overflow-hidden border border-slate-200/80 dark:border-zinc-700/80 bg-white dark:bg-zinc-800 group/thumb">
                            <img
                              src={displayProductImage(item.imageUrl)}
                              alt={item.name}
                              loading="lazy"
                              decoding="async"
                              width={48}
                              height={48}
                              className="w-full h-full object-cover"
                            />
                            {/* Hover Overlay with Camera Icon */}
                            <label
                              htmlFor={`img-upload-${item.id}`}
                              className="absolute inset-0 bg-slate-900/60 opacity-0 group-hover/thumb:opacity-100 flex items-center justify-center cursor-pointer transition-opacity"
                              title="Đổi ảnh sản phẩm"
                            >
                              <Camera className="w-3.5 h-3.5 text-white" />
                              <input
                                id={`img-upload-${item.id}`}
                                type="file"
                                accept="image/*"
                                className="hidden"
                                onChange={(e) => handleImageUpload(item.id, e)}
                              />
                            </label>

                            {/* Subtle Link icon to paste URL */}
                            <button
                              type="button"
                              onClick={() => handleImageUrlPrompt(item.id, item.imageUrl)}
                              className="absolute bottom-0.5 right-0.5 p-1 rounded bg-black/60 text-white/90 hover:text-white opacity-0 group-hover/thumb:opacity-100 transition-opacity"
                              title="Dán link ảnh"
                            >
                              <ExternalLink className="w-2.5 h-2.5" />
                            </button>
                          </div>

                          {/* Text details */}
                          <div className="min-w-0">
                            <h4 className="text-[13px] font-medium text-[#1E293B] dark:text-zinc-100 truncate leading-snug">
                              {item.name}
                            </h4>
                            <div className="text-[12px] text-[#64748B] dark:text-zinc-400 font-normal flex items-center gap-1.5 mt-0.5 flex-wrap">
                              <span className="font-semibold text-[#0F172A] dark:text-white tabular-nums">
                                {item.price.toLocaleString('vi-VN')} ₫
                              </span>
                              <span className="text-slate-300 dark:text-zinc-600">·</span>
                              <span>{item.unit}</span>
                              {item.brand && (
                                <>
                                  <span className="text-slate-300 dark:text-zinc-600">·</span>
                                  <span className="text-slate-400 dark:text-zinc-500">{item.brand}</span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* Right: Status Badge + Counter + Trash (Perfect Column Alignment) */}
                        <div className="flex items-center gap-4 shrink-0">
                          {/* Status Badge: Fixed width for strict column alignment */}
                          <div className="w-24 flex justify-end">
                            {item.stock === 0 ? (
                              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-[#FEF2F2] dark:bg-rose-950/40 text-[#991B1B] dark:text-rose-400 whitespace-nowrap">
                                <span className="w-1.5 h-1.5 rounded-full bg-[#ef4444]"></span>
                                Hết hàng
                              </span>
                            ) : item.stock <= item.minStockAlert ? (
                              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-[#FFFBEB] dark:bg-amber-950/40 text-[#92400E] dark:text-amber-400 whitespace-nowrap">
                                <span className="w-1.5 h-1.5 rounded-full bg-[#f59e0b]"></span>
                                Sắp hết
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-[#F0FDF4] dark:bg-emerald-950/40 text-[#166534] dark:text-emerald-400 whitespace-nowrap">
                                <span className="w-1.5 h-1.5 rounded-full bg-[#16a34a]"></span>
                                Sẵn hàng
                              </span>
                            )}
                          </div>

                          {/* Quantity Stepper [- 120 +] (Fixed width number for alignment) */}
                          <div className="inline-flex items-center rounded-[6px] border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 overflow-hidden shadow-sm">
                            <button
                              type="button"
                              onClick={() => handleStockChange(item.id, Math.max(0, item.stock - 1))}
                              className="w-7 h-7 flex items-center justify-center text-slate-500 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors text-xs font-semibold cursor-pointer select-none"
                              title="Giảm 1"
                            >
                              −
                            </button>
                            <input name="storedashboard-number-12"
                              type="number"
                              min="0"
                              value={item.stock}
                              onChange={(e) => handleStockChange(item.id, e.target.value)}
                              className="w-10 h-7 text-center font-medium text-xs text-[#0F172A] dark:text-zinc-100 bg-transparent focus:outline-none tabular-nums p-0"
                            />
                            <button
                              type="button"
                              onClick={() => handleStockChange(item.id, item.stock + 1)}
                              className="w-7 h-7 flex items-center justify-center text-slate-500 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors text-xs font-semibold cursor-pointer select-none"
                              title="Tăng 1"
                            >
                              +
                            </button>
                          </div>

                          {/* Delete Custom Item Button */}
                          {item.id.startsWith('custom-prod-') ? (
                            <button
                              type="button"
                              onClick={() => handleDeleteProduct(item.id, item.name)}
                              className="w-7 h-7 rounded-[6px] flex items-center justify-center text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
                              title="Xóa món này"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          ) : (
                            <div className="w-7 h-7" />
                          )}
                        </div>
                      </div>
                    ))}

                    {filteredInventory.length === 0 && (
                      <div className="py-16 text-center text-slate-400 text-xs">
                        Không tìm thấy sản phẩm nào khớp với tìm kiếm.
                      </div>
                    )}
                  </div>
                </div>

                {/* 4. Modal Footer */}
                <div className="px-6 py-3.5 border-t border-slate-100 dark:border-zinc-800/80 bg-white dark:bg-[#0B0F17] flex items-center justify-between shrink-0">
                  <span className="text-[11px] text-[#64748B] dark:text-zinc-400 flex items-center gap-1.5 font-normal">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                    Số lượng và thông tin kho lưu tự động
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowInventoryModal(false)}
                    className="px-4 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-[#0F172A] dark:text-zinc-200 text-xs font-medium transition-colors cursor-pointer"
                  >
                    Đóng
                  </button>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>,
        document.body
      )}

      {/* ── POD View Modal (Proof of Delivery Photo Viewer) ── */}
      {showPodModal && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center overflow-y-auto bg-black/70 backdrop-blur-sm p-4">
          <div className="my-auto max-h-[90dvh] overflow-y-auto w-full max-w-lg rounded-2xl border border-zinc-200 bg-white p-6 shadow-2xl dark:border-zinc-800 dark:bg-zinc-900 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between border-b border-zinc-100 pb-3 dark:border-zinc-800">
              <div className="flex items-center gap-2">
                <Camera className="w-5 h-5 text-[#206588] dark:text-sky-400" />
                <h3 className="text-base font-bold text-zinc-900 dark:text-zinc-100">
                  Ảnh Bằng Chứng Giao Hàng (POD)
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowPodModal(false)}
                className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-600 dark:hover:bg-zinc-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="mt-4">
              {podLoading ? (
                <div className="flex flex-col items-center justify-center py-12 text-zinc-500">
                  <div className="w-8 h-8 border-2 border-[#206588] border-t-transparent rounded-full animate-spin mb-3" />
                  <p className="text-sm">Đang tải ảnh bằng chứng...</p>
                </div>
              ) : podData?.viewUrl ? (
                <div className="space-y-4">
                  <div className="relative overflow-hidden rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-950 flex items-center justify-center max-h-[380px]">
                    <img
                      src={podData.viewUrl}
                      alt="Proof of Delivery"
                      className="max-h-[360px] w-auto object-contain rounded-lg"
                    />
                  </div>

                  <div className="rounded-xl bg-zinc-50 dark:bg-zinc-800/60 p-3.5 text-xs space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-zinc-500 dark:text-zinc-400">Đơn hàng:</span>
                      <span className="font-semibold text-zinc-900 dark:text-zinc-100">#{podData.orderId}</span>
                    </div>
                    {podData.deliveredAt && (
                      <div className="flex items-center justify-between">
                        <span className="text-zinc-500 dark:text-zinc-400">Thời gian giao:</span>
                        <span className="font-medium text-zinc-700 dark:text-zinc-300">
                          {new Date(podData.deliveredAt).toLocaleString('vi-VN')}
                        </span>
                      </div>
                    )}
                    {podData.driver && (
                      <div className="flex items-center justify-between">
                        <span className="text-zinc-500 dark:text-zinc-400">Tài xế:</span>
                        <span className="font-medium text-zinc-700 dark:text-zinc-300">
                          {podData.driver.fullName} {podData.driver.phone ? `(${podData.driver.phone})` : ''}
                        </span>
                      </div>
                    )}
                    {podData.orderNote && (
                      <div className="pt-1.5 border-t border-zinc-200/60 dark:border-zinc-700/60 text-zinc-600 dark:text-zinc-300 whitespace-pre-line">
                        {podData.orderNote}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-between pt-2 text-[11px] text-zinc-500 dark:text-zinc-400">
                    <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-medium">
                      <Check className="w-3.5 h-3.5" />
                      Link xem an toàn (Private Storage)
                    </span>
                    <a
                      href={podData.viewUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[#206588] dark:text-sky-400 hover:underline font-medium"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      Mở ảnh gốc
                    </a>
                  </div>
                </div>
              ) : (
                <div className="py-8 text-center text-sm text-zinc-500">
                  Không có hình ảnh bằng chứng nào được ghi nhận.
                </div>
              )}
            </div>

            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={() => setShowPodModal(false)}
                className="rounded-lg bg-zinc-100 dark:bg-zinc-800 px-4 py-2 text-xs font-semibold text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-700 transition-colors cursor-pointer"
              >
                Đóng
              </button>
            </div>
          </div>
        </div>
      )}

      {inspectedOrder && (() => {
        const liveStatus = String(inspectedOrder.orderStatus || inspectedOrder.status || '');
        const statusLabels: Record<string, string> = {
          PENDING: 'Chờ xác nhận',
          CONFIRMED: 'Đã tiếp nhận',
          PREPARING: 'Đang chuẩn bị',
          READY_FOR_DELIVERY: 'Sẵn sàng giao',
          SHIPPING: 'Đang giao',
          OUT_FOR_DELIVERY: 'Đang giao',
          DELIVERED: 'Đã giao · Chờ hoàn tất',
          COMPLETED: 'Đã giao',
          CANCELLED: 'Đã hủy',
          REJECTED: 'Cửa hàng từ chối nhận đơn',
          DELIVERY_FAILED: 'Giao hàng thất bại',
        };
        const liveStatusLabel = statusLabels[liveStatus] || 'Đang cập nhật';
        const openedStatusLabel = statusLabels[openedStatusSnapshot || ''] || 'Đang cập nhật';
        const isStaleStatus = Boolean(openedStatusSnapshot && liveStatus && liveStatus !== openedStatusSnapshot);
        const modalTransitions: Record<string, { next: string; label: string } | undefined> = {
          PENDING: { next: 'CONFIRMED', label: 'Tiếp nhận đơn' },
          CONFIRMED: { next: 'SHIPPING', label: 'Bắt đầu giao' },
          PREPARING: { next: 'SHIPPING', label: 'Bắt đầu giao' },
          PROCESSING: { next: 'SHIPPING', label: 'Bắt đầu giao' },
          READY_FOR_DELIVERY: { next: 'SHIPPING', label: 'Bắt đầu giao' },
          DELIVERED: { next: 'COMPLETED', label: 'Hoàn tất đơn' },
        };
        const nextAction = modalTransitions[liveStatus];
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto p-4">
            <div
              onClick={handleCloseDetail}
              className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm"
            />
            <div className="relative z-10 max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 p-5 shadow-2xl space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 dark:border-zinc-800 pb-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Chi tiết đơn hàng #{inspectedOrder.orderNumber}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                    Trạng thái hiện tại: <strong className="text-slate-800 dark:text-zinc-200">{liveStatusLabel}</strong>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleCloseDetail}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-zinc-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Stale-Action Guard Banner (Item 7.1) */}
              {isStaleStatus && (
                <div className="rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-950/40 dark:border-amber-800 p-3 text-xs text-amber-900 dark:text-amber-200 space-y-2">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 mt-0.5" />
                    <div>
                      <p className="font-bold">Trạng thái đơn hàng vừa thay đổi theo thời gian thực</p>
                      <p className="mt-0.5">
                        Đơn đã chuyển từ <strong>{openedStatusLabel}</strong> sang <strong>{liveStatusLabel}</strong>. Các nút thao tác theo trạng thái cũ đã được tạm khóa để tránh thao tác nhầm.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setOpenedStatusSnapshot(liveStatus)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 px-3 py-1.5 text-[11px] font-semibold text-white"
                  >
                    <RefreshCw className="w-3 h-3" />
                    Cập nhật trạng thái mới ({liveStatusLabel})
                  </button>
                </div>
              )}

              <div className="space-y-3 text-xs">
                <div className="rounded-xl bg-slate-50 dark:bg-zinc-950/50 border border-slate-100 dark:border-zinc-800 p-3 space-y-1.5">
                  <p className="font-semibold text-slate-800 dark:text-zinc-200">
                    Người nhận: {inspectedOrder.customerName || 'Khách hàng'} ({inspectedOrder.customerPhone || '—'})
                  </p>
                  <p className="text-slate-600 dark:text-zinc-400">Địa chỉ: {inspectedOrder.deliveryAddress || '—'}</p>
                </div>

                <div className="rounded-xl border border-slate-100 dark:border-zinc-800 p-3 space-y-1.5">
                  <p className="font-semibold text-slate-700 dark:text-zinc-300">Sản phẩm đặt mua</p>
                  {(inspectedOrder.items || []).map((item, idx) => (
                    <div key={idx} className="flex justify-between text-slate-600 dark:text-zinc-300">
                      <span>{item.quantity}× {item.productName}</span>
                      <span className="font-semibold tabular-nums">{(item.totalPrice || 0).toLocaleString('vi-VN')} ₫</span>
                    </div>
                  ))}
                  <div className="flex justify-between border-t border-slate-100 dark:border-zinc-800 pt-2 font-bold text-slate-900 dark:text-white">
                    <span>Tổng thanh toán</span>
                    <span className="text-[#206588] tabular-nums">{(inspectedOrder.totalAmount || 0).toLocaleString('vi-VN')} ₫</span>
                  </div>
                </div>
              </div>

              <div className="flex justify-end items-center gap-2 pt-2 border-t border-slate-100 dark:border-zinc-800">
                <button
                  type="button"
                  onClick={handleCloseDetail}
                  className="rounded-lg border border-slate-200 dark:border-zinc-700 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-zinc-300 hover:bg-slate-50 dark:hover:bg-zinc-800 transition cursor-pointer"
                >
                  Đóng
                </button>
                {(liveStatus === 'PENDING' || (liveStatus === 'CONFIRMED' && String(inspectedOrder.paymentStatus || '').toUpperCase() === 'PAID' && !['COD', 'CASH_ON_DELIVERY'].includes(String(inspectedOrder.paymentMethod || '').toUpperCase()))) && (
                  <button
                    type="button"
                    disabled={isStaleStatus || Boolean(pendingStatusUpdates[inspectedOrder.id])}
                    onClick={() => {
                      const target = inspectedOrder;
                      handleCloseDetail();
                      handleOpenRejectModal(target);
                    }}
                    className="rounded-full border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-600 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300 px-4 py-2 text-xs font-semibold transition cursor-pointer"
                  >
                    Không tiếp nhận
                  </button>
                )}
                {nextAction && (
                  <button
                    type="button"
                    disabled={isStaleStatus || Boolean(pendingStatusUpdates[inspectedOrder.id])}
                    onClick={async () => {
                      const targetNext = nextAction.next;
                      await handleUpdateStatus(inspectedOrder.id, targetNext);
                      if (targetNext === 'DELIVERED') {
                        handleCloseDetail();
                      } else {
                        setOpenedStatusSnapshot(targetNext);
                      }
                    }}
                    className="rounded-full bg-sky-500 hover:bg-sky-600 px-5 py-2 text-xs font-semibold text-white shadow-sm shadow-sky-500/25 disabled:opacity-45 disabled:cursor-not-allowed transition cursor-pointer"
                  >
                    {nextAction.label}
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Modal Từ Chối Tiếp Nhận Đơn Hàng (Item 9) */}
      {rejectingOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4">
          <div
            onClick={handleCloseRejectModal}
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm"
          />
          <div className="relative z-10 flex max-h-[calc(100dvh-1rem)] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-rose-200 dark:border-rose-900/70 bg-white dark:bg-zinc-900 p-3 sm:max-h-[calc(100dvh-2rem)] sm:p-5 shadow-2xl">
            {/* Header */}
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-zinc-800 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-full bg-rose-100 dark:bg-rose-950/60 flex items-center justify-center text-rose-600 dark:text-rose-400">
                  <XCircle className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Từ chối tiếp nhận đơn hàng #{rejectingOrder.orderNumber}
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5">
                    Xác nhận không nhận đơn và thông báo lý do đến khách hàng
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleCloseRejectModal}
                disabled={isSubmittingReject}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-zinc-800 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Thông tin khách hàng & đơn hàng đầy đủ */}
            <div className="min-h-0 flex-1 overflow-y-auto space-y-3 text-xs">
              <div className="rounded-xl bg-slate-50 dark:bg-zinc-950/50 border border-slate-100 dark:border-zinc-800 p-3.5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-800 dark:text-zinc-200">
                    Người đặt: {rejectingOrder.customerName || (rejectingOrder as any).shippingRecipientName || 'Khách hàng'}
                  </span>
                  <span className="text-slate-500 dark:text-zinc-400 text-[11px]">
                    {new Date(rejectingOrder.createdAt).toLocaleString('vi-VN')}
                  </span>
                </div>
                <div className="flex items-center gap-2 text-slate-600 dark:text-zinc-400">
                  <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span>{rejectingOrder.customerPhone || (rejectingOrder as any).shippingPhone || '—'}</span>
                </div>
                <div className="flex items-start gap-2 text-slate-600 dark:text-zinc-400">
                  <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                  <span className="line-clamp-2">{rejectingOrder.deliveryAddress || (rejectingOrder as any).shippingAddress || '—'}</span>
                </div>
                <div className="flex items-center justify-between pt-1 border-t border-slate-200/60 dark:border-zinc-800 text-[11px]">
                  <span className="text-slate-500">Hình thức thanh toán:</span>
                  <span className="font-medium text-slate-800 dark:text-zinc-200">
                    {['COD', 'CASH_ON_DELIVERY'].includes(String(rejectingOrder.paymentMethod || '').toUpperCase())
                      ? 'Tiền mặt khi nhận (COD)'
                      : 'Chuyển khoản (PayOS)'}
                  </span>
                </div>
              </div>

              {/* Danh sách món hàng đã đặt */}
              <div className="rounded-xl border border-slate-100 dark:border-zinc-800 p-3 space-y-2">
                <p className="font-semibold text-slate-700 dark:text-zinc-300">Chi tiết sản phẩm khách đặt</p>
                <div className="divide-y divide-slate-100 dark:divide-zinc-800/80 max-h-36 overflow-y-auto pr-1">
                  {(rejectingOrder.items || []).map((item, idx) => (
                    <div key={idx} className="py-1.5 flex justify-between items-center text-slate-600 dark:text-zinc-300">
                      <div className="min-w-0 flex-1 pr-2">
                        <p className="font-medium truncate text-slate-800 dark:text-zinc-200">{item.productName}</p>
                        <p className="text-[10px] text-slate-400">SL: {item.quantity} × {(item.unitPrice || 0).toLocaleString('vi-VN')} ₫</p>
                      </div>
                      <span className="font-semibold tabular-nums text-slate-800 dark:text-zinc-100 shrink-0">
                        {(item.totalPrice || (item.quantity * (item.unitPrice || 0))).toLocaleString('vi-VN')} ₫
                      </span>
                    </div>
                  ))}
                </div>
                <div className="flex justify-between border-t border-slate-100 dark:border-zinc-800 pt-2 font-bold text-slate-900 dark:text-white">
                  <span>Tổng tiền đơn hàng</span>
                  <span className="text-[#206588] text-sm tabular-nums">
                    {(rejectingOrder.totalAmount || 0).toLocaleString('vi-VN')} ₫
                  </span>
                </div>
              </div>

              {/* Lý do từ chối */}
              <div className="rounded-xl border border-rose-100 dark:border-rose-900/40 bg-rose-50/50 dark:bg-rose-950/20 p-3.5 space-y-3">
                <label className="block font-semibold text-rose-900 dark:text-rose-200">
                  Lý do không tiếp nhận đơn hàng <span className="text-rose-500">*</span>
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    'Cửa hàng đã hết món / nguyên liệu',
                    'Cửa hàng đang quá tải đơn',
                    'Địa chỉ giao quá xa / ngoài bán kính',
                    'Cửa hàng sắp đến giờ đóng cửa',
                    'Không liên lạc được với khách hàng',
                    'Khách yêu cầu hủy đơn',
                    'Lý do khác',
                  ].map((reasonOption) => {
                    const isSelected = rejectReason === reasonOption;
                    return (
                      <button
                        key={reasonOption}
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => {
                          setRejectReason(reasonOption);
                          if (reasonOption !== 'Lý do khác') {
                            setCustomRejectReason('');
                          }
                        }}
                        className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition cursor-pointer ${isSelected
                            ? 'bg-rose-600 text-white shadow-sm'
                            : 'bg-white dark:bg-zinc-800 text-slate-700 dark:text-zinc-300 border border-slate-200 dark:border-zinc-700 hover:bg-rose-50 dark:hover:bg-zinc-700'
                          }`}
                      >
                        {reasonOption}
                      </button>
                    );
                  })}
                </div>

                <div>
                  <textarea name="storedashboard-ly-do-tu-choi-nhap-tay-13"
                    maxLength={1000}
                    aria-label="Lý do từ chối nhập tay"
                    value={customRejectReason}
                    onChange={(e) => {
                      setCustomRejectReason(e.target.value);
                      setRejectReason('');
                    }}
                    placeholder={
                      rejectReason === 'Lý do khác'
                        ? 'Vui lòng nhập chi tiết lý do từ chối...'
                        : 'Nhập lý do riêng thay cho lý do có sẵn...'
                    }
                    rows={2}
                    className="w-full rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 p-2.5 text-xs text-slate-800 dark:text-zinc-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-rose-500/20 focus:border-rose-500"
                  />
                </div>

                <div className="flex items-start gap-1.5 text-[11px] text-rose-700 dark:text-rose-300">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-rose-500" />
                  <span>Khách hàng sẽ nhận được thông báo thời gian thực và thấy lý do từ chối này trên màn hình đơn hàng.</span>
                </div>
                {!['COD', 'CASH_ON_DELIVERY'].includes(String(rejectingOrder.paymentMethod || '').toUpperCase()) && String(rejectingOrder.paymentStatus || '').toUpperCase() === 'PAID' && (
                  <p className="rounded-lg border border-sky-200 bg-sky-50 p-3 text-xs leading-5 text-sky-900 dark:border-sky-900 dark:bg-sky-950/30 dark:text-sky-200">
                    Đơn hàng đã thanh toán chuyển khoản: sau khi từ chối, khoản hoàn tiền sẽ chuyển sang mục Hoàn tiền đơn hủy (/store/refunds) để cửa hàng bấm Chi PayOS hoàn lại về tài khoản ngân hàng đã xác minh của khách hàng.
                  </p>
                )}
              </div>
            </div>

            {/* Buttons */}
            <div className="flex shrink-0 justify-end gap-2 pt-2 border-t border-slate-100 dark:border-zinc-800">
              <button
                type="button"
                onClick={handleCloseRejectModal}
                disabled={isSubmittingReject}
                className="rounded-lg border border-slate-200 dark:border-zinc-700 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-zinc-300 hover:bg-slate-50 dark:hover:bg-zinc-800 transition cursor-pointer"
              >
                Quay lại
              </button>
              <button
                type="button"
                disabled={isSubmittingReject || (!customRejectReason.trim() && (!rejectReason || rejectReason === 'Lý do khác'))}
                onClick={handleConfirmReject}
                className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 px-4 py-2 text-xs font-semibold text-white shadow-sm disabled:opacity-50 disabled:cursor-not-allowed transition cursor-pointer"
              >
                {isSubmittingReject ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    Đang xử lý...
                  </>
                ) : (
                  <>
                    <XCircle className="w-3.5 h-3.5" />
                    Xác nhận từ chối
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};
