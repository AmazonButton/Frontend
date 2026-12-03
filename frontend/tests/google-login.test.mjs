import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import test from 'node:test';
import { getGoogleLoginError, getGooglePopupError } from '../src/services/google-auth-errors.ts';
import { resolvePostLoginRedirect } from '../src/utils/authority.ts';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const { AxiosHeaders } = require('axios');
const source = readFileSync(new URL('../src/pages/auth/AuthPage.tsx', import.meta.url), 'utf8');
const ast = ts.createSourceFile('AuthPage.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const callbacks = {};
const visit = (node) => {
  if (ts.isVariableDeclaration(node) && ['handleGoogleSuccess', 'handleGoogleClick', 'googleAuthAction'].includes(node.name.getText(ast))) callbacks[node.name.getText(ast)] = node.initializer.getText(ast);
  if (ts.isCallExpression(node) && node.expression.getText(ast) === 'useGoogleLogin') {
    for (const property of node.arguments[0].properties) if (property.name?.getText(ast) === 'onNonOAuthError') callbacks.popupError = property.initializer.getText(ast);
  }
  ts.forEachChild(node, visit);
};
visit(ast);
const apiSource = readFileSync(new URL('../src/services/api.ts', import.meta.url), 'utf8');
const apiAst = ts.createSourceFile('api.ts', apiSource, ts.ScriptTarget.Latest, true);
const findInterceptor = node => {
  if (ts.isCallExpression(node) && node.expression.getText(apiAst) === 'api.interceptors.request.use') callbacks.request = node.arguments[0].getText(apiAst);
  ts.forEachChild(node, findInterceptor);
};
findInterceptor(apiAst);
const evaluate = (callback, context) => vm.runInNewContext(ts.transpileModule(`(() => { const callback = ${callback}; return callback; })();`, {
  compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
}).outputText, context);

function harness({ backendError, scriptReady = true, popupThrows = false, beforeResponse, mode = 'login', role = 'CUSTOMER', profileError } = {}) {
  const state = { loading: false, error: null, logins: [], navigations: [], requests: [], popupCalls: 0, profileRequests: 0 };
  const context = {
    mode, role, phone: '', address: '', storeName: '', storeLocation: null, scriptLoadedSuccessfully: scriptReady,
    resolvePostLoginRedirect, locationState: null,
    googleRequestInFlight: { current: false },
    getGoogleLoginError, getGooglePopupError,
    setGoogleLoading: (value) => { state.loading = value; }, setGoogleError: (value) => { state.error = value; },
    axios: { get: async () => { state.profileRequests++; if (profileError) throw profileError; return { data: { email: 'test@example.com', name: 'Test Recipient', picture: 'https://example.invalid/avatar.png' } }; } },
    api: { post: async (path, payload) => {
      state.requests.push({ path, payload });
      if (beforeResponse) await beforeResponse;
      if (backendError) throw backendError;
      return { data: { success: true, data: { accessToken: 'test-app-session', refreshToken: 'test-refresh-session', user: { id: '1', role: 'CUSTOMER' } } } };
    } },
    login: (...args) => state.logins.push(args), navigate: (path) => state.navigations.push(path), toast: { success() {}, error() {}, warning() {} },
    loginWithGoogle: () => { state.popupCalls++; if (popupThrows) throw new Error('Test popup launch failed'); },
  };
  return { state, context, success: evaluate(callbacks.handleGoogleSuccess, context), popupError: evaluate(callbacks.popupError, context), click: evaluate(callbacks.handleGoogleClick.replace('import.meta.env.VITE_GOOGLE_CLIENT_ID', "'test-client.apps.googleusercontent.com'"), context) };
}

test('A Google access token uses the existing authenticated API contract and stores only the returned app session', async () => {
  const app = harness();
  await app.success({ access_token: 'test-google-access-token' });
  assert.equal(app.state.requests[0].path, '/auth/google-login');
  assert.equal(app.state.requests[0].payload.token, 'test-google-access-token');
  assert.equal(app.state.requests[0].payload.email, undefined);
  assert.equal(app.state.requests[0].payload.fullName, undefined);
  assert.equal(app.state.profileRequests, 0);
  assert.equal(app.state.logins[0][0], 'test-app-session');
  assert.equal(app.state.navigations[0], '/shop');
  assert.equal(app.state.loading, false);
});

test('Login reaches the backend immediately even if browser userinfo would fail', async () => {
  let release;
  const beforeResponse = new Promise(resolve => { release = resolve; });
  const app = harness({ beforeResponse, profileError: new Error('Browser profile request unavailable') });
  const pending = app.success({ access_token: 'test-google-access-token' });
  assert.equal(app.state.requests.length, 1);
  assert.equal(app.state.profileRequests, 0);
  assert.equal(app.state.logins.length, 0);
  assert.equal(app.state.loading, true);
  release(); await pending;
  assert.equal(app.state.logins.length, 1);
});

test('Google registration still includes profile and store details', async () => {
  const app = harness({ mode: 'register', role: 'STORE_OWNER' });
  await app.success({ access_token: 'test-google-access-token' });
  assert.equal(app.state.profileRequests, 1);
  assert.equal(app.state.requests[0].payload.fullName, 'Test Recipient');
  assert.equal(app.state.requests[0].payload.avatarUrl, 'https://example.invalid/avatar.png');
  assert.equal(app.state.requests[0].payload.role, 'STORE_OWNER');
  assert.equal(app.state.requests[0].payload.storeName, 'Cửa Hàng Test Recipient');
});

test('Customer Google registration sends the selected role and signs in after server confirmation', async () => {
  const app = harness({ mode: 'register', role: 'CUSTOMER' });
  await app.success({ access_token: 'test-google-access-token' });
  assert.equal(app.state.requests[0].payload.role, 'CUSTOMER');
  assert.equal(app.state.requests[0].payload.storeName, undefined);
  assert.equal(app.state.logins.length, 1);
  assert.equal(app.state.navigations[0], '/shop');
});

test('A Google registration profile error leaves the form retryable without creating an account', async () => {
  const app = harness({ mode: 'register', profileError: new Error('Test profile unavailable') });
  await app.success({ access_token: 'test-google-access-token' });
  assert.equal(app.state.requests.length, 0);
  assert.equal(app.state.logins.length, 0);
  assert.equal(app.state.loading, false);
  assert.equal(app.context.googleRequestInFlight.current, false);
  assert.equal(app.state.error, 'Test profile unavailable');
});

test('Google action displays registration text, disables during submission and exposes errors', () => {
  const compiled = ts.transpileModule(`const action = ${callbacks.googleAuthAction}; action;`, {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const { renderToStaticMarkup } = require('react-dom/server');
  const render = values => renderToStaticMarkup(vm.runInNewContext(compiled, {
    require, exports: {}, Loader2: 'span', AlertCircle: 'span',
    mode: 'register', googleLoading: false, registerLoading: false, loginLoading: false,
    googleError: null, handleGoogleClick() {}, ...values,
  }));
  const ready = render({});
  assert.match(ready, /Đăng ký bằng Google/);
  assert.doesNotMatch(ready, /Đăng nhập nhanh bằng Google/);
  assert.match(ready, /type="button"/);
  assert.match(render({ registerLoading: true }), /disabled=""/);
  assert.match(render({ googleLoading: true }), /Đang đăng ký bằng Google/);
  assert.match(render({ googleError: 'Test Google registration error' }), /role="alert"/);
});

test('Google login never sends an inherited application JWT or tries to refresh the previous session', async () => {
  const interceptor = evaluate(callbacks.request, {
    resolveApiUrl: () => '', FormData,
    throwIfApiCoolingDown() {}, apiSessionMarker: () => 'current-session',
    isPublicAuthEndpoint: url => url.includes('/auth/google'),
    getOrRefreshValidToken: () => assert.fail('Google login must not refresh an old app session'),
  });
  for (const path of ['/auth/google-login', '/auth/google', '/auth/google-login?source=login']) {
    for (const headers of [new AxiosHeaders({ Authorization: 'Bearer stale-app-session' }), { Authorization: 'Bearer stale-app-session', authorization: 'Bearer stale-app-session' }]) {
      const body = { token: 'fresh-google-oauth-token' };
      const config = await interceptor({ url: path, method: 'post', headers, data: body });
      assert.equal(config.headers.get?.('Authorization') ?? config.headers.Authorization, undefined);
      assert.equal(config.headers.authorization, undefined);
      assert.equal(config.data.token, 'fresh-google-oauth-token');
    }
  }
});

test('Protected API calls continue to use the current application JWT', async () => {
  const interceptor = evaluate(callbacks.request, {
    resolveApiUrl: () => '', FormData,
    throwIfApiCoolingDown() {}, apiSessionMarker: () => 'current-session',
    isPublicAuthEndpoint: () => false,
    getOrRefreshValidToken: async () => 'current-app-session',
  });
  const config = await interceptor({ url: '/products', method: 'get', headers: new AxiosHeaders() });
  assert.equal(config.headers.get('Authorization'), 'Bearer current-app-session');
});

test('API 401 preserves the actual error and never signs in or retries with unverified identity fields', async () => {
  const app = harness({ backendError: { response: { status: 401, data: { message: 'Google token verification failed' } } } });
  await app.success({ access_token: 'test-google-access-token' });
  assert.equal(app.state.error, 'Google token verification failed');
  assert.equal(app.state.requests.length, 1);
  assert.equal(app.state.logins.length, 0);
  assert.equal(app.state.navigations.length, 0);
  assert.equal(app.state.loading, false);
});

test('A duplicate Google callback cannot submit a second concurrent login', async () => {
  let release;
  const beforeResponse = new Promise(resolve => { release = resolve; });
  const app = harness({ beforeResponse });
  const first = app.success({ access_token: 'test-google-access-token' });
  await app.success({ access_token: 'test-google-access-token' });
  assert.equal(app.state.requests.length, 1);
  release();
  await first;
  assert.equal(app.state.logins.length, 1);
  assert.equal(app.context.googleRequestInFlight.current, false);
});

test('409 preserves the server explanation and never signs in or automatically retries', async () => {
  const app = harness({ backendError: { response: { status: 409, data: { message: 'Account conflict from server' } } } });
  await app.success({ access_token: 'test-google-access-token' });
  assert.equal(app.state.error, 'Account conflict from server');
  assert.equal(app.state.requests.length, 1);
  assert.equal(app.state.logins.length, 0);
  assert.equal(app.state.loading, false);
  assert.equal(app.context.googleRequestInFlight.current, false);
});

test('409 without a message suggests an existing account login without assuming an email collision', () => {
  const message = getGoogleLoginError({ response: { status: 409, data: {} } });
  assert.ok(message.includes('409'));
  assert.ok(message.includes('mật khẩu'));
  assert.ok(!message.includes('đã tồn tại'));
});

test('Missing Google access token is rejected before any application login request', async () => {
  const app = harness();
  await app.success({});
  assert.equal(app.state.requests.length, 0);
  assert.equal(app.state.logins.length, 0);
  assert.equal(app.state.loading, false);
});

test('Closing or blocking the popup ends loading so the user can retry', () => {
  for (const type of ['popup_closed', 'popup_failed_to_open']) {
    const app = harness();
    app.state.loading = true;
    app.popupError({ type });
    assert.equal(app.state.loading, false);
    assert.ok(app.state.error);
    assert.equal(app.state.requests.length, 0);
  }
});

test('An unloaded Google script does not leave the button spinning', () => {
  const app = harness({ scriptReady: false });
  app.click();
  assert.equal(app.state.popupCalls, 0);
  assert.equal(app.state.loading, false);
  assert.ok(app.state.error);
});

test('A synchronous popup error is displayed and clears loading', () => {
  const app = harness({ popupThrows: true });
  app.click();
  assert.equal(app.state.popupCalls, 1);
  assert.equal(app.state.loading, false);
  assert.equal(app.state.error, 'Test popup launch failed');
});

test('401 without an API message never invents a password-only backend limitation', () => {
  const message = getGoogleLoginError({ response: { status: 401, data: {} } });
  assert.ok(message.includes('401'));
  assert.ok(!message.includes('Mật khẩu'));
});

test('Validation errors and denied Google consent remain readable', () => {
  assert.equal(getGoogleLoginError({ response: { data: { message: ['First error', 'Second error'] } } }), 'First error; Second error');
  assert.ok(getGooglePopupError({ error: 'access_denied' }).includes('chưa cấp quyền'));
});
