import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Link, useLocation } from 'react-router-dom';
import { Info, MapPin, Wallet, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';
import { OPEN_DELIVERY_POLICY_NOTICE } from '../../services/delivery-policy-notice';

const noticeKey = (id: string) => `sob_delivery_notice_v1_${id}`;

export function DeliveryPolicyNotice() {
  const { user, isAuthenticated, isLoading } = useAuth();
  const { pathname } = useLocation();
  const userId = user?.id;
  const eligible = !isLoading && isAuthenticated && user?.role === 'CUSTOMER'
    && !/^\/(login|register|phone-auth|verify-email|forgot-password|reset-password)(\/|$)/.test(pathname);
  const [open, setOpen] = useState(false);
  const dismissed = useRef<string | null>(null);
  const dialog = useRef<HTMLElement>(null);
  const reduceMotion = useReducedMotion();
  const visible = open && eligible;
  useBodyScrollLock(visible);

  useEffect(() => {
    if (!isAuthenticated) { setOpen(false); dismissed.current = null; return; }
    if (!eligible || !userId) return;
    let acknowledged = dismissed.current === userId;
    try { acknowledged = acknowledged || sessionStorage.getItem(noticeKey(userId)) === 'seen'; } catch { /* Use the in-memory acknowledgement. */ }
    setOpen(!acknowledged);
  }, [eligible, isAuthenticated, userId]);

  useEffect(() => {
    if (!eligible) return;
    const reopen = () => setOpen(true);
    window.addEventListener(OPEN_DELIVERY_POLICY_NOTICE, reopen);
    return () => window.removeEventListener(OPEN_DELIVERY_POLICY_NOTICE, reopen);
  }, [eligible]);

  const close = useCallback(() => {
    if (userId) {
      dismissed.current = userId;
      try { sessionStorage.setItem(noticeKey(userId), 'seen'); } catch { /* Storage is optional. */ }
    }
    setOpen(false);
  }, [userId]);

  useEffect(() => {
    if (!visible) return;
    const previous = document.activeElement as HTMLElement | null;
    dialog.current?.focus();
    return () => { previous?.focus(); };
  }, [visible]);

  return createPortal(<AnimatePresence>
    {visible && <motion.div key="delivery-policy" initial={{ opacity: reduceMotion ? 1 : 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: reduceMotion ? 0 : 0.18 }} className="fixed inset-0 z-[105] grid place-items-center overflow-y-auto bg-slate-950/55 p-4 backdrop-blur-sm" onClick={close}>
      <motion.section ref={dialog} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="delivery-policy-title" aria-describedby="delivery-policy-intro" initial={reduceMotion ? false : { opacity: 0, y: 18, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={reduceMotion ? undefined : { opacity: 0, y: 8 }} transition={{ duration: reduceMotion ? 0 : 0.24, ease: [0.22, 1, 0.36, 1] }} onClick={event => event.stopPropagation()} onKeyDown={event => {
        if (event.key === 'Escape') { event.stopPropagation(); close(); }
        if (event.key !== 'Tab') return;
        const items = dialog.current?.querySelectorAll<HTMLElement>('button, a[href]');
        if (!items?.length) return;
        const first = items[0], last = items[items.length - 1];
        if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog.current)) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }} className="relative my-auto max-h-[90dvh] w-full max-w-xl overflow-y-auto rounded-2xl bg-white shadow-2xl outline-none dark:bg-zinc-900">
        <div className="border-b border-sky-100 bg-sky-50/80 px-5 py-5 sm:px-6 dark:border-zinc-800 dark:bg-sky-950/30">
          <button type="button" onClick={close} aria-label="Đóng thông báo" className="absolute right-3 top-3 rounded-lg p-2 text-slate-500 hover:bg-sky-100 dark:text-slate-400 dark:hover:bg-zinc-800"><X size={20}/></button>
          <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-[#287DA8] text-white"><Info size={22} aria-hidden="true"/></div>
          <h2 id="delivery-policy-title" className="pr-5 text-xl font-bold text-slate-900 dark:text-white">Thông tin giao hàng & hoàn tiền</h2>
          <p id="delivery-policy-intro" className="mt-1.5 text-sm leading-6 text-slate-600 dark:text-slate-300">Vui lòng lưu ý một số thông tin để việc đặt hàng và thanh toán được thuận tiện.</p>
        </div>
        <div className="space-y-5 px-5 py-5 text-sm leading-6 sm:px-6">
          <div className="flex items-start gap-3"><MapPin size={20} aria-hidden="true" className="mt-0.5 shrink-0 text-[#287DA8] dark:text-sky-400"/><div><h3 className="font-semibold text-slate-900 dark:text-white">Đặt hàng ở mọi khoảng cách</h3><p className="mt-1 text-slate-600 dark:text-slate-300">Đơn mua hàng thông thường không giới hạn khoảng cách. Cửa hàng quyết định tiếp nhận hoặc từ chối đơn theo khả năng giao hàng. Chỉ dịch vụ <strong>thuê nút bấm</strong> áp dụng giới hạn bán kính <strong>5 km</strong>.</p></div></div>
          <div className="flex items-start gap-3"><Wallet size={20} aria-hidden="true" className="mt-0.5 shrink-0 text-[#287DA8] dark:text-sky-400"/><div><h3 className="font-semibold text-slate-900 dark:text-white">Đã chuyển khoản nhưng cửa hàng không nhận đơn</h3><p className="mt-1 text-slate-600 dark:text-slate-300">Nếu bạn đã thanh toán chuyển khoản thành công nhưng cửa hàng từ chối nhận đơn, <strong>chủ cửa hàng sẽ xử lý hoàn tiền cho bạn qua PayOS</strong> sau khi hệ thống đối soát giao dịch và xác định tài khoản nhận hoàn. Bạn có thể theo dõi trạng thái hoàn tiền tại mục Đơn hàng của tôi. Hệ thống sẽ thông báo khi khoản hoàn được xác nhận thành công.</p></div></div>
          <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs leading-5 text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">Thanh toán thành công chưa đồng nghĩa đơn hàng đã được cửa hàng tiếp nhận. Vui lòng giữ mã đơn hàng và chứng từ thanh toán để thuận tiện khi cần hỗ trợ.</p>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-5 py-4 sm:px-6 dark:border-zinc-800">
          <Link to="/policies/payments" onClick={close} className="text-sm font-semibold text-[#287DA8] underline-offset-4 hover:underline dark:text-sky-400">Xem thông tin thanh toán</Link>
          <button type="button" onClick={close} className="rounded-lg bg-[#287DA8] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#206588]">Tôi đã hiểu</button>
        </div>
      </motion.section>
    </motion.div>}
  </AnimatePresence>, document.body);
}
