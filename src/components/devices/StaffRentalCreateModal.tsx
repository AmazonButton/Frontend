import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle2, X } from 'lucide-react';
import { api } from '../../services/api';
import { rentalsService, type CustomerRentalContract, type RentalPackageItem } from '../../services/rentals.service';
import { RentalCustomerPicker } from '../store/RentalCustomerPicker';
import { toast } from '../../context/ToastContext';

interface StaffRentalCreateModalProps {
  open: boolean;
  stores: Array<{ storeId?: string | number; id?: string | number; storeName?: string; name?: string }>;
  onClose: () => void;
  onSuccess: () => Promise<void> | void;
  initialContractToActivate?: CustomerRentalContract | null;
}

export const StaffRentalCreateModal: React.FC<StaffRentalCreateModalProps> = ({
  open,
  stores,
  onClose,
  onSuccess,
  initialContractToActivate = null,
}) => {
  const [localStores, setLocalStores] = useState<Array<{ storeId?: string | number; id?: string | number; storeName?: string; name?: string }>>([]);
  const effectiveStores = stores.length > 0 ? stores : localStores;
  const [selectedStoreId, setSelectedStoreId] = useState('');
  const [packages, setPackages] = useState<RentalPackageItem[]>([]);
  const [packagesLoading, setPackagesLoading] = useState(false);
  const [packageId, setPackageId] = useState('');
  const [buttonQuantity, setButtonQuantity] = useState(1);
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [lookingUpCustomer, setLookingUpCustomer] = useState(false);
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

  useEffect(() => {
    if (!open && !initialContractToActivate) return;
    if (stores.length === 0 && localStores.length === 0) {
      api
        .get('/stores', { params: { limit: 100 } })
        .then((res) => {
          const list = Array.isArray(res.data?.data)
            ? res.data.data
            : Array.isArray(res.data?.data?.items)
              ? res.data.data.items
              : [];
          setLocalStores(list);
          if (!selectedStoreId && list.length > 0) {
            const firstId = String(list[0].storeId ?? list[0].id ?? '');
            if (firstId) setSelectedStoreId(firstId);
          }
        })
        .catch(() => {});
    } else if (!selectedStoreId && effectiveStores.length > 0) {
      const firstId = String(effectiveStores[0].storeId ?? effectiveStores[0].id ?? '');
      if (firstId) setSelectedStoreId(firstId);
    }
  }, [open, initialContractToActivate, stores, localStores.length, selectedStoreId, effectiveStores]);

  useEffect(() => {
    if (!open || packages.length > 0) return;
    let active = true;
    setPackagesLoading(true);
    rentalsService
      .listPackages()
      .then((list) => {
        if (!active) return;
        setPackages(list);
        if (list.length > 0) {
          const first = list[0];
          setPackageId(String(first.packageId || (first as any).id || ''));
          setButtonQuantity(Math.max(1, Number(first.buttonQuantity || 1)));
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setPackagesLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, packages.length]);

  const handleLookupCustomer = async () => {
    const query = customerPhone.trim() || customerEmail.trim();
    if (!selectedStoreId) {
      setLookupError('Vui lòng chọn cửa hàng trước.');
      return;
    }
    if (!query) {
      setLookupError('Vui lòng nhập SĐT hoặc email khách hàng để kiểm tra.');
      return;
    }
    setLookingUpCustomer(true);
    setLookupError('');
    try {
      const found = await rentalsService.lookupStoreCustomer(selectedStoreId, query);
      setVerifiedCustomer(found);
      if (found.phone) setCustomerPhone(found.phone);
      if (found.email) setCustomerEmail(found.email);
      if (found.fullName && !recipientName.trim()) setRecipientName(found.fullName);
      if (found.defaultAddress && !deliveryAddress.trim()) setDeliveryAddress(found.defaultAddress);
    } catch (err: any) {
      setVerifiedCustomer(null);
      const st = err?.response?.status;
      setLookupError(
        st === 403
          ? 'Backend chưa mở quyền SYSTEM_STAFF cho API kiểm tra tài khoản khách hàng.'
          : err?.response?.data?.message || 'Không tìm thấy tài khoản khách hàng trong hệ thống.',
      );
    } finally {
      setLookingUpCustomer(false);
    }
  };

  const openHandoverModal = async (contract: CustomerRentalContract, storeIdOverride?: string) => {
    const sid = storeIdOverride || selectedStoreId || String((contract as any).storeId || (contract as any).store?.storeId || '');
    if (!sid) {
      toast.error('Không xác định được cửa hàng phụ trách để gắn nút.');
      return;
    }
    setActivatingContract(contract);
    setAvailableButtons([]);
    setSelectedButtons([]);
    setHandoverError('');
    setButtonsLoading(true);
    try {
      const preview = await rentalsService.getHandoverPreview(sid, String(contract.rentalId || contract.id));
      const list = Array.isArray(preview?.availableButtons) ? preview.availableButtons : [];
      const qty = Number(contract.package?.buttonQuantity ?? (contract as any).buttonQuantity ?? 1);
      setAvailableButtons(list);
      setSelectedButtons(list.slice(0, qty).map((b: any) => String(b.buttonId || b.id)));
    } catch (err: any) {
      const st = err?.response?.status;
      setHandoverError(
        st === 403
          ? 'Backend chưa mở quyền SYSTEM_STAFF cho API xem kho nút bàn giao (GET /stores/:storeId/rentals/:rentalId/handover-preview).'
          : err?.response?.data?.message || 'Chưa tải được danh sách nút trong kho cửa hàng.',
      );
    } finally {
      setButtonsLoading(false);
    }
  };

  useEffect(() => {
    if (initialContractToActivate) {
      const sid = String((initialContractToActivate as any).storeId || (initialContractToActivate as any).store?.storeId || selectedStoreId || '');
      if (sid) setSelectedStoreId(sid);
      void openHandoverModal(initialContractToActivate, sid);
    }
  }, [initialContractToActivate]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStoreId) {
      setFormError('Vui lòng chọn cửa hàng phụ trách.');
      return;
    }
    if (!packageId) {
      setFormError('Vui lòng chọn gói thuê nút.');
      return;
    }
    if (!customerPhone.trim() && !customerEmail.trim()) {
      setFormError('Vui lòng chọn tài khoản khách hàng hoặc nhập SĐT/email đã đăng ký.');
      return;
    }
    setSubmitting(true);
    setFormError('');
    try {
      const created = await rentalsService.createStoreRental(selectedStoreId, {
        packageId,
        buttonQuantity,
        paymentMethod: 'CASH_STORE',
        customerPhone: customerPhone.trim() || undefined,
        customerEmail: customerEmail.trim() || undefined,
        recipientName: recipientName.trim() || undefined,
        deliveryAddress: deliveryAddress.trim() || undefined,
        note: note.trim() || undefined,
      });
      setCreatedSession(created);
      toast.success('Đã tạo hợp đồng & thu cọc thành công!');
      await onSuccess();
    } catch (err: any) {
      const st = err?.response?.status;
      setFormError(
        st === 403
          ? 'Backend chưa mở quyền SYSTEM_STAFF cho API tạo hồ sơ thuê nút (POST /stores/:storeId/rentals).'
          : err?.response?.data?.message || err?.message || 'Không thể tạo hồ sơ thuê nút.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleActivateWithButtons = async () => {
    if (!activatingContract || activating) return;
    const sid = selectedStoreId || String((activatingContract as any).storeId || (activatingContract as any).store?.storeId || '');
    const qty = Number(activatingContract.package?.buttonQuantity ?? (activatingContract as any).buttonQuantity ?? 1);
    if (!sid || selectedButtons.length < qty) {
      setHandoverError(`Vui lòng chọn đủ ${qty} nút bấm để gắn và kích hoạt.`);
      return;
    }
    setActivating(true);
    setHandoverError('');
    try {
      await rentalsService.handoverAndActivateStoreRental(
        sid,
        String(activatingContract.rentalId || activatingContract.id),
        selectedButtons,
      );
      toast.success('Đã gắn nút và kích hoạt hợp đồng thành công!');
      setActivatingContract(null);
      setCreatedSession(null);
      onClose();
      await onSuccess();
    } catch (err: any) {
      const st = err?.response?.status;
      setHandoverError(
        st === 403
          ? 'Backend chưa mở quyền SYSTEM_STAFF cho API gắn nút kích hoạt (POST /stores/:storeId/rentals/:rentalId/handover-activate).'
          : err?.response?.data?.message || err?.message || 'Chưa kích hoạt được hợp đồng.',
      );
    } finally {
      setActivating(false);
    }
  };

  const selectedPackage = packages.find((p) => String(p.packageId || (p as any).id) === packageId);
  const totalDepositPreview = selectedPackage
    ? Math.round(
        (Number(selectedPackage.depositFee || 0) /
          Math.max(1, Number(selectedPackage.buttonQuantity || 1))) *
          buttonQuantity,
      )
    : 0;

  return (
    <>
      {open &&
        !activatingContract &&
        createPortal(
          <div className="fixed inset-0 z-[190] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Tạo hợp đồng thuê nút và thu tiền cọc"
              className="flex max-h-[90dvh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-2xl dark:border-zinc-700 dark:bg-zinc-900"
            >
              <div className="flex items-start justify-between gap-3 border-b border-zinc-100 px-6 py-4 dark:border-zinc-800">
                <div>
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">
                    Tạo hợp đồng thuê nút &amp; thu tiền cọc
                  </h2>
                  <p className="mt-0.5 text-xs text-zinc-500">
                    Áp dụng cho khách tại cửa hàng. Sau khi thanh toán xong, mở hợp đồng ở danh sách để gắn nút &amp; kích hoạt.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setCreatedSession(null);
                    onClose();
                  }}
                  className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <form id="staff-rental-form" onSubmit={handleSubmit} className="flex-1 space-y-4 overflow-y-auto px-6 py-5">
                <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-2.5 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
                  <strong>Bắt buộc có tài khoản khách hàng:</strong> Khách phải có tài khoản Smart Order Button (chọn nhanh hoặc nhập SĐT/Email) mới tạo được hợp đồng và thu cọc.
                </div>

                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  {/* Cột 1: Thông tin khách hàng */}
                  <section className="space-y-3 rounded-xl border border-zinc-200/80 bg-slate-50/60 p-4 dark:border-zinc-800 dark:bg-zinc-800/30">
                    <h3 className="text-xs font-bold uppercase tracking-wide text-zinc-500">
                      1. Thông tin khách hàng
                    </h3>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                        Cửa hàng phụ trách *
                      </label>
                      <select
                        value={selectedStoreId}
                        onChange={(e) => {
                          setSelectedStoreId(e.target.value);
                          setVerifiedCustomer(null);
                          setLookupError('');
                        }}
                        className="w-full rounded-xl border border-zinc-200 bg-white px-3 py-2 text-sm outline-none focus:border-[#287DA8] dark:border-zinc-700 dark:bg-zinc-900"
                      >
                        <option value="">-- Chọn cửa hàng --</option>
                        {effectiveStores.map((s) => {
                          const sid = String(s.storeId ?? s.id ?? '');
                          return (
                            <option key={sid} value={sid}>
                              {s.storeName || s.name || `Cửa hàng #${sid}`}
                            </option>
                          );
                        })}
                      </select>
                    </div>

                    {selectedStoreId && (
                      <RentalCustomerPicker
                        storeId={selectedStoreId}
                        disabled={submitting}
                        onSelect={(customer) => {
                          setCustomerPhone(customer.phone || '');
                          setCustomerEmail(customer.email || '');
                          if (customer.fullName) setRecipientName(customer.fullName);
                          setVerifiedCustomer({
                            customerId: customer.customerId != null ? String(customer.customerId) : null,
                            fullName: customer.fullName || null,
                            phone: customer.phone || null,
                            email: customer.email || null,
                          });
                          setLookupError('');
                        }}
                      />
                    )}

                    <div>
                      <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                        Số điện thoại tài khoản *
                      </label>
                      <input
                        type="text"
                        value={customerPhone}
                        onChange={(e) => {
                          setCustomerPhone(e.target.value);
                          setVerifiedCustomer(null);
                        }}
                        placeholder="VD: 0901234567"
                        className="w-full rounded-xl border border-zinc-200 bg-white px-3 py-2 text-sm outline-none focus:border-[#287DA8] dark:border-zinc-700 dark:bg-zinc-900"
                      />
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                        Email tài khoản (hoặc nhập SĐT) *
                      </label>
                      <div className="flex gap-2">
                        <input
                          type="email"
                          value={customerEmail}
                          onChange={(e) => {
                            setCustomerEmail(e.target.value);
                            setVerifiedCustomer(null);
                          }}
                          placeholder="khachhang@email.com"
                          className="flex-1 rounded-xl border border-zinc-200 bg-white px-3 py-2 text-sm outline-none focus:border-[#287DA8] dark:border-zinc-700 dark:bg-zinc-900"
                        />
                        <button
                          type="button"
                          disabled={lookingUpCustomer}
                          onClick={() => void handleLookupCustomer()}
                          className="shrink-0 rounded-xl border border-zinc-200 bg-white px-3.5 py-2 text-xs font-semibold text-zinc-700 hover:bg-slate-50 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 cursor-pointer"
                        >
                          {lookingUpCustomer ? 'Đang tìm...' : 'Kiểm tra'}
                        </button>
                      </div>
                      {verifiedCustomer && (
                        <p className="mt-1.5 rounded-lg bg-emerald-50 px-2.5 py-1.5 text-xs font-medium text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300">
                          ✓ Tài khoản hợp lệ: {verifiedCustomer.fullName || verifiedCustomer.email || verifiedCustomer.phone}
                        </p>
                      )}
                      {lookupError && (
                        <p className="mt-1.5 text-xs text-rose-600 dark:text-rose-400">{lookupError}</p>
                      )}
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                        Tên người nhận nút (tùy chọn)
                      </label>
                      <input
                        type="text"
                        value={recipientName}
                        onChange={(e) => setRecipientName(e.target.value)}
                        placeholder="VD: Nguyễn Văn A"
                        className="w-full rounded-xl border border-zinc-200 bg-white px-3 py-2 text-sm outline-none focus:border-[#287DA8] dark:border-zinc-700 dark:bg-zinc-900"
                      />
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                        Địa chỉ khách hàng (tùy chọn)
                      </label>
                      <input
                        type="text"
                        value={deliveryAddress}
                        onChange={(e) => setDeliveryAddress(e.target.value)}
                        placeholder="VD: Tòa S8.01 Vinhomes Grand Park, TP. Thủ Đức"
                        className="w-full rounded-xl border border-zinc-200 bg-white px-3 py-2 text-sm outline-none focus:border-[#287DA8] dark:border-zinc-700 dark:bg-zinc-900"
                      />
                    </div>
                  </section>

                  {/* Cột 2: Gói thuê & thanh toán */}
                  <section className="space-y-3 rounded-xl border border-zinc-200/80 bg-slate-50/60 p-4 dark:border-zinc-800 dark:bg-zinc-800/30 self-start">
                    <h3 className="text-xs font-bold uppercase tracking-wide text-zinc-500">
                      2. Gói thuê &amp; thanh toán
                    </h3>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                        Chọn gói thuê nút *
                      </label>
                      <select
                        value={packageId}
                        disabled={packagesLoading}
                        onChange={(e) => {
                          const nextId = e.target.value;
                          setPackageId(nextId);
                          const pkg = packages.find((p) => String(p.packageId || (p as any).id) === nextId);
                          if (pkg) setButtonQuantity(Math.max(1, Number(pkg.buttonQuantity || 1)));
                        }}
                        className="w-full rounded-xl border border-zinc-200 bg-white px-3 py-2 text-sm outline-none focus:border-[#287DA8] dark:border-zinc-700 dark:bg-zinc-900"
                      >
                        {packages.map((pkg) => {
                          const pid = String(pkg.packageId || (pkg as any).id);
                          return (
                            <option key={pid} value={pid}>
                              {pkg.packageName || pkg.name} — Cọc {Number(pkg.depositFee || 0).toLocaleString('vi-VN')} ₫ ({pkg.buttonQuantity || 1} nút)
                            </option>
                          );
                        })}
                      </select>
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                          Số lượng nút thuê *
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={100}
                          value={buttonQuantity}
                          onChange={(e) => setButtonQuantity(Math.max(1, Math.min(100, Number(e.target.value) || 1)))}
                          className="w-full rounded-xl border border-zinc-200 bg-white px-3 py-2 text-sm outline-none focus:border-[#287DA8] dark:border-zinc-700 dark:bg-zinc-900"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-medium text-zinc-700 dark:text-zinc-300">
                          Ghi chú hợp đồng
                        </label>
                        <input
                          type="text"
                          value={note}
                          onChange={(e) => setNote(e.target.value)}
                          placeholder="VD: Nhận nút trực tiếp"
                          className="w-full rounded-xl border border-zinc-200 bg-white px-3 py-2 text-sm outline-none focus:border-[#287DA8] dark:border-zinc-700 dark:bg-zinc-900"
                        />
                      </div>
                    </div>
                    <div className="space-y-2 rounded-xl border border-zinc-200 bg-white p-3.5 dark:border-zinc-700 dark:bg-zinc-900">
                      <div className="flex items-start gap-3">
                        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#287DA8]" />
                        <span className="text-sm">
                          <strong className="block font-semibold text-zinc-900 dark:text-white">
                            Thu tiền mặt tại cửa hàng &amp; cấn trừ ví cửa hàng
                          </strong>
                          <span className="mt-0.5 block text-xs text-zinc-500">
                            Khách nộp tiền cọc trực tiếp tại quầy; hệ thống cấn trừ số tiền cọc tương ứng từ ví cửa hàng, sau đó gắn nút &amp; kích hoạt.
                          </span>
                        </span>
                      </div>
                      {selectedPackage && (
                        <div className="flex items-center justify-between border-t border-zinc-100 pt-2 text-xs dark:border-zinc-800">
                          <span className="text-zinc-500">Tổng tiền cọc ({buttonQuantity} nút · phí thuê 0 ₫)</span>
                          <strong className="text-sm font-bold text-[#287DA8]">
                            {totalDepositPreview.toLocaleString('vi-VN')} ₫
                          </strong>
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
                  <div className="space-y-2 rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 text-sm dark:border-emerald-900 dark:bg-emerald-950/20">
                    <p className="font-semibold text-emerald-900 dark:text-emerald-200">
                      Đã tạo hợp đồng #{createdSession.rentalCode || createdSession.rentalId} thành công!
                    </p>
                    <button
                      type="button"
                      onClick={() => void openHandoverModal(createdSession)}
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
                  onClick={() => {
                    setCreatedSession(null);
                    onClose();
                  }}
                  className="rounded-xl border border-zinc-200 bg-white px-4 py-2 text-xs font-semibold text-zinc-700 hover:bg-slate-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 cursor-pointer"
                >
                  Đóng
                </button>
                <button
                  type="submit"
                  form="staff-rental-form"
                  disabled={submitting}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#206588] hover:bg-[#194f6b] px-4 py-2 text-xs font-semibold text-white disabled:opacity-50 cursor-pointer"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>{submitting ? 'Đang tạo hợp đồng...' : 'Tạo hợp đồng & Thu cọc tại cửa hàng'}</span>
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}

      {activatingContract &&
        createPortal(
          <div className="fixed inset-0 z-[200] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Gắn nút và kích hoạt hợp đồng"
              className="w-full max-w-lg rounded-2xl border border-zinc-200 bg-white p-5 shadow-xl dark:border-zinc-700 dark:bg-zinc-900 space-y-4"
            >
              <div className="flex items-start justify-between gap-3 border-b border-zinc-100 pb-3 dark:border-zinc-800">
                <div>
                  <h2 className="text-base font-bold">
                    Gắn nút &amp; Kích hoạt hợp đồng #{activatingContract.rentalCode || activatingContract.rentalId}
                  </h2>
                  <p className="mt-0.5 text-xs text-zinc-500">
                    Chọn nút trong kho cửa hàng để bàn giao và kích hoạt cho khách hàng.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActivatingContract(null)}
                  className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {buttonsLoading ? (
                <p className="py-4 text-center text-xs text-zinc-500">Đang tải danh sách nút trong kho cửa hàng…</p>
              ) : availableButtons.length > 0 ? (
                <div className="space-y-2">
                  <p className="text-xs font-semibold">
                    Chọn {Number(activatingContract.package?.buttonQuantity ?? (activatingContract as any).buttonQuantity ?? 1)} nút bấm khả dụng ({availableButtons.length} nút):
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {availableButtons.map((btn: any) => {
                      const bid = String(btn.buttonId || btn.id);
                      const checked = selectedButtons.includes(bid);
                      return (
                        <button
                          key={bid}
                          type="button"
                          onClick={() =>
                            setSelectedButtons((prev) =>
                              checked ? prev.filter((x) => x !== bid) : [...prev, bid],
                            )
                          }
                          className={`rounded-lg border px-3 py-1.5 text-xs font-medium cursor-pointer ${
                            checked
                              ? 'border-emerald-600 bg-emerald-600 text-white'
                              : 'border-zinc-200 bg-white text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200'
                          }`}
                        >
                          {btn.serialNumber || btn.buttonCode || btn.deviceId || `#${bid}`}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <p className="text-xs text-amber-700 dark:text-amber-300">
                  Kho cửa hàng hiện chưa có nút trống khả dụng.
                </p>
              )}

              {handoverError && (
                <p role="alert" className="rounded-xl bg-rose-50 p-3 text-xs text-rose-700 dark:bg-rose-950/30 dark:text-rose-300">
                  {handoverError}
                </p>
              )}

              <div className="flex justify-end gap-2 border-t border-zinc-100 pt-3 dark:border-zinc-800">
                <button
                  type="button"
                  onClick={() => setActivatingContract(null)}
                  className="rounded-xl border border-zinc-200 px-4 py-2 text-xs font-semibold dark:border-zinc-700 cursor-pointer"
                >
                  Đóng
                </button>
                <button
                  type="button"
                  disabled={
                    activating ||
                    buttonsLoading ||
                    selectedButtons.length <
                      Number(activatingContract.package?.buttonQuantity ?? (activatingContract as any).buttonQuantity ?? 1)
                  }
                  onClick={() => void handleActivateWithButtons()}
                  className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
                >
                  {activating ? 'Đang kích hoạt…' : 'Xác nhận gắn nút & Kích hoạt'}
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
};
