import type { AuditLog } from '../types';
import { metricNumber } from './dashboard-metrics';

export function parseOverviewStats(body: any) {
  const data = body?.data;
  if (body?.success !== true || !data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Chưa nhận được thống kê hợp lệ.');
  return {
    totalStores: metricNumber(data.totalStores),
    pendingStores: metricNumber(data.pendingStores),
    activeDevices: metricNumber(data.activeButtons ?? data.activeDevices),
    totalDevices: metricNumber(data.totalButtons ?? data.totalDevices),
    totalOrders: metricNumber(data.totalOrders),
    totalGmv: metricNumber(data.totalGmv),
  };
}

export function parseOverviewAuditLogs(body: any): AuditLog[] {
  if (body?.success !== true) throw new Error('Chưa tải được nhật ký hệ thống.');
  const data = body.data;
  let logs: AuditLog[];
  if (Array.isArray(data)) {
    logs = data.map((row: any) => ({ ...row, id: String(row.id), entityId: String(row.entityId ?? '') }));
  } else if (Array.isArray(data?.orderLogs) && Array.isArray(data?.priceLogs)) {
    if ([...data.orderLogs, ...data.priceLogs].some(row => row == null || row.id == null)) throw new Error('Nhật ký hệ thống thiếu mã sự kiện.');
    logs = [
      ...data.orderLogs.map((row: any) => ({
        id: `order:${row.id}`, entity: 'Order', entityId: String(row.orderId ?? ''),
        action: 'ORDER_STATUS_CHANGED', createdAt: row.changedAt,
        user: row.changedBy ? { fullName: row.changedBy } : null,
        newValues: JSON.stringify({ orderNumber: row.orderNumber, fromStatus: row.fromStatus, toStatus: row.toStatus, note: row.note }),
      })),
      ...data.priceLogs.map((row: any) => ({
        id: `price:${row.id}`, entity: 'Product', entityId: String(row.productId ?? ''),
        action: 'PRODUCT_PRICE_CHANGED', createdAt: row.changedAt,
        user: row.changedBy ? { fullName: row.changedBy } : null,
        newValues: JSON.stringify({ productName: row.productName, oldPrice: row.oldPrice, newPrice: row.newPrice, reason: row.reason }),
      })),
    ] as AuditLog[];
  } else throw new Error('Định dạng nhật ký hệ thống chưa hợp lệ.');
  if (logs.some(row => !row.id || row.id === 'undefined' || !row.action || !row.entity || !Number.isFinite(Date.parse(row.createdAt)))) throw new Error('Nhật ký hệ thống thiếu thông tin hợp lệ.');
  return logs.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}
