import { StoreSubscriptionNotice } from '../components/store/StoreSubscriptionNotice';
import { openDeliveryPolicyNotice } from '../services/delivery-policy-notice';
import React, { useState, useEffect } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useSound } from '../context/OrderSoundContext';
import { Info, LogOut, Shield, Store, Sun, Moon, Volume2, VolumeX, Menu, X, ShoppingCart, Wrench } from 'lucide-react';
import { HeaderNavigation } from '../components/common/HeaderNavigation';
import { LogoutConfirmModal } from '../components/common/LogoutConfirmModal';
import { NotificationBellPopover } from '../components/common/NotificationBellPopover';

import { ROLE_BADGE_META, isAdminRole, isSystemStaffRole } from '../utils/authority';

const CART_KEY = 'sob_storefront_cart_v1';
const readCartCount = () => { try { const items = JSON.parse(localStorage.getItem(CART_KEY) || '[]'); return Array.isArray(items) ? items.reduce((sum, line) => sum + (Number(line?.quantity) || 0), 0) : 0; } catch { return 0; } };

const MotionLink = (motion.create || motion)(Link);

export const Navbar: React.FC = () => {
  const { user, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const { isSoundEnabled, toggleSound } = useSound();
  const navigate = useNavigate();
  const location = useLocation();

  const [showLogoutModal, setShowLogoutModal] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isScrolled, setIsScrolled] = useState(false);
  const [cartCount, setCartCount] = useState(readCartCount);
  const [cartBump, setCartBump] = useState(false);
  const isCustomer = user?.role === 'CUSTOMER';
  const isStoreUser = user?.role === 'STORE_OWNER';

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [location.pathname, location.hash, location.search]);

  // Auto-dismiss logout modal if route goes to login or user is logged out
  useEffect(() => {
    if (showLogoutModal && (location.pathname === '/login' || !user)) {
      setShowLogoutModal(false);
    }
  }, [location.pathname, user, showLogoutModal]);

  useEffect(() => {
    const handleScroll = () => {
      if (window.scrollY > 50) {
        setIsScrolled(true);
      } else {
        setIsScrolled(false);
      }
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  // Sync user avatar with ProfilePage storage and realtime event
  const getResolvedAvatar = (u: any) => {
    if (!u) return null;
    const uid = u.id || u.userId || 'store-owner';
    return (
      u.avatarUrl ||
      u.avatar ||
      (u.role === 'STORE_OWNER' && u.store?.logoUrl ? u.store.logoUrl : null) ||
      (typeof window !== 'undefined' ? localStorage.getItem(`sob_avatar_${uid}`) : null) ||
      null
    );
  };

  const [userAvatar, setUserAvatar] = useState<string | null>(() => getResolvedAvatar(user));

  useEffect(() => {
    const syncAvatar = (e?: any) => {
      if (e?.detail !== undefined) {
        setUserAvatar(e.detail);
        return;
      }
      setUserAvatar(getResolvedAvatar(user));
    };

    syncAvatar();
    window.addEventListener('sob_avatar_updated', syncAvatar);
    window.addEventListener('storage', syncAvatar);
    return () => {
      window.removeEventListener('sob_avatar_updated', syncAvatar);
      window.removeEventListener('storage', syncAvatar);
    };
  }, [user]);

  useEffect(() => {
    const syncCart = () => setCartCount(readCartCount());
    const bumpCart = () => { syncCart(); setCartBump(true); window.setTimeout(() => setCartBump(false), 450); };
    window.addEventListener('storage', syncCart);
    window.addEventListener('sob_cart_updated', syncCart);
    window.addEventListener('sob_cart_item_added', bumpCart);
    return () => { window.removeEventListener('storage', syncCart); window.removeEventListener('sob_cart_updated', syncCart); window.removeEventListener('sob_cart_item_added', bumpCart); };
  }, []);

  const isActive = (path: string) => location.pathname === path;

  const getRoleBadge = (role: string) => {
    return ROLE_BADGE_META[role] || ROLE_BADGE_META.CUSTOMER;
  };

  const getDisplayName = (name?: string) => {
    if (!name) return '';
    // Strip trailing parentheses like "(Super Admin)" or "(Store Owner)"
    return name.replace(/\s*\([^)]*\)/g, '').trim();
  };

  const getProfileRoute = (role?: string) => {
    if (role === 'CUSTOMER') return '/customer/profile';
    if (role === 'STORE_OWNER') return '/store/profile';
    if (role === 'SYSTEM_STAFF') return '/system-staff/profile';
    if (['SUPER_ADMIN', 'SYSTEM_ADMIN', 'ADMIN'].includes(role || '')) return '/admin/profile';
    return '/profile';
  };

  const getInitials = (name?: string) => {
    if (!name) return 'U';
    const cleanName = getDisplayName(name) || name;
    const parts = cleanName.trim().split(' ');
    if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
    return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
  };

  return (
    <header
      data-navbar="true"
      className={`fixed top-0 left-0 w-full z-50 transition-[background-color,border-color,box-shadow] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] ${
        location.pathname !== '/' || user || isScrolled
          ? 'bg-white/95 dark:bg-zinc-900/95 backdrop-blur-md shadow-sm border-b border-slate-200/80 dark:border-zinc-800'
          : 'bg-transparent border-b border-transparent backdrop-blur-sm'
      }`}
    >
      <div className={`h-16 flex items-center justify-between gap-2 sm:gap-4 transition-[padding] duration-200 ${
        user ? 'w-full px-4 sm:px-6 lg:px-8' : 'max-w-7xl mx-auto px-4 sm:px-6 lg:px-8'
      }`}>

        {/* ================================================================= */}
        {/* LEFT: Clean Brand Logo & Name                                     */}
        {/* ================================================================= */}
        <div className="flex items-center gap-6 shrink-0">
          <Link to="/" className="flex items-center gap-2.5 group">
            <div className="w-8 h-8 rounded-xl overflow-hidden border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-1 flex items-center justify-center shrink-0">
              <img
                src="/assets/logo.png"
                width={32}
                height={32}
                decoding="async"
                alt="Smart Order Button"
                className="w-full h-full object-contain"
              />
            </div>
            <span className="hidden sm:block text-base font-bold tracking-tight text-slate-900 dark:text-white">
              Smart Order Button
            </span>
          </Link>
        </div>

        {/* ================================================================= */}
        {/* CENTER: Clean Minimalist Navigation Pill                          */}
        {/* ================================================================= */}
        

        {user && isAdminRole(user.role) && (
          <nav aria-label="Äiá»u hÆ°á»›ng admin" className="hidden lg:flex items-center gap-1 rounded-xl border border-slate-200/80 bg-slate-50/70 p-1 dark:border-zinc-800 dark:bg-zinc-900/70">
            {[
              { to: '/admin/dashboard', label: 'Quáº£n trá»‹', icon: Shield },
            ].map(({ to, label, icon: Icon }) => (
              <Link
                key={to}
                to={to}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                  isActive(to)
                    ? 'bg-white text-[#0E6BA8] shadow-sm dark:bg-zinc-800 dark:text-sky-400'
                    : 'text-slate-500 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {label}
              </Link>
            ))}
          </nav>
        )}

        {!user && (
          <div className="hidden lg:flex items-center justify-center">
            <HeaderNavigation />
          </div>
        )}

        {/* ================================================================= */}
        {/* RIGHT: Realtime Notifications & Clean Profile Dropdown            */}
        {/* ================================================================= */}
        <div className="flex items-center gap-2 sm:gap-3">
          {user ? (
            <div className="flex items-center gap-1.5 sm:gap-2">
              {isCustomer && location.pathname !== '/shop' && (
                <Link
                  to="/shop"
                  aria-label="KhÃ´ng gian mua sáº¯m"
                  className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-lg bg-[#287DA8] px-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#206588] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#287DA8] focus-visible:ring-offset-2 dark:focus-visible:ring-offset-zinc-900"
                >
                  <ShoppingCart aria-hidden="true" className="h-4 w-4" />
                  <span className="sm:hidden">Mua sáº¯m</span>
                  <span className="hidden sm:inline">KhÃ´ng gian mua sáº¯m</span>
                </Link>
              )}
              {user.role === 'STORE_OWNER' && !['/store/dashboard', '/store/finance', '/store/service-plans'].includes(location.pathname) && (
                <Link
                  to="/store/dashboard"
                  aria-label="Quáº£n lÃ½ cá»­a hÃ ng"
                  className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-lg bg-[#287DA8] px-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#206588] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#287DA8] focus-visible:ring-offset-2 dark:focus-visible:ring-offset-zinc-900"
                >
                  <Store aria-hidden="true" className="h-4 w-4" />
                  <span className="sm:hidden">Quáº£n lÃ½</span>
                  <span className="hidden sm:inline">Quáº£n lÃ½ cá»­a hÃ ng</span>
                </Link>
              )}
              {isSystemStaffRole(user.role) && location.pathname !== '/system-staff/devices' && (
                <Link
                  to="/system-staff/devices"
                  aria-label="Ká»¹ thuáº­t há»‡ thá»‘ng"
                  className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-lg bg-[#287DA8] px-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#206588] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#287DA8] focus-visible:ring-offset-2 dark:focus-visible:ring-offset-zinc-900"
                >
                  <Wrench aria-hidden="true" className="h-4 w-4" />
                  <span className="sm:hidden">Ká»¹ thuáº­t</span>
                  <span className="hidden sm:inline">Ká»¹ thuáº­t há»‡ thá»‘ng</span>
                </Link>
              )}
              {isAdminRole(user.role) && location.pathname !== '/admin/dashboard' && (
                <Link
                  to="/admin/dashboard"
                  aria-label="Quáº£n trá»‹ há»‡ thá»‘ng"
                  className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-lg bg-[#287DA8] px-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#206588] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#287DA8] focus-visible:ring-offset-2 dark:focus-visible:ring-offset-zinc-900"
                >
                  <Shield aria-hidden="true" className="h-4 w-4" />
                  <span className="sm:hidden">Quáº£n trá»‹</span>
                  <span className="hidden sm:inline">Quáº£n trá»‹ há»‡ thá»‘ng</span>
                </Link>
              )}
              <div role="group" aria-label="ThÃ´ng bÃ¡o vÃ  giao diá»‡n" className="flex shrink-0 items-center gap-0.5 sm:gap-1">
                {isCustomer && location.pathname === '/shop' && <motion.button type="button" onClick={() => window.dispatchEvent(new Event('sob_open_cart'))} aria-label={`Má»Ÿ giá» hÃ ng, ${cartCount} sáº£n pháº©m`} title="Giá» hÃ ng" animate={cartBump ? { scale: [1, 1.2, 0.94, 1.05, 1] } : {}} transition={{ duration: 0.4 }} data-cart-target="true" className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#287DA8] dark:text-slate-300 dark:hover:bg-zinc-800 dark:hover:text-white"><ShoppingCart aria-hidden="true" className="h-5 w-5" />{cartCount > 0 && <motion.span key={cartCount} initial={{ scale: 0 }} animate={{ scale: 1 }} className="absolute -right-1 -top-1 grid h-4 min-w-4 place-items-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white">{cartCount}</motion.span>}</motion.button>}
                <NotificationBellPopover />
                {isStoreUser && (
                  <button
                    type="button"
                    onClick={toggleSound}
                    aria-pressed={isSoundEnabled}
                    aria-label="ChuÃ´ng Ä‘Æ¡n hÃ ng"
                    title={isSoundEnabled ? 'ChuÃ´ng Ä‘Æ¡n hÃ ng Ä‘ang báº­t â€” báº¥m Ä‘á»ƒ táº¯t' : 'ChuÃ´ng Ä‘Æ¡n hÃ ng Ä‘ang táº¯t â€” báº¥m Ä‘á»ƒ báº­t'}
                    className={`flex h-10 w-10 items-center justify-center rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#287DA8] cursor-pointer ${isSoundEnabled ? 'bg-emerald-50 text-emerald-600 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:text-emerald-400' : 'text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:text-zinc-500 dark:hover:bg-zinc-800'}`}
                  >
                    {isSoundEnabled ? <Volume2 aria-hidden="true" className="h-4 w-4" /> : <VolumeX aria-hidden="true" className="h-4 w-4" />}
                  </button>
                )}
                <button
                  type="button"
                  onClick={toggleTheme}
                  aria-label={theme === 'dark' ? 'Chuyá»ƒn sang giao diá»‡n sÃ¡ng' : 'Chuyá»ƒn sang giao diá»‡n tá»‘i'}
                  title={theme === 'dark' ? 'Chuyá»ƒn sang giao diá»‡n sÃ¡ng' : 'Chuyá»ƒn sang giao diá»‡n tá»‘i'}
                  className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#287DA8] dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-white cursor-pointer"
                >
                  {theme === 'dark' ? <Sun aria-hidden="true" className="h-4 w-4 text-amber-400" /> : <Moon aria-hidden="true" className="h-4 w-4" />}
                </button>
                {isCustomer && <button type="button" onClick={openDeliveryPolicyNotice} aria-label="ThÃ´ng tin giao hÃ ng vÃ  hoÃ n tiá»n" aria-haspopup="dialog" title="ThÃ´ng tin giao hÃ ng & hoÃ n tiá»n" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#287DA8] focus-visible:ring-offset-2 dark:text-slate-300 dark:hover:bg-zinc-800 dark:hover:text-white dark:focus-visible:ring-offset-zinc-900"><Info aria-hidden="true" className="h-5 w-5" /></button>}
                {isStoreUser && <StoreSubscriptionNotice key={user.id} />}
              </div>

              <div className="flex items-center gap-1.5">
                <Link
                  to={getProfileRoute(user.role)}
                  aria-label="Má»Ÿ trang tÃ i khoáº£n"
                  title="TÃ i khoáº£n cá»§a tÃ´i"
                  className="flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-2 sm:px-2.5 text-left transition hover:border-[#287DA8]/40 hover:bg-sky-50/50 dark:border-zinc-700 dark:bg-zinc-900 dark:hover:bg-zinc-800"
                >
                  <span className="w-7 h-7 rounded-lg bg-[#0E6BA8] text-white flex items-center justify-center overflow-hidden text-[11px] font-bold shrink-0">
                    {userAvatar ? (
                      <img src={userAvatar} alt="" className="w-full h-full object-cover" onError={() => setUserAvatar(null)} />
                    ) : (
                      getInitials(user.fullName)
                    )}
                  </span>
                  <div className="hidden lg:flex flex-col min-w-0">
                    <span className="max-w-32 truncate text-xs font-semibold text-slate-800 dark:text-zinc-100 leading-tight">
                      {getDisplayName(user.fullName)}
                    </span>
                    <span className="text-[10px] font-medium text-slate-400 leading-tight truncate">
                      {getRoleBadge(user.role).label}
                    </span>
                  </div>
                </Link>
                <button
                  type="button"
                  onClick={() => setShowLogoutModal(true)}
                  aria-label="ÄÄƒng xuáº¥t"
                  title="ÄÄƒng xuáº¥t"
                  className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-500 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:bg-rose-950/30 dark:hover:text-rose-400 cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-2 sm:gap-3">
              <Link
                to="/login"
                className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[#cce3ef] bg-[#eaf4f9] px-4 py-1.5 text-xs font-semibold text-[#216d92] transition-colors hover:border-[#afd2e4] hover:bg-[#dceef7] active:bg-[#cfe5f1] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#287DA8] dark:border-[#2a5267] dark:bg-[#183649] dark:text-[#a7deee] dark:hover:bg-[#21485e] dark:active:bg-[#2a5267]"
              >
                ÄÄƒng nháº­p
              </Link>
              {/* Mobile menu toggle (Guest only) */}
              <button
                type="button"
                onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
                className="lg:hidden p-2 rounded-xl text-slate-600 hover:text-slate-900 hover:bg-slate-100 dark:text-zinc-400 dark:hover:text-white dark:hover:bg-zinc-800 transition-colors"
                aria-label="Má»Ÿ menu Ä‘iá»u hÆ°á»›ng"
                aria-expanded={mobileMenuOpen}
                aria-controls="guest-navigation"
              >
                {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Mobile Navigation Dropdown (Guest only) */}
      <AnimatePresence>
        {mobileMenuOpen && !user && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.25, ease: 'easeInOut' }}
            id="guest-navigation"
            className="lg:hidden max-h-[calc(100dvh-4rem)] overflow-y-auto border-t border-slate-200/80 dark:border-zinc-800 bg-white/95 dark:bg-[#09090B]/95 backdrop-blur-md px-4 py-4"
          >
            <div className="flex flex-col space-y-1">
              
              <HeaderNavigation isMobile={true} onMobileSelect={() => setMobileMenuOpen(false)} />
              <div className="pt-3 mt-2 border-t border-slate-100 dark:border-zinc-800 flex flex-col gap-2">
                <Link
                  to="/login"
                  onClick={() => setMobileMenuOpen(false)}
                  className="inline-flex min-h-11 w-full items-center justify-center rounded-lg border border-[#cce3ef] bg-[#eaf4f9] px-4 py-2 text-xs font-semibold text-[#216d92] transition-colors hover:border-[#afd2e4] hover:bg-[#dceef7] active:bg-[#cfe5f1] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#287DA8] dark:border-[#2a5267] dark:bg-[#183649] dark:text-[#a7deee] dark:hover:bg-[#21485e] dark:active:bg-[#2a5267]"
                >
                  ÄÄƒng nháº­p
                </Link>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      

      {/* Designer Logout Confirmation Modal */}
      <LogoutConfirmModal
        isOpen={showLogoutModal && !!user}
        onClose={() => setShowLogoutModal(false)}
        onConfirm={() => {
          setShowLogoutModal(false);
          logout();
          navigate('/login', { replace: true });
        }}
        user={user}
      />
    </header>
  );
};
