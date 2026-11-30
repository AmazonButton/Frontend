import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MapPin, Phone, Store, X } from 'lucide-react';
import { api } from '../../services/api';

export function StoreInfoModal({ store, onClose }: { store: any; onClose(): void }) {
  const [details, setDetails] = useState(store);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const dialog = useRef<HTMLElement>(null);
  const id = store.storeId || store.id;

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    if (!id) { setLoading(false); return; }
    api.get(`/stores/${encodeURIComponent(String(id))}`).then(({ data }) => {
      if (active) setDetails({ ...store, ...(data.data || data) });
    }).catch(() => {
      if (active) setError('Chưa tải được thông tin mới nhất của cửa hàng.');
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [id, store, attempt]);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    dialog.current?.focus();
    return () => { previous?.focus(); };
  }, []);

  return createPortal(<div className="fixed inset-0 z-[110] grid place-items-center overflow-y-auto bg-slate-950/55 p-4" onClick={onClose}>
    <section ref={dialog} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="store-info-title" onClick={event => event.stopPropagation()} onKeyDown={event => {
      if (event.key === 'Escape') onClose();
      if (event.key !== 'Tab') return;
      const elements = dialog.current?.querySelectorAll<HTMLElement>('button, a[href]');
      if (!elements?.length) return;
      const first = elements[0], last = elements[elements.length - 1];
      if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog.current)) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    }} className="relative my-auto max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-6 shadow-xl outline-none dark:bg-zinc-900">
      <button type="button" onClick={onClose} aria-label="Đóng thông tin cửa hàng" className="absolute right-3 top-3 rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-zinc-800"><X size={20}/></button>
      <div className="flex items-center gap-2 pr-8 text-[#287DA8] dark:text-sky-400"><Store size={22}/><h2 id="store-info-title" className="text-lg font-bold">{details.name || 'Thông tin cửa hàng'}</h2></div>
      {loading && <p role="status" className="mt-4 text-sm text-slate-500">Đang tải thông tin cửa hàng…</p>}
      {error && <div role="status" className="mt-4 text-sm text-amber-700 dark:text-amber-300">{error}<button type="button" onClick={() => setAttempt(value => value + 1)} className="ml-2 font-semibold underline">Thử lại</button></div>}
      <dl className="mt-5 space-y-4 text-sm">
        {(details.ownerName || details.owner?.fullName) && <div><dt className="font-semibold text-slate-800 dark:text-white">Chủ cửa hàng</dt><dd className="mt-1 text-slate-600 dark:text-slate-300">{details.ownerName || details.owner?.fullName}</dd></div>}
        <div><dt className="font-semibold text-slate-800 dark:text-white">Địa chỉ cửa hàng</dt><dd className="mt-1 flex items-start gap-2 break-words text-slate-600 dark:text-slate-300"><MapPin size={16} className="mt-0.5 shrink-0"/>{details.address || 'Chưa cập nhật'}</dd></div>
        <div><dt className="font-semibold text-slate-800 dark:text-white">Số điện thoại</dt><dd className="mt-1 flex items-center gap-2 text-slate-600 dark:text-slate-300"><Phone size={16}/>{details.phone ? <a className="text-[#287DA8] hover:underline dark:text-sky-400" href={`tel:${String(details.phone).replace(/[^+\d]/g, '')}`}>{details.phone}</a> : 'Chưa cập nhật'}</dd></div>
        <div><dt className="font-semibold text-slate-800 dark:text-white">Mã cửa hàng</dt><dd className="mt-1 text-slate-600 dark:text-slate-300">{details.code || 'Chưa cập nhật'}</dd></div>
      </dl>
      <button type="button" onClick={onClose} className="mt-6 w-full rounded-lg bg-[#287DA8] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#206588]">Đóng</button>
    </section>
  </div>, document.body);
}
