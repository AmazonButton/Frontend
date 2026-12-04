export const RENTAL_STORE_EVENTS = ['RENTAL_CREATED', 'RENTAL_CASH_VISIT_CREATED', 'RENTAL_PAYMENT_CONFIRMED', 'RENTAL_CASH_COLLECTED', 'RENTAL_HANDOVER_COMPLETED', 'RENTAL_CANCELLED', 'RENTAL_REFUND_PENDING', 'RENTAL_REFUNDED', 'RENTAL_RETURN_REQUESTED'] as const;

export function rentalEventMessage(type: string) {
  return ({ RENTAL_REFUND_PENDING: 'Đã tiếp nhận lệnh hoàn cọc PayOS, đang chờ đối soát', RENTAL_REFUNDED: 'Đã hoàn tất hoàn cọc thuê nút (REFUNDED)', RENTAL_RETURN_REQUESTED: 'Khách gửi yêu cầu trả nút', RENTAL_CREATED: 'Có đơn đặt cọc nút bấm mới', RENTAL_CASH_VISIT_CREATED: 'Khách sẽ đến cửa hàng thanh toán tiền mặt và nhận nút', RENTAL_PAYMENT_CONFIRMED: 'Khách đã thanh toán chuyển khoản, chờ nhận nút', RENTAL_CASH_COLLECTED: 'Đã ghi nhận thu tiền mặt', RENTAL_HANDOVER_COMPLETED: 'Đã bàn giao nút cho khách', RENTAL_CANCELLED: 'Hợp đồng thuê nút đã hủy' } as Record<string, string>)[type] || 'Hợp đồng thuê nút vừa được cập nhật';
}

export function rentalOrderPayload(data: { packageId: string | number; monthsRented: number; addressId?: string; pickupStoreId?: string; paymentMethod?: string; recipientName?: string; recipientPhone?: string; deliveryAddress?: string; note?: string }) {
  if (!/^[1-9]\d*$/.test(String(data.pickupStoreId || ''))) throw new Error('Vui lòng chọn cửa hàng nhận nút hợp lệ.');
  if (!['PAYOS', 'CASH_STORE'].includes(data.paymentMethod || '')) throw new Error('Vui lòng chọn cách thanh toán.');
  return { packageId: Number(data.packageId) || data.packageId, monthsRented: Number(data.monthsRented) || 1,
    ...(data.addressId ? { addressId: data.addressId } : {}), pickupStoreId: data.pickupStoreId!, paymentMethod: data.paymentMethod as 'PAYOS' | 'CASH_STORE', recipientName: data.recipientName?.trim(), recipientPhone: data.recipientPhone?.trim(), deliveryAddress: data.deliveryAddress?.trim(), note: data.note?.trim() };
}

// Server pagination is authoritative; never present a partial result as a full list.
export function rentalStorePage(body: any, storeId: string) {
  if (body?.success === false || !Array.isArray(body?.data)) throw new Error('Chưa tải được danh sách hợp đồng.');
  const pagination = body.pagination;
  if (!pagination || !Number.isSafeInteger(Number(pagination.total)) || Number(pagination.total) < 0 || !Number.isSafeInteger(Number(pagination.totalPages)) || Number(pagination.totalPages) < 0) throw new Error('Thông tin phân trang hợp đồng chưa hợp lệ.');
  if (body.data.some((row: any) => String(row.fulfillmentStoreId ?? row.pickupStoreId ?? row.collectingStoreId ?? '') !== storeId)) throw new Error('Danh sách có hợp đồng không thuộc cửa hàng hiện tại.');
  return { items: body.data, total: Number(pagination.total), totalPages: Number(pagination.totalPages) };
}
