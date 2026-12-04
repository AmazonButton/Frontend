import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';
import { User } from '../types';
import { api, apiSessionMarker, isTokenExpired, getOrRefreshValidToken, invalidateApiReadCache } from '../services/api';
import { apiCooldownError, clearApiCooldown, getApiRetryUntil } from '../services/request-backoff';
import { updateSocketAuth, clearSocketSubscriptions } from '../services/socket';
import { clearPushToken, cleanupBrowserPushAfterLogout, currentPushUserId, invalidatePushSession, readPushOwner, readPushToken, unregisterWebPush } from '../services/web-push-state';
import { isActiveRole, normalizeAuthUser } from '../utils/authority';
import { toast } from './ToastContext';
import axios from 'axios';

interface AuthContextType {
  user: User | null;
  token: string | null;
  refreshToken: string | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  sessionError: string | null;
  login: (newToken: string, userData: User, newRefreshToken?: string) => void;
  logout: () => void | Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [user, setUser] = useState<User | null>(() => {
    const savedToken = localStorage.getItem('smart_order_token');
    const saved = localStorage.getItem('smart_order_user');
    const refreshToken = localStorage.getItem('smart_order_refresh_token');
    if (savedToken && isTokenExpired(savedToken) && !refreshToken) {
      localStorage.removeItem('smart_order_token');
      localStorage.removeItem('smart_order_user');
      return null;
    }
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        return isActiveRole(parsed?.role) ? normalizeAuthUser(parsed) : null;
      } catch (_) {
        return null;
      }
    }
    return null;
  });

  const [token, setToken] = useState<string | null>(() => {
    const savedToken = localStorage.getItem('smart_order_token');
    const refreshToken = localStorage.getItem('smart_order_refresh_token');
    if (savedToken) {
      if (isTokenExpired(savedToken)) {
        if (!refreshToken) {
          localStorage.removeItem('smart_order_token');
          return null;
        }
        return null;
      }
      api.defaults.headers.common['Authorization'] = `Bearer ${savedToken}`;
      return savedToken;
    }
    return null;
  });

  const [refreshToken, setRefreshToken] = useState<string | null>(() =>
    localStorage.getItem('smart_order_refresh_token')
  );

  const [isLoading, setIsLoading] = useState<boolean>(() => {
    const isAuthRoute =
      typeof window !== 'undefined' &&
      ['/login', '/register', '/forgot-password', '/reset-password', '/verify-email'].includes(
        window.location.pathname
      );
    const savedToken = localStorage.getItem('smart_order_token');
    const savedUser = localStorage.getItem('smart_order_user');
    if (savedToken && savedUser && !isTokenExpired(savedToken)) {
      return false;
    }
    // If the user is on an auth page without a valid token, do not block with full-screen loading
    if (isAuthRoute) {
      return false;
    }
    const savedRefreshToken = localStorage.getItem('smart_order_refresh_token');
    if (savedRefreshToken) {
      return true;
    }
    return false;
  });

  // Instant optimistic logout: clears storage and state immediately, notifies backend in background
  const logout = useCallback(() => {
    const activeToken = localStorage.getItem('smart_order_token') || token;
    const activeRefreshToken = localStorage.getItem('smart_order_refresh_token') || refreshToken;
    // Capture credentials before the existing immediate logout clears them.
    // FCM is a device subscription, separate from the socket/auth session.
    const activeUserId = currentPushUserId() || user?.id || '';
    const pushToken = activeUserId ? readPushToken(activeUserId) : '';
    invalidatePushSession();
    if (activeUserId) clearPushToken(activeUserId);
    if (pushToken && activeToken) {
      const pushTransport = { delete: (path: string, options: any) => axios.delete(path, { ...options, baseURL: api.defaults.baseURL }) };
      void unregisterWebPush(pushTransport, pushToken, activeToken).catch(() => { /* The existing auth logout also deactivates backend registrations. */ });
    }

    // 1. Instantly wipe client credentials & state (0ms UI transition)
    clearApiCooldown();
    invalidateApiReadCache();
    localStorage.removeItem('smart_order_token');
    localStorage.removeItem('smart_order_refresh_token');
    localStorage.removeItem('smart_order_user');
    localStorage.removeItem('smart_order_sub_store');
    localStorage.removeItem('smart_order_sub_customer');
    try {
      if (typeof window !== 'undefined' && window.sessionStorage) {
        window.sessionStorage.clear();
      }
    } catch (_) {}
    delete api.defaults.headers.common['Authorization'];
    setToken(null);
    setRefreshToken(null);
    setUser(null);
    setIsLoading(false);
    clearSocketSubscriptions();
    updateSocketAuth(null);
    if (pushToken && activeUserId) void cleanupBrowserPushAfterLogout(activeUserId).catch(() => { /* Local cleanup is best effort and never delays immediate logout. */ });

    // 2. Fire-and-forget background revoke to server without blocking UI
    // Only call /auth/logout if we have an active, unexpired access token, because the backend
    // requires a valid JWT for authentication. If already expired or missing, session is already terminated.
    if (activeToken && !isTokenExpired(activeToken)) {
      api
        .post(
          '/auth/logout',
          { refreshToken: activeRefreshToken || undefined },
          {
            headers: { Authorization: `Bearer ${activeToken}` },
          }
        )
        .catch(() => {});
    }
  }, []);

  const refreshUser = useCallback(async () => {
    const isAuthRoute =
      typeof window !== 'undefined' &&
      ['/login', '/register', '/forgot-password', '/reset-password', '/verify-email'].includes(
        window.location.pathname
      );

    const activeToken = localStorage.getItem('smart_order_token');
    const activeRefreshToken = localStorage.getItem('smart_order_refresh_token');

    // If user is on an auth page (/login, /register) and has no valid active access token,
    // clear any stale credentials immediately without triggering background refresh calls.
    if (isAuthRoute && (!activeToken || isTokenExpired(activeToken))) {
      localStorage.removeItem('smart_order_token');
      localStorage.removeItem('smart_order_refresh_token');
      localStorage.removeItem('smart_order_user');
      delete api.defaults.headers.common['Authorization'];
      setUser(null);
      setToken(null);
      setIsLoading(false);
      return;
    }

    if (!activeToken && !activeRefreshToken) {
      setUser(null);
      setToken(null);
      setIsLoading(false);
      return;
    }

    // Proactively verify or refresh the token BEFORE calling /auth/me
    const sessionScope = apiSessionMarker();
    const validToken = await getOrRefreshValidToken();
    if (apiSessionMarker() !== sessionScope && localStorage.getItem('smart_order_token')) return;
    if (!validToken) {
      if (localStorage.getItem('smart_order_refresh_token')) {
        setSessionError(getApiRetryUntil() ? apiCooldownError().message : 'Chưa kết nối được máy chủ. Vui lòng thử lại sau.');
        setIsLoading(false);
        return;
      }
      localStorage.removeItem('smart_order_token');
      localStorage.removeItem('smart_order_refresh_token');
      localStorage.removeItem('smart_order_user');
      delete api.defaults.headers.common['Authorization'];
      setUser(null);
      setToken(null);
      setIsLoading(false);
      clearSocketSubscriptions();
      updateSocketAuth(null);
      return;
    }

    try {
      const res = await api.get('/auth/me');
      if (res.data?.success && res.data?.data) {
        if (apiSessionMarker() !== sessionScope) return;
        setSessionError(null);
        const normalizedUser = normalizeAuthUser(res.data.data);
        if (!isActiveRole(normalizedUser.role)) {
          localStorage.removeItem('smart_order_token');
          localStorage.removeItem('smart_order_refresh_token');
          localStorage.removeItem('smart_order_user');
          delete api.defaults.headers.common['Authorization'];
          setUser(null);
          setToken(null);
          setRefreshToken(null);
          clearSocketSubscriptions();
          updateSocketAuth(null);
          return;
        }
        const serializedUser = JSON.stringify(normalizedUser);
        const previousSerialized = localStorage.getItem('smart_order_user');
        if (previousSerialized !== serializedUser) {
          localStorage.setItem('smart_order_user', serializedUser);
          setUser(normalizedUser);
        } else {
          setUser((prev) => (prev ? prev : normalizedUser));
        }

        setToken((prev) => (prev === validToken ? prev : validToken));
        api.defaults.headers.common['Authorization'] = `Bearer ${validToken}`;
        updateSocketAuth(validToken);
      }
    } catch (e: any) {
      if (e.response?.status === 429) setSessionError(e.response?.data?.message || 'Máy chủ đang bận. Vui lòng thử lại sau.');
      if (e.response?.status === 401) {
        if (localStorage.getItem('smart_order_refresh_token')) {
          setSessionError(getApiRetryUntil() ? apiCooldownError().message : 'Phiên làm việc đang được khôi phục. Vui lòng thử kết nối lại.');
          return;
        }
        // If /auth/me was rejected with 401 and refresh token was also explicitly rejected,
        // clean local state directly; do not call /auth/logout with a rejected token.
        localStorage.removeItem('smart_order_token');
        localStorage.removeItem('smart_order_refresh_token');
        localStorage.removeItem('smart_order_user');
        delete api.defaults.headers.common['Authorization'];
        setUser(null);
        setToken(null);
        setRefreshToken(null);
        clearSocketSubscriptions();
        updateSocketAuth(null);
      }
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshUser();
  }, [refreshUser]);

  useEffect(() => {
    const handleAuthRevoked = (event: Event) => {
      const detail = (event as CustomEvent)?.detail;
      localStorage.removeItem('smart_order_token');
      localStorage.removeItem('smart_order_refresh_token');
      localStorage.removeItem('smart_order_user');
      delete api.defaults.headers.common['Authorization'];
      setUser(null);
      setToken(null);
      setRefreshToken(null);
      setSessionError(null);
      clearSocketSubscriptions();
      updateSocketAuth(null);
      toast.warning(detail?.reason || 'Phiên đăng nhập đã bị thu hồi hoặc quyền tài khoản vừa thay đổi. Vui lòng đăng nhập lại.');
    };
    window.addEventListener('sob_auth_revoked', handleAuthRevoked);
    return () => window.removeEventListener('sob_auth_revoked', handleAuthRevoked);
  }, []);

  const login = useCallback((newToken: string, userData: User, newRefreshToken?: string) => {
    setSessionError(null);
    clearApiCooldown();
    invalidateApiReadCache();
    try {
      if (typeof window !== 'undefined' && window.sessionStorage) {
        window.sessionStorage.clear();
      }
    } catch (_) {}
    localStorage.removeItem('smart_order_sub_store');
    localStorage.removeItem('smart_order_sub_customer');
    const normalizedUser = normalizeAuthUser(userData);
    const previousPushOwner = readPushOwner();
    invalidatePushSession();
    if (previousPushOwner && previousPushOwner !== normalizedUser.id) {
      clearPushToken(previousPushOwner);
      void cleanupBrowserPushAfterLogout(previousPushOwner).catch(() => undefined);
    }
    localStorage.setItem('smart_order_token', newToken);
    setToken(newToken);
    api.defaults.headers.common['Authorization'] = `Bearer ${newToken}`;

    if (newRefreshToken) {
      localStorage.setItem('smart_order_refresh_token', newRefreshToken);
      setRefreshToken(newRefreshToken);
    }

    clearSocketSubscriptions();
    localStorage.setItem('smart_order_user', JSON.stringify(normalizedUser));
    setUser(normalizedUser);
    setIsLoading(false);
    updateSocketAuth(newToken);
  }, []);

  const isAuthenticated = Boolean(user && token);

  const contextValue = useMemo(
    () => ({
      user,
      token,
      refreshToken,
      isLoading,
      isAuthenticated,
      sessionError,
      login,
      logout,
      refreshUser,
    }),
    [user, token, refreshToken, isLoading, isAuthenticated, sessionError, login, logout, refreshUser]
  );

  return (
    <AuthContext.Provider value={contextValue}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within an AuthProvider');
  return ctx;
};
