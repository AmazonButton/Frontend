import React, { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../services/api';
import { createBankingFlow, customerBankPayload, type BankOption, type CustomerBankAccount } from '../../services/banking-flow';
import { createStoreFinanceFlow, financeError, bankVerificationPayload } from '../../services/store-finance-flow';
import { walletService } from '../../services/wallet.service';
import { useDashboardRefresh } from '../../hooks/useDashboardRefresh';

const customerFlow = createBankingFlow(api);
const storeFlow = createStoreFinanceFlow(api);
const button = 'min-h-10 rounded-xl border border-zinc-200 px-4 py-2 text-sm font-semibold disabled:opacity-40 dark:border-zinc-700';
const input = 'mt-1.5 min-h-11 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm outline-none focus:border-[#287DA8] dark:border-zinc-700 dark:bg-zinc-900';
type Account = Pick<CustomerBankAccount, 'id' | 'bankBin' | 'bankName' | 'accountNumberMasked' | 'accountName' | 'isDefault'>;

export const BankAccountManager: React.FC<{ mode: 'customer' | 'store'; storeId?: string | null; initiallyOpen?: boolean; onAccountsChanged?: () => void }> = ({ mode, storeId, initiallyOpen = false, onAccountsChanged }) => {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [formOpen, setFormOpen] = useState(initiallyOpen);
  const [banks, setBanks] = useState<BankOption[]>([]);
  const [banksLoading, setBanksLoading] = useState(false);
  const [banksError, setBanksError] = useState('');
  const [bankBin, setBankBin] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [accountName, setAccountName] = useState('');
  const [isDefault, setIsDefault] = useState(true);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [action, setAction] = useState<{ kind: 'default' | 'delete'; account: Account } | null>(null);
  const lock = useRef(false);
  const sequence = useRef(0);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; sequence.current++; }; }, []);

  const loadAccounts = useCallback(async (silent = false) => {
    if (lock.current) return;
    const ticket = ++sequence.current;
    if (!silent) setLoading(true);
    try {
      if (mode === 'store' && !storeId) throw new Error('Chưa xác định được cửa hàng.');
      const list = mode === 'customer' ? await customerFlow.customerAccounts() : await storeFlow.accounts(storeId!);
      if (mode === 'store' && list.some(account => String((account as any).storeId) !== storeId)) throw new Error('Tài khoản ngân hàng không khớp cửa hàng.');
      if (!alive.current || ticket !== sequence.current) return;
      setAccounts(list); setError(''); setUncertain(false);
    } catch (err) { if (alive.current && ticket === sequence.current) setError(financeError(err)); }
    finally { if (alive.current && ticket === sequence.current) setLoading(false); }
  }, [mode, storeId]);
  useEffect(() => { void loadAccounts(); }, [loadAccounts]);
  useDashboardRefresh(() => loadAccounts(true), `bank-accounts:${mode}:${storeId || 'me'}`);

  const loadBanks = useCallback(async () => {
    setBanksLoading(true); setBanksError('');
    try { const list = await customerFlow.banks(); if (alive.current) setBanks(list.filter(bank => bank.transferSupported !== false)); }
    catch (err) { if (alive.current) setBanksError(financeError(err)); }
    finally { if (alive.current) setBanksLoading(false); }
  }, []);
  useEffect(() => { if (formOpen && !banks.length && !banksLoading && !banksError) void loadBanks(); }, [formOpen, banks.length, banksLoading, banksError, loadBanks]);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (lock.current || loading || uncertain || !confirmed) return;
    lock.current = true; sequence.current++; setBusy(true); setError(''); setNotice('');
    let dispatched = false;
    let saved = false;
    try {
      const bank = banks.find(item => item.bin === bankBin);
      if (!bank) throw new Error('Vui lòng chọn ngân hàng trong danh sách.');
      if (mode === 'customer') {
        const payload = customerBankPayload(bank, accountNumber, accountName, isDefault);
        dispatched = true;
        await customerFlow.addCustomerAccount(payload);
      } else {
        const payload = bankVerificationPayload(storeId!, bankBin, accountNumber, accountName);
        dispatched = true;
        const result = await walletService.updateBankAccount({ bankName: bank.shortName || bank.name, bankBin, accountNumber: payload.accountNumber, accountHolderName: payload.accountName! }, storeId!);
        if (result?.success !== true) throw new Error('Chưa xác nhận được kết quả lưu tài khoản ngân hàng.');
      }
      if (!alive.current) return;
      saved = true;
      setFormOpen(false); setAccountNumber(''); setAccountName(''); setConfirmed(false);
      setNotice('Đã lưu tài khoản ngân hàng nhận tiền.');
    } catch (err: any) {
      if (!alive.current) return;
      const ambiguous = dispatched && (!err?.response || err.response.status >= 500);
      setUncertain(ambiguous);
      setError(ambiguous ? 'Chưa rõ kết quả lưu. Hãy tải lại danh sách để kiểm tra trước khi gửi lại.' : financeError(err));
    } finally { lock.current = false; if (alive.current) { setBusy(false); if (saved) { void loadAccounts(); onAccountsChanged?.(); } } }
  };

  const confirmAction = async () => {
    if (!action || lock.current || loading || uncertain) return;
    lock.current = true; sequence.current++; setBusy(true); setError(''); setNotice('');
    let ambiguous = false;
    let completed = false;
    try {
      if (mode === 'customer') {
        if (action.kind === 'default') await customerFlow.setDefaultCustomerAccount(action.account.id);
        else await customerFlow.removeCustomerAccount(action.account.id);
      } else {
        if (action.kind === 'default') await storeFlow.setDefault(storeId!, action.account.id);
        else await storeFlow.remove(storeId!, action.account.id);
      }
      completed = true;
      if (alive.current) setNotice(action.kind === 'default' ? 'Đã đặt tài khoản nhận tiền mặc định.' : 'Đã xóa tài khoản ngân hàng.');
    } catch (err: any) {
      ambiguous = !err?.response || err.response.status >= 500;
      if (alive.current) { setUncertain(ambiguous); setError(financeError(err) + (ambiguous ? ' Hãy tải lại để kiểm tra kết quả trước khi gửi lại.' : '')); }
    } finally {
      lock.current = false;
      if (alive.current) { setBusy(false); setAction(null); if (completed) { void loadAccounts(); onAccountsChanged?.(); } }
    }
  };

  return <section aria-label="Quản lý tài khoản ngân hàng" className="space-y-5 text-zinc-900 dark:text-zinc-100">
    <header className="flex flex-wrap items-start justify-between gap-3"><div><h1 className="text-2xl font-bold">{mode === 'customer' ? 'Tài khoản nhận hoàn tiền' : 'Tài khoản ngân hàng'}</h1><p className="mt-2 text-sm text-zinc-500">{mode === 'customer' ? 'Lưu tài khoản để nhận hoàn tiền khi bạn hủy đơn đã thanh toán hoặc cửa hàng từ chối đơn.' : 'Quản lý tài khoản nhận tiền rút từ ví cửa hàng.'}</p></div><button type="button" className={button} disabled={busy || loading} onClick={() => void loadAccounts()}>Tải lại</button></header>
    {notice && <p role="status" className="rounded-xl bg-emerald-50 p-4 text-sm text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300">{notice}</p>}
    {error && <p role="alert" className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">{error}</p>}
    <div className="rounded-2xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900"><div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-semibold">Tài khoản đã lưu ({accounts.length})</h2><button type="button" className={`${button} bg-[#287DA8] text-white`} disabled={busy || loading || !!action || uncertain} onClick={() => { setFormOpen(value => !value); setConfirmed(false); }}>{formOpen ? 'Đóng biểu mẫu' : 'Thêm tài khoản'}</button></div>
      {formOpen && <form onSubmit={save} className="mt-5 grid gap-4 rounded-xl border border-zinc-100 p-4 dark:border-zinc-800 sm:grid-cols-2">
        <label className="text-sm">Ngân hàng<select aria-label="Ngân hàng" className={input} required disabled={busy || banksLoading} value={bankBin} onChange={event => { setBankBin(event.target.value); setConfirmed(false); }}><option value="">{banksLoading ? 'Đang tải ngân hàng…' : 'Chọn ngân hàng'}</option>{banks.map(bank => <option key={bank.bin} value={bank.bin}>{bank.shortName} — {bank.name}</option>)}</select></label>
        <label className="text-sm">Số tài khoản<input aria-label="Số tài khoản" className={input} value={accountNumber} required inputMode="numeric" autoComplete="off" pattern={mode === 'store' ? '[0-9]{6,19}' : '[0-9]{6,20}'} maxLength={mode === 'store' ? 19 : 20} disabled={busy} onChange={event => { setAccountNumber(event.target.value); setConfirmed(false); }} /></label>
        <label className="text-sm sm:col-span-2">Tên chủ tài khoản<input aria-label="Tên chủ tài khoản" className={input} value={accountName} required maxLength={150} disabled={busy} onChange={event => { setAccountName(event.target.value); setConfirmed(false); }} /></label>
        {banksError && <p role="alert" className="text-sm text-amber-700 sm:col-span-2">{banksError}<button type="button" className="ml-2 underline" disabled={busy || banksLoading} onClick={() => void loadBanks()}>Thử tải ngân hàng lại</button></p>}
        {mode === 'customer' && <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" className="h-4 w-4 rounded border-zinc-300 bg-white accent-[#287DA8] [color-scheme:light] dark:border-zinc-600 dark:bg-zinc-800 dark:[color-scheme:dark]" checked={isDefault} disabled={busy} onChange={event => setIsDefault(event.target.checked)} />Đặt làm tài khoản nhận tiền mặc định</label>}
        <label className="flex items-start gap-2 text-sm sm:col-span-2"><input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 rounded border-zinc-300 bg-white accent-[#287DA8] [color-scheme:light] dark:border-zinc-600 dark:bg-zinc-800 dark:[color-scheme:dark]" checked={confirmed} disabled={busy} onChange={event => setConfirmed(event.target.checked)} />Tôi đã kiểm tra ngân hàng, số tài khoản và tên người nhận.</label>
        <button type="submit" disabled={busy || loading || uncertain || !confirmed || !banks.length} className={`${button} bg-[#287DA8] text-white sm:col-span-2`}>{busy ? 'Đang lưu…' : 'Lưu tài khoản'}</button>
      </form>}
      {action && <div role="alertdialog" aria-label="Xác nhận thay đổi tài khoản" className="mt-4 space-y-3 rounded-xl border border-amber-200 p-4 text-sm"><p>{action.kind === 'default' ? 'Đặt làm tài khoản mặc định' : 'Xóa tài khoản'}: {action.account.bankName} · {action.account.accountNumberMasked}?</p><div className="flex gap-2"><button type="button" className={button} disabled={busy} onClick={() => setAction(null)}>Hủy</button><button type="button" className={`${button} ${action.kind === 'delete' ? 'border-rose-600 bg-rose-600 text-white' : 'border-[#287DA8] bg-[#287DA8] text-white'}`} disabled={busy || loading || uncertain} onClick={() => void confirmAction()}>Xác nhận</button></div></div>}
      {loading ? <p role="status" className="py-8 text-center text-sm text-zinc-500">Đang tải tài khoản…</p> : accounts.length ? <ul className="mt-4 divide-y divide-zinc-100 dark:divide-zinc-800">{accounts.map(account => <li key={account.id} className="flex flex-wrap items-center justify-between gap-3 py-4"><div><p className="font-semibold">{account.bankName}{account.isDefault && <span className="ml-2 rounded-full bg-sky-50 px-2 py-1 text-xs text-[#287DA8] dark:bg-sky-950/30 dark:text-sky-300">Mặc định</span>}</p><p className="mt-1 text-sm">{account.accountNumberMasked}</p><p className="mt-1 text-xs text-zinc-500">{account.accountName}</p></div><div className="flex flex-wrap gap-2">{!account.isDefault && <button type="button" className={button} disabled={busy || !!action || formOpen || uncertain} onClick={() => setAction({ kind: 'default', account })}>Đặt mặc định</button>}<button type="button" className={button} disabled={busy || !!action || formOpen || uncertain} onClick={() => setAction({ kind: 'delete', account })}>Xóa tài khoản</button></div></li>)}</ul> : !error && <p className="py-8 text-center text-sm text-zinc-500">Chưa có tài khoản ngân hàng. Thêm tài khoản để nhận tiền.</p>}
    </div>
    {mode === 'customer' && <p className="text-sm leading-6 text-zinc-500">Khách hủy đơn hoặc cửa hàng từ chối đơn đã chuyển khoản đều được xử lý hoàn tiền theo giao dịch thực tế. Hệ thống chỉ ghi nhận hoàn tất khi có xác nhận chi trả.</p>}
  </section>;
};
