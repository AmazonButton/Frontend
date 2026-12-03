// Activation, ownership and order permission remain server controlled.
// A BLE connection or a successful Wi-Fi write is never an Internet heartbeat.
export const DEVICE_HEARTBEAT_TTL_MS = 120_000;
export const DEVICE_PROLONGED_INACTIVE_MS = 24 * 60 * 60 * 1000;

export function formatInactiveAge(ms: number): string {
  const safeMs = Math.max(0, ms);
  const mins = Math.floor(safeMs / 60_000);
  if (mins < 1) return 'vừa xong';
  if (mins < 60) return `${mins} phút`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} giờ`;
  return `${Math.floor(hours / 24)} ngày`;
}

export interface DeviceInactivityReport {
  eligible: boolean;
  staleHeartbeat: boolean;
  prolongedInactive: boolean;
  lowBattery: boolean;
  batteryLevel: number | null;
  inactiveMs: number | null;
  summary: string | null;
}

export function evaluateDeviceInactivity(device: any, now = Date.now()): DeviceInactivityReport {
  const rawBat = device?.batteryLevel ?? device?.battery;
  const batteryLevel =
    typeof rawBat === 'number' && Number.isFinite(rawBat)
      ? Math.max(0, Math.min(100, rawBat))
      : null;
  const hasMappedProduct = Boolean(
    device?.productId ||
      device?.product?.id ||
      device?.configuration?.productId ||
      device?.products?.length ||
      device?.buttonProducts?.length,
  );
  const expiry = device?.rental?.effectiveExpiresAt;
  const expired = Boolean(expiry && Number.isFinite(Date.parse(expiry)) && Date.parse(expiry) <= now);
  const eligible = Boolean(
    device?.status === 'ACTIVE' &&
      device?.customerId &&
      device.customerId !== 'null' &&
      device?.storeId &&
      hasMappedProduct &&
      device?.customerChildLock !== true &&
      device?.canOrder !== false &&
      device?.inventoryState !== 'RETURN_IN_TRANSIT' &&
      !expired &&
      (!device?.rentalStatus || device.rentalStatus === 'ACTIVE'),
  );

  if (!eligible) {
    return {
      eligible: false,
      staleHeartbeat: false,
      prolongedInactive: false,
      lowBattery: false,
      batteryLevel,
      inactiveMs: null,
      summary: null,
    };
  }

  const seen = Date.parse(device?.lastSeenAt || '');
  const utcAge = now - seen;
  const vnShiftAge = now + 7 * 3_600_000 - seen;
  const effectiveSeenAge = Number.isFinite(seen)
    ? (vnShiftAge >= 0 && vnShiftAge < utcAge ? vnShiftAge : utcAge)
    : NaN;

  if (Number.isFinite(effectiveSeenAge) && effectiveSeenAge >= DEVICE_HEARTBEAT_TTL_MS) {
    return {
      eligible: true,
      staleHeartbeat: true,
      prolongedInactive: effectiveSeenAge >= DEVICE_PROLONGED_INACTIVE_MS,
      lowBattery: batteryLevel !== null && batteryLevel <= 20,
      batteryLevel,
      inactiveMs: effectiveSeenAge,
      summary: `Mất tín hiệu ${formatInactiveAge(effectiveSeenAge)}`,
    };
  }

  const recentHeartbeat =
    Number.isFinite(effectiveSeenAge) &&
    effectiveSeenAge >= 0 &&
    effectiveSeenAge < DEVICE_HEARTBEAT_TTL_MS;

  if (!recentHeartbeat) {
    const anchor = Date.parse(
      device?.installedAt ||
        device?.rental?.startDate ||
        device?.updatedAt ||
        device?.createdAt ||
        '',
    );
    const anchorAge = now - anchor;
    if (Number.isFinite(anchorAge) && anchorAge >= DEVICE_PROLONGED_INACTIVE_MS) {
      return {
        eligible: true,
        staleHeartbeat: false,
        prolongedInactive: true,
        lowBattery: batteryLevel !== null && batteryLevel <= 20,
        batteryLevel,
        inactiveMs: anchorAge,
        summary: `Không hoạt động ${formatInactiveAge(anchorAge)}`,
      };
    }
  }

  return {
    eligible: true,
    staleHeartbeat: false,
    prolongedInactive: false,
    lowBattery: batteryLevel !== null && batteryLevel <= 20,
    batteryLevel,
    inactiveMs: null,
    summary: null,
  };
}

export const LIVE_HARDWARE_SIGNAL_EVENTS = [
  'DEVICE_HEARTBEAT',
  'BUTTON_PRESSING',
  'BUTTON_RELEASED',
  'DEVICE_FAULT_ALERT',
  'DEVICE_TELEMETRY',
  'device:telemetry',
] as const;

export function normalizeHardwareSignalPayload(payload: any, fallbackTime = new Date().toISOString()) {
  if (!payload || !payload.deviceId) return payload;
  const hasTimestamp =
    payload.lastSeenAt !== undefined ||
    payload.occurredAt !== undefined ||
    payload.timestamp !== undefined;
  return hasTimestamp ? payload : { ...payload, lastSeenAt: fallbackTime };
}

export function deviceRuntime(device: any, now = Date.now()) {
  const result = (label: string, hint: string, running = false, canOrder = false) => ({ label, hint, running, canOrder });
  if (device?.status === 'DISABLED') return result('Tạm ngưng', device.canOrderReason || 'Nút đang bị tạm ngưng trên hệ thống.');
  if (device?.status !== 'ACTIVE') return result('Chưa kích hoạt', device?.canOrderReason || 'Kết nối Bluetooth chỉ nhận diện ID, chưa kích hoạt nút.');
  if (!device.customerId) return result('Chờ khách cấu hình', 'Đã có trong kho; khách hàng ghép nối nút, chọn sản phẩm và cấu hình Wi-Fi tại nhà.');
  if (!device.storeId || !(device.productId || device.product?.id || device.configuration?.productId || device.products?.length || device.buttonProducts?.length)) {
    return result('Chưa cấu hình xong', 'Chọn sản phẩm của cửa hàng cấp nút để hoàn tất cấu hình.');
  }
  const expiry = device.rental?.effectiveExpiresAt;
  const expired = expiry && Number.isFinite(Date.parse(expiry)) && Date.parse(expiry) <= now;
  if (device.customerChildLock === true) {
    return result('Khóa trẻ em', device.canOrderReason || 'Khách hàng đang bật khóa trẻ em. Nút vật lý tạm ngừng nhận lệnh đặt hàng.', false, false);
  }
  if (device.canOrder === false || device.inventoryState === 'RETURN_IN_TRANSIT' || expired || (device.rentalStatus && device.rentalStatus !== 'ACTIVE')) {
    return result('Chưa thể đặt hàng', device.canOrderReason || 'Quyền đặt hàng hoặc hợp đồng của nút chưa sẵn sàng.');
  }
  if (device.canOrder !== true) return result('Chờ xác nhận', 'Chưa có xác nhận quyền đặt hàng từ máy chủ. Tải lại để kiểm tra.');
  const seen = Date.parse(device.lastSeenAt || '');
  const utcAge = now - seen;
  const vnShiftAge = now + 7 * 3_600_000 - seen;
  const recentUtc = Number.isFinite(seen) && utcAge >= 0 && utcAge < DEVICE_HEARTBEAT_TTL_MS;
  const recentVnShift = Number.isFinite(seen) && vnShiftAge >= 0 && vnShiftAge < DEVICE_HEARTBEAT_TTL_MS;
  const recent = recentUtc || recentVnShift;
  if (!recent) {
    const health = evaluateDeviceInactivity(device, now);
    if (health.staleHeartbeat && health.summary) {
      return result('Chờ kết nối', `${health.summary} (quá ngưỡng 2 phút). Kiểm tra nguồn pin và Wi-Fi của nút.`, false, true);
    }
    if (health.prolongedInactive && health.summary) {
      return result('Chờ kết nối', `${health.summary} (quá ngưỡng 24 giờ). Kiểm tra nguồn pin và Wi-Fi của nút.`, false, true);
    }
    return result('Chờ kết nối', 'Chưa nhận được tín hiệu Internet gần đây. Kiểm tra nguồn và Wi-Fi của nút.', false, true);
  }
  return result('Đang hoạt động', '', true, true);
}

// REST currently may omit lastSeenAt. Keep observed heartbeat data across GETs,
// while retaining fresh server status, ownership and product configuration.
export function createDeviceTelemetry() {
  const readings = new Map<string, any>();
  const record = (payload: any, now = Date.now()) => {
    const rawTime = payload?.lastSeenAt !== undefined
      ? payload.lastSeenAt
      : (payload?.occurredAt ?? payload?.timestamp);
    const time = Date.parse(rawTime || '');
    if (!payload?.deviceId || !Number.isFinite(time) || time > now) return;
    const previous = readings.get(payload.deviceId);
    if (previous && Date.parse(previous.lastSeenAt) >= time) return;
    const normalizedTime = new Date(time).toISOString();
    const reading: any = { lastSeenAt: typeof rawTime === 'string' && rawTime ? rawTime : normalizedTime };
    const rawBattery = payload.batteryLevel ?? payload.battery;
    if (typeof rawBattery === 'number' && Number.isFinite(rawBattery) && rawBattery >= 0 && rawBattery <= 100) reading.batteryLevel = rawBattery;
    const rawRssi = payload.wifiRSSI ?? payload.wifiRssi ?? payload.rssi;
    if (typeof rawRssi === 'number' && Number.isFinite(rawRssi)) reading.wifiRSSI = rawRssi;
    readings.set(payload.deviceId, reading);
  };
  return {
    record,
    seed(rows: any[], now = Date.now()) {
      if (!Array.isArray(rows)) return;
      for (const row of rows) {
        if (row?.deviceId && row?.lastSeenAt) record(row, now);
      }
    },
    merge<T extends { deviceId: string; lastSeenAt?: string | null }>(rows: T[]): T[] {
      return rows.map(row => {
        const reading = readings.get(row.deviceId);
        const serverTime = Date.parse(row.lastSeenAt || '');
        return reading && (!Number.isFinite(serverTime) || Date.parse(reading.lastSeenAt) >= serverTime) ? { ...row, ...reading } : row;
      });
    },
  };
}
