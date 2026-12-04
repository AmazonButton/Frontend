import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { QRCodeSVG } from 'qrcode.react';
import { CheckCircle2, Copy, ExternalLink, QrCode, X } from 'lucide-react';
import { walletService } from '../../services/wallet.service';
import { validTopupAmount } from '../../services/store-wallet-policy';

export function StoreWalletTopup({ initialAmount = 200000, label = 'Nạp tiền vào ví', onSuccess }: { initialAmount?: number; label?: string; onSuccess?: () => void }) {
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState(String(initialAmount));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [checkoutUrl, setCheckoutUrl] = useState('');
  const [paymentQr, setPaymentQr] = useState('');
  const [orderCode, setOrderCode] = useState('');
  const [transactionId, setTransactionId] = useState('');
  const [success, setSuccess] = useState('');
  const [baseline, setBaseline] = useState<number | null>(null);
  const startedAt = useRef(0);
  const request = useRef<{ amount: number; key: string } | null>(null);
  const locked = useRef(false);
  useEffect(() => {
    if (!checkoutUrl || !open || baseline === null) return;
    let cancelled = false;
    const check = async () => {
      try {
        const [wallet, history] = await Promise.all([walletService.getWallet(), walletService.getTransactions()]);
        const targetAmount = Number(request.current?.amount || 0);
        const payment = history.data.find((item: any) => {
          const itemType = String(item.type || '').toUpperCase();
          const itemStatus = String(item.status || 'COMPLETED').toUpperCase();
          const isTopup = itemType.includes('TOPUP');
          const isOkStatus = !item.status || ['SUCCESS', 'COMPLETED', 'PAID', 'SUCCEEDED', 'SETTLED'].includes(itemStatus);
          if (!isTopup || !isOkStatus || Number(item.amount) !== targetAmount) return false;
          if (transactionId && String(item.paymentTransactionId || '') === transactionId) return true;
          if (orderCode && (
            String(item.orderCode || '') === orderCode ||
            String(item.referenceId || '').includes(orderCode) ||
            String(item.description || '').includes(orderCode)
          )) return true;
          return new Date(item.createdAt).getTime() >= startedAt.current;
        });
        const currentAvailable = Number(wallet.data.availableBalance ?? wallet.data.balance);
        const balanceIncreased = targetAmount > 0 && Number.isFinite(currentAvailable) && currentAvailable >= baseline + targetAmount;
        if (!cancelled && (payment || balanceIncreased)) {
          const paidAmount = Number(payment?.amount ?? targetAmount);
          request.current = null;
          setSuccess(`Nạp tiền thành công ${paidAmount.toLocaleString('vi-VN')}đ. Số dư khả dụng đã cập nhật: ${currentAvailable.toLocaleString('vi-VN')}đ.`);
          onSuccess?.();
        }
      } catch { /* Poll again while PayOS is processing. */ }
    };
    const timer = window.setInterval(() => void check(), 3000);
    void check();
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [checkoutUrl, open, baseline, transactionId, orderCode, onSuccess]);
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (locked.current) return;
    const value = Number(amount);
    if (!validTopupAmount(value)) { setError('Nhập số nguyên từ 10.000đ đến 50.000.000đ.'); return; }
    locked.current = true; setBusy(true); setError('');
    try {
      request.current ??= { amount: value, key: crypto.randomUUID() };
      const before = await walletService.getWallet();
      startedAt.current ||= Date.now() - 5000;
      const result = await walletService.topup(request.current.amount, request.current.key);
      if (Number(result.data.amount) !== request.current.amount) throw new Error('Số tiền trên liên kết chưa khớp yêu cầu nạp. Vui lòng thử lại cùng yêu cầu.');
      const url = new URL(result.data.checkoutUrl);
      if (url.protocol !== 'https:' || !(url.hostname === 'pay.payos.vn' || url.hostname.endsWith('.payos.vn'))) throw new Error('Liên kết PayOS chưa hợp lệ.');
      const qr = result.data.qrCode;
      if (typeof qr !== 'string' || !qr.trim()) throw new Error('PayOS chưa trả mã QR thanh toán cho giao dịch này.');
      setPaymentQr(qr.trim());
      setOrderCode(String(result.data.orderCode ?? ''));
      setTransactionId(String(result.data.paymentTransactionId ?? ''));
      setCheckoutUrl(url.href);
      setBaseline(Number(before.data.availableBalance ?? before.data.balance));
    } catch (err: any) {
      setError(err?.response?.data?.message || err.message || 'Chưa tạo được liên kết nạp tiền. Vui lòng thử lại cùng yêu cầu.');
      // A network timeout may hide a successful creation. Keep the same key and amount for retry.
      if ([400, 401, 403, 404, 422].includes(err?.response?.status)) request.current = null;
    } finally { locked.current = false; setBusy(false); }
  }
  return <>
    <button type="button" onClick={() => { if (!request.current) { setAmount(String(initialAmount)); setSuccess(''); setCheckoutUrl(''); setPaymentQr(''); setOrderCode(''); setTransactionId(''); setBaseline(null); setError(''); } setOpen(true); }} className="min-h-10 rounded-lg bg-[#287DA8] px-4 py-2 text-sm font-semibold text-white">{label}</button>
    {open && createPortal(<div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/50 p-4" onClick={() => { if (!busy) setOpen(false); }}>
      <section role="dialog" aria-modal="true" aria-label="Nạp tiền vào ví cửa hàng" className="w-full max-w-[560px] overflow-hidden rounded-[22px] bg-white text-zinc-900 shadow-2xl dark:bg-zinc-900 dark:text-zinc-100" onClick={event => event.stopPropagation()} onKeyDown={event => {
        if (event.key === 'Escape') { event.stopPropagation(); if (!busy) setOpen(false); }
        if (event.key === 'Tab') {
          const elements = event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), a[href]');
          const first = elements[0], last = elements[elements.length - 1];
          if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
          if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
        }
      }}>
        {success ? <div className="space-y-4 p-8 text-center"><CheckCircle2 className="mx-auto h-16 w-16 text-emerald-600" /><h2 className="text-xl font-bold text-emerald-700">Nạp tiền vào ví thành công</h2><p role="status" className="text-sm">{success}</p><button type="button" onClick={() => setOpen(false)} className="rounded-lg bg-[#287DA8] px-5 py-2 font-semibold text-white">Đóng</button></div> : checkoutUrl ? <>
          <header className="flex items-center gap-3 border-b border-sky-100 bg-gradient-to-r from-sky-50 to-white px-6 py-3 dark:border-zinc-700 dark:from-zinc-800 dark:to-zinc-900">
            <span className="rounded-xl bg-[#12699f] p-3 text-white"><QrCode size={24} /></span>
            <div className="min-w-0 flex-1"><h2 className="text-lg font-bold">Quét mã QR PayOS</h2><p className="text-sm text-slate-500">Nạp tiền vào ví cửa hàng{orderCode ? ` · Mã ${orderCode}` : ''}</p></div>
            <button type="button" aria-label="Đóng" onClick={() => setOpen(false)} className="rounded-lg p-2 text-slate-400 hover:bg-slate-100"><X size={21} /></button>
          </header>
          <div className="space-y-3 px-6 py-4">
            <div className="rounded-2xl border border-slate-100 bg-slate-50 px-5 py-3"><p className="text-sm text-slate-500">Số tiền nạp vào ví</p><p className="text-2xl font-bold text-[#12699f]">{Number(request.current?.amount || 0).toLocaleString('vi-VN')} đ</p></div>
            <div className="text-center"><div className="inline-block rounded-[20px] border-2 border-dashed border-sky-200 bg-white p-3 shadow-sm"><QRCodeSVG value={paymentQr} size={260} className="h-[min(260px,28vh)] w-[min(260px,28vh)]" /></div><p className="mt-2 text-sm text-slate-500">Mở ứng dụng Ngân hàng hoặc Ví để quét mã VietQR</p></div>
            <div className="space-y-1 rounded-2xl border border-slate-100 bg-slate-50 px-5 py-3 text-sm"><div className="flex items-center justify-between gap-3"><span className="text-slate-500">Số tiền:</span><span className="flex items-center gap-2 font-semibold">{Number(request.current?.amount || 0).toLocaleString('vi-VN')} đ <button type="button" aria-label="Sao chép số tiền" onClick={() => void navigator.clipboard.writeText(String(request.current?.amount || 0))} className="text-slate-400"><Copy size={16} /></button></span></div>{orderCode && <div className="flex items-center justify-between gap-3"><span className="text-slate-500">Mã giao dịch:</span><span className="font-semibold">{orderCode}</span></div>}</div>
            <p className="text-center text-xs text-slate-500">Tiền nạp sẽ bù dư nợ COD trước. Số dư cập nhật sau khi hệ thống xác nhận thanh toán.</p>
            <div className="flex items-center justify-between gap-3 border-t border-slate-100 pt-3"><a href={checkoutUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-sm font-medium text-[#12699f]">Mở trang PayOS trong tab mới <ExternalLink size={15} /></a><span className="text-right text-xs text-slate-400">Tự động nhận diện sau khi chuyển</span></div>
          </div>
        </> : <div className="space-y-4 p-7"><h2 className="text-lg font-bold">Nạp tiền vào ví cửa hàng</h2><p className="text-sm">Tiền nạp sẽ bù dư nợ COD trước. Ví chỉ cập nhật sau khi hệ thống xác nhận thanh toán.</p><form id="store-wallet-topup-form" onSubmit={submit} className="space-y-3">
          <label className="block text-sm">Số tiền (VND)<input name="storewallettopup-vd-200-000-1" autoFocus type="text" inputMode="numeric" required disabled={busy || !!request.current} value={amount ? Number(String(amount).replace(/\D/g, '') || 0).toLocaleString('vi-VN') : ''} onChange={event => setAmount(event.target.value.replace(/\D/g, ''))} placeholder="VD: 200.000" className="mt-2 w-full rounded-lg border border-zinc-300 bg-transparent p-3 tabular-nums" /></label>
          <p className="text-xs">Từ 10.000đ đến 50.000.000đ mỗi lần nạp.</p>
        </form><div className="flex justify-between gap-3"><button type="button" disabled={busy} onClick={() => setOpen(false)} className="min-h-10 rounded-lg border px-4 py-2">Đóng</button><button type="submit" form="store-wallet-topup-form" disabled={busy} className="min-h-10 rounded-lg bg-[#287DA8] px-4 py-2 font-semibold text-white disabled:opacity-50">{busy ? 'Đang xử lý…' : 'Nạp tiền vào ví'}</button></div></div>}
        {error && <p role="alert" className="mx-7 mb-5 text-sm text-red-600">{error}</p>}
      </section>
    </div>, document.body)}
  </>;
}
