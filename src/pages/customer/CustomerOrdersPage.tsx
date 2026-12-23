import { loadCustomerOrderList } from '../../services/customer-order-list';
// @refresh reset
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useSearchParams, Link } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  CheckCircle2,
  Clock3,
  Banknote,
  CreditCard,
  MapPin,
  PackageCheck,
  ReceiptText,
  RefreshCw,
  Search,
  ShoppingBag,
  SlidersHorizontal,
  Truck,
  Camera,
  RotateCcw,
  X,
} from 'lucide-react';
import { api } from '../../services/api';
import { mediaService } from '../../services/media.service';
import { paymentsService } from '../../services/payments.service';
import { toast } from '../../context/ToastContext';
import { useAuth } from '../../context/AuthContext';
import { useSound } from '../../context/OrderSoundContext';
import { getSocket, subscribeToCustomer } from '../../services/socket';
import { Order } from '../../types';
import { normalizeOrder, ORDER_EVENT, publishOrderEvent } from '../../services/order-events';
import { dashboardOrderStatus, isActiveDashboardOrder, orderDashboardMetrics } from '../../services/dashboard-metrics';
import { useDashboardRefresh } from '../../hooks/useDashboardRefresh';
import { ShippingContact } from '../../components/orders/ShippingContact';
import { PayOSOrderQrModal } from '../../components/orders/PayOSOrderQrModal';

type OrderFilter = 'ALL' | 'ACTIVE' | 'COMPLETED' | 'CANCELLED';
const ORDERS_PER_PAGE = 8;

const statusMeta: Record<string, { label: string; badge: string; icon: React.ElementType }> = {
  PENDING: { label: 'Chá» xÃ¡c nháº­n', badge: 'bg-amber-50 text-amber-700 border-amber-200', icon: Clock3 },
  CONFIRMED: { label: 'ÄÃ£ tiáº¿p nháº­n', badge: 'bg-sky-50 text-sky-700 border-sky-200', icon: PackageCheck },
  PREPARING: { label: 'Äang chuáº©n bá»‹', badge: 'bg-violet-50 text-violet-700 border-violet-200', icon: PackageCheck },
  OUT_FOR_DELIVERY: { label: 'Äang giao', badge: 'bg-blue-50 text-blue-700 border-blue-200', icon: Truck },
  READY_FOR_DELIVERY: { label: 'Sáºµn sÃ ng giao', badge: 'bg-blue-50 text-blue-700 border-blue-200', icon: PackageCheck },
  SHIPPING: { label: 'Äang giao', badge: 'bg-blue-50 text-blue-700 border-blue-200', icon: Truck },
  DELIVERY_FAILED: { label: 'Giao hÃ ng tháº¥t báº¡i', badge: 'bg-rose-50 text-rose-700 border-rose-200', icon: CircleAlert },
  COMPLETED: { label: 'ÄÃ£ giao', badge: 'bg-emerald-50 text-emerald-700 border-emerald-200', icon: PackageCheck },
  CANCELLED: { label: 'ÄÃ£ há»§y', badge: 'bg-rose-50 text-rose-700 border-rose-200', icon: CircleAlert },
  REJECTED: { label: 'KhÃ´ng thá»ƒ xá»­ lÃ½', badge: 'bg-rose-50 text-rose-700 border-rose-200', icon: CircleAlert },
};

const isActiveOrder = isActiveDashboardOrder;

const formatPrice = (value: number) => `${(value || 0).toLocaleString('vi-VN')} â‚«`;

const viOrderDateTimeFormatter = new Intl.DateTimeFormat('vi-VN', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

const formatDate = (value: string) => viOrderDateTimeFormatter.format(new Date(value));

export const CustomerOrdersPage: React.FC = () => {
  const { playOrderChime } = useSound();
  const { user } = useAuth();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const [orders, setOrders] = useState<Order[]>(() => {
    try {
      if (typeof window !== 'undefined') {
        const raw = window.localStorage?.getItem('sob_cached_cust_orders') || window.sessionStorage?.getItem('sob_cached_cust_orders');
        if (raw) {
          const p = JSON.parse(raw);
          if (Array.isArray(p) && p.length > 0) return p.map(normalizeOrder);
        }
      }
    } catch { }
    return [];
  });
  const [isLoading, setIsLoading] = useState(() => {
    try {
      if (typeof window !== 'undefined') {
        const raw = window.localStorage?.getItem('sob_cached_cust_orders') || window.sessionStorage?.getItem('sob_cached_cust_orders');
        return !raw;
      }
    } catch { }
    return true;
  });
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const initialUrlFilter = (searchParams.get('status') || '').toUpperCase();
  const [filter, setFilter] = useState<OrderFilter>(
    (['ALL', 'ACTIVE', 'COMPLETED', 'CANCELLED'].includes(initialUrlFilter) ? initialUrlFilter : 'ALL') as OrderFilter
  );
  const [query, setQuery] = useState(() => searchParams.get('q') || searchParams.get('order') || '');
  const [currentPage, setCurrentPage] = useState(() => Math.max(1, Number(searchParams.get('page')) || 1));
  const [expandedOrder, setExpandedOrder] = useState<string | null>(() => searchParams.get('id') || searchParams.get('orderId'));

  // Reorder Confirmation Modal State (Item 6.1)
  interface ReorderLine {
    productId: string;
    productName: string;
    quantity: number;
    oldUnitPrice: number;
    currentPrice: number;
    availableStock: number | null;
    inStock: boolean;
  }
  const [reorderOrder, setReorderOrder] = useState<Order | null>(null);
  const [reorderLines, setReorderLines] = useState<ReorderLine[]>([]);
  const [reorderLoading, setReorderLoading] = useState(false);
  const [reorderSubmitting, setReorderSubmitting] = useState(false);
  const [reorderPaymentMethod, setReorderPaymentMethod] = useState<'CASH_ON_DELIVERY' | 'PAYOS'>('CASH_ON_DELIVERY');
  const missingDeepLinkToastRef = useRef<string | null>(null);
  const [orderToCancel, setOrderToCancel] = useState<Order | null>(null);
  const [isCancelling, setIsCancelling] = useState(false);
  const [isSwitchingCod, setIsSwitchingCod] = useState<string | null>(null);
  const [payosModalData, setPayosModalData] = useState<{
    orderId: string | number;
    orderNumber?: string;
    amount: number;
    qrCode?: string;
    checkoutUrl?: string;
    paymentLinkId?: string;
  } | null>(null);
  const [isCreatingPayosLink, setIsCreatingPayosLink] = useState<string | null>(null);
  const [showPodModal, setShowPodModal] = useState<boolean>(false);
  const [podLoading, setPodLoading] = useState<boolean>(false);
  const [podData, setPodData] = useState<{
    orderId: string;
    orderNumber?: string;
    orderStatus: string;
    viewUrl: string;
    expiresAt?: string;
    deliveredAt?: string;
    orderNote?: string;
  } | null>(null);

  const handleOpenCustomerPod = async (order: Order) => {
    setShowPodModal(true);
    setPodLoading(true);
    setPodData(null);
    try {
      const orderId = String(order.id || (order as any).orderId);
      const res = await mediaService.getPodView(orderId);
      if (res?.success && res?.data) {
        setPodData({
          ...res.data,
          orderNumber: order.orderNumber,
          orderNote: (order as any).orderNote || (order as any).failureNote,
        });
      } else {
        const fallbackUrl = (order as any).podImageUrl || (order as any).evidenceImageUrl;
        if (fallbackUrl) {
          setPodData({
            orderId,
            orderNumber: order.orderNumber,
            orderStatus: order.status,
            viewUrl: fallbackUrl,
            deliveredAt: (order as any).deliveredAt,
            orderNote: (order as any).orderNote || (order as any).failureNote,
          });
        } else {
          toast.error('KhÃ´ng tÃ¬m tháº¥y áº£nh báº±ng chá»©ng cho Ä‘Æ¡n hÃ ng nÃ y');
          setShowPodModal(false);
        }
      }
    } catch (err: any) {
      const fallbackUrl = (order as any).podImageUrl || (order as any).evidenceImageUrl;
      if (fallbackUrl) {
        setPodData({
          orderId: String(order.id || (order as any).orderId),
          orderNumber: order.orderNumber,
          orderStatus: order.status,
          viewUrl: fallbackUrl,
          deliveredAt: (order as any).deliveredAt,
          orderNote: (order as any).orderNote || (order as any).failureNote,
        });
      } else {
        toast.error(err?.response?.data?.message || err?.message || 'ChÆ°a thá»ƒ táº£i áº£nh báº±ng chá»©ng giao hÃ ng');
        setShowPodModal(false);
      }
    } finally {
      setPodLoading(false);
    }
  };

  const orderRequests = useRef({ generation: 0, flight: null as Promise<void> | null, queued: false });
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if (params.get('orderId')) setExpandedOrder(params.get('orderId'));
    if (params.get('order')) { setQuery(params.get('order') || ''); setFilter('ALL'); }

    // Xá»­ lÃ½ khi quay láº¡i tá»« cá»•ng thanh toÃ¡n PayOS
    const status = params.get('payos_status') || params.get('status');
    const isCancelled = status === 'cancelled' || status === 'CANCELLED' || params.get('cancel') === 'true';
    const isSuccess = status === 'success' || status === 'PAID';
    const targetOrderId = params.get('orderId') || params.get('orderCode');

    if (isCancelled && targetOrderId) {
      api.post(`/orders/${targetOrderId}/cancel`, {
        reason: 'KhÃ¡ch hÃ ng há»§y thanh toÃ¡n trá»±c tuyáº¿n PayOS',
      }).then(() => {
        publishOrderEvent('ORDER_CANCELLED', {
          order: { id: targetOrderId, status: 'CANCELLED' },
          reason: 'KhÃ¡ch hÃ ng há»§y thanh toÃ¡n trá»±c tuyáº¿n PayOS',
        });
        toast.info(`ÄÃ£ há»§y Ä‘Æ¡n hÃ ng #${targetOrderId} theo yÃªu cáº§u. Cá»­a hÃ ng Ä‘Ã£ Ä‘Æ°á»£c thÃ´ng bÃ¡o.`);
        loadOrders();
      }).catch(() => {
        loadOrders();
      });
      try {
        window.history.replaceState({}, '', window.location.pathname);
      } catch { }
    } else if (isSuccess && targetOrderId) {
      toast.success(`ÄÃ£ nháº­n Ä‘Æ°á»£c káº¿t quáº£ thanh toÃ¡n PayOS! Äang cáº­p nháº­t tráº¡ng thÃ¡i Ä‘Æ¡n...`);
      loadOrders();
      try {
        window.history.replaceState({}, '', window.location.pathname);
      } catch { }
    }
  }, [location.search]);

  const loadOrders = useCallback(async (initial = false) => {
    const requests = orderRequests.current;
    if (requests.flight) {
      requests.queued = true;
      return requests.flight;
    }
    const generation = requests.generation;
    if (initial) setIsLoading(true);
    else setIsRefreshing(true);

    const fetchLatest = async () => {
      do {
        requests.queued = false;
        try {
          const data = await loadCustomerOrderList(api, () => requests.generation === generation);
          if (data === null) return;
          if (requests.generation !== generation) return;
          const mappedOrders = data.map(normalizeOrder);
          setOrders(mappedOrders);
          try {
            if (typeof window !== 'undefined') {
              window.localStorage?.setItem('sob_cached_cust_orders', JSON.stringify(mappedOrders));
              window.sessionStorage?.setItem('sob_cached_cust_orders', JSON.stringify(mappedOrders));
            }
          } catch { }
          setError(null);
        } catch {
          if (requests.generation !== generation) return;
          setError(initial ? 'KhÃ´ng thá»ƒ táº£i danh sÃ¡ch Ä‘Æ¡n hÃ ng. Vui lÃ²ng thá»­ láº¡i.' : 'ChÆ°a cáº­p nháº­t Ä‘Æ°á»£c Ä‘Æ¡n hÃ ng. Dá»¯ liá»‡u hiá»‡n cÃ³ váº«n Ä‘Æ°á»£c giá»¯ láº¡i.');
          return;
        }
      } while (requests.queued && requests.generation === generation);
    };

    const flight = fetchLatest();
    requests.flight = flight;
    try {
      await flight;
    } finally {
      if (requests.flight === flight) {
        requests.flight = null;
      }
      if (isMountedRef.current) {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadOrders(true);

    const customerId = user?.customerProfileId || (user?.role === 'CUSTOMER' ? user?.id : undefined);
    if (customerId) {
      subscribeToCustomer(customerId);
    }

    const socket = getSocket();

    const handleStatusChanged = (payload: any) => {
      const incoming = payload?.order || payload;
      const targetId = String(incoming?.orderId || incoming?.id || '');
      const nextStatus = incoming?.orderStatus || incoming?.status;
      const nextPaymentStatus = incoming?.paymentStatus;
      const reason = payload?.reason || incoming?.cancellationReason || incoming?.cancellation_reason || incoming?.cancelReason || incoming?.cancel_reason || incoming?.rejectionReason || incoming?.rejection_reason || incoming?.failureNote || incoming?.failure_note || incoming?.notes;
      if (targetId && reason) {
        try {
          localStorage.setItem(`sob_order_rejection_reason_${targetId}`, reason);
          if (incoming?.orderNumber || incoming?.orderCode) {
            localStorage.setItem(`sob_order_rejection_reason_${incoming?.orderNumber || incoming?.orderCode}`, reason);
          }
        } catch { }
      }
      if (targetId && (nextStatus || nextPaymentStatus)) {
        setOrders((prev) =>
          prev.map((o) =>
            String(o.id || (o as any).orderId) === targetId
              ? {
                ...o,
                ...(nextStatus ? { status: nextStatus, orderStatus: nextStatus } : {}),
                ...(nextPaymentStatus ? { paymentStatus: nextPaymentStatus } : {}),
                ...(reason ? { cancellationReason: reason, cancelReason: reason, failureNote: reason } : {}),
              }
              : o,
          ),
        );
      }
      if (['CANCELLED', 'REJECTED'].includes(String(nextStatus))) {
        const orderNum = incoming?.orderNumber || incoming?.orderCode || targetId;
        if (reason) {
          toast.warning(`Cá»­a hÃ ng tá»« chá»‘i tiáº¿p nháº­n Ä‘Æ¡n #${orderNum}: ${reason}`, { title: 'Cá»­a hÃ ng tá»« chá»‘i tiáº¿p nháº­n Ä‘Æ¡n', duration: 7000 });
        } else {
          toast.info(`ÄÆ¡n hÃ ng #${orderNum} Ä‘Ã£ bá»‹ há»§y.`);
        }
      }
      loadOrders();
    };

    const handleOrderCreated = (newOrderPayload?: any) => {
      // 1. PhÃ¡t Ã¢m thanh chuÃ´ng "Ting Ting" thÃ´ng bÃ¡o
      playOrderChime(true);

      const target = newOrderPayload?.order || newOrderPayload;
      if (target && (target.id || target.orderId || target.orderNumber || target.orderCode)) {
        const normalized = normalizeOrder(target);
        // 2. ChÃ¨n ngay Ä‘Æ¡n hÃ ng má»›i lÃªn Ä‘áº§u danh sÃ¡ch mÃ  KHÃ”NG Cáº¦N F5 táº£i láº¡i trang
        setOrders((prev) => {
          const exists = prev.some((o) => o.id === normalized.id || o.orderNumber === normalized.orderNumber);
          if (exists) return prev;
          return [normalized, ...prev];
        });
        // 3. Hiá»‡n toast thÃ´ng bÃ¡o gÃ³c mÃ n hÃ¬nh
        const code = (normalized as any).orderCode || normalized.orderNumber || normalized.id;
        toast.success(`ÄÃ£ nháº­n Ä‘Æ¡n hÃ ng má»›i #${code}!`);
      }
      loadOrders();
    };

    const handleOrderCancelled = (payload?: any) => {
      const incoming = payload?.order || payload;
      const targetId = String(incoming?.orderId || incoming?.id || '');
      const reason = payload?.reason || incoming?.cancellationReason || incoming?.cancellation_reason || incoming?.cancelReason || incoming?.cancel_reason || incoming?.rejectionReason || incoming?.rejection_reason || incoming?.failureNote || incoming?.failure_note || incoming?.notes || '';
      if (targetId && reason) {
        try {
          localStorage.setItem(`sob_order_rejection_reason_${targetId}`, reason);
          if (incoming?.orderNumber || incoming?.orderCode) {
            localStorage.setItem(`sob_order_rejection_reason_${incoming?.orderNumber || incoming?.orderCode}`, reason);
          }
        } catch { }
      }
      if (targetId) {
        setOrders((prev) =>
          prev.map((o) => {
            const oId = String(o.id || (o as any).orderId || '');
            if (oId === targetId) {
              return {
                ...o,
                status: 'CANCELLED',
                orderStatus: 'CANCELLED',
                cancellationReason: reason || o.cancellationReason,
                cancelReason: reason || o.cancelReason,
                failureNote: reason || o.failureNote,
              };
            }
            return o;
          }),
        );
      }
      const orderCode = incoming?.orderCode || incoming?.orderNumber || targetId;
      if (reason) {
        toast.warning(`Cá»­a hÃ ng Ä‘Ã£ tá»« chá»‘i tiáº¿p nháº­n Ä‘Æ¡n hÃ ng #${orderCode}. LÃ½ do: ${reason}`, { title: 'Cá»­a hÃ ng tá»« chá»‘i tiáº¿p nháº­n Ä‘Æ¡n', duration: 7000 });
      } else {
        toast.info(`ÄÆ¡n hÃ ng #${orderCode} Ä‘Ã£ bá»‹ há»§y.`);
      }
      loadOrders();
    };

    const handlePaymentConfirmed = (payload: any) => {
      const incoming = payload?.order || payload;
      const incomingId = String(incoming?.orderId || incoming?.id || '');
      const incomingCode = String(incoming?.orderNumber || incoming?.orderCode || '');
      if (incomingId || incomingCode) {
        setOrders((prev) =>
          prev.map((o) => {
            const oId = String(o.id || (o as any).orderId || '');
            const oCode = String(o.orderNumber || (o as any).orderCode || '');
            if ((incomingId && oId === incomingId) || (incomingCode && oCode === incomingCode)) {
              return {
                ...o,
                paymentStatus: 'PAID',
                status: o.status === 'PENDING' ? 'CONFIRMED' : o.status,
                orderStatus: o.orderStatus === 'PENDING' ? 'CONFIRMED' : o.orderStatus,
              };
            }
            return o;
          }),
        );
      }
      loadOrders();
      const orderNum = payload?.orderNumber || payload?.orderCode || '';
      if (orderNum) {
        toast.success(`Thanh toÃ¡n Ä‘Æ¡n hÃ ng #${orderNum} Ä‘Ã£ Ä‘Æ°á»£c xÃ¡c nháº­n thÃ nh cÃ´ng!`);
      }
    };

    const handlePaymentMethodChanged = (payload: any) => {
      const incoming = payload?.order || payload;
      const targetId = String(incoming?.orderId || incoming?.id || '');
      if (targetId && incoming?.paymentMethod) {
        setOrders((prev) =>
          prev.map((o) =>
            String(o.id || (o as any).orderId) === targetId
              ? {
                ...o,
                paymentMethod: incoming.paymentMethod,
                paymentStatus: incoming.paymentStatus || o.paymentStatus,
              }
              : o,
          ),
        );
      }
      loadOrders();
    };

    const handleOrderRefunded = (payload: any) => {
      const targetId = String(payload?.orderId || payload?.order?.orderId || payload?.order?.id || '');
      if (targetId) {
        setOrders((prev) =>
          prev.map((o) =>
            String(o.id || (o as any).orderId) === targetId
              ? {
                ...o,
                paymentStatus: payload?.orderPaymentStatus || 'REFUNDED',
              }
              : o,
          ),
        );
      }
      toast.success('HoÃ n tiá»n Ä‘Æ¡n hÃ ng Ä‘Ã£ Ä‘Æ°á»£c xÃ¡c nháº­n thÃ nh cÃ´ng!');
      void loadOrders();
    };

    const handleWindowFocus = () => {
      if (document.visibilityState === 'visible') {
        void loadOrders();
      }
    };

    const handleCustomOrderEvent = (e: any) => {
      const type = e?.detail?.type;
      const payload = e?.detail?.payload;
      if (type === 'ORDER_CREATED') {
        handleOrderCreated(payload);
      } else if (type === 'ORDER_CANCELLED' || type === 'STATUS_CHANGED') {
        handleOrderCancelled(payload);
      } else if (type === 'PAYMENT_CONFIRMED') {
        handlePaymentConfirmed(payload);
      }
    };

    const handleStorageChange = (e: StorageEvent) => {
      if (e.key && (e.key.startsWith('sob_order_rejection_reason_') || e.key === 'sob_order_rejection_reasons_map')) {
        void loadOrders();
      }
    };

    socket.on('ORDER_STATUS_CHANGED', handleStatusChanged);
    socket.on('ORDER_CREATED', handleOrderCreated);
    socket.on('ORDER_CANCELLED', handleOrderCancelled);
    socket.on('ORDER_PAYMENT_CONFIRMED', handlePaymentConfirmed);
    socket.on('ORDER_PAYMENT_METHOD_CHANGED', handlePaymentMethodChanged);
    socket.on('ORDER_REFUNDED', handleOrderRefunded);
    socket.on('ORDER_DELIVERED', handleStatusChanged);
    window.addEventListener(ORDER_EVENT, handleCustomOrderEvent);
    window.addEventListener('focus', handleWindowFocus);
    window.addEventListener('storage', handleStorageChange);

    return () => {
      orderRequests.current.generation += 1;
      orderRequests.current.flight = null;
      orderRequests.current.queued = false;
      window.removeEventListener(ORDER_EVENT, handleCustomOrderEvent);
      window.removeEventListener('focus', handleWindowFocus);
      window.removeEventListener('storage', handleStorageChange);
      socket.off('ORDER_STATUS_CHANGED', handleStatusChanged);
      socket.off('ORDER_CREATED', handleOrderCreated);
      socket.off('ORDER_CANCELLED', handleOrderCancelled);
      socket.off('ORDER_PAYMENT_CONFIRMED', handlePaymentConfirmed);
      socket.off('ORDER_PAYMENT_METHOD_CHANGED', handlePaymentMethodChanged);
      socket.off('ORDER_REFUNDED', handleOrderRefunded);
      socket.off('ORDER_DELIVERED', handleStatusChanged);
    };
  }, [loadOrders, user?.id, user?.role, user?.customerProfileId]);

  const getOrderStatus = (o: any) => dashboardOrderStatus(o);
  useDashboardRefresh(() => loadOrders(), 'customer-orders:' + user?.id + ':' + user?.customerProfileId, true);

  useEffect(() => {
    const hasActiveOrders = orders.some((o) =>
      ['PENDING', 'CONFIRMED', 'PREPARING', 'READY_FOR_DELIVERY', 'SHIPPING'].includes(
        dashboardOrderStatus(o),
      ),
    );
    if (!hasActiveOrders) return;
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadOrders();
      }
    }, 6000);
    return () => clearInterval(interval);
  }, [orders, loadOrders]);

  const confirmCancellation = async () => {
    if (!orderToCancel) return;

    setIsCancelling(true);
    const targetId = orderToCancel.id || (orderToCancel as any).orderId;
    const targetCode = orderToCancel.orderNumber || (orderToCancel as any).orderCode || targetId;
    try {
      const response = await api.post(`/orders/${targetId}/cancel`, {
        reason: 'KhÃ¡ch hÃ ng yÃªu cáº§u há»§y Ä‘Æ¡n',
      });
      const updatedOrder = response.data?.data;
      const nextStatus = updatedOrder?.orderStatus || updatedOrder?.status || 'CANCELLED';
      const nextPaymentStatus =
        updatedOrder?.paymentStatus ||
        (String(orderToCancel.paymentStatus || '').toUpperCase() === 'PAID'
          ? 'REFUND_PENDING'
          : orderToCancel.paymentStatus);
      publishOrderEvent('ORDER_CANCELLED', {
        order: updatedOrder || { ...orderToCancel, status: nextStatus, paymentStatus: nextPaymentStatus },
        reason: 'KhÃ¡ch hÃ ng yÃªu cáº§u há»§y Ä‘Æ¡n',
      });
      setOrders((current) => current.map((order) => {
        const oId = order.id || (order as any).orderId;
        return oId === targetId
          ? { ...order, ...updatedOrder, status: nextStatus, orderStatus: nextStatus, paymentStatus: nextPaymentStatus }
          : order;
      }));
      setExpandedOrder(null);
      setOrderToCancel(null);
      toast.info(`ÄÃ£ há»§y Ä‘Æ¡n hÃ ng #${targetCode} thÃ nh cÃ´ng. Cá»­a hÃ ng Ä‘Ã£ Ä‘Æ°á»£c thÃ´ng bÃ¡o Ä‘Æ¡n hÃ ng Ä‘Ã£ há»§y.`);
    } catch (requestError: any) {
      const errorMsg = requestError.response?.data?.message || requestError.message;
      if (requestError.response?.status === 400 && /PENDING|CONFIRMED|xÃ¡c nháº­n|tiáº¿p nháº­n/i.test(errorMsg)) {
        toast.warning(errorMsg || 'Cá»­a hÃ ng Ä‘Ã£ tiáº¿p nháº­n Ä‘Æ¡n hÃ ng nÃ y, khÃ´ng thá»ƒ tá»± há»§y lÃºc nÃ y.');
      } else {
        toast.error(errorMsg || 'KhÃ´ng thá»ƒ há»§y Ä‘Æ¡n hÃ ng lÃºc nÃ y.');
      }
      setOrderToCancel(null);
      await loadOrders();
    } finally {
      setIsCancelling(false);
    }
  };

  const summary = useMemo(() => ({
    ...orderDashboardMetrics(orders),
    active: orders.filter(order => isActiveOrder(getOrderStatus(order)) || getOrderStatus(order) === 'DELIVERY_FAILED').length,
  }), [orders]);

  const filteredOrders = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase('vi-VN');
    return orders.filter((order) => {
      const currentStatus = getOrderStatus(order);
      const filterMatches =
        filter === 'ALL' ||
        (filter === 'ACTIVE' && (isActiveOrder(currentStatus) || currentStatus === 'DELIVERY_FAILED')) ||
        (filter === 'COMPLETED' && currentStatus === 'COMPLETED') ||
        (filter === 'CANCELLED' && ['CANCELLED', 'REJECTED'].includes(currentStatus));
      const searchMatches = !normalizedQuery || [
        order.orderNumber,
        order.deliveryAddress,
        ...order.items.map((item) => item.productName),
      ].some((value) => value?.toLocaleLowerCase('vi-VN').includes(normalizedQuery));
      return filterMatches && searchMatches;
    });
  }, [filter, orders, query]);

  const totalPages = Math.max(1, Math.ceil(filteredOrders.length / ORDERS_PER_PAGE));
  const paginatedOrders = useMemo(() => {
    const offset = (currentPage - 1) * ORDERS_PER_PAGE;
    return filteredOrders.slice(offset, offset + ORDERS_PER_PAGE);
  }, [currentPage, filteredOrders]);

  const pageItems = useMemo<Array<number | 'ellipsis'>>(() => {
    if (totalPages <= 5) return Array.from({ length: totalPages }, (_, index) => index + 1);
    const aroundCurrent = [currentPage - 1, currentPage, currentPage + 1].filter((page) => page > 1 && page < totalPages);
    return [1, ...(aroundCurrent[0] > 2 ? ['ellipsis' as const] : []), ...aroundCurrent, ...(aroundCurrent.at(-1)! < totalPages - 1 ? ['ellipsis' as const] : []), totalPages];
  }, [currentPage, totalPages]);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if (params.get('payos_status') || params.get('cancel')) return;
    const next = new URLSearchParams();
    if (filter !== 'ALL') next.set('status', filter);
    if (query.trim()) next.set('q', query.trim());
    if (currentPage > 1) next.set('page', String(currentPage));
    const currentId = params.get('id') || params.get('orderId');
    if (currentId) next.set('id', currentId);
    if (next.toString() !== params.toString()) {
      setSearchParams(next, { replace: true });
    }
  }, [filter, query, currentPage, setSearchParams, location.search]);

  useEffect(() => {
    const deepId = searchParams.get('id') || searchParams.get('orderId');
    if (!deepId || isLoading) return;
    const matched = orders.find(
      (o) => String(o.id) === String(deepId) || String(o.orderNumber) === String(deepId)
    );
    if (matched) {
      setExpandedOrder(String(matched.id));
    } else if (missingDeepLinkToastRef.current !== deepId) {
      missingDeepLinkToastRef.current = deepId;
      toast.warning(`KhÃ´ng tÃ¬m tháº¥y Ä‘Æ¡n hÃ ng #${deepId} hoáº·c báº¡n khÃ´ng cÃ³ quyá»n truy cáº­p.`);
    }
  }, [searchParams, orders, isLoading]);

  const handleOpenReorder = async (order: Order) => {
    setReorderOrder(order);
    setReorderLoading(true);
    setReorderPaymentMethod(
      String(order.paymentMethod || '').toUpperCase() === 'PAYOS' ? 'PAYOS' : 'CASH_ON_DELIVERY'
    );
    const baseLines: ReorderLine[] = (order.items || []).map((item) => {
      const qty = Math.max(1, Number(item.quantity || 1));
      const oldPrice = item.unitPrice ?? (qty > 0 ? Number(item.totalPrice || 0) / qty : 0);
      return {
        productId: String(item.productId || ''),
        productName: item.productName || 'Sáº£n pháº©m',
        quantity: qty,
        oldUnitPrice: oldPrice,
        currentPrice: oldPrice,
        availableStock: null,
        inStock: true,
      };
    });
    setReorderLines(baseLines);

    try {
      const storeId = order.storeId || (order as any).store?.id;
      let liveProducts: any[] = [];
      if (storeId) {
        const catRes = await api.get('/products/storefront/catalog', { params: { storeId } });
        liveProducts = catRes.data?.data ?? catRes.data ?? [];
      }
      if (Array.isArray(liveProducts) && liveProducts.length > 0) {
        const byId = new Map(liveProducts.map((p: any) => [String(p.id || p.productId), p]));
        setReorderLines(
          baseLines.map((line) => {
            const matched = byId.get(line.productId);
            if (!matched) {
              return { ...line, availableStock: 0, inStock: false };
            }
            const stock = Number(matched.stock ?? matched.availableStock ?? matched.inventory?.quantityOnHand ?? 99);
            const livePrice = Number(matched.price ?? matched.basePrice ?? line.oldUnitPrice);
            return {
              ...line,
              productName: matched.name || matched.productName || line.productName,
              currentPrice: livePrice,
              availableStock: stock,
              inStock: stock >= line.quantity && matched.status !== 'INACTIVE',
            };
          })
        );
      }
    } catch {
      // Keep original order snapshot if catalog lookup unavailable
    } finally {
      setReorderLoading(false);
    }
  };

  const handleConfirmReorder = async () => {
    if (!reorderOrder) return;
    const validLines = reorderLines.filter((l) => l.inStock && l.productId);
    if (validLines.length === 0) {
      toast.error('KhÃ´ng cÃ³ sáº£n pháº©m nÃ o cÃ²n tá»“n kho Ä‘á»ƒ Ä‘áº·t láº¡i.');
      return;
    }
    const storeId = reorderOrder.storeId || (reorderOrder as any).store?.id;
    if (!storeId) {
      toast.error('KhÃ´ng xÃ¡c Ä‘á»‹nh Ä‘Æ°á»£c cá»­a hÃ ng cá»§a Ä‘Æ¡n gá»‘c.');
      return;
    }
    setReorderSubmitting(true);
    try {
      const rawAddrId = (reorderOrder as any).deliveryAddressId ?? (reorderOrder as any).addressId;
      const rawLat = Number((reorderOrder as any).shippingLatitude ?? (reorderOrder as any).latitude);
      const rawLng = Number((reorderOrder as any).shippingLongitude ?? (reorderOrder as any).longitude);
      const hasCoords = Number.isFinite(rawLat) && Number.isFinite(rawLng) && (rawLat !== 0 || rawLng !== 0);
      const res = await api.post(
        '/storefront/orders',
        {
          storeId: Number(storeId) || storeId,
          items: validLines.map((l) => ({ productId: Number(l.productId) || l.productId, quantity: l.quantity })),
          customerName: reorderOrder.customerName || user?.fullName || 'KhÃ¡ch hÃ ng',
          customerPhone: reorderOrder.customerPhone || user?.phone || '',
          deliveryAddress: reorderOrder.deliveryAddress || '',
          ...(rawAddrId ? { addressId: Number(rawAddrId) || rawAddrId } : {}),
          ...(hasCoords ? { latitude: rawLat, longitude: rawLng } : {}),
          paymentMethod: reorderPaymentMethod,
        },
        {
          headers: {
            'x-idempotency-key': `reord-${reorderOrder.id}-${Date.now()}`,
          },
        }
      );
      const created = normalizeOrder(res.data?.data || res.data);
      publishOrderEvent('ORDER_CREATED', { order: created });
      setReorderOrder(null);
      await loadOrders();
      setExpandedOrder(String(created.id));

      if (reorderPaymentMethod === 'PAYOS') {
        try {
          const payRes = await api.post('/payments/payos/create-link', { orderId: created.id });
          const payData = payRes.data?.data || payRes.data;
          if (payData?.qrCode || payData?.checkoutUrl) {
            setPayosModalData({
              orderId: created.id,
              orderNumber: created.orderNumber,
              amount: Number(created.totalAmount || 0),
              qrCode: payData.qrCode,
              checkoutUrl: payData.checkoutUrl,
              paymentLinkId: payData.paymentLinkId,
            });
            return;
          }
        } catch {
          toast.info(`ÄÆ¡n #${created.orderNumber} Ä‘Ã£ Ä‘Æ°á»£c táº¡o! HÃ£y báº¥m "Thanh toÃ¡n láº¡i" Ä‘á»ƒ quÃ©t QR PayOS.`);
          return;
        }
      }
      toast.success(`ÄÃ£ Ä‘áº·t láº¡i Ä‘Æ¡n hÃ ng #${created.orderNumber} thÃ nh cÃ´ng!`);
    } catch (err: any) {
      const errCode = err?.response?.data?.errorCode || err?.response?.data?.code;
      if (errCode === 'ADDRESS_OUTSIDE_DELIVERY_AREA') {
        toast.error(err?.response?.data?.message || 'Äá»‹a chá»‰ giao hÃ ng vÆ°á»£t quÃ¡ bÃ¡n kÃ­nh phá»¥c vá»¥ 5 km cá»§a cá»­a hÃ ng.');
      } else if (errCode === 'ADDRESS_COORDINATES_MISSING') {
        toast.error(err?.response?.data?.message || 'Äá»‹a chá»‰ giao hÃ ng chÆ°a cÃ³ tá»a Ä‘á»™ GPS (báº¯t buá»™c Ä‘á»ƒ kiá»ƒm tra bÃ¡n kÃ­nh 5 km).');
      } else {
        toast.error(err?.response?.data?.message || 'KhÃ´ng thá»ƒ Ä‘áº·t láº¡i Ä‘Æ¡n hÃ ng lÃºc nÃ y.');
      }
    } finally {
      setReorderSubmitting(false);
    }
  };

  const prevFilterQueryRef = useRef({ filter, query });
  useEffect(() => {
    if (prevFilterQueryRef.current.filter !== filter || prevFilterQueryRef.current.query !== query) {
      prevFilterQueryRef.current = { filter, query };
      setCurrentPage(1);
    }
  }, [filter, query]);

  useEffect(() => {
    if (currentPage > totalPages) setCurrentPage(totalPages);
  }, [currentPage, totalPages]);

  const filters: Array<{ id: OrderFilter; label: string; count: number }> = [
    { id: 'ALL', label: 'Táº¥t cáº£', count: summary.total },
    { id: 'ACTIVE', label: 'Äang xá»­ lÃ½', count: summary.active },
    { id: 'COMPLETED', label: 'ÄÃ£ giao', count: summary.completed },
    { id: 'CANCELLED', label: 'ÄÃ£ há»§y', count: orders.filter((order) => ['CANCELLED', 'REJECTED'].includes(getOrderStatus(order))).length },
  ];

  return (
    <main className="customer-ui customer-orders max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-11">
      <section data-page-motion className="flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-[#287DA8]">
            <ReceiptText className="w-3.5 h-3.5" />
            Trung tÃ¢m Ä‘Æ¡n hÃ ng
          </div>
          <h1 className="mt-2 text-2xl sm:text-3xl font-bold tracking-tight text-slate-950 dark:text-white">ÄÆ¡n hÃ ng cá»§a tÃ´i</h1>
          <p className="mt-2 text-sm text-slate-500 dark:text-zinc-400">Theo dÃµi Ä‘Æ¡n Ä‘ang giao vÃ  xem láº¡i má»i láº§n Ä‘áº·t hÃ ng cá»§a báº¡n.</p>
        </div>
        <button
          type="button"
          onClick={() => void loadOrders()}
          disabled={isLoading || isRefreshing}
          className="inline-flex self-start sm:self-auto items-center gap-2 px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 shadow-sm transition hover:border-slate-300 hover:bg-slate-50 disabled:opacity-60 dark:bg-zinc-900 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isLoading || isRefreshing ? 'animate-spin' : ''}`} />
          LÃ m má»›i
        </button>
      </section>

      <section data-page-motion aria-label="TÃ³m táº¯t Ä‘Æ¡n hÃ ng" className="orders-summary grid grid-cols-1 sm:grid-cols-3 gap-3 mt-8">
        {[
          { label: 'Tá»•ng Ä‘Æ¡n hÃ ng', value: summary.total, note: 'Tá»« láº§n Ä‘áº·t Ä‘áº§u tiÃªn', icon: ReceiptText, tone: 'text-[#287DA8] bg-[#287DA8]/10' },
          { label: 'Äang xá»­ lÃ½', value: summary.active, note: 'Cáº§n theo dÃµi', icon: Truck, tone: 'text-amber-600 bg-amber-50' },
          { label: 'ÄÃ£ giao thÃ nh cÃ´ng', value: summary.completed, note: 'ÄÆ¡n Ä‘Ã£ hoÃ n táº¥t', icon: PackageCheck, tone: 'text-emerald-600 bg-emerald-50' },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <div key={item.label} className="orders-summary-item rounded-xl border border-slate-200/80 bg-white px-4 py-4 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs font-medium text-slate-500 dark:text-zinc-400">{item.label}</p>
                  <p className="mt-1 text-2xl font-bold tracking-tight text-slate-900 dark:text-white">{isLoading || (error && !orders.length) ? 'â€”' : item.value}</p>
                </div>
                <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${item.tone}`}><Icon className="w-4.5 h-4.5" /></div>
              </div>
              <p className="mt-2 text-[11px] text-slate-400">{item.note}</p>
            </div>
          );
        })}
      </section>

      <aside aria-labelledby="order-receipt-notice" className="mt-3 flex items-start gap-2 rounded-lg border border-amber-300 border-l-2 border-l-amber-500 bg-amber-50 px-3 py-2.5 dark:border-amber-800 dark:border-l-amber-500 dark:bg-amber-950/40">
        <CircleAlert aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
        <div className="min-w-0">
          <h2 id="order-receipt-notice" className="text-[13px] font-semibold text-amber-950 dark:text-amber-200">LÆ°u Ã½ quan trá»ng sau khi nháº­n hÃ ng</h2>
          <p className="mt-0.5 text-xs leading-5 text-amber-950 dark:text-amber-100">Sau khi nháº­n hÃ ng thÃ nh cÃ´ng, Ä‘Æ¡n hÃ ng <strong className="font-bold">khÃ´ng Ã¡p dá»¥ng hoÃ n tiá»n hoáº·c Ä‘á»•i tráº£</strong>. Náº¿u sáº£n pháº©m bá»‹ lá»—i hoáº·c hÆ° há»ng, vui lÃ²ng <strong className="font-bold">mang sáº£n pháº©m Ä‘áº¿n cá»­a hÃ ng</strong> Ä‘á»ƒ Ä‘Æ°á»£c kiá»ƒm tra vÃ  há»— trá»£.</p>
        </div>
      </aside>

      <section data-page-motion className="orders-list mt-6 rounded-2xl border border-slate-200/80 bg-white shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
        <div className="p-4 sm:p-5 border-b border-slate-100 dark:border-zinc-800">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div aria-label="Lá»c tráº¡ng thÃ¡i Ä‘Æ¡n hÃ ng" className="orders-filters flex items-center gap-2 min-w-0 overflow-x-auto pb-1 lg:pb-0">
              <SlidersHorizontal className="w-4 h-4 text-slate-400 shrink-0" />
              {filters.map((item) => (
                <button
                  type="button"
                  key={item.id}
                  onClick={() => setFilter(item.id)}
                  aria-pressed={filter === item.id}
                  className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition ${filter === item.id
                    ? 'bg-[#0E6BA8] text-white shadow-sm'
                    : 'text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100'}`}
                >
                  {item.label}
                  <span className={`text-[10px] ${filter === item.id ? 'text-white/75' : 'text-slate-400'}`}>{item.count}</span>
                </button>
              ))}
            </div>
            <label className="relative block w-full lg:w-72">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="TÃ¬m mÃ£ Ä‘Æ¡n hoáº·c sáº£n pháº©m"
                aria-label="TÃ¬m Ä‘Æ¡n hÃ ng theo mÃ£ Ä‘Æ¡n hoáº·c sáº£n pháº©m"
                className="w-full rounded-lg border border-slate-200 bg-slate-50/60 py-2 pl-9 pr-3 text-xs text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-[#287DA8] focus:bg-white focus:ring-3 focus:ring-[#287DA8]/10 dark:border-zinc-700 dark:bg-zinc-800 dark:text-white"
              />
            </label>
          </div>
        </div>

        <div className="p-3 sm:p-4">
          {!isLoading && error && orders.length > 0 && <p role="status" className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-300">{error}</p>}
          {isLoading && orders.length === 0 ? (
            <div className="py-20 flex flex-col items-center text-center">
              <RefreshCw className="w-5 h-5 text-[#287DA8] animate-spin" />
              <p className="mt-3 text-sm font-medium text-slate-600 dark:text-zinc-300">Äang táº£i Ä‘Æ¡n hÃ ng cá»§a báº¡n</p>
            </div>
          ) : error && orders.length === 0 ? (
            <div className="py-16 flex flex-col items-center text-center">
              <CircleAlert className="w-8 h-8 text-rose-400" />
              <p className="mt-3 text-sm font-medium text-slate-700 dark:text-zinc-200">{error}</p>
              <button type="button" onClick={() => void loadOrders(true)} className="mt-4 text-xs font-semibold text-[#0E6BA8] hover:text-[#0B5586]">Thá»­ láº¡i</button>
            </div>
          ) : filteredOrders.length === 0 ? (
            <div className="py-16 flex flex-col items-center text-center">
              <div className="w-12 h-12 rounded-2xl bg-slate-100 flex items-center justify-center dark:bg-zinc-800"><ShoppingBag className="w-5 h-5 text-slate-400" /></div>
              <p className="mt-4 text-sm font-semibold text-slate-700 dark:text-zinc-200">KhÃ´ng tÃ¬m tháº¥y Ä‘Æ¡n hÃ ng phÃ¹ há»£p</p>
              <p className="mt-1 text-xs text-slate-400">HÃ£y Ä‘iá»u chá»‰nh bá»™ lá»c hoáº·c Ä‘áº·t Ä‘Æ¡n Ä‘áº§u tiÃªn tá»« nÃºt thÃ´ng minh.</p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-zinc-800">
              {paginatedOrders.map((order, index) => {
                const currentStatus = getOrderStatus(order);
                const meta = statusMeta[currentStatus] || { label: currentStatus, badge: 'bg-slate-50 text-slate-600 border-slate-200', icon: Clock3 };
                const StatusIcon = meta.icon;
                const isExpanded = expandedOrder === order.id;

                const isCancelled = ['CANCELLED', 'REJECTED'].includes(currentStatus);
                const isDeliveryFailed = currentStatus === 'DELIVERY_FAILED';

                const storedRejectionReason =
                  typeof window !== 'undefined'
                    ? (() => {
                      try {
                        const map = JSON.parse(localStorage.getItem('sob_order_rejection_reasons_map') || '{}');
                        return (
                          localStorage.getItem(`sob_order_rejection_reason_${order.id}`) ||
                          (order.orderNumber ? localStorage.getItem(`sob_order_rejection_reason_${order.orderNumber}`) : null) ||
                          ((order as any).orderCode ? localStorage.getItem(`sob_order_rejection_reason_${(order as any).orderCode}`) : null) ||
                          map[order.id] ||
                          (order.orderNumber ? map[order.orderNumber] : null) ||
                          ((order as any).orderCode ? map[(order as any).orderCode] : null) ||
                          null
                        );
                      } catch {
                        return null;
                      }
                    })()
                    : null;
                const rejectionReason =
                  order.cancellationReason ||
                  (order as any).cancellation_reason ||
                  order.cancelReason ||
                  (order as any).cancel_reason ||
                  (order as any).rejectionReason ||
                  (order as any).rejection_reason ||
                  order.failureNote ||
                  (order as any).failure_note ||
                  order.notes ||
                  storedRejectionReason ||
                  (currentStatus === 'REJECTED' ? 'Cá»­a hÃ ng tá»« chá»‘i tiáº¿p nháº­n Ä‘Æ¡n' : null);

                const isStoreRejected = Boolean(
                  currentStatus === 'REJECTED' ||
                  (isCancelled && (
                    currentStatus === 'REJECTED' ||
                    (rejectionReason && !rejectionReason.toLowerCase().includes('khÃ¡ch hÃ ng há»§y') && !rejectionReason.toLowerCase().includes('khÃ¡ch há»§y') && !rejectionReason.toLowerCase().includes('há»§y thanh toÃ¡n'))
                  ))
                );

                const payStatusUpper = String(order.paymentStatus || '').toUpperCase();
                const payMethodUpper = String(order.paymentMethod || '').toUpperCase();
                const isRefundPending = isCancelled && payStatusUpper === 'REFUND_PENDING';
                const isRefunded = isCancelled && payStatusUpper === 'REFUNDED';
                const isPaid = payStatusUpper === 'PAID';
                const isCod = ['COD', 'CASH_ON_DELIVERY'].includes(payMethodUpper);
                const isUnpaid = !isCancelled && !isPaid && !['REFUND_PENDING', 'REFUNDED'].includes(payStatusUpper);
                const canSwitchPayment = isUnpaid && ['PENDING', 'CONFIRMED', 'PREPARING', 'READY_FOR_DELIVERY', 'SHIPPING'].includes(currentStatus);
                // KhÃ¡ch hÃ ng cÃ³ thá»ƒ tá»± há»§y Ä‘Æ¡n khi Ä‘Æ¡n á»Ÿ PENDING, CONFIRMED hoáº·c DELIVERY_FAILED (HÆ°á»›ng B)
                const canCancel = !isCancelled && ['PENDING', 'CONFIRMED', 'DELIVERY_FAILED'].includes(currentStatus);
                const canPayNow = canSwitchPayment && !isCod;
                const canSwitchToPayos = canSwitchPayment && isCod;
                const itemSummary = order.items.slice(0, 2).map((item) => `${item.quantity}Ã— ${item.productName}`).join(', ');
                return (
                  <motion.article key={order.id || order.orderNumber || index} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(index * 0.035, 0.22) }}>
                    <button
                      type="button"
                      onClick={() => setExpandedOrder(isExpanded ? null : order.id)}
                      className="w-full px-2 sm:px-3 py-4 text-left rounded-xl transition hover:bg-slate-50/80 dark:hover:bg-zinc-800/60"
                      aria-expanded={isExpanded}
                    >
                      <div className="order-row flex items-start gap-3 sm:gap-4">
                        <div className="hidden sm:flex mt-0.5 w-9 h-9 shrink-0 rounded-xl bg-slate-100 items-center justify-center dark:bg-zinc-800"><ShoppingBag className="w-4 h-4 text-slate-500" /></div>
                        <div className="order-identity min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
                            <span className="text-sm font-bold tracking-tight text-slate-900 dark:text-white">#{order.orderNumber}</span>
                            {isStoreRejected ? (
                              <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
                                <CircleAlert className="w-3 h-3 text-rose-600" />
                                Cá»­a hÃ ng tá»« chá»‘i tiáº¿p nháº­n
                              </span>
                            ) : (
                              <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${meta.badge}`}><StatusIcon className="w-3 h-3" />{meta.label}</span>
                            )}
                          </div>
                          <p className="mt-1 text-xs text-slate-500 dark:text-zinc-400 truncate">{itemSummary}{order.items.length > 2 ? ` vÃ  ${order.items.length - 2} sáº£n pháº©m khÃ¡c` : ''}</p>
                          {isCancelled && rejectionReason && (
                            <p className="mt-1 whitespace-pre-wrap break-words text-xs text-rose-600 dark:text-rose-400 font-medium">
                              {isStoreRejected ? 'LÃ½ do cá»­a hÃ ng tá»« chá»‘i: ' : 'LÃ½ do há»§y: '}
                              <span className="font-normal text-rose-700 dark:text-rose-300">{rejectionReason}</span>
                            </p>
                          )}
                          <p className="mt-1.5 text-[11px] text-slate-400 tabular-nums">{formatDate(order.createdAt)}</p>
                        </div>
                        <div className="order-total shrink-0 flex items-center gap-2 sm:gap-3">
                          <div className="text-right">
                            <p className="text-sm font-bold text-slate-900 tabular-nums dark:text-white">{formatPrice(order.totalAmount)}</p>
                            <p className={`mt-1 text-[10px] ${isRefundPending ? 'text-amber-600 font-medium' : isRefunded ? 'text-emerald-600 font-medium' : isUnpaid ? 'text-amber-600 font-medium' : 'text-slate-400'}`}>
                              {isRefundPending
                                ? 'ÄÆ¡n Ä‘Ã£ há»§y Â· Chá» hoÃ n tiá»n (12â€“24h)'
                                : isRefunded
                                  ? 'ÄÆ¡n Ä‘Ã£ há»§y Â· ÄÃ£ hoÃ n tiá»n'
                                  : isStoreRejected
                                    ? 'Cá»­a hÃ ng tá»« chá»‘i tiáº¿p nháº­n'
                                    : isCancelled
                                      ? 'ÄÆ¡n Ä‘Ã£ há»§y Â· KhÃ´ng cáº§n thanh toÃ¡n'
                                      : String(order.paymentStatus || '').toUpperCase() === 'PAID'
                                        ? 'ÄÃ£ thanh toÃ¡n thÃ nh cÃ´ng'
                                        : ['COD', 'CASH_ON_DELIVERY'].includes(String(order.paymentMethod || '').toUpperCase())
                                          ? 'Chá» thanh toÃ¡n (Tiá»n máº·t khi nháº­n)'
                                          : 'Chá» thanh toÃ¡n (PayOS)'}
                            </p>
                          </div>
                          <ChevronDown className={`w-4 h-4 text-slate-400 transition-transform ${isExpanded ? 'rotate-180' : ''}`} />
                        </div>
                      </div>
                    </button>
                    <AnimatePresence initial={false}>
                      {isExpanded && (
                        <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
                          <div className="mx-2 sm:mx-3 mb-4 rounded-xl bg-slate-50/90 border border-slate-200/80 p-4 sm:p-5 dark:bg-zinc-800/50 dark:border-zinc-700 space-y-4">
                            {isCancelled && (
                              <div className={`p-3.5 rounded-xl border text-xs space-y-1 ${isStoreRejected
                                ? 'border-rose-200 bg-rose-50/90 dark:border-rose-900/60 dark:bg-rose-950/30 text-rose-900 dark:text-rose-200'
                                : 'border-slate-200 bg-white dark:border-zinc-700 dark:bg-zinc-900 text-slate-800 dark:text-zinc-200'
                                }`}>
                                <div className="flex items-center gap-1.5 font-bold">
                                  <CircleAlert className={`w-4 h-4 shrink-0 ${isStoreRejected ? 'text-rose-600 dark:text-rose-400' : 'text-slate-500'}`} />
                                  <span>{isStoreRejected ? 'Chá»§ cá»­a hÃ ng tá»« chá»‘i tiáº¿p nháº­n Ä‘Æ¡n' : 'ÄÆ¡n hÃ ng Ä‘Ã£ Ä‘Æ°á»£c há»§y'}</span>
                                </div>
                                {rejectionReason ? (
                                  <p className="text-[11.5px] leading-relaxed">
                                    <strong className="text-rose-800 dark:text-rose-300">LÃ½ do:</strong> {rejectionReason}
                                  </p>
                                ) : (
                                  <p className="text-[11.5px] text-slate-500 dark:text-zinc-400">
                                    Cá»­a hÃ ng khÃ´ng thá»ƒ tiáº¿p nháº­n Ä‘Æ¡n hÃ ng nÃ y táº¡i thá»i Ä‘iá»ƒm hiá»‡n táº¡i.
                                  </p>
                                )}
                              </div>
                            )}
                            <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-stretch">
                              <div className="md:col-span-7 rounded-xl border border-slate-200/80 bg-white p-4 dark:border-zinc-700 dark:bg-zinc-900 flex flex-col justify-between gap-3 h-full">
                                <div className="space-y-3">
                                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-zinc-800">
                                    <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">Sáº£n pháº©m Ä‘Ã£ Ä‘áº·t</p>
                                    <span className="text-[11px] font-medium text-slate-400">{order.items.length} máº·t hÃ ng</span>
                                  </div>
                                  <div className="space-y-2.5">
                                    {order.items.map((item, itemIdx) => (
                                      <div
                                        key={item.id || (item as any).orderItemId || `${item.productId || 'item'}-${itemIdx}`}
                                        className="flex items-center justify-between gap-4 rounded-lg bg-slate-50/80 dark:bg-zinc-800/60 px-3 py-2 text-xs"
                                      >
                                        <div className="min-w-0">
                                          <p className="text-slate-800 dark:text-zinc-100 font-semibold truncate">{item.quantity}Ã— {item.productName}</p>
                                          <p className="text-[11px] text-slate-400 tabular-nums mt-0.5">
                                            ÄÆ¡n giÃ¡: {formatPrice(item.unitPrice || (item.totalPrice / Math.max(1, item.quantity)))}
                                          </p>
                                        </div>
                                        <span className="font-bold tabular-nums text-slate-900 dark:text-zinc-100 shrink-0">{formatPrice(item.totalPrice)}</span>
                                      </div>
                                    ))}
                                  </div>
                                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-zinc-400">
                                    <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 dark:bg-zinc-800 px-2.5 py-0.5 font-medium text-slate-600 dark:text-zinc-300">
                                      <ShoppingBag className="w-3 h-3 text-[#0E6BA8]" />
                                      {(order as any).storeName || (order as any).store?.name || 'Cá»­a hÃ ng Ä‘á»‘i tÃ¡c'}
                                    </span>
                                    <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 dark:bg-sky-950/40 px-2.5 py-0.5 font-semibold text-[#0E6BA8] dark:text-sky-300">
                                      {['COD', 'CASH_ON_DELIVERY'].includes(String(order.paymentMethod || '').toUpperCase()) ? 'Tiá»n máº·t (COD)' : 'PayOS QR'}
                                    </span>
                                  </div>
                                </div>
                                <div className="pt-3 border-t border-slate-100 dark:border-zinc-800 space-y-2.5">
                                  <div className="flex items-start gap-2 text-xs text-slate-500 dark:text-zinc-400">
                                    <CreditCard className="w-3.5 h-3.5 shrink-0 mt-0.5 text-slate-400" />
                                    <span>
                                      {isRefundPending
                                        ? 'Khoáº£n thanh toÃ¡n trá»±c tuyáº¿n sáº½ Ä‘Æ°á»£c hoÃ n vá» tÃ i khoáº£n sau 12â€“24 giá» lÃ m viá»‡c.'
                                        : isRefunded
                                          ? 'Há»‡ thá»‘ng Ä‘Ã£ xÃ¡c nháº­n hoÃ n tiá»n thÃ nh cÃ´ng vá» tÃ i khoáº£n.'
                                          : isCancelled
                                            ? 'ÄÆ¡n Ä‘Ã£ há»§y, khÃ´ng phÃ¡t sinh thanh toÃ¡n.'
                                            : ['COD', 'CASH_ON_DELIVERY'].includes(String(order.paymentMethod || '').toUpperCase())
                                              ? (String(order.paymentStatus || '').toUpperCase() === 'PAID' ? 'ÄÃ£ thu tiá»n máº·t khi nháº­n hÃ ng.' : 'Tiá»n máº·t khi nháº­n hÃ ng (Chá» thanh toÃ¡n).')
                                              : String(order.paymentStatus || '').toUpperCase() === 'PAID' ? 'ÄÃ£ thanh toÃ¡n thÃ nh cÃ´ng qua PayOS.' : 'Thanh toÃ¡n trá»±c tuyáº¿n PayOS (Chá» thanh toÃ¡n).'}
                                    </span>
                                  </div>
                                  <div className="flex items-center justify-between pt-2 border-t border-dashed border-slate-200 dark:border-zinc-700 text-sm font-bold text-slate-900 dark:text-white">
                                    <span>Tá»•ng thanh toÃ¡n</span>
                                    <span className="tabular-nums text-[#0E6BA8] dark:text-sky-400">{formatPrice(order.totalAmount)}</span>
                                  </div>
                                </div>
                              </div>

                              <div className="md:col-span-5 text-xs h-full">
                                <div className="h-full rounded-xl border border-slate-200/80 bg-white p-4 dark:border-zinc-700 dark:bg-zinc-900">
                                  <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400 mb-2.5">ThÃ´ng tin giao nháº­n</p>
                                  <ShippingContact order={order} />
                                </div>
                              </div>
                            </div>
                            {isRefundPending && (
                              <div className="p-3.5 rounded-xl bg-sky-50/80 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-900 flex flex-col md:flex-row md:items-center justify-between gap-3">
                                <div className="min-w-0 flex-1 text-xs text-sky-900 dark:text-sky-200">
                                  <p className="font-semibold">Tiáº¿n Ä‘á»™ hoÃ n tiá»n (REFUND_PENDING)</p>
                                  <p className="text-[11px] text-sky-700 dark:text-sky-300 mt-0.5 leading-relaxed">
                                    ÄÆ¡n Ä‘Ã£ thanh toÃ¡n trÆ°á»›c khi há»§y. Vui lÃ²ng cáº­p nháº­t tÃ i khoáº£n ngÃ¢n hÃ ng chÃ­nh chá»§ Ä‘á»ƒ há»‡ thá»‘ng chi tráº£ qua PayOS Payout.
                                  </p>
                                </div>
                                <div className="flex flex-wrap items-center gap-2 shrink-0">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      void loadOrders();
                                    }}
                                    className="inline-flex items-center gap-1 rounded-lg border border-sky-300 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#0E6BA8] hover:bg-sky-50"
                                  >
                                    <RefreshCw className="w-3 h-3" />
                                    Kiá»ƒm tra tiáº¿n Ä‘á»™
                                  </button>
                                  <Link
                                    to="/customer/profile?tab=BANK"
                                    className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0E6BA8] text-white text-xs font-semibold hover:bg-[#0B5586] transition shadow-sm"
                                  >
                                    <span>Cáº­p nháº­t tÃ i khoáº£n ngÃ¢n hÃ ng</span>
                                  </Link>
                                </div>
                              </div>
                            )}
                            {isRefunded && (
                              <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 flex items-center gap-2.5 text-xs text-emerald-900 dark:text-emerald-200">
                                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                                <div className="min-w-0 flex-1">
                                  <p className="font-semibold">ÄÃ£ hoÃ n tiá»n thÃ nh cÃ´ng vá» tÃ i khoáº£n</p>
                                  <p className="text-[11px] text-emerald-700 dark:text-emerald-300 mt-0.5">
                                    Giao dá»‹ch chi hoÃ n qua PayOS Payout Ä‘Ã£ Ä‘Æ°á»£c Ä‘á»‘i soÃ¡t hoÃ n táº¥t.
                                  </p>
                                </div>
                              </div>
                            )}
                            {(canCancel || canPayNow || canSwitchToPayos) && (
                              <div className="mt-4 pt-3 border-t border-slate-200/70 dark:border-zinc-700 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                                <p className="text-[11px] text-slate-500 dark:text-zinc-400 leading-relaxed">
                                  {isDeliveryFailed
                                    ? isPaid
                                      ? 'Giao hÃ ng chÆ°a thÃ nh cÃ´ng. Báº¡n cÃ³ thá»ƒ há»§y Ä‘Æ¡n Ä‘á»ƒ há»‡ thá»‘ng tá»± Ä‘á»™ng chuyá»ƒn sang quy trÃ¬nh hoÃ n tiá»n (REFUND_PENDING) qua PayOS Payout; náº¿u khÃ´ng giao láº¡i, há»‡ thá»‘ng sáº½ tá»± Ä‘á»™ng há»§y & kÃ­ch hoáº¡t hoÃ n tiá»n sau 24 giá».'
                                      : 'Giao hÃ ng chÆ°a thÃ nh cÃ´ng. Báº¡n cÃ³ thá»ƒ tá»± há»§y Ä‘Æ¡n nÃ y náº¿u khÃ´ng muá»‘n chá» cá»­a hÃ ng giao láº¡i.'
                                    : canPayNow
                                      ? canCancel
                                        ? 'ÄÆ¡n hÃ ng chÆ°a hoÃ n táº¥t thanh toÃ¡n PayOS. Báº¡n cÃ³ thá»ƒ quÃ©t QR thanh toÃ¡n ngay, Ä‘á»•i sang Tiá»n máº·t (COD) hoáº·c há»§y Ä‘Æ¡n hÃ ng.'
                                        : 'ÄÆ¡n hÃ ng chÆ°a thanh toÃ¡n PayOS. Báº¡n cÃ³ thá»ƒ thanh toÃ¡n ngay qua QR hoáº·c Ä‘á»•i sang Tiá»n máº·t (COD) khi nháº­n hÃ ng.'
                                      : canSwitchToPayos
                                        ? 'ÄÆ¡n Ä‘ang chá»n Tiá»n máº·t (COD). Báº¡n cÃ³ thá»ƒ thanh toÃ¡n trÆ°á»›c qua PayOS / QR báº¥t ká»³ lÃºc nÃ o trÆ°á»›c khi nháº­n hÃ ng.'
                                        : currentStatus === 'CONFIRMED'
                                          ? 'ÄÆ¡n hÃ ng Ä‘Ã£ Ä‘Æ°á»£c tiáº¿p nháº­n. Báº¡n váº«n cÃ³ thá»ƒ há»§y Ä‘Æ¡n trÆ°á»›c khi cá»­a hÃ ng báº¯t Ä‘áº§u Ä‘Ã³ng gÃ³i.'
                                          : 'ÄÆ¡n hÃ ng Ä‘ang chá» xá»­ lÃ½, báº¡n váº«n cÃ³ thá»ƒ há»§y Ä‘Æ¡n náº¿u muá»‘n thay Ä‘á»•i.'}
                                </p>
                                <div className="order-actions flex flex-wrap items-center gap-2 self-end sm:self-auto">
                                  {canSwitchToPayos && (
                                    <button
                                      type="button"
                                      disabled={isCreatingPayosLink === String(order.id || (order as any).orderId)}
                                      onClick={async (event) => {
                                        event.stopPropagation();
                                        const oId = String(order.id || (order as any).orderId);
                                        const oCode = order.orderNumber || (order as any).orderCode || oId;
                                        const oAmount = Number(order.totalAmount || 0);
                                        setIsCreatingPayosLink(oId);
                                        try {
                                          toast.info('Äang chuyá»ƒn sang PayOS vÃ  táº¡o mÃ£ quÃ©t QR...');
                                          await paymentsService.selectOrderPaymentMethod(oId, 'PAYOS');
                                          const res = await api.post('/payments/payos/create-link', {
                                            orderId: oId,
                                          });
                                          const data = res.data?.data || res.data;
                                          const checkoutUrl = data?.checkoutUrl;
                                          const qrCode = data?.qrCode;
                                          const paymentLinkId = data?.paymentLinkId;
                                          await loadOrders();
                                          if (checkoutUrl || qrCode) {
                                            setPayosModalData({
                                              orderId: oId,
                                              orderNumber: String(data.orderCode || oCode),
                                              amount: Number(data.amount || oAmount),
                                              qrCode,
                                              checkoutUrl,
                                              paymentLinkId,
                                            });
                                          } else {
                                            toast.error('KhÃ´ng tÃ¬m tháº¥y liÃªn káº¿t thanh toÃ¡n PayOS.');
                                          }
                                        } catch (err: any) {
                                          toast.error(err.response?.data?.message || 'KhÃ´ng thá»ƒ chuyá»ƒn sang thanh toÃ¡n PayOS lÃºc nÃ y.');
                                        } finally {
                                          setIsCreatingPayosLink(null);
                                        }
                                      }}
                                      className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0E6BA8] px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-[#0B5586] disabled:opacity-60"
                                    >
                                      {isCreatingPayosLink === String(order.id || (order as any).orderId) ? (
                                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                                      ) : (
                                        <CreditCard className="w-3.5 h-3.5" />
                                      )}
                                      Thanh toÃ¡n trÆ°á»›c qua PayOS / QR
                                    </button>
                                  )}
                                  {canPayNow && (
                                    <>
                                      <button
                                        type="button"
                                        disabled={isCreatingPayosLink === String(order.id || (order as any).orderId)}
                                        onClick={async (event) => {
                                          event.stopPropagation();
                                          const oId = String(order.id || (order as any).orderId);
                                          const oCode = order.orderNumber || (order as any).orderCode || oId;
                                          const oAmount = Number(order.totalAmount || 0);
                                          setIsCreatingPayosLink(oId);
                                          try {
                                            toast.info('Äang táº¡o mÃ£ quÃ©t QR PayOS...');
                                            const res = await api.post('/payments/payos/create-link', {
                                              orderId: oId,
                                            });
                                            let data = res.data?.data || res.data;
                                            let payosAmount = Number(data?.amount);
                                            let qrCode = typeof data?.qrCode === 'string' ? data.qrCode.trim() : '';
                                            let checkoutUrl = typeof data?.checkoutUrl === 'string' ? data.checkoutUrl.trim() : '';
                                            let paymentLinkId = data?.paymentLinkId;

                                            // 1. Thá»­ láº¥y tá»« chi tiáº¿t payment-request náº¿u thiáº¿u qrCode
                                            if (!qrCode && paymentLinkId) {
                                              try {
                                                const detailsResponse = await api.get(`/payments/payos/payment-requests/${encodeURIComponent(String(paymentLinkId))}`);
                                                const details = detailsResponse.data?.data?.data || detailsResponse.data?.data || detailsResponse.data;
                                                const detailsAmount = Number(details?.amount);
                                                if (Number.isFinite(detailsAmount)) payosAmount = detailsAmount;
                                                if (typeof details?.qrCode === 'string') qrCode = details.qrCode.trim();
                                              } catch {
                                                // Bá» qua lá»—i lookup Ä‘á»ƒ tiáº¿p tá»¥c cÃ¡c bÆ°á»›c khÃ´i phá»¥c QR
                                              }
                                            }

                                            // 2. Thá»­ khÃ´i phá»¥c tá»« cache localStorage theo paymentLinkId (Ä‘áº£m báº£o Ä‘Ãºng sá»‘ tiá»n Ä‘Æ¡n hÃ ng)
                                            if (!qrCode && paymentLinkId) {
                                              try {
                                                const rawCached = localStorage.getItem(`sob_payos_qr:${paymentLinkId}`);
                                                if (rawCached) {
                                                  const cached = JSON.parse(rawCached);
                                                  if (typeof cached?.qrCode === 'string' && cached.qrCode.trim() && Number(cached.amount) === oAmount) {
                                                    qrCode = cached.qrCode.trim();
                                                  }
                                                }
                                              } catch {
                                                // Bá» qua lá»—i Ä‘á»c cache
                                              }
                                            }

                                            // 3. Náº¿u váº«n chÆ°a cÃ³ qrCode vÃ  Ä‘Æ¡n Ä‘ang á»Ÿ tráº¡ng thÃ¡i PENDING:
                                            // Há»§y link PENDING cÅ© chÆ°a cÃ³ QR qua selectOrderPaymentMethod('PAYOS') vÃ  táº¡o láº¡i link má»›i cÃ³ Ä‘áº§y Ä‘á»§ mÃ£ QR
                                            if (!qrCode && currentStatus === 'PENDING') {
                                              try {
                                                await paymentsService.selectOrderPaymentMethod(oId, 'PAYOS');
                                                const freshRes = await api.post('/payments/payos/create-link', {
                                                  orderId: oId,
                                                });
                                                const freshData = freshRes.data?.data || freshRes.data;
                                                if (freshData) {
                                                  data = freshData;
                                                  payosAmount = Number(freshData?.amount);
                                                  qrCode = typeof freshData?.qrCode === 'string' ? freshData.qrCode.trim() : '';
                                                  checkoutUrl = typeof freshData?.checkoutUrl === 'string' ? freshData.checkoutUrl.trim() : checkoutUrl;
                                                  paymentLinkId = freshData?.paymentLinkId || paymentLinkId;
                                                }
                                              } catch {
                                                // Náº¿u khÃ´ng reset Ä‘Æ°á»£c link, tiáº¿p tá»¥c vá»›i checkoutUrl náº¿u cÃ³
                                              }
                                            }

                                            if (!Number.isSafeInteger(oAmount) || oAmount <= 0 || payosAmount !== oAmount) {
                                              throw new Error(`Sá»‘ tiá»n PayOS (${Number.isFinite(payosAmount) ? payosAmount.toLocaleString('vi-VN') : 'khÃ´ng xÃ¡c Ä‘á»‹nh'} â‚«) khÃ´ng khá»›p tá»•ng tiá»n Ä‘Æ¡n hÃ ng (${oAmount.toLocaleString('vi-VN')} â‚«).`);
                                            }
                                            if (!qrCode && !checkoutUrl) {
                                              throw new Error('PayOS chÆ°a tráº£ vá» mÃ£ QR hoáº·c liÃªn káº¿t thanh toÃ¡n.');
                                            }
                                            setPayosModalData({
                                              orderId: oId,
                                              orderNumber: String(data?.orderCode || oCode),
                                              amount: payosAmount,
                                              qrCode: qrCode || undefined,
                                              checkoutUrl: checkoutUrl || undefined,
                                              paymentLinkId,
                                            });
                                          } catch (err: any) {
                                            toast.error(err.response?.data?.message || err.message || 'KhÃ´ng thá»ƒ táº¡o liÃªn káº¿t thanh toÃ¡n PayOS.');
                                          } finally {
                                            setIsCreatingPayosLink(null);
                                          }
                                        }}
                                        className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0E6BA8] px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-[#0B5586] disabled:opacity-60"
                                      >
                                        {isCreatingPayosLink === String(order.id || (order as any).orderId) ? (
                                          <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                                        ) : (
                                          <CreditCard className="w-3.5 h-3.5" />
                                        )}
                                        Thanh toÃ¡n láº¡i
                                      </button>
                                      <button
                                        type="button"
                                        disabled={isSwitchingCod === (order.id || (order as any).orderId)}
                                        onClick={async (event) => {
                                          event.stopPropagation();
                                          const oId = String(order.id || (order as any).orderId);
                                          const oCode = order.orderNumber || oId;
                                          setIsSwitchingCod(oId);
                                          try {
                                            await paymentsService.selectOrderPaymentMethod(oId, 'COD');
                                            toast.success(`ÄÃ£ chuyá»ƒn Ä‘Æ¡n hÃ ng #${oCode} sang thanh toÃ¡n Tiá»n máº·t (COD)! Cá»­a hÃ ng sáº½ tiáº¿p tá»¥c xá»­ lÃ½ Ä‘Æ¡n hÃ ng.`);
                                            await loadOrders();
                                          } catch (err: any) {
                                            toast.error(err.response?.data?.message || 'KhÃ´ng thá»ƒ Ä‘á»•i sang tiá»n máº·t lÃºc nÃ y.');
                                          } finally {
                                            setIsSwitchingCod(null);
                                          }
                                        }}
                                        className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:border-[#0E6BA8] hover:bg-sky-50 hover:text-[#0E6BA8] disabled:opacity-60 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
                                      >
                                        {isSwitchingCod === (order.id || (order as any).orderId) ? (
                                          <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                                        ) : (
                                          <Banknote className="w-3.5 h-3.5" />
                                        )}
                                        Äá»•i sang Tiá»n máº·t (COD)
                                      </button>
                                    </>
                                  )}
                                  {canCancel && (
                                    <button
                                      type="button"
                                      onClick={(event) => {
                                        event.stopPropagation();
                                        setOrderToCancel(order);
                                      }}
                                      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-rose-200 bg-white px-3 py-2 text-xs font-semibold text-rose-600 transition hover:bg-rose-50 hover:border-rose-300 dark:bg-zinc-900 dark:border-rose-900/70 dark:text-rose-400 dark:hover:bg-rose-950/30"
                                    >
                                      <CircleAlert className="w-3.5 h-3.5" />
                                      Há»§y Ä‘Æ¡n hÃ ng
                                    </button>
                                  )}
                                </div>
                              </div>
                            )}
                            {['PREPARING', 'READY_FOR_DELIVERY', 'SHIPPING'].includes(currentStatus) && (
                              <div className="mt-4 pt-3 border-t border-slate-200/70 dark:border-zinc-700 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs">
                                <span className="text-blue-600 dark:text-blue-400 font-medium flex items-center gap-1.5">
                                  <CheckCircle2 className="w-4 h-4 shrink-0 text-blue-500" />
                                  {currentStatus === 'PREPARING'
                                    ? 'ÄÆ¡n hÃ ng Ä‘ang Ä‘Æ°á»£c Ä‘Ã³ng gÃ³i chuáº©n bá»‹ giao.'
                                    : currentStatus === 'READY_FOR_DELIVERY'
                                      ? 'ÄÆ¡n hÃ ng Ä‘Ã£ sáºµn sÃ ng chá» tÃ i xáº¿ nháº­n giao.'
                                      : 'ÄÆ¡n hÃ ng Ä‘ang trÃªn Ä‘Æ°á»ng giao Ä‘áº¿n báº¡n.'}
                                </span>
                                <span className="text-[11px] text-slate-400 dark:text-zinc-500">
                                  Äá»ƒ há»§y hoáº·c Ä‘á»•i Ä‘á»‹a chá»‰, vui lÃ²ng liÃªn há»‡ trá»±c tiáº¿p cá»­a hÃ ng.
                                </span>
                              </div>
                            )}
                            {['COMPLETED', 'DELIVERED'].includes(currentStatus) && (
                              <div className="mt-4 pt-3 border-t border-slate-200/70 dark:border-zinc-700 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs">
                                <span className="text-emerald-600 dark:text-emerald-400 font-medium flex items-center gap-1.5">
                                  <PackageCheck className="w-4 h-4 shrink-0 text-emerald-500" />
                                  ÄÆ¡n hÃ ng Ä‘Ã£ Ä‘Æ°á»£c giao thÃ nh cÃ´ng.
                                </span>
                                <div className="flex flex-wrap items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={(event) => {
                                      event.stopPropagation();
                                      void handleOpenReorder(order);
                                    }}
                                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#0E6BA8]/30 bg-[#0E6BA8]/5 px-3 py-1.5 text-xs font-semibold text-[#0E6BA8] transition hover:bg-[#0E6BA8]/10 cursor-pointer"
                                  >
                                    <RotateCcw className="w-3.5 h-3.5" />
                                    Äáº·t láº¡i Ä‘Æ¡n nÃ y
                                  </button>
                                  <button
                                    type="button"
                                    onClick={async (event) => {
                                      event.stopPropagation();
                                      await handleOpenCustomerPod(order);
                                    }}
                                    className="inline-flex items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-800 transition hover:bg-sky-100 hover:border-sky-300 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-300 cursor-pointer"
                                  >
                                    <Camera className="w-3.5 h-3.5" />
                                    Xem áº£nh báº±ng chá»©ng giao hÃ ng (POD)
                                  </button>
                                </div>
                              </div>
                            )}
                            {['CANCELLED', 'REJECTED'].includes(currentStatus) && (
                              <div className="mt-4 pt-3 border-t border-slate-200/70 dark:border-zinc-700 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs">
                                <span className="text-slate-500 dark:text-zinc-400">
                                  Muá»‘n Ä‘áº·t láº¡i cÃ¡c máº·t hÃ ng nÃ y theo giÃ¡ vÃ  tá»“n kho má»›i nháº¥t?
                                </span>
                                <button
                                  type="button"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    void handleOpenReorder(order);
                                  }}
                                  className="inline-flex items-center gap-1.5 self-start sm:self-auto rounded-lg border border-[#0E6BA8]/30 bg-[#0E6BA8]/5 px-3 py-1.5 text-xs font-semibold text-[#0E6BA8] transition hover:bg-[#0E6BA8]/10 cursor-pointer"
                                >
                                  <RotateCcw className="w-3.5 h-3.5" />
                                  Äáº·t láº¡i Ä‘Æ¡n nÃ y
                                </button>
                              </div>
                            )}
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </motion.article>
                );
              })}
            </div>
          )}
          {!isLoading && !error && filteredOrders.length > 0 && totalPages > 1 && (
            <nav aria-label="PhÃ¢n trang Ä‘Æ¡n hÃ ng" className="mt-4 flex flex-wrap items-center justify-center gap-1 border-t border-slate-100 pt-4 dark:border-zinc-800 sm:justify-end">
              <button
                type="button"
                onClick={() => setCurrentPage((page) => Math.max(1, page - 1))}
                disabled={currentPage === 1}
                className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 disabled:cursor-not-allowed disabled:opacity-40 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
              >
                <ChevronLeft className="w-4 h-4" />
                <span>TrÆ°á»›c</span>
              </button>
              {pageItems.map((item, index) => item === 'ellipsis' ? (
                <span key={`ellipsis-${index}`} className="grid min-h-9 w-8 place-items-center text-xs text-slate-400">â€¦</span>
              ) : (
                <button
                  type="button"
                  key={item}
                  onClick={() => setCurrentPage(item)}
                  aria-current={currentPage === item ? 'page' : undefined}
                  className={`min-h-9 min-w-9 rounded-lg px-2 text-xs font-semibold transition ${currentPage === item ? 'bg-[#0E6BA8] text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100 dark:text-zinc-300 dark:hover:bg-zinc-800'}`}
                >
                  {item}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setCurrentPage((page) => Math.min(totalPages, page + 1))}
                disabled={currentPage === totalPages}
                className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 disabled:cursor-not-allowed disabled:opacity-40 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
              >
                <span>Sau</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </nav>
          )}
        </div>
      </section>

      <AnimatePresence>
        {orderToCancel && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/45 backdrop-blur-sm responsive-modal overflow-y-auto"
            onMouseDown={() => !isCancelling && setOrderToCancel(null)}
          >
            <motion.div
              initial={{ opacity: 0, y: 12, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 12, scale: 0.97 }}
              transition={{ type: 'spring', stiffness: 360, damping: 27 }}
              onMouseDown={(event) => event.stopPropagation()}
              role="dialog"
              aria-modal="true"
              aria-labelledby="cancel-order-title"
              className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-zinc-700 dark:bg-zinc-900"
            >
              <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center dark:bg-rose-950/35 dark:text-rose-400"><CircleAlert className="w-5 h-5" /></div>
              <h2 id="cancel-order-title" className="mt-4 text-lg font-bold tracking-tight text-slate-900 dark:text-white">Há»§y Ä‘Æ¡n hÃ ng?</h2>
              <p className="mt-2 text-sm leading-6 text-slate-500 dark:text-zinc-400">
                Báº¡n sáº¯p há»§y Ä‘Æ¡n <span className="font-semibold text-slate-700 dark:text-zinc-200">#{orderToCancel.orderNumber}</span>.
                {String(orderToCancel.paymentStatus || '').toUpperCase() === 'PAID'
                  ? ' Khoáº£n tiá»n Ä‘Ã£ thanh toÃ¡n qua PayOS sáº½ tá»± Ä‘á»™ng chuyá»ƒn sang quy trÃ¬nh hoÃ n tiá»n (REFUND_PENDING) vÃ  lÃªn danh sÃ¡ch chi tráº£ PayOS Payout cho Admin giáº£i ngÃ¢n vá» tÃ i khoáº£n ngÃ¢n hÃ ng cá»§a báº¡n.'
                  : ' Thao tÃ¡c nÃ y khÃ´ng thá»ƒ hoÃ n tÃ¡c.'}
              </p>
              <div className="mt-5 flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
                <button type="button" disabled={isCancelling} onClick={() => setOrderToCancel(null)} className="px-3.5 py-2 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-50 dark:text-zinc-300 dark:hover:bg-zinc-800">Giá»¯ láº¡i Ä‘Æ¡n</button>
                <button type="button" disabled={isCancelling} onClick={confirmCancellation} className="inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-lg bg-rose-600 text-xs font-semibold text-white shadow-sm transition hover:bg-rose-700 disabled:opacity-60">
                  {isCancelling && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                  XÃ¡c nháº­n há»§y Ä‘Æ¡n
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showPodModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/45 backdrop-blur-sm responsive-modal overflow-y-auto"
            onMouseDown={() => setShowPodModal(false)}
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="relative w-full max-w-lg rounded-2xl bg-white p-5 shadow-2xl dark:bg-zinc-900 border border-slate-100 dark:border-zinc-800"
              onMouseDown={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b border-slate-100 dark:border-zinc-800 pb-3">
                <div className="flex items-center gap-2">
                  <Camera className="w-5 h-5 text-[#0E6BA8] dark:text-sky-400" />
                  <h3 className="text-base font-bold text-slate-900 dark:text-zinc-100">
                    áº¢nh Báº±ng Chá»©ng Giao HÃ ng (POD)
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowPodModal(false)}
                  className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-zinc-800 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="mt-4">
                {podLoading ? (
                  <div className="flex flex-col items-center justify-center py-12 text-slate-500">
                    <RefreshCw className="w-8 h-8 text-[#0E6BA8] animate-spin mb-3" />
                    <p className="text-sm">Äang táº£i áº£nh báº±ng chá»©ng an toÃ n...</p>
                  </div>
                ) : podData?.viewUrl ? (
                  <div className="space-y-4">
                    <div className="relative overflow-hidden rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-950 flex items-center justify-center max-h-[380px]">
                      <img
                        src={podData.viewUrl}
                        alt={`áº¢nh giao hÃ ng Ä‘Æ¡n #${podData.orderNumber || podData.orderId}`}
                        className="w-full h-full object-contain max-h-[380px]"
                      />
                      <span className="absolute top-2 right-2 rounded bg-black/60 px-2 py-0.5 text-[10px] font-medium text-emerald-400 backdrop-blur-sm">
                        Báº£o máº­t PII Â· Link 15 phÃºt
                      </span>
                    </div>

                    <div className="rounded-xl bg-slate-50 dark:bg-zinc-800/60 p-3 space-y-1.5 text-xs text-slate-600 dark:text-zinc-300">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-slate-700 dark:text-zinc-200">MÃ£ Ä‘Æ¡n:</span>
                        <span>#{podData.orderNumber || podData.orderId}</span>
                      </div>
                      {podData.deliveredAt && (
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-slate-700 dark:text-zinc-200">Thá»i gian giao:</span>
                          <span>{formatDate(podData.deliveredAt)}</span>
                        </div>
                      )}
                      {podData.orderNote && (
                        <div className="pt-1 border-t border-slate-200/50 dark:border-zinc-700">
                          <span className="font-semibold text-slate-700 dark:text-zinc-200">Ghi chÃº giao hÃ ng:</span>
                          <p className="mt-0.5 text-slate-500 whitespace-pre-wrap">{podData.orderNote}</p>
                        </div>
                      )}
                    </div>
                  </div>
                ) : null}
              </div>

              <div className="mt-5 flex justify-end">
                <button
                  type="button"
                  onClick={() => setShowPodModal(false)}
                  className="rounded-lg bg-slate-100 dark:bg-zinc-800 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-zinc-300 hover:bg-slate-200 dark:hover:bg-zinc-700 transition-colors cursor-pointer"
                >
                  ÄÃ³ng
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {reorderOrder && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center overflow-y-auto p-4">
          <div
            onClick={() => !reorderSubmitting && setReorderOrder(null)}
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm"
          />
          <div className="relative z-10 my-auto max-h-[90dvh] overflow-y-auto w-full max-w-lg rounded-2xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-zinc-800 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  XÃ¡c nháº­n Ä‘áº·t láº¡i Ä‘Æ¡n #{reorderOrder.orderNumber}
                </h3>
                <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                  Kiá»ƒm tra giÃ¡ bÃ¡n & tá»“n kho má»›i nháº¥t trÆ°á»›c khi táº¡o Ä‘Æ¡n má»›i.
                </p>
              </div>
              <button
                type="button"
                disabled={reorderSubmitting}
                onClick={() => setReorderOrder(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-zinc-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {reorderLoading ? (
              <p className="py-6 text-center text-xs text-slate-500">Äang kiá»ƒm tra giÃ¡ vÃ  tá»“n kho má»›i nháº¥t...</p>
            ) : (
              <>
                <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 dark:divide-zinc-800 rounded-xl border border-slate-200 dark:border-zinc-800">
                  {reorderLines.map((line, idx) => (
                    <div key={idx} className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs">
                      <div className="min-w-0">
                        <p className={`font-semibold truncate ${line.inStock ? 'text-slate-900 dark:text-white' : 'text-slate-400 line-through'}`}>
                          {line.quantity}Ã— {line.productName}
                        </p>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          {line.currentPrice !== line.oldUnitPrice ? (
                            <>
                              GiÃ¡ cÅ©: <span className="line-through">{formatPrice(line.oldUnitPrice)}</span> â†’ Má»›i:{' '}
                              <span className="font-semibold text-[#0E6BA8]">{formatPrice(line.currentPrice)}</span>
                            </>
                          ) : (
                            <span>ÄÆ¡n giÃ¡: {formatPrice(line.currentPrice)}</span>
                          )}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        {line.inStock ? (
                          <span className="font-bold text-slate-900 dark:text-white tabular-nums">
                            {formatPrice(line.currentPrice * line.quantity)}
                          </span>
                        ) : (
                          <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-600">
                            Háº¿t hÃ ng / Ngá»«ng bÃ¡n
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="space-y-2 text-xs">
                  <label className="block font-semibold text-slate-700 dark:text-zinc-200">PhÆ°Æ¡ng thá»©c thanh toÃ¡n</label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setReorderPaymentMethod('CASH_ON_DELIVERY')}
                      className={`rounded-xl border px-3 py-2 text-left font-semibold transition ${reorderPaymentMethod === 'CASH_ON_DELIVERY'
                        ? 'border-[#0E6BA8] bg-[#0E6BA8]/5 text-[#0E6BA8]'
                        : 'border-slate-200 text-slate-600'
                        }`}
                    >
                      Tiá»n máº·t (COD)
                    </button>
                    <button
                      type="button"
                      onClick={() => setReorderPaymentMethod('PAYOS')}
                      className={`rounded-xl border px-3 py-2 text-left font-semibold transition ${reorderPaymentMethod === 'PAYOS'
                        ? 'border-[#0E6BA8] bg-[#0E6BA8]/5 text-[#0E6BA8]'
                        : 'border-slate-200 text-slate-600'
                        }`}
                    >
                      Chuyá»ƒn khoáº£n PayOS
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between border-t border-slate-100 dark:border-zinc-800 pt-3 text-sm font-bold text-slate-900 dark:text-white">
                  <span>Tá»•ng Æ°á»›c tÃ­nh má»›i</span>
                  <span className="text-[#0E6BA8] tabular-nums">
                    {formatPrice(
                      reorderLines
                        .filter((l) => l.inStock)
                        .reduce((sum, l) => sum + l.currentPrice * l.quantity, 0)
                    )}
                  </span>
                </div>
              </>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={reorderSubmitting}
                onClick={() => setReorderOrder(null)}
                className="rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Há»§y
              </button>
              <button
                type="button"
                disabled={reorderLoading || reorderSubmitting || reorderLines.every((l) => !l.inStock)}
                onClick={() => void handleConfirmReorder()}
                className="rounded-lg bg-[#0E6BA8] hover:bg-[#0B5586] px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
              >
                {reorderSubmitting ? 'Äang táº¡o Ä‘Æ¡n...' : 'XÃ¡c nháº­n Ä‘áº·t láº¡i'}
              </button>
            </div>
          </div>
        </div>
      )}

      {payosModalData && (
        <PayOSOrderQrModal
          isOpen={!!payosModalData}
          orderId={payosModalData.orderId}
          orderNumber={payosModalData.orderNumber}
          amount={payosModalData.amount}
          qrCode={payosModalData.qrCode}
          checkoutUrl={payosModalData.checkoutUrl}
          paymentLinkId={payosModalData.paymentLinkId}
          onClose={() => setPayosModalData(null)}
          onSuccess={() => {
            const paidOrderId = payosModalData.orderId;
            setOrders((current) =>
              current.map((ord) => {
                const oId = String(ord.id || (ord as any).orderId);
                return oId === String(paidOrderId)
                  ? {
                    ...ord,
                    paymentStatus: 'PAID',
                    status: ord.status === 'PENDING' ? 'CONFIRMED' : ord.status,
                    orderStatus: ord.orderStatus === 'PENDING' ? 'CONFIRMED' : ord.orderStatus,
                  }
                  : ord;
              })
            );
            toast.success('Thanh toÃ¡n PayOS thÃ nh cÃ´ng!');
            loadOrders();
          }}
          onCancelled={(cancelledId) => {
            setOrders((current) =>
              current.map((ord) => {
                const oId = String(ord.id || (ord as any).orderId);
                return oId === String(cancelledId)
                  ? { ...ord, status: 'CANCELLED', orderStatus: 'CANCELLED' }
                  : ord;
              })
            );
            setExpandedOrder(null);
            loadOrders();
          }}
        />
      )}
    </main>
  );
};
