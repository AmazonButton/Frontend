// Device identity and ownership always come from the hardware and backend.
export const BLE_SERVICE = '0000fff0-0000-1000-8000-00805f9b34fb';
const BLE_INFO = '0000fff1-0000-1000-8000-00805f9b34fb';
const BLE_WIFI = '0000fff2-0000-1000-8000-00805f9b34fb';
const BLE_STATUS = '0000fff3-0000-1000-8000-00805f9b34fb';
const BLE_SCAN = '0000fff4-0000-1000-8000-00805f9b34fb';
export const DEVICE_SYNC_EVENT = 'sob_device_claimed_success';
export function deviceData(response: any): any {
  if (response?.data?.success === false) throw new Error(response.data.message || 'Máy chủ từ chối thao tác thiết bị.');
  const value = response?.data?.data ?? response?.data;
  if (!value || typeof value !== 'object') throw new Error('Chưa nhận được dữ liệu thiết bị từ máy chủ.');
  return value;
}
export function deviceId(value: unknown): string {
  if (typeof value !== 'string' || !/^[A-Za-z0-9._-]{1,100}$/.test(value)) throw new Error('Chưa đọc được mã thiết bị hợp lệ.');
  return value;
}
export function deviceProductIds(raw: any): string[] {
  const rows = Array.isArray(raw?.products) ? raw.products : Array.isArray(raw?.buttonProducts) ? raw.buttonProducts : [];
  return [...new Set<string>([raw?.productId, raw?.configuration?.productId, raw?.product?.productId, raw?.product?.id,
    ...rows.map((p: any) => p.productId || p.product?.productId || p.product?.id)].filter(Boolean).map(String))];
}
export function normalizeDevice(raw: any): any {
  const row = raw?.products?.[0] || raw?.buttonProducts?.[0];
  const productId = raw?.productId || raw?.configuration?.productId || row?.productId;
  const product = raw?.product || raw?.configuration?.product || (row && productId ? {
    ...row.product, id: String(productId), productId: String(productId), storeId: raw.storeId,
    name: row.productName || row.product?.productName || row.product?.name,
    price: row.price ?? row.product?.basePrice, sku: row.productCode || row.product?.productCode,
  } : null);
  return { ...raw, id: String(raw.id ?? raw.buttonId ?? ''), productId: productId ? String(productId) : null, product };
}
export function assertDeviceScope(raw: any, user: any): any {
  deviceId(raw?.deviceId);
  if (user?.role === 'CUSTOMER') {
    if (!user.customerProfileId || String(raw.customerId || '') !== String(user.customerProfileId)) throw new Error('Thiết bị chưa được ghép nối với tài khoản của bạn. Hãy dùng mã ghép nối do cửa hàng cấp.');
  } else if (['STORE_OWNER', 'SYSTEM_STAFF'].includes(user?.role)) {
    const storeId = user.storeId || user.store?.storeId || user.store?.id || user.ownedStores?.[0]?.storeId;
    const matchesStore = String(raw.storeId || '') === String(storeId) || String(raw.custodyStoreId || '') === String(storeId);
    if (!storeId || !matchesStore) throw new Error('Thiết bị không thuộc lô nút đã phân bổ cho cửa hàng này.');
  } else throw new Error('Tài khoản chưa có quyền kết nối thiết bị.');
  return normalizeDevice(raw);
}
export async function readScopedDevice(client: any, id: string, user: any, options?: { bleConnected?: boolean }) {
  const safeId = encodeURIComponent(deviceId(id));
  let raw: any;
  try {
    raw = deviceData(await client.get(`/devices/${safeId}`));
  } catch (err: any) {
    const status = err?.response?.status;
    if (status === 403 && user?.role === 'CUSTOMER' && options?.bleConnected !== false) {
      raw = deviceData(await client.post(`/devices/${safeId}/ble-claim`, { bleConnected: true }));
    } else {
      throw err;
    }
  }
  if (raw.deviceId !== id) throw new Error('Mã thiết bị từ máy chủ không khớp nút đang kết nối.');
  return assertDeviceScope(raw, user);
}
export async function claimDeviceViaBle(client: any, id: string, user: any, buttonName?: string) {
  if (user?.role !== 'CUSTOMER') throw new Error('Chỉ tài khoản khách hàng mới có thể liên kết nút qua Bluetooth.');
  const raw = deviceData(
    await client.post(`/devices/${encodeURIComponent(deviceId(id))}/ble-claim`, {
      bleConnected: true,
      ...(buttonName?.trim() ? { buttonName: buttonName.trim() } : {}),
    }),
  );
  if (raw.deviceId !== id) throw new Error('Mã thiết bị từ máy chủ không khớp nút đang kết nối.');
  return assertDeviceScope(raw, user);
}
export async function bleService(server: any) {
  if (!server?.connected) throw new Error('Bluetooth đã ngắt. Hãy kết nối lại đúng nút bấm.');
  return server.getPrimaryService(BLE_SERVICE);
}
export async function readBleIdentity(server: any) {
  const service = await bleService(server);
  const characteristic = await service.getCharacteristic(BLE_INFO);
  const text = new TextDecoder().decode(await characteristic.readValue());
  let info: any;
  try { info = JSON.parse(text); } catch { throw new Error('Không đọc được danh tính nút từ Bluetooth. Không dùng tên Bluetooth thay mã thiết bị.'); }
  return { ...info, deviceId: deviceId(info?.deviceId) };
}
function parseWifiList(text: string): string[] {
  return [...new Set(text.split(',').map(item => item.trim()).filter(Boolean))];
}
export async function readBleWifiNetworks(server: any): Promise<string[]> {
  try {
    const service = await bleService(server);
    const characteristic = await service.getCharacteristic(BLE_SCAN);
    const text = new TextDecoder().decode(await characteristic.readValue());
    return parseWifiList(text);
  } catch {
    return [];
  }
}
export async function rescanBleWifiNetworks(server: any): Promise<string[]> {
  const service = await bleService(server);
  const characteristic = await service.getCharacteristic(BLE_SCAN);
  const cmd = new TextEncoder().encode('SCAN');
  if (typeof characteristic.writeValueWithResponse === 'function') await characteristic.writeValueWithResponse(cmd);
  else if (typeof characteristic.writeValueWithoutResponse === 'function') await characteristic.writeValueWithoutResponse(cmd);
  else if (typeof characteristic.writeValue === 'function') await characteristic.writeValue(cmd);
  await new Promise(resolve => setTimeout(resolve, 1600));
  const text = new TextDecoder().decode(await characteristic.readValue());
  return parseWifiList(text);
}
export async function connectBle(navigatorValue: any) {
  if (!navigatorValue?.bluetooth) throw new Error('Trình duyệt chưa hỗ trợ Web Bluetooth. Hãy dùng Chrome hoặc Edge có hỗ trợ Bluetooth.');
  let hardware: any;
  try {
    hardware = await navigatorValue.bluetooth.requestDevice({ filters: [{ services: [BLE_SERVICE] }, { namePrefix: 'BTN' }, { namePrefix: 'SmartOrder' }, { namePrefix: 'SmartButton' }, { namePrefix: 'ESP' }, { namePrefix: 'SOB' }], optionalServices: [BLE_SERVICE] });
  } catch (error: any) {
    throw friendlyBleError(error);
  }
  try {
    let server = hardware.gatt;
    if (!server?.connected) {
      try { server = await hardware.gatt.connect(); }
      catch (error: any) { if (hardware.gatt?.connected) server = hardware.gatt; else throw friendlyBleError(error); }
    }
    const info = await readBleIdentity(server);
    const networks = await readBleWifiNetworks(server);
    return { hardware, server, info, networks };
  } catch (error: any) { if (hardware.gatt?.connected) hardware.gatt.disconnect(); throw friendlyBleError(error); }
}

function friendlyBleError(error: any): Error {
  const msg = String(error?.message || error || '');
  const lower = msg.toLowerCase();
  if (lower.includes('cancel') || lower.includes('chooser')) {
    return new Error('Bạn đã hủy chọn thiết bị Bluetooth. Hãy bấm "Tìm & kết nối Bluetooth" và chọn nút bấm trong danh sách.');
  }
  if (lower.includes('user gesture') || lower.includes('must be handling')) {
    return new Error('Vui lòng bấm trực tiếp vào nút "Tìm & kết nối Bluetooth" trên màn hình để trình duyệt mở hộp thoại kết nối thiết bị.');
  }
  if (lower.includes('adapter') || lower.includes('turned off')) {
    return new Error('Bluetooth trên thiết bị đang tắt hoặc không khả dụng. Vui lòng bật Bluetooth rồi thử lại.');
  }
  if (lower.includes('gatt') || lower.includes('networkerror') || lower.includes('disconnected')) {
    return new Error('Kết nối Bluetooth với nút bấm bị gián đoạn. Hãy giữ nút 5 giây (đèn xanh dương nhấp nháy), tắt Bluetooth trên thiết bị khác rồi chọn lại nút.');
  }
  if (lower.includes('security') || lower.includes('notallowed')) {
    return new Error('Trình duyệt chưa được cấp quyền Bluetooth. Vui lòng cho phép quyền Bluetooth rồi thử lại.');
  }
  if (lower.includes('notsupported')) {
    return new Error('Thiết bị hoặc trình duyệt hiện tại không hỗ trợ Web Bluetooth.');
  }
  return error instanceof Error ? error : new Error(msg || 'Không thể kết nối Bluetooth tới nút bấm.');
}
export async function sendBleWifi(
  server: any,
  expectedDeviceId: string,
  ssid: string,
  password: string,
  onStatus?: (status: string) => void,
) {
  if (!ssid.trim() || /[:\r\n]/.test(ssid) || /[\r\n]/.test(password)) throw new Error('Tên Wi-Fi không được trống, chứa dấu hai chấm hoặc xuống dòng; mật khẩu không được xuống dòng.');
  const identity = await readBleIdentity(server);
  if (identity.deviceId !== expectedDeviceId) throw new Error('Nút Bluetooth khác nút đang cấu hình. Chưa gửi thông tin Wi-Fi.');
  const service = await bleService(server);
  const characteristic = await service.getCharacteristic(BLE_WIFI);

  let statusChar: any = null;
  try {
    statusChar = await service.getCharacteristic(BLE_STATUS);
    await statusChar.startNotifications();
  } catch {
    statusChar = null;
  }

  let cleanup = () => {};
  const verification = new Promise<{ deviceId: string; status: string; ip?: string }>((resolve, reject) => {
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      cleanup();
      fn();
    };
    const timer = setTimeout(() => {
      finish(() => resolve({ deviceId: expectedDeviceId, status: 'CREDENTIALS_SENT' }));
    }, 25000);
    const handleMessage = (msg: string) => {
      if (!msg) return;
      if (msg === 'CHECKING' || msg === 'CONFIG_OK') {
        onStatus?.('Nút đang thử kết nối Wi-Fi để kiểm tra mật khẩu...');
        if (msg === 'CONFIG_OK') {
          setTimeout(() => finish(() => resolve({ deviceId: expectedDeviceId, status: 'CREDENTIALS_SENT' })), 1200);
        }
        return;
      }
      if (msg.startsWith('WIFI_OK')) {
        const ip = msg.split(':')[1] || '';
        finish(() => resolve({ deviceId: expectedDeviceId, status: 'WIFI_CONNECTED', ip }));
        return;
      }
      if (msg.startsWith('WIFI_FAIL')) {
        const errMessage = msg.includes('KHONG_TIM_THAY_SSID')
          ? `Nút không tìm thấy mạng Wi-Fi "${ssid.trim()}" (lưu ý nút chỉ hỗ trợ Wi-Fi 2.4GHz).`
          : 'Đã nhập sai mật khẩu Wi-Fi hoặc không thể kết nối. Vui lòng kiểm tra lại mật khẩu!';
        finish(() => reject(new Error(errMessage)));
      }
    };
    const onValue = (event: any) => {
      handleMessage(new TextDecoder().decode(event?.target?.value).trim());
    };
    let pollTimer: any = null;
    if (statusChar) {
      statusChar.addEventListener('characteristicvaluechanged', onValue);
      pollTimer = setInterval(async () => {
        try {
          const val = await statusChar.readValue();
          handleMessage(new TextDecoder().decode(val).trim());
        } catch {}
      }, 2500);
    }
    cleanup = () => {
      clearTimeout(timer);
      if (pollTimer) clearInterval(pollTimer);
      if (statusChar) {
        try { statusChar.removeEventListener('characteristicvaluechanged', onValue); } catch {}
      }
    };
  });

  // Firmware FFF2 splits at the first colon and saves the remaining bytes as
  // password. WIFI: and a trailing newline would corrupt those credentials.
  const payload = new TextEncoder().encode(`${ssid.trim()}:${password}`);
  try {
    if (typeof characteristic.writeValueWithResponse === 'function') await characteristic.writeValueWithResponse(payload);
    else if (typeof characteristic.writeValue === 'function') await characteristic.writeValue(payload);
    else throw new Error('Nút không hỗ trợ ghi cấu hình Wi-Fi có xác nhận.');
    onStatus?.('Đã gửi thông tin Wi-Fi tới nút, đang chờ nút kiểm tra mật khẩu...');
    return await verification;
  } catch (err: any) {
    cleanup();
    throw friendlyBleError(err);
  }
}
export async function saveDeviceProduct(client: any, id: string, productId: string, user: any, name: string, onSent = () => {}, canContinue = () => true) {
  const before = await readScopedDevice(client, id, user);
  if (!/^[1-9]\d*$/.test(productId)) throw new Error('Chọn sản phẩm hợp lệ.');
  const product = deviceData(await client.get(`/products/${encodeURIComponent(productId)}`));
  if (String(product.productId || product.id) !== productId || String(product.storeId || '') !== String(before.storeId) || product.status !== 'ACTIVE') throw new Error('Sản phẩm không thuộc cửa hàng của nút bấm hoặc đã ngừng bán.');
  if (!canContinue()) throw new Error('Trang hoặc tài khoản đã thay đổi; chưa gửi cấu hình nút.');
  onSent();
  const response = user?.role === 'CUSTOMER'
    ? await client.put(`/devices/${encodeURIComponent(id)}/customer-config`, { productId, buttonName: name.trim(), quantity: 1 })
    : await client.post(`/devices/${encodeURIComponent(id)}/assign-product`, { productId, customName: name.trim() || undefined, quantity: 1 });
  deviceData(response);
  const saved = await readScopedDevice(client, id, user);
  const mapped = deviceProductIds(saved);
  if (String(saved.storeId) !== String(before.storeId) || mapped.length !== 1 || mapped[0] !== productId || Number(saved.products?.[0]?.quantity) !== 1) throw new Error('Yêu cầu đã gửi nhưng chưa xác nhận được sản phẩm đã lưu. Hãy kiểm tra lại thiết bị trước khi gửi tiếp.');
  return saved;
}
export async function saveCustomerDeviceConfig(client: any, id: string, productId: string, quantity: number, name: string, user: any, canContinue = () => true, targetStoreId?: string, targetAddressId?: string) {
  if (user?.role !== 'CUSTOMER' || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 99 || !/^[1-9]\d*$/.test(productId)) throw new Error('Cấu hình nút hoặc số lượng (1-99) chưa hợp lệ.');
  if (name.trim().length > 100) throw new Error('Tên vị trí nút bấm tối đa 100 ký tự.');
  if (targetAddressId && !/^[1-9]\d*$/.test(String(targetAddressId))) throw new Error('Địa chỉ giao hàng được chọn chưa hợp lệ.');
  const before = await readScopedDevice(client, id, user);
  const expectedStoreId = targetStoreId ? String(targetStoreId) : String(before.storeId || '');
  const product = deviceData(await client.get(`/products/${encodeURIComponent(productId)}`));
  if (String(product.productId || product.id) !== productId || String(product.storeId || '') !== expectedStoreId || product.status !== 'ACTIVE') throw new Error('Chỉ chọn sản phẩm đang bán trong cửa hàng đã chọn.');
  if (!canContinue()) throw new Error('Trang hoặc tài khoản đã thay đổi; chưa gửi cấu hình nút.');
  const payload: Record<string, any> = { buttonName: name.trim(), productId, quantity };
  if (targetStoreId && String(targetStoreId) !== String(before.storeId || '')) {
    payload.storeId = targetStoreId;
  }
  if (targetAddressId) {
    payload.addressId = targetAddressId;
  }
  deviceData(await client.put(`/devices/${encodeURIComponent(id)}/customer-config`, payload));
  const saved = await readScopedDevice(client, id, user);
  const ids = deviceProductIds(saved);
  if (String(saved.storeId) !== expectedStoreId || ids.length !== 1 || ids[0] !== productId || Number(saved.products?.[0]?.quantity) !== quantity) throw new Error('Yêu cầu đã gửi nhưng cấu hình đọc lại chưa khớp. Hãy tải lại nút trước khi gửi thêm.');
  return saved;
}
export interface DeviceKeymapSlotPayload {
  keyCode: string;
  storeId: string | number;
  productId: string | number;
  quantity?: number;
  label?: string;
  enabled?: boolean;
}
export async function saveDeviceKeymap(
  client: any,
  id: string,
  payload: {
    activeStoreId?: string | number | null;
    addressId?: string | number | null;
    replaceAll?: boolean;
    keymap: DeviceKeymapSlotPayload[];
  },
) {
  if (!Array.isArray(payload.keymap) || payload.keymap.length < 1 || payload.keymap.length > 9) {
    throw new Error('Cấu hình keymap cần tối thiểu 1 và tối đa 9 phím (1..9).');
  }
  return deviceData(await client.put(`/devices/${encodeURIComponent(id)}/keymap`, payload));
}
export function connectionDraftKey(user: any) { return `sob_device_connection:${user?.id || ''}:${user?.role || ''}:${user?.storeId || user?.customerProfileId || ''}`; }
export function saveConnectionDraft(storage: Storage, user: any, value: any) {
  storage.setItem(connectionDraftKey(user), JSON.stringify({ deviceId: deviceId(value.deviceId) }));
}
export function readConnectionDraft(storage: Storage, user: any): string | null {
  try { return deviceId(JSON.parse(storage.getItem(connectionDraftKey(user)) || 'null')?.deviceId); } catch { return null; }
}
export function rememberBleReceipt(storage: Storage, user: any, raw: any) {
  const current = assertDeviceScope(raw, user);
  storage.setItem(`${connectionDraftKey(user)}:receipt:${current.deviceId}`, JSON.stringify({ deviceId: current.deviceId, buttonId: current.id, storeId: current.storeId, seenAt: new Date().toISOString() }));
}
function readBleReceipt(storage: Storage, user: any, raw: any) {
  try {
    const current = assertDeviceScope(raw, user);
    const saved = JSON.parse(storage.getItem(`${connectionDraftKey(user)}:receipt:${current.deviceId}`) || 'null');
    if (saved?.deviceId === current.deviceId && String(saved.storeId) === String(current.storeId) && String(saved.buttonId) === String(current.id)) {
      return saved;
    }
  } catch {}
  return null;
}
export function hasBleReceipt(storage: Storage, user: any, raw: any) {
  return readBleReceipt(storage, user, raw) !== null;
}
export function bleReceiptSeenAt(storage: Storage, user: any, raw: any): number {
  const saved = readBleReceipt(storage, user, raw);
  if (!saved) return 0;
  const timestamp = Date.parse(saved.seenAt || '');
  return Number.isFinite(timestamp) && timestamp > 0 ? timestamp : 1;
}
export function readDeviceCache(storage: Storage, user: any): any[] {
  try { const rows = JSON.parse(storage.getItem(`${connectionDraftKey(user)}:devices`) || '[]'); return Array.isArray(rows) ? rows.map(raw => assertDeviceScope(raw, user)) : []; } catch { return []; }
}
export function saveDeviceCache(storage: Storage, user: any, rows: any[]) {
  storage.setItem(`${connectionDraftKey(user)}:devices`, JSON.stringify(rows.map(raw => assertDeviceScope(raw, user))));
}
export function upsertScopedDevice(rows: any[], raw: any, user: any) {
  const saved = assertDeviceScope(raw, user);
  return [saved, ...rows.filter(row => row.deviceId !== saved.deviceId)];
}
export async function finishPairedProduct(client: any, raw: any, user: any, storeId: string, productId: string, name: string, canContinue = () => true) {
  const saved = assertDeviceScope(raw, user);
  if (String(saved.storeId) !== String(storeId)) throw new Error('Cửa hàng trả về không khớp với phiên ghép nối.');
  const ids = deviceProductIds(saved);
  // The secure confirmation endpoint upserts a mapping. The documented
  // role-specific mapping endpoint replaces it when an older mapping remains.
  return ids.length === 1 && ids[0] === productId && Number(saved.products?.[0]?.quantity) === 1 ? saved : saveDeviceProduct(client, saved.deviceId, productId, user, name, () => {}, canContinue);
}

// Each resource publishes as soon as it resolves. Concurrent refresh requests
// share a flight and schedule at most one follow-up; disposal blocks old sessions.
export function createDevicePageLoader() {
  let active = true;
  let flight: Promise<void> | null = null;
  let queued: null | Array<() => Promise<unknown>> = null;
  const valid = () => active;
  const run = (jobs: Array<() => Promise<unknown>>): Promise<void> => {
    if (!active) return Promise.resolve();
    if (flight) { queued = jobs; return flight; }
    flight = (async () => {
      let next: typeof jobs | null = jobs;
      while (next && active) { queued = null; await Promise.allSettled(next.map(job => Promise.resolve().then(() => active ? job() : undefined))); next = queued; }
    })().finally(() => { flight = null; });
    return flight;
  };
  return { run, valid, dispose() { active = false; queued = null; } };
}
