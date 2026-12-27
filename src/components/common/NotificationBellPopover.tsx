// @refresh reset
// Reset this development-only refresh boundary when its hook layout changes.
import React, { useState, useEffect, useRef, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Bell,
  ShoppingBag,
  XCircle,
  Inbox,
  Cpu,
  Store,
  Wallet,
  Truck,
  CheckCircle2,
  AlertCircle,
  WifiOff,
} from 'lucide-react';
import { api } from '../../services/api';
import { evaluateDeviceInactivity } from '../../services/device-runtime';
import { getSocket, subscribeToStore, subscribeToCustomer } from '../../services/socket';
import { useAuth } from '../../context/AuthContext';
import { useSound } from '../../context/OrderSoundContext';
import { toast } from '../../context/ToastContext';
import { useNavigate } from 'react-router-dom';
import { normalizeOrder, normalizeOrderEvent, ORDER_EVENT, orderEventKey } from '../../services/order-events';
import { useOrderSync } from '../../hooks/useOrderSync';
import { getUserStoreId } from '../../services/order-reconciliation';
import { getOrderItemsSummary, getOrderNotificationMessage, ORDER_NOTIFICATION_DURATION } from '../../services/order-notifications';
import { subscribeRentalChannelEvents } from '../../services/rental-notifications';
import { RENTAL_STORE_EVENTS, rentalEventMessage } from '../../services/rental-store-sync';
import { notificationsService } from '../../services/notifications.service';

export interface AppNotification {
  id: string;
  dbNotificationId?: string;
  type:
  | 'ORDER_CREATED'
  | 'ORDER_CANCELLED'
  | 'ORDER_STATUS_CHANGED'
  | 'ORDER_DELIVERED'
  | 'ORDER_PAYMENT_CONFIRMED'
  | 'ORDER_REFUNDED'
  | 'ORDER_REFUND_REQUIRED'
  | 'RENTAL_BUTTON_ORDER'
  | 'RENTAL_PAYMENT_CONFIRMED'
  | 'RENTAL_CASH_COLLECTED'
  | 'RENTAL_HANDOVER_COMPLETED'
  | 'RENTAL_ACTIVATED'
  | 'RENTAL_EXTENDED'
  | 'RENTAL_CANCELLED'
  | 'RENTAL_REFUND_PENDING'
  | 'RENTAL_REFUNDED'
  | 'RENTAL_EXPIRING_SOON'
  | 'RENTAL_OVERDUE'
  | 'SYSTEM'
  | 'DEVICES_ALLOCATED'
  | 'DEVICE_ASSIGNED'
  | 'STORE_PENDING'
  | 'WITHDRAWAL_PENDING'
  | 'ORDER_REJECTED_STORE_INACTIVE'
  | 'DEPOSIT_REFUND_COMPLETED'
  | 'STORE_MISSED_IOT_ORDER'
  | 'STORE_SUBSCRIPTION_EXPIRED'
  | 'DELIVERY_INELIGIBLE'
  | 'RENTAL_EXPIRED'
  | 'RENTAL_RETURN_REQUESTED'
  | 'DEPOSIT_REFUND_APPROVED'
  | 'DEVICE_OFFLINE'
  | 'DEVICE_INACTIVE'
  | 'LOW_BATTERY'
  | 'DEVICE_FAULT_ALERT'
  | 'ORDER_CREATION_FAILED';
  roleScope: 'CUSTOMER' | 'STORE' | 'ADMIN';
  title: string;
  deviceId?: string;
  orderNumber?: string;
  orderId?: string;
  productName?: string;
  itemsSummary?: string;
  quantity?: number;
  totalAmount?: number;
  reason?: string;
  customerName?: string;
  customerPhone?: string;
  deliveryAddress?: string;
  storeName?: string;
  storeId?: string;
  status?: string;
  isRead: boolean;
  timestamp: string; // ISO string
}

function getNotificationStorageKey(user: any): string {
  if (!user) return 'sob_notifs_guest';
  const role = user.role || 'GUEST';
  const uid = user.id || user.userId || 'anon';
  return `sob_notifs_${uid}_${role}`;
}

function formatRelativeTime(isoString: string): string {
  try {
    const diffMs = Date.now() - new Date(isoString).getTime();
    const diffSec = Math.floor(diffMs / 1000);
    const diffMin = Math.floor(diffSec / 60);
    const diffHour = Math.floor(diffMin / 60);
    const diffDay = Math.floor(diffHour / 24);

    if (diffSec < 45) return 'Vừa xong';
    if (diffMin < 60) return `${diffMin} phút trước`;
    if (diffHour < 24) return `${diffHour} giờ trước`;
    if (diffDay === 1) return 'Hôm qua';
    if (diffDay < 7) return `${diffDay} ngày trước`;
    return new Date(isoString).toLocaleDateString('vi-VN', {
      day: '2-digit',
      month: '2-digit',
    });
  } catch {
    return 'Vừa xong';
  }
}

export const NotificationBellPopover: React.FC = () => {
  const { user, token, isLoading } = useAuth();
  const { playOrderChime, playCancelChime, announceStoreOrder } = useSound();
  useOrderSync();
  const navigate = useNavigate();

  const [isOpen, setIsOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<string>('ALL');

  const isAdmin = Boolean(user && ['SUPER_ADMIN', 'SYSTEM_ADMIN', 'ADMIN'].includes(user.role));
  const isStore = Boolean(user && user.role === 'STORE_OWNER');
  const isCustomer = Boolean(user && user.role === 'CUSTOMER');
  const storeId = getUserStoreId(user);

  const storageKey = useMemo(() => getNotificationStorageKey(user), [user]);

  const [notifications, setNotifications] = useState<AppNotification[]>(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved) return JSON.parse(saved);
    } catch { }
    return [];
  });
  const [notificationOwner, setNotificationOwner] = useState(storageKey);

  const containerRef = useRef<HTMLDivElement>(null);
  const seenOrderEvents = useRef(new Set<string>());
  const [urgentPopup, setUrgentPopup] = useState<AppNotification | null>(null);
  const shownPopupIds = useRef(new Set<string>());
  const triggerUrgentPopup = (notif: AppNotification) => {
    if (shownPopupIds.current.has(notif.id)) return;
    shownPopupIds.current.add(notif.id);
    setUrgentPopup(notif);
  };
  const acceptOrderEvent = (type: string, payload: any) => {
    const key = orderEventKey(type, payload);
    if (seenOrderEvents.current.has(key)) return false;
    seenOrderEvents.current.add(key);
    return true;
  };

  // When user account or role changes, reload strictly that user's notifications
  useEffect(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      const rows = saved ? JSON.parse(saved) : [];
      setNotifications(rows);
      setNotificationOwner(storageKey);
      seenOrderEvents.current = new Set(rows.map((row: AppNotification) => row.id));
    } catch {
      setNotifications([]);
      setNotificationOwner(storageKey);
      seenOrderEvents.current.clear();
    }
    setActiveTab('ALL');
  }, [storageKey]);

  // Sync to user-scoped localStorage
  useEffect(() => {
    try {
      if (notificationOwner !== storageKey) return;
      localStorage.setItem(storageKey, JSON.stringify(notifications.slice(0, 50)));
    } catch { }
  }, [notifications, storageKey, notificationOwner]);

  // Click outside to close
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        isOpen &&
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isOpen]);

  const lastFetchedMapRef = useRef<Map<string, number>>(new Map());
  const inFlightKeyRef = useRef<string | null>(null);

  // Identity-scoped historical notifications fetcher with per-source 60s cooldown
  useEffect(() => {
    if (!user || !token || isLoading) return;

    const identityKey = getNotificationStorageKey(user);
    const isSourceEligible = (source: string) => {
      const last = lastFetchedMapRef.current.get(`${identityKey}:${source}`) || 0;
      return Date.now() - last >= 60000;
    };

    let isMounted = true;
    inFlightKeyRef.current = identityKey;

    const fetchRoleNotifications = async () => {
      try {
        const realNotifs: AppNotification[] = [];
        let inspectedDevices = false;
        const activeDeviceAlertIds = new Set<string>();

        const appendDeviceHealthNotifs = (devicesData: any[], scope: 'STORE' | 'CUSTOMER') => {
          inspectedDevices = true;
          if (!Array.isArray(devicesData) || devicesData.length === 0) return;
          const now = Date.now();
          let pushedCount = 0;
          for (const d of devicesData) {
            if (!d?.deviceId) continue;
            const health = evaluateDeviceInactivity(d, now);
            if (!health.eligible) continue;
            const labelName = d.customName || d.buttonName || d.deviceId;

            if ((health.staleHeartbeat || health.prolongedInactive) && pushedCount < 6) {
              const id = `notif_dev_inactive_${d.deviceId}`;
              activeDeviceAlertIds.add(id);
              pushedCount++;
              realNotifs.push({
                id,
                type: health.staleHeartbeat ? 'DEVICE_OFFLINE' : 'DEVICE_INACTIVE',
                roleScope: scope,
                deviceId: d.deviceId,
                title: health.staleHeartbeat
                  ? `Mất tín hiệu nút: ${labelName}`
                  : `Nút không hoạt động: ${labelName}`,
                itemsSummary: `${health.summary || 'Chưa có tín hiệu mới'} · Mã nút: ${d.deviceId} — Vui lòng kiểm tra nguồn pin hoặc mạng Wi-Fi.`,
                status: health.staleHeartbeat ? 'OFFLINE' : 'INACTIVE_24H',
                isRead: false,
                timestamp: d.lastSeenAt || d.updatedAt || d.createdAt || new Date().toISOString(),
              });
            }

            if (health.lowBattery && health.batteryLevel !== null && pushedCount < 8) {
              const id = `notif_dev_lowbat_${d.deviceId}`;
              activeDeviceAlertIds.add(id);
              pushedCount++;
              realNotifs.push({
                id,
                type: 'LOW_BATTERY',
                roleScope: scope,
                deviceId: d.deviceId,
                title: `Pin yếu (${health.batteryLevel}%): ${labelName}`,
                itemsSummary: `Mã nút: ${d.deviceId} chỉ còn ${health.batteryLevel}% pin (≤ 20%). Cần sạc hoặc đổi bảo hành 1-1.`,
                status: 'LOW_BATTERY',
                isRead: false,
                timestamp: d.updatedAt || d.createdAt || new Date().toISOString(),
              });
            }
          }
        };

        // ========================================================
        // 1. ADMIN SCOPE: Stores pending & Withdrawals pending ONLY
        // ========================================================
        if (isAdmin) {
          const tasks: Promise<{ source: string; res: any }>[] = [];
          if (isSourceEligible('stores')) {
            tasks.push(api.get('/admin/stores/pending', { params: { pageSize: 10, page: 1 } }).then(res => ({ source: 'stores', res })));
          }
          if (isSourceEligible('withdrawals')) {
            tasks.push(api.get('/admin/withdrawals', { params: { pageSize: 10, page: 1 } }).then(res => ({ source: 'withdrawals', res })));
          }

          if (tasks.length > 0) {
            const results = await Promise.allSettled(tasks);
            for (const item of results) {
              if (item.status === 'fulfilled') {
                const { source, res } = item.value;
                lastFetchedMapRef.current.set(`${identityKey}:${source}`, Date.now());

                if (source === 'stores') {
                  const pendingStores = res.data?.data || res.data || [];
                  if (Array.isArray(pendingStores)) {
                    pendingStores.forEach((st: any) => {
                      realNotifs.push({
                        id: `notif_store_pending_${st.storeId || st.id}`,
                        type: 'STORE_PENDING',
                        roleScope: 'ADMIN',
                        title: `Cửa hàng chờ duyệt: ${st.name}`,
                        storeName: st.name,
                        productName: `Chủ đại lý: ${st.ownerName || st.phone || 'Điểm bán'} • ${st.address || 'Đang cập nhật'}`,
                        status: 'PENDING_APPROVAL',
                        isRead: false,
                        timestamp: st.createdAt || new Date().toISOString(),
                      });
                    });
                  }
                } else if (source === 'withdrawals') {
                  const allWithdrawals = res.data?.data || res.data || [];
                  if (Array.isArray(allWithdrawals)) {
                    allWithdrawals
                      .filter((w: any) => w.status === 'PENDING')
                      .slice(0, 10)
                      .forEach((w: any) => {
                        const amount = Number(w.amount || 0);
                        realNotifs.push({
                          id: `notif_withd_pending_${w.id}`,
                          type: 'WITHDRAWAL_PENDING',
                          roleScope: 'ADMIN',
                          title: `Yêu cầu rút tiền #${String(w.id).slice(-4)}`,
                          storeName: w.store?.name || 'Cửa hàng',
                          productName: `${w.store?.name || 'Cửa hàng'} yêu cầu rút ${amount.toLocaleString('vi-VN')}₫`,
                          totalAmount: amount,
                          status: 'PENDING',
                          isRead: false,
                          timestamp: w.createdAt || new Date().toISOString(),
                        });
                      });
                  }
                }
              }
            }
          }
        }

        // ========================================================
        // 2. STORE OWNER SCOPE: Only orders of this store & devices
        // ========================================================
        else if (isStore) {
          const tasks: Promise<{ source: string; res: any }>[] = [];
          if (isSourceEligible('orders')) {
            tasks.push(api.get('/orders', { params: { pageSize: 15, page: 1 } }).then(res => ({ source: 'orders', res })));
          }
          if (isSourceEligible('devices')) {
            tasks.push(api.get('/devices', { params: { pageSize: 15, page: 1 } }).then(res => ({ source: 'devices', res })));
          }

          if (tasks.length > 0) {
            const results = await Promise.allSettled(tasks);
            for (const item of results) {
              if (item.status === 'fulfilled') {
                const { source, res } = item.value;
                lastFetchedMapRef.current.set(`${identityKey}:${source}`, Date.now());

                if (source === 'orders') {
                  const ordersData = res.data?.data || res.data || [];
                  if (Array.isArray(ordersData)) {
                    ordersData.slice(0, 25).map(normalizeOrder).forEach((ord: any) => {
                      if (!storeId || String(ord.storeId || '') !== storeId) return;
                      const firstItem = ord.items?.[0];
                      const productName = firstItem?.product?.name || firstItem?.productName || 'Nhu yếu phẩm';
                      const qty = firstItem?.quantity || 1;
                      const isCancelled = ['CANCELLED', 'REJECTED'].includes(ord.status);
                      const paidOnline = String(ord.paymentMethod || '').toUpperCase() === 'PAYOS' && ['PAID', 'REFUND_PENDING', 'REFUNDING'].includes(String(ord.paymentStatus || '').toUpperCase());
                      const orderNum = ord.orderNumber || (ord.id ? String(ord.id).slice(-6) : 'SOB');

                      if (isCancelled) {
                        realNotifs.push({
                          id: orderEventKey('ORDER_CANCELLED', ord),
                          type: 'ORDER_CANCELLED',
                          roleScope: 'STORE',
                          title: paidOnline ? `Đơn #${orderNum} đã hủy · cần đối soát hoàn tiền` : `Đã hủy #${orderNum}`,
                          itemsSummary: paidOnline ? 'Khách đã thanh toán PayOS. Mở Hoàn tiền đơn hủy để kiểm tra khoản cần hoàn.' : undefined,
                          storeId,
                          orderNumber: orderNum,
                          orderId: ord.id,
                          productName,
                          quantity: qty,
                          totalAmount: ord.totalAmount,
                          reason: ord.cancellationReason || 'Khách hủy đơn',
                          customerName: ord.customerName || ord.customer?.user?.fullName || 'Khách hàng',
                          customerPhone: ord.customerPhone,
                          deliveryAddress: ord.deliveryAddress,
                          status: ord.status,
                          isRead: true,
                          timestamp: ord.cancelledAt || ord.updatedAt || ord.createdAt,
                        });
                      } else {
                        if (paidOnline && !['DELIVERED', 'COMPLETED'].includes(ord.status)) realNotifs.push({
                          id: `ORDER_PAYMENT_CONFIRMED:${ord.id}`,
                          type: 'ORDER_PAYMENT_CONFIRMED', roleScope: 'STORE',
                          title: `Khách đã thanh toán PayOS đơn #${orderNum}`,
                          itemsSummary: 'Thanh toán đã được xác nhận. Tiền đơn hàng đang được giữ đến khi giao thành công.',
                          storeId, orderId: ord.id, orderNumber: orderNum, totalAmount: ord.totalAmount,
                          isRead: true, timestamp: ord.updatedAt || ord.createdAt,
                        });
                        realNotifs.push({
                          id: orderEventKey('ORDER_CREATED', ord),
                          type: 'ORDER_CREATED',
                          roleScope: 'STORE',
                          title: `Đơn mới #${orderNum}`,
                          orderNumber: orderNum,
                          orderId: ord.id,
                          productName,
                          quantity: qty,
                          totalAmount: ord.totalAmount,
                          customerName: ord.customerName || ord.customer?.user?.fullName || 'Khách hàng',
                          customerPhone: ord.customerPhone,
                          deliveryAddress: ord.deliveryAddress,
                          status: ord.status,
                          isRead: true,
                          timestamp: ord.createdAt,
                        });
                      }
                    });
                  }
                } else if (source === 'devices') {
                  const devicesData = res.data?.data || res.data || [];
                  if (Array.isArray(devicesData) && devicesData.length > 0) {
                    const now = Date.now();
                    const recentAllocated = devicesData.filter((d: any) => {
                      const updatedTime = new Date(d.updatedAt || d.createdAt).getTime();
                      return now - updatedTime < 48 * 60 * 60 * 1000 && (!d.customerId || d.customerId === 'null');
                    });

                    if (recentAllocated.length > 0) {
                      const codes = recentAllocated.map((d: any) => d.buttonCode || d.deviceId).slice(0, 4).join(', ');
                      realNotifs.push({
                        id: `notif_alloc_init_${recentAllocated.length}`,
                        type: 'DEVICES_ALLOCATED',
                        roleScope: 'STORE',
                        title: `Bàn giao ${recentAllocated.length} nút bấm mới!`,
                        productName: `Mã nút: ${codes}${recentAllocated.length > 4 ? '...' : ''}`,
                        status: 'ACTIVE',
                        isRead: true,
                        timestamp: recentAllocated[0].updatedAt || recentAllocated[0].createdAt || new Date().toISOString(),
                      });
                    }
                    appendDeviceHealthNotifs(devicesData, 'STORE');
                  } else if (Array.isArray(devicesData)) {
                    inspectedDevices = true;
                  }
                }
              }
            }
          }
        }

        // ========================================================
        // 3. CUSTOMER SCOPE: Personal orders & owned IoT buttons
        // ========================================================
        else if (isCustomer) {
          const custTasks: Promise<{ source: string; res: any }>[] = [];
          if (isSourceEligible('orders')) {
            custTasks.push(
              api.get('/orders', { params: { pageSize: 15, page: 1 } }).then(res => ({ source: 'orders', res })),
            );
          }
          if (isSourceEligible('devices')) {
            custTasks.push(
              api.get('/devices', { params: { pageSize: 20, page: 1 } }).then(res => ({ source: 'devices', res })),
            );
          }
          if (custTasks.length > 0) {
            const results = await Promise.allSettled(custTasks);
            for (const item of results) {
              if (item.status !== 'fulfilled') continue;
              const { source, res } = item.value;
              lastFetchedMapRef.current.set(`${identityKey}:${source}`, Date.now());

              if (source === 'devices') {
                const devicesData = res.data?.data || res.data || [];
                if (Array.isArray(devicesData)) {
                  appendDeviceHealthNotifs(devicesData, 'CUSTOMER');
                }
                continue;
              }
              const ordersData = res.data?.data || res.data || [];

              if (Array.isArray(ordersData)) {
                ordersData.slice(0, 25).map(normalizeOrder).forEach((ord: any) => {
                  const firstItem = ord.items?.[0];
                  const productName = firstItem?.product?.name || firstItem?.productName || 'Sản phẩm';
                  const qty = firstItem?.quantity || 1;
                  const orderNum = ord.orderNumber || (ord.id ? String(ord.id).slice(-6) : 'SOB');
                  const awaitingPayOS = String(ord.paymentMethod || '').toUpperCase() === 'PAYOS'
                    && String(ord.paymentStatus || '').toUpperCase() !== 'PAID';

                  let title = awaitingPayOS
                    ? `Đơn hàng #${orderNum} đang chờ thanh toán PayOS`
                    : `Đặt hàng thành công #${orderNum}`;
                  let type: AppNotification['type'] = 'ORDER_CREATED';

                  if (['CANCELLED', 'REJECTED'].includes(ord.status)) {
                    title = `Đơn hàng #${orderNum} đã hủy`;
                    type = 'ORDER_CANCELLED';
                  } else if (ord.status === 'DELIVERED') {
                    title = `Đơn hàng #${orderNum} đã giao thành công`;
                    type = 'ORDER_DELIVERED';
                  } else if (['SHIPPING', 'OUT_FOR_DELIVERY'].includes(ord.status)) {
                    title = `Đơn hàng #${orderNum} đang được giao`;
                    type = 'ORDER_STATUS_CHANGED';
                  } else if (ord.status === 'CONFIRMED') {
                    title = `Đơn hàng #${orderNum} đã được xác nhận`;
                    type = 'ORDER_STATUS_CHANGED';
                  }

                  realNotifs.push({
                    id: orderEventKey(type, ord),
                    type,
                    roleScope: 'CUSTOMER',
                    title,
                    orderNumber: orderNum,
                    orderId: ord.id,
                    productName,
                    quantity: qty,
                    totalAmount: ord.totalAmount,
                    reason: ord.cancellationReason,
                    customerName: ord.customerName,
                    customerPhone: ord.customerPhone,
                    deliveryAddress: ord.deliveryAddress,
                    status: ord.status,
                    isRead: true,
                    timestamp: ord.updatedAt || ord.createdAt,
                  });
                });
              }
            }
          }
        }

        // ========================================================
        // 4. DB INBOX NOTIFICATIONS (GET /api/v1/notifications)
        // ========================================================
        if (isOpen || isSourceEligible('db_notifications')) {
          try {
            const dbInbox = await notificationsService.listNotifications({ page: 1, pageSize: 20 });
            lastFetchedMapRef.current.set(`${identityKey}:db_notifications`, Date.now());
            const scope: AppNotification['roleScope'] = isAdmin ? 'ADMIN' : isStore ? 'STORE' : 'CUSTOMER';
            dbInbox.items.forEach((dbItem) => {
              const notifId = String(dbItem.notificationId || '');
              if (!notifId) return;
              const rawType = String(dbItem.type || 'SYSTEM').toUpperCase();
              if (isStore && storeId && dbItem.data?.storeId && String(dbItem.data.storeId) !== storeId) return;
              realNotifs.push({
                id: (RENTAL_STORE_EVENTS as readonly string[]).includes(rawType) && (dbItem.data?.eventId || dbItem.data?.rentalId) ? 'rental_event:' + String(dbItem.data?.eventId || rawType + ':' + dbItem.data?.rentalId) : `db_${notifId}`,
                dbNotificationId: notifId,
                type: isStore && (RENTAL_STORE_EVENTS as readonly string[]).includes(rawType) ? 'RENTAL_BUTTON_ORDER' : rawType as AppNotification['type'],
                roleScope: scope,
                title: dbItem.title || 'Thông báo hệ thống',
                itemsSummary: dbItem.body || '',
                storeName: dbItem.data?.storeName,
                storeId: dbItem.data?.storeId ? String(dbItem.data.storeId) : undefined,
                orderId: dbItem.data?.rentalId ? String(dbItem.data.rentalId) : undefined,
                reason: dbItem.data?.errorCode,
                status: rawType,
                isRead: Boolean(dbItem.readAt),
                timestamp: dbItem.createdAt || new Date().toISOString(),
              });
            });
          } catch {
            // Non-critical DB inbox fetch
          }
        }

        if (isMounted && inFlightKeyRef.current === identityKey && (realNotifs.length > 0 || inspectedDevices)) {
          setNotifications((prev) => {
            const prunedPrev = inspectedDevices
              ? prev.filter(
                (existing) =>
                  !(
                    ['DEVICE_OFFLINE', 'DEVICE_INACTIVE', 'LOW_BATTERY'].includes(existing.type) &&
                    existing.id.startsWith('notif_dev_') &&
                    !activeDeviceAlertIds.has(existing.id)
                  ),
              )
              : prev;
            const dbStateById = new Map(
              realNotifs
                .filter((n) => n.dbNotificationId)
                .map((n) => [n.id, n.isRead]),
            );
            const updatedPrev = prunedPrev.map((existing) =>
              dbStateById.has(existing.id)
                ? { ...existing, isRead: Boolean(dbStateById.get(existing.id)) }
                : existing,
            );
            const existingIds = new Set(updatedPrev.map((n) => n.id));
            const newToAdd = realNotifs.filter((n) => !existingIds.has(n.id));
            if (
              newToAdd.length === 0 &&
              updatedPrev.length === prev.length &&
              updatedPrev.every((n, i) => n === prev[i])
            ) {
              return prev;
            }
            return [...newToAdd, ...updatedPrev].sort(
              (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
            );
          });
        }
      } catch (err: any) {
        if (err?.response?.status !== 401) {
          void err; // Non-critical pre-fetch
        }
      } finally {
        if (inFlightKeyRef.current === identityKey) {
          inFlightKeyRef.current = null;
        }
      }
    };

    fetchRoleNotifications();
    return () => {
      isMounted = false;
      if (inFlightKeyRef.current === identityKey) {
        inFlightKeyRef.current = null;
      }
    };
  }, [user?.id, user?.role, (user as any)?.storeId, token, isLoading, isAdmin, isStore, isCustomer, isOpen]);

  // Realtime Socket Listeners: Strict Role Scoping
  useEffect(() => {
    if (!user) return;
    const socket = getSocket();

    let unsubRentals = () => { };
    try {
      if (typeof subscribeRentalChannelEvents === 'function') {
        unsubRentals = subscribeRentalChannelEvents({
          onRentalPackageCreated: (data) => {
            if (isCustomer) {
              const newNotif: AppNotification = {
                id: `notif_pkg_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
                type: 'SYSTEM',
                roleScope: 'CUSTOMER',
                title: `Gói thuê nút bấm mới: ${data.packageName}`,
                productName: `${data.buttonQuantity || 1} nút bấm thông minh · Chỉ ${Number(data.monthlyPrice || 0).toLocaleString('vi-VN')} ₫/tháng`,
                status: 'ACTIVE',
                isRead: false,
                timestamp: data.timestamp || new Date().toISOString(),
              };
              setNotifications((prev) => [newNotif, ...prev]);
              try {
                playOrderChime(true);
              } catch (_) { }
              toast.success(
                `Hệ thống vừa có gói thuê nút mới: ${data.packageName} - Chỉ ${Number(data.monthlyPrice || 0).toLocaleString('vi-VN')} ₫/tháng!`,
                { title: '🎉 Gói thuê nút mới!', duration: 7000 }
              );
            }
          },
        });
      }
    } catch (_) { }

    const resolveItemsSummary = (ord: any) => {
      try {
        if (typeof getOrderItemsSummary === 'function') return getOrderItemsSummary(ord);
      } catch { }
      return (ord?.items || []).map((item: any) => ((item.quantity || 1) + '× ' + (item.productName || item.product?.name || 'Sản phẩm'))).join(', ');
    };
    const resolveNotificationMessage = (p: any, fallback: string) => {
      try {
        if (typeof getOrderNotificationMessage === 'function') return getOrderNotificationMessage(p);
      } catch { }
      return fallback;
    };
    const notifDuration = typeof ORDER_NOTIFICATION_DURATION !== 'undefined' ? ORDER_NOTIFICATION_DURATION : 5000;

    const handleDeviceFaultAlert = (payload: any) => {
      const deviceId = String(payload?.deviceId || payload?.id || '').trim();
      if (!deviceId) return;
      if (isStore && storeId && payload?.storeId && String(payload.storeId) !== storeId) return;
      const alertType = String(payload?.faultType || payload?.alertType || payload?.type || 'HARDWARE_FAULT').toUpperCase();
      const labelName = payload?.buttonName || payload?.customName || deviceId;
      const scope: AppNotification['roleScope'] = isAdmin ? 'ADMIN' : isStore ? 'STORE' : 'CUSTOMER';
      const dedupeId = `notif_fault_${deviceId}_${alertType}`;
      const title =
        alertType === 'BUTTON_STUCK'
          ? `Cảnh báo kẹt nút bấm: ${labelName}`
          : alertType === 'CHILD_SPAM_DETECTED'
            ? `Phát hiện bấm liên tục: ${labelName}`
            : alertType === 'LOW_BATTERY'
              ? `Cảnh báo pin yếu: ${labelName}`
              : `Sự cố phần cứng nút: ${labelName}`;
      const summary =
        payload?.message ||
        (alertType === 'BUTTON_STUCK'
          ? `Nút ${deviceId} bị kẹt cơ học quá lâu. Vui lòng kiểm tra mặt nút bấm.`
          : alertType === 'CHILD_SPAM_DETECTED'
            ? `Nút ${deviceId} vừa bị bấm liên tiếp bất thường và đã kích hoạt khóa chống bấm nhầm.`
            : alertType === 'BLE_HARDWARE_FAULT'
              ? `Nút ${deviceId} phát hiện lỗi chip/stack Bluetooth (BLE) khi tự kiểm tra phần cứng.`
              : alertType.startsWith('KEY_STUCK_')
                ? `Nút ${deviceId} phát hiện kẹt/chập phím ${alertType.replace('KEY_STUCK_', '')} trên bàn phím 4×4.`
                : alertType === 'KEYPAD_FAULT'
                  ? `Nút ${deviceId} phát hiện có phím bấm hỏng/không phản hồi khi kiểm tra bàn phím 4×4.`
                  : `Nút ${deviceId} gặp sự cố kết nối hoặc phần cứng. Vui lòng kiểm tra nguồn pin và Wi-Fi của nút.`);

      const newNotif: AppNotification = {
        id: dedupeId,
        type: 'DEVICE_FAULT_ALERT',
        roleScope: scope,
        deviceId,
        title,
        itemsSummary: summary,
        status: alertType,
        isRead: false,
        timestamp: payload?.occurredAt || payload?.timestamp || new Date().toISOString(),
      };
      setNotifications((prev) => [newNotif, ...prev.filter((n) => n.id !== dedupeId)]);
      toast.warning(summary, { title, duration: 7000 });
      triggerUrgentPopup(newNotif);
    };

    const handleOrderCreationFailed = (payload: any) => {
      const deviceId = String(payload?.deviceId || payload?.id || '').trim();
      if (isStore && storeId && payload?.storeId && String(payload.storeId) !== storeId) return;
      const errorCode = String(payload?.errorCode || payload?.code || 'ORDER_CREATION_FAILED').toUpperCase();
      const labelName = payload?.buttonName || payload?.customName || deviceId || 'Nút bấm';
      const scope: AppNotification['roleScope'] = isAdmin ? 'ADMIN' : isStore ? 'STORE' : 'CUSTOMER';
      const dedupeId = `notif_order_fail_${deviceId || 'btn'}_${errorCode}_${Math.floor(Date.now() / 3000)}`;
      const title =
        errorCode === 'DELIVERY_ADDRESS_REQUIRED'
          ? `Thiếu địa chỉ giao hàng: ${labelName}`
          : errorCode === 'ADDRESS_OUTSIDE_DELIVERY_AREA'
            ? `Ngoài phạm vi giao hàng 5 km: ${labelName}`
            : `Đặt hàng qua nút thất bại: ${labelName}`;
      const summary =
        payload?.message ||
        (errorCode === 'DELIVERY_ADDRESS_REQUIRED'
          ? 'Khách hàng chưa thiết lập địa chỉ giao hàng mặc định cho nút bấm.'
          : 'Không thể tạo đơn hàng khi bấm nút. Vui lòng kiểm tra cấu hình nút bấm.');

      const newNotif: AppNotification = {
        id: dedupeId,
        type: 'ORDER_CREATION_FAILED',
        roleScope: scope,
        deviceId: deviceId || undefined,
        title,
        itemsSummary: summary,
        status: errorCode,
        isRead: false,
        timestamp: payload?.timestamp || new Date().toISOString(),
      };
      setNotifications((prev) => [newNotif, ...prev.filter((n) => n.id !== dedupeId)]);
      toast.error(summary, { title, duration: 8000 });
      triggerUrgentPopup(newNotif);
    };

    const handleDeviceOffline = (payload: any) => {
      const deviceId = String(payload?.deviceId || payload?.id || '').trim();
      if (!deviceId) return;
      if (isStore && storeId && payload?.storeId && String(payload.storeId) !== storeId) return;
      const labelName = payload?.buttonName || payload?.customName || deviceId;
      const scope: AppNotification['roleScope'] = isAdmin ? 'ADMIN' : isStore ? 'STORE' : 'CUSTOMER';
      const id = `notif_dev_inactive_${deviceId}`;
      const title = `Mất tín hiệu nút: ${labelName}`;
      const summary = `Nút ${deviceId} vừa ngắt kết nối trực tuyến. Vui lòng kiểm tra nguồn pin hoặc Wi-Fi 2.4GHz.`;
      const newNotif: AppNotification = {
        id,
        type: 'DEVICE_OFFLINE',
        roleScope: scope,
        deviceId,
        title,
        itemsSummary: summary,
        status: 'OFFLINE',
        isRead: false,
        timestamp: new Date().toISOString(),
      };
      setNotifications((prev) => [newNotif, ...prev.filter((n) => n.id !== id)]);
      toast.warning(summary, { title, duration: 6500 });
    };

    // ========================================================
    // A. STORE STAFF & OWNER SOCKET LISTENERS
    // ========================================================
    if (isStore) {
      // Authenticated sockets also join the owner's authorized rooms on the
      // server. Missing optional profile metadata must not disable listeners.
      if (storeId) subscribeToStore(storeId);

      const handleStoreOrderCreated = (payload: any) => {
        payload = normalizeOrderEvent(payload);
        const order = payload.order || payload;
        // Verify order belongs to this store
        if (storeId && order.storeId && String(order.storeId) !== storeId) return;
        if (!acceptOrderEvent('ORDER_CREATED', payload)) return;

        const firstItem = order.items?.[0];
        const productName = firstItem?.product?.name || firstItem?.productName || 'Nhu yếu phẩm';
        const qty = firstItem?.quantity || 1;
        const orderNum = order.orderNumber || (order.id ? String(order.id).slice(-6) : 'SOB');
        const customerName = order.customerName || order.customer?.user?.fullName || payload.customerName || 'Khách hàng';

        const newNotif: AppNotification = {
          id: orderEventKey('ORDER_CREATED', payload),
          type: 'ORDER_CREATED',
          roleScope: 'STORE',
          title: `Đơn mới #${orderNum}`,
          orderNumber: orderNum,
          orderId: order.id,
          productName,
          itemsSummary: resolveItemsSummary(order),
          quantity: qty,
          totalAmount: order.totalAmount,
          customerName,
          customerPhone: order.customerPhone,
          deliveryAddress: order.deliveryAddress,
          status: order.status || 'PENDING',
          isRead: false,
          timestamp: new Date().toISOString(),
        };

        setNotifications((prev) => [newNotif, ...prev.filter((notification) => notification.id !== newNotif.id)]);

        try {
          announceStoreOrder({ customerName, productName, quantity: qty });
        } catch { }

        toast.success(resolveNotificationMessage(payload, `Đơn hàng mới #${orderNum}`), {
          title: '🔔 Đơn hàng mới!',
          duration: notifDuration,
        });
      };

      const handleStoreOrderCancelled = (payload: any) => {
        payload = normalizeOrderEvent(payload, 'ORDER_CANCELLED');
        if (storeId && payload.order.storeId && String(payload.order.storeId) !== storeId) return;
        if (!acceptOrderEvent('ORDER_CANCELLED', payload)) return;
        const orderId = payload.orderId || payload.id;
        const orderNum = payload.orderNumber || (orderId ? String(orderId).slice(-6) : 'SOB');
        const reason = payload.reason || payload.cancellationReason || 'Khách hủy đơn';
        const paidOnline = String(payload.order.paymentMethod || '').toUpperCase() === 'PAYOS' && ['PAID', 'REFUND_PENDING', 'REFUNDING'].includes(String(payload.order.paymentStatus || '').toUpperCase());

        const cancelNotif: AppNotification = {
          id: orderEventKey('ORDER_CANCELLED', payload),
          type: 'ORDER_CANCELLED',
          roleScope: 'STORE',
          title: paidOnline ? `Đơn #${orderNum} đã hủy · cần đối soát hoàn tiền` : `Đã hủy #${orderNum}`,
          storeId: storeId || undefined,
          orderNumber: orderNum,
          orderId,
          productName: payload.order.items?.[0]?.productName || payload.productName || 'Đơn hàng',
          itemsSummary: [paidOnline ? 'Khách đã thanh toán PayOS. Mở Hoàn tiền đơn hủy để kiểm tra khoản cần hoàn.' : '', resolveItemsSummary(payload.order)].filter(Boolean).join(' · '),
          quantity: payload.order.items?.[0]?.quantity,
          totalAmount: payload.order.totalAmount,
          customerName: payload.customerName || payload.order?.customerName,
          customerPhone: payload.customerPhone || payload.order?.customerPhone,
          deliveryAddress: payload.deliveryAddress || payload.order?.deliveryAddress,
          reason,
          status: payload.status,
          isRead: false,
          timestamp: payload.cancelledAt || new Date().toISOString(),
        };

        setNotifications((prev) => [cancelNotif, ...prev.filter((notification) => notification.id !== cancelNotif.id)]);

        try {
          playCancelChime();
        } catch { }

        toast.info(resolveNotificationMessage({ ...payload, reason }, reason ? ('Đơn hàng #' + orderNum + ' đã bị hủy. Lý do: ' + reason) : ('Đơn hàng #' + orderNum + ' đã bị hủy')), {
          title: paidOnline ? 'Đơn đã thanh toán bị hủy · cần đối soát hoàn tiền' : 'Đơn hàng đã hủy',
          duration: notifDuration,
        });
      };

      const handleStorePaymentConfirmed = (raw: any) => {
        const event = normalizeOrderEvent(raw);
        const order = event.order;
        if (!storeId || String(order.storeId || '') !== storeId || !order.id || String(order.paymentStatus || '').toUpperCase() !== 'PAID') return;
        const orderNum = order.orderNumber || order.id;
        const paymentNotif: AppNotification = {
          id: `ORDER_PAYMENT_CONFIRMED:${order.id}`, type: 'ORDER_PAYMENT_CONFIRMED', roleScope: 'STORE',
          title: `Khách đã thanh toán PayOS đơn #${orderNum}`,
          itemsSummary: 'Thanh toán đã được xác nhận. Tiền đơn hàng đang được giữ đến khi giao thành công.',
          storeId, orderId: order.id, orderNumber: orderNum, totalAmount: order.totalAmount,
          isRead: false, timestamp: new Date().toISOString(),
        };
        setNotifications(prev => [paymentNotif, ...prev.filter(n => n.id !== paymentNotif.id)]);
      };

      const handleStoreRefunded = (payload: any) => {
        if (!storeId || String(payload?.storeId || payload?.order?.storeId || '') !== storeId || !payload?.orderId) return;
        const refunded: AppNotification = {
          id: `ORDER_REFUNDED:${payload.orderId}:${payload.obligationId || ''}`, type: 'ORDER_REFUNDED', roleScope: 'STORE',
          title: `Đã hoàn tiền đơn #${payload.orderCode || payload.orderId}`,
          itemsSummary: 'Khoản hoàn đã được xác nhận. Xem đối soát tại Hoàn tiền đơn hủy.',
          storeId, orderId: String(payload.orderId), totalAmount: payload.refundAmount,
          isRead: false, timestamp: new Date().toISOString(),
        };
        setNotifications(prev => [refunded, ...prev.filter(n => n.id !== refunded.id)]);
      };

      const handleStoreRefundRequired = (payload: any) => {
        const data = payload?.data || payload;
        if (!storeId || String(data?.storeId || data?.order?.storeId || '') !== storeId || !data?.orderId) return;
        const isRejectedOrder = String(data?.orderStatus || '').toUpperCase() === 'REJECTED';
        const required: AppNotification = {
          id: `ORDER_REFUND_REQUIRED:${data.orderId}:${data.obligationId || ''}`, type: 'ORDER_REFUND_REQUIRED', roleScope: 'STORE',
          title: `Cần hoàn tiền đơn #${data.orderCode || data.orderId}`,
          itemsSummary: isRejectedOrder
            ? 'Đơn hàng đã thanh toán bị từ chối. Vào Hoàn tiền đơn hủy để chi PayOS hoàn tiền cho khách.'
            : 'Đơn hàng đã thanh toán bị hủy. Vào Hoàn tiền đơn hủy để chi PayOS hoàn tiền cho khách.',
          storeId, orderId: String(data.orderId), totalAmount: data.refundAmount,
          isRead: false, timestamp: new Date().toISOString(),
        };
        setNotifications(prev => [required, ...prev.filter(n => n.id !== required.id)]);
      };

      const rentalHandlers = Object.fromEntries(RENTAL_STORE_EVENTS.map(eventType => [eventType, (payload: any) => {
        const data = payload?.data || payload;
        if (!storeId || String(data?.storeId || '') !== storeId || !data?.rentalId) return;
        const rid = String(data.rentalId);
        const rentalNotif: AppNotification = {
          id: 'rental_event:' + String(data.eventId || eventType + ':' + rid), type: 'RENTAL_BUTTON_ORDER', roleScope: 'STORE',
          title: rentalEventMessage(eventType), itemsSummary: 'Hợp đồng #' + (data.rentalCode || rid) + '. Vào Đơn nút bấm để xem chi tiết.',
          storeId, orderId: rid, totalAmount: data.totalAmount, status: data.status,
          isRead: false, timestamp: data.occurredAt || new Date().toISOString(),
        };
        setNotifications(prev => prev.some(n => n.id === rentalNotif.id) ? prev : [rentalNotif, ...prev]);
        if (['RENTAL_CREATED', 'RENTAL_CASH_VISIT_CREATED', 'RENTAL_PAYMENT_CONFIRMED', 'RENTAL_CANCELLED'].includes(eventType)) {
          try { playOrderChime(); } catch { }
          toast.info(rentalNotif.itemsSummary || rentalNotif.title, { title: rentalNotif.title, duration: 6000 });
        }
      }]));

      const handleDevicesAllocated = (payload: any) => {
        if (payload?.storeId && String(user.storeId) !== String(payload.storeId)) return;

        const count = payload.allocatedCount || 1;
        const deviceCodes = Array.isArray(payload.deviceIds) ? payload.deviceIds.join(', ') : '';
        const newNotif: AppNotification = {
          id: `notif_alloc_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          type: 'DEVICES_ALLOCATED',
          roleScope: 'STORE',
          title: `Bàn giao ${count} nút bấm mới!`,
          productName: deviceCodes ? `Mã thiết bị: ${deviceCodes}` : 'Nút bấm thông minh mới',
          status: 'ACTIVE',
          isRead: false,
          timestamp: payload.timestamp || new Date().toISOString(),
        };

        setNotifications((prev) => [newNotif, ...prev]);
        try {
          playOrderChime();
        } catch { }

        toast.success(payload.message || `Quản trị viên vừa cấp phát ${count} nút bấm mới vào kho!`, {
          title: '📦 Nút bấm mới về kho!',
          duration: 7000,
        });
      };

      const handleStoreStatus = (payload: any) => {
        const event = normalizeOrderEvent(payload);
        if (['CANCELLED', 'REJECTED'].includes(event.status)) handleStoreOrderCancelled(event);
        if (!['DELIVERED', 'COMPLETED'].includes(event.status)) return;
        const order = event.order;
        if (!storeId || String(order.storeId || '') !== storeId || !order.id) return;
        const orderNum = order.orderNumber || order.id;
        const completed: AppNotification = {
          id: `ORDER_DELIVERED:${order.id}`, type: 'ORDER_DELIVERED', roleScope: 'STORE',
          title: `Đơn #${orderNum} đã hoàn thành`,
          itemsSummary: 'Đơn hàng đã giao thành công. Xem chi tiết đơn hàng để kiểm tra thanh toán.',
          storeId, orderId: order.id, orderNumber: orderNum, totalAmount: order.totalAmount,
          isRead: false, timestamp: new Date().toISOString(),
        };
        setNotifications(prev => prev.some(n => n.id === completed.id) ? prev : [completed, ...prev]);
      };
      const handleStoreDelivered = (payload: any) => handleStoreStatus({ ...payload, status: 'DELIVERED', ...(payload?.order ? { order: { ...payload.order, status: 'DELIVERED' } } : {}) });
      const handleLocalEvent = (event: Event) => {
        const { type, payload } = (event as CustomEvent).detail;
        if (type === 'ORDER_CREATED') handleStoreOrderCreated(payload);
        else if (type === 'ORDER_CANCELLED') handleStoreOrderCancelled(payload);
        else if (type === 'ORDER_PAYMENT_CHANGED' || type === 'ORDER_PAYMENT_CONFIRMED') handleStorePaymentConfirmed(payload);
        else if (type === 'ORDER_REFUNDED') handleStoreRefunded(payload);
        else if (type === 'ORDER_REFUND_REQUIRED') handleStoreRefundRequired(payload);
        else handleStoreStatus(payload);
      };
      window.addEventListener(ORDER_EVENT, handleLocalEvent);
      socket.on('ORDER_STATUS_CHANGED', handleStoreStatus);
      socket.on('ORDER_DELIVERED', handleStoreDelivered);
      socket.on('ORDER_COMPLETED', handleStoreDelivered);
      socket.on('ORDER_CREATED', handleStoreOrderCreated);
      socket.on('order:created', handleStoreOrderCreated);
      socket.on('ORDER_CANCELLED', handleStoreOrderCancelled);
      socket.on('ORDER_PAYMENT_CONFIRMED', handleStorePaymentConfirmed);
      socket.on('ORDER_REFUNDED', handleStoreRefunded);
      socket.on('ORDER_REFUND_REQUIRED', handleStoreRefundRequired);
      Object.entries(rentalHandlers).forEach(([name, handler]) => socket.on(name, handler));
      socket.on('order:refunded', handleStoreRefunded);
      socket.on('order:cancelled', handleStoreOrderCancelled);
      socket.on('DEVICES_ALLOCATED', handleDevicesAllocated);
      socket.on('devices:allocated', handleDevicesAllocated);
      socket.on('DEVICE_FAULT_ALERT', handleDeviceFaultAlert);
      socket.on('ORDER_CREATION_FAILED', handleOrderCreationFailed);
      socket.on('device:offline', handleDeviceOffline);

      return () => {
        try { if (typeof unsubRentals === "function") unsubRentals(); } catch (_) { }
        window.removeEventListener(ORDER_EVENT, handleLocalEvent);
        socket.off('ORDER_STATUS_CHANGED', handleStoreStatus);
        socket.off('ORDER_DELIVERED', handleStoreDelivered);
        socket.off('ORDER_COMPLETED', handleStoreDelivered);
        socket.off('ORDER_CREATED', handleStoreOrderCreated);
        socket.off('order:created', handleStoreOrderCreated);
        socket.off('ORDER_CANCELLED', handleStoreOrderCancelled);
        socket.off('ORDER_PAYMENT_CONFIRMED', handleStorePaymentConfirmed);
        socket.off('ORDER_REFUNDED', handleStoreRefunded);
        socket.off('ORDER_REFUND_REQUIRED', handleStoreRefundRequired);
        Object.entries(rentalHandlers).forEach(([name, handler]) => socket.off(name, handler));
        socket.off('order:refunded', handleStoreRefunded);
        socket.off('order:cancelled', handleStoreOrderCancelled);
        socket.off('DEVICES_ALLOCATED', handleDevicesAllocated);
        socket.off('devices:allocated', handleDevicesAllocated);
        socket.off('DEVICE_FAULT_ALERT', handleDeviceFaultAlert);
        socket.off('ORDER_CREATION_FAILED', handleOrderCreationFailed);
        socket.off('device:offline', handleDeviceOffline);
      };
    }

    // ========================================================
    // B. CUSTOMER SOCKET LISTENERS (Personal Order Status ONLY)
    // ========================================================
    else if (isCustomer) {
      const customerId =
        user.customerProfileId ||
        (user as any)?.customerProfile?.customerId ||
        (user as any)?.customerProfile?.id ||
        (user.role === 'CUSTOMER' ? user.id : null);

      if (customerId) {
        subscribeToCustomer(String(customerId));
      }
      if (user.id && String(user.id) !== String(customerId)) {
        subscribeToCustomer(String(user.id));
      }

      const handleCustomerOrderCreated = (payload: any) => {
        payload = normalizeOrderEvent(payload);
        const order = payload.order || payload;
        const orderCustId = order.customerId || payload.customerId;
        if (
          customerId &&
          orderCustId &&
          String(orderCustId) !== String(customerId) &&
          String(orderCustId) !== String(user.id)
        ) {
          return;
        }
        if (!acceptOrderEvent('ORDER_CREATED', payload)) return;
        const orderNum = order.orderNumber || (order.id ? String(order.id).slice(-6) : 'SOB');
        const firstItem = order.items?.[0];
        const productName = firstItem?.product?.name || firstItem?.productName || 'Sản phẩm';
        const awaitingPayOS = String(order.paymentMethod || '').toUpperCase() === 'PAYOS'
          && String(order.paymentStatus || '').toUpperCase() !== 'PAID';
        const title = awaitingPayOS
          ? `Đơn hàng #${orderNum} đang chờ thanh toán PayOS`
          : `Đặt hàng thành công #${orderNum}`;

        const newNotif: AppNotification = {
          id: orderEventKey('ORDER_CREATED', payload),
          type: 'ORDER_CREATED',
          roleScope: 'CUSTOMER',
          title,
          orderNumber: orderNum,
          orderId: order.id,
          productName,
          itemsSummary: resolveItemsSummary(order),
          quantity: firstItem?.quantity || 1,
          totalAmount: order.totalAmount,
          customerName: order.customerName,
          customerPhone: order.customerPhone,
          deliveryAddress: order.deliveryAddress,
          status: order.status || 'PENDING',
          isRead: false,
          timestamp: new Date().toISOString(),
        };

        setNotifications((prev) => [newNotif, ...prev.filter((notification) => notification.id !== newNotif.id)]);
        playOrderChime(true);
        if (awaitingPayOS) {
          toast.info(resolveNotificationMessage(payload, title), {
            title: 'Chờ thanh toán PayOS',
            duration: notifDuration,
          });
        } else {
          toast.success(resolveNotificationMessage(payload, title), {
            title: '🎉 Đặt hàng thành công',
            duration: notifDuration,
          });
        }
      };

      const handleCustomerOrderStatus = (payload: any) => {
        payload = normalizeOrderEvent(payload);
        const orderCustId = payload.order?.customerId || payload.customerId;
        if (
          customerId &&
          orderCustId &&
          String(orderCustId) !== String(customerId) &&
          String(orderCustId) !== String(user.id)
        ) {
          return;
        }
        const orderId = payload.orderId || payload.id;
        const orderNum = payload.orderNumber || (orderId ? String(orderId).slice(-6) : 'SOB');
        const status = String(payload.status || payload.orderStatus || '').toUpperCase();

        const STATUS_LABELS_VI: Record<string, string> = {
          PENDING: 'Chờ xác nhận',
          CONFIRMED: 'Đã xác nhận',
          PREPARING: 'Đang chuẩn bị hàng',
          PROCESSING: 'Đang xử lý',
          READY_FOR_DELIVERY: 'Sẵn sàng giao hàng',
          READY: 'Sẵn sàng giao hàng',
          SHIPPING: 'Đang giao hàng',
          OUT_FOR_DELIVERY: 'Đang giao hàng',
          DELIVERED: 'Đã giao thành công',
          COMPLETED: 'Đã hoàn tất',
          DELIVERY_FAILED: 'Giao hàng không thành công',
          CANCELLED: 'Đã bị hủy',
          REJECTED: 'Cửa hàng từ chối nhận đơn',
          REFUND_PENDING: 'Đang chờ hoàn tiền',
          REFUNDED: 'Đã hoàn tiền',
        };
        const statusVi = STATUS_LABELS_VI[status] || 'Đang cập nhật';
        let title = `Đơn hàng #${orderNum} cập nhật: ${statusVi}`;
        let type: AppNotification['type'] = 'ORDER_STATUS_CHANGED';

        if (['DELIVERED', 'COMPLETED'].includes(status)) {
          title = `Đơn hàng #${orderNum} đã giao thành công`;
          type = 'ORDER_DELIVERED';
        } else if (status === 'REJECTED') {
          title = `Cửa hàng từ chối nhận đơn #${orderNum}`;
          type = 'ORDER_CANCELLED';
        } else if (status === 'CANCELLED') {
          title = `Đơn hàng #${orderNum} đã bị hủy`;
          type = 'ORDER_CANCELLED';
        } else if (['SHIPPING', 'OUT_FOR_DELIVERY'].includes(status)) {
          title = `Tài xế đang giao đơn hàng #${orderNum} đến bạn`;
        } else if (status === 'CONFIRMED') {
          title = `Cửa hàng đã xác nhận đơn hàng #${orderNum}`;
        } else if (status === 'PREPARING' || status === 'PROCESSING') {
          title = `Cửa hàng đang chuẩn bị đơn hàng #${orderNum}`;
        } else if (status === 'READY_FOR_DELIVERY' || status === 'READY') {
          title = `Đơn hàng #${orderNum} đã sẵn sàng giao hàng`;
        } else if (status === 'DELIVERY_FAILED') {
          title = `Đơn hàng #${orderNum} giao hàng chưa thành công`;
        }

        if (!acceptOrderEvent(type, payload)) return;
        if (type === 'ORDER_CANCELLED') playCancelChime();

        const refundContactNotice = status === 'REJECTED' &&
          !['COD', 'CASH_ON_DELIVERY'].includes(String(payload.order?.paymentMethod || '').toUpperCase()) &&
          ['PAID', 'REFUND_PENDING'].includes(String(payload.order?.paymentStatus || '').toUpperCase())
          ? 'Đơn hàng đã thanh toán chuyển khoản bị từ chối. Tiền hoàn sẽ được cửa hàng chi trả qua PayOS về tài khoản ngân hàng đã xác minh của bạn.'
          : '';
        const rejectionMessage = refundContactNotice
          ? [payload.reason || payload.cancellationReason, refundContactNotice].filter(Boolean).join('\n')
          : payload.reason || payload.cancellationReason;

        const newNotif: AppNotification = {
          id: orderEventKey(type, payload),
          type,
          roleScope: 'CUSTOMER',
          title,
          orderNumber: orderNum,
          orderId,
          productName: payload.order.items?.[0]?.productName || payload.productName || 'Đơn hàng của bạn',
          itemsSummary: resolveItemsSummary(payload.order),
          quantity: payload.order.items?.[0]?.quantity,
          totalAmount: payload.order.totalAmount,
          customerName: payload.customerName || payload.order?.customerName,
          customerPhone: payload.customerPhone || payload.order?.customerPhone,
          deliveryAddress: payload.deliveryAddress || payload.order?.deliveryAddress,
          reason: rejectionMessage,
          status,
          isRead: false,
          timestamp: new Date().toISOString(),
        };

        setNotifications((prev) => [newNotif, ...prev.filter((notification) => notification.id !== newNotif.id)]);
        toast.info(refundContactNotice ? rejectionMessage : resolveNotificationMessage(payload, title), { title, duration: notifDuration });
      };

      const handleCancelled = (payload: any) => handleCustomerOrderStatus(normalizeOrderEvent(payload, 'ORDER_CANCELLED'));
      const handleCustomerRefunded = (payload: any) => {
        const orderNum = payload?.orderCode || payload?.orderNumber || (payload?.orderId ? `#${payload.orderId}` : 'đơn hàng');
        const amountStr = payload?.refundAmount ? `${Number(payload.refundAmount).toLocaleString('vi-VN')} ₫` : '';
        const title = 'Hoàn tiền đơn hàng thành công';
        const newNotif: AppNotification = {
          id: `refund_${payload?.obligationId || payload?.orderId || Date.now()}`,
          type: 'ORDER_STATUS_CHANGED',
          roleScope: 'CUSTOMER',
          title,
          orderNumber: orderNum,
          orderId: payload?.orderId,
          totalAmount: payload?.refundAmount,
          reason: 'Khoản hoàn tiền qua PayOS đã được chi trả thành công về tài khoản ngân hàng.',
          status: 'REFUNDED',
          isRead: false,
          timestamp: new Date().toISOString(),
        };
        setNotifications((prev) => [newNotif, ...prev.filter((n) => n.id !== newNotif.id)]);
        toast.success(`Đơn hàng #${orderNum} đã hoàn tiền thành công ${amountStr ? `(${amountStr}) ` : ''}về tài khoản!`, { title, duration: notifDuration });
      };
      const handleCustomerRentalLifecycle = (eventType: AppNotification['type']) => (payload: any) => {
        const data = payload?.data || payload || {};
        const rid = String(data.rentalId || data.id || data.rentalCode || '');
        const code = data.rentalCode || rid || 'thuê nút';
        const titles: Record<string, string> = {
          RENTAL_PAYMENT_CONFIRMED: `Thanh toán thuê nút #${code} thành công`,
          RENTAL_CASH_COLLECTED: `Đã ghi nhận thanh toán tiền mặt hợp đồng #${code}`,
          RENTAL_HANDOVER_COMPLETED: `Đã bàn giao nút cho hợp đồng #${code}`,
          RENTAL_ACTIVATED: `Hợp đồng thuê nút #${code} đã kích hoạt`,
          RENTAL_EXTENDED: `Gia hạn gói thuê nút #${code} thành công`,
          RENTAL_CANCELLED: `Đã hủy hợp đồng thuê nút #${code}`,
          RENTAL_REFUND_PENDING: `Lệnh hoàn cọc #${code} đang chờ đối soát PayOS`,
          RENTAL_REFUNDED: `Đã hoàn tiền cọc hợp đồng #${code}`,
          RENTAL_EXPIRING_SOON: `Gói thuê nút #${code} sắp hết hạn (còn ${data.daysLeft ?? 3} ngày)`,
          RENTAL_EXPIRED: `Gói thuê nút #${code} đã hết hạn`,
          RENTAL_OVERDUE: `Gói thuê nút #${code} quá hạn ${data.overdueDays ?? 1} ngày`,
        };
        const title = titles[eventType] || `Cập nhật hợp đồng thuê nút #${code}`;
        const refundAmt = Number(data.refundAmount || 0);
        const refundStr = refundAmt > 0 ? ` · Hoàn ${refundAmt.toLocaleString('vi-VN')} ₫` : '';
        const newNotif: AppNotification = {
          id: (RENTAL_STORE_EVENTS as readonly string[]).includes(eventType) ? 'rental_event:' + String(data.eventId || eventType + ':' + rid) : `${eventType}:${rid || Date.now()}`,
          type: eventType,
          roleScope: 'CUSTOMER',
          title,
          orderId: rid,
          orderNumber: code,
          totalAmount: data.refundAmount ?? data.totalAmount,
          reason:
            data.message ||
            (eventType === 'RENTAL_CANCELLED'
              ? refundAmt > 0
                ? `Hoàn 100% tiền thuê + cọc${refundStr}`
                : `Hợp đồng #${code} đã được hủy.`
              : eventType === 'RENTAL_REFUND_PENDING'
                ? `Cửa hàng đã gửi lệnh hoàn cọc${refundStr}. Hệ thống đang đối soát chi trả PayOS.`
                : eventType === 'RENTAL_REFUNDED'
                  ? `Đã hoàn tất chi trả tiền cọc${refundStr}.`
                  : data.effectiveExpiresAt
                    ? `Hạn dùng: ${new Date(data.effectiveExpiresAt).toLocaleDateString('vi-VN')}`
                    : undefined),
          isRead: false,
          timestamp: new Date().toISOString(),
        };
        setNotifications((prev) => [newNotif, ...prev.filter((n) => n.id !== newNotif.id)]);
        toast.info(newNotif.reason || title, { title, duration: notifDuration });
      };

      const onRentalPayConfirmed = handleCustomerRentalLifecycle('RENTAL_PAYMENT_CONFIRMED');
      const onRentalCashCollected = handleCustomerRentalLifecycle('RENTAL_CASH_COLLECTED');
      const onRentalHandedOver = handleCustomerRentalLifecycle('RENTAL_HANDOVER_COMPLETED');
      const onRentalActivated = handleCustomerRentalLifecycle('RENTAL_ACTIVATED');
      const onRentalExtended = handleCustomerRentalLifecycle('RENTAL_EXTENDED');
      const onRentalCancelled = handleCustomerRentalLifecycle('RENTAL_CANCELLED');
      const onRentalRefundPending = handleCustomerRentalLifecycle('RENTAL_REFUND_PENDING');
      const onRentalRefunded = handleCustomerRentalLifecycle('RENTAL_REFUNDED');
      const onRentalExpiringSoon = handleCustomerRentalLifecycle('RENTAL_EXPIRING_SOON');
      const onRentalExpired = handleCustomerRentalLifecycle('RENTAL_EXPIRED');
      const onRentalOverdue = handleCustomerRentalLifecycle('RENTAL_OVERDUE');

      const handleLocalEvent = (event: Event) => {
        const { type, payload } = (event as CustomEvent).detail;
        if (type === 'ORDER_CREATED') handleCustomerOrderCreated(payload);
        else if (type === 'ORDER_CANCELLED') handleCancelled(payload);
        else if (type === 'ORDER_REFUNDED') handleCustomerRefunded(payload);
        else handleCustomerOrderStatus(payload);
      };
      const handleLocalPopupEvent = (event: Event) => {
        const detail = (event as CustomEvent)?.detail;
        if (detail) handleDeviceFaultAlert(detail);
      };
      const handleWarrantySocket = (payload: any) => {
        const deviceId = String(payload?.deviceId || payload?.button?.deviceId || '').trim();
        if (!deviceId) return;
        handleDeviceFaultAlert({
          deviceId,
          alertType: payload?.faultCode || 'HARDWARE_FAULT',
          buttonName: payload?.button?.customName || deviceId,
          storeId: payload?.storeId,
          message:
            payload?.inspectionNote ||
            `Phiếu bảo hành #${payload?.ticketCode || payload?.id || ''} cho nút ${deviceId} vừa được cập nhật (${payload?.status || 'PENDING'}).`,
        });
      };
      window.addEventListener(ORDER_EVENT, handleLocalEvent);
      window.addEventListener('smart-order:device-fault-popup', handleLocalPopupEvent);

      socket.on('ORDER_CREATED', handleCustomerOrderCreated);
      socket.on('order:created', handleCustomerOrderCreated);
      socket.on('ORDER_STATUS_CHANGED', handleCustomerOrderStatus);
      socket.on('ORDER_DELIVERED', handleCustomerOrderStatus);
      socket.on('ORDER_CANCELLED', handleCancelled);
      socket.on('order:cancelled', handleCancelled);
      socket.on('ORDER_REFUNDED', handleCustomerRefunded);
      socket.on('order:refunded', handleCustomerRefunded);
      socket.on('RENTAL_PAYMENT_CONFIRMED', onRentalPayConfirmed);
      socket.on('RENTAL_CASH_COLLECTED', onRentalCashCollected);
      socket.on('RENTAL_HANDOVER_COMPLETED', onRentalHandedOver);
      socket.on('RENTAL_ACTIVATED', onRentalActivated);
      socket.on('RENTAL_EXTENDED', onRentalExtended);
      socket.on('RENTAL_CANCELLED', onRentalCancelled);
      socket.on('RENTAL_REFUND_PENDING', onRentalRefundPending);
      socket.on('RENTAL_REFUNDED', onRentalRefunded);
      socket.on('RENTAL_EXPIRING_SOON', onRentalExpiringSoon);
      socket.on('RENTAL_EXPIRED', onRentalExpired);
      socket.on('RENTAL_OVERDUE', onRentalOverdue);
      socket.on('DEVICE_FAULT_ALERT', handleDeviceFaultAlert);
      socket.on('ORDER_CREATION_FAILED', handleOrderCreationFailed);
      socket.on('WARRANTY_TICKET_CREATED', handleWarrantySocket);
      socket.on('WARRANTY_TICKET_UPDATED', handleWarrantySocket);
      socket.on('device:offline', handleDeviceOffline);

      return () => {
        try { if (typeof unsubRentals === "function") unsubRentals(); } catch (_) { }
        window.removeEventListener(ORDER_EVENT, handleLocalEvent);
        window.removeEventListener('smart-order:device-fault-popup', handleLocalPopupEvent);
        socket.off('ORDER_CREATED', handleCustomerOrderCreated);
        socket.off('order:created', handleCustomerOrderCreated);
        socket.off('ORDER_STATUS_CHANGED', handleCustomerOrderStatus);
        socket.off('ORDER_DELIVERED', handleCustomerOrderStatus);
        socket.off('ORDER_CANCELLED', handleCancelled);
        socket.off('order:cancelled', handleCancelled);
        socket.off('ORDER_REFUNDED', handleCustomerRefunded);
        socket.off('order:refunded', handleCustomerRefunded);
        socket.off('RENTAL_PAYMENT_CONFIRMED', onRentalPayConfirmed);
        socket.off('RENTAL_CASH_COLLECTED', onRentalCashCollected);
        socket.off('RENTAL_HANDOVER_COMPLETED', onRentalHandedOver);
        socket.off('RENTAL_ACTIVATED', onRentalActivated);
        socket.off('RENTAL_EXTENDED', onRentalExtended);
        socket.off('RENTAL_CANCELLED', onRentalCancelled);
        socket.off('RENTAL_REFUND_PENDING', onRentalRefundPending);
        socket.off('RENTAL_REFUNDED', onRentalRefunded);
        socket.off('RENTAL_EXPIRING_SOON', onRentalExpiringSoon);
        socket.off('RENTAL_EXPIRED', onRentalExpired);
        socket.off('RENTAL_OVERDUE', onRentalOverdue);
        socket.off('DEVICE_FAULT_ALERT', handleDeviceFaultAlert);
        socket.off('ORDER_CREATION_FAILED', handleOrderCreationFailed);
        socket.off('WARRANTY_TICKET_CREATED', handleWarrantySocket);
        socket.off('WARRANTY_TICKET_UPDATED', handleWarrantySocket);
        socket.off('device:offline', handleDeviceOffline);
      };
    }

    // ========================================================
    // C. ADMIN SOCKET LISTENERS (System, Store approvals ONLY)
    // ========================================================
    else if (isAdmin) {
      const handleStoreRegistered = (payload: any) => {
        const storeName = payload.name || payload.storeName || 'Cửa hàng mới';
        const newNotif: AppNotification = {
          id: `notif_rt_admin_st_${Date.now()}`,
          type: 'STORE_PENDING',
          roleScope: 'ADMIN',
          title: `Cửa hàng đăng ký mới: ${storeName}`,
          storeName,
          productName: `Điểm bán mới đang chờ quản trị viên phê duyệt hồ sơ`,
          status: 'PENDING_APPROVAL',
          isRead: false,
          timestamp: new Date().toISOString(),
        };

        setNotifications((prev) => [newNotif, ...prev]);
        toast.info(`Cửa hàng "${storeName}" vừa đăng ký, đang chờ phê duyệt mở điểm bán!`, {
          title: '🏪 Điểm bán mới chờ duyệt',
          duration: 7000,
        });
      };

      const handleWithdrawalRequested = (payload: any) => {
        const amount = Number(payload.amount || 0);
        const storeName = payload.storeName || 'Cửa hàng';
        const newNotif: AppNotification = {
          id: `notif_rt_admin_w_${Date.now()}`,
          type: 'WITHDRAWAL_PENDING',
          roleScope: 'ADMIN',
          title: `Yêu cầu rút tiền: ${amount.toLocaleString('vi-VN')}₫`,
          storeName,
          productName: `${storeName} vừa tạo yêu cầu rút tiền về tài khoản ngân hàng`,
          totalAmount: amount,
          status: 'PENDING',
          isRead: false,
          timestamp: new Date().toISOString(),
        };

        setNotifications((prev) => [newNotif, ...prev]);
        toast.warning(`${storeName} vừa yêu cầu rút ${amount.toLocaleString('vi-VN')}₫!`, {
          title: '💳 Yêu cầu rút tiền mới',
          duration: 7000,
        });
      };

      const handleAdminRefundSettled = (payload: any) => {
        const oblId = payload?.obligationId ? `#${payload.obligationId}` : '';
        const orderCode = payload?.orderCode || payload?.orderNumber || '';
        const amountStr = payload?.refundAmount ? `${Number(payload.refundAmount).toLocaleString('vi-VN')} ₫` : '';
        const title = 'Đối soát hoàn tiền thành công';
        const newNotif: AppNotification = {
          id: `admin_refund_${payload?.obligationId || payload?.orderId || Date.now()}`,
          type: 'SYSTEM',
          roleScope: 'ADMIN',
          title,
          orderNumber: orderCode,
          orderId: payload?.orderId,
          totalAmount: payload?.refundAmount,
          reason: `Nghĩa vụ hoàn tiền ${oblId} (${amountStr}) cho đơn ${orderCode} đã đối soát và tất toán thành công qua PayOS.`,
          status: 'REFUNDED',
          isRead: false,
          timestamp: new Date().toISOString(),
        };
        setNotifications((prev) => [newNotif, ...prev.filter((n) => n.id !== newNotif.id)]);
        toast.success(`Nghĩa vụ ${oblId} (${orderCode}) đã đối soát tất toán thành công!`, { title, duration: 6000 });
      };

      socket.on('STORE_REGISTERED', handleStoreRegistered);
      socket.on('store:registered', handleStoreRegistered);
      socket.on('WITHDRAWAL_REQUESTED', handleWithdrawalRequested);
      socket.on('withdrawal:requested', handleWithdrawalRequested);
      socket.on('ORDER_REFUNDED', handleAdminRefundSettled);
      socket.on('order:refunded', handleAdminRefundSettled);
      socket.on('DEVICE_FAULT_ALERT', handleDeviceFaultAlert);

      return () => {
        try { if (typeof unsubRentals === "function") unsubRentals(); } catch (_) { }
        socket.off('STORE_REGISTERED', handleStoreRegistered);
        socket.off('store:registered', handleStoreRegistered);
        socket.off('WITHDRAWAL_REQUESTED', handleWithdrawalRequested);
        socket.off('withdrawal:requested', handleWithdrawalRequested);
        socket.off('ORDER_REFUNDED', handleAdminRefundSettled);
        socket.off('order:refunded', handleAdminRefundSettled);
        socket.off('DEVICE_FAULT_ALERT', handleDeviceFaultAlert);
      };
    }
  }, [playOrderChime, playCancelChime, announceStoreOrder, user, storeId, isAdmin, isStore, isCustomer]);

  const unreadCount = useMemo(() => {
    return notifications.filter((n) => !n.isRead).length;
  }, [notifications]);

  // Dynamic Tabs based on Active Role
  const roleTabs = useMemo(() => {
    if (isAdmin) {
      return [
        { key: 'ALL', label: 'Tất cả' },
        { key: 'STORES', label: 'Duyệt cửa hàng' },
        { key: 'WITHDRAWALS', label: 'Rút tiền' },
      ];
    }
    if (isCustomer) {
      return [
        { key: 'ALL', label: 'Tất cả' },
        { key: 'DELIVERING', label: 'Đang xử lý / Giao' },
        { key: 'COMPLETED', label: 'Đã nhận / Hủy' },
      ];
    }
    return [
      { key: 'ALL', label: 'Tất cả' },
      { key: 'NEW_ORDER', label: 'Đơn mới' },
      { key: 'DELIVERED', label: 'Hoàn thành' },
      { key: 'CANCELLED', label: 'Đơn hủy' },
    ];
  }, [isAdmin, isCustomer]);

  const filteredNotifications = useMemo(() => {
    if (activeTab === 'ALL') return notifications;

    if (isAdmin) {
      if (activeTab === 'STORES') return notifications.filter((n) => n.type === 'STORE_PENDING');
      if (activeTab === 'WITHDRAWALS') return notifications.filter((n) => n.type === 'WITHDRAWAL_PENDING');
    }

    if (isCustomer) {
      if (activeTab === 'DELIVERING') {
        return notifications.filter((n) => ['ORDER_CREATED', 'ORDER_STATUS_CHANGED'].includes(n.type));
      }
      if (activeTab === 'COMPLETED') {
        return notifications.filter((n) => ['ORDER_DELIVERED', 'ORDER_CANCELLED'].includes(n.type));
      }
    }

    if (isStore) {
      if (activeTab === 'NEW_ORDER') return notifications.filter((n) => n.type === 'ORDER_CREATED');
      if (activeTab === 'DELIVERED') return notifications.filter((n) => n.type === 'ORDER_DELIVERED');
      if (activeTab === 'CANCELLED') return notifications.filter((n) => n.type === 'ORDER_CANCELLED');
    }

    return notifications;
  }, [notifications, activeTab, isAdmin, isCustomer, isStore]);

  const markAllAsRead = (e: React.MouseEvent) => {
    e.stopPropagation();
    setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
    void notificationsService.markAllAsRead().catch(() => { });
  };

  const handleNotificationClick = (notif: AppNotification) => {
    setNotifications((prev) =>
      prev.map((n) => (n.id === notif.id ? { ...n, isRead: true } : n))
    );
    if (notif.dbNotificationId && !notif.isRead) {
      void notificationsService.markAsRead(notif.dbNotificationId).catch(() => { });
    }
    setIsOpen(false);

    if (isAdmin) {
      const targetId = (notif as any).rentalId || notif.storeId || notif.orderId || '';
      if (notif.type === 'STORE_PENDING') {
        navigate(`/admin/dashboard?tab=STORES${notif.storeId ? `&id=${encodeURIComponent(notif.storeId)}` : ''}`);
        return;
      }
      if (notif.type === 'WITHDRAWAL_PENDING') {
        navigate(`/admin/dashboard?tab=WITHDRAWALS${targetId ? `&id=${encodeURIComponent(targetId)}` : ''}`);
        return;
      }
      if (['DEPOSIT_REFUND_APPROVED', 'DEPOSIT_REFUND_COMPLETED'].includes(notif.type)) {
        navigate(`/admin/refunds?tab=DEPOSIT_REFUNDS${targetId ? `&id=${encodeURIComponent(targetId)}` : ''}`);
        return;
      }
      navigate('/admin/dashboard');
      return;
    }

    if (isStore) {
      const storeRentalTypes = new Set<string>([
        ...RENTAL_STORE_EVENTS,
        'RENTAL_BUTTON_ORDER',
        'DEPOSIT_REFUND_COMPLETED',
        'DEPOSIT_REFUND_APPROVED',
        'RENTAL_ACTIVATED',
        'RENTAL_EXTENDED',
        'RENTAL_EXPIRING_SOON',
        'RENTAL_EXPIRED',
        'RENTAL_OVERDUE',
      ]);
      if (storeRentalTypes.has(notif.type)) {
        const rId = (notif as any).rentalId || notif.orderId;
        navigate(`/store/button-orders${rId ? `?id=${encodeURIComponent(String(rId))}` : ''}`);
        return;
      }
      if (notif.type === 'ORDER_REFUND_REQUIRED' || (['ORDER_REFUNDED', 'ORDER_CANCELLED'].includes(notif.type) && /hoàn tiền|đối soát/i.test(`${notif.title} ${notif.itemsSummary || ''}`))) {
        navigate('/store/refunds');
        return;
      }
      if (['STORE_MISSED_IOT_ORDER', 'STORE_SUBSCRIPTION_EXPIRED'].includes(notif.type)) {
        navigate('/store/service-plans');
        return;
      }
      if (['DEVICES_ALLOCATED', 'DEVICE_OFFLINE', 'DEVICE_INACTIVE', 'LOW_BATTERY', 'DEVICE_FAULT_ALERT'].includes(notif.type)) {
        navigate('/store/devices');
        return;
      }
      const storeParams = new URLSearchParams();
      if (notif.orderId) storeParams.set('id', notif.orderId);
      if (notif.orderNumber) storeParams.set('order', notif.orderNumber);
      const qs = storeParams.toString();
      navigate(`/store/dashboard${qs ? `?${qs}` : ''}`);
      return;
    }

    if (isCustomer) {
      if ((RENTAL_STORE_EVENTS as readonly string[]).includes(notif.type) || ['DEPOSIT_REFUND_COMPLETED', 'RENTAL_EXPIRED', 'RENTAL_RETURN_REQUESTED', 'DEPOSIT_REFUND_APPROVED', 'RENTAL_PAYMENT_CONFIRMED', 'RENTAL_ACTIVATED', 'RENTAL_EXTENDED', 'RENTAL_CANCELLED', 'RENTAL_REFUND_PENDING', 'RENTAL_REFUNDED', 'RENTAL_EXPIRING_SOON', 'RENTAL_OVERDUE'].includes(notif.type)) {
        const rId = (notif as any).rentalId || notif.orderId;
        navigate(`/customer/rentals${rId ? `?id=${encodeURIComponent(rId)}` : ''}`);
        return;
      }
      if (notif.type === 'ORDER_CREATION_FAILED') {
        if (notif.status === 'DELIVERY_ADDRESS_REQUIRED' || notif.status === 'ADDRESS_OUTSIDE_DELIVERY_AREA') {
          navigate('/customer/profile?tab=ADDRESSES');
        } else {
          navigate('/customer/home');
        }
        return;
      }
      if (['ORDER_REJECTED_STORE_INACTIVE', 'DELIVERY_INELIGIBLE', 'DEVICE_OFFLINE', 'DEVICE_INACTIVE', 'LOW_BATTERY', 'DEVICE_FAULT_ALERT'].includes(notif.type)) {
        navigate('/customer/home');
        return;
      }
      const custParams = new URLSearchParams();
      if (notif.orderId) {
        custParams.set('id', notif.orderId);
        custParams.set('orderId', notif.orderId);
      }
      if (notif.orderNumber) custParams.set('order', notif.orderNumber);
      navigate(`/customer/orders?${custParams.toString()}`);
      return;
    }
  };

  return (
    <div ref={containerRef} className="relative inline-block text-left">
      {/* 1. BELL BUTTON ICON */}
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        className={`p-2 rounded-lg transition-[background-color,color,transform] duration-150 active:scale-95 relative group cursor-pointer ${isOpen
            ? 'bg-slate-100 text-slate-900 dark:bg-zinc-800 dark:text-white'
            : 'text-slate-500 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-zinc-800'
          }`}
        title="Thông báo hệ thống theo vai trò"
        aria-label="Thông báo"
      >
        <Bell
          className={`w-4 h-4 transition-transform duration-150 ${unreadCount > 0 ? 'text-slate-700 dark:text-zinc-200' : ''
            } group-hover:scale-105`}
        />

        {/* Unread Counter Badge */}
        {unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[17px] h-[17px] px-1 rounded-full bg-rose-500 text-white text-[9px] font-bold flex items-center justify-center shadow-xs tabular-nums ring-2 ring-white dark:ring-[#0B0F17]">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {/* 2. POPOVER PANEL (Origin-aware scale from trigger per Emil Kowalski craft) */}
      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: -4 }}
            animate={{
              opacity: 1,
              scale: 1,
              y: 0,
              transition: { duration: 0.16, ease: [0.23, 1, 0.32, 1] },
            }}
            exit={{
              opacity: 0,
              scale: 0.97,
              y: -3,
              transition: { duration: 0.11, ease: [0.23, 1, 0.32, 1] },
            }}
            className="origin-top-right fixed right-4 top-16 mt-2 sm:absolute sm:right-0 sm:top-full w-[390px] max-w-[calc(100vw-2rem)] max-h-[calc(100dvh-5rem)] z-[90] bg-white dark:bg-[#0c121e] border border-slate-200/90 dark:border-zinc-800 rounded-xl shadow-xl overflow-hidden flex flex-col"
          >
            {/* Header: Row 1 */}
            <div className="px-4 pt-3.5 pb-2.5 flex items-center justify-between border-b border-slate-100 dark:border-zinc-800/80">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Thông báo
                </h3>
                <span className="text-[10px] font-medium font-mono px-2 py-0.5 rounded-full bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300">
                  {isAdmin ? 'Quản trị viên' : isStore ? 'Cửa hàng' : 'Khách hàng'}
                </span>
              </div>
              {notifications.length > 0 && (
                <button
                  type="button"
                  onClick={markAllAsRead}
                  disabled={unreadCount === 0}
                  className={`text-xs font-medium transition-colors ${unreadCount > 0
                      ? 'text-[#0E6BA8] dark:text-sky-400 hover:underline cursor-pointer'
                      : 'text-slate-400 dark:text-zinc-600 cursor-default'
                    }`}
                >
                  Đánh dấu đã đọc
                </button>
              )}
            </div>

            {/* Header: Row 2 (Role-Specific Underlined Tabs) */}
            <div className="flex gap-4 px-4 border-b border-slate-100 dark:border-zinc-800 text-xs font-medium pt-2">
              {roleTabs.map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setActiveTab(tab.key)}
                  className={`pb-2.5 transition-colors cursor-pointer whitespace-nowrap ${activeTab === tab.key
                      ? 'text-[#0F172A] dark:text-white border-b-2 border-[#0F172A] dark:border-white font-semibold'
                      : 'text-slate-500 hover:text-slate-800 dark:text-zinc-400 dark:hover:text-zinc-200'
                    }`}
                >
                  {tab.label}
                  {tab.key === 'ALL' && ` (${notifications.length})`}
                </button>
              ))}
            </div>

            {/* Notification Flat List Body */}
            <div className="min-h-0 divide-y divide-slate-100 dark:divide-zinc-800 max-h-[380px] overflow-y-auto custom-scrollbar">
              {filteredNotifications.length === 0 ? (
                <div className="py-12 px-4 text-center space-y-1.5">
                  <div className="w-10 h-10 mx-auto rounded-full bg-slate-100 dark:bg-zinc-800 text-slate-400 dark:text-zinc-500 flex items-center justify-center">
                    <Inbox className="w-5 h-5 stroke-[1.5]" />
                  </div>
                  <p className="text-xs font-semibold text-slate-700 dark:text-zinc-300">
                    Không có thông báo nào
                  </p>
                  <p className="text-[11px] text-slate-400 dark:text-zinc-500">
                    {isAdmin
                      ? 'Các yêu cầu duyệt đại lý và lệnh rút tiền sẽ hiển thị tại đây.'
                      : isStore
                        ? 'Các đơn hàng mới và thông báo kho nút bấm sẽ hiển thị tại đây.'
                        : 'Cập nhật trạng thái các đơn hàng của bạn sẽ hiển thị tại đây.'}
                  </p>
                </div>
              ) : (
                filteredNotifications.map((notif) => {
                  const isStorePending = notif.type === 'STORE_PENDING';
                  const isWithdPending = notif.type === 'WITHDRAWAL_PENDING';
                  const isDevice = notif.type === 'DEVICES_ALLOCATED' || notif.type === 'DEVICE_ASSIGNED';
                  const isDeviceHealthAlert = ['DEVICE_OFFLINE', 'DEVICE_INACTIVE', 'LOW_BATTERY', 'DEVICE_FAULT_ALERT'].includes(notif.type);
                  const isDeviceOffline = notif.type === 'DEVICE_OFFLINE' || notif.type === 'DEVICE_FAULT_ALERT';
                  const isNewOrder = notif.type === 'ORDER_CREATED';
                  const isDelivered = notif.type === 'ORDER_DELIVERED';
                  const isCancel = notif.type === 'ORDER_CANCELLED';
                  const isStoreAlert = ['STORE_MISSED_IOT_ORDER', 'STORE_SUBSCRIPTION_EXPIRED', 'ORDER_REJECTED_STORE_INACTIVE', 'DELIVERY_INELIGIBLE', 'RENTAL_EXPIRED'].includes(notif.type);
                  const isRefundSuccess = notif.type === 'DEPOSIT_REFUND_COMPLETED' || notif.type === 'DEPOSIT_REFUND_APPROVED';

                  return (
                    <div
                      key={notif.id}
                      onClick={() => handleNotificationClick(notif)}
                      className={`px-4 py-3 hover:bg-slate-50/80 dark:hover:bg-zinc-800/40 transition-colors flex gap-3 items-start cursor-pointer relative ${!notif.isRead ? 'bg-slate-50/40 dark:bg-zinc-900/30' : ''
                        }`}
                    >
                      {/* Left Icon */}
                      <div
                        className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 mt-0.5 ${isDeviceOffline
                            ? 'bg-rose-50 text-rose-600 dark:bg-rose-950/40 dark:text-rose-400'
                            : isDeviceHealthAlert || isStorePending || isStoreAlert
                              ? 'bg-amber-50 text-amber-600 dark:bg-amber-950/40 dark:text-amber-400'
                              : isWithdPending
                                ? 'bg-sky-50 text-sky-600 dark:bg-sky-950/40 dark:text-sky-400'
                                : isDevice
                                  ? 'bg-blue-50 text-[#0E6BA8] dark:bg-blue-950/40 dark:text-sky-400'
                                  : isDelivered || isRefundSuccess
                                    ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400'
                                    : isNewOrder
                                      ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400'
                                      : isCancel
                                        ? 'bg-rose-50 text-rose-500 dark:bg-rose-950/40 dark:text-rose-400'
                                        : 'bg-slate-100 text-slate-600 dark:bg-zinc-800 dark:text-zinc-300'
                          }`}
                      >
                        {notif.type === 'DEVICE_OFFLINE' ? (
                          <WifiOff className="w-3.5 h-3.5" />
                        ) : isDeviceHealthAlert || isStoreAlert ? (
                          <AlertCircle className="w-3.5 h-3.5" />
                        ) : isStorePending ? (
                          <Store className="w-3.5 h-3.5" />
                        ) : isWithdPending || isRefundSuccess ? (
                          <Wallet className="w-3.5 h-3.5" />
                        ) : isDevice ? (
                          <Cpu className="w-3.5 h-3.5" />
                        ) : isDelivered ? (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        ) : isNewOrder ? (
                          <ShoppingBag className="w-3.5 h-3.5" />
                        ) : isCancel ? (
                          <XCircle className="w-3.5 h-3.5" />
                        ) : (
                          <Truck className="w-3.5 h-3.5" />
                        )}
                      </div>

                      {/* Middle Content */}
                      <div className="flex-1 min-w-0">
                        {/* Row 1: Title & Relative Time */}
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                            {notif.title}
                          </span>
                          <span className="text-[11px] text-slate-400 dark:text-zinc-500 whitespace-nowrap shrink-0">
                            {formatRelativeTime(notif.timestamp)}
                          </span>
                        </div>

                        {/* Row 2: Subtitle / Product info */}
                        <div className={`text-xs text-slate-700 dark:text-zinc-300 font-medium mt-0.5 ${notif.dbNotificationId || isDeviceHealthAlert ? 'whitespace-normal break-words line-clamp-2' : 'truncate'}`}>
                          <span>{notif.itemsSummary || notif.productName || (isStorePending ? 'Chờ phê duyệt' : 'Nhu yếu phẩm')}</span>
                          {!notif.itemsSummary && notif.quantity && notif.quantity > 1 ? ` (${notif.quantity}x)` : ''}
                          {notif.totalAmount !== undefined && (
                            <span className="text-slate-900 dark:text-white font-semibold ml-1.5 tabular-nums">
                              • {notif.totalAmount.toLocaleString('vi-VN')} đ
                            </span>
                          )}
                        </div>

                        {/* Row 3: Secondary Context */}
                        {notif.customerName && <p className="mt-1 text-[11px] text-slate-500 break-words">{notif.customerName}{notif.customerPhone ? ` · ${notif.customerPhone}` : ''}</p>}
                        {notif.deliveryAddress && <p className="mt-1 text-[11px] text-slate-500 whitespace-pre-line break-words">{notif.deliveryAddress}</p>}
                        <div className="text-[11px] text-slate-400 dark:text-zinc-500 mt-0.5 truncate">
                          {notif.type === 'STORE_MISSED_IOT_ORDER' || notif.type === 'STORE_SUBSCRIPTION_EXPIRED' ? (
                            <span className="text-amber-600 dark:text-amber-400 font-medium">Bấm để gia hạn gói dịch vụ cửa hàng ngay →</span>
                          ) : notif.type === 'DEPOSIT_REFUND_COMPLETED' || notif.type === 'DEPOSIT_REFUND_APPROVED' ? (
                            <span className="text-emerald-600 dark:text-emerald-400 font-medium">Bấm để xem hợp đồng & trạng thái hoàn cọc →</span>
                          ) : notif.type === 'ORDER_REJECTED_STORE_INACTIVE' || notif.type === 'DELIVERY_INELIGIBLE' ? (
                            <span className="text-amber-600 dark:text-amber-400 font-medium">Bấm để kiểm tra nút bấm & cửa hàng phục vụ →</span>
                          ) : isStorePending ? (
                            <span className="text-amber-600 dark:text-amber-400 font-medium">Bấm để xem hồ sơ và phê duyệt đại lý →</span>
                          ) : isWithdPending ? (
                            <span className="text-sky-600 dark:text-sky-400 font-medium">Bấm để xem và xử lý lệnh chi tiền →</span>
                          ) : isDeviceHealthAlert ? (
                            <span className="text-amber-600 dark:text-amber-400 font-medium">Bấm để kiểm tra kết nối & pin nút bấm →</span>
                          ) : isDevice ? (
                            <span className="text-[#0E6BA8] dark:text-sky-400 font-medium">Bấm để quản lý kho thiết bị →</span>
                          ) : isCancel ? (
                            notif.reason || 'Khách hủy đơn'
                          ) : isCustomer ? (
                            `Trạng thái: ${notif.status || 'Đang xử lý'}`
                          ) : (
                            `Khách hàng: ${notif.customerName || 'Khách đặt qua nút bấm'}`
                          )}
                        </div>
                      </div>

                      {/* Unread Indicator Dot */}
                      {!notif.isRead && (
                        <div className="shrink-0 mt-2">
                          <span className="w-1.5 h-1.5 rounded-full bg-[#0E6BA8] dark:bg-sky-400 block" />
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {/* Footer */}
            <button
              type="button"
              onClick={() => {
                setIsOpen(false);
                if (isAdmin) {
                  navigate('/admin/dashboard');
                } else if (isStore) {
                  navigate('/store/dashboard');
                } else {
                  navigate('/customer/orders');
                }
              }}
              className="w-full py-2.5 text-center text-xs font-medium text-slate-600 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-white bg-slate-50/60 hover:bg-slate-100 dark:bg-zinc-900/60 dark:hover:bg-zinc-800 border-t border-slate-100 dark:border-zinc-800 block transition-colors cursor-pointer"
            >
              {isAdmin
                ? 'Vào Bảng điều khiển Quản trị Admin →'
                : isStore
                  ? 'Xem tất cả đơn hàng cửa hàng →'
                  : 'Xem lịch sử đơn hàng của tôi →'}
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {urgentPopup && (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-950/55 backdrop-blur-xs p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-zinc-900 border border-amber-200 dark:border-amber-800/70 shadow-2xl overflow-hidden">
            <div className="bg-gradient-to-r from-amber-500 to-orange-500 px-5 py-3.5 text-white flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <AlertCircle className="w-5 h-5 shrink-0" />
                <span className="text-sm font-bold">{urgentPopup.title}</span>
              </div>
              {urgentPopup.deviceId && (
                <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-white/20">
                  {urgentPopup.deviceId}
                </span>
              )}
            </div>
            <div className="p-5 space-y-4">
              <p className="text-sm text-slate-700 dark:text-zinc-200 leading-relaxed">
                {urgentPopup.itemsSummary || 'Thiết bị của bạn cần được kiểm tra hoặc thu hồi bảo hành.'}
              </p>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setNotifications((prev) => prev.map((n) => (n.id === urgentPopup.id ? { ...n, isRead: true } : n)));
                    setUrgentPopup(null);
                  }}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer"
                >
                  Đã hiểu
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setNotifications((prev) => prev.map((n) => (n.id === urgentPopup.id ? { ...n, isRead: true } : n)));
                    setUrgentPopup(null);
                    navigate(isAdmin ? '/admin/dashboard' : isStore ? '/store/devices' : '/customer');
                  }}
                  className="px-4 py-2 rounded-xl text-xs font-semibold bg-[#0E6BA8] text-white hover:bg-[#0B5585] shadow-xs cursor-pointer"
                >
                  Kiểm tra thiết bị
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
