import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Grid3x3,
  Lock,
  Minus,
  Package,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Store,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import { api } from '../../services/api';
import { saveDeviceKeymap } from '../../services/device-connection';
import { isProductOutOfStock } from '../../services/device-keymap';
import { toast } from '../../context/ToastContext';

interface KeySlotDraft {
  keyNum: number;
  storeId: string;
  storeName: string;
  productId: string;
  productName: string;
  price: number;
  qty: number;
  enabled: boolean;
}

interface KeymapConfiguratorPanelProps {
  device: any;
  onSaved: () => Promise<void> | void;
  onReload?: () => Promise<void> | void;
  onDraftChange?: (draft: {
    slots: KeySlotDraft[];
    stores: Array<{ id: string; name: string }>;
    selectedStoreId: string;
    selectedKey: number;
    isDirty: boolean;
  }) => void;
  reloading?: boolean;
  onClose?: () => void;
}

interface StoreAccent {
  name: string;
  badgeBg: string;
  cardBg: string;
  cardBorder: string;
  cardHover: string;
  dot: string;
  topBar: string;
  qtyText: string;
  chipBg: string;
  chipText: string;
  chipBorder: string;
}

const STORE_ACCENTS: StoreAccent[] = [
  {
    name: 'ocean',
    badgeBg: 'bg-[#0E6BA8] text-white',
    cardBg: 'bg-sky-50/35',
    cardBorder: 'border-sky-200/80',
    cardHover: 'hover:border-[#0E6BA8]/60 hover:bg-sky-50/60',
    dot: 'bg-[#0E6BA8]',
    topBar: 'bg-[#0E6BA8]',
    qtyText: 'text-[#0E6BA8]',
    chipBg: 'bg-sky-50',
    chipText: 'text-[#0E6BA8]',
    chipBorder: 'border-sky-200',
  },
  {
    name: 'teal',
    badgeBg: 'bg-teal-600 text-white',
    cardBg: 'bg-teal-50/35',
    cardBorder: 'border-teal-200/80',
    cardHover: 'hover:border-teal-500/60 hover:bg-teal-50/60',
    dot: 'bg-teal-600',
    topBar: 'bg-teal-600',
    qtyText: 'text-teal-700',
    chipBg: 'bg-teal-50',
    chipText: 'text-teal-700',
    chipBorder: 'border-teal-200',
  },
  {
    name: 'indigo',
    badgeBg: 'bg-indigo-600 text-white',
    cardBg: 'bg-indigo-50/35',
    cardBorder: 'border-indigo-200/80',
    cardHover: 'hover:border-indigo-500/60 hover:bg-indigo-50/60',
    dot: 'bg-indigo-600',
    topBar: 'bg-indigo-600',
    qtyText: 'text-indigo-700',
    chipBg: 'bg-indigo-50',
    chipText: 'text-indigo-700',
    chipBorder: 'border-indigo-200',
  },
  {
    name: 'amber',
    badgeBg: 'bg-amber-600 text-white',
    cardBg: 'bg-amber-50/40',
    cardBorder: 'border-amber-200/80',
    cardHover: 'hover:border-amber-500/60 hover:bg-amber-50/70',
    dot: 'bg-amber-500',
    topBar: 'bg-amber-500',
    qtyText: 'text-amber-700',
    chipBg: 'bg-amber-50',
    chipText: 'text-amber-700',
    chipBorder: 'border-amber-200',
  },
  {
    name: 'violet',
    badgeBg: 'bg-violet-600 text-white',
    cardBg: 'bg-violet-50/35',
    cardBorder: 'border-violet-200/80',
    cardHover: 'hover:border-violet-500/60 hover:bg-violet-50/60',
    dot: 'bg-violet-600',
    topBar: 'bg-violet-600',
    qtyText: 'text-violet-700',
    chipBg: 'bg-violet-50',
    chipText: 'text-violet-700',
    chipBorder: 'border-violet-200',
  },
  {
    name: 'rose',
    badgeBg: 'bg-rose-600 text-white',
    cardBg: 'bg-rose-50/35',
    cardBorder: 'border-rose-200/80',
    cardHover: 'hover:border-rose-500/60 hover:bg-rose-50/60',
    dot: 'bg-rose-500',
    topBar: 'bg-rose-500',
    qtyText: 'text-rose-700',
    chipBg: 'bg-rose-50',
    chipText: 'text-rose-700',
    chipBorder: 'border-rose-200',
  },
];

const hashStoreId = (id: string) => {
  let h = 0;
  for (let i = 0; i < id.length; i++) {
    h = (h * 31 + id.charCodeAt(i)) >>> 0;
  }
  return h;
};

const buildEmptySlots = (): KeySlotDraft[] =>
  Array.from({ length: 9 }, (_, i) => ({
    keyNum: i + 1,
    storeId: '',
    storeName: '',
    productId: '',
    productName: '',
    price: 0,
    qty: 1,
    enabled: true,
  }));

const buildSlotsFromDevice = (device: any): { slots: KeySlotDraft[]; distinctCount: number; loadedCount: number } => {
  const nextSlots = buildEmptySlots();
  const rawKeymaps = Array.isArray(device?.keymaps) ? device.keymaps : [];
  const distinctStores = new Set<string>();
  let loadedCount = 0;

  for (const km of rawKeymaps) {
    const keyNum = Number(km?.keyCode ?? km?.key);
    if (!Number.isFinite(keyNum) || keyNum < 1 || keyNum > 9) continue;
    const sid = String(km?.storeId ?? km?.store?.storeId ?? '');
    const pid = String(km?.productId ?? km?.product?.productId ?? '');
    if (!sid || !pid) continue;
    nextSlots[keyNum - 1] = {
      keyNum,
      storeId: sid,
      storeName: String(km?.storeName ?? km?.store?.name ?? ''),
      productId: pid,
      productName: String(
        km?.label ?? km?.product?.name ?? km?.productName ?? `Phím ${keyNum}`,
      ),
      price: Number(km?.product?.price ?? km?.price ?? 0),
      qty: Math.min(99, Math.max(1, Number(km?.quantity ?? km?.qty ?? 1) || 1)),
      enabled: km?.enabled !== false,
    };
    distinctStores.add(sid);
    loadedCount++;
  }

  return { slots: nextSlots, distinctCount: distinctStores.size, loadedCount };
};

const serializeSlots = (slots: KeySlotDraft[]) =>
  slots
    .map((s) => `${s.keyNum}:${s.storeId}:${s.productId}:${s.qty}:${s.enabled ? 1 : 0}`)
    .join('|');

const formatVnd = (amount: number) =>
  new Intl.NumberFormat('vi-VN', {
    style: 'currency',
    currency: 'VND',
    maximumFractionDigits: 0,
  }).format(Number(amount) || 0);

export const KeymapConfiguratorPanel: React.FC<KeymapConfiguratorPanelProps> = ({
  device,
  onSaved,
  onReload,
  onDraftChange,
  reloading = false,
  onClose,
}) => {
  const [isCustomMode, setIsCustomMode] = useState(false);
  const [selectedKey, setSelectedKey] = useState(1);
  const [stores, setStores] = useState<Array<{ id: string; name: string }>>([]);
  const [selectedStoreId, setSelectedStoreId] = useState('');
  const [products, setProducts] = useState<any[]>([]);
  const [loadingInit, setLoadingInit] = useState(true);
  const [loadingProducts, setLoadingProducts] = useState(false);
  const [saving, setSaving] = useState(false);
  const [localReloading, setLocalReloading] = useState(false);
  const [search, setSearch] = useState('');
  const [dragOverKey, setDragOverKey] = useState<number | null>(null);
  const [draggingFromKey, setDraggingFromKey] = useState<number | null>(null);
  const [draggingProduct, setDraggingProduct] = useState<any | null>(null);
  const [slots, setSlots] = useState<KeySlotDraft[]>(buildEmptySlots);
  const savedSnapshotRef = useRef<string>(serializeSlots(buildEmptySlots()));

  const productsCacheRef = useRef<Map<string, any[]>>(new Map());

  useEffect(() => {
    let active = true;
    const init = async () => {
      const { slots: nextSlots, distinctCount, loadedCount } = buildSlotsFromDevice(device);
      savedSnapshotRef.current = serializeSlots(nextSlots);

      let cachedStores: Array<{ id: string; name: string }> = [];
      try {
        const rawCached = sessionStorage.getItem('sob_keymap_stores_v1');
        if (rawCached) {
          const parsed = JSON.parse(rawCached);
          if (Array.isArray(parsed) && parsed.length > 0) cachedStores = parsed;
        }
      } catch {}

      const initialSid = String(
        device?.activeStoreId || device?.storeId || cachedStores[0]?.id || '',
      );

      if (cachedStores.length > 0) {
        setStores(cachedStores);
        setSlots(nextSlots);
        if (initialSid) setSelectedStoreId(initialSid);
        setIsCustomMode(distinctCount > 1 || loadedCount > 0);
        setLoadingInit(false);
      } else {
        setLoadingInit(true);
      }

      try {
        const res = await api.get('/stores', { params: { limit: 50 } });
        const rawStores = Array.isArray(res.data?.data)
          ? res.data.data
          : Array.isArray(res.data?.data?.items)
            ? res.data.data.items
            : [];
        const parsedStores = rawStores
          .map((s: any) => ({
            id: String(s.storeId || s.id || ''),
            name: String(s.name || s.storeName || `Cửa hàng #${s.storeId || s.id}`),
          }))
          .filter((s: { id: string }) => s.id.length > 0);

        try {
          sessionStorage.setItem('sob_keymap_stores_v1', JSON.stringify(parsedStores));
        } catch {}

        const defaultSid = String(
          device?.activeStoreId || device?.storeId || parsedStores[0]?.id || '',
        );

        if (!active) return;
        setStores(parsedStores);
        setSlots(nextSlots);
        setSelectedStoreId((prev) => prev || defaultSid);
        setIsCustomMode(distinctCount > 1 || loadedCount > 0);
      } catch {
        if (cachedStores.length === 0) {
          toast.error('Không thể tải danh sách cửa hàng.');
        }
      } finally {
        if (active) setLoadingInit(false);
      }
    };
    void init();
    return () => {
      active = false;
    };
  }, [device]);

  useEffect(() => {
    if (!selectedStoreId) return;
    let active = true;
    const loadProducts = async () => {
      let cachedList = productsCacheRef.current.get(selectedStoreId);
      if (!cachedList) {
        try {
          const raw = sessionStorage.getItem(`sob_keymap_products_v1:${selectedStoreId}`);
          if (raw) {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) {
              cachedList = parsed;
              productsCacheRef.current.set(selectedStoreId, parsed);
            }
          }
        } catch {}
      }

      if (cachedList) {
        setProducts(cachedList);
        setLoadingProducts(false);
      } else {
        setLoadingProducts(true);
      }

      try {
        const res = await api.get('/products', {
          params: { storeId: selectedStoreId, limit: 100 },
        });
        const list = Array.isArray(res.data?.data)
          ? res.data.data
          : Array.isArray(res.data?.data?.items)
            ? res.data.data.items
            : [];
        productsCacheRef.current.set(selectedStoreId, list);
        try {
          sessionStorage.setItem(`sob_keymap_products_v1:${selectedStoreId}`, JSON.stringify(list));
        } catch {}
        if (active) setProducts(list);
      } catch {
        if (active && !cachedList) setProducts([]);
      } finally {
        if (active) setLoadingProducts(false);
      }
    };
    void loadProducts();
    return () => {
      active = false;
    };
  }, [selectedStoreId]);

  const currentStoreName = useMemo(
    () => stores.find((s) => s.id === selectedStoreId)?.name || 'Cửa hàng',
    [stores, selectedStoreId],
  );

  const getStoreAccent = (storeId: string): StoreAccent => {
    if (!storeId) return STORE_ACCENTS[0];
    const idx = stores.findIndex((s) => s.id === storeId);
    const paletteIdx = idx >= 0 ? idx % STORE_ACCENTS.length : hashStoreId(storeId) % STORE_ACCENTS.length;
    return STORE_ACCENTS[paletteIdx];
  };

  const assignedStores = useMemo(() => {
    const map = new Map<string, { id: string; name: string; count: number }>();
    for (const s of slots) {
      if (!s.storeId || !s.productId) continue;
      const existing = map.get(s.storeId);
      if (existing) {
        existing.count++;
      } else {
        map.set(s.storeId, {
          id: s.storeId,
          name: s.storeName || stores.find((st) => st.id === s.storeId)?.name || 'Cửa hàng',
          count: 1,
        });
      }
    }
    return Array.from(map.values());
  }, [slots, stores]);

  const isDirty = useMemo(
    () => serializeSlots(slots) !== savedSnapshotRef.current,
    [slots],
  );

  useEffect(() => {
    onDraftChange?.({ slots, stores, selectedStoreId, selectedKey, isDirty });
  }, [slots, stores, selectedStoreId, selectedKey, isDirty, onDraftChange]);

  const isReloadBusy = reloading || localReloading;

  const handleReloadConfig = async () => {
    setLocalReloading(true);
    try {
      if (onReload) {
        await onReload();
      } else {
        const { slots: nextSlots } = buildSlotsFromDevice(device);
        savedSnapshotRef.current = serializeSlots(nextSlots);
        setSlots(nextSlots);
        toast.success('Đã nạp lại cấu hình đã lưu.');
      }
    } finally {
      setLocalReloading(false);
    }
  };

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return products;
    return products.filter((p) =>
      String(p?.name || p?.productName || '')
        .toLowerCase()
        .includes(q),
    );
  }, [products, search]);

  const currentSlot = slots[selectedKey - 1];
  const assignedCount = slots.filter((s) => s.productId && s.storeId).length;

  const fillFromStore = (switchToCustom: boolean) => {
    if (!selectedStoreId || products.length === 0) return;
    setSlots(() =>
      Array.from({ length: 9 }, (_, i) => {
        if (i < products.length) {
          const p = products[i];
          return {
            keyNum: i + 1,
            storeId: selectedStoreId,
            storeName: currentStoreName,
            productId: String(p.productId || p.id || ''),
            productName: String(p.name || p.productName || `Món ${i + 1}`),
            price: Number(p.price || 0),
            qty: 1,
            enabled: true,
          };
        }
        return {
          keyNum: i + 1,
          storeId: '',
          storeName: '',
          productId: '',
          productName: '',
          price: 0,
          qty: 1,
          enabled: true,
        };
      }),
    );
    if (switchToCustom) {
      setIsCustomMode(true);
      setSelectedKey(1);
    }
  };

  const assignProductToKey = (p: any, targetKey: number, autoAdvance = false) => {
    const pid = String(p?.productId || p?.id || '');
    if (!pid || !selectedStoreId) return;
    const pname = String(p?.name || p?.productName || 'Sản phẩm');
    const price = Number(p?.price || 0);

    setSlots((prev) => {
      const next = prev.map((s) =>
        s.keyNum === targetKey
          ? {
            ...s,
            storeId: selectedStoreId,
            storeName: currentStoreName,
            productId: pid,
            productName: pname,
            price,
            qty: Math.max(1, s.qty || 1),
            enabled: true,
          }
          : s,
      );
      if (autoAdvance) {
        const nextEmpty = next.find((s) => !s.productId && s.keyNum > targetKey);
        if (nextEmpty) setSelectedKey(nextEmpty.keyNum);
      }
      return next;
    });
    setSelectedKey(targetKey);
  };

  const assignProduct = (p: any) => assignProductToKey(p, selectedKey, true);

  const swapKeys = (fromKey: number, toKey: number) => {
    if (fromKey === toKey) return;
    setSlots((prev) => {
      const src = prev[fromKey - 1];
      const dst = prev[toKey - 1];
      return prev.map((s) => {
        if (s.keyNum === toKey) {
          return { ...src, keyNum: toKey };
        }
        if (s.keyNum === fromKey) {
          return { ...dst, keyNum: fromKey };
        }
        return s;
      });
    });
    setSelectedKey(toKey);
  };

  const handleSaveDefault = async () => {
    if (!selectedStoreId || products.length === 0) {
      toast.warning('Vui lòng chọn cửa hàng có sản phẩm.');
      return;
    }
    const targetId = String(device?.deviceId || device?.id || '');
    if (!targetId) return;
    setSaving(true);
    try {
      const count = Math.min(9, products.length);
      const keymap = products.slice(0, count).map((p, idx) => ({
        keyCode: String(idx + 1),
        storeId: selectedStoreId,
        productId: String(p.productId || p.id),
        quantity: 1,
        label: String(p.name || p.productName || `Món ${idx + 1}`),
        enabled: true,
      }));
      await saveDeviceKeymap(api, targetId, {
        activeStoreId: selectedStoreId,
        replaceAll: true,
        keymap,
      });
      toast.success(
        `Đã áp dụng ${currentStoreName} (phím 1–${count} mặc định)! Bấm Đồng bộ xuống nút hoặc đợi nút tự đồng bộ.`,
      );
      await onSaved();
    } catch (err: any) {
      toast.error(
        err?.response?.data?.message || err?.message || 'Không thể lưu cấu hình.',
      );
    } finally {
      setSaving(false);
    }
  };

  const handleSaveCustom = async () => {
    const assigned = slots.filter((s) => s.productId && s.storeId);
    if (assigned.length === 0) {
      toast.warning('Vui lòng gán ít nhất 1 sản phẩm cho phím 1..9.');
      return;
    }
    const targetId = String(device?.deviceId || device?.id || '');
    if (!targetId) return;
    setSaving(true);
    try {
      await saveDeviceKeymap(api, targetId, {
        activeStoreId: selectedStoreId || assigned[0].storeId,
        replaceAll: true,
        keymap: assigned.map((s) => ({
          keyCode: String(s.keyNum),
          storeId: s.storeId,
          productId: s.productId,
          quantity: s.qty,
          label: s.productName,
          enabled: s.enabled,
        })),
      });
      toast.success(
        `Đã lưu cấu hình cá nhân hóa (${assigned.length}/9 phím)! Bấm Đồng bộ xuống nút hoặc đợi nút tự đồng bộ.`,
      );
      await onSaved();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err?.message || 'Không thể lưu keymap.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-2xl border border-slate-200/90 bg-white shadow-xs overflow-hidden">
      {/* Header gọn với gradient nhẹ đồng bộ màu thương hiệu */}
      <div className="border-b border-slate-200/80 bg-gradient-to-r from-[#0E6BA8]/[0.07] via-sky-50/60 to-white px-4 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-[#0E6BA8] text-white flex items-center justify-center shrink-0 shadow-xs shadow-[#0E6BA8]/25">
            <Grid3x3 className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-bold text-slate-900 leading-tight">
                Cấu hình 9 phím (1–9)
              </h3>
              {isDirty && (
                <span className="inline-flex items-center rounded-full bg-amber-100 border border-amber-200/80 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                  Chưa lưu
                </span>
              )}
            </div>
            <p className="text-[11.5px] text-slate-500">
              Mặc định chia đều theo cửa hàng hoặc cá nhân hóa từng phím
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="inline-flex rounded-xl bg-slate-200/70 p-1 text-xs">
            <button
              type="button"
              onClick={() => setIsCustomMode(false)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold transition-all whitespace-nowrap cursor-pointer ${!isCustomMode
                ? 'bg-white text-[#0E6BA8] shadow-xs ring-1 ring-slate-200/60'
                : 'text-slate-600 hover:text-slate-900'
                }`}
            >
              <Store className="w-3.5 h-3.5" />
              <span>Mặc định 1–9</span>
            </button>
            <button
              type="button"
              onClick={() => setIsCustomMode(true)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold transition-all whitespace-nowrap cursor-pointer ${isCustomMode
                ? 'bg-white text-[#0E6BA8] shadow-xs ring-1 ring-slate-200/60'
                : 'text-slate-600 hover:text-slate-900'
                }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Cá nhân hóa</span>
            </button>
          </div>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              title="Thu gọn"
              className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-500 hover:bg-slate-50 hover:text-slate-700 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      <div className="p-3.5 sm:p-4">
        {loadingInit ? (
          <div className="py-10 text-center text-xs text-slate-500">
            Đang tải cấu hình...
          </div>
        ) : !isCustomMode ? (
          /* MODE 1: MẶC ĐỊNH THEO CỬA HÀNG (1, 2, 3...) */
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-slate-600">Cửa hàng:</span>
                {stores.map((st) => {
                  const active = st.id === selectedStoreId;
                  const accent = getStoreAccent(st.id);
                  return (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => setSelectedStoreId(st.id)}
                      className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all cursor-pointer ${active
                        ? 'bg-[#0E6BA8] text-white shadow-xs shadow-[#0E6BA8]/25'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200/80'
                        }`}
                    >
                      <span
                        className={`w-2 h-2 rounded-full ${active ? 'bg-white' : accent.dot}`}
                      />
                      <span>{st.name}</span>
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                onClick={() => fillFromStore(true)}
                disabled={products.length === 0}
                className="text-xs font-semibold text-[#0E6BA8] hover:underline disabled:opacity-40 cursor-pointer"
              >
                Chuyển sang Cá nhân hóa →
              </button>
            </div>

            {loadingProducts ? (
              <p className="text-xs text-slate-500 py-8 text-center">
                Đang tải sản phẩm...
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                {Array.from({ length: 9 }, (_, i) => {
                  const p = products[i];
                  const oos = p ? isProductOutOfStock(p) : false;
                  const accent = getStoreAccent(selectedStoreId);
                  return (
                    <div
                      key={i}
                      className={`relative overflow-hidden rounded-xl border p-3.5 transition-all ${!p
                        ? 'border-dashed border-slate-200 bg-slate-50/70 text-slate-400'
                        : oos
                          ? 'border-rose-200 bg-rose-50/60'
                          : `${accent.cardBorder} ${accent.cardBg}`
                        }`}
                    >
                      {p && !oos && (
                        <span className={`absolute inset-x-0 top-0 h-0.5 ${accent.topBar}`} />
                      )}
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <span
                          className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${!p
                            ? 'bg-slate-200 text-slate-500'
                            : oos
                              ? 'bg-rose-600 text-white'
                              : accent.badgeBg
                            }`}
                        >
                          Phím {i + 1}
                        </span>
                        {oos ? (
                          <span className="rounded-full bg-rose-100 border border-rose-200 px-2 py-0.5 text-[10px] font-bold text-rose-700">
                            Hết hàng
                          </span>
                        ) : p ? (
                          <span className={`font-bold ${accent.qtyText}`}>
                            {formatVnd(Number(p.price || 0))}
                          </span>
                        ) : null}
                      </div>
                      <p className="font-bold text-slate-900 truncate">
                        {p ? p.name || p.productName : 'Trống'}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100">
              <p className="text-[11.5px] text-slate-500">
                Trên nút bấm cứng, bấm phím <span className="font-bold text-slate-700">C</span> để đổi nhanh giữa các cửa hàng.
              </p>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={saving || products.length === 0}
                  onClick={() => void handleSaveDefault()}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#0E6BA8] px-5 py-2.5 text-xs font-bold text-white shadow-sm shadow-[#0E6BA8]/25 hover:bg-[#0B5586] disabled:opacity-50 cursor-pointer"
                >
                  <Check className="w-4 h-4" />
                  <span>
                    {saving
                      ? 'Đang lưu...'
                      : `Áp dụng ${currentStoreName} (1–${Math.min(9, products.length)})`}
                  </span>
                </button>
              </div>
            </div>
          </div>
        ) : (
          /* MODE 2: CÁ NHÂN HÓA RIÊNG (2 CỘT CÂN ĐỐI 50/50, CHIỀU CAO GỌN VỪA MÀN HÌNH) */
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
            {/* Cột trái (6/12): Bàn phím 3x3 */}
            <div className="lg:col-span-6 rounded-2xl border border-slate-200/90 bg-slate-100/75 p-3 flex flex-col gap-2.5">
              <div className="space-y-0.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-900">
                    Bàn phím nút ({assignedCount}/9 đã gán)
                  </span>
                  <button
                    type="button"
                    onClick={() => fillFromStore(false)}
                    disabled={products.length === 0}
                    className="text-[11px] font-semibold text-[#0E6BA8] hover:underline disabled:opacity-40 cursor-pointer shrink-0"
                  >
                    Điền nhanh từ shop
                  </button>
                </div>
                <p className="text-[10.5px] text-slate-500">
                  Kéo món thả vào phím hoặc kéo giữa các phím để đổi chỗ
                </p>
              </div>

              {/* Chú thích màu cửa hàng khi gán từ 2 cửa hàng trở lên */}
              {assignedStores.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {assignedStores.map((st) => {
                    const accent = getStoreAccent(st.id);
                    return (
                      <span
                        key={st.id}
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${accent.chipBg} ${accent.chipText} ${accent.chipBorder}`}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${accent.dot}`} />
                        <span className="truncate max-w-[140px]">{st.name}</span>
                        <span className="opacity-70">({st.count})</span>
                      </span>
                    );
                  })}
                </div>
              )}

              <div className="grid grid-cols-3 gap-2">
                {slots.map((slot) => {
                  const isSel = slot.keyNum === selectedKey;
                  const has = Boolean(slot.productId && slot.storeId);
                  const isDropTarget = dragOverKey === slot.keyNum;
                  const accent = getStoreAccent(slot.storeId);
                  return (
                    <button
                      key={slot.keyNum}
                      type="button"
                      draggable={has}
                      onDragStart={() => {
                        setDraggingFromKey(slot.keyNum);
                        setDraggingProduct(null);
                      }}
                      onDragEnd={() => {
                        setDraggingFromKey(null);
                        setDragOverKey(null);
                      }}
                      onDragOver={(e) => {
                        e.preventDefault();
                        if (dragOverKey !== slot.keyNum) setDragOverKey(slot.keyNum);
                      }}
                      onDragLeave={() => {
                        if (dragOverKey === slot.keyNum) setDragOverKey(null);
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        setDragOverKey(null);
                        if (draggingProduct) {
                          assignProductToKey(draggingProduct, slot.keyNum, false);
                          setDraggingProduct(null);
                        } else if (draggingFromKey !== null) {
                          swapKeys(draggingFromKey, slot.keyNum);
                          setDraggingFromKey(null);
                        }
                      }}
                      onClick={() => setSelectedKey(slot.keyNum)}
                      className={`relative overflow-hidden text-left rounded-xl border p-2.5 h-[84px] flex flex-col justify-between transition-all cursor-pointer select-none ${isDropTarget
                        ? 'border-[#0E6BA8] bg-sky-50 ring-2 ring-[#0E6BA8]/40 scale-[1.02]'
                        : isSel
                          ? has
                            ? 'border-[#0E6BA8] ring-2 ring-[#0E6BA8]/25 bg-sky-50/75 shadow-sm'
                            : 'border-[#0E6BA8] ring-2 ring-[#0E6BA8]/25 bg-white shadow-sm'
                          : has
                            ? !slot.enabled
                              ? 'border-amber-200 bg-amber-50/50 hover:border-amber-400 shadow-2xs cursor-grab active:cursor-grabbing'
                              : `${accent.cardBorder} bg-white ${accent.cardHover} shadow-2xs cursor-grab active:cursor-grabbing`
                            : 'border-dashed border-slate-300 bg-white/65 hover:border-[#0E6BA8]/40 hover:bg-sky-50/30'
                        }`}
                    >
                      {has && (
                        <span
                          className={`absolute inset-x-0 top-0 h-1 ${!slot.enabled ? 'bg-amber-400' : accent.topBar
                            }`}
                        />
                      )}
                      <div className="flex items-center justify-between gap-1 pt-0.5">
                        <span
                          className={`w-5 h-5 rounded-md inline-flex items-center justify-center text-[11px] font-extrabold shadow-2xs ${has
                            ? !slot.enabled
                              ? 'bg-amber-500 text-white'
                              : accent.badgeBg
                            : isSel
                              ? 'bg-[#0E6BA8] text-white'
                              : 'bg-slate-200 text-slate-600'
                            }`}
                        >
                          {slot.keyNum}
                        </span>
                        {has && (
                          <span
                            className={`text-[10.5px] font-extrabold ${slot.enabled ? accent.qtyText : 'text-amber-700'
                              }`}
                          >
                            ×{slot.qty}
                            {!slot.enabled ? ' 🔒' : ''}
                          </span>
                        )}
                      </div>
                      <div>
                        <p
                          className={`text-[11.5px] font-bold leading-snug line-clamp-2 ${has ? 'text-slate-900' : 'text-slate-400'
                            }`}
                        >
                          {has ? slot.productName : 'Trống'}
                        </p>
                        {has && slot.storeName && (
                          <p className="flex items-center gap-1 text-[10px] text-slate-500 truncate mt-0.5">
                            <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${accent.dot}`} />
                            <span className="truncate">{slot.storeName}</span>
                          </p>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Cột phải (6/12): Chi tiết phím + Chọn shop + Danh sách món */}
            <div className="lg:col-span-6 flex flex-col gap-2.5">
              {/* Thanh chỉnh phím đang chọn — min-h cố định tránh nhảy bố cục */}
              <div className="min-h-[54px] rounded-xl border border-sky-200/80 bg-gradient-to-r from-sky-50/85 via-white to-white px-3 py-2 flex flex-wrap items-center justify-between gap-2.5">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span
                      className={`rounded-md px-2 py-0.5 text-[11px] font-bold shrink-0 shadow-2xs ${currentSlot.productId
                        ? getStoreAccent(currentSlot.storeId).badgeBg
                        : 'bg-[#0E6BA8] text-white'
                        }`}
                    >
                      Phím {selectedKey}
                    </span>
                    <p className="text-xs font-bold text-slate-900 truncate">
                      {currentSlot.productId
                        ? currentSlot.productName
                        : 'Chưa gán món — bấm chọn hoặc kéo món bên dưới'}
                    </p>
                  </div>
                  {currentSlot.storeName && (
                    <p className="flex items-center gap-1.5 text-[11px] text-slate-500 mt-1 truncate">
                      <span
                        className={`w-1.5 h-1.5 rounded-full shrink-0 ${getStoreAccent(currentSlot.storeId).dot}`}
                      />
                      <span className="truncate">{currentSlot.storeName}</span>
                    </p>
                  )}
                </div>

                {currentSlot.productId && (
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        setSlots((prev) =>
                          prev.map((s) =>
                            s.keyNum === selectedKey
                              ? { ...s, qty: Math.max(1, s.qty - 1) }
                              : s,
                          ),
                        )
                      }
                      className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 cursor-pointer"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="w-6 text-center text-xs font-extrabold text-slate-900">
                      {currentSlot.qty}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setSlots((prev) =>
                          prev.map((s) =>
                            s.keyNum === selectedKey
                              ? { ...s, qty: Math.min(99, s.qty + 1) }
                              : s,
                          ),
                        )
                      }
                      className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      title={currentSlot.enabled ? 'Khóa phím' : 'Mở khóa phím'}
                      onClick={() =>
                        setSlots((prev) =>
                          prev.map((s) =>
                            s.keyNum === selectedKey
                              ? { ...s, enabled: !s.enabled }
                              : s,
                          ),
                        )
                      }
                      className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 cursor-pointer"
                    >
                      {currentSlot.enabled ? (
                        <Unlock className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Lock className="w-3.5 h-3.5 text-amber-600" />
                      )}
                    </button>
                    <button
                      type="button"
                      title="Xóa phím"
                      onClick={() =>
                        setSlots((prev) =>
                          prev.map((s) =>
                            s.keyNum === selectedKey
                              ? {
                                ...s,
                                productId: '',
                                productName: '',
                                storeId: '',
                                storeName: '',
                                qty: 1,
                                enabled: true,
                              }
                              : s,
                          ),
                        )
                      }
                      className="p-1.5 rounded-lg border border-rose-200 bg-white text-rose-600 hover:bg-rose-50 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>

              {/* Chọn cửa hàng + Tìm món trên 1 hàng gọn */}
              <div className="flex flex-col sm:flex-row gap-2">
                <div className="relative sm:w-56">
                  <span
                    className={`w-2 h-2 rounded-full absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none ${getStoreAccent(selectedStoreId).dot}`}
                  />
                  <select
                    value={selectedStoreId}
                    onChange={(e) => setSelectedStoreId(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white pl-7 pr-3 py-2 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#0E6BA8]/30 focus:border-[#0E6BA8]/50"
                  >
                    {stores.map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="relative flex-1">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder={`Tìm món gán vào Phím ${selectedKey}...`}
                    className="w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#0E6BA8]/30 focus:border-[#0E6BA8]/50"
                  />
                </div>
              </div>

              {/* Danh sách món 1 cột rộng rãi, chiều cao gọn vừa màn hình */}
              <div className="flex-1 min-h-[168px] max-h-[205px] overflow-y-auto rounded-xl border border-slate-200/90 divide-y divide-slate-100 bg-white shadow-2xs">
                {loadingProducts ? (
                  <p className="text-xs text-slate-500 text-center py-6">
                    Đang tải sản phẩm...
                  </p>
                ) : filteredProducts.length === 0 ? (
                  <p className="text-xs text-slate-500 text-center py-6">
                    Không tìm thấy sản phẩm phù hợp.
                  </p>
                ) : (
                  filteredProducts.map((p) => {
                    const pid = String(p.productId || p.id || '');
                    const oos = isProductOutOfStock(p);
                    const img = p.imageUrl || p.image;
                    const accent = getStoreAccent(selectedStoreId);
                    return (
                      <button
                        key={pid}
                        type="button"
                        draggable
                        onDragStart={() => {
                          setDraggingProduct(p);
                          setDraggingFromKey(null);
                        }}
                        onDragEnd={() => {
                          setDraggingProduct(null);
                          setDragOverKey(null);
                        }}
                        onClick={() => assignProduct(p)}
                        className="w-full flex items-center justify-between gap-3 px-3.5 py-2.5 text-left hover:bg-sky-50/60 transition-colors cursor-grab active:cursor-grabbing select-none"
                      >
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          {img ? (
                            <img
                              src={img}
                              alt={p.name || p.productName}
                              className="w-10 h-10 rounded-lg object-cover border border-slate-200/80 shrink-0"
                            />
                          ) : (
                            <div className="w-10 h-10 rounded-lg bg-slate-100 text-slate-400 flex items-center justify-center shrink-0">
                              <Package className="w-4 h-4" />
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-bold text-slate-900 truncate">
                                {p.name || p.productName}
                              </span>
                              {oos && (
                                <span className="shrink-0 rounded-full bg-rose-100 border border-rose-200/80 px-2 py-0.5 text-[10px] font-bold text-rose-700">
                                  Hết hàng
                                </span>
                              )}
                            </div>
                            <p className={`text-[11.5px] font-semibold ${accent.qtyText}`}>
                              {formatVnd(Number(p.price || 0))}
                            </p>
                          </div>
                        </div>
                        <span
                          className={`shrink-0 rounded-lg border px-2.5 py-1 text-[11px] font-bold transition-colors ${accent.chipBg} ${accent.chipBorder} ${accent.chipText}`}
                        >
                          + Phím {selectedKey}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>

              <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-slate-100">
                <p className="text-[11.5px] text-slate-500">
                  Bấm chọn món hoặc kéo thả trực tiếp vào ô phím bên trái.
                </p>
                <button
                  type="button"
                  disabled={saving || assignedCount === 0}
                  onClick={() => void handleSaveCustom()}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#0E6BA8] px-5 py-2.5 text-xs font-bold text-white shadow-sm shadow-[#0E6BA8]/25 hover:bg-[#0B5586] disabled:opacity-50 cursor-pointer"
                >
                  <Check className="w-4 h-4" />
                  <span>
                    {saving
                      ? 'Đang lưu...'
                      : `Lưu cấu hình (${assignedCount}/9 phím)`}
                  </span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
