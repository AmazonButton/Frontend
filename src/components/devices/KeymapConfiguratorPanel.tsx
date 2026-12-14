import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Grid3x3,
  Lock,
  Minus,
  Package,
  Plus,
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
  onClose?: () => void;
}

const formatVnd = (amount: number) =>
  new Intl.NumberFormat('vi-VN', {
    style: 'currency',
    currency: 'VND',
    maximumFractionDigits: 0,
  }).format(Number(amount) || 0);

export const KeymapConfiguratorPanel: React.FC<KeymapConfiguratorPanelProps> = ({
  device,
  onSaved,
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
  const [search, setSearch] = useState('');
  const [dragOverKey, setDragOverKey] = useState<number | null>(null);
  const [draggingFromKey, setDraggingFromKey] = useState<number | null>(null);
  const [draggingProduct, setDraggingProduct] = useState<any | null>(null);
  const [slots, setSlots] = useState<KeySlotDraft[]>(() =>
    Array.from({ length: 9 }, (_, i) => ({
      keyNum: i + 1,
      storeId: '',
      storeName: '',
      productId: '',
      productName: '',
      price: 0,
      qty: 1,
      enabled: true,
    })),
  );

  useEffect(() => {
    let active = true;
    const init = async () => {
      setLoadingInit(true);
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

        const nextSlots: KeySlotDraft[] = Array.from({ length: 9 }, (_, i) => ({
          keyNum: i + 1,
          storeId: '',
          storeName: '',
          productId: '',
          productName: '',
          price: 0,
          qty: 1,
          enabled: true,
        }));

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

        const defaultSid = String(
          device?.activeStoreId || device?.storeId || parsedStores[0]?.id || '',
        );

        if (!active) return;
        setStores(parsedStores);
        setSlots(nextSlots);
        setSelectedStoreId(defaultSid);
        setIsCustomMode(distinctStores.size > 1 || loadedCount > 0);
      } catch {
        toast.error('Không thể tải danh sách cửa hàng.');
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
      setLoadingProducts(true);
      try {
        const res = await api.get('/products', {
          params: { storeId: selectedStoreId, limit: 100 },
        });
        const list = Array.isArray(res.data?.data)
          ? res.data.data
          : Array.isArray(res.data?.data?.items)
            ? res.data.data.items
            : [];
        if (active) setProducts(list);
      } catch {
        if (active) setProducts([]);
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
        `Đã áp dụng ${currentStoreName} (phím 1–${count} mặc định)! Bấm Đồng bộ Keymap (FFF6) hoặc đợi nút tự đồng bộ.`,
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
        `Đã lưu cấu hình cá nhân hóa (${assigned.length}/9 phím)! Bấm Đồng bộ Keymap (FFF6) hoặc đợi nút tự đồng bộ.`,
      );
      await onSaved();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err?.message || 'Không thể lưu keymap.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
      {/* Header gọn 1 hàng */}
      <div className="border-b border-slate-100 px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-[#0E6BA8]/10 text-[#0E6BA8] flex items-center justify-center shrink-0">
            <Grid3x3 className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900 leading-tight">
              Cấu hình 9 phím (1–9)
            </h3>
            <p className="text-[11.5px] text-slate-500">
              Mặc định chia đều theo cửa hàng hoặc cá nhân hóa từng phím
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="inline-flex rounded-lg bg-slate-100 p-1 text-xs">
            <button
              type="button"
              onClick={() => setIsCustomMode(false)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-semibold transition-all whitespace-nowrap cursor-pointer ${
                !isCustomMode
                  ? 'bg-white text-[#0E6BA8] shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Store className="w-3.5 h-3.5" />
              <span>Mặc định 1–9</span>
            </button>
            <button
              type="button"
              onClick={() => setIsCustomMode(true)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md font-semibold transition-all whitespace-nowrap cursor-pointer ${
                isCustomMode
                  ? 'bg-white text-[#0E6BA8] shadow-2xs'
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
              className="p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50 hover:text-slate-700 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      <div className="p-5">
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
                  return (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => setSelectedStoreId(st.id)}
                      className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
                        active
                          ? 'bg-[#0E6BA8] text-white shadow-2xs'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200/70'
                      }`}
                    >
                      {st.name}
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
                  return (
                    <div
                      key={i}
                      className={`rounded-xl border p-3.5 ${
                        !p
                          ? 'border-dashed border-slate-200 bg-slate-50/60 text-slate-400'
                          : oos
                            ? 'border-rose-200 bg-rose-50/50'
                            : 'border-slate-200 bg-white'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <span
                          className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${
                            p ? 'bg-[#0E6BA8] text-white' : 'bg-slate-200 text-slate-500'
                          }`}
                        >
                          Phím {i + 1}
                        </span>
                        {oos ? (
                          <span className="rounded bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                            Hết hàng
                          </span>
                        ) : p ? (
                          <span className="font-bold text-[#0E6BA8]">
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

            <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-100">
              <p className="text-[11.5px] text-slate-500">
                Trên nút bấm cứng, bấm phím <span className="font-bold text-slate-700">C</span> để đổi nhanh giữa các cửa hàng.
              </p>
              <button
                type="button"
                disabled={saving || products.length === 0}
                onClick={() => void handleSaveDefault()}
                className="inline-flex items-center gap-2 rounded-xl bg-[#0E6BA8] px-5 py-2.5 text-xs font-bold text-white hover:bg-[#0B5586] disabled:opacity-50 cursor-pointer shrink-0"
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
        ) : (
          /* MODE 2: CÁ NHÂN HÓA RIÊNG (2 CỘT SẠCH SẼ, CÂN ĐỐI) */
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Cột trái (5/12): Bàn phím 3x3 */}
            <div className="lg:col-span-5 rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <span className="text-xs font-bold text-slate-800 block">
                    Bàn phím nút ({assignedCount}/9 đã gán)
                  </span>
                  <span className="text-[10.5px] text-slate-500">
                    Kéo món thả vào phím hoặc kéo giữa các phím để đổi chỗ
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => fillFromStore(false)}
                  disabled={products.length === 0}
                  className="text-[11px] font-semibold text-[#0E6BA8] hover:underline disabled:opacity-40 cursor-pointer shrink-0"
                >
                  Điền nhanh từ shop
                </button>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                {slots.map((slot) => {
                  const isSel = slot.keyNum === selectedKey;
                  const has = Boolean(slot.productId && slot.storeId);
                  const isDropTarget = dragOverKey === slot.keyNum;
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
                      className={`text-left rounded-xl border p-2.5 h-[94px] flex flex-col justify-between transition-all cursor-pointer select-none ${
                        isDropTarget
                          ? 'border-[#0E6BA8] bg-sky-50 ring-2 ring-[#0E6BA8]/40 scale-[1.02]'
                          : isSel
                            ? 'border-[#0E6BA8] ring-2 ring-[#0E6BA8]/20 bg-white shadow-sm'
                            : has
                              ? 'border-slate-200 bg-white hover:border-[#0E6BA8]/60 shadow-2xs cursor-grab active:cursor-grabbing'
                              : 'border-dashed border-slate-300 bg-white/60 hover:border-slate-400'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span
                          className={`w-5 h-5 rounded-md inline-flex items-center justify-center text-[11px] font-extrabold ${
                            isSel
                              ? 'bg-[#0E6BA8] text-white'
                              : has
                                ? 'bg-slate-900 text-white'
                                : 'bg-slate-200 text-slate-600'
                          }`}
                        >
                          {slot.keyNum}
                        </span>
                        {has && (
                          <span
                            className={`text-[10.5px] font-extrabold ${
                              slot.enabled ? 'text-[#0E6BA8]' : 'text-rose-600'
                            }`}
                          >
                            ×{slot.qty}
                            {!slot.enabled ? ' 🔒' : ''}
                          </span>
                        )}
                      </div>
                      <div>
                        <p
                          className={`text-[11.5px] font-bold leading-snug line-clamp-2 ${
                            has ? 'text-slate-900' : 'text-slate-400'
                          }`}
                        >
                          {has ? slot.productName : 'Trống'}
                        </p>
                        {has && slot.storeName && (
                          <p className="text-[10px] text-slate-500 truncate mt-0.5">
                            {slot.storeName}
                          </p>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Cột phải (7/12): Chi tiết phím + Chọn shop + Danh sách món thoáng 1 cột */}
            <div className="lg:col-span-7 space-y-3.5">
              {/* Thanh chỉnh phím đang chọn */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="rounded-md bg-[#0E6BA8] px-2 py-0.5 text-[11px] font-bold text-white shrink-0">
                      Phím {selectedKey}
                    </span>
                    <p className="text-xs font-bold text-slate-900 truncate">
                      {currentSlot.productId
                        ? currentSlot.productName
                        : 'Chưa gán món — bấm chọn món bên dưới'}
                    </p>
                  </div>
                  {currentSlot.storeName && (
                    <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                      {currentSlot.storeName}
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
                    <span className="w-6 text-center text-xs font-extrabold">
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
                <select
                  value={selectedStoreId}
                  onChange={(e) => setSelectedStoreId(e.target.value)}
                  className="sm:w-52 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#0E6BA8]/30"
                >
                  {stores.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.name}
                    </option>
                  ))}
                </select>
                <div className="relative flex-1">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder={`Tìm món gán vào Phím ${selectedKey}...`}
                    className="w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#0E6BA8]/30"
                  />
                </div>
              </div>

              {/* Danh sách món 1 cột rộng rãi, không bị cắt chữ */}
              <div className="max-h-60 overflow-y-auto rounded-xl border border-slate-200 divide-y divide-slate-100 bg-white">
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
                        className="w-full flex items-center justify-between gap-3 px-3.5 py-2.5 text-left hover:bg-sky-50/50 transition-colors cursor-grab active:cursor-grabbing select-none"
                      >
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          {img ? (
                            <img
                              src={img}
                              alt={p.name || p.productName}
                              className="w-10 h-10 rounded-lg object-cover border border-slate-100 shrink-0"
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
                                <span className="shrink-0 rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-700">
                                  Hết hàng
                                </span>
                              )}
                            </div>
                            <p className="text-[11.5px] font-semibold text-[#0E6BA8]">
                              {formatVnd(Number(p.price || 0))}
                            </p>
                          </div>
                        </div>
                        <span className="shrink-0 rounded-lg bg-sky-50 border border-sky-200 px-2.5 py-1 text-[11px] font-bold text-[#0E6BA8]">
                          + Phím {selectedKey}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>

              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  disabled={saving || assignedCount === 0}
                  onClick={() => void handleSaveCustom()}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#0E6BA8] px-5 py-2.5 text-xs font-bold text-white hover:bg-[#0B5586] disabled:opacity-50 cursor-pointer"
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
