import { useEffect, useRef } from 'react';
import { getSocket } from '../services/socket';
import { invalidateApiReadCache } from '../services/api';
import { ORDER_EVENT } from '../services/order-events';
import { getApiRetryUntil } from '../services/request-backoff';
import { RENTAL_STORE_EVENTS } from '../services/rental-store-sync';

const events = [
  ...RENTAL_STORE_EVENTS,
  'connect', 'ORDER_CREATED', 'ORDER_STATUS_CHANGED', 'ORDER_CANCELLED',
  'ORDER_PAYMENT_CONFIRMED', 'ORDER_PAYMENT_METHOD_CHANGED', 'ORDER_REFUNDED', 'ORDER_REFUND_REQUIRED', 'ORDER_DELIVERED', 'ORDER_DELIVERY_FAILED',
  'CATALOG_UPDATED', 'CATEGORY_CREATED', 'CATEGORY_UPDATED', 'CATEGORY_DELETED',
  'DISCOUNT_CREATED', 'DISCOUNT_UPDATED', 'DISCOUNT_DELETED',
  'PRODUCT_CREATED', 'PRODUCT_UPDATED',
  'PRODUCT_DELETED', 'PRODUCT_STOCK_CHANGED', 'DEVICES_ALLOCATED_TO_STORE',
  'devices:allocated', 'device:deleted', 'device:product_changed', 'device:configured',
  'DEVICE_CREATED', 'DEVICE_UPDATED', 'DEVICE_DELETED', 'DEVICE_CLAIMED',
  'DEVICE_UNCLAIMED', 'DEVICE_PROVISIONED', 'DEVICE_FACTORY_RESET', 'DEVICE_FAULT_ALERT',
  'WARRANTY_TICKET_CREATED', 'WARRANTY_TICKET_UPDATED', 'KEYPAD_ORDER',
  'STORE_APPROVED', 'STORE_REJECTED', 'STORE_REGISTERED', 'STORE_UPDATED', 'STORE_STATUS_CHANGED', 'STORE_SUBSCRIPTION_UPDATED',
  'WALLET_UPDATED', 'WITHDRAWAL_REQUESTED', 'WITHDRAWAL_UPDATED', 'BANK_VERIFICATION_UPDATED', 'RENTAL_PAID', 'RENTAL_PAYMENT_CONFIRMED', 'RENTAL_CREATED', 'RENTAL_ACTIVATED', 'RENTAL_EXTENDED', 'RENTAL_CANCELLED', 'RENTAL_REFUND_PENDING', 'RENTAL_REFUNDED', 'RENTAL_RETURN_REQUESTED', 'RENTAL_RETURN_CONFIRMED', 'RENTAL_REFUND_UPDATED', 'RENTAL_TERMINATED', 'RENTAL_EXPIRING_SOON', 'RENTAL_EXPIRED', 'RENTAL_OVERDUE',
];

// Refresh the currently visible dashboard only. Bursts coalesce into one read;
// the existing 429 cooldown always takes precedence over automatic refreshing.
export function useDashboardRefresh(
  refresh: () => unknown | Promise<unknown>,
  scope: string,
  pollOnly = false,
) {
  const latest = useRef(refresh);
  latest.current = refresh;
  useEffect(() => {
    let active = true;
    let running = false;
    let queued = false;
    let last = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const request = () => {
      if (!active || document.visibilityState === 'hidden' || getApiRetryUntil()) return;
      if (running) { queued = true; return; }
      if (timer) return;
      timer = setTimeout(async () => {
        timer = null;
        if (!active || document.visibilityState === 'hidden' || getApiRetryUntil()) return;
        running = true;
        last = Date.now();
        invalidateApiReadCache();
        try { await latest.current(); }
        catch { /* The page presents its own fetch error. */ }
        finally {
          running = false;
          if (queued && active) { queued = false; request(); }
        }
      }, Math.max(250, 3000 - (Date.now() - last)));
    };
    const socket = getSocket();
    const windowEvents = ['focus', ORDER_EVENT, 'sob_device_claimed_success', 'storage', 'catalog:changed'];
    if (!pollOnly) {
      events.forEach(event => socket.on(event, request));
      windowEvents.forEach(event => window.addEventListener(event, request));
    }
    const interval = setInterval(request, 30000);
    document.addEventListener('visibilitychange', request);
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
      clearInterval(interval);
      if (!pollOnly) {
        events.forEach(event => socket.off(event, request));
        windowEvents.forEach(event => window.removeEventListener(event, request));
      }
      document.removeEventListener('visibilitychange', request);
    };
  }, [scope, pollOnly]);
}
