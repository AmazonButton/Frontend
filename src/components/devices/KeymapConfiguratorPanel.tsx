import React, { useEffect, useMemo, useState } from 'react';
import { Check, Grid3x3, Lock, Minus, Plus, Search, SlidersHorizontal, Store, Trash2, Unlock } from 'lucide-react';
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
  new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND', maximumFractionDigits: 0 }).format(Number(amount) || 0);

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
            productName: String(km?.label ?? km?.product?.name ?? km?.productName ?? `Phím ${keyNum}`),
            price: Number(km?.product?.price ?? km?.price ?? 0),
            qty: Math.min(99, Math.max(1, Number(km?.quantity ?? km?.qty ?? 1) || 1)),
            enabled: km?.enabled !== false,
          };
          distinctStores.add(sid);
          loadedCount++;
        }

        const defaultSid =
          String(device?.activeStoreId || device?.storeId || parsedStores[0]?.id || '');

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
        const res = await api.get('/products', { params: { storeId: selectedStoreId, limit: 100 } });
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
      String(p?.name || p?.productName || '').toLowerCase().includes(q),
    );
  }, [products, search]);

  const currentSlot = slots[selectedKey - 1];
  const assignedCount = slots.filter((s) => s.productId && s.storeId).length;

  const fillFromStore = (switchToCustom: boolean) => {
    if (!selectedStoreId || products.length === 0) return;
    setSlots((prev) =>
      prev.map((slot, i) => {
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

  const assignProduct = (p: any) => {
    const pid = String(p?.productId || p?.id || '');
    if (!pid || !selectedStoreId) return;
    const pname = String(p?.name || p?.productName || 'Sản phẩm');
    const price = Number(p?.price || 0);

    setSlots((prev) => {
      const next = prev.map((s) =>
        s.keyNum === selectedKey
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
      const nextEmpty = next.find((s) => !s.productId && s.keyNum > selectedKey);
      if (nextEmpty) setSelectedKey(nextEmpty.keyNum);
      return next;
    });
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
      toast.success(`Đã áp dụng ${currentStoreName} (phím 1–${count} mặc định)! Bấm Đồng bộ Keymap (FFF6) hoặc đợi nút tự đồng bộ.`);
      await onSaved();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err?.message || 'Không thể lưu cấu hình.');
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
      toast.success(`Đã lưu cấu hình cá nhân hóa (${assigned.length}/9 phím)! Bấm Đồng bộ Keymap (FFF6) hoặc đợi nút tự đồng bộ.`);
      await onSaved();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err?.message || 'Không thể lưu keymap.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-xl border border-sky-200 bg-sky-50/40 p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Grid3x3 className="w-4 h-4 text-[#0E6BA8]" />
          <div>
            <p className="text-xs font-bold text-slate-900">
              Cấu hình 9 phím (Mặc định 1, 2, 3... / Cá nhân hóa 1–9)
            </p>
            <p className="text-[11px] text-slate-500">
              Mỗi cửa hàng mặc định chia sản phẩm 1, 2, 3... hoặc tự chọn từng phím theo ý khách hàng.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg bg-slate-200/80 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setIsCustomMode(false)}
              className={`px-3 py-1.5 rounded-md font-semibold transition-all cursor-pointer ${
                !isCustomMode
                  ? 'bg-white text-[#0E6BA8] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Mặc định (1, 2, 3...)
            </button>
            <button
              type="button"
              onClick={() => setIsCustomMode(true)}
              className={`px-3 py-1.5 rounded-md font-semibold transition-all cursor-pointer ${
                isCustomMode
                  ? 'bg-white text-[#0E6BA8] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Cá nhân hóa (1–9)
            </button>
          </div>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 cursor-pointer"
            >
              Thu gọn
            </button>
          )}
        </div>
      </div>

      {loadingInit ? (
        <p className="text-xs text-slate-500 py-4 text-center">Đang tải cửa hàng &amp; cấu hình...</p>
      ) : (
        <>
          {/* Store chips */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-700 mr-1">
              <Store className="w-3.5 h-3.5 text-[#0E6BA8]" />
              Cửa hàng:
            </span>
            {stores.map((st) => {
              const active = st.id === selectedStoreId;
              return (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setSelectedStoreId(st.id)}
                  className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#0E6BA8] text-white'
                      : 'bg-white border border-slate-200 text-slate-700 hover:border-[#0E6BA8]'
                  }`}
                >
                  {st.name}
                </button>
              );
            })}
          </div>

          {!isCustomMode ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold text-slate-800">
                  Bố cục mặc định · {currentStoreName}
                </p>
                <button
                  type="button"
                  onClick={() => fillFromStore(true)}
                  disabled={products.length === 0}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#0E6BA8] hover:underline disabled:opacity-40 cursor-pointer"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  Tùy chỉnh từ đây
                </button>
              </div>
              {loadingProducts ? (
                <p className="text-xs text-slate-500 py-4 text-center">Đang tải sản phẩm...</p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                  {Array.from({ length: 9 }, (_, i) => {
                    const p = products[i];
                    const oos = p ? isProductOutOfStock(p) : false;
                    return (
                      <div
                        key={i}
                        className={`rounded-xl border p-3 ${
                          !p
                            ? 'border-slate-200 bg-slate-100/70 text-slate-400'
                            : oos
                              ? 'border-rose-200 bg-rose-50/70'
                              : 'border-sky-200 bg-white'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <span className="rounded bg-[#0E6BA8] px-1.5 py-0.5 text-[10px] font-bold text-white">
                            Phím {i + 1}
                          </span>
                          {oos && (
                            <span className="text-[10px] font-bold text-rose-600">Hết hàng</span>
                          )}
                        </div>
                        <p className="font-bold text-slate-900 truncate">
                          {p ? p.name || p.productName : 'Trống'}
                        </p>
                        {p && (
                          <p className="text-[11px] font-semibold text-[#0E6BA8] mt-0.5">
                            {formatVnd(Number(p.price || 0))}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={saving || products.length === 0}
                  onClick={() => void handleSaveDefault()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0E6BA8] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0B5586] disabled:opacity-50 cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  {saving ? 'Đang lưu...' : `Áp dụng ${currentStoreName} (Phím 1–${Math.min(9, products.length)})`}
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold text-slate-800">
                  Chạm phím (1–9) để chọn &amp; gán món
                </p>
                <button
                  type="button"
                  onClick={() => fillFromStore(false)}
                  disabled={products.length === 0}
                  className="text-xs font-semibold text-[#0E6BA8] hover:underline disabled:opacity-40 cursor-pointer"
                >
                  Điền nhanh 1–9 theo shop
                </button>
              </div>

              {/* 3x3 Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                {slots.map((slot) => {
                  const isSel = slot.keyNum === selectedKey;
                  const has = Boolean(slot.productId && slot.storeId);
                  return (
                    <button
                      key={slot.keyNum}
                      type="button"
                      onClick={() => setSelectedKey(slot.keyNum)}
                      className={`text-left rounded-xl border p-3 transition-all cursor-pointer ${
                        isSel
                          ? 'border-[#0E6BA8] ring-2 ring-[#0E6BA8]/25 bg-sky-50'
                          : has
                            ? 'border-sky-200 bg-white hover:border-[#0E6BA8]/60'
                            : 'border-slate-200 bg-white/80 hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-center justify-between mb-1">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                            isSel ? 'bg-[#0E6BA8] text-white' : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          Phím {slot.keyNum}
                        </span>
                        {has && (
                          <span
                            className={`font-bold text-[11px] ${
                              slot.enabled ? 'text-[#0E6BA8]' : 'text-rose-600'
                            }`}
                          >
                            x{slot.qty}{!slot.enabled ? ' (Khóa)' : ''}
                          </span>
                        )}
                      </div>
                      <p className={`font-bold truncate ${has ? 'text-slate-900' : 'text-slate-400'}`}>
                        {has ? slot.productName : 'Trống'}
                      </p>
                      {has && slot.storeName && (
                        <p className="text-[11px] text-slate-500 truncate">{slot.storeName}</p>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Quick edit selected key */}
              {currentSlot.productId && (
                <div className="rounded-xl border border-sky-200 bg-white p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <p className="font-bold text-slate-900 truncate">
                      Phím {currentSlot.keyNum}: {currentSlot.productName}
                    </p>
                    <p className="text-[11px] text-slate-500">{currentSlot.storeName}</p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setSlots((prev) =>
                          prev.map((s) =>
                            s.keyNum === selectedKey ? { ...s, qty: Math.max(1, s.qty - 1) } : s,
                          ),
                        )
                      }
                      className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="w-6 text-center font-bold">{currentSlot.qty}</span>
                    <button
                      type="button"
                      onClick={() =>
                        setSlots((prev) =>
                          prev.map((s) =>
                            s.keyNum === selectedKey ? { ...s, qty: Math.min(99, s.qty + 1) } : s,
                          ),
                        )
                      }
                      className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      title={currentSlot.enabled ? 'Khóa phím' : 'Mở khóa phím'}
                      onClick={() =>
                        setSlots((prev) =>
                          prev.map((s) =>
                            s.keyNum === selectedKey ? { ...s, enabled: !s.enabled } : s,
                          ),
                        )
                      }
                      className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer"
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
                              ? { ...s, productId: '', productName: '', storeId: '', storeName: '', qty: 1, enabled: true }
                              : s,
                          ),
                        )
                      }
                      className="p-1.5 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}

              {/* Search & product picker */}
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={`Tìm món của ${currentStoreName} để gán vào Phím ${selectedKey}...`}
                  className="w-full rounded-lg border border-slate-200 bg-white pl-8 pr-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#0E6BA8]/30"
                />
              </div>

              <div className="max-h-56 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                {loadingProducts ? (
                  <p className="text-slate-500 col-span-full text-center py-4">Đang tải món...</p>
                ) : (
                  filteredProducts.map((p) => {
                    const pid = String(p.productId || p.id || '');
                    const oos = isProductOutOfStock(p);
                    return (
                      <button
                        key={pid}
                        type="button"
                        onClick={() => assignProduct(p)}
                        className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-2.5 text-left hover:border-[#0E6BA8] cursor-pointer"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="font-bold text-slate-900 truncate">
                              {p.name || p.productName}
                            </span>
                            {oos && (
                              <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-700">
                                Hết hàng
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-500">
                            {formatVnd(Number(p.price || 0))}
                          </p>
                        </div>
                        <span className="shrink-0 rounded-md bg-sky-50 px-2 py-1 text-[11px] font-bold text-[#0E6BA8]">
                          + Phím {selectedKey}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={saving || assignedCount === 0}
                  onClick={() => void handleSaveCustom()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0E6BA8] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0B5586] disabled:opacity-50 cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  {saving ? 'Đang lưu...' : `Lưu cấu hình cá nhân hóa (${assignedCount}/9)`}
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};
