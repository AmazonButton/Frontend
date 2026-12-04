import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';

export interface RentalCustomerChoice {
  userId?: string | number | null;
  customerId?: string | number | null;
  fullName?: string | null;
  phone?: string | null;
  email?: string | null;
  defaultAddress?: string | null;
}

export const RentalCustomerPicker: React.FC<{
  storeId: string;
  disabled: boolean;
  onSelect: (customer: RentalCustomerChoice) => void;
}> = ({ storeId, disabled, onSelect }) => {
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [items, setItems] = useState<RentalCustomerChoice[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const timer = window.setTimeout(() => { setSearch(query.trim()); setPage(1); }, 300);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    let active = true;
    setLoading(true); setError(''); setItems([]);
    const fetchCandidates = async () => {
      try {
        return await api.get(`/stores/${encodeURIComponent(storeId)}/rental-customers`, {
          params: { page, pageSize: 5, ...(search ? { search } : {}) },
        });
      } catch (err: any) {
        if (err?.response?.status === 404) {
          return await api.get(`/stores/${encodeURIComponent(storeId)}/customers`, {
            params: { page, pageSize: 5, status: 'ACTIVE', ...(search ? { search } : {}) },
          });
        }
        throw err;
      }
    };
    fetchCandidates().then(response => {
      if (!active) return;
      const body = response.data;
      if (body?.success !== true || !Array.isArray(body.data)) throw new Error('Danh sách tài khoản chưa hợp lệ.');
      const totalPages = Number(body.pagination?.totalPages ?? 1);
      if (!Number.isSafeInteger(totalPages) || totalPages < 0) throw new Error('Chưa có thông tin phân trang tài khoản.');
      if (body.data.some((row: any) => !row || (row.customerId == null && row.userId == null && !row.email && !row.phone) || (row.storeId != null && String(row.storeId) !== storeId))) throw new Error('Thông tin khách hàng không khớp cửa hàng.');
      const cleanItems = body.data.filter((row: any) => {
        const email = String(row.email || '').trim().toLowerCase();
        return !email.endsWith('.local') && !email.endsWith('@example.com');
      });
      setPages(Math.max(1, totalPages));
      if (page > Math.max(1, totalPages)) { setPage(Math.max(1, totalPages)); return; }
      setItems(cleanItems);
    }).catch(() => {
      if (active) setError('Chưa tải được tài khoản khách hàng. Bạn có thể thử lại hoặc nhập SĐT/email bên dưới.');
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [storeId, search, page, revision]);

  const pending = loading || query.trim() !== search;
  return <section aria-label="Chọn nhanh tài khoản khách hàng" className="space-y-3 rounded-xl border border-zinc-200 bg-slate-50/60 p-4 dark:border-zinc-700 dark:bg-zinc-800/30">
    <div><h3 className="text-sm font-semibold">Chọn tài khoản khách hàng</h3><p className="mt-1 text-xs text-zinc-500">Tìm và chọn tài khoản khách hàng đã đăng ký trên hệ thống để tự điền thông tin, hoặc nhập SĐT/email trực tiếp bên dưới.</p></div>
    <div>
      <label htmlFor="rental-customer-search" className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">Tìm tên, số điện thoại hoặc email</label>
      <input
        id="rental-customer-search"
        name="rentalCustomerSearch"
        type="search"
        autoComplete="off"
        value={query}
        disabled={disabled}
        onChange={event => setQuery(event.target.value)}
        placeholder="Nhập tên, SĐT hoặc email khách hàng…"
        className="min-h-10 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm outline-none focus:border-[#287DA8] dark:border-zinc-700 dark:bg-zinc-900"
      />
    </div>
    {error ? <div role="alert" className="text-xs text-amber-700 dark:text-amber-300">{error}<button type="button" disabled={disabled || loading} onClick={() => setRevision(value => value + 1)} className="ml-2 min-h-9 underline">Thử lại</button></div> : pending ? <p role="status" className="py-3 text-xs text-zinc-500">Đang tìm tài khoản…</p> : items.length ? <ul className="max-h-60 divide-y divide-zinc-100 overflow-y-auto rounded-xl border border-zinc-200 bg-white dark:divide-zinc-800 dark:border-zinc-700 dark:bg-zinc-900">{items.map(customer => <li key={String(customer.customerId ?? customer.userId ?? customer.email ?? customer.phone)} className="flex items-center justify-between gap-3 p-3"><div className="min-w-0"><p className="break-words text-sm font-medium">{customer.fullName || 'Chưa có tên khách hàng'}</p><p className="mt-1 break-words text-xs text-zinc-500">{[customer.phone, customer.email].filter(Boolean).join(' · ') || 'Chưa có SĐT/email'}</p></div><button type="button" disabled={disabled || (!customer.phone && !customer.email)} aria-label={`Chọn tài khoản ${customer.fullName || customer.email || customer.phone || customer.userId || customer.customerId}`} onClick={() => onSelect(customer)} className="min-h-9 shrink-0 rounded-lg border border-[#287DA8]/30 px-3 text-xs font-semibold text-[#287DA8] hover:bg-sky-50 disabled:opacity-40 dark:text-sky-300 dark:hover:bg-sky-950/30">Chọn</button></li>)}</ul> : <p className="py-3 text-xs text-zinc-500">Không tìm thấy tài khoản khách hàng phù hợp. Bạn vẫn có thể nhập SĐT/email tài khoản đã đăng ký bên dưới.</p>}
    {!error && <nav aria-label="Phân trang chọn khách hàng" className="flex items-center justify-between text-xs text-zinc-500"><span>Trang {page}/{pages}</span><div className="flex gap-2"><button type="button" disabled={disabled || pending || page <= 1} onClick={() => setPage(value => value - 1)} className="min-h-9 rounded-lg border px-3 disabled:opacity-40">Trước</button><button type="button" disabled={disabled || pending || page >= pages} onClick={() => setPage(value => value + 1)} className="min-h-9 rounded-lg border px-3 disabled:opacity-40">Sau</button></div></nav>}
  </section>;
};
