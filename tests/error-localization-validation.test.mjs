import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const { AxiosHeaders } = require('axios');

const compile = (source) =>
  ts.transpileModule(source.replaceAll('import.meta', 'importMeta'), {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, esModuleInterop: true },
  }).outputText;

function loadApi(prefix = '../src/') {
  const values = new Map();
  let responseError;
  const api = async (config) => {
    try {
      return { data: { success: true } };
    } catch (e) {
      return responseError(e);
    }
  };
  api.defaults = { headers: { common: {} }, baseURL: '/api/v1' };
  api.interceptors = {
    request: { use: () => {} },
    response: { use: (_, fail) => { responseError = fail; } },
  };
  api.get = (url, config = {}) => api({ ...config, url, method: 'get' });
  api.post = (url, data, config = {}) => api({ ...config, url, data, method: 'post' });
  const axios = (config) => api(config);
  axios.create = () => api;
  axios.post = async () => ({ data: { success: true, data: {} } });
  axios.CanceledError = class extends Error { code = 'ERR_CANCELED'; };

  const common = {
    localStorage: {
      getItem: (k) => values.get(k) ?? null,
      setItem: (k, v) => values.set(k, String(v)),
      removeItem: (k) => values.delete(k),
    },
    window: { location: { hostname: 'localhost', pathname: '/login', search: '', href: '' }, dispatchEvent: () => {}, addEventListener: () => {}, removeEventListener: () => {} },
    navigator: { onLine: true },
    setTimeout,
    Date,
    Event,
    FormData,
    atob,
    decodeURIComponent,
    console,
    TextDecoder,
    Uint8Array,
    importMeta: { env: {} },
  };

  const backoff = {};
  vm.runInNewContext(compile(readFileSync(new URL(`${prefix}services/request-backoff.ts`, import.meta.url), 'utf8')), {
    ...common,
    exports: backoff,
  });
  const mod = { exports: {} };
  vm.runInNewContext(compile(readFileSync(new URL(`${prefix}services/api.ts`, import.meta.url), 'utf8')), {
    ...common,
    module: mod,
    exports: mod.exports,
    require: (name) => (name === 'axios' ? axios : name === './request-backoff' ? backoff : assert.fail(name)),
  });

  return { exports: mod.exports, onResponseError: responseError, AxiosHeaders };
}

for (const prefix of ['../src/', '../frontend/src/']) {
  test(`${prefix}sanitizeUserMessage translates English errors, class-validator messages, prefixes, mojibake and enums`, () => {
    const { exports } = loadApi(prefix);
    const s = exports.sanitizeUserMessage;

    assert.equal(s('Rental not found'), 'Không tìm thấy hợp đồng thuê nút bấm.');
    assert.equal(s('Network Error'), 'Không thể kết nối tới máy chủ. Vui lòng kiểm tra kết nối mạng và thử lại.');
    assert.equal(s('timeout of 25000ms exceeded'), 'Kết nối tới máy chủ quá thời gian chờ. Vui lòng thử lại.');
    assert.equal(s('recipientName must be shorter than or equal to 150 characters'), 'Thông tin nhập không được vượt quá 150 ký tự.');
    assert.equal(s('customerPhone should not be empty'), 'Vui lòng nhập đầy đủ thông tin bắt buộc.');
    assert.equal(s('RECONCILIATION_REQUIRED: Thiếu dữ liệu đối soát'), 'Thiếu dữ liệu đối soát');
    assert.equal(s('San pham khong ton tai'), 'Sản phẩm không tồn tại.');
    assert.equal(s('KhÃ´ng tÃ¬m tháº¥y ngÆ°á» i dÃ¹ng'), 'Không tìm thấy người dùng');
    assert.equal(s('Hợp đồng đang ở PENDING_HANDOVER'), 'Hợp đồng đang ở Chờ bàn giao');
  });

  test(`${prefix}UI files strip raw HTTP status codes, raw bank lookup codes, API routes and English alerts`, () => {
    const forbidden = readFileSync(new URL(`${prefix}pages/auth/ForbiddenPage.tsx`, import.meta.url), 'utf8');
    const products = readFileSync(new URL(`${prefix}pages/store/StoreProductsPage.tsx`, import.meta.url), 'utf8');
    const storeOrders = readFileSync(new URL(`${prefix}pages/store/StoreButtonOrdersPage.tsx`, import.meta.url), 'utf8');
    const storeFinance = readFileSync(new URL(`${prefix}services/store-finance-flow.ts`, import.meta.url), 'utf8');
    const banking = readFileSync(new URL(`${prefix}services/banking-flow.ts`, import.meta.url), 'utf8');

    assert.doesNotMatch(forbidden, /403 Forbidden/);
    assert.doesNotMatch(products, /Image is still uploading|Image upload did not complete|BÃ¬nh 20L/);
    assert.doesNotMatch(storeOrders, /POST \/stores\/:storeId|\/stores\/:storeId\/customers\/lookup/);
    assert.doesNotMatch(storeFinance, /gửi mã BANK_LOOKUP_|HTTP 409 Conflict/);
    assert.doesNotMatch(banking, /HTTP 409 Conflict|Lý do: \$\{reason\}/);
  });
}
