import { BadRequestException } from '@nestjs/common';

function coordinates(point: any): { lat: number; lng: number } | null {
  if (point?.latitude == null || point?.longitude == null
    || String(point.latitude).trim() === '' || String(point.longitude).trim() === '') return null;
  const lat = Number(point.latitude);
  const lng = Number(point.longitude);
  return Number.isFinite(lat) && Number.isFinite(lng)
    && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}

/** Only persisted customer/store coordinates may be passed to this check. */
export function assertRentalPickupWithinRadius(address: any, store: any): void {
  const customer = coordinates(address);
  if (!customer) {
    throw new BadRequestException({ errorCode: 'RENTAL_CUSTOMER_GPS_REQUIRED',
      message: 'Bạn chưa cập nhật vị trí GPS. Vui lòng cập nhật tọa độ GPS cho địa chỉ đặt nút trước khi đăng ký thuê.' });
  }
  const pickup = coordinates(store);
  if (!pickup) {
    throw new BadRequestException({ errorCode: 'RENTAL_STORE_GPS_REQUIRED',
      message: 'Cửa hàng chưa cập nhật vị trí GPS. Vui lòng chọn cửa hàng khác.' });
  }
  const radians = (value: number) => value * Math.PI / 180;
  const a = Math.sin(radians(pickup.lat - customer.lat) / 2) ** 2
    + Math.cos(radians(customer.lat)) * Math.cos(radians(pickup.lat))
    * Math.sin(radians(pickup.lng - customer.lng) / 2) ** 2;
  const distanceKm = 6371 * 2 * Math.atan2(Math.sqrt(Math.min(1, a)), Math.sqrt(Math.max(0, 1 - a)));
  if (distanceKm > 5) {
    throw new BadRequestException({ errorCode: 'RENTAL_PICKUP_OUTSIDE_RADIUS',
      message: 'Chỉ được đăng ký nhận nút tại cửa hàng trong bán kính 5 km từ địa chỉ đặt nút của bạn.' });
  }
}
