import { DeliveryPolicyNotice } from './components/customer/DeliveryPolicyNotice';
import React, { Suspense } from 'react';
import { MotionConfig } from 'framer-motion';
import { Routes, Route, Navigate, useLocation, Outlet } from 'react-router-dom';
import { Navbar } from './layouts/Navbar';
import { Sidebar } from './layouts/Sidebar';
import { Footer } from './layouts/Footer';
import { PageBackButton } from './components/common/PageBackButton';
import { CustomerPageMotion } from './components/common/CustomerPageMotion';
import { useAuth } from './context/AuthContext';
import { storeWalletRedirect } from './services/store-finance-flow';
import { Atmosphere3DBackground, AtmosphereVariant } from './components/3d/Atmosphere3DBackground';
import './pages/customer/customer-ui.css';
import './styles/form-controls.css';

// Route modules load only when their screen is opened. This keeps every page's
// behaviour intact while avoiding the cost of dashboards, charts and forms on
// the first visit to an unrelated screen.
const CashflowPage = React.lazy(() => import('./pages/CashflowPage').then(module => ({ default: module.CashflowPage })));
const LandingPage = React.lazy(() => import('./pages/LandingPage').then((module) => ({ default: module.LandingPage })));
const PublicInfoPage = React.lazy(() => import('./pages/PublicInfoPage').then((module) => ({ default: module.PublicInfoPage })));
const LoginPage = React.lazy(() => import('./pages/auth/LoginPage').then((module) => ({ default: module.LoginPage })));
const RegisterPage = React.lazy(() => import('./pages/auth/RegisterPage').then((module) => ({ default: module.RegisterPage })));
const ForgotPasswordPage = React.lazy(() => import('./pages/auth/ForgotPasswordPage').then((module) => ({ default: module.ForgotPasswordPage })));
const ResetPasswordPage = React.lazy(() => import('./pages/auth/ResetPasswordPage').then((module) => ({ default: module.ResetPasswordPage })));
const VerifyEmailPage = React.lazy(() => import('./pages/auth/VerifyEmailPage').then((module) => ({ default: module.VerifyEmailPage })));
const ForbiddenPage = React.lazy(() => import('./pages/auth/ForbiddenPage').then((module) => ({ default: module.ForbiddenPage })));
const StoreDashboard = React.lazy(() => import('./pages/store/StoreDashboard').then((module) => ({ default: module.StoreDashboard })));
const StoreButtonOrdersPage = React.lazy(() => import('./pages/store/StoreButtonOrdersPage').then((module) => ({ default: module.StoreButtonOrdersPage })));
const StoreDevicesPage = React.lazy(() => import('./pages/store/StoreDevicesPage').then((module) => ({ default: module.StoreDevicesPage })));
const StoreDeviceTemplatesPage = React.lazy(() => import('./pages/store/StoreDeviceTemplatesPage').then((module) => ({ default: module.StoreDeviceTemplatesPage })));
const StoreProductsPage = React.lazy(() => import('./pages/store/StoreProductsPage').then((module) => ({ default: module.StoreProductsPage })));
const StoreWalletPage = React.lazy(() => import('./pages/store/StoreWalletPage').then(module => ({ default: module.StoreWalletPage })));
const StoreRevenuePage = React.lazy(() => import('./pages/store/StoreRevenuePage').then((module) => ({ default: module.StoreRevenuePage })));
const CustomerHomePage = React.lazy(() => import('./pages/customer/CustomerHomePage').then((module) => ({ default: module.CustomerHomePage })));
const CustomerOrdersPage = React.lazy(() => import('./pages/customer/CustomerOrdersPage').then((module) => ({ default: module.CustomerOrdersPage })));
const CustomerRentalsPage = React.lazy(() => import('./pages/customer/CustomerRentalsPage').then((module) => ({ default: module.CustomerRentalsPage })));
const CustomerDeviceDetailPage = React.lazy(() => import('./pages/customer/CustomerDeviceDetailPage').then((module) => ({ default: module.CustomerDeviceDetailPage })));
const HardwareDiagnosticsPage = React.lazy(() => import('./pages/customer/HardwareDiagnosticsPage').then((module) => ({ default: module.HardwareDiagnosticsPage })));
const ShopPage = React.lazy(() => import('./pages/customer/ShopPage').then((module) => ({ default: module.ShopPage })));
const AdminDashboard = React.lazy(() => import('./pages/admin/AdminDashboard').then((module) => ({ default: module.AdminDashboard })));
const QuickSetupPage = React.lazy(() => import('./pages/QuickSetupPage').then((module) => ({ default: module.QuickSetupPage })));
const ProfilePage = React.lazy(() => import('./pages/profile/ProfilePage').then((module) => ({ default: module.ProfilePage })));
const BecomeStoreOwnerPage = React.lazy(() => import('./pages/customer/BecomeStoreOwnerPage').then(module => ({ default: module.BecomeStoreOwnerPage })));
const StoreFinancePage = React.lazy(() => import('./pages/store/StoreFinancePage').then((module) => ({ default: module.StoreFinancePage })));
const StoreServicePlansPage = React.lazy(() => import('./pages/store/StoreServicePlansPage').then(module => ({ default: module.StoreServicePlansPage })));
const AdminPayoutsPage = React.lazy(() => import('./pages/admin/AdminPayoutsPage').then((module) => ({ default: module.AdminPayoutsPage })));
const StoreRefundsPage = React.lazy(() => import('./pages/store/StoreRefundsPage').then(module => ({ default: module.StoreRefundsPage })));
const AdminRefundsPage = React.lazy(() => import('./pages/admin/AdminRefundsPage').then((module) => ({ default: module.AdminRefundsPage })));
const AdminRentalActivationPage = React.lazy(() => import('./pages/admin/AdminRentalActivationPanel').then(module => ({ default: module.AdminRentalActivationPage })));
const SystemStaffWorkspace = React.lazy(() => import('./pages/system-staff/SystemStaffWorkspace').then(module => ({ default: module.SystemStaffWorkspace })));
const DriverDeliveryPage = React.lazy(() => import('./pages/operations/DriverDeliveryPage').then(module => ({ default: module.DriverDeliveryPage })));
const DriverShiftManagement = React.lazy(() => import('./pages/operations/DriverShiftManagement').then(module => ({ default: module.DriverShiftPage })));
const CustomerKeymapPage = React.lazy(() => import('./pages/customer/CustomerKeymapPage').then(module => ({ default: module.CustomerKeymapPage })));
const CustomerInsightsPage = React.lazy(() => import('./pages/customer/CustomerInsightsPage').then(module => ({ default: module.CustomerInsightsPage })));

const RouteLoadingFallback: React.FC = () => (
  <div className="min-h-[12rem] w-full flex items-center justify-center" role="status" aria-label="Đang tải nội dung">
    <span className="h-7 w-7 animate-spin rounded-full border-2 border-[#287DA8] border-t-transparent" />
  </div>
);

const PayosReturnRedirect: React.FC<{ outcome: 'success' | 'cancel' }> = ({ outcome }) => {
  const location = useLocation();
  const { user, isAuthenticated } = useAuth();
  const [targetPath, setTargetPath] = React.useState<string | null>(null);

  React.useEffect(() => {
    let active = true;
    const params = new URLSearchParams(location.search);
    const linkOrOrder = params.get('id') || params.get('orderCode') || '';
    const roleDest =
      user?.role === 'CUSTOMER'
        ? '/customer/rentals'
        : user?.role === 'STORE_OWNER'
          ? '/store/button-orders'
          : '/';
    const finish = () => {
      if (active) setTargetPath(roleDest);
    };
    if (outcome === 'success' && isAuthenticated && linkOrOrder) {
      import('./services/api')
        .then(({ api }) =>
          api.get(`/payments/payos/payment-requests/${encodeURIComponent(linkOrOrder)}`).catch(() => null),
        )
        .finally(finish);
    } else {
      finish();
    }
    return () => {
      active = false;
    };
  }, [location.search, outcome, isAuthenticated, user?.role]);

  if (!targetPath) return <RouteLoadingFallback />;
  return <Navigate to={targetPath} replace />;
};

// Protected Route Wrapper with 403 Forbidden Redirection
const ProtectedRoute: React.FC<{ children: React.ReactNode; allowedRoles?: string[] }> = ({
  children,
  allowedRoles,
}) => {
  const { user, token, isLoading, refreshToken, sessionError, refreshUser } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return (
      <div className="min-h-[calc(100vh-4rem)] flex items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 border-3 border-blue-600 border-t-transparent rounded-full animate-spin"></div>
          <span className="text-xs text-slate-500 font-medium">Đang khởi tạo phiên làm việc an toàn...</span>
        </div>
      </div>
    );
  }

  if (!token && refreshToken && sessionError) {
    return <main className="mx-auto my-12 max-w-lg rounded-2xl border border-amber-200 bg-white p-6 dark:border-amber-900 dark:bg-zinc-900"><h1 className="text-lg font-bold">Đang chờ máy chủ</h1><p role="status" className="mt-3 text-sm leading-relaxed text-zinc-600 dark:text-zinc-300">{sessionError}</p><button type="button" onClick={() => void refreshUser()} className="mt-5 min-h-11 rounded-xl bg-[#287DA8] px-4 py-2 text-sm font-semibold text-white">Thử kết nối lại</button></main>;
  }
  if (!user || !token) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (allowedRoles && !allowedRoles.includes(user.role)) {
    return <Navigate to="/403" replace />;
  }

  return <>{children}</>;
};

// Shared desktop shell. The sidebar keeps navigation available while its compact
// state gives every role the same full-width workspace as the store owner.
const AppShellLayout: React.FC<{ children?: React.ReactNode; showBackNavigation?: boolean; edgeToEdge?: boolean }> = ({ children, showBackNavigation = true, edgeToEdge = false }) => {
  const { user } = useAuth();

  return (
    <div key={`${user?.id || 'guest'}_${user?.role || 'norole'}`} className="flex flex-col lg:flex-row min-h-[calc(100vh-4rem)] w-full bg-[#FBFBFC] dark:bg-zinc-950 relative">
      <Sidebar />
      <main className={`app-workspace flex-1 min-w-0 w-full ${edgeToEdge ? 'p-0' : 'p-3 sm:p-5 lg:p-6'}`}>
        {showBackNavigation && ['CUSTOMER', 'STORE_OWNER', 'SYSTEM_STAFF', 'SUPER_ADMIN', 'SYSTEM_ADMIN', 'ADMIN'].includes(user?.role || '') && (
          <nav aria-label="Điều hướng trang" className="mb-3 flex sm:mb-4">
            <PageBackButton />
          </nav>
        )}
        <Suspense fallback={<RouteLoadingFallback />}>
          {user?.role === 'CUSTOMER'
            ? <CustomerPageMotion>{children || <Outlet />}</CustomerPageMotion>
            : children || <Outlet />}
        </Suspense>
      </main>
    </div>
  );
};

export const App: React.FC = () => {
  const location = useLocation();
  const { user } = useAuth();

  // Route-aware 3D atmosphere variant (Specifications 36.1, 36.9, 36.10, 36.11)
  const getAtmosphereVariant = (): AtmosphereVariant => {
    const p = location.pathname;
    if (p === '/') return 'hero';
    if (p.startsWith('/login') || p.startsWith('/register') || p.startsWith('/phone-auth') || p.startsWith('/forgot-password') || p.startsWith('/reset-password') || p.startsWith('/verify-email')) {
      return 'auth';
    }
    if (p === '/quick-setup') return 'device-config';
    if (p.startsWith('/store') || p.startsWith('/customer') || p.startsWith('/admin') || p.startsWith('/system-staff') || p.startsWith('/driver/')) {
      return 'dashboard';
    }
    return 'hero';
  };

  const isDashboard = location.pathname.startsWith('/store') || location.pathname.startsWith('/admin') || location.pathname.startsWith('/system-staff') || location.pathname.startsWith('/driver/');
  const isAuth = ['/login', '/register', '/phone-auth', '/forgot-password', '/reset-password', '/verify-email', '/403'].includes(location.pathname);
  const showFooter = !isDashboard && !isAuth;

  return (
    <MotionConfig reducedMotion="user" transition={{ ease: [0.23, 1, 0.32, 1], duration: 0.2 }}>
      <div className={`min-h-screen bg-surface-bg dark:bg-cyber-bg text-navy-900 dark:text-slate-100 flex flex-col transition-colors duration-200 relative overflow-x-hidden ${location.pathname === '/' ? 'landing-route' : ''}`}>
        {/* 36. Animated Background — Premium 3D Atmosphere */}
        <Atmosphere3DBackground variant={getAtmosphereVariant()} />
        {!isAuth && <Navbar />}
        <div className={`app-content flex-1 min-w-0 relative ${location.pathname === "/" || isAuth ? "" : "pt-16"}`}>
          <Suspense fallback={<RouteLoadingFallback />}>
            <Routes>
              <Route path="/" element={<LandingPage />} />
              <Route path="/help/:slug" element={<PublicInfoPage />} />
              <Route path="/policies/:slug" element={<PublicInfoPage />} />
              <Route
                path="/shop"
                element={<ProtectedRoute>{user?.role === 'STORE_OWNER' ? <Navigate to="/store/dashboard" replace /> : user?.role === 'CUSTOMER' ? <AppShellLayout showBackNavigation={false} edgeToEdge><ShopPage /></AppShellLayout> : <ShopPage />}</ProtectedRoute>}
              />
              <Route path="/quick-setup" element={<QuickSetupPage />} />
              <Route path="/login" element={<LoginPage initialMode="login" />} />
              <Route path="/register" element={<RegisterPage initialMode="register" />} />
              <Route path="/forgot-password" element={<ForgotPasswordPage />} />
              <Route path="/reset-password" element={<ResetPasswordPage />} />
              <Route path="/verify-email" element={<VerifyEmailPage />} />
              <Route path="/403" element={<ForbiddenPage />} />

              <Route path="/store/wallet" element={<ProtectedRoute allowedRoles={['STORE_OWNER', 'STORE_MANAGER']}><AppShellLayout><>{user?.role === 'STORE_OWNER' ? <Navigate to={storeWalletRedirect(location.search)} replace /> : <StoreWalletPage />}</></AppShellLayout></ProtectedRoute>} />
              {/* Store Routes (Strictly STORE_OWNER after staff/driver deprecation) */}
              <Route
                element={
                  <ProtectedRoute allowedRoles={['STORE_OWNER']}>
                    <AppShellLayout />
                  </ProtectedRoute>
                }
              >
                <Route path="/store" element={<Navigate to="/store/dashboard" replace />} />
                <Route path="/store/dashboard" element={<StoreDashboard />} />
                <Route path="/store/devices" element={<StoreDevicesPage />} />
                <Route path="/store/button-orders" element={<StoreButtonOrdersPage />} />
                <Route path="/store/rentals" element={<Navigate to="/store/service-plans" replace />} />
                <Route path="/store/service-plans" element={<StoreServicePlansPage />} />
                <Route path="/store/device-templates" element={<StoreDeviceTemplatesPage />} />
                <Route path="/store/products" element={<StoreProductsPage />} />
                <Route path="/store/profile" element={<ProfilePage />} />
                <Route path="/store/cashflow" element={<CashflowPage key={user?.id} />} />
                <Route path="/store/analytics" element={<StoreRevenuePage />} />
                <Route path="/store/refunds" element={<StoreRefundsPage />} />
                <Route path="/store/finance" element={<StoreFinancePage />} />
              </Route>

              {/* Store Owner Self-Delivery, POD & Shift/COD Handover Routes */}
              <Route
                element={
                  <ProtectedRoute allowedRoles={['STORE_OWNER', 'SUPER_ADMIN', 'SYSTEM_ADMIN']}>
                    <AppShellLayout />
                  </ProtectedRoute>
                }
              >
                <Route path="/driver/shifts" element={<DriverShiftManagement />} />
                <Route path="/driver/deliveries" element={<DriverDeliveryPage />} />
              </Route>

              {/* Dedicated SYSTEM_STAFF Hardware & Warranty Workspace (Zero Finance/Admin Governance) */}
              <Route
                element={
                  <ProtectedRoute allowedRoles={['SYSTEM_STAFF']}>
                    <AppShellLayout />
                  </ProtectedRoute>
                }
              >
                <Route path="/system-staff" element={<Navigate to="/system-staff/devices" replace />} />
                <Route path="/system-staff/devices" element={<SystemStaffWorkspace section="DEVICES" />} />
                <Route path="/system-staff/allocated" element={<SystemStaffWorkspace section="ALLOCATED" />} />
                <Route path="/system-staff/contracts" element={<SystemStaffWorkspace section="CONTRACTS" />} />
                <Route path="/system-staff/diagnostics" element={<SystemStaffWorkspace section="DIAGNOSTICS" />} />
                <Route path="/system-staff/inspection-warranty" element={<SystemStaffWorkspace section="INSPECTION_WARRANTY" />} />
                <Route path="/system-staff/returns" element={<SystemStaffWorkspace section="RETURNS" />} />
                <Route path="/system-staff/health" element={<Navigate to="/system-staff/diagnostics" replace />} />
                <Route path="/system-staff/warranty" element={<Navigate to="/system-staff/inspection-warranty" replace />} />
                <Route path="/system-staff/templates" element={<Navigate to="/system-staff/devices" replace />} />
                <Route path="/system-staff/profile" element={<ProfilePage />} />
              </Route>

              {/* Customer routes share the collapsible desktop sidebar. */}
              <Route
                element={
                  <ProtectedRoute allowedRoles={['CUSTOMER']}>
                    <AppShellLayout />
                  </ProtectedRoute>
                }
              >
                <Route path="/customer" element={<Navigate to="/customer/home" replace />} />
                <Route path="/customer/home" element={<CustomerHomePage />} />
                <Route path="/customer/keymap" element={<CustomerKeymapPage />} />
                <Route path="/customer/pair-device" element={<Navigate to="/customer/home" replace />} />
                <Route path="/customer/diagnostics" element={<Navigate to="/customer/keymap?tab=diagnostics" replace />} />
                <Route path="/customer/rentals" element={<CustomerRentalsPage />} />
                <Route path="/customer/devices/:id" element={<CustomerDeviceDetailPage />} />
                <Route path="/customer/orders" element={<CustomerOrdersPage />} />
                <Route path="/customer/insights" element={<CustomerInsightsPage />} />
                <Route path="/customer/profile" element={<ProfilePage />} />
                <Route path="/customer/become-store-owner" element={<BecomeStoreOwnerPage />} />
              </Route>

              {/* Admin routes share the same collapsible desktop sidebar. */}
              <Route
                element={
                  <ProtectedRoute allowedRoles={['SUPER_ADMIN', 'SYSTEM_ADMIN', 'ADMIN']}>
                    <AppShellLayout />
                  </ProtectedRoute>
                }
              >
                <Route path="/admin" element={<Navigate to="/admin/dashboard" replace />} />
                <Route path="/admin/dashboard" element={<AdminDashboard />} />
                <Route path="/admin/payouts" element={<AdminPayoutsPage />} />
                <Route path="/admin/cashflow" element={<CashflowPage key={user?.id} />} />
                <Route
                  path="/admin/refunds"
                  element={
                    <ProtectedRoute allowedRoles={['SUPER_ADMIN']}>
                      <AdminRefundsPage />
                    </ProtectedRoute>
                  }
                />
                <Route path="/admin/rental-activation" element={<AdminRentalActivationPage />} />
                <Route path="/admin/profile" element={<ProfilePage />} />
              </Route>

              {/* Universal Authenticated Profile Route */}
              <Route
                path="/profile"
                element={
                  <ProtectedRoute>
                    {user?.role === 'CUSTOMER' ? (
                      <Navigate to="/customer/profile" replace />
                    ) : user?.role === 'STORE_OWNER' ? (
                      <Navigate to="/store/profile" replace />
                    ) : user?.role === 'SYSTEM_STAFF' ? (
                      <Navigate to="/system-staff/profile" replace />
                    ) : ['SUPER_ADMIN', 'SYSTEM_ADMIN', 'ADMIN'].includes(user?.role || '') ? (
                      <Navigate to="/admin/profile" replace />
                    ) : (
                      <AppShellLayout><ProfilePage /></AppShellLayout>
                    )}
                  </ProtectedRoute>
                }
              />

              {/* PayOS Web Checkout Return/Cancel Routes */}
              <Route path="/payment/success" element={<PayosReturnRedirect outcome="success" />} />
              <Route path="/payment/cancel" element={<PayosReturnRedirect outcome="cancel" />} />

              {/* Catch-all */}
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        </div>
        {showFooter && <Footer />}
        <DeliveryPolicyNotice />
      </div>
    </MotionConfig>
  );
};
