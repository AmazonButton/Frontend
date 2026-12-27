import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { BarChart3, ChevronDown, RotateCcw } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';

export const ADMIN_REVENUE_LINKS = [
  { to: '/admin/cashflow', label: 'Dòng tiền & đối soát', icon: BarChart3 },
  { to: '/admin/refunds', label: 'Hoàn tiền nền tảng', icon: RotateCcw },
  { to: '/admin/dashboard?section=ANALYTICS', label: 'Tổng quan doanh thu', icon: BarChart3 },
];

export const AdminRevenueNavigation: React.FC<{
  mobile?: boolean; collapsed?: boolean;
  onExpandSidebar?: () => void; onNavigate?: () => void;
}> = ({ mobile = false, collapsed = false, onExpandSidebar, onNavigate }) => {
  const { user } = useAuth();
  const isSuperAdmin = user?.role === 'SUPER_ADMIN';
  const visibleLinks = ADMIN_REVENUE_LINKS.filter(
    (item) => isSuperAdmin || item.to !== '/admin/refunds',
  );
  const location = useLocation();
  const section = new URLSearchParams(location.search).get('section');
  const isRevenue = location.pathname === '/admin/cashflow' || (isSuperAdmin && location.pathname === '/admin/refunds') || (location.pathname === '/admin/dashboard' && section === 'ANALYTICS');
  const [expanded, setExpanded] = useState(isRevenue);
  const trigger = useRef<HTMLButtonElement>(null);
  const reducedMotion = useReducedMotion();
  const submenuId = `admin-revenue-submenu-${mobile ? 'mobile' : 'desktop'}`;
  useEffect(() => { if (isRevenue) setExpanded(true); }, [isRevenue, location.pathname, location.search]);

  return <div className={mobile ? 'sm:col-span-2' : ''} onKeyDown={event => {
    if (event.key === 'Escape' && expanded) { event.preventDefault(); event.stopPropagation(); setExpanded(false); trigger.current?.focus(); }
  }}>
    <button ref={trigger} type="button" aria-label="Báo cáo & doanh thu" title="Báo cáo & doanh thu" aria-expanded={expanded && !collapsed} aria-controls={submenuId}
      onClick={() => { if (collapsed) { onExpandSidebar?.(); setExpanded(true); } else setExpanded(value => !value); }}
      className={`flex min-h-11 w-full items-center rounded-lg text-left text-[13px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#287DA8] ${mobile ? 'px-3' : ''} ${isRevenue ? 'bg-[#287DA8]/5 text-[#287DA8] dark:bg-sky-950/30 dark:text-sky-300' : 'text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800'}`}>
      <span className={`flex h-10 shrink-0 items-center justify-center ${mobile ? 'mr-3' : 'w-10'}`}><BarChart3 aria-hidden="true" size={18} strokeWidth={1.5} /></span>
      {!collapsed && <><span className="min-w-0 flex-1">Báo cáo & doanh thu</span><ChevronDown aria-hidden="true" className={`mx-2 h-3.5 w-3.5 shrink-0 transition-transform duration-150 motion-reduce:transition-none ${expanded ? 'rotate-180' : ''}`} /></>}
    </button>
    <AnimatePresence initial={false}>
      {expanded && !collapsed && <motion.div id={submenuId} key="revenue-submenu" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: reducedMotion ? 0 : 0.18, ease: 'easeOut' }} className="overflow-hidden">
        <ul className="my-1 ml-5 space-y-1 border-l border-zinc-200 pl-2 dark:border-zinc-800">
          {visibleLinks.map(({ to, label, icon: Icon }) => {
            const active = to === '/admin/cashflow' ? location.pathname === '/admin/cashflow' : to === '/admin/refunds'
              ? location.pathname === '/admin/refunds'
              : location.pathname === '/admin/dashboard' && section === 'ANALYTICS';
            return <li key={to}><Link to={to} onClick={onNavigate} aria-current={active ? 'page' : undefined} className={`flex min-h-11 items-center gap-2 rounded-lg px-2.5 py-2 text-xs leading-5 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#287DA8] ${active ? 'bg-[#287DA8]/10 font-semibold text-[#287DA8] dark:bg-sky-950/50 dark:text-sky-300' : 'font-medium text-zinc-500 hover:bg-zinc-100 hover:text-[#287DA8] dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-sky-300'}`}>
              <Icon aria-hidden="true" size={16} strokeWidth={1.5} className="shrink-0" /><span>{label}</span>
            </Link></li>;
          })}
        </ul>
      </motion.div>}
    </AnimatePresence>
  </div>;
};
