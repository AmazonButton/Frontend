import { bleService, connectBle } from './device-connection';

export const BLE_SERVICE_UUID = '0000fff0-0000-1000-8000-00805f9b34fb';
export const BLE_CHAR_INFO_UUID = '0000fff1-0000-1000-8000-00805f9b34fb';
export const BLE_CHAR_WIFI_UUID = '0000fff2-0000-1000-8000-00805f9b34fb';
export const BLE_CHAR_STATUS_UUID = '0000fff3-0000-1000-8000-00805f9b34fb';
export const BLE_CHAR_SCAN_UUID = '0000fff4-0000-1000-8000-00805f9b34fb';
export const BLE_CHAR_DIAGNOSTICS_UUID = '0000fff5-0000-1000-8000-00805f9b34fb';
export const BLE_CHAR_KEYMAP_UUID = '0000fff6-0000-1000-8000-00805f9b34fb';

export interface NormalizedKeymapProduct {
  id: string;
  productId: string;
  keyNumber?: number;
  name: string;
  price: number;
  unit?: string;
  status: string;
  inStock: boolean;
  isAvailable: boolean;
  stock: number | null;
  isOutOfStock: boolean;
}

export interface NormalizedStoreLink {
  storeId: string;
  storeName: string;
  products: NormalizedKeymapProduct[];
}

export interface KeypadGuideItem {
  keyLabel: string;
  title: string;
  description: string;
  tone: 'sky' | 'amber' | 'emerald' | 'rose' | 'slate';
}

export const KEYPAD_GUIDE_ITEMS: KeypadGuideItem[] = [
  {
    keyLabel: 'Giữ A 5 giây',
    title: 'Bật BLE Provisioning',
    description: 'Mở Bluetooth để cấu hình Wi-Fi & Cloud URL qua Chrome/Edge hoặc App Mobile.',
    tone: 'sky',
  },
  {
    keyLabel: 'Bấm ngắn B',
    title: 'Đổi số lượng mặt hàng',
    description: 'Chọn món (1..9), nhập số lượng (1..99), rồi bấm # để lưu.',
    tone: 'amber',
  },
  {
    keyLabel: 'Bấm ngắn C',
    title: 'Đổi cửa hàng khác',
    description: 'Hiện danh sách cửa hàng (1..9), bấm phím số chọn cửa hàng để đổi ngay (* để thoát).',
    tone: 'sky',
  },
  {
    keyLabel: 'Bấm ngắn D',
    title: 'Tắt / Mở nguồn Pin (Deep Sleep)',
    description: 'Ngắt nguồn Pin & tắt hẳn OLED/Wi-Fi để tiết kiệm pin; bấm D lại để mở nguồn.',
    tone: 'slate',
  },
  {
    keyLabel: 'Bấm 1..9',
    title: 'Đặt hàng 1 chạm',
    description: 'Tự gửi đơn ngay không cần bấm #. Nếu món hết hàng hoặc bị khóa sẽ nháy LED Đỏ.',
    tone: 'emerald',
  },
  {
    keyLabel: 'Bấm *',
    title: 'Hủy đơn trong 2 phút',
    description: 'Hủy đơn vừa đặt trong vòng 2 phút (bấm * → # để xác nhận hủy).',
    tone: 'rose',
  },
  {
    keyLabel: 'Bấm #',
    title: 'Lật trang / Xác nhận',
    description: 'Xem tiếp danh sách món trên OLED hoặc xác nhận khi đổi số lượng / hủy đơn.',
    tone: 'slate',
  },
  {
    keyLabel: 'Giữ D 3 giây',
    title: 'Kiểm tra phần cứng & Báo lỗi',
    description: 'Quét phím kẹt, test 16 phím, giữ A 2s để check Bluetooth BLE và bấm # để báo lỗi về Web/App; giữ * 3s để thoát.',
    tone: 'slate',
  },
];

export function isProductOutOfStock(raw: any): boolean {
  if (!raw || typeof raw !== 'object') return false;
  const status = String(raw.status || 'ACTIVE').toUpperCase();
  const inStock = raw.inStock;
  const isAvailable = raw.isAvailable;
  const rawStock = raw.stock ?? raw.stockQuantity;
  const numericStock =
    rawStock !== undefined && rawStock !== null && rawStock !== ''
      ? Number(rawStock)
      : null;

  return (
    inStock === false ||
    isAvailable === false ||
    (numericStock !== null && Number.isFinite(numericStock) && numericStock <= 0) ||
    status !== 'ACTIVE'
  );
}

export function normalizeKeymapProduct(p: any, idx?: number): NormalizedKeymapProduct {
  const src = p?.product && typeof p.product === 'object' ? { ...p.product, ...p } : p || {};
  const id = String(src.productId ?? src.id ?? '');
  const status = String(src.status || 'ACTIVE').toUpperCase();
  const rawStock = src.stock ?? src.stockQuantity ?? src.inventory?.quantity ?? null;
  const stock =
    rawStock !== undefined && rawStock !== null && rawStock !== '' && Number.isFinite(Number(rawStock))
      ? Number(rawStock)
      : null;
  const inStock = src.inStock !== undefined ? Boolean(src.inStock) : stock === null ? status === 'ACTIVE' : stock > 0;
  const isAvailable = src.isAvailable !== undefined ? Boolean(src.isAvailable) : status === 'ACTIVE';
  const outOfStock =
    inStock === false ||
    isAvailable === false ||
    (stock !== null && stock <= 0) ||
    status !== 'ACTIVE';

  const parsedKey = Number(src.keyNumber ?? src.slot ?? src.key ?? (idx !== undefined ? idx + 1 : 0));

  return {
    id,
    productId: id,
    keyNumber: parsedKey >= 1 && parsedKey <= 9 ? parsedKey : undefined,
    name: String(src.name || src.productName || 'Sản phẩm'),
    price: Number(src.price ?? src.basePrice ?? 0) || 0,
    unit: src.unit ? String(src.unit) : undefined,
    status,
    inStock,
    isAvailable,
    stock,
    isOutOfStock: outOfStock,
  };
}

export function normalizeStoreLink(link: any): NormalizedStoreLink {
  const storeObj = link?.store && typeof link.store === 'object' ? link.store : link || {};
  const storeId = String(link?.storeId ?? storeObj?.storeId ?? storeObj?.id ?? '');
  const storeName = String(link?.storeName ?? storeObj?.name ?? storeObj?.storeName ?? 'Cửa hàng');
  const rawProducts = Array.isArray(link?.products)
    ? link.products
    : Array.isArray(link?.keymapProducts)
      ? link.keymapProducts
      : [];

  return {
    storeId,
    storeName,
    products: rawProducts.map((p: any, i: number) => normalizeKeymapProduct(p, i)),
  };
}

export function validateCloudUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  if (!trimmed) {
    throw new Error('Vui lòng nhập địa chỉ Cloud/LAN URL (ví dụ: http://10.1.151.23:3000).');
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Địa chỉ URL không hợp lệ. Ví dụ hợp lệ: http://10.1.151.23:3000 hoặc https://backend-fae8.onrender.com');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Cloud URL chỉ hỗ trợ giao thức http:// hoặc https://.');
  }
  return `${parsed.protocol}//${parsed.host}${parsed.pathname === '/' ? '' : parsed.pathname}`;
}

async function writeCharacteristicText(characteristic: any, value: string): Promise<void> {
  const bytes = new TextEncoder().encode(value);
  if (typeof characteristic.writeValueWithResponse === 'function') {
    await characteristic.writeValueWithResponse(bytes);
  } else if (typeof characteristic.writeValueWithoutResponse === 'function') {
    await characteristic.writeValueWithoutResponse(bytes);
  } else if (typeof characteristic.writeValue === 'function') {
    await characteristic.writeValue(bytes);
  } else {
    throw new Error('Characteristic BLE không hỗ trợ ghi dữ liệu.');
  }
}

export async function sendBleCloudUrl(server: any, rawUrl: string): Promise<string> {
  const cleanUrl = validateCloudUrl(rawUrl);
  const service = await bleService(server);
  const characteristic = await service.getCharacteristic(BLE_CHAR_WIFI_UUID);
  await writeCharacteristicText(characteristic, `URL:${cleanUrl}`);
  return cleanUrl;
}

export async function syncBleKeymap(server: any, payload = 'SYNC'): Promise<string> {
  const service = await bleService(server);
  const characteristic = await service.getCharacteristic(BLE_CHAR_KEYMAP_UUID);
  await writeCharacteristicText(characteristic, payload);
  try {
    const val = await characteristic.readValue();
    return new TextDecoder().decode(val).trim();
  } catch {
    return 'SYNC_SENT';
  }
}

export async function sendBleDiagnosticsCmd(server: any, command: string): Promise<string> {
  const service = await bleService(server);
  const characteristic = await service.getCharacteristic(BLE_CHAR_DIAGNOSTICS_UUID);
  await writeCharacteristicText(characteristic, command);
  try {
    const val = await characteristic.readValue();
    return new TextDecoder().decode(val).trim();
  } catch {
    return 'OK';
  }
}

export async function pingBleHealth(server: any, timeoutMs = 5000): Promise<string> {
  const service = await bleService(server);
  const characteristic = await service.getCharacteristic(BLE_CHAR_DIAGNOSTICS_UUID);

  return new Promise<string>(async (resolve) => {
    let settled = false;
    let timer: any = null;
    const finish = (val: string) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      try {
        characteristic.removeEventListener?.('characteristicvaluechanged', onNotify);
      } catch {}
      resolve(val);
    };
    const onNotify = (event: any) => {
      const text = new TextDecoder().decode(event?.target?.value || new Uint8Array()).trim();
      if (text.startsWith('HEALTH:')) {
        finish(text);
      }
    };

    try {
      await characteristic.startNotifications?.();
      characteristic.addEventListener?.('characteristicvaluechanged', onNotify);
    } catch {}

    timer = setTimeout(async () => {
      try {
        const val = await characteristic.readValue();
        finish(new TextDecoder().decode(val).trim());
      } catch {
        finish('TIMEOUT');
      }
    }, timeoutMs);

    try {
      await writeCharacteristicText(characteristic, 'PING_HEALTH');
    } catch {
      finish('ERROR');
    }
  });
}

export async function connectBleForKeymap(navigatorValue: any) {
  return connectBle(navigatorValue);
}
