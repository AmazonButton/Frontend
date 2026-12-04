import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Tag, X, Plus, ArrowLeft, Loader2 } from 'lucide-react';
import { Product } from '../../types';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';
import { DiscountInput, ProductDiscount, discountedPrice, productDiscounts } from '../../services/product-discounts';
import { notifyCatalogChanged } from '../../services/catalog-sync';
import './product-discounts.css';
const money = (value: number) => new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND', maximumFractionDigits: 0 }).format(value);
const localDate = (value: Date) => new Date(value.getTime() - value.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
const dateLabel = (value: string) => {
  const d = new Date(value);
  if (isNaN(d.getTime())) return value;
  return d.toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
};
const snapTo10Min = (value: Date) => {
  const d = new Date(value.getTime());
  d.setMinutes(Math.floor(d.getMinutes() / 10) * 10, 0, 0);
  return localDate(d);
};
const defaultEndSameDay = (startIsoLocal: string) => {
  const datePart = (startIsoLocal || localDate(new Date())).slice(0, 10);
  return `${datePart}T23:50`;
};
const HOURS_24 = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'));
const MINUTES_10 = ['00', '10', '20', '30', '40', '50'];
function DateTime24Field({
  label,
  value,
  minDate,
  maxDate,
  minDateTime,
  onChange,
}: {
  label: string;
  value: string;
  minDate?: string;
  maxDate?: string;
  minDateTime?: string;
  onChange: (next: string) => void;
}) {
  const [datePart = '', timePart = '00:00'] = (value || '').split('T');
  const [rawH = '00', rawM = '00'] = timePart.split(':');
  const hourPart = HOURS_24.includes(rawH) ? rawH : '00';
  const snappedM = String(Math.floor(Number(rawM || 0) / 10) * 10).padStart(2, '0');
  const minutePart = MINUTES_10.includes(rawM) ? rawM : (MINUTES_10.includes(snappedM) ? snappedM : '00');
  const displayDate = datePart ? datePart.split('-').reverse().join('/') : '--/--/----';
  const [minD = '', minT = ''] = (minDateTime || '').split('T');
  const [minH = '', minM = ''] = minT.split(':');
  const isOnMinDate = Boolean(minD && datePart === minD);
  return (
    <div className="discount-datetime-field">
      <span className="discount-datetime-label">{label}</span>
      <div className="discount-datetime-row">
        <input name="productdiscountpanel-date-1"
          required
          type="date"
          min={minDate}
          max={maxDate}
          aria-label={`${label} - Ngày`}
          value={datePart}
          onChange={(e) => onChange(`${e.target.value}T${hourPart}:${minutePart}`)}
        />
        <select name="productdiscountpanel-select-2"
          aria-label={`${label} - Giờ (24h)`}
          value={hourPart}
          onChange={(e) => onChange(`${datePart}T${e.target.value}:${minutePart}`)}
        >
          {HOURS_24.map((hh) => (
            <option key={hh} value={hh} disabled={isOnMinDate && Boolean(minH) && hh < minH}>
              {hh}h
            </option>
          ))}
        </select>
        <select name="productdiscountpanel-select-3"
          aria-label={`${label} - Phút`}
          value={minutePart}
          onChange={(e) => onChange(`${datePart}T${hourPart}:${e.target.value}`)}
        >
          {MINUTES_10.map((mm) => (
            <option key={mm} value={mm} disabled={isOnMinDate && Boolean(minH) && hourPart === minH && Boolean(minM) && mm <= minM}>
              {mm} phút
            </option>
          ))}
        </select>
      </div>
      <small className="discount-datetime-hint">
        {displayDate} · <strong>{hourPart}:{minutePart}</strong>
      </small>
    </div>
  );
}
const errorMessage = (error: any) => {
  const message = error?.response?.data?.message;
  return Array.isArray(message) ? message.join('. ') : message || 'Không thể lưu thay đổi. Vui lòng thử lại.';
};
export function ProductDiscountPanel({ product, onClose }: { product: Product; onClose: () => void }) {
  const [items, setItems] = useState<ProductDiscount[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<ProductDiscount | null>(null);
  const [kind, setKind] = useState<'percent' | 'amount'>('percent');
  const [value, setValue] = useState('10');
  const [start, setStart] = useState(() => snapTo10Min(new Date()));
  const [end, setEnd] = useState(() => defaultEndSameDay(snapTo10Min(new Date())));
  const [status, setStatus] = useState<'ACTIVE' | 'INACTIVE'>('ACTIVE');
  const [removing, setRemoving] = useState<string | null>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  useBodyScrollLock(true);
  useEffect(() => {
    let current = true;
    productDiscounts.list(product.id).then(data => { if (current) setItems(data); })
      .catch(() => { if (current) setError('Không tải được danh sách ưu đãi. Đóng và mở lại để thử lại.'); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [product.id]);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    closeButton.current?.focus();
    return () => previous?.focus();
  }, []);
  const openForm = (item?: ProductDiscount) => {
    setEditing(item || null);
    setKind(item?.discountAmount != null ? 'amount' : 'percent');
    setValue(String(item?.discountPercent ?? item?.discountAmount ?? 10));
    const initialStart = snapTo10Min(item ? new Date(item.startAt) : new Date());
    setStart(initialStart);
    setEnd(item ? snapTo10Min(new Date(item.endAt)) : defaultEndSameDay(initialStart));
    setStatus(item?.status || 'ACTIVE');
    setError(''); setFormOpen(true); setRemoving(null);
  };
  const reload = async () => {
    notifyCatalogChanged();
    try { setItems(await productDiscounts.list(product.id)); }
    catch { setError('Đã lưu thay đổi. Không tải lại được danh sách, vui lòng mở lại.'); }
  };
  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    const amount = Number(value);
    if (!value.trim() || !Number.isFinite(amount) || amount <= 0 || amount > (kind === 'percent' ? 100 : product.price)) {
      setError(kind === 'percent' ? 'Nhập mức giảm lớn hơn 0 và tối đa 100%.' : 'Mức giảm phải lớn hơn 0 và không vượt giá gốc.'); return;
    }
    if (!start || !end || !Number.isFinite(Date.parse(start)) || !Number.isFinite(Date.parse(end))) {
      setError('Vui lòng chọn đầy đủ thời gian bắt đầu và kết thúc hợp lệ.'); return;
    }
    const startMs = new Date(start).getTime();
    const endMs = new Date(end).getTime();
    const nowMs = Date.now();
    // Allow 10 minutes grace so the current rounded 10-minute slot works smoothly
    if (!editing && startMs < nowMs - 10 * 60 * 1000) {
      setError('Thời gian bắt đầu không được ở trong quá khứ.'); return;
    }
    if (start.slice(0, 10) !== end.slice(0, 10)) {
      setError('Ưu đãi chỉ áp dụng trong cùng một ngày, không được tạo qua ngày.'); return;
    }
    if (endMs <= nowMs) {
      setError('Thời gian kết thúc phải lớn hơn thời điểm hiện tại.'); return;
    }
    if (startMs >= endMs) {
      setError('Thời gian kết thúc phải sau thời gian bắt đầu (không thể kết thúc trước giờ bắt đầu).'); return;
    }
    if (status === 'ACTIVE') {
      const overlapped = items.find((other) => {
        if (editing && other.discountId === editing.discountId) return false;
        if (other.status !== 'ACTIVE') return false;
        const oStart = Date.parse(other.startAt);
        const oEnd = Date.parse(other.endAt);
        return Number.isFinite(oStart) && Number.isFinite(oEnd) && startMs < oEnd && endMs > oStart;
      });
      if (overlapped) {
        setError('Khoảng thời gian này đang trùng với một ưu đãi đang bật khác của sản phẩm.'); return;
      }
    }
    const input: DiscountInput = { startAt: new Date(start).toISOString(), endAt: new Date(end).toISOString(), status,
      ...(kind === 'percent' ? { discountPercent: amount } : { discountAmount: amount }) };
    setBusy(true); setError('');
    try {
      if (editing) await productDiscounts.update(editing.discountId, { ...input, ...(kind === 'percent' ? { discountAmount: null } : { discountPercent: null }) });
      else await productDiscounts.create(product.id, input);
      setFormOpen(false); await reload();
    } catch (failure) { setError(errorMessage(failure)); }
    finally { setBusy(false); }
  };
  const mutate = async (item: ProductDiscount, remove = false) => {
    setBusy(true); setError('');
    try {
      if (remove) await productDiscounts.remove(item.discountId);
      else await productDiscounts.update(item.discountId, { status: item.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE' });
      setRemoving(null); await reload();
    } catch (failure) { setError(errorMessage(failure)); }
    finally { setBusy(false); }
  };
  const previewPrice = Math.max(0, product.price - (kind === 'percent' ? Math.round(product.price * Number(value || 0) / 100) : Number(value || 0)));
  return createPortal(<div className="discount-overlay" onMouseDown={event => { if (event.target === event.currentTarget && !busy) onClose(); }}>
    <div ref={dialog} role="dialog" aria-modal="true" aria-labelledby="discount-title" className="discount-panel" onKeyDown={event => {
      if (event.key === 'Escape' && !busy) onClose();
      if (event.key === 'Tab') {
        const controls = dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled), [tabindex="0"]');
        if (!controls?.length) return;
        const first = controls[0], last = controls[controls.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    }}>
      <header className="discount-header"><div><h2 id="discount-title">Giảm giá sản phẩm</h2><p>Ưu đãi trực tiếp từ cửa hàng</p></div><button ref={closeButton} type="button" disabled={busy} onClick={onClose} aria-label="Đóng"><X size={20}/></button></header>
      <div className="discount-product">{product.imageUrl ? <img src={product.imageUrl} alt=""/> : <Tag size={24}/>}<div><strong>{product.name}</strong><span>{product.sku} · Giá gốc {money(product.price)}</span></div></div>
      <div className="discount-content overflow-y-auto" data-scrollable="true">
        {error && <div role="alert" className="discount-error">{error}</div>}
        {loading ? <p role="status" className="discount-empty"><Loader2 className="animate-spin" size={20}/> Đang tải ưu đãi…</p> : formOpen ? <form id="discount-form" onSubmit={save}>
          <button type="button" className="discount-back" disabled={busy} onClick={() => { setFormOpen(false); setError(''); }}><ArrowLeft size={15}/> Danh sách ưu đãi</button>
          <h3>{editing ? 'Chỉnh sửa ưu đãi' : 'Tạo ưu đãi mới'}</h3>
          <fieldset disabled={busy}><legend>Hình thức giảm giá</legend><div className="discount-segment"><button type="button" aria-pressed={kind === 'percent'} onClick={() => setKind('percent')}>Theo phần trăm (%)</button><button type="button" aria-pressed={kind === 'amount'} onClick={() => setKind('amount')}>Theo số tiền (₫)</button></div>
          <label>Mức giảm {kind === 'percent' ? '(%)' : '(₫)'}<input name="productdiscountpanel-number-4" required type="number" min="0.01" step="any" max={kind === 'percent' ? 100 : product.price} value={value} onChange={event => setValue(event.target.value)}/></label>
          <div className="discount-preview"><span>Khách mua với giá</span><div><strong>{money(Number.isFinite(previewPrice) ? previewPrice : product.price)}</strong><del>{money(product.price)}</del></div><small>Áp dụng tự động trong thời gian ưu đãi</small></div>
          <div className="discount-dates">
            {(() => {
              const todayLocal = snapTo10Min(new Date());
              const todayDate = todayLocal.slice(0, 10);
              const startDate = (start || '').slice(0, 10);
              const minStartDate = editing ? undefined : todayDate;
              const minStartDateTime = editing ? undefined : todayLocal;
              const minEndDate = startDate || todayDate;
              const maxEndDate = startDate || undefined;
              const minEndDateTime = start && start > todayLocal ? start : todayLocal;
              return (
                <>
                  <DateTime24Field
                    label="Bắt đầu"
                    value={start}
                    minDate={minStartDate}
                    minDateTime={minStartDateTime}
                    onChange={(nextStart) => {
                      setStart(nextStart);
                      const nextDate = nextStart.slice(0, 10);
                      const endTime = (end || '').split('T')[1] || '23:50';
                      const syncedEnd = `${nextDate}T${endTime}`;
                      setEnd(syncedEnd > nextStart ? syncedEnd : `${nextDate}T23:50`);
                    }}
                  />
                  <DateTime24Field
                    label="Kết thúc"
                    value={end}
                    minDate={minEndDate}
                    maxDate={maxEndDate}
                    minDateTime={minEndDateTime}
                    onChange={setEnd}
                  />
                </>
              );
            })()}
          </div>
          <p className="discount-help">Theo giờ trên thiết bị của bạn. Các ưu đãi đang bật của cùng sản phẩm cần có thời gian riêng biệt.</p>
          <label>Trạng thái<select name="productdiscountpanel-select-5" value={status} onChange={event => setStatus(event.target.value as 'ACTIVE' | 'INACTIVE')}><option value="ACTIVE">Bật theo lịch đã chọn</option><option value="INACTIVE">Tạm tắt</option></select></label></fieldset>
        </form> : <>
          <div className="discount-list-heading"><h3>Ưu đãi của sản phẩm</h3><button type="button" className="discount-link" onClick={() => openForm()}><Plus size={15}/> Tạo ưu đãi</button></div>
          {!items.length ? <div className="discount-empty"><Tag size={30}/><strong>Thêm ưu đãi đầu tiên</strong><p>Chọn mức giảm và thời gian để sản phẩm có giá ưu đãi trên gian hàng.</p><button type="button" className="discount-primary" onClick={() => openForm()}>Tạo ưu đãi</button></div> : items.map(item => {
            const now = Date.now();
            const state = item.status !== 'ACTIVE' ? 'Tạm tắt' : Date.parse(item.endAt) < now ? 'Đã kết thúc' : Date.parse(item.startAt) > now ? 'Sắp diễn ra' : 'Đang áp dụng';
            const price = discountedPrice(product.price, [{ ...item, status: 'ACTIVE' }], Date.parse(item.startAt));
            return <article className="discount-card" key={item.discountId}><div className="discount-card-top"><strong>{item.discountPercent != null ? `Giảm ${item.discountPercent}%` : `Giảm ${money(Number(item.discountAmount))}`}</strong><span className={state === 'Đang áp dụng' ? 'discount-status live' : 'discount-status'}>{state}</span></div><div className="discount-card-price">{money(price)} <del>{money(product.price)}</del></div><p>{dateLabel(item.startAt)} – {dateLabel(item.endAt)}</p><div className="discount-card-actions"><button disabled={busy} onClick={() => openForm(item)}>Chỉnh sửa</button><button disabled={busy} onClick={() => void mutate(item)}>{item.status === 'ACTIVE' ? 'Tạm tắt' : 'Bật ưu đãi'}</button><button disabled={busy} className="discount-danger" onClick={() => setRemoving(item.discountId)}>Xóa</button></div>{removing === item.discountId && <div className="discount-confirm"><span>Xóa ưu đãi này?</span><button disabled={busy} onClick={() => setRemoving(null)}>Giữ lại</button><button disabled={busy} className="discount-danger" onClick={() => void mutate(item, true)}>Xóa ưu đãi</button></div>}</article>;
          })}
        </>}
      </div>
      <footer className="discount-footer">{formOpen ? <><button type="button" disabled={busy} onClick={() => setFormOpen(false)}>Hủy</button><button className="discount-primary" type="submit" form="discount-form" disabled={busy}>{busy ? 'Đang lưu…' : editing ? 'Lưu thay đổi' : 'Tạo ưu đãi'}</button></> : <><span>Ưu đãi được áp dụng tự động khi đặt hàng.</span><button type="button" disabled={busy} onClick={onClose}>Đóng</button></>}</footer>
    </div>
  </div>, document.body);
}
