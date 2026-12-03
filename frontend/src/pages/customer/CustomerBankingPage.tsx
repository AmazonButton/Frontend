import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle2, ChevronDown, CreditCard, ExternalLink, Info, Landmark, Loader2, Plus, RefreshCw, ShieldCheck, Star, Trash2, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { api } from '../../services/api';
import { getSocket } from '../../services/socket';
import { financeError } from '../../services/store-finance-flow';
import { getApiRetryUntil } from '../../services/request-backoff';
import { bankDate, bankMoney, bankSessionExpired, createBankingFlow, customerBankCheckout, customerBankNeedsPolling, customerBankPayload, customerBankResumeAccount, type BankOption, type BankingPage, type CustomerBankAccount, type CustomerBankHistory, type CustomerBankSession, type CustomerBankStatus } from '../../services/banking-flow';
import { BankBadge, BankCopy, BankError, BankPagination, BankPaymentQr, bankButton, bankInput } from '../../components/common/BankingPrimitives';
import { card, primaryButton } from '../operations/OperationPrimitives';

const flow = createBankingFlow(api);
export const CustomerBankingPage: React.FC = () => {
  const { user } = useAuth();
  return user?.role === 'CUSTOMER' ? <CustomerBankingWorkspace key={user.id} /> : null;
};
export const CustomerBankingWorkspace: React.FC = () => {
  const [accounts, setAccounts] = useState<CustomerBankAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [accountsError, setAccountsError] = useState('');
  const [banks, setBanks] = useState<BankOption[]>([]);
  const [banksLoading, setBanksLoading] = useState(false);
  const [banksError, setBanksError] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [bankBin, setBankBin] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [accountName, setAccountName] = useState('');
  const [lookup, setLookup] = useState<{ bankBin: string; bankName: string; accountNumberMasked: string; accountName: string } | null>(null);
  const [lookupLoading, setLookupLoading] = useState(false);
  const [isDefault, setIsDefault] = useState(true);
  const [confirmed, setConfirmed] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState('');
  const busyRef = useRef(false);
  const [notice, setNotice] = useState('');
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [action, setAction] = useState<{ kind: 'default' | 'delete'; account: CustomerBankAccount } | null>(null);
  const [actionError, setActionError] = useState('');
  const [selected, setSelected] = useState<CustomerBankAccount | null>(null);
  const selectedRef = useRef('');
  const [status, setStatus] = useState<CustomerBankStatus | null>(null);
  const [checkout, setCheckout] = useState<CustomerBankSession | null>(null);
  const [statusLoading, setStatusLoading] = useState(false);
  const [statusError, setStatusError] = useState('');
  const [initiateError, setInitiateError] = useState('');
  const [history, setHistory] = useState<BankingPage<CustomerBankHistory> | null>(null);
  const [page, setPage] = useState(1);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState('');
  const [now, setNow] = useState(Date.now());
  const alive = useRef(true);
  const historySequence = useRef(0);
  const statusSequence = useRef(0);
  const accountsSequence = useRef(0);
  const statusRunning = useRef(false);
  const lastStatusSnapshot = useRef('');
  const restoredSession = useRef(false);
  const formRef = useRef<HTMLSelectElement>(null);
  const detailRef = useRef<HTMLHeadingElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const actionHeading = useRef<HTMLHeadingElement>(null);
  const actionTrigger = useRef<HTMLButtonElement | null>(null);
  useEffect(() => { alive.current = true; return () => { alive.current = false; historySequence.current++; statusSequence.current++; accountsSequence.current++; }; }, []);

  const loadAccounts = useCallback(async () => {
    const sequence = ++accountsSequence.current;
    setLoading(true);
    try {
      const list = await flow.customerAccounts();
      if (alive.current && sequence === accountsSequence.current) {
        setAccounts(list); setAccountsError('');
        if (selectedRef.current) {
          const current = list.find(account => account.id === selectedRef.current);
          setSelected(current || null);
          if (!current) {
            selectedRef.current = ''; statusSequence.current++;
            setStatus(null); setCheckout(null); setStatusError(''); setInitiateError(''); setStatusLoading(false);
          }
        }
      }
    }
    catch (error) { if (alive.current && sequence === accountsSequence.current) setAccountsError(financeError(error)); }
    finally { if (alive.current && sequence === accountsSequence.current) setLoading(false); }
  }, []);
  const loadHistory = useCallback(async () => {
    const sequence = ++historySequence.current;
    setHistoryLoading(true);
    try { const result = await flow.customerHistory(page); if (alive.current && sequence === historySequence.current) { setHistory(result); setHistoryError(''); } }
    catch (error) { if (alive.current && sequence === historySequence.current) setHistoryError(financeError(error)); }
    finally { if (alive.current && sequence === historySequence.current) setHistoryLoading(false); }
  }, [page]);
  const loadBanks = useCallback(async () => {
    setBanksLoading(true);
    try { const list = await flow.banks(); if (alive.current) { setBanks(list.filter(bank => bank.transferSupported !== false)); setBanksError(''); } }
    catch (error) { if (alive.current) setBanksError(financeError(error)); }
    finally { if (alive.current) setBanksLoading(false); }
  }, []);
  useEffect(() => { void loadAccounts(); }, [loadAccounts]);
  useEffect(() => { void loadHistory(); return () => { historySequence.current++; }; }, [loadHistory]);
  useEffect(() => { if (formOpen && !banks.length && !banksLoading && !banksError) void loadBanks(); }, [formOpen, banks.length, banksLoading, banksError, loadBanks]);
  useEffect(() => { if (formOpen) formRef.current?.focus(); }, [formOpen]);
  useEffect(() => { if (action) actionHeading.current?.focus(); }, [action]);

  useEffect(() => {
    if (!formOpen || banksLoading || !/^\d{6}$/.test(bankBin) || !/^[0-9]{6,20}$/.test(accountNumber.trim())) {
      setLookup(null);
      return;
    }
    let active = true;
    setLookupLoading(true);
    const timer = setTimeout(async () => {
      try {
        const res = await api.post('/stores/bank-accounts/lookup', {
          bankBin,
          accountNumber: accountNumber.trim(),
        });
        const data = res?.data?.data || res?.data;
        if (active && data?.accountName) {
          setLookup(data);
          setAccountName(data.accountName);
          setConfirmed(true);
        }
      } catch {
        if (active) setLookup(null);
      } finally {
        if (active) setLookupLoading(false);
      }
    }, 700);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [formOpen, bankBin, accountNumber, banksLoading]);

  const loadStatus = useCallback(async (accountId: string) => {
    if (statusRunning.current || !alive.current) return;
    statusRunning.current = true;
    const sequence = ++statusSequence.current;
    setStatusLoading(true);
    try {
      const result = await flow.customerStatus(accountId);
      if (alive.current && selectedRef.current === accountId && sequence === statusSequence.current) {
        const snapshot = JSON.stringify([accountId, result.accountVerificationStatus, result.session]);
        const changed = lastStatusSnapshot.current !== snapshot;
        lastStatusSnapshot.current = snapshot;
        setStatus(result); setStatusError('');
        if (result.accountVerificationStatus === 'VERIFIED') { setInitiateError(''); setSelected(prev => prev && prev.id === accountId && prev.verificationStatus !== 'VERIFIED' ? { ...prev, verificationStatus: result.accountVerificationStatus } : prev); if (changed) setNotice(result.message); }
        setAccounts(list => list.map(account => account.id === accountId ? { ...account, verificationStatus: result.accountVerificationStatus } : account));
        if (changed) void loadHistory();
      }
    } catch (error) { if (alive.current && selectedRef.current === accountId && sequence === statusSequence.current) setStatusError(financeError(error)); }
    finally { statusRunning.current = false; if (alive.current && selectedRef.current === accountId && sequence === statusSequence.current) setStatusLoading(false); }
  }, [loadHistory]);
  useEffect(() => {
    const refresh = (force = false) => {
      const clock = Date.now(); setNow(clock);
      // Read once at the expiry boundary too: the latest backend can recover a
      // paid transaction even if the browser's local countdown has finished.
      const needsExpiryCheck = status?.session?.sessionStatus === 'ACTIVE' && !status.session.isExpired
        && bankSessionExpired(status.session.expiresAt, clock);
      if (document.visibilityState === 'visible' && !getApiRetryUntil() && !busyRef.current && !action && (!statusError || force)
        && selected && (force || needsExpiryCheck || customerBankNeedsPolling(status, clock))) void loadStatus(selected.id);
    };
    const onReturn = async () => {
      if (document.visibilityState !== 'visible' || getApiRetryUntil() || busyRef.current || action) return;
      await loadAccounts();
      if (alive.current) refresh(true);
    };
    const onBankUpdated = async () => {
      await loadAccounts();
      await loadHistory();
      if (alive.current) refresh(true);
    };
    const socket = getSocket();
    const timer = window.setInterval(refresh, 5000);
    socket.on('BANK_VERIFICATION_UPDATED', onBankUpdated);
    document.addEventListener('visibilitychange', onReturn);
    window.addEventListener('focus', onReturn);
    return () => { window.clearInterval(timer); socket.off('BANK_VERIFICATION_UPDATED', onBankUpdated); document.removeEventListener('visibilitychange', onReturn); window.removeEventListener('focus', onReturn); };
  }, [selected, status, statusError, action, loadStatus]);
  useEffect(() => {
    const search = typeof window !== 'undefined' && window.location ? window.location.search || '' : '';
    const match = /(?:^|[?&])status=(success|cancelled)(?:&|$)/.exec(search);
    if (!match) return;
    if (match[1] === 'success') {
      setNotice('Đã nhận phản hồi từ PayOS. Hệ thống đang tự động kiểm tra và đồng bộ trạng thái xác minh…');
    }
    try {
      if (typeof window !== 'undefined' && window.history?.replaceState && window.location) {
        const cleanUrl = (window.location.pathname || '') + (window.location.hash || '');
        if (cleanUrl) window.history.replaceState(null, '', cleanUrl);
      }
    } catch {}
    void loadAccounts();
    void loadHistory();
    if (selectedRef.current) void loadStatus(selectedRef.current);
  }, [loadAccounts, loadHistory, loadStatus]);
  const selectAccount = (account: CustomerBankAccount) => {
    if (busyRef.current || statusRunning.current || action) return;
    selectedRef.current = account.id; setSelected(account); setStatus(null); setCheckout(null); setStatusError(''); setInitiateError('');
    void loadStatus(account.id);
  };
  useEffect(() => {
    if (restoredSession.current || selectedRef.current || loading || historyLoading || accountsError || historyError || !history) return;
    if (busyRef.current || statusRunning.current || action || formOpen || getApiRetryUntil() || document.visibilityState !== 'visible') return;
    restoredSession.current = true;
    const account = customerBankResumeAccount(accounts, history.items);
    if (account) selectAccount(account);
  }, [accounts, history, loading, historyLoading, accountsError, historyError, action, formOpen, now]);
  useEffect(() => { if (selected) detailRef.current?.focus(); }, [selected]);
  const createAccount = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busyRef.current || statusRunning.current || action || !confirmed || uncertain || accountsError) return;
    busyRef.current = true; setBusy('create'); setFormError(''); setNotice('');
    let dispatched = false;
    try {
      const bank = banks.find(item => item.bin === bankBin);
      if (!bank) throw new Error('Vui lòng chọn ngân hàng trong danh sách.');
      const payload = customerBankPayload(bank, accountNumber, accountName, isDefault);
      dispatched = true;
      const account = await flow.addCustomerAccount(payload);
      if (!alive.current) return;
      setFormOpen(false); setAccountNumber(''); setAccountName(''); setConfirmed(false); setLookup(null);
      setNotice('Đã thêm tài khoản. Hãy xác minh chính chủ trước khi sử dụng để nhận hoàn tiền.');
      selectAfterCreate(account);
      await loadAccounts();
    } catch (error: any) {
      if (!alive.current) return;
      const ambiguous = dispatched && (!error?.response || error.response.status >= 500);
      setUncertain(ambiguous);
      setFormError(financeError(error));
      if (ambiguous) { setFormError('Chưa xác nhận được kết quả thêm tài khoản. Hãy tải lại danh sách trước khi nhập lại để tránh trùng.'); await loadAccounts(); }
    } finally { if (alive.current) { busyRef.current = false; setBusy(''); } }
  };
  const selectAfterCreate = (account: CustomerBankAccount) => {
    selectedRef.current = account.id; setSelected(account); setStatus(null); setCheckout(null); setStatusError(''); setInitiateError(''); void loadStatus(account.id);
  };
  const openAction = (kind: 'default' | 'delete', account: CustomerBankAccount, trigger: HTMLButtonElement) => {
    if (busyRef.current || statusRunning.current || loading || accountsError || formOpen) return;
    if (kind === 'default' && (account.verificationStatus !== 'VERIFIED' || account.isDefault)) return;
    actionTrigger.current = trigger;
    setAction({ kind, account }); setActionError(''); setNotice('');
  };
  const closeAction = () => {
    if (busyRef.current) return;
    setAction(null); setActionError(''); actionTrigger.current?.focus();
  };
  const confirmAction = async () => {
    if (!action || busyRef.current || statusRunning.current || loading || accountsError) return;
    const current = accounts.find(account => account.id === action.account.id);
    if (!current || (action.kind === 'default' && (current.verificationStatus !== 'VERIFIED' || current.isDefault))) {
      setActionError('Thông tin tài khoản đã thay đổi. Hãy tải lại danh sách trước khi thao tác.'); return;
    }
    busyRef.current = true; setBusy(action.kind); setActionError(''); setNotice('');
    try {
      if (action.kind === 'default') await flow.setDefaultCustomerAccount(current.id);
      else await flow.removeCustomerAccount(current.id);
      if (!alive.current) return;
      setAction(null);
      setNotice(action.kind === 'default' ? 'Đã cập nhật tài khoản nhận hoàn tiền mặc định.' : 'Đã xóa tài khoản ngân hàng. Các kết quả xác minh và hoàn tiền vẫn do hệ thống ghi nhận.');
      await loadAccounts();
      if (action.kind === 'delete') await loadHistory();
      if (alive.current) addRef.current?.focus();
    } catch (error: any) {
      if (!alive.current) return;
      // Never repeat PATCH/DELETE automatically after a timeout or server failure.
      const uncertainResult = !error?.response || error.response.status >= 500;
      setActionError(uncertainResult
        ? `${financeError(error)} Chưa rõ kết quả thao tác; hãy kiểm tra danh sách sau khi tải lại trước khi thử lại.`
        : financeError(error));
      if (uncertainResult) setAction(null);
      await loadAccounts();
    } finally { if (alive.current) { busyRef.current = false; setBusy(''); } }
  };
  const initiate = async () => {
    if (!selected || busyRef.current || statusRunning.current || action || accountsError || statusError || !status) return;
    if (['PAID', 'PENDING_RECONCILIATION'].includes(status.session?.paymentStatus || '') && status.session?.verificationStatus !== 'FAILED_MISMATCH') return;
    busyRef.current = true; setBusy('initiate'); setInitiateError(''); setCheckout(null);
    try {
      const result = await flow.initiateCustomerVerification(selected.id);
      if (!alive.current || selectedRef.current !== selected.id) return;
      setCheckout(result); setNow(Date.now()); setQrModalOpen(true);
      await Promise.all([loadStatus(selected.id), loadHistory()]);
    } catch (error) {
      if (alive.current && selectedRef.current === selected.id) setInitiateError(financeError(error));
    } finally { if (alive.current) { busyRef.current = false; setBusy(''); } }
  };
  const session = status?.session;
  const effectiveReference = session?.sessionReference || checkout?.sessionReference;
  const payment = !statusError && !initiateError && busy !== 'initiate' ? customerBankCheckout(status, checkout, now) : null;
  const checkoutUrl = payment?.url;
  const verified = status?.accountVerificationStatus === 'VERIFIED';
  const canRetryMismatch = session?.verificationStatus === 'FAILED_MISMATCH' && !verified;
  const paymentRecorded = ['PAID', 'PENDING_RECONCILIATION'].includes(session?.paymentStatus || '') && !canRetryMismatch;
  const summary = session?.refundSummary;

  return <main className="customer-banking mx-auto w-full max-w-6xl space-y-6 p-4 sm:p-6 lg:p-8">
    <header className="flex flex-wrap items-end justify-between gap-4 pb-2 border-b border-zinc-200/80 dark:border-zinc-800">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wider text-[#287DA8] dark:text-sky-400">Tài khoản của bạn</p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-zinc-900 dark:text-white">Tài khoản ngân hàng & hoàn tiền</h1>
        <p className="mt-1.5 max-w-2xl text-xs sm:text-sm text-zinc-500 dark:text-zinc-400">
          Quản lý tài khoản ngân hàng thụ hưởng chính chủ để nhận hoàn tiền hủy đơn hoặc hoàn cọc thiết bị qua cổng chuyển khoản PayOS 24/7.
        </p>
      </div>
      <button
        type="button"
        className={`${bankButton} text-xs !py-2`}
        disabled={loading || historyLoading || !!busy}
        onClick={async () => {
          await loadAccounts();
          if (selectedRef.current) await loadStatus(selectedRef.current);
          await loadHistory();
        }}
      >
        <RefreshCw size={15} />
        <span>Tải lại</span>
      </button>
    </header>

    {notice && (
      <div role="status" className="flex items-center gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/90 p-4 text-xs sm:text-sm text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300">
        <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
        <p>{notice}</p>
      </div>
    )}

    {/* 3 Thẻ chỉ số tổng quan */}
    <section className="grid gap-4 sm:grid-cols-3" aria-label="Tổng quan tài khoản ngân hàng">
      <div className={`${card} relative overflow-hidden group hover:border-[#287DA8]/40 transition-all duration-200 customer-banking-stat`}>
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-zinc-500 uppercase tracking-wider">Tài khoản đã liên kết</span>
          <span className="p-2 rounded-xl bg-sky-50 dark:bg-sky-950/40 text-[#287DA8] dark:text-sky-300">
            <Landmark className="w-4 h-4" />
          </span>
        </div>
        <p className="mt-3 text-2xl font-bold tracking-tight text-zinc-900 dark:text-white tabular-nums">
          {accountsError ? '—' : loading && !accounts.length ? '…' : accounts.length}
        </p>
        <p className="mt-1 text-xs text-zinc-500">
          Sẵn sàng nhận thanh toán hoàn tiền
        </p>
      </div>

      <div className={`${card} relative overflow-hidden group hover:border-[#287DA8]/40 transition-all duration-200 customer-banking-stat`}>
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-zinc-500 uppercase tracking-wider">Đã xác minh chính chủ</span>
          <span className="p-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400">
            <ShieldCheck className="w-4 h-4" />
          </span>
        </div>
        <p className="mt-3 text-2xl font-bold tracking-tight text-zinc-900 dark:text-white tabular-nums">
          {accountsError ? '—' : loading && !accounts.length ? '…' : accounts.filter(a => a.verificationStatus === 'VERIFIED').length}
        </p>
        <p className="mt-1 text-xs text-zinc-500">
          Được hệ thống và đối soát xác nhận
        </p>
      </div>

      <div className={`${card} relative overflow-hidden group hover:border-[#287DA8]/40 transition-all duration-200 customer-banking-stat`}>
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-zinc-500 uppercase tracking-wider">Tài khoản mặc định</span>
          <span className="p-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400">
            <CreditCard className="w-4 h-4" />
          </span>
        </div>
        <p className="mt-3 text-lg font-bold tracking-tight text-zinc-900 dark:text-white truncate">
          {accountsError ? 'Chưa tải được' : accounts.find(a => a.isDefault)?.bankName || 'Chưa thiết lập'}
        </p>
        <p className="mt-1 text-xs text-zinc-500 font-mono">
          {accounts.find(a => a.isDefault)?.accountNumberMasked || 'Ưu tiên nhận hoàn tiền PayOS'}
        </p>
      </div>
    </section>

    {/* Khối quản lý danh sách tài khoản */}
    <section className={`${card} space-y-4`} aria-labelledby="customer-banks-title">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-zinc-100 dark:border-zinc-800">
        <div>
          <h2 id="customer-banks-title" className="text-base font-bold text-zinc-900 dark:text-white">
            Tài khoản nhận hoàn tiền
          </h2>
          <p className="mt-0.5 text-xs text-zinc-500 dark:text-zinc-400">
            Dùng tài khoản đứng tên bạn để hệ thống đối chiếu giao dịch và chi trả hoàn tiền tự động.
          </p>
        </div>
        <button
          ref={addRef}
          type="button"
          className={`${primaryButton} min-h-10 text-xs px-3.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#287DA8] shadow-xs`}
          disabled={!!busy || !!action || statusLoading || loading || !!accountsError}
          aria-expanded={formOpen}
          aria-controls="customer-bank-form"
          onClick={() => {
            setFormOpen(value => !value);
            setFormError('');
            setUncertain(false);
            setLookup(null);
          }}
        >
          <Plus size={15} />
          <span>Thêm tài khoản</span>
        </button>
      </div>

      <div className="mt-4"><BankError message={accountsError} retry={() => void loadAccounts()} busy={loading} /></div>

      {/* Biểu mẫu Thêm tài khoản ngân hàng (tự động tra cứu NAPAS chuẩn như Chủ cửa hàng) */}
      {formOpen && (
        <form
          id="customer-bank-form"
          onSubmit={createAccount}
          className="rounded-2xl border border-[#287DA8]/30 bg-zinc-50 dark:bg-zinc-900/90 p-5 sm:p-6 shadow-sm space-y-4"
        >
          <div className="flex items-center justify-between pb-3 border-b border-zinc-200/80 dark:border-zinc-800">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-[#287DA8]/10 text-[#287DA8]">
                <CreditCard className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-zinc-900 dark:text-white">Thêm tài khoản ngân hàng</h3>
                <p className="text-[11px] text-zinc-500">Hệ thống hỗ trợ tự động tra cứu tên chủ tài khoản qua NAPAS</p>
              </div>
            </div>
            <button
              type="button"
              disabled={!!busy}
              aria-label="Đóng biểu mẫu ngân hàng"
              className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 hover:bg-zinc-200/60 dark:hover:bg-zinc-800 transition"
              onClick={() => {
                setFormOpen(false);
                setLookup(null);
                addRef.current?.focus();
              }}
            >
              <X size={16} />
            </button>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
              Ngân hàng
              <select
                ref={formRef}
                className={`${bankInput} mt-1`}
                value={bankBin}
                required
                disabled={banksLoading || !!busy}
                onChange={event => {
                  setBankBin(event.target.value);
                  setConfirmed(false);
                  setLookup(null);
                }}
              >
                <option value="">{banksLoading ? 'Đang tải ngân hàng…' : 'Chọn ngân hàng'}</option>
                {banks.map(bank => (
                  <option key={bank.bin} value={bank.bin}>
                    {bank.shortName} — {bank.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
              Số tài khoản
              <input
                className={`${bankInput} mt-1`}
                required
                type="text"
                inputMode="numeric"
                pattern="[0-9]{6,20}"
                minLength={6}
                maxLength={20}
                autoComplete="off"
                disabled={!!busy}
                placeholder="Nhập số tài khoản"
                value={accountNumber}
                onChange={event => {
                  setAccountNumber(event.target.value);
                  setConfirmed(false);
                  setLookup(null);
                }}
              />
            </label>
          </div>

          {/* Trạng thái tra cứu NAPAS */}
          {lookupLoading && (
            <div className="flex items-center gap-2 p-2.5 rounded-xl bg-sky-50 dark:bg-sky-950/30 text-sky-700 dark:text-sky-300 text-xs">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>Đang tra cứu tên chủ tài khoản qua cổng NAPAS 24/7…</span>
            </div>
          )}

          {lookup && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/80 p-3.5 dark:border-emerald-900/60 dark:bg-emerald-950/20 text-xs space-y-1">
              <div className="flex items-center gap-1.5 text-emerald-800 dark:text-emerald-300 font-semibold">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>Xác thực thành công qua hệ thống liên ngân hàng NAPAS</span>
              </div>
              <p className="text-sm font-bold text-zinc-900 dark:text-white uppercase tracking-wider">
                {lookup.accountName}
              </p>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                {lookup.bankName} · {lookup.accountNumberMasked}
              </p>
            </div>
          )}

          <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300">
            Tên chủ tài khoản
            <input
              className={`${bankInput} mt-1 font-semibold uppercase`}
              required
              maxLength={150}
              autoComplete="name"
              placeholder="Ví dụ: NGUYEN VAN A"
              disabled={!!busy}
              value={accountName}
              onChange={event => {
                setAccountName(event.target.value);
                setConfirmed(false);
              }}
            />
            <span className="mt-1 block text-[11px] text-zinc-500 font-normal">
              Nhập đúng tên tại ngân hàng. Tên nhập vào sẽ được đối chiếu trong bước xác minh và chuyển tiền hoàn.
            </span>
          </label>

          <div className="space-y-2 pt-1">
            <label className="flex items-center gap-2 text-xs font-medium text-zinc-700 dark:text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={isDefault}
                disabled={!!busy}
                onChange={event => setIsDefault(event.target.checked)}
                className="h-4 w-4 rounded border-zinc-300 text-[#287DA8] focus:ring-[#287DA8]"
              />
              <span>Chọn tài khoản này để nhận hoàn tiền mặc định</span>
            </label>

            <label className="flex items-center gap-2 text-xs font-medium text-zinc-700 dark:text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                required
                checked={confirmed}
                disabled={!!busy}
                onChange={event => setConfirmed(event.target.checked)}
                className="h-4 w-4 rounded border-zinc-300 text-[#287DA8] focus:ring-[#287DA8]"
              />
              <span>Tôi xác nhận thông tin đã nhập là tài khoản ngân hàng của mình.</span>
            </label>
          </div>

          <BankError message={banksError} retry={() => void loadBanks()} busy={banksLoading} />
          <BankError message={formError} />

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={!!busy}
              onClick={() => {
                setFormOpen(false);
                setLookup(null);
                addRef.current?.focus();
              }}
              className={bankButton}
            >
              Hủy bỏ
            </button>
            <button
              type="submit"
              className={`${primaryButton} min-h-10 text-xs px-4`}
              disabled={!!busy || statusLoading || !confirmed || !bankBin || !!banksError || banksLoading || uncertain || !!accountsError}
            >
              {busy === 'create' && <Loader2 size={15} className="motion-safe:animate-spin" />}
              <span>Lưu tài khoản</span>
            </button>
          </div>
        </form>
      )}

      <div className="mt-4"><BankError message={actionError} /></div>

      {action && (
        <div
          role="region"
          aria-labelledby="customer-bank-action-title"
          className="rounded-2xl border border-sky-200 bg-sky-50/70 p-4 sm:p-5 dark:border-sky-900/60 dark:bg-sky-950/20"
          onKeyDown={event => {
            if (event.key === 'Escape') closeAction();
          }}
        >
          <h3 id="customer-bank-action-title" ref={actionHeading} tabIndex={-1} className="font-bold text-sm text-zinc-900 dark:text-white outline-none">
            {action.kind === 'delete' ? 'Xóa tài khoản ngân hàng?' : 'Chọn tài khoản nhận hoàn tiền mặc định?'}
          </h3>
          <p className="mt-2 text-xs font-semibold text-zinc-800 dark:text-zinc-200">
            {action.account.bankName} · {action.account.accountNumberMasked} · {action.account.accountName}
          </p>
          <p className="mt-1 text-xs leading-5 text-zinc-600 dark:text-zinc-400">
            {action.kind === 'delete'
              ? 'Thao tác xóa không thể hoàn tác. Hệ thống sẽ từ chối nếu tài khoản còn phiên xác minh, khoản hoàn đang xử lý hoặc lịch sử giao dịch tài chính cần lưu giữ.'
              : 'Chỉ tài khoản đã xác minh chính chủ mới được chọn. Việc đổi mặc định không có nghĩa các khoản hoàn đang xử lý sẽ tự đổi tài khoản nhận.'}
          </p>
          {action.kind === 'delete' && action.account.isDefault && (
            <p className="mt-2 text-xs text-amber-700 dark:text-amber-300 font-medium">
              Đây là tài khoản mặc định. Nếu xóa thành công, hãy chọn tài khoản đã xác minh khác để nhận hoàn tiền.
            </p>
          )}
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={!!busy || statusLoading || loading || !!accountsError}
              onClick={confirmAction}
              className={action.kind === 'delete' ? `${bankButton} text-rose-700 dark:text-rose-300 !border-rose-300` : `${primaryButton} min-h-10 text-xs px-3`}
            >
              {!!busy && <Loader2 size={15} className="motion-safe:animate-spin" />}
              <span>{action.kind === 'delete' ? 'Xác nhận xóa' : 'Xác nhận đặt mặc định'}</span>
            </button>
            <button type="button" disabled={!!busy} onClick={closeAction} className={bankButton}>
              Giữ nguyên
            </button>
          </div>
        </div>
      )}

      {/* Danh sách tài khoản ngân hàng đã lưu */}
      <div aria-busy={loading} className="mt-4">
        {loading && !accounts.length ? (
          <div role="status" className="flex items-center justify-center gap-2 py-10 text-xs text-zinc-500">
            <Loader2 className="w-4 h-4 animate-spin text-[#287DA8]" />
            <span>Đang tải tài khoản…</span>
          </div>
        ) : accounts.length ? (
          <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
            {accounts.map(account => (
              <li key={account.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 py-4 first:pt-1 last:pb-1">
                <div className="flex items-start gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-[#287DA8]/10 text-[#287DA8] flex items-center justify-center shrink-0 border border-[#287DA8]/20">
                    <CreditCard className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-bold text-zinc-900 dark:text-white truncate">{account.bankName}</h3>
                      {account.isDefault && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-300">
                          Mặc định
                        </span>
                      )}
                      <BankBadge value={account.verificationStatus} />
                    </div>
                    <p className="mt-1 text-sm font-mono font-medium text-zinc-800 dark:text-zinc-200 tabular-nums">
                      {account.accountNumberMasked}
                    </p>
                    <p className="text-xs font-semibold uppercase text-zinc-600 dark:text-zinc-400">
                      {account.accountName}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 self-start sm:self-center">
                  <button
                    type="button"
                    className={`${bankButton} text-xs !py-1.5`}
                    disabled={!!busy || !!action || statusLoading || loading || !!accountsError}
                    aria-pressed={selected?.id === account.id}
                    onClick={() => selectAccount(account)}
                  >
                    Xem xác minh & hoàn tiền
                  </button>
                  {account.verificationStatus === 'VERIFIED' && !account.isDefault && (
                    <button
                      type="button"
                      className={`${bankButton} text-xs !py-1.5`}
                      disabled={!!busy || !!action || formOpen || statusLoading || loading || !!accountsError}
                      aria-label={'Đặt mặc định tài khoản ' + account.accountNumberMasked}
                      onClick={event => openAction('default', account, event.currentTarget)}
                    >
                      <Star size={14} />
                      <span>Đặt mặc định</span>
                    </button>
                  )}
                  <button
                    type="button"
                    className={`${bankButton} text-xs !py-1.5 text-rose-600 dark:text-rose-400 hover:border-rose-300`}
                    disabled={!!busy || !!action || formOpen || statusLoading || loading || !!accountsError}
                    aria-label={'Xóa tài khoản ' + account.accountNumberMasked}
                    onClick={event => openAction('delete', account, event.currentTarget)}
                  >
                    <Trash2 size={14} />
                    <span>Xóa tài khoản</span>
                  </button>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          !accountsError && (
            <div className="py-10 text-center">
              <div className="w-12 h-12 rounded-2xl bg-zinc-100 dark:bg-zinc-800 flex items-center justify-center mx-auto mb-3 text-zinc-400">
                <Landmark className="w-6 h-6" />
              </div>
              <h3 className="text-sm font-semibold text-zinc-900 dark:text-white">Chưa có tài khoản ngân hàng</h3>
              <p className="mt-1 text-xs text-zinc-500 max-w-sm mx-auto">
                Thêm tài khoản để chuẩn bị nhận hoàn cọc khi kết thúc hợp đồng thuê hoặc hoàn tiền khi hủy đơn.
              </p>
            </div>
          )
        )}
      </div>
    </section>

    {/* Chính sách hoàn tiền minh bạch */}
    <div className="rounded-xl border border-sky-100 bg-sky-50/60 p-4 dark:border-sky-950/40 dark:bg-sky-950/20 text-xs text-sky-900 dark:text-sky-300 space-y-1">
      <div className="flex items-center gap-2 font-bold text-sm text-[#287DA8] dark:text-sky-400">
        <ShieldCheck className="w-4 h-4" />
        <span>Chính sách hoàn tiền tự động qua PayOS Payout</span>
      </div>
      <p className="leading-5 text-zinc-600 dark:text-zinc-400">
        Khi bạn hủy đơn hàng đã thanh toán chuyển khoản, cửa hàng sẽ đối soát và gửi lệnh hoàn tiền trực tiếp qua PayOS về tài khoản ngân hàng mặc định đã xác minh của bạn. Tiền hoàn sẽ về tài khoản Napas 24/7 nhanh chóng và an toàn.
      </p>
    </div>

    {selected && <section className={`${card} border-sky-200 dark:border-sky-900`} aria-labelledby="customer-bank-session-title" aria-busy={statusLoading}><div className="flex flex-wrap items-start justify-between gap-3"><div><h2 ref={detailRef} tabIndex={-1} id="customer-bank-session-title" className="font-semibold outline-none">{selected.bankName} · {selected.accountNumberMasked}</h2><p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">{selected.accountName}</p></div>{status && <BankBadge value={status.accountVerificationStatus} />}</div><div className="mt-4"><BankError message={statusError} retry={() => void loadStatus(selected.id)} busy={statusLoading || !!busy} />{initiateError && <div className="mt-3 space-y-2"><BankError message={initiateError} /><p className="text-xs leading-5 text-zinc-500 dark:text-zinc-400">Chưa xác nhận được phiên xác minh mới. Tài khoản đã thêm vẫn được giữ lại. Kiểm tra kết quả trước khi thử khởi tạo lại; việc đọc trạng thái không bật lại dịch vụ xác minh.</p></div>}</div>{statusLoading && !status && <p role="status" className="mt-4 text-sm text-zinc-500">Đang kiểm tra phiên xác minh…</p>}{status && <><p role="status" className="mt-4 text-sm leading-6 text-zinc-600 dark:text-zinc-300">{status.message}</p>{session && <><dl className="mt-5 grid max-w-3xl gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 sm:grid-cols-3"><div><dt className="text-xs text-zinc-500">Xác minh phiên</dt><dd className="mt-2"><BankBadge value={session.verificationStatus} /></dd></div><div><dt className="text-xs text-zinc-500">Thanh toán xác minh</dt><dd className="mt-2"><BankBadge value={session.paymentStatus} /></dd></div><div><dt className="text-xs text-zinc-500">Hoàn tiền xác minh</dt><dd className="mt-2"><BankBadge value={session.refundStatus} refund /></dd></div></dl><p className="mt-4 text-xs text-zinc-500">Hạn phiên: {bankDate(session.expiresAt)}{session.isExpired || bankSessionExpired(session.expiresAt, now) ? ' · Đã hết hạn chuyển tiền' : ''}</p>{session.rejectionReason && <p className="mt-3 text-sm text-amber-800 dark:text-amber-300">{session.rejectionReason}</p>}</>}{summary && <dl className="mt-5 grid max-w-3xl gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 sm:grid-cols-3">{[['Cần hoàn', summary.totalObligationAmount], ['Đã hoàn', summary.totalRefundedAmount], ['Còn chờ hoàn', summary.totalPendingRefundAmount]].map(([label, amount]) => <div key={String(label)}><dt className="text-xs text-zinc-500">{label}</dt><dd className="mt-1 text-base font-semibold tabular-nums">{bankMoney(amount)}</dd></div>)}</dl>}</>}{effectiveReference && <p className="mt-4 text-xs text-zinc-500">Mã phiên: <BankCopy key={effectiveReference} value={effectiveReference} label="mã phiên xác minh" /></p>}{checkoutUrl && <div className="mt-5 rounded-xl border border-sky-200 bg-sky-50/40 p-4 dark:border-sky-900 dark:bg-sky-950/20"><p className="text-sm font-semibold">{payment?.amount != null ? 'Xác minh bằng ' + bankMoney(payment.amount) : 'Tiếp tục thanh toán xác minh'}</p><p className="mt-2 text-sm leading-6 text-zinc-600 dark:text-zinc-300">Chuyển từ đúng tài khoản vừa đăng ký. Hãy hoàn tất trước {bankDate(payment?.expiresAt)}. Kết quả và tiền hoàn được cập nhật sau khi hệ thống đối soát.</p><BankPaymentQr value={payment?.qrCode} /><div className="mt-4 flex flex-wrap gap-2"><button type="button" onClick={() => setQrModalOpen(true)} className={`${primaryButton} min-h-11 text-sm`}>Hiển thị mã QR thanh toán</button><a href={checkoutUrl} target="_blank" rel="noopener noreferrer" className={`${bankButton} min-h-11 text-sm`}>Mở trang PayOS<ExternalLink size={16} /></a></div></div>}{(session || checkout) && bankSessionExpired(session?.expiresAt || checkout?.expiresAt, now) && <p className="mt-4 text-sm text-amber-800 dark:text-amber-300">Liên kết thanh toán đã hết hạn. Không sử dụng lại mã hoặc QR cũ.</p>}{notice && <p role="status" className="mt-4 rounded-lg border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-sm text-sky-900 dark:border-sky-900 dark:bg-sky-950/30 dark:text-sky-200">{notice}</p>}<div className="mt-5 flex flex-wrap gap-2">{!verified && <button type="button" onClick={initiate} disabled={!!busy || !!action || statusLoading || !status || !!statusError || !!accountsError || !!checkoutUrl || paymentRecorded} className={`${primaryButton} min-h-11 text-sm`}>{busy === 'initiate' ? <Loader2 size={16} className="motion-safe:animate-spin" /> : <ShieldCheck size={16} />}{initiateError ? 'Thử khởi tạo lại' : session && session.sessionStatus === 'ACTIVE' && !session.isExpired && !bankSessionExpired(session.expiresAt, now) ? 'Tiếp tục phiên xác minh' : 'Bắt đầu xác minh'}</button>}<button type="button" className={bankButton} disabled={statusLoading || !!busy || !!action} onClick={async () => { await loadAccounts(); await loadStatus(selected.id); await loadHistory(); }}><RefreshCw size={16} />Kiểm tra kết quả</button></div><p className="mt-3 text-xs leading-5 text-zinc-500 dark:text-zinc-400">Hệ thống tự kiểm tra mỗi 5 giây khi trang đang mở và còn giao dịch cần xử lý; kết quả được cập nhật ngay trên trang. Việc quay lại từ PayOS chưa đồng nghĩa xác minh hoặc hoàn tiền đã thành công.</p></section>}
    {qrModalOpen && selected && (checkoutUrl || verified) && createPortal(
      <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/55 p-3 sm:p-6" onMouseDown={e => { if (e.target === e.currentTarget) setQrModalOpen(false); }}>
        <section role="dialog" aria-modal="true" aria-label="Thanh toán xác minh ngân hàng qua PayOS" className="max-h-[calc(100vh-2rem)] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-6 text-zinc-900 shadow-2xl dark:bg-zinc-900 dark:text-zinc-100 space-y-5">
          {verified ? (
            <>
              <div className="flex items-start justify-between gap-3 border-b border-zinc-200 pb-4 dark:border-zinc-800">
                <div className="flex items-center gap-3">
                  <div className="rounded-full bg-emerald-100 p-2.5 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400">
                    <CheckCircle2 className="h-6 w-6" />
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">Xác minh tài khoản thành công</p>
                    <h3 className="text-lg font-bold">Thanh toán &amp; xác minh chính chủ thành công!</h3>
                  </div>
                </div>
                <button type="button" onClick={() => setQrModalOpen(false)} aria-label="Đóng" className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800">✕</button>
              </div>
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 text-sm text-emerald-950 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-100 space-y-2">
                <p><strong>Ngân hàng:</strong> {selected.bankName}</p>
                <p><strong>Số tài khoản:</strong> {selected.accountNumberMasked}</p>
                <p><strong>Chủ tài khoản:</strong> {selected.accountName}</p>
                <p><strong>Số tiền đã xác minh:</strong> {bankMoney(payment?.amount ?? 2000)}</p>
                <p className="pt-1 text-xs text-emerald-800 dark:text-emerald-300">Tài khoản đã được xác minh chính chủ và sẵn sàng nhận tiền hoàn tự động qua PayOS.</p>
              </div>
              <div className="flex justify-end">
                <button type="button" onClick={() => setQrModalOpen(false)} className={`${primaryButton} min-h-10 px-5 text-sm`}>Hoàn tất</button>
              </div>
            </>
          ) : (
            <>
              <div className="flex items-start justify-between gap-3 border-b border-zinc-200 pb-4 dark:border-zinc-800">
                <div>
                  <p className="text-xs font-semibold text-[#287DA8]">Xác minh chính chủ qua PayOS</p>
                  <h3 className="mt-1 text-lg font-bold">{selected.bankName} · {selected.accountNumberMasked}</h3>
                  <p className="mt-0.5 text-sm text-zinc-500 dark:text-zinc-400">Chủ tài khoản: {selected.accountName}</p>
                </div>
                <button type="button" onClick={() => setQrModalOpen(false)} aria-label="Đóng" className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800">✕</button>
              </div>
              <div className="space-y-4">
                <div className="rounded-xl border border-sky-200 bg-sky-50/60 p-4 text-sm dark:border-sky-900 dark:bg-sky-950/30">
                  <div className="flex items-center justify-between"><span className="text-zinc-600 dark:text-zinc-300">Số tiền xác minh:</span><strong className="text-lg font-bold text-[#287DA8] tabular-nums">{bankMoney(payment?.amount ?? 2000)}</strong></div>
                  {effectiveReference && <div className="mt-2 flex items-center justify-between text-xs"><span className="text-zinc-500">Mã phiên:</span><span className="font-mono">{effectiveReference}</span></div>}
                  <div className="mt-1 flex items-center justify-between text-xs"><span className="text-zinc-500">Hạn thanh toán:</span><span>{bankDate(payment?.expiresAt || session?.expiresAt)}</span></div>
                </div>
                <div className="flex flex-col items-center justify-center rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-700">
                  <div className="[&_img]:h-56 [&_img]:w-56 [&_svg]:h-56 [&_svg]:w-56"><BankPaymentQr value={payment?.qrCode} /></div>
                  <p className="mt-2 text-center text-xs text-zinc-500">Hệ thống tự động kiểm tra mỗi 5 giây và hiển thị kết quả ngay khi xác minh thành công.</p>
                </div>
                {(session?.verificationStatus === 'FAILED' || session?.verificationStatus === 'REJECTED') && <p className="rounded-lg bg-red-50 p-3 text-center text-sm font-semibold text-red-700">Xác minh thất bại: {session.rejectionReason || 'Thông tin tài khoản không khớp.'}</p>}
                <div className="flex flex-wrap justify-end gap-2 border-t border-zinc-200 pt-4 dark:border-zinc-800">
                  {checkoutUrl && <a href={checkoutUrl} target="_blank" rel="noopener noreferrer" className={`${primaryButton} flex-1 min-h-10 text-sm`}>Mở PayOS<ExternalLink size={16} /></a>}
                  <button type="button" className={`${bankButton} min-h-10 text-sm`} onClick={() => setQrModalOpen(false)}>Đóng</button>
                </div>
              </div>
            </>
          )}
        </section>
      </div>,
      document.body
    )}
    <section className={card} aria-labelledby="customer-bank-history-title"><div className="flex flex-wrap items-center justify-between gap-3"><div><h2 id="customer-bank-history-title" className="font-semibold">Lịch sử xác minh & hoàn tiền</h2><p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">Khoản chuyển xác minh ngân hàng; tiền hoàn cọc hợp đồng được theo dõi tại hợp đồng thuê.</p></div><button type="button" className={bankButton} disabled={historyLoading} onClick={() => void loadHistory()}><RefreshCw size={16} />Làm mới lịch sử</button></div><div className="mt-4"><BankError message={historyError} retry={() => void loadHistory()} busy={historyLoading} /></div><div aria-busy={historyLoading} className="mt-4">{historyLoading && !history ? <p role="status" className="py-6 text-sm text-zinc-500">Đang tải lịch sử…</p> : history?.items.length ? <div className="overflow-x-auto"><table className="w-full text-left text-sm"><caption className="sr-only">Lịch sử phiên xác minh và số tiền đã nhận, đã hoàn</caption><thead className="border-b border-zinc-200 text-xs text-zinc-500 dark:border-zinc-800"><tr>{['Tài khoản / Phiên xác minh', 'Kết quả', 'Thực nhận', 'Đã hoàn / Còn chờ', 'Trạng thái hoàn'].map(label => <th key={label} scope="col" className="px-3 py-3 font-medium whitespace-nowrap">{label}</th>)}</tr></thead><tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">{history.items.map(item => <tr key={item.sessionId} className="transition-colors duration-150 hover:bg-slate-50 dark:hover:bg-zinc-800/40"><td className="px-3 py-4 align-middle"><div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5"><p className="font-semibold">{item.bankName && item.accountNumberMasked ? item.bankName + ' · ' + item.accountNumberMasked : 'Chưa có thông tin tài khoản'}</p>{item.accountName && <p className="text-xs text-slate-600 dark:text-zinc-400">{item.accountName}</p>}</div><div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono text-[11px] text-slate-600 dark:text-zinc-400"><p>{item.sessionReference}</p><p>{bankDate(item.createdAt)}</p><p>Hạn: {bankDate(item.expiresAt)}</p></div><div className="mt-2 flex items-center gap-2">{item.accountId && accounts.some(account => account.id === item.accountId) && <button type="button" disabled={!!busy || !!action || statusLoading || loading || !!accountsError} className={`${bankButton} text-xs`} onClick={() => { const account = accounts.find(account => account.id === item.accountId); if (account) selectAccount(account); }}>Xem tài khoản của phiên</button>}</div></td><td className="px-3 py-4 align-middle whitespace-nowrap"><BankBadge value={item.verificationStatus} /><p className="mt-2 text-xs text-zinc-500">{bankStatusLabelForSession(item.sessionStatus)}</p></td><td className="px-3 py-4 align-middle font-semibold tabular-nums whitespace-nowrap">{item.paymentReceived ? bankMoney(item.receivedAmount) : 'Chưa ghi nhận'}</td><td className="px-3 py-4 align-middle font-semibold tabular-nums whitespace-nowrap">{bankMoney(item.totalRefundedAmount)}<p className="mt-1 text-xs font-normal text-zinc-500">Chờ: {bankMoney(item.totalPendingRefundAmount)}</p></td><td className="px-3 py-4 align-middle whitespace-nowrap"><BankBadge value={item.refundStatus} refund /></td></tr>)}</tbody></table></div> : !historyError && <p className="py-8 text-center text-sm text-zinc-500">Chưa có phiên xác minh ngân hàng.</p>}</div>{history && <BankPagination page={history.page} pages={history.pages} total={history.total} busy={historyLoading || !!historyError} onPage={setPage} />}</section>
  </main>;
};
const bankStatusLabelForSession = (value: string) => ({ ACTIVE: 'Phiên đang mở', CONSUMED: 'Đã hoàn tất phiên', EXPIRED: 'Phiên hết hạn', CANCELLED: 'Phiên đã hủy' }[value] || value);
