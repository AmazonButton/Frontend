import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation } from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Info, Store, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { api, apiSessionMarker } from '../../services/api';
import { financeStoreId } from '../../services/store-finance-flow';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';

export function StoreSubscriptionNotice() {
  const { user, isAuthenticated, isLoading } = useAuth();
  const { pathname } = useLocation();
  const storeId = financeStoreId(user);
  const owner = !isLoading && isAuthenticated && user?.role === 'STORE_OWNER' && !!storeId;
  const identity = `${user?.id}:${storeId}`;
  const [missingFor, setMissingFor] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [checkedFor, setCheckedFor] = useState<string | null>(null);
  const dismissed = useRef<string | null>(null);
  const manuallyOpened = useRef(false);
  const dialog = useRef<HTMLElement>(null);
  const reduced = useReducedMotion();
  const visible = owner && open;
  useBodyScrollLock(visible);

  useEffect(() => {
    setMissingFor(null);
    setCheckedFor(null);
    if (!owner) { setOpen(false); return; }
    let active = true;
    let pending = false;
    const session = apiSessionMarker();
    const check = async () => {
      if (pending || document.visibilityState === 'hidden') return;
      pending = true;
      try {
        const response = await api.get('/store/subscriptions/current');
        if (!active || session !== apiSessionMarker()) return;
        const body = response.data;
        if (body?.success !== true || !Object.prototype.hasOwnProperty.call(body, 'data')) return;
        const sub = body.data;
        if (sub !== null && (!sub || String(sub.storeId) !== String(storeId))) return;
        const start = sub ? Date.parse(sub.startDate) : NaN;
        const end = sub ? Date.parse(sub.endDate) : NaN;
        if (sub && (!Number.isFinite(start) || !Number.isFinite(end) || end <= start)) return;
        const valid = sub && sub.status === 'ACTIVE' && start <= Date.now() && end > Date.now();
        setCheckedFor(identity);
        if (valid) { setMissingFor(null); return; }
        setMissingFor(identity);
        let seen = dismissed.current === identity;
        try { seen ||= sessionStorage.getItem(`sob_store_plan_notice_${identity}`) === 'seen'; } catch {}
        if (!seen && !pathname.startsWith('/store/service-plans')) setOpen(true);
      } catch { /* An API failure is not proof that a store has no subscription. */ }
      finally { pending = false; }
    };
    void check();
    const timer = window.setInterval(check, 15000);
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    return () => { active = false; clearInterval(timer); window.removeEventListener('focus', check); document.removeEventListener('visibilitychange', check); };
  }, [owner, identity, storeId]);

  const close = () => {
    manuallyOpened.current = false;
    dismissed.current = identity;
    try { sessionStorage.setItem(`sob_store_plan_notice_${identity}`, 'seen'); } catch {}
    setOpen(false);
  };
  useEffect(() => {
    if (!visible) return;
    const previous = document.activeElement as HTMLElement | null;
    dialog.current?.focus();
    return () => previous?.focus();
  }, [visible]);
  if (!owner) return null;
  return <>
    <button type="button" onClick={() => { manuallyOpened.current = true; setOpen(true); }} aria-label="Thông tin gói dịch vụ cửa hàng" aria-haspopup="dialog" title="Thông tin gói dịch vụ cửa hàng" className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-[#287DA8] dark:text-slate-300 dark:hover:bg-zinc-800"><Info size={20} /></button>
    {createPortal(<AnimatePresence>{visible && <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: reduced ? 0 : 0.18 }} className="fixed inset-0 z-[110] grid place-items-center overflow-y-auto bg-slate-950/55 p-4 backdrop-blur-sm">
      <motion.section ref={dialog} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="store-plan-notice-title" onKeyDown={event => { if (event.key === 'Tab') { const nodes = dialog.current?.querySelectorAll<HTMLElement>('button,a'); if (!nodes?.length) return; const first = nodes[0]; const last = nodes[nodes.length - 1]; if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog.current)) { event.preventDefault(); last.focus(); } else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); } } }} initial={reduced ? false : { y: 20, scale: 0.97 }} animate={{ y: 0, scale: 1 }} className="relative my-auto w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl outline-none dark:border-slate-700 dark:bg-slate-900">
        <button type="button" onClick={close} aria-label="Đóng thông báo" className="absolute right-4 top-4 rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"><X size={18} /></button>
        <div className="mb-4 grid h-12 w-12 place-items-center rounded-xl bg-sky-50 text-[#287DA8] dark:bg-sky-950 dark:text-sky-300"><Store size={25} /></div>
        <h2 id="store-plan-notice-title" className="pr-8 text-xl font-bold text-slate-900 dark:text-white">Kích hoạt quyền đăng bán cho cửa hàng</h2>
        <p className="mt-3 text-sm leading-6 text-slate-600 dark:text-slate-300">{checkedFor !== identity ? 'Đang kiểm tra trạng thái gói dịch vụ. Bạn có thể xem chi tiết tại trang gói dịch vụ cửa hàng.' : missingFor === identity ? 'Cửa hàng của bạn chưa có gói dịch vụ còn hiệu lực. Vui lòng đăng ký gói phù hợp để đăng sản phẩm lên sàn và tiếp cận khách hàng trên hệ thống.' : 'Cửa hàng của bạn đang có gói dịch vụ còn hiệu lực. Bạn có thể xem thời hạn và quyền lợi hoặc lựa chọn gói phù hợp tại trang gói dịch vụ.'}</p>
        <p className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/30 dark:text-amber-200">Khi gói được kích hoạt, thông báo sẽ không tự xuất hiện lúc đăng nhập. Bạn vẫn có thể mở lại bằng nút thông tin trên thanh đầu trang.</p>
        <div className="mt-6 flex flex-wrap justify-end gap-2"><Link to="/store/service-plans" className="rounded-lg bg-[#287DA8] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#21698e]">Xem gói dịch vụ</Link></div>
      </motion.section>
    </motion.div>}</AnimatePresence>, document.body)}
  </>;
}
