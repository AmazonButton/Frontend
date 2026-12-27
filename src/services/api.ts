
import axios from 'axios';
import { apiCooldownError, clearApiCooldown, deferApiRequests, getApiRetryUntil, isUpstreamInfra429, recordRateLimit, throwIfApiCoolingDown } from './request-backoff';

let cachedApiUrlKey = '';
let cachedApiUrlValue = '';

export const resolveApiUrl = (): string => {
  if (typeof window !== 'undefined') {
    try {
      const host = window.location.hostname;
      const search = window.location.search;
      const stored = localStorage.getItem('smart_order_api_url') || '';
      const cacheKey = `${host}|${search}|${stored}`;
      if (cacheKey === cachedApiUrlKey) {
        return cachedApiUrlValue;
      }

      if (search && (search.includes('api=') || search.includes('apiUrl=') || search.includes('backend='))) {
        const urlParams = new URLSearchParams(search);
        const queryApi = urlParams.get('api') || urlParams.get('apiUrl') || urlParams.get('backend');
        if (queryApi) {
          const clean = queryApi.trim().replace(/\/+$/, '').replace(/\/api\/v1$/, '').replace(/\/api$/, '');
          localStorage.setItem('smart_order_api_url', clean);
          cachedApiUrlKey = `${host}|${search}|${clean}`;
          cachedApiUrlValue = clean;
          return clean;
        }
      }
      // When hosted on Vercel or running locally with Vite proxy, route requests
      // through the same-origin proxy (/api/v1/*) to completely eliminate CORS preflight restrictions.
      const isProxyableHost =
        host.includes('vercel.app') ||
        host === 'localhost' ||
        host === '127.0.0.1';

      if (isProxyableHost) {
        cachedApiUrlKey = cacheKey;
        cachedApiUrlValue = '';
        return '';
      }

      if (stored && (stored.includes('produces-accurately') || stored.includes('trycloudflare.com') || stored.includes('workers.dev'))) {
        localStorage.removeItem('smart_order_api_url');
      } else if (stored) {
        const clean = stored.trim().replace(/\/+$/, '').replace(/\/api\/v1$/, '').replace(/\/api$/, '');
        cachedApiUrlKey = cacheKey;
        cachedApiUrlValue = clean;
        return clean;
      }
    } catch {
      // Ignore localStorage read errors in restricted contexts
    }
  }

  const rawEnv = (import.meta as any).env?.VITE_API_BASE_URL || (import.meta as any).env?.VITE_API_URL;
  if (rawEnv && typeof rawEnv === 'string' && rawEnv.startsWith('http')) {
    return rawEnv.trim().replace(/\/+$/, '').replace(/\/api\/v1$/, '').replace(/\/api$/, '');
  }

  return 'https://backend-fae8.onrender.com';
};

export const API_URL = resolveApiUrl();
export const API_PREFIX = (import.meta as any).env?.VITE_API_PREFIX || '/api/v1';

export const api = axios.create({
  baseURL: `${API_URL}${API_PREFIX}`,
  timeout: 25000,
});

// Cache decoded JWT exp per token string to avoid atob + decodeURIComponent + JSON.parse on every request
let cachedJwtToken: string | null = null;
let cachedJwtExpMs: number | null = null;
let cachedJwtInvalid = false;

/**
 * Check if a JWT is expired or about to expire in the next 30 seconds
 */
export function isTokenExpired(token: string | null): boolean {
  if (!token) return true;
  if (token === cachedJwtToken) {
    if (cachedJwtInvalid) return true;
    if (cachedJwtExpMs === null) return false;
    return Date.now() >= cachedJwtExpMs - 30000;
  }
  try {
    const parts = token.split('.');
    if (parts.length !== 3) {
      cachedJwtToken = token;
      cachedJwtExpMs = null;
      cachedJwtInvalid = true;
      return true;
    }
    const base64Url = parts[1];
    const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
    const jsonPayload = decodeURIComponent(
      atob(base64)
        .split('')
        .map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
        .join('')
    );
    const parsed = JSON.parse(jsonPayload);
    cachedJwtToken = token;
    cachedJwtInvalid = false;
    cachedJwtExpMs = parsed.exp ? Number(parsed.exp) * 1000 : null;
    if (cachedJwtExpMs === null) return false;
    // Buffer of 30 seconds: refresh before actual expiration to prevent 401 on in-flight requests
    return Date.now() >= cachedJwtExpMs - 30000;
  } catch {
    cachedJwtToken = token;
    cachedJwtExpMs = null;
    cachedJwtInvalid = true;
    return true;
  }
}

export const isPublicAuthEndpoint = (url?: string): boolean => {
  if (!url) return false;
  return (
    url.includes('/auth/login') ||
    url.includes('/auth/register') ||
    url.includes('/auth/refresh') ||
    url.includes('/auth/logout') ||
    url.includes('/auth/forgot-password') ||
    url.includes('/auth/reset-password') ||
    url.includes('/auth/verify-email') ||
    url.includes('/auth/resend-verification') ||
    url.includes('/auth/google') ||
    url.includes('/auth/check-email') ||
    url.includes('/auth/check-username')
  );
};

let activeRefreshPromise: Promise<string | null> | null = null;

// Cache parsed session marker to avoid JSON.parse(localStorage) on every request
let cachedSessionUserRaw: string | null = null;
let cachedSessionPushRaw: string | null = null;
let cachedSessionMarker = '';

export function apiSessionMarker(): string {
  try {
    const userRaw = localStorage.getItem('smart_order_user') || '{}';
    const pushRaw = localStorage.getItem('smart_order_push_session') || '';
    if (userRaw === cachedSessionUserRaw && pushRaw === cachedSessionPushRaw) {
      return cachedSessionMarker;
    }
    const user = JSON.parse(userRaw);
    cachedSessionUserRaw = userRaw;
    cachedSessionPushRaw = pushRaw;
    cachedSessionMarker = String(user.id || user.userId || '') + ':' + pushRaw;
    return cachedSessionMarker;
  } catch {
    return '';
  }
}

// Short-TTL in-memory GET deduplication & response cache for heavy read endpoints.
// Cleared immediately on any mutating request (POST/PUT/PATCH/DELETE), WebSocket mutation, or session switch.
const READ_CACHE_TTL_MS = 4000;
const CATALOG_READ_CACHE_TTL_MS = 20000;
const CACHEABLE_READ_PREFIXES = [
  '/devices',
  '/stores',
  '/products/storefront',
  '/device-templates',
  '/warranty/tickets',
  '/rentals/returns',
  '/admin/stats',
  '/admin/stores',
  '/admin/audit-logs',
  '/admin/users',
  '/admin/plans',
  '/admin/withdrawals',
  '/customers/me/dashboard',
  '/analytics',
];

const readResponseCache = new Map<string, { expiresAt: number; response: any }>();
const inFlightReadCache = new Map<string, Promise<any>>();
let readCacheSession = '';

export function invalidateApiReadCache() {
  readResponseCache.clear();
  inFlightReadCache.clear();
  cachedSessionUserRaw = null;
  cachedSessionPushRaw = null;
  cachedSessionMarker = '';
  readCacheSession = '';
}

export function getReadCacheTtlMs(url: string): number {
  const path = String(url || '').split('?')[0];
  if (!path || path.includes('/discounts')) return 0;
  if (
    path === '/stores' ||
    path === '/stores/' ||
    /^\/stores\/\d+\/(?:products|categories)(?:\/|$)/.test(path) ||
    path === '/products/storefront' ||
    path.startsWith('/products/storefront/')
  ) {
    return CATALOG_READ_CACHE_TTL_MS;
  }
  return CACHEABLE_READ_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`))
    ? READ_CACHE_TTL_MS
    : 0;
}

function isCacheableReadUrl(url: string): boolean {
  return getReadCacheTtlMs(url) > 0;
}

function buildReadCacheKey(url: string, params?: Record<string, any>): string {
  const session = apiSessionMarker();
  if (session !== readCacheSession) {
    readCacheSession = session;
    invalidateApiReadCache();
  }
  let query = '';
  if (params && typeof params === 'object') {
    const entries = Object.keys(params)
      .filter((k) => params[k] !== undefined && params[k] !== null && params[k] !== '')
      .sort()
      .map((k) => `${k}=${String(params[k])}`);
    if (entries.length) query = `?${entries.join('&')}`;
  }
  return `${session}|${url}${query}`;
}

const rawApiGet = api.get.bind(api);
api.get = ((url: string, config?: any) => {
  const noCache = Boolean(config?.headers?.['x-no-cache'] || config?.headers?.['X-No-Cache']);
  const ttlMs = noCache ? 0 : getReadCacheTtlMs(url);
  if (ttlMs > 0 && isCacheableReadUrl(url)) {
    const key = buildReadCacheKey(url, config?.params);
    const cached = readResponseCache.get(key);
    if (cached && cached.expiresAt > Date.now() && !config?.signal?.aborted) {
      return Promise.resolve(cached.response);
    }
    if (!config?.signal) {
      const existing = inFlightReadCache.get(key);
      if (existing) return existing;
      const promise = rawApiGet(url, config)
        .then((res: any) => {
          readResponseCache.set(key, { expiresAt: Date.now() + ttlMs, response: res });
          if (readResponseCache.size > 80) {
            const oldestKey = readResponseCache.keys().next().value;
            if (oldestKey) readResponseCache.delete(oldestKey);
          }
          return res;
        })
        .finally(() => {
          inFlightReadCache.delete(key);
        });
      inFlightReadCache.set(key, promise);
      return promise;
    }
    return rawApiGet(url, config).then((res: any) => {
      readResponseCache.set(key, { expiresAt: Date.now() + ttlMs, response: res });
      return res;
    });
  }
  return rawApiGet(url, config);
}) as typeof api.get;

function clearRejectedSession(refreshToken: string | null) {
  if (localStorage.getItem('smart_order_refresh_token') !== refreshToken) return;
  invalidateApiReadCache();
  localStorage.removeItem('smart_order_token');
  localStorage.removeItem('smart_order_refresh_token');
  localStorage.removeItem('smart_order_user');
  delete api.defaults.headers.common['Authorization'];
}

const CROSS_TAB_REFRESH_LOCK_KEY = 'sob_auth_refresh_lock';

async function withCrossTabRefreshLock<T>(fn: () => Promise<T>): Promise<T> {
  if (typeof navigator !== 'undefined' && (navigator as any).locks?.request) {
    return (navigator as any).locks.request('sob_auth_refresh', fn);
  }
  const owner = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const deadline = Date.now() + 26000;
  while (Date.now() < deadline) {
    const raw = localStorage.getItem(CROSS_TAB_REFRESH_LOCK_KEY);
    const expiresAt = raw ? Number(raw.split(':')[1] || 0) : 0;
    if (!raw || expiresAt < Date.now()) {
      localStorage.setItem(CROSS_TAB_REFRESH_LOCK_KEY, `${owner}:${Date.now() + 27000}`);
      if (localStorage.getItem(CROSS_TAB_REFRESH_LOCK_KEY)?.startsWith(owner)) break;
    }
    await new Promise(resolve => setTimeout(resolve, 60));
  }
  try {
    return await fn();
  } finally {
    if (localStorage.getItem(CROSS_TAB_REFRESH_LOCK_KEY)?.startsWith(owner)) {
      localStorage.removeItem(CROSS_TAB_REFRESH_LOCK_KEY);
    }
  }
}

// The request interceptor, 401 recovery and socket share exactly one refresh across tabs.
export async function getOrRefreshValidToken(forceRefresh = false): Promise<string | null> {
  const token = localStorage.getItem('smart_order_token');
  const refreshToken = localStorage.getItem('smart_order_refresh_token');
  if (!forceRefresh && token && !isTokenExpired(token)) return token;
  if (!refreshToken || getApiRetryUntil()) return null;
  if (activeRefreshPromise) return activeRefreshPromise;
  const scope = apiSessionMarker();
  activeRefreshPromise = withCrossTabRefreshLock(async () => {
    try {
      const latestToken = localStorage.getItem('smart_order_token');
      const latestRefresh = localStorage.getItem('smart_order_refresh_token');
      if (latestToken && !isTokenExpired(latestToken) && (!forceRefresh || latestToken !== token)) {
        api.defaults.headers.common['Authorization'] = `Bearer ${latestToken}`;
        return latestToken;
      }
      if (!latestRefresh || getApiRetryUntil()) return null;
      const base = resolveApiUrl();
      const refreshIdemKey = `refresh-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      const res = await axios.post(
        `${base}${API_PREFIX}/auth/refresh`,
        { refreshToken: latestRefresh },
        { headers: { 'x-idempotency-key': refreshIdemKey }, timeout: 25000 },
      );
      if (apiSessionMarker() !== scope || localStorage.getItem('smart_order_refresh_token') !== latestRefresh) return null;
      if (res.data?.success === false) { deferApiRequests(15000); return null; }
      const nextToken = res.data?.accessToken || res.data?.token || res.data?.data?.accessToken || res.data?.data?.token;
      if (!nextToken || isTokenExpired(nextToken)) { deferApiRequests(15000); return null; }
      localStorage.setItem('smart_order_token', nextToken);
      const nextRefresh = res.data?.refreshToken || res.data?.data?.refreshToken;
      if (nextRefresh) localStorage.setItem('smart_order_refresh_token', nextRefresh);
      api.defaults.headers.common['Authorization'] = `Bearer ${nextToken}`;
      return nextToken;
    } catch (error: any) {
      const currentRefresh = localStorage.getItem('smart_order_refresh_token');
      const sentRefresh = localStorage.getItem('smart_order_token') === token ? refreshToken : currentRefresh;
      if (apiSessionMarker() !== scope || !currentRefresh) return null;
      // Another tab already rotated the refresh token cleanly while this call was in flight
      if (currentRefresh && sentRefresh && currentRefresh !== sentRefresh) {
        const rotatedAccess = localStorage.getItem('smart_order_token');
        if (rotatedAccess && !isTokenExpired(rotatedAccess)) {
          api.defaults.headers.common['Authorization'] = `Bearer ${rotatedAccess}`;
          return rotatedAccess;
        }
      }
      const status = error?.response?.status;
      if (status === 401 || status === 403 || status === 400) clearRejectedSession(currentRefresh);
      else if (status === 429) recordRateLimit(error);
      else deferApiRequests(15000);
      return null;
    } finally { activeRefreshPromise = null; }
  });
  return activeRefreshPromise;
}

// Request interceptor to attach JWT Access Token proactively & ensure proper FormData handling
export function isRecoverableRead(config: any): boolean {
  return String(config?.method || 'get').toLowerCase() === 'get'
    && ['/orders', '/admin/stores/pending'].includes(String(config?.url || '').split('?')[0]);
}

export function isTransientConnectionError(error: any): boolean {
  if (error?.code === 'ERR_CANCELED' || error?.config?.signal?.aborted) return false;
  if (error?.response) return [502, 503, 504].includes(error.response.status);
  return ['ERR_NETWORK', 'ECONNRESET', 'ECONNABORTED', 'ETIMEDOUT', 'ECONNREFUSED', 'EAI_AGAIN'].includes(error?.code);
}

api.interceptors.request.use(async (config) => {
  if (!isPublicAuthEndpoint(config.url)) {
    throwIfApiCoolingDown(config);
  }
  if (typeof isRecoverableRead === 'function' && isRecoverableRead(config)) {
    const scoped = config as any;
    if (scoped._readSessionMarker == null) scoped._readSessionMarker = apiSessionMarker();
    if (scoped._readSessionMarker !== apiSessionMarker()) throw new axios.CanceledError('Tài khoản đã thay đổi.');
  }
  const currentBase = resolveApiUrl();
  if (config.baseURL && !config.baseURL.startsWith(currentBase)) {
    config.baseURL = `${currentBase}${API_PREFIX}`;
  }

  // If request data is FormData, remove Content-Type header so the browser automatically sets multipart/form-data with the correct boundary
  if (config.data instanceof FormData) {
    if (config.headers) {
      if (typeof (config.headers as any).delete === 'function') {
        (config.headers as any).delete('Content-Type');
        (config.headers as any).delete('content-type');
      } else {
        delete (config.headers as any)['Content-Type'];
        delete (config.headers as any)['content-type'];
      }
    }
  }

  // Auto-generate x-idempotency-key for state-mutating requests (POST, PUT, PATCH, DELETE)
  const method = (config.method || 'get').toUpperCase();
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
    if (typeof invalidateApiReadCache === 'function') invalidateApiReadCache();
    const headers = config.headers as any;
    const existingKey =
      headers?.['x-idempotency-key'] ||
      headers?.['X-Idempotency-Key'];

    if (!existingKey) {
      const generatedKey = `idem-${Date.now()}-${Math.random().toString(36).substring(2, 10)}${Math.random().toString(36).substring(2, 8)}`;
      if (config.headers && typeof (config.headers as any).set === 'function') {
        (config.headers as any).set('x-idempotency-key', generatedKey);
      } else {
        config.headers = config.headers || {};
        config.headers['x-idempotency-key'] = generatedKey;
      }
    }
  }

  const isAuthEndpoint = isPublicAuthEndpoint(config.url);

  // AuthContext sets an application JWT on Axios defaults. Google login must
  // send only its fresh OAuth token in the body, never that previous session.
  if (/\/auth\/google(?:-login)?(?:\?|$)/.test(config.url || '') && config.headers) {
    if (typeof (config.headers as any).delete === 'function') {
      (config.headers as any).delete('Authorization');
      (config.headers as any).delete('authorization');
    } else {
      delete (config.headers as any)['Authorization'];
      delete (config.headers as any)['authorization'];
    }
  }

  if (!isAuthEndpoint) {
    const validToken = await getOrRefreshValidToken();
    if (validToken) {
      if (config.headers && typeof (config.headers as any).set === 'function') {
        (config.headers as any).set('Authorization', `Bearer ${validToken}`);
      } else {
        config.headers = config.headers || {};
        config.headers['Authorization'] = `Bearer ${validToken}`;
      }
    } else {
      if (config.headers) {
        if (typeof (config.headers as any).delete === 'function') {
          (config.headers as any).delete('Authorization');
          (config.headers as any).delete('authorization');
        } else {
          delete (config.headers as any)['Authorization'];
          delete (config.headers as any)['authorization'];
        }
      }
    }
  }
  return config;
});

const EXACT_BACKEND_ERROR_VI: Record<string, string> = {
  'rental not found': 'Không tìm thấy hợp đồng thuê nút bấm.',
  'rental contract not found': 'Không tìm thấy hợp đồng thuê nút bấm.',
  'rental does not belong to this customer': 'Hợp đồng thuê này không thuộc tài khoản của bạn.',
  'rental cannot be renewed in this state': 'Hợp đồng thuê hiện không ở trạng thái cho phép gia hạn.',
  'billing charge not found': 'Không tìm thấy khoản thu của giao dịch.',
  'charge not found': 'Không tìm thấy khoản thu.',
  'active customer account required': 'Khách hàng cần có tài khoản đang hoạt động.',
  'active collecting store required': 'Cần chọn cửa hàng đang hoạt động để xử lý giao dịch.',
  'active account required': 'Tài khoản của bạn hiện chưa ở trạng thái hoạt động.',
  'active system_staff membership required': 'Tài khoản nhân viên hệ thống chưa được kích hoạt.',
  'active store owner authority required': 'Thao tác này yêu cầu quyền chủ cửa hàng đang hoạt động.',
  'authenticated return receiver required': 'Vui lòng đăng nhập đúng tài khoản tiếp nhận trả nút.',
  'rental has no authorized fulfillment store for returns': 'Hợp đồng thuê chưa gắn cửa hàng hợp lệ để tiếp nhận trả nút.',
  'store cash collection is disabled': 'Hình thức thu tiền mặt tại cửa hàng hiện đang tạm khóa.',
  'new cash collection is disabled': 'Hình thức tạo phiếu thu tiền mặt mới hiện đang tạm khóa.',
  'cash collection is restricted to this store owner, manager or button staff': 'Chỉ chủ cửa hàng được chỉ định mới có quyền thu tiền mặt cho khoản này.',
  'voucher is not authorized for this collection': 'Mã phiếu thu tiền mặt không hợp lệ hoặc không thuộc cửa hàng này.',
  'missing provider transaction id': 'Thiếu mã giao dịch từ cổng thanh toán.',
  'verified transaction reference and payment link binding are required': 'Cần đầy đủ mã tham chiếu giao dịch đã xác thực và liên kết thanh toán.',
  'payos credentials missing': 'Cấu hình cổng thanh toán PayOS trên máy chủ chưa sẵn sàng.',
  'payos_client_id or payos_api_key missing': 'Cấu hình cổng thanh toán PayOS trên máy chủ chưa sẵn sàng.',
  'invalid pagination or offset': 'Thông số phân trang không hợp lệ.',
  'duplicate button ids': 'Danh sách nút bấm bị trùng mã thiết bị.',
  'storeid query parameter must be a numeric string': 'Mã cửa hàng truy vấn không hợp lệ.',
  'pricingreviewrequired must be true or false': 'Tham số lọc rà soát giá không hợp lệ.',
  'an authenticated platform administrator is required': 'Thao tác này yêu cầu quyền quản trị viên hệ thống.',
  'invalid duration adjustment or reason': 'Số ngày điều chỉnh hoặc lý do điều chỉnh không hợp lệ.',
  'only handed-over active/expired rentals may have entitlement adjusted': 'Chỉ có thể điều chỉnh thời hạn cho hợp đồng đã bàn giao nút.',
  'san pham khong ton tai': 'Sản phẩm không tồn tại.',
  'id san pham khong hop le': 'Mã sản phẩm không hợp lệ.',
  'tai khoan quan ly hoac nhan vien chua duoc lien ket voi bat ky cua hang nao': 'Tài khoản của bạn chưa được liên kết với cửa hàng nào.',
  'ban khong co quyen truy cap san pham cua cua hang khac': 'Bạn không có quyền truy cập sản phẩm của cửa hàng khác.',
  'token fcm phai la chuoi ky tu': 'Mã thông báo thiết bị không hợp lệ.',
  'token fcm khong duoc de trong': 'Thiếu mã thông báo thiết bị.',
  'token fcm toi da 500 ky tu': 'Mã thông báo thiết bị vượt quá 500 ký tự.',
  'bad request': 'Dữ liệu gửi lên chưa hợp lệ. Vui lòng kiểm tra lại.',
  'unauthorized': 'Phiên đăng nhập đã hết hạn hoặc chưa hợp lệ. Vui lòng đăng nhập lại.',
  'forbidden': 'Bạn không có quyền thực hiện thao tác này.',
  'not found': 'Không tìm thấy dữ liệu được yêu cầu.',
  'conflict': 'Thao tác đang xung đột với trạng thái hiện tại. Vui lòng tải lại dữ liệu.',
  'internal server error': 'Máy chủ đang gặp sự cố. Vui lòng thử lại sau.',
};

const ENUM_TOKEN_VI: Record<string, string> = {
  PENDING_PAYMENT: 'Chờ thanh toán',
  PENDING_HANDOVER: 'Chờ bàn giao',
  PAID_PENDING_HANDOVER: 'Đã thanh toán, chờ bàn giao',
  PENDING_APPROVAL: 'Chờ phê duyệt',
  PENDING_PAYOUT: 'Chờ chi trả',
  PENDING_RECONCILIATION: 'Chờ đối soát',
  DELIVERY_FAILED: 'Giao thất bại',
  READY_FOR_DELIVERY: 'Sẵn sàng giao',
  CASH_STORE: 'Tiền mặt tại quầy',
  RETURN_IN_TRANSIT: 'Đang trả nút',
  DEFECTIVE_RETURN: 'Trả nút lỗi',
};

export function sanitizeUserMessage(raw: unknown, fallback = 'Đã có lỗi xảy ra. Vui lòng thử lại sau.'): string {
  if (Array.isArray(raw)) {
    const joined = raw.map(item => sanitizeUserMessage(item, '')).filter(Boolean);
    return joined[0] || fallback;
  }
  if (typeof raw !== 'string') return fallback;
  let text = raw.trim();
  if (!text) return fallback;

  // Fix known partial/corrupted UTF-8 mojibake before generic byte decoding
  text = text
    .replace(/KhÃ´ng tÃ¬m tháº¥y ngÆ°á»[\s\u0080-\u009f]?i dÃ¹ng/gi, 'Không tìm thấy người dùng')
    .replace(/VÃ­ khÃ´ng tá»[\s\u0080-\u009f\u201c\u201d“”]?n táº¡i/gi, 'Ví không tồn tại')
    .replace(/Sai lá»‡ch káº¿ toÃ¡n/gi, 'Sai lệch kế toán');

  // Decode intact UTF-8 mojibake (e.g., "KhÃ´ng tÃ¬m...") when Latin-1/CP1252 bytes appear in a UTF-8 string
  if (/[ÃÂÄ][^\x00-\x7F]|[ÃÂÄ][\x80-\xBF]/.test(text)) {
    try {
      const cp1252Rev: Record<number, number> = {
        0x20ac: 0x80, 0x201a: 0x82, 0x0192: 0x83, 0x201e: 0x84, 0x2026: 0x85, 0x2020: 0x86,
        0x2021: 0x87, 0x02c6: 0x88, 0x2030: 0x89, 0x0160: 0x8a, 0x2039: 0x8b, 0x0152: 0x8c,
        0x017d: 0x8e, 0x2018: 0x91, 0x2019: 0x92, 0x201c: 0x93, 0x201d: 0x94, 0x2022: 0x95,
        0x2013: 0x96, 0x2014: 0x97, 0x02dc: 0x98, 0x2122: 0x99, 0x0161: 0x9a, 0x203a: 0x9b,
        0x0153: 0x9c, 0x017e: 0x9e, 0x0178: 0x9f,
      };
      const bytes = Uint8Array.from(Array.from(text, ch => {
        const code = ch.charCodeAt(0);
        return cp1252Rev[code] ?? (code & 0xff);
      }));
      const decoded = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
      if (decoded && !decoded.includes('\uFFFD')) text = decoded;
    } catch { /* keep text */ }
  }

  // Strip internal UPPER_SNAKE_CASE prefix tags ("RECONCILIATION_REQUIRED: ...")
  text = text.replace(/^[A-Z][A-Z0-9_]{2,}:\s*/, '');

  const lower = text.toLowerCase();
  if (EXACT_BACKEND_ERROR_VI[lower]) return EXACT_BACKEND_ERROR_VI[lower];

  // Network / Axios raw technical messages
  if (/^network error$/i.test(text) || /ERR_NETWORK/i.test(text)) {
    return 'Không thể kết nối tới máy chủ. Vui lòng kiểm tra kết nối mạng và thử lại.';
  }
  if (/timeout of \d+ms exceeded/i.test(text) || /ECONNABORTED|ETIMEDOUT/i.test(text)) {
    return 'Kết nối tới máy chủ quá thời gian chờ. Vui lòng thử lại.';
  }
  const statusMatch = /^Request failed with status code (\d{3})$/i.exec(text);
  if (statusMatch) {
    const code = Number(statusMatch[1]);
    if (code === 400 || code === 422) return 'Dữ liệu gửi lên chưa hợp lệ. Vui lòng kiểm tra lại.';
    if (code === 401) return 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.';
    if (code === 403) return 'Bạn không có quyền thực hiện thao tác này.';
    if (code === 404) return 'Không tìm thấy dữ liệu được yêu cầu.';
    if (code === 409) return 'Dữ liệu đã thay đổi hoặc đang xung đột trạng thái. Vui lòng tải lại trang.';
    if (code === 429) return 'Bạn thao tác quá nhanh. Vui lòng đợi một lát rồi thử lại.';
    return 'Máy chủ đang bận hoặc gặp sự cố. Vui lòng thử lại sau.';
  }

  // Common class-validator English fallbacks
  const maxLenMatch = /must be shorter than or equal to (\d+) characters/i.exec(text);
  if (maxLenMatch) return `Thông tin nhập không được vượt quá ${maxLenMatch[1]} ký tự.`;
  const minLenMatch = /must be longer than or equal to (\d+) characters/i.exec(text);
  if (minLenMatch) return `Thông tin nhập cần ít nhất ${minLenMatch[1]} ký tự.`;
  if (/should not be empty/i.test(text)) return 'Vui lòng nhập đầy đủ thông tin bắt buộc.';
  if (/must be an email/i.test(text)) return 'Địa chỉ email không đúng định dạng.';
  if (/must be a URL address/i.test(text)) return 'Đường dẫn liên kết không đúng định dạng.';
  if (/must be an integer number/i.test(text)) return 'Giá trị nhập phải là số nguyên hợp lệ.';
  if (/must be a number/i.test(text)) return 'Giá trị nhập phải là chữ số hợp lệ.';
  if (/must be a boolean value/i.test(text)) return 'Giá trị lựa chọn không hợp lệ.';
  if (/must be a string/i.test(text)) return 'Định dạng văn bản nhập vào chưa hợp lệ.';
  if (/must not be less than/i.test(text) || /must not be greater than/i.test(text)) {
    return 'Giá trị số nằm ngoài phạm vi cho phép.';
  }
  if (/property .+ should not exist/i.test(text)) return 'Dữ liệu gửi lên có trường không được hỗ trợ.';

  // Strip noisy internal tags & replace raw uppercase enum tokens
  text = text
    .replace(/\s*\((?:Fail-Closed|Hash Mismatch|HTTP \d{3}[^)]*)\)/gi, '')
    .replace(/\bPostgreSQL\s+bigint\b/gi, 'giới hạn số hợp lệ')
    .replace(/\bWorker IP tĩnh\s*\([^)]+\)/gi, 'máy chủ xử lý giao dịch')
    .replace(/\b[A-Z][A-Z0-9_]{3,}\b/g, token => ENUM_TOKEN_VI[token] || token);

  return text;
}

function normalizeRejectedApiError(error: any) {
  if (!error || error.isLocalCooldown || error.code === 'ERR_CANCELED') return;
  const data = error?.response?.data;
  if (data && typeof data === 'object') {
    if (Array.isArray(data.message)) {
      data.message = data.message.map((m: unknown) => sanitizeUserMessage(m)).filter(Boolean);
    } else if (typeof data.message === 'string') {
      data.message = sanitizeUserMessage(data.message);
    }
    if (Array.isArray(data.errors)) {
      data.errors = data.errors.map((item: any) =>
        typeof item === 'string'
          ? sanitizeUserMessage(item)
          : item && typeof item === 'object' && typeof item.message === 'string'
            ? { ...item, message: sanitizeUserMessage(item.message) }
            : item
      );
    }
  }
  if (typeof error?.message === 'string') {
    const clean = sanitizeUserMessage(error.message, error.message);
    if (clean !== error.message) {
      try {
        error.message = clean;
      } catch { /* ignore read-only error.message */ }
    }
  }
}

// A genuine API 429 pauses later requests; upstream edge/hibernate 429s fail over without locking the browser.
api.interceptors.response.use(
  response => response,
  async error => {
    const originalRequest = error.config;
    if (error.isLocalCooldown) return Promise.reject(error);
    const isAuthEndpoint = isPublicAuthEndpoint(originalRequest?.url);
    if (isUpstreamInfra429(error)) {
      const retryCount = Number(originalRequest?._infra429RetryCount || 0);
      if (originalRequest && retryCount < 2 && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
        originalRequest._infra429RetryCount = retryCount + 1;
        await new Promise(resolve => setTimeout(resolve, 300));
        return api(originalRequest);
      }
      if (error.response && typeof error.response.data !== 'object') {
        error.response.data = {
          success: false,
          code: 'UPSTREAM_NODE_HIBERNATING',
          message: 'Một máy chủ nhánh đang khởi động lại, vui lòng bấm thử lại ngay.',
        };
      }
      normalizeRejectedApiError(error);
      return Promise.reject(error);
    }
    if (error.response?.status === 429) {
      if (isAuthEndpoint) {
        normalizeRejectedApiError(error);
        return Promise.reject(error);
      }
      recordRateLimit(error);
      return Promise.reject(apiCooldownError(originalRequest));
    }
    if (!originalRequest) {
      normalizeRejectedApiError(error);
      return Promise.reject(error);
    }
    if (isRecoverableRead(originalRequest) && isTransientConnectionError(error)
      && !originalRequest._readRetried && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
      originalRequest._readRetried = true;
      const scope = originalRequest._readSessionMarker;
      await new Promise(resolve => setTimeout(resolve, 750));
      if (originalRequest.signal?.aborted || scope !== apiSessionMarker()) return Promise.reject(new axios.CanceledError('Yêu cầu đã hủy hoặc tài khoản đã thay đổi.'));
      if (getApiRetryUntil()) return Promise.reject(apiCooldownError(originalRequest));
      return api(originalRequest);
    }
    const isMissingRoute404 =
      error.response?.status === 404 &&
      (!error.response?.data ||
        typeof error.response.data === 'string' ||
        String(error.response.data?.message || '').startsWith('Cannot '));
    if (isMissingRoute404 && !originalRequest._prefixRetried && originalRequest.url) {
      originalRequest._prefixRetried = true;
      const currentBase = originalRequest.baseURL || `${API_URL}${API_PREFIX}`;
      if (currentBase.includes('/api/v1')) { originalRequest.baseURL = currentBase.replace('/api/v1', '/api'); return axios(originalRequest); }
      if (currentBase.endsWith('/api')) { originalRequest.baseURL = currentBase.replace(/\/api$/, '/api/v1'); return axios(originalRequest); }
    }
    if (error.response?.status !== 401 || originalRequest._retry || isAuthEndpoint || error.response?.data?.code === 'INCORRECT_CURRENT_PASSWORD') {
      normalizeRejectedApiError(error);
      return Promise.reject(error);
    }
    if (originalRequest._sessionMarker != null && originalRequest._sessionMarker !== apiSessionMarker()) return Promise.reject(new axios.CanceledError('Tài khoản đã thay đổi.'));
    originalRequest._retry = true;
    const sentToken = originalRequest.headers?.get?.('Authorization') || originalRequest.headers?.Authorization;
    const currentToken = localStorage.getItem('smart_order_token');
    const scope = apiSessionMarker();
    const freshToken = currentToken && !isTokenExpired(currentToken) && sentToken !== `Bearer ${currentToken}` ? currentToken : await getOrRefreshValidToken(true);
    if (apiSessionMarker() !== scope && localStorage.getItem('smart_order_token')) return Promise.reject(new axios.CanceledError('Tài khoản đã thay đổi.'));
    if (freshToken) {
      if (originalRequest.headers?.set) originalRequest.headers.set('Authorization', `Bearer ${freshToken}`);
      else originalRequest.headers = { ...originalRequest.headers, Authorization: `Bearer ${freshToken}` };
      return api(originalRequest);
    }
    if (getApiRetryUntil()) return Promise.reject(apiCooldownError(originalRequest));
    if (!localStorage.getItem('smart_order_refresh_token')) {
      localStorage.removeItem('smart_order_token'); localStorage.removeItem('smart_order_user');
      delete api.defaults.headers.common['Authorization'];
      const publicPath = ['/', '/shop', '/quick-setup', '/phone-auth', '/login', '/register'].includes(window.location.pathname);
      if (!publicPath) window.location.href = '/login';
    }
    normalizeRejectedApiError(error);
    return Promise.reject(error);
  }
);
