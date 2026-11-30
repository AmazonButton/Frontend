import { readDeliveryLocation, type DeliveryLocation } from './delivery-location';
import { geocodeGoong } from './goong-maps';

export interface StoreDistanceInfo {
  distanceKm: number | null;
  isNearby: boolean;
  isOutOfRange: boolean;
  formattedDistance: string;
  statusText: string;
}

export const MAX_DELIVERY_RADIUS_KM = 5.0;

// Earth Great-Circle Distance via Haversine Formula (accurate to 0.1 km)
export function calculateDistanceKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371; // Earth radius in km
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10;
}

// Approximate district centers for instant zero-latency fallback in Ho Chi Minh City & Hanoi
const DISTRICT_COORDINATE_FALLBACKS: Record<string, DeliveryLocation> = {
  'quan 1': { lat: 10.7769, lng: 106.7009 },
  'quận 1': { lat: 10.7769, lng: 106.7009 },
  'quan 3': { lat: 10.7844, lng: 106.6843 },
  'quận 3': { lat: 10.7844, lng: 106.6843 },
  'quan 4': { lat: 10.7601, lng: 106.7042 },
  'quận 4': { lat: 10.7601, lng: 106.7042 },
  'quan 5': { lat: 10.7554, lng: 106.6663 },
  'quận 5': { lat: 10.7554, lng: 106.6663 },
  'quan 7': { lat: 10.7327, lng: 106.7198 },
  'quận 7': { lat: 10.7327, lng: 106.7198 },
  'quan 10': { lat: 10.7745, lng: 106.6678 },
  'quận 10': { lat: 10.7745, lng: 106.6678 },
  'thu duc': { lat: 10.8494, lng: 106.7725 },
  'thủ đức': { lat: 10.8494, lng: 106.7725 },
  'quan 9': { lat: 10.8428, lng: 106.7944 },
  'quận 9': { lat: 10.8428, lng: 106.7944 },
  'binh thanh': { lat: 10.8106, lng: 106.697 },
  'bình thạnh': { lat: 10.8106, lng: 106.697 },
  'tan binh': { lat: 10.8015, lng: 106.6534 },
  'tân bình': { lat: 10.8015, lng: 106.6534 },
  'phu nhuan': { lat: 10.7992, lng: 106.6803 },
  'phú nhuận': { lat: 10.7992, lng: 106.6803 },
  'go vap': { lat: 10.8388, lng: 106.6653 },
  'gò vấp': { lat: 10.8388, lng: 106.6653 },
  'tan phu': { lat: 10.7915, lng: 106.628 },
  'tân phú': { lat: 10.7915, lng: 106.628 },
  'quan 12': { lat: 10.8672, lng: 106.6411 },
  'quận 12': { lat: 10.8672, lng: 106.6411 },
  'dong da': { lat: 21.0181, lng: 105.8299 },
  'đống đa': { lat: 21.0181, lng: 105.8299 },
  'cau giay': { lat: 21.0362, lng: 105.7906 },
  'cầu giấy': { lat: 21.0362, lng: 105.7906 },
  'hoan kiem': { lat: 21.0313, lng: 105.8524 },
  'hoàn kiếm': { lat: 21.0313, lng: 105.8524 },
};

function matchDistrictFallback(address: string): DeliveryLocation | null {
  const norm = address.toLowerCase();
  for (const [key, loc] of Object.entries(DISTRICT_COORDINATE_FALLBACKS)) {
    if (norm.includes(key)) {
      return loc;
    }
  }
  return null;
}

const memoryCoordsCache = new Map<string, DeliveryLocation>();

export async function resolveStoreCoordinates(store: {
  id?: string;
  storeId?: string;
  address?: string;
  latitude?: unknown;
  longitude?: unknown;
}): Promise<DeliveryLocation | null> {
  const storeId = String(store.storeId || store.id || '');
  const addr = (store.address || '').trim();

  // 1. Direct explicit coordinates
  const explicit = readDeliveryLocation(store.latitude, store.longitude);
  if (explicit) {
    if (storeId) memoryCoordsCache.set(storeId, explicit);
    return explicit;
  }

  // 2. Memory cache
  if (storeId && memoryCoordsCache.has(storeId)) {
    return memoryCoordsCache.get(storeId)!;
  }

  // 3. LocalStorage persistent cache
  if (typeof window !== 'undefined' && storeId) {
    try {
      const raw = localStorage.getItem(`sob_store_coords_${storeId}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        const loc = readDeliveryLocation(parsed.lat, parsed.lng);
        if (loc) {
          memoryCoordsCache.set(storeId, loc);
          return loc;
        }
      }
    } catch {}
  }

  // 4. Geocode using Goong Maps API
  const goongKey = (import.meta.env.VITE_GOONG_API_KEY || '').trim();
  if (goongKey && addr && addr.length >= 6) {
    try {
      const res = await geocodeGoong(goongKey, { address: addr });
      if (res.results && res.results.length > 0) {
        const pt = res.results[0].geometry.location;
        const loc = readDeliveryLocation(pt.lat(), pt.lng());
        if (loc) {
          memoryCoordsCache.set(storeId, loc);
          if (typeof window !== 'undefined' && storeId) {
            try {
              localStorage.setItem(`sob_store_coords_${storeId}`, JSON.stringify(loc));
            } catch {}
          }
          return loc;
        }
      }
    } catch {
      // Fall through to district heuristic
    }
  }

  // 5. District center heuristic fallback
  if (addr) {
    const fallback = matchDistrictFallback(addr);
    if (fallback) {
      if (storeId) memoryCoordsCache.set(storeId, fallback);
      return fallback;
    }
  }

  return null;
}

export function evaluateStoreDistance(
  customerLocation: DeliveryLocation | null,
  storeLocation: DeliveryLocation | null,
  maxKm: number = MAX_DELIVERY_RADIUS_KM
): StoreDistanceInfo {
  if (!customerLocation || !storeLocation) {
    return {
      distanceKm: null,
      isNearby: true,
      isOutOfRange: false,
      formattedDistance: '',
      statusText: '',
    };
  }

  const dist = calculateDistanceKm(
    customerLocation.lat,
    customerLocation.lng,
    storeLocation.lat,
    storeLocation.lng
  );

  const isNearby = dist <= maxKm;
  const isOutOfRange = !isNearby;

  return {
    distanceKm: dist,
    isNearby,
    isOutOfRange,
    formattedDistance: `${dist.toFixed(1)} km`,
    statusText: isNearby ? 'Trong phạm vi' : `Ngoài bán kính ${maxKm}km`,
  };
}
