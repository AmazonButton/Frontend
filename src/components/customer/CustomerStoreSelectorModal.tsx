import React, { useCallback, useEffect, useState, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { MapPin, Search, Store, X, Check, Navigation } from 'lucide-react';
import { api } from '../../services/api';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';
import { readDeliveryLocation, type DeliveryLocation } from '../../services/delivery-location';
import { resolveStoreCoordinates, evaluateStoreDistance, type StoreDistanceInfo } from '../../services/store-distance';

export interface StoreItem {
  id: string;
  name: string;
  code: string;
  ownerName: string;
  phone: string;
  address: string;
  district: string;
  distanceKm: number;
  deliveryMinutes: string;
  rating: number;
  ordersCount: number;
  openHours: string;
  categories: string[];
  featuredProducts: { name: string; price: string }[];
  isVerified: boolean;
  latitude?: number;
  longitude?: number;
  distanceInfo?: StoreDistanceInfo;
}

const toStoreItem = (store: any): StoreItem => ({
  id: String(store.storeId || store.id),
  name: store.name || 'Cửa hàng',
  code: store.code || store.storeCode || String(store.storeId || store.id),
  ownerName: store.ownerName || '',
  phone: store.phone || '',
  address: store.address || '',
  district: store.district || '',
  distanceKm: Number(store.distanceKm || 0),
  deliveryMinutes: store.deliveryMinutes || '—',
  rating: Number(store.rating || 0),
  ordersCount: Number(store.ordersCount || 0),
  openHours: store.openHours || '—',
  categories: store.categories || [],
  featuredProducts: store.featuredProducts || [],
  isVerified: Boolean(store.isVerified),
  latitude: store.latitude != null ? Number(store.latitude) : undefined,
  longitude: store.longitude != null ? Number(store.longitude) : undefined,
});

interface Props {
  isOpen: boolean;
  onClose: () => void;
  currentStoreCode?: string;
  onStoreSelected: (store: StoreItem) => void;
  customerLocation?: DeliveryLocation | null;
}

export const CustomerStoreSelectorModal: React.FC<Props> = ({
  isOpen,
  onClose,
  currentStoreCode,
  onStoreSelected,
  customerLocation: propCustomerLocation,
}) => {
  const [search, setSearch] = useState('');
  const [stores, setStores] = useState<StoreItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [resolvedCustomerLocation, setResolvedCustomerLocation] = useState<DeliveryLocation | null>(null);
  const [storeDistances, setStoreDistances] = useState<Record<string, StoreDistanceInfo>>({});
  const [onlyNearbyFilter, setOnlyNearbyFilter] = useState(false);
  const [savedAddresses, setSavedAddresses] = useState<any[]>([]);
  const [selectedAddressId, setSelectedAddressId] = useState<string>('');

  useBodyScrollLock(isOpen);

  // 1. Resolve Customer Delivery Location (from prop, or default saved address)
  useEffect(() => {
    if (!isOpen) return;

    if (propCustomerLocation) {
      setResolvedCustomerLocation(propCustomerLocation);
    }

    // Try reading from user profile / default address
    api.get('/customer-addresses')
      .then(async (res) => {
        const list = res.data?.data ?? res.data ?? [];
        if (Array.isArray(list) && list.length > 0) {
          setSavedAddresses(list);
          const def = list.find((a: any) => a.isDefault || a.is_default) || list[0];
          const defId = String(def.id || def.addressId || def.customerAddressId);
          setSelectedAddressId(defId);

          if (!propCustomerLocation) {
            let lat = Number(def.latitude ?? def.lat);
            let lng = Number(def.longitude ?? def.lng);
            if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) {
              const text = def.addressDetail || def.fullAddress || [def.streetAddress, def.ward, def.district, def.city].filter(Boolean).join(', ') || '';
              const resolved = await resolveStoreCoordinates({ address: text });
              if (resolved) {
                lat = resolved.lat;
                lng = resolved.lng;
              }
            }
            const loc = readDeliveryLocation(lat, lng);
            if (loc) {
              setResolvedCustomerLocation(loc);
            }
          }
        }
      })
      .catch(() => {});
  }, [isOpen, propCustomerLocation]);

  const handleSelectModalAddress = async (addrId: string) => {
    setSelectedAddressId(addrId);
    const target = savedAddresses.find((a) => String(a.id || a.addressId || a.customerAddressId) === addrId);
    if (!target) return;
    let lat = Number(target.latitude ?? target.lat);
    let lng = Number(target.longitude ?? target.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) {
      const text = target.addressDetail || target.fullAddress || [target.streetAddress, target.ward, target.district, target.city].filter(Boolean).join(', ') || '';
      const resolved = await resolveStoreCoordinates({ address: text });
      if (resolved) {
        lat = resolved.lat;
        lng = resolved.lng;
      }
    }
    const loc = readDeliveryLocation(lat, lng);
    setResolvedCustomerLocation(loc);
  };

  // 2. Load Active Stores
  const load = useCallback(async (term = '') => {
    setLoading(true);
    setError('');
    try {
      const res = await api.get('/stores', { params: { search: term || undefined, limit: 50 } });
      const raw = res.data?.data?.items || res.data?.data || [];
      const mapped = Array.isArray(raw) ? raw.map(toStoreItem) : [];
      setStores(mapped);
    } catch (e: any) {
      setError(e.response?.data?.message || 'Không thể tải danh sách cửa hàng.');
      setStores([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isOpen) {
      load();
    }
  }, [isOpen, load]);

  // 3. Compute distance for each store whenever stores or customerLocation changes
  useEffect(() => {
    if (!stores.length || !resolvedCustomerLocation) return;

    let active = true;
    const calculateAll = async () => {
      const distanceMap: Record<string, StoreDistanceInfo> = {};
      for (const store of stores) {
        const coords = await resolveStoreCoordinates(store);
        if (coords) {
          distanceMap[store.id] = evaluateStoreDistance(resolvedCustomerLocation, coords);
        }
      }
      if (active) {
        setStoreDistances(distanceMap);
      }
    };

    void calculateAll();
    return () => {
      active = false;
    };
  }, [stores, resolvedCustomerLocation]);

  // 4. Sort and filter stores (nearby first if distance is known)
  const sortedStores = useMemo(() => {
    let list = [...stores];

    if (onlyNearbyFilter) {
      list = list.filter((s) => {
        const dist = storeDistances[s.id];
        return dist ? dist.isNearby : true;
      });
    }

    if (resolvedCustomerLocation) {
      list.sort((a, b) => {
        const distA = storeDistances[a.id]?.distanceKm ?? 999;
        const distB = storeDistances[b.id]?.distanceKm ?? 999;
        return distA - distB;
      });
    }

    return list;
  }, [stores, storeDistances, onlyNearbyFilter, resolvedCustomerLocation]);

  if (!isOpen) return null;

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 responsive-modal overflow-y-auto">
      <button
        type="button"
        aria-label="Đóng"
        onClick={onClose}
        className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs transition-opacity"
      />

      <section className="relative w-full max-w-xl overflow-hidden rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 shadow-2xl flex flex-col max-h-[85vh]">
        {/* Modal Header */}
        <header className="flex items-center justify-between border-b border-slate-100 dark:border-zinc-800 px-5 py-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#0D9488]">
                Mạng lưới cửa hàng
              </span>
              {resolvedCustomerLocation && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 text-[10.5px] font-medium text-emerald-700 dark:text-emerald-300 border border-emerald-200/60 dark:border-emerald-800/40">
                  <Navigation className="w-2.5 h-2.5" />
                  Đã định vị địa chỉ
                </span>
              )}
            </div>
            <h2 className="mt-0.5 text-base font-bold text-slate-900 dark:text-white">
              Chọn cửa hàng phục vụ
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-zinc-800 transition cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        {/* Search & Filter Bar */}
        <div className="px-5 pt-4 pb-2 border-b border-slate-100 dark:border-zinc-800/80 space-y-2.5">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void load(search);
            }}
            className="flex gap-2"
          >
            <div className="relative flex-1">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input name="customerstoreselectormodal-tim-theo-ten-cua-hang-hoac-d-1"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Tìm theo tên cửa hàng hoặc địa chỉ..."
                className="w-full rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-900 py-2 pl-9 pr-3 text-xs outline-none focus:border-[#0D9488] dark:focus:border-[#287DA8] transition"
              />
            </div>
            <button
              type="submit"
              className="rounded-lg bg-[#0D9488] hover:bg-[#0b5382] px-3.5 text-xs font-semibold text-white transition cursor-pointer"
            >
              Tìm
            </button>
          </form>

          {/* Saved address selector for multi-address customers */}
          {savedAddresses.length > 1 && (
            <div className="flex items-center justify-between gap-2 pt-0.5 text-xs">
              <div className="flex items-center gap-1.5 min-w-0 flex-1">
                <MapPin className="w-3.5 h-3.5 text-[#0D9488] shrink-0" />
                <span className="text-slate-400 shrink-0 text-[11px]">Đo từ:</span>
                <select name="customerstoreselectormodal-select-2"
                  value={selectedAddressId}
                  onChange={(e) => void handleSelectModalAddress(e.target.value)}
                  className="rounded-md border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-2 py-1 text-[11px] font-medium text-slate-800 dark:text-zinc-200 outline-none focus:border-[#0D9488] cursor-pointer max-w-[260px] truncate"
                  title="Chọn địa chỉ để tính lại khoảng cách tới từng cửa hàng"
                >
                  {savedAddresses.map((a) => {
                    const aId = String(a.id || a.addressId || a.customerAddressId);
                    const aText = a.addressDetail || a.fullAddress || a.recipientName || 'Địa chỉ';
                    return (
                      <option key={aId} value={aId}>
                        {a.isDefault ? '⭐ [Mặc định] ' : ''}{aText}
                      </option>
                    );
                  })}
                </select>
              </div>
            </div>
          )}

          {/* Quick filter pill */}
          {resolvedCustomerLocation && (
            <div className="flex items-center justify-between text-xs">
              <button
                type="button"
                onClick={() => setOnlyNearbyFilter(!onlyNearbyFilter)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium transition cursor-pointer ${
                  onlyNearbyFilter
                    ? 'bg-[#0D9488] text-white shadow-xs'
                    : 'bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300 hover:bg-slate-200/80'
                }`}
              >
                <MapPin className="w-3 h-3" />
                <span>Chỉ hiện quán trong bán kính giao (≤ 5km)</span>
              </button>
              <span className="text-[11px] text-slate-400 tabular-nums">
                {sortedStores.length} cửa hàng
              </span>
            </div>
          )}
        </div>

        {/* Store List */}
        <div className="p-5 flex-1 overflow-y-auto space-y-2">
          {error && <p className="text-xs text-rose-600 mb-2">{error}</p>}

          {loading ? (
            <div className="py-12 text-center text-xs text-slate-500">
              Đang tải danh sách cửa hàng...
            </div>
          ) : sortedStores.length ? (
            sortedStores.map((store) => {
              const isSelected = currentStoreCode === store.code;
              const dist = storeDistances[store.id];

              return (
                <button
                  type="button"
                  key={store.id}
                  onClick={() => {
                    onStoreSelected({
                      ...store,
                      distanceInfo: dist,
                    });
                    onClose();
                  }}
                  className={`flex w-full items-start justify-between gap-3 rounded-xl border p-3.5 text-left transition-all cursor-pointer ${
                    isSelected
                      ? 'border-[#0D9488] bg-sky-50/70 dark:bg-sky-950/20 ring-1 ring-[#0D9488]/30 shadow-xs'
                      : 'border-slate-200/80 dark:border-zinc-800 hover:border-slate-300 dark:hover:border-zinc-700 hover:bg-slate-50/60 dark:hover:bg-zinc-900/50'
                  }`}
                >
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <div className="rounded-lg bg-[#0D9488]/10 dark:bg-sky-950/40 p-2 text-[#0D9488] shrink-0 mt-0.5">
                      <Store className="h-4 w-4" />
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <p className="truncate text-xs font-bold text-slate-900 dark:text-zinc-100">
                          {store.name}
                        </p>
                        <span className="text-[10px] bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-400 px-1.5 py-0.2 rounded font-medium tabular-nums">
                          {store.code}
                        </span>
                      </div>

                      <p className="mt-1 flex items-start gap-1 text-[11px] text-slate-500 dark:text-zinc-400 line-clamp-1">
                        <MapPin className="h-3 w-3 shrink-0 mt-0.5 text-slate-400" />
                        <span>{store.address || 'Chưa cập nhật địa chỉ'}</span>
                      </p>

                      {/* Distance & Delivery Range Status Badge */}
                      {dist && dist.distanceKm !== null && (
                        <div className="mt-2 flex items-center gap-2">
                          {dist.isNearby ? (
                            <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200/80 dark:border-emerald-800/60 px-2 py-0.5 rounded-md tabular-nums">
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 inline-block" />
                              Cách {dist.distanceKm.toFixed(1)} km · Trong phạm vi giao hàng
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[10.5px] font-medium text-slate-600 dark:text-zinc-400 bg-slate-50 dark:bg-zinc-800/80 border border-slate-200 dark:border-zinc-700 px-2 py-0.5 rounded-md tabular-nums">
                              <span className="w-1.5 h-1.5 rounded-full bg-amber-500 inline-block" />
                              Cách {dist.distanceKm.toFixed(1)} km · Ngoài bán kính 5km
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {isSelected && (
                    <div className="h-5 w-5 rounded-full bg-[#0D9488] text-white flex items-center justify-center shrink-0 mt-1 shadow-xs">
                      <Check className="w-3 h-3 stroke-[2.5]" />
                    </div>
                  )}
                </button>
              );
            })
          ) : (
            <p className="py-10 text-center text-xs text-slate-500">
              Không tìm thấy cửa hàng phù hợp.
            </p>
          )}
        </div>
      </section>
    </div>,
    document.body
  );
};
