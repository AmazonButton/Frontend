import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useSearchParams } from 'react-router-dom';
import { CheckCircle2, Cpu, Plus, RefreshCw, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { toast } from '../../context/ToastContext';
import { financeStoreId } from '../../services/store-finance-flow';
import { getSocket, subscribeToStore } from '../../services/socket';
import { rentalsService, type CustomerRentalContract, type RentalPackageItem } from '../../services/rentals.service';
import { StoreRentalInbox } from '../../components/store/StoreRentalInbox';
import { RentalCustomerPicker } from '../../components/store/RentalCustomerPicker';

export const StoreButtonOrdersPage: React.FC = () => {
  const { user } = useAuth();
  const [searchParams] = useSearchParams();
  const initialRentalId = searchParams.get('id') || '';
  const storeId = financeStoreId(user);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    if (!storeId) return;
    subscribeToStore(storeId);
    const socket = getSocket();
    const onRentalEvent = () => setRefreshKey((v) => v + 1);
    const events = [
      'RENTAL_CREATED',
      'RENTAL_PAID',
      'RENTAL_PAYMENT_CONFIRMED',
      'RENTAL_CASH_VISIT_CREATED',
      'RENTAL_ACTIVATED',
      'RENTAL_HANDOVER_COMPLETED',
      'RENTAL_CANCELLED',
      'RENTAL_RETURN_REQUESTED',
      'RENTAL_RETURN_CONFIRMED',
    ];
    events.forEach((ev) => socket.on(ev, onRentalEvent));
    return () => {
      events.forEach((ev) => socket.off(ev, onRentalEvent));
    };
  }, [storeId]);
  const [createOpen, setCreateOpen] = useState(false);
  const [packages, setPackages] = useState<RentalPackageItem[]>([]);
  const [packagesLoading, setPackagesLoading] = useState(false);
  const [packageId, setPackageId] = useState('');
  const [buttonQuantity, setButtonQuantity] = useState(1);
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [lookingUpCustomer, setLookingUpCustomer] = useState(false);
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [verifiedCustomer, setVerifiedCustomer] = useState<{
    customerId: string | null;
    fullName: string | null;
    phone: string | null;
    email: string | null;
    defaultAddress?: string | null;
  } | null>(null);
  const [lookupError, setLookupError] = useState('');
  const [recipientName, setRecipientName] = useState('');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [createdSession, setCreatedSession] = useState<any | null>(null);
  const [activatingContract, setActivatingContract] = useState<CustomerRentalContract | null>(null);
  const [availableButtons, setAvailableButtons] = useState<any[]>([]);
  const [selectedButtons, setSelectedButtons] = useState<string[]>([]);
  const [buttonsLoading, setButtonsLoading] = useState(false);
  const [activating, setActivating] = useState(false);
  const [handoverError, setHandoverError] = useState('');
  const [refundingContract, setRefundingContract] = useState<CustomerRentalContract | null>(null);
  const [refundNote, setRefundNote] = useState('');
  const [refunding, setRefunding] = useState(false);
  const [refundError, setRefundError] = useState('');
  const refundLock = useRef(false);

  const handleConfirmRefundDeposit = async () => {
    if (!storeId || !refundingContract || refundLock.current) return;
    if (refundNote.trim().length > 500) {
      setRefundError('Ghi chú hoàn tiền không được vượt quá 500 ký tự.');
      return;
    }
    refundLock.current = true;
    setRefunding(true);
    setRefundError('');
    try {
      const result = await rentalsService.refundStoreRentalDeposit(storeId, String(refundingContract.rentalId || refundingContract.id), refundNote);
      toast.success(
        result?.status === 'REFUNDED'
          ? 'Đã hoàn tiền cọc thuê nút cho khách hàng thành công!'
          : 'Đã duyệt lệnh hoàn tiền cọc qua PayOS, hệ thống đang xử lý chi trả.',
      );
      setRefundingContract(null);
      setRefundNote('');
      setRefreshKey(v => v + 1);
    } catch (err: any) {
      setRefundError(err?.response?.data?.message || err?.message || 'Chưa xác nhận được kết quả hoàn cọc. Vui lòng tải lại hợp đồng trước khi thử lại.');
      setRefreshKey(value => value + 1);
    } finally {
      refundLock.current = false;
      setRefunding(false);
    }
  };

  const openHandoverModal = async (contract: CustomerRentalContract) => {
    if (!storeId) return;
    setActivatingContract(contract);
    setAvailableButtons([]);
    setSelectedButtons([]);
    setHandoverError('');
    setButtonsLoading(true);
    try {
      const preview = await rentalsService.getHandoverPreview(storeId, String(contract.rentalId || contract.id));
      const list = Array.isArray(preview?.availableButtons) ? preview.availableButtons : [];
      const qty = Number(contract.package?.buttonQuantity ?? (contract as any).buttonQuantity ?? 1);
      setAvailableButtons(list);
      setSelectedButtons(list.slice(0, qty).map((b: any) => String(b.buttonId || b.id)));
    } catch (err: any) {
      setHandoverError(err?.response?.data?.message || 'Chưa tải được danh sách nút trong kho cửa hàng.');
    } finally {
      setButtonsLoading(false);
    }
  };

  const handleActivateWithButtons = async () => {
    if (!storeId || !activatingContract || activating) return;
    const qty = Number(activatingContract.package?.buttonQuantity ?? (activatingContract as any).buttonQuantity ?? 1);
    if (selectedButtons.length < qty) {
      setHandoverError(`Vui lòng chọn đủ ${qty} nút bấm để gắn và kích hoạt cho khách.`);
      return;
    }
    setActivating(true);
    setHandoverError('');
    try {
      await rentalsService.handoverAndActivateStoreRental(storeId, String(activatingContract.rentalId || activatingContract.id), selectedButtons);
      toast.success('Đã gắn nút và kích hoạt hợp đồng thành công cho khách!');
      setActivatingContract(null);
      setRefreshKey(v => v + 1);
    } catch (err: any) {
      const status = err?.response?.status;
      setHandoverError(
        status === 404 || status === 403 || status === 405
          ? 'Tính năng gắn nút và kích hoạt cho cửa hàng hiện chưa được kích hoạt hoặc bạn không có quyền thực hiện.'
          : err?.response?.data?.message || err?.message || 'Chưa kích hoạt được hợp đồng.',
      );
    } finally {
      setActivating(false);
    }
  };

  useEffect(() => {
    if (!createOpen || packages.length > 0) return;
    let active = true;
    setPackagesLoading(true);
    rentalsService.listPackages()
      .then((list: RentalPackageItem[]) => {
        if (!active) return;
        setPackages(list);
        if (list[0]) {
          setPackageId(String(list[0].packageId || (list[0] as any).id));
          setButtonQuantity(Math.max(1, Number(list[0].buttonQuantity || 1)));
        }
      })
      .catch(() => {
        if (active) setFormError('Chưa tải được danh sách gói thuê nút từ máy chủ.');
      })
      .finally(() => {
        if (active) setPackagesLoading(false);
      });
    return () => { active = false; };
  }, [createOpen, packages.length]);

  const selectedPackage = packages.find(p => String(p.packageId || (p as any).id) === packageId);
  const perButtonDeposit = selectedPackage
    ? Number(selectedPackage.depositFee || 0) / Math.max(1, Number(selectedPackage.buttonQuantity || 1))
    : 200000;
  const totalDepositPreview = perButtonDeposit * Math.max(1, buttonQuantity);

  const handleLookupCustomer = async () => {
    const query = customerPhone.trim() || customerEmail.trim();
    if (!storeId || lookingUpCustomer) return;
    if (!query) {
      setLookupError('Vui lòng nhập SĐT hoặc Email khách hàng trước khi kiểm tra.');
      return;
    }
    setLookingUpCustomer(true);
    setLookupError('');
    setVerifiedCustomer(null);
    try {
      const found = await rentalsService.lookupStoreCustomer(storeId, query);
      setVerifiedCustomer(found);
      if (found.customerId) setSelectedCustomerId(String(found.customerId));
      if (found.phone && !customerPhone.trim()) setCustomerPhone(found.phone);
      if (found.email && !customerEmail.trim()) setCustomerEmail(found.email);
      if (found.fullName && !recipientName.trim()) setRecipientName(found.fullName);
      if (found.defaultAddress && !deliveryAddress.trim()) setDeliveryAddress(found.defaultAddress);
    } catch (err: any) {
      const errCode = err?.response?.data?.errorCode;
      setLookupError(
        errCode === 'CUSTOMER_ACCOUNT_REQUIRED'
          ? 'Khách hàng chưa có tài khoản hoạt động trên hệ thống. Vui lòng hướng dẫn khách đăng ký tài khoản trước.'
          : errCode === 'INVALID_ID_FORMAT'
            ? 'Chưa thể tra cứu nhanh lúc này. Bạn vẫn có thể bấm "Tạo hợp đồng & Thu cọc tại cửa hàng" bên dưới — hệ thống vẫn kiểm tra tài khoản khách khi tạo.'
            : err?.response?.data?.message || 'Không tìm thấy tài khoản khách hàng.',
      );
    } finally {
      setLookingUpCustomer(false);
    }
  };

  const handleCreateStoreRental = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!storeId || submitting) return;
    const rawPhone = customerPhone.trim();
    const rawEmail = customerEmail.trim();
    if (!rawPhone && !rawEmail) {
      setFormError('Vui lòng nhập số điện thoại hoặc email tài khoản khách hàng.');
      return;
    }
    if (rawPhone) {
      const normalizedPhone = rawPhone.replace(/[\s().-]/g, '');
      if (rawPhone.length > 30 || !/^(?:0|\+84|84)\d{9,10}$/.test(normalizedPhone)) {
        setFormError('Số điện thoại khách hàng không hợp lệ hoặc vượt quá 30 ký tự (VD: 0912345678).');
        return;
      }
    }
    if (rawEmail && (rawEmail.length > 150 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail))) {
      setFormError('Email khách hàng không đúng định dạng hoặc vượt quá 150 ký tự.');
      return;
    }
    if (recipientName.trim().length > 150) {
      setFormError('Tên người nhận không được vượt quá 150 ký tự.');
      return;
    }
    if (deliveryAddress.trim().length > 500 || note.trim().length > 500) {
      setFormError('Địa chỉ nhận nút và ghi chú không được vượt quá 500 ký tự.');
      return;
    }
    if (!packageId) {
      setFormError('Vui lòng chọn gói thuê nút.');
      return;
    }
    setSubmitting(true);
    setFormError('');
    try {
      const result = await rentalsService.createStoreRental(storeId, {
        ...(selectedCustomerId ? { customerId: selectedCustomerId } : {}),
        ...(rawPhone ? { customerPhone: rawPhone.replace(/[\s().-]/g, '') } : {}),
        ...(rawEmail ? { customerEmail: rawEmail } : {}),
        ...(recipientName.trim() ? { recipientName: recipientName.trim() } : {}),
        ...(deliveryAddress.trim() ? { deliveryAddress: deliveryAddress.trim() } : {}),
        packageId,
        buttonQuantity: Math.max(1, Math.min(100, Math.floor(buttonQuantity || 1))),
        paymentMethod: 'CASH_STORE',
        ...(note.trim() ? { note: note.trim() } : {}),
      });
      setCreatedSession(result);
      setRefreshKey(v => v + 1);
      toast.success('Đã tạo hợp đồng thuê nút, thu tiền cọc & cấn trừ ví cửa hàng thành công.');
    } catch (err: any) {
      const status = err?.response?.status;
      const errCode = err?.response?.data?.errorCode;
      setFormError(
        errCode === 'CUSTOMER_ACCOUNT_REQUIRED' || errCode === 'CUSTOMER_NOT_FOUND'
          ? 'Khách hàng chưa có tài khoản trên hệ thống. Vui lòng hướng dẫn khách đăng ký tài khoản trước khi tạo hợp đồng thuê nút & thu tiền cọc.'
          : status === 404 || status === 405 || status === 501
            ? 'Tính năng tạo hợp đồng thuê nút tại cửa hàng chưa sẵn sàng hoặc không tìm thấy tài khoản khách hàng.'
            : err?.response?.data?.message || err?.message || 'Chưa tạo được hợp đồng thuê nút tại cửa hàng.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (user?.role !== 'STORE_OWNER') return null;

  return (
    <div className="mx-auto max-w-[1400px] space-y-5 text-zinc-900 dark:text-zinc-100">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold">
            <Cpu className="h-6 w-6 text-[#287DA8]" />
            <span>Đơn nút bấm trực tiếp</span>
          </h1>
          <p className="mt-1 text-sm text-zinc-500">
            Theo dõi hợp đồng thuê nút, tạo hợp đồng &amp; thu tiền cọc tại cửa hàng, gắn nút và kích hoạt cho khách.
          </p>
        </div>
        <button
          type="button"
          onClick={() => { setCreateOpen(true); setFormError(''); setCreatedSession(null); }}
          className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-[#287DA8] px-4 py-2 text-sm font-semibold text-white transition hover:bg-[#1f668a]"
        >
          <Plus className="h-4 w-4" />
          <span>Tạo hợp đồng thuê nút tại cửa hàng</span>
        </button>
      </header>

      {createOpen && createPortal(
        <div className="fixed inset-0 z-[200] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <div role="dialog" aria-modal="true" aria-label="Tạo hợp đồng thuê nút tại cửa hàng" className="flex max-h-[90vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-2xl dark:border-zinc-700 dark:bg-zinc-900">
            <div className="flex items-start justify-between gap-3 border-b border-zinc-100 px-6 py-4 dark:border-zinc-800">
              <div>
                <h2 className="text-lg font-bold text-zinc-900 dark:text-zinc-100">Tạo hợp đồng thuê nút &amp; thu tiền cọc</h2>
                <p className="mt-0.5 text-xs text-zinc-500">Áp dụng cho khách tại cửa hàng. Sau khi thanh toán xong, mở hợp đồng ở danh sách để gắn nút &amp; kích hoạt.</p>
              </div>
              <button
                type="button"
                aria-label="Đóng"
                onClick={() => setCreateOpen(false)}
                className="rounded-lg p-1.5 text-zinc-500 transition hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form id="store-rental-create-form" onSubmit={handleCreateStoreRental} className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
              <div className="rounded-xl border border-amber-200 bg-amber-50/80 px-3.5 py-2.5 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
                <strong>Bắt buộc có tài khoản khách hàng:</strong> Khách phải có tài khoản Smart Order Button (chọn nhanh hoặc nhập SĐT/Email) mới tạo được hợp đồng và thu cọc.
              </div>

              <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                <section className="space-y-3 rounded-xl border border-zinc-200/80 bg-slate-50/60 p-4 dark:border-zinc-800 dark:bg-zinc-800/30">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-zinc-500">1. Thông tin khách hàng</h3>
                  {storeId && (
                    <RentalCustomerPicker
                      storeId={storeId}
                      disabled={submitting || lookingUpCustomer}
                      onSelect={customer => {
                        const cid = customer.customerId != null ? String(customer.customerId) : '';
                        setSelectedCustomerId(cid);
                        setCustomerPhone(customer.phone || '');
                        setCustomerEmail(customer.email || '');
                        setRecipientName(customer.fullName || '');
                        setDeliveryAddress(customer.defaultAddress || '');
                        setVerifiedCustomer({
                          customerId: cid || null,
                          fullName: customer.fullName || null,
                          phone: customer.phone || null,
                          email: customer.email || null,
                          defaultAddress: customer.defaultAddress || null,
                        });
                        setLookupError('');
                        setFormError('');
                      }}
                    />
                  )}
                  {(verifiedCustomer || lookupError) && (
                    <div>
                      {verifiedCustomer && (
                        <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200">
                          Đã chọn / xác nhận: <strong>{verifiedCustomer.fullName || 'Khách hàng'}</strong> ({[verifiedCustomer.phone, verifiedCustomer.email].filter(Boolean).join(' · ') || `#${verifiedCustomer.customerId}`})
                        </p>
                      )}
                      {lookupError && (
                        <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-300">
                          {lookupError}
                        </p>
                      )}
                    </div>
                  )}
                  <div>
                    <label htmlFor="store-rental-customer-phone" className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">Số điện thoại tài khoản *</label>
                    <input
                      id="store-rental-customer-phone"
                      name="customerPhone"
                      type="tel"
                      autoComplete="tel"
                      value={customerPhone}
                      onChange={e => { setCustomerPhone(e.target.value); setSelectedCustomerId(''); setVerifiedCustomer(null); setLookupError(''); }}
                      placeholder="VD: 0901234567"
                      className="w-full rounded-xl border border-zinc-200 bg-white px-3 py-2 text-sm outline-none focus:border-[#287DA8] dark:border-zinc-700 dark:bg-zinc-900"
                    />
                  </div>
                  <div>
                    <label htmlFor="store-rental-customer-email" className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">Email tài khoản (hoặc nhập SĐT) *</label>
                    <div className="flex gap-2">
                      <input
                        id="store-rental-customer-email"
                        name="customerEmail"
                        type="email"
                        autoComplete="email"
                        value={customerEmail}
                        onChange={e => { setCustomerEmail(e.target.value); setSelectedCustomerId(''); setVerifiedCustomer(null); setLookupError(''); }}
                        placeholder="khachhang@email.com"
                        className="w-full rounded-xl border border-zinc-200 bg-white px-3 py-2 text-sm outline-none focus:border-[#287DA8] dark:border-zinc-700 dark:bg-zinc-900"
                      />
                      <button
                        type="button"
                        onClick={() => void handleLookupCustomer()}
                        disabled={lookingUpCustomer || (!customerPhone.trim() && !customerEmail.trim())}
                        className="shrink-0 rounded-xl border border-[#287DA8] bg-white px-3 py-2 text-xs font-semibold text-[#287DA8] hover:bg-sky-50 disabled:opacity-50 dark:bg-zinc-900 dark:hover:bg-sky-950/30"
                      >
                        {lookingUpCustomer ? 'Đang kiểm tra…' : 'Kiểm tra'}
                      </button>
                    </div>
                  </div>
                  <div>
                    <label htmlFor="store-rental-recipient-name" className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">Tên người nhận nút (tùy chọn)</label>
                    <input
                      id="store-rental-recipient-name"
                      name="recipientName"
                      type="text"
                      autoComplete="name"
                      value={recipientName}
                      onChange={e => setRecipientName(e.target.value)}
                      placeholder="VD: Nguyễn Văn A"
                      className="w-full rounded-xl border border-zinc-200 bg-white px-3 py-2 text-sm outline-none focus:border-[#287DA8] dark:border-zinc-700 dark:bg-zinc-900"
                    />
                  </div>
                  <div>
                    <label htmlFor="store-rental-delivery-address" className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">Địa chỉ khách hàng (tùy chọn)</label>
                    <input
                      id="store-rental-delivery-address"
                      name="deliveryAddress"
                      type="text"
                      autoComplete="street-address"
                      value={deliveryAddress}
                      onChange={e => setDeliveryAddress(e.target.value)}
                      placeholder="VD: Tòa S8.01 Vinhomes Grand Park, TP. Thủ Đức"
                      className="w-full rounded-xl border border-zinc-200 bg-white px-3 py-2 text-sm outline-none focus:border-[#287DA8] dark:border-zinc-700 dark:bg-zinc-900"
                    />
                  </div>
                </section>

                <section className="space-y-3 rounded-xl border border-zinc-200/80 bg-slate-50/60 p-4 dark:border-zinc-800 dark:bg-zinc-800/30">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-zinc-500">2. Gói thuê &amp; thanh toán</h3>
                  <div>
                    <label htmlFor="store-rental-package-id" className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">Chọn gói thuê nút *</label>
                    <select
                      id="store-rental-package-id"
                      name="packageId"
                      value={packageId}
                      onChange={e => {
                        const nextId = e.target.value;
                        setPackageId(nextId);
                        const pkg = packages.find(p => String(p.packageId || (p as any).id) === nextId);
                        if (pkg) setButtonQuantity(Math.max(1, Number(pkg.buttonQuantity || 1)));
                      }}
                      disabled={packagesLoading}
                      className="w-full rounded-xl border border-zinc-200 bg-white px-3 py-2 text-sm outline-none focus:border-[#287DA8] dark:border-zinc-700 dark:bg-zinc-900"
                    >
                      {packages.map((pkg) => {
                        const pid = String(pkg.packageId || (pkg as any).id);
                        const deposit = Number(pkg.depositFee || 0);
                        return (
                          <option key={pid} value={pid}>
                            {(pkg.packageName || pkg.name)} — Cọc {deposit.toLocaleString('vi-VN')} ₫ ({pkg.buttonQuantity || 1} nút)
                          </option>
                        );
                      })}
                    </select>
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label htmlFor="store-rental-button-quantity" className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">Số lượng nút thuê *</label>
                      <input
                        id="store-rental-button-quantity"
                        name="buttonQuantity"
                        type="number"
                        min={1}
                        max={100}
                        value={buttonQuantity}
                        onChange={e => setButtonQuantity(Math.max(1, Math.min(100, Number(e.target.value) || 1)))}
                        className="w-full rounded-xl border border-zinc-200 bg-white px-3 py-2 text-sm outline-none focus:border-[#287DA8] dark:border-zinc-700 dark:bg-zinc-900"
                      />
                    </div>
                    <div>
                      <label htmlFor="store-rental-note" className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">Ghi chú hợp đồng</label>
                      <input
                        id="store-rental-note"
                        name="note"
                        type="text"
                        autoComplete="off"
                        value={note}
                        onChange={e => setNote(e.target.value)}
                        placeholder="VD: Nhận nút trực tiếp"
                        className="w-full rounded-xl border border-zinc-200 bg-white px-3 py-2 text-sm outline-none focus:border-[#287DA8] dark:border-zinc-700 dark:bg-zinc-900"
                      />
                    </div>
                  </div>
                  <div className="space-y-2 rounded-xl border border-zinc-200 bg-white p-3.5 dark:border-zinc-700 dark:bg-zinc-900">
                    <div className="flex items-start gap-3">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#287DA8]" />
                      <span className="text-sm">
                        <strong className="block font-semibold text-zinc-900 dark:text-white">Thu tiền mặt tại cửa hàng &amp; cấn trừ ví cửa hàng</strong>
                        <span className="mt-0.5 block text-xs text-zinc-500">
                          Khách nộp tiền cọc trực tiếp tại quầy; hệ thống cấn trừ số tiền cọc tương ứng từ ví cửa hàng, sau đó gắn nút &amp; kích hoạt.
                        </span>
                      </span>
                    </div>
                    {selectedPackage && (
                      <div className="flex items-center justify-between border-t border-zinc-100 pt-2 text-xs dark:border-zinc-800">
                        <span className="text-zinc-500">Tổng tiền cọc ({buttonQuantity} nút · phí thuê 0 ₫)</span>
                        <strong className="text-sm font-bold text-[#287DA8]">{totalDepositPreview.toLocaleString('vi-VN')} ₫</strong>
                      </div>
                    )}
                  </div>
                </section>
              </div>

              {formError && (
                <p role="alert" className="rounded-xl bg-rose-50 p-3 text-xs text-rose-700 dark:bg-rose-950/30 dark:text-rose-300">
                  {formError}
                </p>
              )}

              {createdSession && (
                <div className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 text-sm dark:border-emerald-900 dark:bg-emerald-950/20">
                  <p className="font-semibold text-emerald-900 dark:text-emerald-200">
                    Đã tạo hợp đồng #{createdSession.rentalCode || createdSession.rentalId} thành công!
                  </p>
                  <p className="text-xs text-zinc-600 dark:text-zinc-300">
                    Đã ghi nhận thu tiền cọc tại cửa hàng &amp; cấn trừ ví. Bấm nút bên dưới để gắn mã nút vật lý và kích hoạt ngay cho khách.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      const created = createdSession;
                      setCreateOpen(false);
                      void openHandoverModal(created);
                    }}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-[#0E6BA8] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#0B5586] cursor-pointer"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>Gắn nút &amp; Kích hoạt ngay</span>
                  </button>
                </div>
              )}
            </form>

            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-zinc-100 bg-slate-50/70 px-6 py-3.5 dark:border-zinc-800 dark:bg-zinc-900">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="min-h-10 rounded-xl border border-zinc-200 bg-white px-4 py-2 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
              >
                Đóng
              </button>
              <button
                type="submit"
                form="store-rental-create-form"
                disabled={submitting || packagesLoading}
                className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-[#287DA8] px-5 py-2 text-sm font-semibold text-white hover:bg-[#1f668a] disabled:opacity-50"
              >
                {submitting ? <RefreshCw className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                <span>{submitting ? 'Đang tạo hợp đồng…' : 'Tạo hợp đồng & Thu cọc tại cửa hàng'}</span>
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )}

      {storeId && <StoreRentalInbox key={storeId} storeId={storeId} refreshKey={refreshKey} initialSelectedId={initialRentalId} onActivateContract={(c) => void openHandoverModal(c)} onRefundDeposit={(c) => { setRefundingContract(c); setRefundNote(''); setRefundError(''); }} />}

      {refundingContract && createPortal(
        <div className="fixed inset-0 z-[200] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <div role="dialog" aria-modal="true" aria-label="Hoàn tiền cọc nút cho khách hàng" className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-5 shadow-xl dark:border-zinc-700 dark:bg-zinc-900 space-y-4">
            <div className="flex items-start justify-between gap-3 border-b border-zinc-100 pb-3 dark:border-zinc-800">
              <div>
                <h2 className="text-base font-bold">Hoàn tiền cọc hợp đồng #{refundingContract.rentalCode || refundingContract.rentalId}</h2>
                <p className="mt-0.5 text-xs text-zinc-500">Chủ cửa hàng thực hiện hoàn lại tiền cọc đặt nút cho khách hàng.</p>
              </div>
              <button type="button" onClick={() => setRefundingContract(null)} className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="rounded-xl bg-amber-50 p-3 text-xs text-amber-900 dark:bg-amber-950/30 dark:text-amber-200 space-y-1">
              <p>Khách hàng: <strong>{refundingContract.recipientName || 'Chưa ghi nhận'}</strong> ({refundingContract.recipientPhone || '—'})</p>
              <p>Tiền cọc theo hợp đồng: <strong>{Number(refundingContract.depositAmount ?? refundingContract.totalPayableAmount ?? 0).toLocaleString('vi-VN')} ₫</strong></p>
              <p className="text-xs text-zinc-500">Số tiền thực tế được hoàn do hệ thống đối soát từ khoản đã thu và lịch sử hoàn tiền.</p>
            </div>
            <div>
              <label htmlFor="store-rental-refund-note" className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">Ghi chú hoàn cọc (tùy chọn)</label>
              <input
                id="store-rental-refund-note"
                name="refundNote"
                type="text"
                autoComplete="off"
                value={refundNote}
                onChange={e => setRefundNote(e.target.value)}
                placeholder="VD: Hoàn cọc thuê nút cho khách..."
                className="w-full rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2 text-sm outline-none focus:border-[#287DA8] dark:border-zinc-700 dark:bg-zinc-800"
              />
            </div>
            {refundError && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-xs text-rose-700 dark:bg-rose-950/30 dark:text-rose-300">{refundError}</p>}
            <div className="flex justify-end gap-2 border-t border-zinc-100 pt-3 dark:border-zinc-800">
              <button type="button" onClick={() => setRefundingContract(null)} className="rounded-xl border border-zinc-200 px-4 py-2 text-xs font-semibold dark:border-zinc-700">Đóng</button>
              <button
                type="button"
                disabled={refunding}
                onClick={() => void handleConfirmRefundDeposit()}
                className="rounded-xl bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
              >
                {refunding ? 'Đang xử lý hoàn cọc…' : 'Xác nhận hoàn tiền cọc'}
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )}

      {activatingContract && createPortal(
        <div className="fixed inset-0 z-[200] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <div role="dialog" aria-modal="true" aria-label="Gắn nút và kích hoạt hợp đồng" className="w-full max-w-lg rounded-2xl border border-zinc-200 bg-white p-5 shadow-xl dark:border-zinc-700 dark:bg-zinc-900 space-y-4">
            <div className="flex items-start justify-between gap-3 border-b border-zinc-100 pb-3 dark:border-zinc-800">
              <div>
                <h2 className="text-base font-bold">Gắn nút &amp; Kích hoạt hợp đồng #{activatingContract.rentalCode || activatingContract.rentalId}</h2>
                <p className="mt-0.5 text-xs text-zinc-500">Chọn nút trong kho cửa hàng để bàn giao và kích hoạt cho khách hàng.</p>
              </div>
              <button type="button" onClick={() => setActivatingContract(null)} className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800">
                <X className="h-4 w-4" />
              </button>
            </div>

            {buttonsLoading ? (
              <p className="py-4 text-center text-xs text-zinc-500">Đang tải danh sách nút trong kho cửa hàng…</p>
            ) : availableButtons.length > 0 ? (
              <div className="space-y-2">
                <p className="text-xs font-semibold">Chọn {Number(activatingContract.package?.buttonQuantity ?? (activatingContract as any).buttonQuantity ?? 1)} nút bấm khả dụng ({availableButtons.length} nút):</p>
                <div className="flex flex-wrap gap-2">
                  {availableButtons.map((btn: any) => {
                    const bid = String(btn.buttonId || btn.id);
                    const checked = selectedButtons.includes(bid);
                    return (
                      <button
                        key={bid}
                        type="button"
                        onClick={() => setSelectedButtons(prev => checked ? prev.filter(x => x !== bid) : [...prev, bid])}
                        className={`rounded-lg border px-3 py-1.5 text-xs font-medium ${checked ? 'border-emerald-600 bg-emerald-600 text-white' : 'border-zinc-200 bg-white text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200'}`}
                      >
                        {btn.serialNumber || btn.buttonCode || btn.deviceId || `#${bid}`}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <p className="text-xs text-amber-700 dark:text-amber-300">Kho cửa hàng hiện chưa có nút trống khả dụng.</p>
            )}

            {handoverError && (
              <p role="alert" className="rounded-xl bg-rose-50 p-3 text-xs text-rose-700 dark:bg-rose-950/30 dark:text-rose-300">{handoverError}</p>
            )}

            <div className="flex justify-end gap-2 border-t border-zinc-100 pt-3 dark:border-zinc-800">
              <button type="button" onClick={() => setActivatingContract(null)} className="rounded-xl border border-zinc-200 px-4 py-2 text-xs font-semibold dark:border-zinc-700">Đóng</button>
              <button
                type="button"
                disabled={activating || buttonsLoading || selectedButtons.length < Number(activatingContract.package?.buttonQuantity ?? (activatingContract as any).buttonQuantity ?? 1)}
                onClick={() => void handleActivateWithButtons()}
                className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {activating ? 'Đang kích hoạt…' : 'Xác nhận gắn nút & Kích hoạt'}
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
};
