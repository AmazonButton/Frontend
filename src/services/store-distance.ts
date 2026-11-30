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

const memoryCoordsCache = new Map<string, { point: DeliveryLocation; expiresAt: number }>();
const COORDINATE_CACHE_TTL = 5 * 60 * 1000;

export async function resolveStoreCoordinates(store: {
  id?: string;
  storeId?: string;
  address?: string;
  latitude?: unknown;
  longitude?: unknown;
}): Promise<DeliveryLocation | null> {
  const explicit = readDeliveryLocation(store.latitude, store.longitude);
  if (explicit && (explicit.lat !== 0 || explicit.lng !== 0)) return explicit;
  const address = (store.address || '').trim();
  if (address.length < 6) return null;
  // Do not reuse legacy localStorage coordinates: they were keyed only by store
  // ID and could survive an address change indefinitely.
  const cacheKey = String(store.storeId || store.id || '') + ':' + address;
  const cached = memoryCoordsCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.point;
  const key = (import.meta.env.VITE_GOONG_API_KEY || '').trim();
  if (!key) return null;
  try {
    const response = await geocodeGoong(key, { address });
    const result = response.results?.[0]?.geometry.location;
    const point = result ? readDeliveryLocation(result.lat(), result.lng()) : null;
    if (point && (point.lat !== 0 || point.lng !== 0)) {
      memoryCoordsCache.set(cacheKey, { point, expiresAt: Date.now() + COORDINATE_CACHE_TTL });
      return point;
    }
  } catch { /* Unknown coordinates must not be presented as a real distance. */ }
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
