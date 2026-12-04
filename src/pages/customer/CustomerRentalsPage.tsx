import { isVietnamPhone } from '../../utils/input-validation';
import { readDeliveryLocation, type DeliveryLocation } from '../../services/delivery-location';
// @refresh reset
import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Cpu,
  Smartphone,
  ShieldCheck,
  CheckCircle2,
  Clock3,
  Calendar,
  ArrowRight,
  Check,
  Sparkles,
  RefreshCw,
  Layers,
  Truck,
  HelpCircle,
  ChevronRight,
  X,
  CreditCard,
  QrCode,
  MapPin,
  Phone,
  User,
  AlertCircle,
  ExternalLink,
  ChevronDown,
  Banknote,
  Zap,
  Plus,
  Trash2,
} from 'lucide-react';
import confetti from 'canvas-confetti';
import { QRCodeSVG } from 'qrcode.react';
import { useAuth } from '../../context/AuthContext';
import { api } from '../../services/api';
import { toast } from '../../context/ToastContext';
import {
  rentalsService,
  RentalPackageItem,
  CustomerRentalContract,
} from '../../services/rentals.service';
import { subscribeRentalChannelEvents } from '../../services/rental-notifications';
import { useDashboardRefresh } from '../../hooks/useDashboardRefresh';

/** Renders button return inspection status, damage %, and deposit refund breakdown for a rental contract. */
const ReturnInspectionSummaryList: React.FC<{
  contract: CustomerRentalContract;
  onRefresh?: () => void;
}> = ({ contract, onRefresh }) => {
  const returnsList = Array.isArray(contract.returns) ? contract.returns : [];
  const refundsList = Array.isArray(contract.refunds) ? contract.refunds : [];
  if (returnsList.length === 0 && refundsList.length === 0) return null;

  const buttonQty = Math.max(
    1,
    Number((contract as any).buttonQuantity || contract.package?.buttonQuantity || returnsList.length || 1)
  );
  const fallbackPerButtonDeposit = Math.round(Number(contract.depositAmount || 0) / buttonQty);

  return (
    <div className="space-y-2 rounded-2xl border border-emerald-200/80 bg-emerald-50/60 p-3.5 text-xs dark:border-emerald-900/60 dark:bg-emerald-950/20">
      <div className="flex items-center justify-between gap-2">
        <p className="font-bold text-slate-900 dark:text-white">
          Kiểm tra trả nút &amp; Hoàn cọc
        </p>
        {onRefresh && (
          <button type="button" onClick={onRefresh} className="text-[11px] font-semibold text-[#0E6BA8] underline">
            Cập nhật
          </button>
        )}
      </div>
      {returnsList.length > 0 ? returnsList.map((ret: any) => {
        const matchedRefund = refundsList.find((rf: any) => String(rf.returnId || '') === String(ret.returnId)) || null;
        const isInspected = ret.status === 'RECEIVED' || Boolean(matchedRefund);
        const refundAmt = Number(ret.refundAmount ?? matchedRefund?.amount ?? 0);
        const deductAmt = Number(
          ret.deductionAmount ?? matchedRefund?.deductionAmount ?? Math.max(0, fallbackPerButtonDeposit - refundAmt)
        );
        const gross = refundAmt + deductAmt > 0 ? refundAmt + deductAmt : fallbackPerButtonDeposit;
        const deductionPct =
          ret.deductionPercent ?? matchedRefund?.deductionPercent ?? (gross > 0 ? Math.round((deductAmt * 100) / gross) : 0);
        const refundPct = ret.refundPercent ?? matchedRefund?.refundPercent ?? Math.max(0, 100 - deductionPct);
        const dmgCond =
          ret.damageCondition ??
          matchedRefund?.damageCondition ??
          (deductionPct === 0 ? 'GOOD' : deductionPct <= 30 ? 'MINOR_DAMAGE' : 'SEVERE_DAMAGE');
        const dmgLabel =
          dmgCond === 'GOOD'
            ? 'Nguyên vẹn (không hư hỏng)'
            : dmgCond === 'MINOR_DAMAGE'
              ? 'Hư hỏng nhẹ'
              : 'Hư hỏng nặng / Mất linh kiện';
        const dmgBadgeClass =
          dmgCond === 'GOOD'
            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200'
            : dmgCond === 'MINOR_DAMAGE'
              ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200'
              : 'bg-rose-100 text-rose-800 dark:bg-rose-900/50 dark:text-rose-200';
        const refundStatus = matchedRefund?.status || (isInspected ? 'REFUNDED' : 'PENDING_RECEIPT');
        const refundStatusLabel =
          ({
            PENDING_RECEIPT: 'Chờ nhân viên thu hồi & kiểm tra nút',
            PENDING_APPROVAL: 'Chờ hoàn cọc',
            PENDING_PAYOUT: 'Đang xử lý hoàn cọc',
            REFUNDED: 'Đã hoàn cọc',
            COMPLETED: 'Đã hoàn cọc',
          } as Record<string, string>)[refundStatus] || refundStatus;

        return (
          <div
            key={ret.returnId || ret.returnCode}
            className="rounded-xl bg-white/90 dark:bg-zinc-900/80 border border-emerald-100 dark:border-zinc-800 p-3 space-y-2"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-[11px] font-semibold text-slate-600 dark:text-zinc-400">
                Phiếu trả #{ret.returnCode}
              </span>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                  isInspected
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200'
                    : 'bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200'
                }`}
              >
                {refundStatusLabel}
              </span>
            </div>
            {isInspected ? (
              <div className="grid grid-cols-2 gap-2 pt-1 text-[11px]">
                <div>
                  <span className="text-slate-500 dark:text-zinc-400 block">Tình trạng nút</span>
                  <span className={`mt-0.5 inline-block px-2 py-0.5 rounded-md font-semibold ${dmgBadgeClass}`}>
                    {dmgLabel}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-zinc-400 block">Hư hỏng / Khấu trừ</span>
                  <strong className="text-slate-900 dark:text-white tabular-nums">
                    {deductionPct}% ({deductAmt.toLocaleString('vi-VN')} ₫)
                  </strong>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-zinc-400 block">Tỷ lệ hoàn tiền cọc</span>
                  <strong className="text-emerald-700 dark:text-emerald-400 tabular-nums">
                    {refundPct}% tiền cọc
                  </strong>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-zinc-400 block">Số tiền được hoàn</span>
                  <strong className="text-sm text-[#0E6BA8] dark:text-[#38a5da] tabular-nums">
                    {refundAmt.toLocaleString('vi-VN')} ₫
                  </strong>
                </div>
                {ret.inspectionNote && (
                  <div className="col-span-2 pt-1 text-slate-600 dark:text-zinc-300 border-t border-slate-100 dark:border-zinc-800">
                    Ghi chú kiểm tra: <span>{ret.inspectionNote}</span>
                  </div>
                )}
              </div>
            ) : (
              <p className="text-[11px] text-slate-600 dark:text-zinc-300">
                Nhân viên sẽ kiểm tra tình trạng nút khi thu hồi để tính % hoàn cọc ({fallbackPerButtonDeposit.toLocaleString('vi-VN')} ₫ nếu nút nguyên vẹn).
              </p>
            )}
          </div>
        );
      }) : refundsList.map((rf: any) => {
        const refundAmt = Number(rf.amount || 0);
        const deductAmt = Number(rf.deductionAmount || 0);
        const gross = refundAmt + deductAmt;
        const deductionPct = rf.deductionPercent ?? (gross > 0 ? Math.round((deductAmt * 100) / gross) : 0);
        const refundPct = rf.refundPercent ?? Math.max(0, 100 - deductionPct);
        return (
          <div
            key={rf.refundId || rf.refundCode}
            className="rounded-xl bg-white/90 dark:bg-zinc-900/80 border border-emerald-100 dark:border-zinc-800 p-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px]"
          >
            <span>
              {rf.refundCode || 'Hoàn cọc'} · Khấu trừ {deductionPct}% · Hoàn <strong>{refundPct}%</strong> ({refundAmt.toLocaleString('vi-VN')} ₫)
            </span>
            <strong className="text-emerald-700 dark:text-emerald-400">
              {rf.status === 'REFUNDED' || rf.status === 'COMPLETED' ? 'Đã hoàn cọc' : rf.status}
            </strong>
          </div>
        );
      })}
    </div>
  );
};

export const CustomerRentalsPage: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();

  // Tab: 'PACKAGES' | 'MY_RENTALS'
  const [activeTab, setActiveTab] = useState<'PACKAGES' | 'MY_RENTALS'>(() => {
    if (typeof window !== 'undefined') {
      const tabParam = new URLSearchParams(window.location.search).get('tab')?.toUpperCase();
      if (tabParam === 'MY_RENTALS' || tabParam === 'CONTRACTS') return 'MY_RENTALS';
    }
    return 'PACKAGES';
  });

  // Data states
  const [packages, setPackages] = useState<RentalPackageItem[]>([]);
  const [myRentals, setMyRentals] = useState<CustomerRentalContract[]>([]);
  const hiddenRentalsKey = `customer-hidden-cancelled-rentals:${user?.id || 'guest'}`;
  const [hiddenRentalsRevision, setHiddenRentalsRevision] = useState(0);
  const hiddenRentalIds = useMemo<string[]>(() => {
    try {
      const ids = JSON.parse(localStorage.getItem(hiddenRentalsKey) || '[]');
      return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : [];
    } catch { return []; }
  }, [hiddenRentalsKey, hiddenRentalsRevision]);
  const visibleRentals = myRentals.filter(contract => !(
    String(contract.status || '').toUpperCase() === 'CANCELLED' &&
    hiddenRentalIds.includes(String(contract.rentalId || contract.id))
  ));
  const hideCancelledRental = (contract: CustomerRentalContract) => {
    if (String(contract.status || '').toUpperCase() !== 'CANCELLED') return;
    if (!window.confirm('Ẩn hợp đồng đã hủy khỏi danh sách trên trình duyệt này? Dữ liệu thanh toán và hoàn tiền vẫn được giữ lại.')) return;
    try {
      localStorage.setItem(hiddenRentalsKey, JSON.stringify([...new Set([...hiddenRentalIds, String(contract.rentalId || contract.id)])]));
      setHiddenRentalsRevision(value => value + 1);
    } catch { toast.error('Không thể lưu thay đổi trên trình duyệt này.'); }
  };
  const [isLoading, setIsLoading] = useState(true);
  const [isRentalsLoading, setIsRentalsLoading] = useState(true);
  const [packagesError, setPackagesError] = useState('');
  const [rentalsError, setRentalsError] = useState('');
  const dataRequest = useRef(0);
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Modal checkout state
  const [selectedPackage, setSelectedPackage] = useState<RentalPackageItem | null>(null);
  const [isCheckoutOpen, setIsCheckoutOpen] = useState(false);
  const [monthsRented, setMonthsRented] = useState<number>(1);
  const [deliveryAddress, setDeliveryAddress] = useState((user as any)?.address || '');
  const [recipientName, setRecipientName] = useState(user?.fullName || '');
  const [recipientPhone, setRecipientPhone] = useState(user?.phone || '');
  const [note, setNote] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'PAYOS' | 'CASH_STORE'>('PAYOS');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Payment confirmation modal for pending contracts
  const [payingContract, setPayingContract] = useState<CustomerRentalContract | null>(null);
  const [payosSession, setPayosSession] = useState<{ qrCode?: string; checkoutUrl?: string; amount?: number } | null>(null);
  const [payosLoading, setPayosLoading] = useState(false);
  const [payosError, setPayosError] = useState('');
  const [isProcessingPayment, setIsProcessingPayment] = useState(false);

  // 8.1 Cash Voucher & Store selection states
  const [storesList, setStoresList] = useState<any[]>([]);
  const [collectingStoreId, setCollectingStoreId] = useState('');
  const [savedAddresses, setSavedAddresses] = useState<any[]>([]);
  const [selectedSavedAddressId, setSelectedSavedAddressId] = useState('');
  const [rentalLocation, setRentalLocation] = useState<DeliveryLocation | null>(null);
  const [gpsLoading, setGpsLoading] = useState(false);
  const [cashVoucherTarget, setCashVoucherTarget] = useState<CustomerRentalContract | null>(null);
  const [cashVoucherData, setCashVoucherData] = useState<any | null>(null);
  const [issuingVoucher, setIssuingVoucher] = useState(false);
  const [cashVoucherError, setCashVoucherError] = useState('');
  useEffect(() => { setCashVoucherError(''); }, [cashVoucherTarget?.rentalId, cashVoucherTarget?.id]);

  // 8.4 Rental Detail & Extension states
  const [detailContract, setDetailContract] = useState<any | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [extendingContract, setExtendingContract] = useState<CustomerRentalContract | null>(null);
  const [extensionMonths, setExtensionMonths] = useState<number>(3);
  const [submittingExtension, setSubmittingExtension] = useState(false);
  const [extensionResult, setExtensionResult] = useState<any | null>(null);

  // Cancel contract before handover modal state
  const [cancellingContract, setCancellingContract] = useState<CustomerRentalContract | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [isCancellingRental, setIsCancellingRental] = useState(false);
  const [returnModal, setReturnModal] = useState<{
    contract: CustomerRentalContract;
    buttons: any[];
    selectedButtonId: string;
  } | null>(null);
  const [returningId, setReturningId] = useState<string | null>(null);

  // Fetch packages and my rentals
  const fetchData = useCallback(async (silent = false) => {
    const request = ++dataRequest.current;
    const isCurrent = () => request === dataRequest.current;
    const isCust = user?.role === 'CUSTOMER' || Boolean(user?.customerProfileId);
    if (!silent) { setIsLoading(true); setIsRentalsLoading(true); }
    // Each section settles independently: a contracts error must not block packages.
    await Promise.all([
      rentalsService.listPackages().then(pkgs => {
        if (isCurrent()) {
          const allowed = pkgs.filter((p: any) => [1, 3, 5].includes(Number(p.buttonQuantity || 1)));
          const list = (allowed.length > 0 ? allowed : pkgs).slice().sort(
            (a: any, b: any) => Number(a.buttonQuantity || 1) - Number(b.buttonQuantity || 1),
          );
          setPackages(list);
          setPackagesError('');
        }
      }).catch(() => {
        if (isCurrent()) setPackagesError('Chưa tải được các gói thuê nút bấm. Vui lòng thử lại.');
      }).finally(() => { if (isCurrent()) setIsLoading(false); }),
      (isCust ? rentalsService.getMyRentals() : Promise.resolve([])).then(rentals => {
        if (isCurrent()) { setMyRentals(rentals); setRentalsError(''); }
      }).catch((error) => {
        if (isCurrent()) setRentalsError(error?.response?.status === 500
          ? 'Máy chủ gặp lỗi khi tải hợp đồng thuê (HTTP 500). Vui lòng thử lại sau hoặc liên hệ hỗ trợ. Bạn vẫn có thể xem các gói thuê.'
          : 'Chưa tải được hợp đồng thuê. Vui lòng thử lại.');
      }).finally(() => { if (isCurrent()) setIsRentalsLoading(false); }),
    ]);
    if (isCurrent()) setIsRefreshing(false);
  }, [user?.role, user?.customerProfileId]);
  useDashboardRefresh(() => fetchData(true), `customer-rentals:${user?.id}`);

  useEffect(() => {
    fetchData();
    api.get('/stores').then((res) => {
      const list = Array.isArray(res.data?.data) ? res.data.data : [];
      const active = list.filter((s: any) => s.status === 'ACTIVE');
      setStoresList(active);
    }).catch(() => { });

    if (user?.role === 'CUSTOMER') {
      api.get('/customer-addresses').then((res) => {
        const list = res.data?.data ?? res.data ?? [];
        if (Array.isArray(list) && list.length > 0) {
          setSavedAddresses(list);
          const def = list.find((a: any) => a.isDefault || a.is_default) || list[0];
          if (def) {
            setSelectedSavedAddressId(String(def.id || def.addressId || def.customerAddressId || ''));
            const pt = readDeliveryLocation(def.latitude ?? def.lat, def.longitude ?? def.lng);
            if (pt) setRentalLocation(pt);
          }
        }
      }).catch(() => { });
    }

    const unsub = subscribeRentalChannelEvents({
      onRentalPackageCreated: (_data) => {
        fetchData();
      },
    });

    return () => {
      dataRequest.current++;
      unsub();
    };
  }, [fetchData]);

  // Refresh the catalog quietly across browsers; keep the existing contracts and form intact.
  useEffect(() => {
    let active = true;
    let pending = false;
    const refreshPackages = async () => {
      if (pending || document.visibilityState === 'hidden') return;
      pending = true;
      try {
        const latest = await rentalsService.listPackages();
        if (!active) return;
        setPackages(latest);
        setPackagesError('');
        setSelectedPackage(current => {
          if (!current) return current;
          return latest.find(pkg => String(pkg.packageId || pkg.id) === String(current.packageId || current.id)) || null;
        });
      } catch { /* Keep the last confirmed catalog during a temporary outage. */ }
      finally { pending = false; }
    };
    const timer = window.setInterval(refreshPackages, 15000);
    window.addEventListener('focus', refreshPackages);
    document.addEventListener('visibilitychange', refreshPackages);
    const unsubscribe = subscribeRentalChannelEvents({ onRentalPackageCreated: refreshPackages });
    return () => { active = false; window.clearInterval(timer); window.removeEventListener('focus', refreshPackages); document.removeEventListener('visibilitychange', refreshPackages); unsubscribe(); };
  }, [user?.id]);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    await fetchData();
  };

  // Sound chime helper
  const playSuccessChime = () => {
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(587.33, now); // D5
      osc.frequency.exponentialRampToValueAtTime(880, now + 0.15); // A5
      gain.gain.setValueAtTime(0.2, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.4);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.4);
    } catch (_) { }
  };

  const applySavedAddress = (addr: any) => {
    if (!addr) return;
    const text = addr.addressDetail || addr.fullAddress || [addr.streetAddress || addr.addressLine, addr.ward, addr.district, addr.city].filter(Boolean).join(', ') || addr.address_detail || '';
    if (text) setDeliveryAddress(text);
    setRecipientName(addr.recipientName || addr.recipient_name || user?.fullName || '');
    setRecipientPhone(addr.phone || addr.recipientPhone || user?.phone || '');
    const pt = readDeliveryLocation(addr.latitude ?? addr.lat, addr.longitude ?? addr.lng);
    setRentalLocation(pt);
  };

  // Open checkout modal
  const handleOpenCheckout = (pkg: RentalPackageItem) => {
    setSelectedPackage(pkg);
    setMonthsRented(1);
    const chosen = savedAddresses.find((a: any) => String(a.id || a.addressId || a.customerAddressId) === selectedSavedAddressId)
      || savedAddresses.find((a: any) => a.isDefault || a.is_default)
      || savedAddresses[0];
    if (chosen) {
      applySavedAddress(chosen);
    } else {
      setDeliveryAddress((user as any)?.address || '');
      setRentalLocation(null);
      setRecipientName(user?.fullName || '');
      setRecipientPhone(user?.phone || '');
    }
    setNote('');
    setIsCheckoutOpen(true);
  };

  const handleDetectGps = () => {
    if (!navigator.geolocation) {
      toast.error('Trình duyệt không hỗ trợ định vị GPS.');
      return;
    }
    setGpsLoading(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setRentalLocation({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setGpsLoading(false);
        toast.success('Đã cập nhật vị trí GPS để xếp cửa hàng gần bạn nhất.');
      },
      () => {
        setGpsLoading(false);
        toast.error('Không lấy được vị trí GPS. Vui lòng cấp quyền vị trí hoặc chọn địa chỉ đã lưu.');
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  const sortedStoresWithDistance = useMemo(() => {
    const haversineKm = (a: DeliveryLocation, b: DeliveryLocation) => {
      const toRad = (deg: number) => (deg * Math.PI) / 180;
      const dLat = toRad(b.lat - a.lat);
      const dLng = toRad(b.lng - a.lng);
      const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
      return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
    };
    const mapped = storesList.map((st: any) => {
      const coords = readDeliveryLocation(st.latitude ?? st.lat, st.longitude ?? st.lng);
      const distanceKm = rentalLocation && coords ? haversineKm(rentalLocation, coords) : null;
      return {
        ...st,
        distanceKm,
      };
    });
    return mapped.sort((a, b) => {
      if (a.distanceKm != null && b.distanceKm != null) return a.distanceKm - b.distanceKm;
      if (a.distanceKm != null) return -1;
      if (b.distanceKm != null) return 1;
      return 0;
    });
  }, [storesList, rentalLocation]);
  const eligibleRentalStores = useMemo(() => sortedStoresWithDistance.filter(store =>
    store.distanceKm != null && Number.isFinite(store.distanceKm) && store.distanceKm <= 5
  ), [sortedStoresWithDistance]);
  useEffect(() => {
    setCollectingStoreId(current => eligibleRentalStores.some(store => String(store.storeId || store.id) === current)
      ? current : eligibleRentalStores[0] ? String(eligibleRentalStores[0].storeId || eligibleRentalStores[0].id) : '');
  }, [eligibleRentalStores]);
  const canSelectRentalStore = eligibleRentalStores.some(store => String(store.storeId || store.id) === collectingStoreId);

  // Calculate pricing breakdown (Deposit-Only: no monthly rent fee)
  const pricingDetails = useMemo(() => {
    if (!selectedPackage) return { monthly: 0, deposit: 0, baseRent: 0, totalRent: 0, discount: 0, finalTotal: 0 };
    const deposit = Number(selectedPackage.depositFee ?? 200000);
    return {
      monthly: 0,
      deposit,
      baseRent: 0,
      discount: 0,
      totalRent: 0,
      finalTotal: deposit,
    };
  }, [selectedPackage]);

  const openPayosForContract = useCallback(async (contract: CustomerRentalContract) => {
    const rentalId = contract.rentalId || contract.id;
    setPayosSession(null);
    setPayosError('');
    setPayingContract(contract);
    if (!rentalId) return;
    setPayosLoading(true);
    try {
      const payRes = await api.post(`/rentals/${encodeURIComponent(String(rentalId))}/payment-requests`, {
        paymentMethod: 'PAYOS',
      });
      const payData = payRes.data?.data || payRes.data || {};
      const qrCode = payData.qrCode || payData.qr_code || payData.payment?.qrCode;
      const checkoutUrl = payData.checkoutUrl || payData.paymentUrl || payData.checkout_url || payData.payment?.checkoutUrl;
      const amount = Number(payData.amount ?? payData.payment?.amount);
      if (!Number.isSafeInteger(amount) || amount <= 0 || (contract.totalPayableAmount != null && amount !== Number(contract.totalPayableAmount))) {
        throw new Error('Số tiền thanh toán chưa khớp tổng tiền thuê và tiền cọc của hợp đồng. Vui lòng kiểm tra lại, chưa thanh toán mã này.');
      }
      setPayosSession({
        qrCode,
        checkoutUrl,
        amount,
      });
      if (!qrCode && !checkoutUrl) {
        setPayosError(payRes.data?.message || 'Backend chưa trả về mã QR hoặc liên kết thanh toán PayOS cho hợp đồng thuê.');
      }
    } catch (payErr: any) {
      setPayosSession(null);
      setPayosError(payErr?.response?.data?.message || payErr?.message || 'Không thể khởi tạo thanh toán PayOS cho hợp đồng thuê.');
    } finally {
      setPayosLoading(false);
    }
  }, [pricingDetails.finalTotal]);

  // Poll contract payment status while PayOS QR modal is open
  useEffect(() => {
    if (!payingContract || ['PAID', 'PENDING_HANDOVER', 'ACTIVE'].includes(String(payingContract.status).toUpperCase())) return;
    const rid = String(payingContract.rentalId || payingContract.id || '');
    if (!rid) return;
    const check = async () => {
      try {
        const list = await rentalsService.getMyRentals();
        const found = list.find(item => String(item.rentalId || item.id) === rid);
        if (found && ['PAID', 'PENDING_HANDOVER', 'ACTIVE'].includes(String(found.status || '').toUpperCase())) {
          setPayingContract(found);
          void fetchData();
          toast.success('Thanh toán thành công! Hệ thống đã xác nhận khoản thanh toán thuê nút.');
        }
      } catch { }
    };
    const timer = window.setInterval(check, 5000);
    return () => window.clearInterval(timer);
  }, [payingContract, fetchData]);

  // Submit rental contract
  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    if (!canSelectRentalStore) {
      toast.error(rentalLocation ? 'Không có cửa hàng đủ điều kiện trong bán kính 5 km. Vui lòng cập nhật vị trí.' : 'Vui lòng chọn địa chỉ có tọa độ hoặc lấy vị trí GPS để tìm cửa hàng trong bán kính 5 km.');
      return;
    }
    if (!selectedPackage) return;

    if (!recipientName.trim()) {
      toast.error('Vui lòng nhập họ tên người nhận, không chỉ nhập khoảng trắng.');
      return;
    }
    if (!isVietnamPhone(recipientPhone)) {
      toast.error('Số điện thoại người nhận không hợp lệ. Ví dụ: 0912345678 hoặc +84912345678.');
      return;
    }

    if (!deliveryAddress.trim()) {
      toast.error('Vui lòng nhập địa chỉ nhận nút bấm.');
      return;
    }
    if (!recipientPhone.trim()) {
      toast.error('Vui lòng nhập số điện thoại người nhận.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await rentalsService.createRentalOrder({
        pickupStoreId: collectingStoreId,
        paymentMethod,
        packageId: selectedPackage.packageId || (selectedPackage as any).id,
        monthsRented,
        deliveryAddress: deliveryAddress.trim(),
        recipientName: recipientName.trim(),
        recipientPhone: recipientPhone.trim(),
        note: note.trim(),
        packageName: selectedPackage.packageName || selectedPackage.name,
        buttonQuantity: selectedPackage.buttonQuantity || 1,
        totalAmount: pricingDetails.finalTotal,
        depositFee: pricingDetails.deposit,
      });

      playSuccessChime();
      try {
        confetti({
          particleCount: 80,
          spread: 70,
          origin: { y: 0.6 },
          colors: ['#0E6BA8', '#10B981', '#38BDF8'],
        });
      } catch (_) { }

      toast.success(paymentMethod === 'CASH_STORE'
        ? 'Đã tạo hợp đồng thuê nút. Vui lòng đến cửa hàng để thanh toán tiền mặt và được hỗ trợ nhận nút.'
        : 'Đăng ký thuê nút thành công! Hợp đồng đã được tạo.');
      setIsCheckoutOpen(false);

      // Only online payment opens a payment dialog after contract creation.
      const rawCreated = res?.data?.rental ?? res?.data ?? (res as any)?.rental ?? res;
      const createdContract = rawCreated && (rawCreated.rentalId || rawCreated.id || rawCreated.rentalCode) ? rawCreated : null;
      void fetchData();
      setActiveTab('MY_RENTALS');

      if (createdContract && paymentMethod === 'PAYOS') {
        void openPayosForContract(createdContract);
      }
    } catch (err: any) {
      toast.error(err.response?.data?.message || err.message || 'Không thể tạo hợp đồng thuê nút.');
      void fetchData();
    } finally {
      setIsSubmitting(false);
    }
  };

  // Confirm payment for pending contract
  const handleConfirmPayment = async (contract: CustomerRentalContract) => {
    setIsProcessingPayment(true);
    try {
      const canonicalRentals = await rentalsService.getMyRentals();
      const current = canonicalRentals.find(item => String(item.rentalId || item.id) === String(contract.rentalId));
      if (!current || !['PAID', 'ACTIVE'].includes(current.status)) {
        toast.info('Hệ thống chưa xác nhận thanh toán hợp đồng. Vui lòng liên hệ hỗ trợ để được hướng dẫn.');
        await fetchData();
        return;
      }
      const paymentResult = { data: current };
      playSuccessChime();
      try {
        confetti({
          particleCount: 70,
          spread: 60,
          origin: { y: 0.6 },
        });
      } catch (_) { }
      toast.success(paymentResult.data?.status === 'ACTIVE' ? 'Thanh toán đã được xác nhận. Hợp đồng đang hoạt động.' : 'Thanh toán đã được xác nhận. Hợp đồng đang chờ kích hoạt.');
      setPayingContract(null);
      await fetchData();
    } catch (err: any) {
      toast.error(err.response?.data?.message || err.message || 'Thanh toán chưa thành công.');
    } finally {
      setIsProcessingPayment(false);
    }
  };

  const handleConfirmCancelRental = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancellingContract || isCancellingRental) return;
    setIsCancellingRental(true);
    const id = cancellingContract.rentalId || cancellingContract.id;
    try {
      const res = await rentalsService.cancelRental(id!, cancelReason || undefined);
      toast.success(
        res?.message ||
        'Đã ghi nhận hủy hợp đồng. Nếu đã thanh toán, vui lòng theo dõi kết quả đối soát và hoàn tiền trong chi tiết hợp đồng.'
      );
      setCancellingContract(null);
      setCancelReason('');
      await fetchData();
    } catch (err: any) {
      toast.error(err?.response?.status === 404
        ? 'Hệ thống chưa hỗ trợ hủy hợp đồng tại chức năng này. Chưa có xác nhận hủy hoặc hoàn tiền; vui lòng liên hệ cửa hàng để được hỗ trợ.'
        : err?.response?.data?.message || err?.message || 'Không thể hủy hợp đồng thuê lúc này.');
    } finally {
      setIsCancellingRental(false);
    }
  };

  const getReturnableButtons = (contract: CustomerRentalContract) => {
    const pendingReturnButtonIds = new Set(
      (Array.isArray(contract.returns) ? contract.returns : [])
        .filter((ret: any) => String(ret?.status || '').toUpperCase() === 'PENDING_RECEIPT')
        .map((ret: any) => String(ret.buttonId || ''))
        .filter(Boolean)
    );
    return Array.isArray(contract.buttons)
      ? contract.buttons.filter((b: any) => {
          const state = String(b?.inventoryState || b?.custodyStatus || '').toUpperCase();
          const btnId = String(b?.buttonId || b?.id || '');
          return state === 'IN_CUSTOMER_CUSTODY' && btnId && !pendingReturnButtonIds.has(btnId);
        })
      : [];
  };

  const openReturnModal = (contract: CustomerRentalContract, preferredButtonId?: string) => {
    const custodyButtons = getReturnableButtons(contract);
    if (!custodyButtons.length) {
      toast.error('Thiết bị chưa được bàn giao cho bạn hoặc đang chờ thu hồi nên chưa thể gửi yêu cầu trả nút.');
      return;
    }
    const defaultBtnId = preferredButtonId && custodyButtons.some((b: any) => String(b.buttonId || b.id) === preferredButtonId)
      ? preferredButtonId
      : String(custodyButtons[0].buttonId || custodyButtons[0].id);
    setReturnModal({
      contract,
      buttons: custodyButtons,
      selectedButtonId: defaultBtnId,
    });
  };

  const handleConfirmRequestReturn = async () => {
    if (!returnModal) return;
    const { contract, selectedButtonId } = returnModal;
    if (!selectedButtonId) {
      toast.error('Vui lòng chọn nút bấm cần trả.');
      return;
    }
    const id = String(contract.rentalId || contract.id);
    setReturningId(id);
    try {
      const res = await rentalsService.requestReturn(id, selectedButtonId);
      toast.success(res?.message || 'Đã gửi yêu cầu trả nút bấm & hoàn cọc!');
      setReturnModal(null);
      setDetailContract(null);
      await fetchData();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err?.message || 'Không thể gửi yêu cầu trả nút lúc này.');
    } finally {
      setReturningId(null);
    }
  };

  // 8.1 Issue Cash Voucher QR at chosen Store
  const handleIssueCashVoucher = async (e: React.FormEvent) => {
    e.preventDefault();
    if (issuingVoucher) return;
    setCashVoucherError('');
    if (!cashVoucherTarget || !(cashVoucherTarget.fulfillmentStoreId || cashVoucherTarget.pickupStoreId || canSelectRentalStore)) {
      toast.error('Vui lòng chọn cửa hàng bạn muốn đến nộp tiền mặt.');
      return;
    }
    const rentalId = String(cashVoucherTarget.rentalId || cashVoucherTarget.id);
    setIssuingVoucher(true);
    try {
      let chargeId = (cashVoucherTarget as any).chargeId || (cashVoucherTarget as any).initialChargeId || (cashVoucherTarget as any).payments?.[0]?.chargeId;
      if (!chargeId) {
        const detail = await rentalsService.getRentalDetail(rentalId).catch(() => null);
        chargeId = detail?.chargeId || detail?.initialChargeId || detail?.payments?.[0]?.chargeId;
      }
      if (!/^[1-9]\d*$/.test(String(chargeId || ''))) {
        throw new Error('Chưa xác định được mã khoản thu của hợp đồng. Vui lòng tải lại hợp đồng hoặc liên hệ hỗ trợ.');
      }
      const res = await rentalsService.issueCashVoucher(rentalId, {
        chargeId: String(chargeId),
        collectingStoreId: String(cashVoucherTarget.fulfillmentStoreId || cashVoucherTarget.pickupStoreId || collectingStoreId),
      });
      setCashVoucherData(res);
      toast.success('Đã ghi nhận lựa chọn thanh toán tiền mặt tại cửa hàng. Vui lòng đến cửa hàng để nộp tiền.');
    } catch (err: any) {
      const message = err?.response?.data?.message || err?.message || 'Không thể xác nhận thanh toán tại cửa hàng. Vui lòng thử lại.';
      setCashVoucherError(Array.isArray(message) ? message.join('. ') : String(message));
      toast.error(Array.isArray(message) ? message.join('. ') : String(message));
    } finally {
      setIssuingVoucher(false);
    }
  };

  // 8.4 Open Rental Detail & Extension Modal
  const handleOpenRentalDetail = async (contract: CustomerRentalContract) => {
    const rentalId = String(contract.rentalId || contract.id);
    setDetailContract(contract);
    setLoadingDetail(true);
    try {
      const fresh = await rentalsService.getRentalDetail(rentalId);
      setDetailContract(fresh);
    } catch {
      // keep summary contract
    } finally {
      setLoadingDetail(false);
    }
  };

  const handleConfirmExtension = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!extendingContract) return;
    const rentalId = String(extendingContract.rentalId || extendingContract.id);
    setSubmittingExtension(true);
    try {
      const res = await rentalsService.extendRental(rentalId, extensionMonths);
      setExtensionResult(res);
      toast.success(res?.message || `Đã tạo yêu cầu gia hạn thêm ${extensionMonths} tháng!`);
      await fetchData();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err?.message || 'Không thể tạo yêu cầu gia hạn hợp đồng.');
    } finally {
      setSubmittingExtension(false);
    }
  };

  if (isLoading && packages.length === 0) {
    return (
      <section role="status" aria-live="polite" aria-busy="true" aria-label="Đang tải gói thuê nút bấm" className="customer-ui customer-rentals min-h-[65vh] px-4 py-12 sm:px-6">
        <div className="mx-auto max-w-6xl">
          <div className="flex min-h-32 flex-col items-center justify-center gap-3 text-[#0E6BA8] dark:text-sky-300">
            <RefreshCw aria-hidden="true" className="h-7 w-7 motion-safe:animate-spin" />
            <p className="text-sm font-medium">Đang tải các gói thuê nút bấm…</p>
          </div>
          <div aria-hidden="true" className="grid gap-6 md:grid-cols-3 motion-safe:animate-pulse">
            {[0, 1, 2].map(index => <div key={`rental-skeleton-${index}`} className="space-y-6 rounded-3xl border border-slate-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-900">
              <div className="h-12 w-12 rounded-2xl bg-slate-100 dark:bg-zinc-800" />
              <div className="h-5 w-2/3 rounded bg-slate-100 dark:bg-zinc-800" />
              <div className="h-9 w-1/2 rounded bg-slate-100 dark:bg-zinc-800" />
              <div className="h-24 rounded-xl bg-slate-100 dark:bg-zinc-800" />
              <div className="h-11 rounded-xl bg-slate-100 dark:bg-zinc-800" />
            </div>)}
          </div>
        </div>
      </section>
    );
  }

  return (
    <div className={`min-h-screen bg-slate-50/60 dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 pb-16 ${user?.role === 'CUSTOMER' ? 'customer-ui customer-rentals' : ''}`}>
      {/* Top Breadcrumb & Page Banner */}
      <div data-page-motion className="rental-header bg-white dark:bg-zinc-900 border-b border-slate-200/80 dark:border-zinc-800">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-8">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-zinc-400 mb-1.5 font-medium">
                <span
                  className="hover:text-[#0E6BA8] cursor-pointer"
                  onClick={() => navigate(user?.role === 'CUSTOMER' ? '/customer/home' : '/store/dashboard')}
                >
                  {user?.role === 'CUSTOMER' ? 'Khách hàng' : 'Cửa hàng'}
                </span>
                <span>/</span>
                <span className="text-slate-800 dark:text-zinc-200 font-semibold">Gói thuê nút bấm IoT</span>
              </div>
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white flex items-center gap-2.5">
                <Cpu className="w-6 h-6 text-[#0E6BA8] dark:text-[#38a5da]" />
                <span>
                  {user?.role === 'CUSTOMER'
                    ? 'Dịch Vụ Thuê Nút Bấm Đặt Hàng Thông Minh'
                    : 'Danh Mục Gói Thuê Nút Bấm IoT'}
                </span>
              </h1>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-zinc-400 mt-1 max-w-2xl leading-relaxed">
                {user?.role === 'CUSTOMER'
                  ? 'Trải nghiệm tiện ích đặt nước, gas & nhu yếu phẩm chỉ bằng 1-chạm. Không cần chi phí mua đứt thiết bị, đổi mới miễn phí trọn đời, hỗ trợ giao và lắp đặt tận nhà.'
                  : 'Bảng cước thuê và thông số các gói nút bấm IoT được phát hành trên hệ thống để khách hàng đăng ký sử dụng.'}
              </p>
            </div>

            {/* Quick Actions */}
            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              {user?.role === 'CUSTOMER' && <button type="button" onClick={() => navigate('/customer/banking')} className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"><CreditCard className="h-3.5 w-3.5" />Ngân hàng nhận hoàn cọc</button>}
              <button
                type="button"
                onClick={handleRefresh}
                disabled={isRefreshing}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-slate-700 dark:text-zinc-200 transition-colors cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
                <span>Làm mới</span>
              </button>
              {user?.role === 'CUSTOMER' ? (
                <button
                  type="button"
                  onClick={() => navigate('/customer/home')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl bg-[#0E6BA8] hover:bg-[#0c598c] text-white transition-colors cursor-pointer shadow-xs"
                >
                  <Smartphone className="w-3.5 h-3.5" />
                  <span>Nút của tôi</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => navigate('/store/devices')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl bg-[#0E6BA8] hover:bg-[#0c598c] text-white transition-colors cursor-pointer shadow-xs"
                >
                  <Smartphone className="w-3.5 h-3.5" />
                  <span>Kho thiết bị</span>
                </button>
              )}
              {['SUPER_ADMIN', 'SYSTEM_ADMIN', 'ADMIN'].includes(user?.role || '') && (
                <button
                  type="button"
                  onClick={() => navigate('/admin/dashboard?section=RENTALS')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white transition-colors cursor-pointer shadow-xs"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Quản lý / Thêm gói thuê</span>
                </button>
              )}
            </div>
          </div>

          {/* Navigation Sub-Tabs */}
          <div className="rental-tabs flex items-center gap-2 mt-6 pt-2 border-t border-slate-100 dark:border-zinc-800/80">
            <button
              type="button"
              onClick={() => setActiveTab('PACKAGES')}
              aria-pressed={activeTab === 'PACKAGES'}
              className={`relative px-4 py-2 text-xs sm:text-sm font-semibold rounded-xl transition-all cursor-pointer flex items-center gap-2 ${activeTab === 'PACKAGES'
                ? 'bg-[#0E6BA8] text-white shadow-xs'
                : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-zinc-800'
                }`}
            >
              <Layers className="w-4 h-4" />
              <span>Gói Thuê Nút Bấm</span>
              <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-white/20 text-white font-mono font-bold">
                {packages.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('MY_RENTALS')}
              aria-pressed={activeTab === 'MY_RENTALS'}
              className={`relative px-4 py-2 text-xs sm:text-sm font-semibold rounded-xl transition-all cursor-pointer flex items-center gap-2 ${activeTab === 'MY_RENTALS'
                ? 'bg-[#0E6BA8] text-white shadow-xs'
                : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-zinc-800'
                }`}
            >
              <Clock3 className="w-4 h-4" />
              <span>Hợp Đồng Của Tôi</span>
              {visibleRentals.length > 0 && (
                <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono font-bold ${activeTab === 'MY_RENTALS' ? 'bg-white/20 text-white' : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                  }`}>
                  {visibleRentals.length}
                </span>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Main Content Area */}
      <div data-page-motion className="rental-content max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
        {/* ========================================================================= */}
        {/* TAB 1: BROWSE PACKAGES & RENT                                            */}
        {/* ========================================================================= */}
        {activeTab === 'PACKAGES' && (
          <motion.div
            key="rental-packages"
            initial={user?.role === 'CUSTOMER' ? { opacity: 0, y: 6 } : false}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            className="rental-package-section space-y-6"
          >
            {/* Feature Perks Highlights */}
            <div className="rental-benefits grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="p-4 rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800 flex items-start gap-3.5 shadow-2xs">
                <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-xs font-bold text-slate-900 dark:text-white">Bảo Hành Đổi Mới 1-1</h4>
                  <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5 leading-relaxed">
                    Hỏng là đổi ngay nút mới không mất phí trong suốt thời gian duy trì hợp đồng thuê.
                  </p>
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800 flex items-start gap-3.5 shadow-2xs">
                <div className="w-10 h-10 rounded-xl bg-sky-50 dark:bg-sky-950/40 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
                  <Truck className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-xs font-bold text-slate-900 dark:text-white">Giao & Cài Đặt Miễn Phí</h4>
                  <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5 leading-relaxed">
                    Giao tận nhà trong 2 giờ, kỹ thuật viên hướng dẫn dán tường và kết nối Wi-Fi gia đình.
                  </p>
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800 flex items-start gap-3.5 shadow-2xs">
                <div className="w-10 h-10 rounded-xl bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                  <Sparkles className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="text-xs font-bold text-slate-900 dark:text-white">Hoàn Cọc 100%</h4>
                  <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5 leading-relaxed">
                    Khi không còn nhu cầu sử dụng, bạn chỉ cần gửi trả nút để nhận lại 100% tiền cọc ban đầu (chuyển hoàn trong 12–24h làm việc sau khi kiểm tra thiết bị).
                  </p>
                </div>
              </div>
            </div>

            {/* Packages Grid */}
            {packagesError ? (
              <div role="alert" className="rounded-3xl border border-amber-200 bg-white p-10 text-center dark:border-amber-900 dark:bg-zinc-900">
                <AlertCircle aria-hidden="true" className="mx-auto mb-3 h-6 w-6 text-amber-600" />
                <p className="text-sm">{packagesError}</p>
                <button type="button" onClick={handleRefresh} disabled={isRefreshing} className="mt-4 rounded-xl bg-[#0E6BA8] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Thử lại</button>
              </div>
            ) : packages.length === 0 ? (
              <div className="py-16 px-6 text-center rounded-3xl bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800 space-y-3">
                <div className="w-12 h-12 rounded-2xl bg-sky-50 dark:bg-sky-950/40 text-[#0E6BA8] dark:text-[#38a5da] mx-auto flex items-center justify-center">
                  <Cpu className="w-6 h-6" />
                </div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Chưa có gói thuê nút bấm nào đang mở
                </h3>
                <p className="text-xs text-slate-500 dark:text-zinc-400 max-w-md mx-auto">
                  Quản trị viên hệ thống sẽ sớm cập nhật các gói thuê thiết bị IoT mới từ trung tâm điều hành. Bạn có thể bấm nút làm mới bên dưới để kiểm tra lại dữ liệu thật.
                </p>
                <button
                  type="button"
                  onClick={handleRefresh}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0E6BA8] text-white text-xs font-semibold hover:bg-[#0c598c] transition-colors cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Kiểm tra lại dữ liệu</span>
                </button>
              </div>
            ) : (
              <div className="rental-packages grid grid-cols-1 md:grid-cols-3 gap-6 items-stretch">
                {packages.map((pkg, idx) => {
                  const monthlyPrice = Number(pkg.monthlyPrice || pkg.monthlyFee || 0);
                  const depositFee = Number(pkg.depositFee || 0);
                  const isHighlight = pkg.buttonQuantity === 2 || idx === 1;

                  return (
                    <motion.div
                      key={pkg.packageId || pkg.packageCode}
                      initial={{ opacity: 0, y: user?.role === 'CUSTOMER' ? 6 : 15 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={user?.role === 'CUSTOMER'
                        ? { duration: 0.24, delay: Math.min(idx * 0.03, 0.12), ease: [0.22, 1, 0.36, 1] }
                        : { delay: idx * 0.1 }}
                      className={`rental-package relative rounded-3xl p-6 flex flex-col justify-between transition-all bg-white dark:bg-zinc-900 border shadow-sm ${isHighlight
                        ? 'border-[#0E6BA8] ring-2 ring-[#0E6BA8]/20 dark:ring-[#38a5da]/20 shadow-md scale-[1.02]'
                        : 'border-slate-200 dark:border-zinc-800 hover:border-slate-300 dark:hover:border-zinc-700'
                        }`}
                    >
                      {/* Highlight Badge */}
                      {isHighlight && (
                        <div className="rental-recommendation absolute -top-3 left-1/2 -translate-x-1/2 px-3 py-1 rounded-full bg-gradient-to-r from-[#0E6BA8] to-sky-600 text-white text-[10px] font-bold tracking-wider uppercase shadow-xs flex items-center gap-1">
                          <Sparkles className="w-3 h-3" />
                          <span>Khuyên Dùng Cho Gia Đình</span>
                        </div>
                      )}

                      <div>
                        {/* Header */}
                        <div className="flex items-center justify-between gap-2 mb-3">
                          <div className="w-10 h-10 rounded-2xl bg-slate-100 dark:bg-zinc-800 text-[#0E6BA8] dark:text-[#38a5da] flex items-center justify-center font-bold font-mono">
                            {pkg.buttonQuantity}x
                          </div>
                          <span className="text-[11px] font-mono text-slate-400 dark:text-zinc-500 font-semibold">
                            {pkg.packageCode}
                          </span>
                        </div>

                        <h3 className="text-base font-bold text-slate-900 dark:text-white">
                          {pkg.packageName || pkg.name}
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-zinc-400 mt-1 min-h-[36px] line-clamp-2 leading-relaxed">
                          {pkg.description}
                        </p>

                        {/* Pricing (Deposit-Only) */}
                        <div className="rental-pricing my-5 p-4 rounded-2xl bg-slate-50 dark:bg-zinc-800/60 border border-slate-100 dark:border-zinc-800 space-y-1.5">
                          <div className="flex items-baseline gap-1.5">
                            <span className="text-2xl font-extrabold text-[#0E6BA8] dark:text-[#38a5da] tracking-tight">
                              {depositFee > 0 ? depositFee.toLocaleString('vi-VN') : '0'}
                            </span>
                            <span className="text-xs font-semibold text-slate-500 dark:text-zinc-400">
                              ₫ tiền cọc ({pkg.buttonQuantity || 1} nút)
                            </span>
                          </div>
                          <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-zinc-400 pt-1 border-t border-slate-200/60 dark:border-zinc-700/60">
                            <span>Phí thuê hằng tháng:</span>
                            <strong className="text-emerald-600 dark:text-emerald-400">Miễn phí (hoàn cọc khi trả nút)</strong>
                          </div>
                        </div>

                        {/* Perks list */}
                        <div className="space-y-2.5 mb-6">
                          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-zinc-500 font-mono">
                            QUYỀN LỢI GÓI THUÊ:
                          </p>
                          {(pkg.features || [
                            `${pkg.buttonQuantity} nút bấm thông minh Pearl White`,
                            'Đổi mới 1-1 miễn phí trọn đời hợp đồng',
                            'Giao hàng & hướng dẫn cài đặt tận nhà',
                            'Tự động tích hợp đại lý nước/gas gần nhất',
                          ]).map((f, fIdx) => (
                            <div key={fIdx} className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-zinc-300">
                              <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                              <span>{f}</span>
                            </div>
                          ))}
                        </div>
                      </div>

                      {/* Rent CTA */}
                      <button
                        type="button"
                        onClick={() => handleOpenCheckout(pkg)}
                        className={`w-full py-3 px-4 rounded-2xl font-semibold text-xs sm:text-sm transition-all flex items-center justify-center gap-2 cursor-pointer ${isHighlight
                          ? 'bg-[#0E6BA8] hover:bg-[#0c598c] text-white shadow-sm hover:scale-[0.99]'
                          : 'bg-slate-900 hover:bg-slate-800 text-white dark:bg-white dark:hover:bg-slate-100 dark:text-slate-900'
                          }`}
                      >
                        <Zap className="w-4 h-4" />
                        <span>Đăng Ký Thuê Gói Này</span>
                        <ArrowRight className="w-4 h-4" />
                      </button>
                    </motion.div>
                  );
                })}
              </div>
            )}
          </motion.div>
        )}

        {/* ========================================================================= */}
        {/* TAB 2: MY RENTALS CONTRACTS                                              */}
        {/* ========================================================================= */}
        {activeTab === 'MY_RENTALS' && (
          <motion.div
            key="rental-contracts"
            initial={user?.role === 'CUSTOMER' ? { opacity: 0, y: 6 } : false}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            className="space-y-4"
          >
            {hiddenRentalIds.length > 0 && <div className="mb-3 flex justify-end"><button type="button" className="text-xs font-semibold text-[#0E6BA8] underline" onClick={() => {
              try { localStorage.removeItem(hiddenRentalsKey); setHiddenRentalsRevision(value => value + 1); }
              catch { toast.error('Không thể khôi phục danh sách trên trình duyệt này.'); }
            }}>Hiện lại hợp đồng đã ẩn</button></div>}
            {isRentalsLoading ? (
              <div className="p-12 text-center text-slate-500 dark:text-zinc-400 space-y-2">
                <RefreshCw className="w-6 h-6 animate-spin mx-auto text-[#0E6BA8]" />
                <p className="text-xs font-medium">Đang tải danh sách hợp đồng thuê nút...</p>
              </div>
            ) : rentalsError ? (
              <div role="alert" className="rounded-3xl border border-amber-200 bg-white p-10 text-center dark:border-amber-900 dark:bg-zinc-900">
                <AlertCircle aria-hidden="true" className="mx-auto mb-3 h-6 w-6 text-amber-600" />
                <h3 className="font-semibold">Chưa tải được hợp đồng thuê</h3>
                <p className="mx-auto mt-2 max-w-xl text-sm text-slate-500 dark:text-zinc-400">{rentalsError}</p>
                <button type="button" onClick={handleRefresh} disabled={isRefreshing} className="mt-4 rounded-xl bg-[#0E6BA8] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Thử lại</button>
              </div>
            ) : visibleRentals.length === 0 ? (
              <div className="p-12 text-center bg-white dark:bg-zinc-900 rounded-3xl border border-slate-200 dark:border-zinc-800 space-y-4">
                <div className="w-16 h-16 rounded-3xl bg-slate-100 dark:bg-zinc-800 text-slate-400 dark:text-zinc-500 flex items-center justify-center mx-auto">
                  <Cpu className="w-8 h-8" />
                </div>
                <div className="space-y-1">
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    Bạn chưa có hợp đồng thuê nút bấm nào
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-zinc-400 max-w-md mx-auto">
                    Đăng ký gói thuê nút bấm thông minh chỉ từ 30.000 đ/tháng để trải nghiệm tự động hóa mua sắm 1-chạm cho cả gia đình.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('PACKAGES')}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-2xl bg-[#0E6BA8] hover:bg-[#0c598c] text-white text-xs font-semibold cursor-pointer shadow-xs"
                >
                  <Layers className="w-4 h-4" />
                  <span>Xem Các Gói Thuê Nút</span>
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {visibleRentals.map((contract) => {
                  const statusUpper = String(contract.status || '').toUpperCase();
                  const isPending = statusUpper === 'PENDING_PAYMENT';
                  const isPendingHandover = statusUpper === 'PENDING_HANDOVER' || statusUpper === 'PAID_PENDING_HANDOVER';
                  const isActive = statusUpper === 'ACTIVE';
                  const isPaid = statusUpper === 'PAID';
                  const isCancelled = statusUpper === 'CANCELLED';
                  const isReturnRequested = statusUpper === 'RETURN_REQUESTED';
                  const isReturned = statusUpper === 'RETURNED' || statusUpper === 'COMPLETED';
                  const isExpired = statusUpper === 'EXPIRED' || statusUpper === 'OVERDUE';
                  const canCancelBeforeHandover = isPending || isPendingHandover || isPaid;
                  const returnableButtons = getReturnableButtons(contract);
                  const hasCustodyButtons =
                    !isPending &&
                    !isPendingHandover &&
                    !isCancelled &&
                    returnableButtons.length > 0;

                  const statusLabel = isActive
                    ? 'ĐANG HOẠT ĐỘNG'
                    : isPending
                      ? 'CHỜ THANH TOÁN'
                      : isPendingHandover || isPaid
                        ? 'ĐÃ THANH TOÁN · CHỜ NHẬN NÚT'
                        : isReturnRequested
                          ? 'CHỜ THU HỒI NÚT'
                          : isReturned
                            ? 'ĐÃ TRẢ NÚT'
                            : isCancelled
                              ? 'Đã hủy'
                              : isExpired
                                ? 'Hết hạn'
                                : contract.status;

                  const badgeClass = isActive
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
                    : isPending
                      ? 'bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800 animate-pulse'
                      : isPendingHandover
                        ? 'bg-sky-50 text-sky-700 border border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800'
                        : isReturnRequested
                          ? 'bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800'
                          : isReturned
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800'
                            : isPaid
                              ? 'bg-blue-50 text-blue-700 border border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800'
                              : isCancelled
                                ? 'bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800'
                                : 'bg-slate-100 text-slate-600 border border-slate-200 dark:bg-zinc-800 dark:text-zinc-400';

                  return (
                    <div
                      key={contract.rentalId || contract.rentalCode}
                      className="p-5 sm:p-6 rounded-3xl bg-white dark:bg-zinc-900 border border-slate-200/80 dark:border-zinc-800 space-y-4 shadow-2xs hover:shadow-xs transition-shadow"
                    >
                      {/* Contract Header */}
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold text-xs text-slate-900 dark:text-white">
                              #{contract.rentalCode}
                            </span>
                            <span className="text-slate-300 dark:text-zinc-600">•</span>
                            <span className="text-[11px] text-slate-500 dark:text-zinc-400">
                              Chỉ thu cọc
                            </span>
                          </div>
                          <h4 className="text-sm font-bold text-slate-800 dark:text-zinc-100 mt-1">
                            {contract.package?.packageName || contract.package?.name || 'Gói Thuê Nút IoT'}
                          </h4>
                        </div>

                        {/* Status Badge */}
                        <span className={`text-[10px] font-bold px-2.5 py-1 rounded-full uppercase tracking-wider ${badgeClass}`}>
                          {statusLabel}
                        </span>
                      </div>

                      {/* Detail fields */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs p-3.5 rounded-2xl bg-slate-50 dark:bg-zinc-800/50 border border-slate-100 dark:border-zinc-800">
                        <div>
                          <span className="text-[11px] text-slate-400 dark:text-zinc-500 block">Ngày bắt đầu</span>
                          <span className="font-semibold text-slate-800 dark:text-zinc-200 text-xs">
                            {contract.startDate ? new Date(contract.startDate).toLocaleDateString('vi-VN') : '—'} (Không giới hạn tháng)
                          </span>
                        </div>
                        <div>
                          <span className="text-[11px] text-slate-400 dark:text-zinc-500 block">Tiền cọc thiết bị</span>
                          <span className="font-bold text-[#0E6BA8] dark:text-[#38a5da] text-xs">
                            {Number(contract.depositAmount ?? contract.totalPayableAmount ?? 0).toLocaleString('vi-VN')} ₫
                          </span>
                        </div>
                      </div>

                      {isCancelled && Array.isArray((contract as any).refunds) && (contract as any).refunds.length > 0 && (
                        <div className="space-y-2 rounded-xl border border-sky-200 bg-sky-50 p-3 text-xs dark:border-sky-900 dark:bg-sky-950/30">
                          <p className="font-semibold">Tiến độ hoàn tiền hợp đồng đã hủy</p>
                          {(contract as any).refunds.map((refund: any) => <div key={refund.refundId || refund.refundCode} className="flex flex-wrap justify-between gap-2">
                            <span>{refund.refundCode || 'Khoản hoàn'} · {Number(refund.amount || 0).toLocaleString('vi-VN')} ₫</span>
                            <strong>{({ PENDING_APPROVAL: 'Chờ duyệt', APPROVED: 'Đã duyệt, chờ chi', PENDING_PAYOUT: 'Chờ chi trả', PROCESSING: 'Đang xử lý', PENDING_RECONCILIATION: 'Chờ đối soát', REFUNDED: 'Đã hoàn tiền', COMPLETED: 'Đã hoàn tiền', FAILED: 'Hoàn tiền chưa thành công', REJECTED: 'Yêu cầu bị từ chối' } as Record<string, string>)[refund.status] || 'Đang cập nhật'}</strong>
                          </div>)}
                          <button type="button" onClick={() => void fetchData()} className="font-semibold text-[#0E6BA8] underline">Kiểm tra tiến độ hoàn tiền</button>
                        </div>
                      )}
                      {!isCancelled && (
                        <ReturnInspectionSummaryList contract={contract} onRefresh={() => void fetchData()} />
                      )}
                      {contract.pickupStore && <div className="rounded-xl border border-slate-100 p-3 text-xs dark:border-zinc-800">
                        <p className="font-semibold">Cửa hàng nhận nút: {contract.pickupStore.name}</p>
                        {contract.pickupStore.address && <p className="mt-1">{contract.pickupStore.address}</p>}
                        {contract.pickupStore.phone && <a href={`tel:${contract.pickupStore.phone}`} className="mt-1 inline-block font-semibold text-[#0E6BA8]">{contract.pickupStore.phone}</a>}
                        <p className="mt-1 text-slate-500">{contract.paymentMethod === 'CASH_STORE' ? 'Thanh toán tiền mặt tại quầy' : 'Thanh toán chuyển khoản'}</p>
                      </div>}
                      {isPendingHandover && (
                        <div className="p-3 rounded-2xl bg-sky-50/80 dark:bg-sky-950/30 border border-sky-200/80 dark:border-sky-900 text-[11px] text-sky-900 dark:text-sky-200 space-y-1">
                          <p className="font-semibold">Hợp đồng đã thanh toán, đang chờ bàn giao nút từ cửa hàng.</p>
                          <p>
                            Nếu cần hủy trước khi nhận nút, hãy gửi yêu cầu để hệ thống đối soát khoản hoàn. Kiểm tra thông tin tại mục{' '}
                            <button
                              type="button"
                              onClick={() => navigate('/customer/banking')}
                              className="font-semibold underline hover:text-[#0E6BA8]"
                            >
                              Tài khoản ngân hàng
                            </button>{' '}
                            để hệ thống chi tiền tự động.
                          </p>
                        </div>
                      )}

                      {/* Assigned Devices (if any) */}
                      {contract.buttons && contract.buttons.length > 0 && (
                        <div className="space-y-1.5 pt-1">
                          <p className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400">
                            Nút bấm đã cấp phát ({contract.buttons.length}):
                          </p>
                          <div className="flex flex-wrap gap-1.5">
                            {contract.buttons.map((btn: any) => (
                              <span
                                key={btn.buttonId || btn.deviceId}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-slate-100 dark:bg-zinc-800 font-mono text-[11px] font-semibold text-slate-700 dark:text-zinc-300"
                              >
                                <Smartphone className="w-3 h-3 text-[#0E6BA8]" />
                                <span>{btn.deviceId || btn.code || `BTN-${btn.buttonId}`}</span>
                              </span>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Action buttons */}
                      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 dark:border-zinc-800/80">
                        {isPending && (
                          <button
                            type="button"
                            onClick={() => {
                              setCashVoucherTarget(contract);
                              setCashVoucherData(null);
                            }}
                            className="flex-1 min-w-[160px] py-2 px-3 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-300 font-semibold text-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <Banknote className="w-3.5 h-3.5" />
                            <span>Nộp tiền mặt tại quầy ({Number(contract.totalPayableAmount ?? contract.totalRentAmount ?? 0).toLocaleString('vi-VN')} ₫)</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => void handleOpenRentalDetail(contract)}
                          className="py-2 px-3 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800 font-semibold text-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Layers className="w-3.5 h-3.5" />
                          <span>Chi tiết nút & hạn</span>
                        </button>
                        {statusUpper === 'CANCELLED' && <button type="button" onClick={() => hideCancelledRental(contract)} title="Ẩn hợp đồng đã hủy" aria-label={`Ẩn hợp đồng đã hủy ${contract.rentalCode || contract.rentalId || contract.id}`} className="ml-auto flex items-center justify-center rounded-xl border border-rose-200 px-3 py-2 text-rose-600 hover:bg-rose-50 dark:border-rose-900 dark:hover:bg-rose-950/30"><Trash2 className="h-4 w-4" /></button>}

                        {isPending && (
                          <button
                            type="button"
                            onClick={() => void openPayosForContract(contract)}
                            className="py-2 px-3 rounded-xl bg-[#0E6BA8] hover:bg-[#0c598c] text-white font-semibold text-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <QrCode className="w-3.5 h-3.5" />
                            <span>Thanh toán lại (PayOS / QR)</span>
                          </button>
                        )}

                        {(canCancelBeforeHandover || isActive || isExpired) && (
                          <button
                            type="button"
                            onClick={() => {
                              setCancellingContract(contract);
                              setCancelReason('');
                            }}
                            className="flex-1 min-w-[160px] py-2 px-3 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-300 font-semibold text-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                            <span>
                              {isPending
                                ? 'Hủy đăng ký'
                                : (isActive || isExpired)
                                  ? 'Hủy hợp đồng & trả nút'
                                  : 'Yêu cầu hủy & hoàn tiền'}
                            </span>
                          </button>
                        )}

                        {isActive && (
                          <button
                            type="button"
                            onClick={() => navigate('/customer/home')}
                            className="flex-1 min-w-[140px] py-2 px-3 rounded-xl bg-[#0E6BA8] hover:bg-[#0c598c] text-white font-semibold text-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer shadow-xs"
                          >
                            <Smartphone className="w-3.5 h-3.5" />
                            <span>Xem Nút Tại Trang Chủ</span>
                          </button>
                        )}

                        {hasCustodyButtons && (
                          <button
                            type="button"
                            disabled={returningId === String(contract.rentalId || contract.id)}
                            onClick={() => openReturnModal(contract)}
                            className="py-2 px-3 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-800 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-300 font-semibold text-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                          >
                            <RefreshCw className={`w-3.5 h-3.5 ${returningId === String(contract.rentalId || contract.id) ? 'animate-spin' : ''}`} />
                            <span>Yêu cầu trả nút</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </motion.div>
        )}
      </div>

      {/* ========================================================================= */}
      {/* CHECKOUT MODAL: ĐĂNG KÝ GÓI THUÊ                                         */}
      {/* ========================================================================= */}
      <AnimatePresence>
        {isCheckoutOpen && selectedPackage && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-2 sm:p-4 overscroll-contain responsive-modal">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsCheckoutOpen(false)}
              className="fixed inset-0 bg-slate-950/60 dark:bg-black/75 backdrop-blur-md cursor-pointer"
            />

            <motion.div
              initial={{ opacity: 0, scale: 0.94, y: 16 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 12 }}
              className="relative z-10 flex w-full max-w-6xl max-h-[calc(100dvh-1rem)] flex-col overflow-hidden bg-white dark:bg-zinc-900 rounded-3xl border border-slate-200 dark:border-zinc-800 shadow-2xl p-4 sm:p-5"
            >
              {/* Header */}
              <div className="flex shrink-0 items-center justify-between border-b border-slate-100 dark:border-zinc-800 pb-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-[#0E6BA8]/10 text-[#0E6BA8] flex items-center justify-center font-bold">
                    <Cpu className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                      Đăng Ký Thuê Nút Bấm IoT
                    </h3>
                    <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                      {selectedPackage.packageName || selectedPackage.name}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsCheckoutOpen(false)}
                  className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 text-slate-500 dark:text-zinc-400 flex items-center justify-center transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Form */}
              <form onSubmit={handleSubmitOrder} className="flex min-h-0 flex-1 flex-col overflow-hidden">
                <div className="grid min-h-0 flex-1 items-start gap-4 overflow-y-auto overscroll-contain py-3 pr-1 lg:grid-cols-2 lg:gap-x-6">
                  {/* 1. Thông tin nhận hàng */}
                  <div className="min-w-0 space-y-3 pt-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 dark:text-zinc-500 font-mono">
                        ĐỊA CHỈ ĐẶT NÚT BẤM:
                      </p>
                      <button
                        type="button"
                        onClick={handleDetectGps}
                        disabled={gpsLoading}
                        className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 text-[11px] font-semibold text-[#0E6BA8] hover:bg-sky-100 disabled:opacity-50 dark:border-sky-900 dark:bg-sky-950/30 dark:text-sky-300 cursor-pointer"
                      >
                        <MapPin className="w-3 h-3" />
                        <span>{gpsLoading ? 'Đang lấy GPS…' : rentalLocation ? 'Cập nhật GPS' : 'Lấy vị trí GPS'}</span>
                      </button>
                    </div>

                    {savedAddresses.length > 0 && (
                      <div>
                        <label className="block text-[11px] font-medium text-slate-700 dark:text-zinc-300 mb-1">
                          Chọn nhanh địa chỉ đã lưu
                        </label>
                        <select name="customerrentalspage-select-1"
                          value={selectedSavedAddressId}
                          onChange={(e) => {
                            const id = e.target.value;
                            setSelectedSavedAddressId(id);
                            const found = savedAddresses.find((a: any) => String(a.id || a.addressId || a.customerAddressId) === id);
                            if (found) applySavedAddress(found);
                          }}
                          className="w-full px-3 py-2 text-xs rounded-xl bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 text-slate-900 dark:text-white outline-none focus:border-[#0E6BA8]"
                        >
                          {savedAddresses.map((addr: any) => {
                            const id = String(addr.id || addr.addressId || addr.customerAddressId || '');
                            const label = addr.label || addr.title || addr.addressDetail || addr.fullAddress || [addr.streetAddress || addr.addressLine, addr.ward, addr.district].filter(Boolean).join(', ');
                            return <option key={id} value={id}>{label}{(addr.isDefault || addr.is_default) ? ' (Mặc định)' : ''}</option>;
                          })}
                        </select>
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-medium text-slate-700 dark:text-zinc-300 mb-1">
                          Họ và tên người nhận *
                        </label>
                        <input name="customerrentalspage-vd-nguyen-van-a-2"
                          type="text"
                          required
                          value={recipientName}
                          onChange={(e) => setRecipientName(e.target.value)}
                          placeholder="VD: Nguyễn Văn A"
                          className="w-full px-3 py-2 text-xs rounded-xl bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 text-slate-900 dark:text-white outline-none focus:border-[#0E6BA8]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-slate-700 dark:text-zinc-300 mb-1">
                          Số điện thoại *
                        </label>
                        <input name="customerrentalspage-vd-0901234567-3"
                          type="tel"
                          required
                          value={recipientPhone}
                          onChange={(e) => setRecipientPhone(e.target.value)}
                          placeholder="VD: 0901234567"
                          className="w-full px-3 py-2 text-xs rounded-xl bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 text-slate-900 dark:text-white outline-none focus:border-[#0E6BA8]" inputMode="tel"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-slate-700 dark:text-zinc-300 mb-1">
                        Địa chỉ nhận nút tận nhà *
                      </label>
                      <input name="customerrentalspage-so-nha-ten-duong-phuong-xa-q-4"
                        type="text"
                        required
                        value={deliveryAddress}
                        onChange={(e) => { setDeliveryAddress(e.target.value); setRentalLocation(null); }}
                        placeholder="Số nhà, tên đường, phường/xã, quận/huyện..."
                        className="w-full px-3 py-2 text-xs rounded-xl bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 text-slate-900 dark:text-white outline-none focus:border-[#0E6BA8]"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-slate-700 dark:text-zinc-300 mb-1">
                        Ghi chú thêm (Tùy chọn)
                      </label>
                      <input name="customerrentalspage-vd-giao-gio-hanh-chinh-goi-t-5"
                        type="text"
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        placeholder="VD: Giao giờ hành chính, gọi trước khi đến..."
                        className="w-full px-3 py-2 text-xs rounded-xl bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 text-slate-900 dark:text-white outline-none focus:border-[#0E6BA8]"
                      />
                    </div>
                  </div>

                  {/* 3. Phương thức thanh toán */}
                  <div className="min-w-0 space-y-4 lg:border-l lg:border-slate-100 lg:pl-6 dark:lg:border-zinc-800">
                    <div className="space-y-2 pt-1">
                      <p className="text-xs font-semibold text-slate-700 dark:text-zinc-200">
                        Hình thức thanh toán
                      </p>
                      <div role="group" aria-label="Chọn hình thức thanh toán thuê nút" className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <button
                          type="button"
                          onClick={() => setPaymentMethod('PAYOS')}
                          aria-pressed={paymentMethod === 'PAYOS'}
                          className={`relative flex h-full items-start gap-3 rounded-xl border p-4 text-left transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#287DA8] focus-visible:ring-offset-2 ${paymentMethod === 'PAYOS'
                            ? 'border-[#287DA8] bg-[#EAF4F9] dark:border-sky-400 dark:bg-sky-950/40'
                            : 'border-slate-200 bg-white hover:border-[#287DA8]/50 hover:bg-slate-50 dark:border-zinc-700 dark:bg-zinc-900 dark:hover:bg-zinc-800'
                            }`}
                        >
                          <QrCode className="mt-0.5 h-5 w-5 shrink-0 text-[#287DA8] dark:text-sky-300" />
                          <div className="min-w-0 flex-1">
                            <span className="block pr-5 text-sm font-semibold leading-5 text-slate-900 dark:text-white">Thanh toán trước</span>
                            <span className="mt-1.5 block text-xs font-normal leading-5 text-slate-600 dark:text-zinc-300">Quét mã PayOS để trả tiền thuê và tiền cọc, sau đó đến cửa hàng nhận nút.</span>
                          </div>
                          {paymentMethod === 'PAYOS' && <CheckCircle2 aria-hidden="true" className="absolute right-3 top-4 h-4 w-4 text-[#287DA8] dark:text-sky-300" />}
                        </button>

                        <button
                          type="button"
                          onClick={() => setPaymentMethod('CASH_STORE')}
                          aria-pressed={paymentMethod === 'CASH_STORE'}
                          className={`relative flex h-full items-start gap-3 rounded-xl border p-4 text-left transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#287DA8] focus-visible:ring-offset-2 ${paymentMethod === 'CASH_STORE'
                            ? 'border-[#287DA8] bg-[#EAF4F9] dark:border-sky-400 dark:bg-sky-950/40'
                            : 'border-slate-200 bg-white hover:border-[#287DA8]/50 hover:bg-slate-50 dark:border-zinc-700 dark:bg-zinc-900 dark:hover:bg-zinc-800'
                            }`}
                        >
                          <Banknote className="mt-0.5 h-5 w-5 shrink-0 text-[#287DA8] dark:text-sky-300" />
                          <div className="min-w-0 flex-1">
                            <span className="block pr-5 text-sm font-semibold leading-5 text-slate-900 dark:text-white">Thanh toán tại cửa hàng</span>
                            <span className="mt-1.5 block text-xs font-normal leading-5 text-slate-600 dark:text-zinc-300">Đăng ký trên web, đến cửa hàng trả tiền mặt và nhận nút từ nhân viên.</span>
                          </div>
                          {paymentMethod === 'CASH_STORE' && <CheckCircle2 aria-hidden="true" className="absolute right-3 top-4 h-4 w-4 text-[#287DA8] dark:text-sky-300" />}
                        </button>
                      </div>
                      <p role="status" className="text-xs leading-5 text-slate-500">Chỉ nhận nút tại cửa hàng trong bán kính 5 km. {!rentalLocation ? 'Vui lòng chọn địa chỉ có tọa độ hoặc bấm lấy vị trí GPS.' : !eligibleRentalStores.length ? 'Chưa tìm thấy cửa hàng phù hợp gần vị trí đã chọn.' : 'Đã chọn sẵn cửa hàng gần nhất; bạn có thể chọn cửa hàng khác trong phạm vi này.'}</p>
                      {eligibleRentalStores.length > 0 && (
                        <div className="pt-1 space-y-1.5">
                          <label className="block text-xs font-medium text-slate-700 dark:text-zinc-300">
                            {paymentMethod === 'PAYOS' ? 'Chọn cửa hàng đến nhận nút *' : 'Chọn cửa hàng đến đăng ký & thanh toán *'}
                          </label>
                          <select name="customerrentalspage-select-6"
                            value={collectingStoreId}
                            onChange={(e) => setCollectingStoreId(e.target.value)}
                            className="w-full rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800 px-3 py-2 text-xs text-slate-900 dark:text-zinc-100 outline-none focus:border-[#0E6BA8]"
                          >
                            {eligibleRentalStores.map((st: any, idx: number) => {
                              const sid = String(st.storeId || st.id);
                              const distText = st.distanceKm != null
                                ? ` — Cách ${st.distanceKm.toLocaleString('vi-VN', { maximumFractionDigits: 1 })} km${idx === 0 ? ' (Gần nhất)' : ''}`
                                : '';
                              return (
                                <option key={sid} value={sid}>
                                  {(st.name || st.storeName || `Cửa hàng #${sid}`) + distText}
                                </option>
                              );
                            })}
                          </select>
                          {(() => {
                            const chosenStore = sortedStoresWithDistance.find((st: any) => String(st.storeId || st.id) === String(collectingStoreId));
                            if (!chosenStore) return null;
                            return (
                              <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-zinc-400">
                                {chosenStore.distanceKm != null ? (
                                  <span className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-medium ${chosenStore.distanceKm <= 5 ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-300' : 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-300'}`}>
                                    <MapPin className="w-3 h-3" />
                                    Cách vị trí của bạn {chosenStore.distanceKm.toLocaleString('vi-VN', { maximumFractionDigits: 1 })} km
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 text-slate-400">
                                    <MapPin className="w-3 h-3" />
                                    Bấm “Lấy vị trí GPS” ở trên để xem khoảng cách gần / xa
                                  </span>
                                )}
                                {chosenStore.address && <span className="break-words">· {chosenStore.address}</span>}
                              </div>
                            );
                          })()}
                        </div>
                      )}
                    </div>

                    {/* 4. Tóm tắt chi phí thanh toán */}
                    <div className="p-4 rounded-2xl bg-slate-50 dark:bg-zinc-800/70 border border-slate-200 dark:border-zinc-700/80 space-y-2 text-xs">
                      {pricingDetails.baseRent > 0 && (
                        <div className="flex items-center justify-between text-slate-600 dark:text-zinc-400">
                          <span>Tiền thuê gói kỳ đầu (RENT):</span>
                          <span>{pricingDetails.baseRent.toLocaleString('vi-VN')} ₫</span>
                        </div>
                      )}
                      <div className="flex items-center justify-between text-slate-600 dark:text-zinc-400">
                        <span>Tiền cọc thiết bị (DEPOSIT — hoàn lại khi trả nút):</span>
                        <span>{pricingDetails.deposit.toLocaleString('vi-VN')} ₫</span>
                      </div>
                      <div className="flex items-center justify-between pt-2 border-t border-slate-200 dark:border-zinc-700 font-bold text-sm text-slate-900 dark:text-white">
                        <span>Tổng thanh toán 1 lần:</span>
                        <span className="text-[#0E6BA8] dark:text-[#38a5da] text-base">
                          {pricingDetails.finalTotal.toLocaleString('vi-VN')} ₫
                        </span>
                      </div>
                      <p className="pt-1 text-[11px] leading-relaxed text-slate-500 dark:text-zinc-400">
                        Không thu phí thuê hằng tháng. Tiền cọc sẽ được hoàn lại đầy đủ khi bạn trả nút nguyên vẹn.
                      </p>
                    </div>

                    {/* Submit button */}
                  </div>
                  <button
                    type="submit"
                    disabled={isSubmitting || !canSelectRentalStore || gpsLoading}
                    className="w-full shrink-0 py-3 px-6 rounded-2xl border-t border-slate-100 bg-[#0E6BA8] hover:bg-[#0c598c] disabled:opacity-50 text-white font-semibold text-xs sm:text-sm shadow-sm transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-[0.99] lg:col-span-2"
                  >
                    {isSubmitting ? (
                      <>
                        <RefreshCw className="w-4 h-4 animate-spin" />
                        <span>Đang tạo hợp đồng thuê nút...</span>
                      </>
                    ) : (
                      <>
                        <span>Xác Nhận Đăng Ký Thuê Nút</span>
                        <ArrowRight className="w-4 h-4" />
                      </>
                    )}
                  </button>
                </div>

              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ========================================================================= */}
      {/* INSTANT PAYMENT MODAL: THANH TOÁN QR PAYOS / VIETQR                       */}
      {/* ========================================================================= */}
      <AnimatePresence>
        {payingContract && (
          <div className="fixed inset-0 z-[110] flex items-center justify-center p-3 sm:p-4 overscroll-contain responsive-modal overflow-y-auto">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setPayingContract(null)}
              className="fixed inset-0 bg-slate-950/60 dark:bg-black/75 backdrop-blur-md cursor-pointer"
            />

            <motion.div
              initial={{ opacity: 0, scale: 0.94, y: 16 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 12 }}
              role="dialog"
              aria-modal="true"
              aria-label="Thanh toán chuyển khoản hợp đồng thuê nút"
              className="relative z-10 w-full max-w-3xl max-h-[calc(100dvh-2rem)] overflow-y-auto bg-white dark:bg-zinc-900 rounded-2xl border border-slate-200 dark:border-zinc-700 shadow-2xl p-5 space-y-4 text-left"
            >
              <div className="flex items-center justify-between border-b border-slate-100 dark:border-zinc-800 pb-3">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <CreditCard className="w-4 h-4 text-[#0E6BA8]" />
                  <span className="break-words">Thanh toán chuyển khoản<span className="mt-1 block text-xs font-normal text-slate-500">Hợp đồng #{payingContract.rentalCode}</span></span>
                </h3>
                <button
                  type="button"
                  onClick={() => setPayingContract(null)}
                  className="w-7 h-7 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-zinc-800 text-slate-500 flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Rental payment availability */}
              <div className="grid items-center gap-5 rounded-xl border border-[#287DA8]/20 bg-[#EAF4F9]/60 p-4 dark:border-sky-900 dark:bg-sky-950/20 sm:grid-cols-2">
                {payosLoading ? (
                  <div className="flex flex-col items-center justify-center py-6 gap-2 text-xs text-slate-500">
                    <RefreshCw className="w-5 h-5 animate-spin text-[#0E6BA8]" />
                    <span>Đang tạo mã QR PayOS…</span>
                  </div>
                ) : payosSession?.qrCode ? (
                  <div className="mx-auto flex flex-col items-center justify-center rounded-xl border border-dashed border-[#287DA8]/40 bg-white p-3">
                    <QRCodeSVG value={payosSession.qrCode} size={200} />
                    <p className="mt-3 max-w-[220px] text-center text-xs leading-5 text-slate-600">Mở ứng dụng ngân hàng hoặc ví để quét mã thanh toán</p>
                  </div>
                ) : payosSession?.checkoutUrl ? (
                  <p className="text-xs text-slate-600 dark:text-zinc-300">Nhấn nút bên dưới để mở cổng thanh toán PayOS.</p>
                ) : (
                  <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm leading-relaxed text-amber-900 dark:border-amber-900 dark:bg-amber-950/25 dark:text-amber-200">{payosError || 'Thanh toán trực tuyến cho hợp đồng thuê chưa sẵn sàng. Vui lòng liên hệ hỗ trợ để nhận hướng dẫn; trạng thái chỉ thay đổi khi hệ thống xác nhận.'}</p>
                )}
                <div className="space-y-3">
                  <p className="text-xs text-slate-500 dark:text-zinc-400">Số tiền thanh toán:</p>
                  <p className="text-2xl font-bold tabular-nums text-[#287DA8] dark:text-sky-300">
                    {Number(payosSession?.amount ?? payingContract.totalPayableAmount ?? payingContract.totalRentAmount ?? 0).toLocaleString('vi-VN')} ₫
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    Mã hợp đồng: <strong className="break-words">{payingContract.rentalCode}</strong>
                  </p>
                  {payingContract.pickupStore && <div className="space-y-1 rounded-lg border border-[#287DA8]/15 bg-white/80 p-3 text-xs dark:bg-zinc-900">
                    <p className="font-semibold">Nhận nút tại {payingContract.pickupStore.name}</p>
                    <p className="leading-5 text-slate-600 dark:text-zinc-300">{payingContract.pickupStore.address}</p>
                  </div>}
                  <p className="text-xs leading-5 text-slate-500 dark:text-zinc-400">Hệ thống tự cập nhật sau khi xác nhận nhận tiền thành công.</p>
                  {payosSession?.checkoutUrl && (
                    <a
                      href={payosSession.checkoutUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#0E6BA8] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#0c598c]"
                    >
                      <span>Mở trang thanh toán PayOS</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                </div>
              </div>

              <div className="space-y-2">
                <button
                  type="button"
                  disabled={isProcessingPayment}
                  onClick={() => handleConfirmPayment(payingContract)}
                  className="w-full py-3 px-4 rounded-xl bg-[#287DA8] hover:bg-[#206588] disabled:opacity-50 text-white font-semibold text-xs sm:text-sm transition-colors flex items-center justify-center gap-2 cursor-pointer"
                >
                  {isProcessingPayment ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      <span>Đang kiểm tra trạng thái...</span>
                    </>
                  ) : (
                    <>
                      <Check className="w-4 h-4 stroke-[2.5]" />
                      <span>Kiểm tra trạng thái hợp đồng</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    const target = payingContract;
                    setPayingContract(null);
                    setCashVoucherTarget(target);
                    setCashVoucherData(null);
                  }}
                  className="w-full py-2.5 px-4 rounded-2xl border border-[#0E6BA8]/30 bg-sky-50 hover:bg-sky-100 text-[#0E6BA8] font-semibold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <QrCode className="w-4 h-4" />
                  <span>Thanh toán tiền mặt tại cửa hàng</span>
                </button>

                <button
                  type="button"
                  onClick={() => setPayingContract(null)}
                  className="w-full py-2.5 text-xs text-slate-500 hover:text-slate-700 dark:text-zinc-400 dark:hover:text-zinc-200 cursor-pointer"
                >
                  Thanh toán sau (Lưu ở danh sách hợp đồng)
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ========================================================================= */}
      {/* CANCEL BEFORE HANDOVER MODAL                                              */}
      {/* ========================================================================= */}
      <AnimatePresence>
        {cancellingContract && (
          <div className="fixed inset-0 z-[115] flex items-center justify-center p-3 sm:p-4 overscroll-contain responsive-modal overflow-y-auto">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => !isCancellingRental && setCancellingContract(null)}
              className="fixed inset-0 bg-slate-950/60 dark:bg-black/75 backdrop-blur-md cursor-pointer"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.94, y: 16 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 12 }}
              className="relative z-10 w-full sm:max-w-md bg-white dark:bg-zinc-900 rounded-3xl border border-slate-200 dark:border-zinc-800 shadow-2xl p-6 space-y-4"
            >
              <div className="flex items-center justify-between border-b border-slate-100 dark:border-zinc-800 pb-3">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-500" />
                  <span>Hủy hợp đồng #{cancellingContract.rentalCode}?</span>
                </h3>
                <button
                  type="button"
                  disabled={isCancellingRental}
                  onClick={() => setCancellingContract(null)}
                  className="w-7 h-7 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-zinc-800 text-slate-500 flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleConfirmCancelRental} className="space-y-4">
                <p className="text-xs text-slate-600 dark:text-zinc-300 leading-relaxed">
                  {['PENDING_HANDOVER', 'PAID_PENDING_HANDOVER', 'PAID'].includes(String(cancellingContract.status || '').toUpperCase())
                    ? 'Bạn đang yêu cầu hủy hợp đồng đã thanh toán trước khi nhận nút. Số tiền được hoàn và tiến độ chi trả sẽ hiển thị theo kết quả đối soát của hệ thống. Gửi yêu cầu hủy chưa đồng nghĩa tiền đã được hoàn về tài khoản.'
                    : 'Hợp đồng đang chờ thanh toán sẽ bị hủy vĩnh viễn.'}
                </p>

                <div>
                  <label className="block text-[11px] font-medium text-slate-700 dark:text-zinc-300 mb-1">
                    Lý do hủy (Tùy chọn)
                  </label>
                  <input name="customerrentalspage-vd-doi-nhu-cau-su-dung-dat-n-7"
                    type="text"
                    value={cancelReason}
                    disabled={isCancellingRental}
                    onChange={(e) => setCancelReason(e.target.value)}
                    placeholder="VD: Đổi nhu cầu sử dụng, đặt nhầm gói..."
                    className="w-full px-3 py-2 text-xs rounded-xl bg-slate-50 dark:bg-zinc-800 border border-slate-200 dark:border-zinc-700 text-slate-900 dark:text-white outline-none focus:border-[#0E6BA8]"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    disabled={isCancellingRental}
                    onClick={() => setCancellingContract(null)}
                    className="px-4 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 text-xs font-semibold text-slate-600 dark:text-zinc-300 hover:bg-slate-50"
                  >
                    Giữ lại hợp đồng
                  </button>
                  <button
                    type="submit"
                    disabled={isCancellingRental}
                    className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
                  >
                    {isCancellingRental && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                    <span>Xác nhận yêu cầu hủy</span>
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ========================================================================= */}
      {/* 8.1 MODAL: PHIẾU NỘP TIỀN MẶT TẠI CỬA HÀNG (CASH VOUCHER QR)               */}
      {/* ========================================================================= */}
      {cashVoucherTarget && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center p-3 sm:p-4 bg-slate-950/60 backdrop-blur-sm">
          <div role="dialog" aria-modal="true" aria-label="Thanh toán tiền mặt tại cửa hàng" className="w-full max-w-3xl max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-2xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-zinc-800 pb-3">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Banknote className="w-4 h-4 text-[#287DA8]" />
                <span>Thanh toán tiền mặt tại cửa hàng</span>
              </h3>
              <button type="button" onClick={() => setCashVoucherTarget(null)} className="w-7 h-7 rounded-full bg-slate-100 dark:bg-zinc-800 flex items-center justify-center text-slate-500">
                <X className="w-4 h-4" />
              </button>
            </div>

            {!cashVoucherData ? (
              <form onSubmit={handleIssueCashVoucher} className="space-y-4 text-xs">
                <p className="text-slate-600 dark:text-zinc-300 leading-relaxed">
                  Chọn cửa hàng bạn muốn đến thanh toán tiền mặt cho hợp đồng <strong>#{cashVoucherTarget.rentalCode}</strong>. Sau khi xác nhận lựa chọn, vui lòng đến cửa hàng nộp tiền để nhân viên xác nhận thanh toán và hỗ trợ nhận nút.
                </p>
                <label className="block font-semibold text-slate-700 dark:text-zinc-300">
                  Cửa hàng thanh toán:
                  <select name="customerrentalspage-select-8"
                    required
                    disabled={!!(cashVoucherTarget.fulfillmentStoreId || cashVoucherTarget.pickupStoreId)}
                    value={String(cashVoucherTarget.fulfillmentStoreId || cashVoucherTarget.pickupStoreId || collectingStoreId)}
                    onChange={(e) => setCollectingStoreId(e.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800 px-3 py-2.5 text-xs"
                  >
                    <option value="">-- Chọn cửa hàng --</option>
                    {(cashVoucherTarget.fulfillmentStoreId || cashVoucherTarget.pickupStoreId) && <option value={String(cashVoucherTarget.fulfillmentStoreId || cashVoucherTarget.pickupStoreId)}>{cashVoucherTarget.pickupStore?.name || 'Cửa hàng nhận nút đã đăng ký'}</option>}
                    {eligibleRentalStores.map((s) => (
                      <option key={String(s.storeId || s.id)} value={String(s.storeId || s.id)}>
                        {s.name} — {s.address || ''}
                      </option>
                    ))}
                  </select>
                </label>
                {cashVoucherError && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">{cashVoucherError}</p>}
                <div className="flex justify-end gap-2 pt-2">
                  <button type="button" onClick={() => setCashVoucherTarget(null)} className="px-4 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 text-xs font-semibold">
                    Đóng
                  </button>
                  <button
                    type="submit"
                    disabled={issuingVoucher || !(cashVoucherTarget.fulfillmentStoreId || cashVoucherTarget.pickupStoreId || canSelectRentalStore) || gpsLoading}
                    className="px-4 py-2.5 rounded-xl bg-[#287DA8] hover:bg-[#206588] disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5"
                  >
                    {issuingVoucher && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                    <span>Xác nhận thanh toán tại cửa hàng</span>
                  </button>
                </div>
              </form>
            ) : (
              <div className="grid items-start gap-4 text-xs sm:grid-cols-2">
                <p className="rounded-xl border border-[#287DA8]/20 bg-[#EAF4F9] p-3 leading-5 text-slate-700 dark:bg-sky-950/30 dark:text-zinc-300 sm:col-span-2">Xuất trình phiếu này cho nhân viên khi nộp tiền mặt. Khoản thanh toán chỉ được ghi nhận khi cửa hàng xác nhận đã thu tiền.</p>
                <div className="flex flex-col items-center gap-3">
                  <div className="mx-auto inline-flex p-3 rounded-2xl bg-white border border-slate-200 shadow-xs">
                    <QRCodeSVG
                      value={JSON.stringify({
                        rentalId: cashVoucherData.rentalId,
                        chargeId: cashVoucherData.chargeId,
                        voucherToken: cashVoucherData.voucherToken,
                      })}
                      size={168}
                    />
                  </div>
                  <button type="button" className="rounded-xl border border-[#287DA8]/30 px-4 py-2 font-semibold text-[#287DA8]" onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(JSON.stringify({ rentalId: cashVoucherData.rentalId, chargeId: cashVoucherData.chargeId, voucherToken: cashVoucherData.voucherToken }));
                      toast.success('Đã sao chép phiếu. Chỉ cung cấp cho nhân viên cửa hàng bạn đến thanh toán.');
                    } catch { toast.error('Không thể sao chép phiếu. Vui lòng xuất trình mã trên màn hình cho nhân viên.'); }
                  }}>Sao chép phiếu cho cửa hàng</button>
                </div>
                <div className="rounded-xl bg-slate-50 dark:bg-zinc-800/70 p-3 text-left space-y-1.5">
                  <p>Số tiền cần nộp: <strong className="block py-2 text-2xl tabular-nums text-[#287DA8]">{Number(cashVoucherData.amount || 0).toLocaleString('vi-VN')} ₫</strong></p>
                  <p>Mã hợp đồng: <strong>#{cashVoucherData.rentalId}</strong> · Mã khoản thu: <strong>#{cashVoucherData.chargeId}</strong></p>
                  <p>Cửa hàng thanh toán: <strong>{storesList.find((s) => String(s.storeId || s.id) === String(cashVoucherData.collectingStoreId))?.name || `Cửa hàng #${cashVoucherData.collectingStoreId}`}</strong></p>
                  <p>Hết hạn lúc: <strong>{cashVoucherData.expiresAt ? new Date(cashVoucherData.expiresAt).toLocaleString('vi-VN') : '—'}</strong></p>
                  <div className="pt-1">
                    <span className="text-[10px] text-slate-400 block">Mã phiếu (đưa nhân viên nhập nếu không quét được mã):</span>
                    <code className="block break-all rounded bg-white dark:bg-zinc-900 p-1.5 text-[10px] font-mono border border-slate-200 dark:border-zinc-700 mt-0.5">
                      {cashVoucherData.voucherToken}
                    </code>
                  </div>
                </div>
                <div className="flex flex-wrap justify-end gap-2 sm:col-span-2">
                  <button
                    type="button"
                    onClick={() => { void fetchData(); setCashVoucherTarget(null); }}
                    className="w-full py-2.5 rounded-xl bg-[#0E6BA8] text-white font-semibold text-xs"
                  >
                    Đã hiểu & Làm mới trạng thái hợp đồng
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 8.4 MODAL: CHI TIẾT NÚT TRONG HỢP ĐỒNG & CÔNG THỨC HẠN SỬ DỤNG            */}
      {/* ========================================================================= */}
      {detailContract && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center p-3 sm:p-4 bg-slate-950/60 backdrop-blur-sm">
          <div className="w-full max-w-lg max-h-[88vh] overflow-y-auto rounded-3xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 shadow-2xl space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-zinc-800 pb-3">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Chi tiết hợp đồng #{detailContract.rentalCode || detailContract.rentalId}
              </h3>
              <button type="button" onClick={() => setDetailContract(null)} className="w-7 h-7 rounded-full bg-slate-100 dark:bg-zinc-800 flex items-center justify-center text-slate-500">
                <X className="w-4 h-4" />
              </button>
            </div>
            {loadingDetail ? (
              <p className="py-6 text-center text-slate-500">Đang tải chi tiết nút từ máy chủ...</p>
            ) : (
              <div className="space-y-3">
                <div className="rounded-xl bg-slate-50 dark:bg-zinc-800/60 p-3.5 space-y-1.5">
                  <p>Trạng thái: <strong>{detailContract.status}</strong></p>
                  <p>Thời hạn hiệu lực (đã cộng kỳ dùng thử nếu có): <strong>{detailContract.effectiveExpiresAt ? new Date(detailContract.effectiveExpiresAt).toLocaleString('vi-VN') : (detailContract.endDate ? new Date(detailContract.endDate).toLocaleDateString('vi-VN') : 'Chưa kích hoạt')}</strong></p>
                  <p>Tiền cọc giữ: <strong>{Number(detailContract.depositAmount || 0).toLocaleString('vi-VN')} ₫</strong></p>
                </div>
                <ReturnInspectionSummaryList contract={detailContract} />
                <div className="space-y-1.5">
                  <p className="font-semibold text-slate-700 dark:text-zinc-200">Danh sách nút bấm gắn trong hợp đồng ({detailContract.buttons?.length || 0}):</p>
                  {Array.isArray(detailContract.buttons) && detailContract.buttons.length > 0 ? (
                    <div className="divide-y divide-slate-100 dark:divide-zinc-800 rounded-xl border border-slate-200 dark:border-zinc-800">
                      {detailContract.buttons.map((b: any) => {
                        const canReturnThisBtn =
                          String(b.inventoryState || '').toUpperCase() === 'IN_CUSTOMER_CUSTODY' &&
                          !(Array.isArray(detailContract.returns) && detailContract.returns.some((ret: any) => String(ret.buttonId) === String(b.buttonId) && String(ret.status).toUpperCase() === 'PENDING_RECEIPT'));
                        return (
                          <div key={b.buttonId || b.buttonCode} className="p-2.5 flex items-center justify-between gap-2">
                            <div>
                              <span className="font-mono font-bold text-slate-900 dark:text-white">{b.deviceId || b.buttonCode || `#${b.buttonId}`}</span>
                              <span className="ml-2 text-slate-500">{b.name || 'Smart Button'}</span>
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-zinc-800 text-[10px] font-semibold">
                                {b.inventoryState || b.status}
                              </span>
                              {canReturnThisBtn && (
                                <button
                                  type="button"
                                  onClick={() => openReturnModal(detailContract, String(b.buttonId || b.id))}
                                  className="px-2.5 py-1 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-800 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-300 text-[11px] font-semibold cursor-pointer"
                                >
                                  Yêu cầu trả nút
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="text-slate-500">Chưa bàn giao mã nút cụ thể cho hợp đồng này.</p>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {returnModal && (
        <div className="fixed inset-0 z-[130] flex items-center justify-center p-3 sm:p-4 bg-slate-950/60 backdrop-blur-sm">
          <div role="dialog" aria-modal="true" aria-label="Xác nhận gửi yêu cầu trả nút" className="w-full max-w-md rounded-3xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 shadow-2xl space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-zinc-800 pb-3">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Yêu cầu trả nút — Hợp đồng #{returnModal.contract.rentalCode || returnModal.contract.rentalId}
              </h3>
              <button type="button" onClick={() => setReturnModal(null)} className="w-7 h-7 rounded-full bg-slate-100 dark:bg-zinc-800 flex items-center justify-center text-slate-500">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2">
              <label htmlFor="customer-return-button-select" className="block font-semibold text-slate-700 dark:text-zinc-200">
                Chọn nút bấm muốn trả ({returnModal.buttons.length} nút đang giữ):
              </label>
              <select
                id="customer-return-button-select"
                name="returnButtonId"
                value={returnModal.selectedButtonId}
                onChange={(e) => setReturnModal(prev => prev ? { ...prev, selectedButtonId: e.target.value } : null)}
                className="w-full rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800 px-3 py-2 text-xs font-medium outline-none focus:border-[#0E6BA8]"
              >
                {returnModal.buttons.map((btn: any) => {
                  const bid = String(btn.buttonId || btn.id);
                  return (
                    <option key={bid} value={bid}>
                      {btn.deviceId || btn.buttonCode || `BTN-${bid}`} — {btn.name || 'Smart Order Button'}
                    </option>
                  );
                })}
              </select>
            </div>
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 dark:border-amber-900 dark:bg-amber-950/30 p-3 space-y-1 text-amber-900 dark:text-amber-200">
              <p className="font-semibold">Quy trình thu hồi &amp; hoàn tiền cọc:</p>
              <p>Sau khi gửi yêu cầu, nút được chọn sẽ tạm khóa bấm đặt hàng. Nhân viên sẽ đến thu hồi nút, kiểm tra tình trạng hư hỏng và hoàn cọc tiền mặt trực tiếp theo tỷ lệ nguyên vẹn (100% nếu nguyên vẹn).</p>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-zinc-800">
              <button
                type="button"
                disabled={Boolean(returningId)}
                onClick={() => setReturnModal(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 font-semibold"
              >
                Đóng
              </button>
              <button
                type="button"
                disabled={Boolean(returningId)}
                onClick={() => void handleConfirmRequestReturn()}
                className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white font-semibold flex items-center gap-1.5"
              >
                {returningId && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                <span>Xác nhận gửi yêu cầu trả nút</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* 8.4 MODAL: GIA HẠN HỢP ĐỒNG THUÊ NÚT (POST /rentals/:id/extensions)       */}
      {/* ========================================================================= */}
      {extendingContract && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center p-3 sm:p-4 bg-slate-950/60 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-3xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 shadow-2xl space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-zinc-800 pb-3">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Calendar className="w-4 h-4 text-[#0E6BA8]" />
                <span>Gia hạn hợp đồng #{extendingContract.rentalCode}</span>
              </h3>
              <button type="button" onClick={() => setExtendingContract(null)} className="w-7 h-7 rounded-full bg-slate-100 dark:bg-zinc-800 flex items-center justify-center text-slate-500">
                <X className="w-4 h-4" />
              </button>
            </div>

            {!extensionResult ? (
              <form onSubmit={handleConfirmExtension} className="space-y-4">
                <label className="block font-semibold text-slate-700 dark:text-zinc-300">
                  Số tháng gia hạn thêm (1 – 24 tháng):
                  <input name="customerrentalspage-number-9"
                    type="number"
                    min={1}
                    max={24}
                    required
                    value={extensionMonths}
                    onChange={(e) => setExtensionMonths(Math.min(24, Math.max(1, Number(e.target.value) || 1)))}
                    className="mt-1.5 w-full rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-800 px-3 py-2 text-xs"
                  />
                </label>
                <div className="rounded-xl bg-slate-50 dark:bg-zinc-800/60 p-3 space-y-1">
                  <p>Hạn cũ: <strong>{extendingContract.endDate ? new Date(extendingContract.endDate).toLocaleDateString('vi-VN') : '—'}</strong></p>
                  <p>Hạn dự kiến mới: <strong className="text-emerald-600">{(() => {
                    const base = extendingContract.endDate ? new Date(extendingContract.endDate) : new Date();
                    const d = new Date(base.getTime());
                    d.setMonth(d.getMonth() + extensionMonths);
                    return d.toLocaleDateString('vi-VN');
                  })()}</strong></p>
                  <p>Phí dự kiến: <strong className="text-[#0E6BA8]">{(Number(extendingContract.package?.monthlyPrice || 0) * extensionMonths).toLocaleString('vi-VN')} ₫</strong></p>
                </div>
                <div className="flex justify-end gap-2">
                  <button type="button" disabled={submittingExtension} onClick={() => setExtendingContract(null)} className="px-4 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 font-semibold">
                    Hủy
                  </button>
                  <button
                    type="submit"
                    disabled={submittingExtension}
                    className="px-4 py-2 rounded-xl bg-[#0E6BA8] hover:bg-[#0B5586] disabled:opacity-50 text-white font-semibold flex items-center gap-1.5"
                  >
                    {submittingExtension && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                    <span>Tạo yêu cầu gia hạn</span>
                  </button>
                </div>
              </form>
            ) : (
              <div className="space-y-4">
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 dark:border-emerald-900/50 dark:bg-emerald-950/30 p-3.5 space-y-1 text-emerald-900 dark:text-emerald-200">
                  <p className="font-bold">Đã tạo yêu cầu gia hạn {extensionResult.months} tháng!</p>
                  <p>Mã yêu cầu thu phí: <strong>{extensionResult.chargeCode || `#${extensionResult.chargeId}`}</strong></p>
                  <p>Tổng phí gia hạn: <strong>{Number(extensionResult.totalAmount || 0).toLocaleString('vi-VN')} ₫</strong></p>
                  {extensionResult.message && <p className="text-[11px]">{extensionResult.message}</p>}
                </div>
                <button
                  type="button"
                  onClick={() => setExtendingContract(null)}
                  className="w-full py-2.5 rounded-xl bg-[#0E6BA8] text-white font-semibold"
                >
                  Đóng & Cập nhật danh sách
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
