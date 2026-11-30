# TÀI LIỆU KHUYẾN NGHỊ NÂNG CẤP BACKEND: TÍNH NĂNG TỪ CHỐI TIẾP NHẬN ĐƠN HÀNG (ORDER REJECTION)

> **Mục đích:** Bàn giao chi tiết cho đội ngũ Backend để tối ưu luồng chủ cửa hàng từ chối tiếp nhận đơn hàng, lưu trữ lý do từ chối vào Database (`PostgreSQL`), và truyền tải lý do thời gian thực đến khách hàng qua Socket.IO & API.

---

## 1. TỔNG QUAN VẤN ĐỀ HIỆN TẠI

Hiện tại, phía **Frontend** đã xử lý hoàn chỉnh giao diện chọn/nhập lý do từ chối và hiển thị cho khách hàng. Tuy nhiên, Backend đang có **3 điểm nghẽn kỹ thuật** khiến lý do từ chối chưa được lưu vĩnh viễn vào DB và gặp lỗi khi gọi API:

### Vấn đề 1: Lỗi HTTP 400 (`property reason should not exist`)
- **Tệp:** `backend/src/orders/dto/update-order-status.dto.ts`
- **Nguyên nhân:** Backend bật `ValidationPipe({ whitelist: true, forbidNonWhitelisted: true })` trong `main.ts`. DTO `UpdateOrderStatusDto` hiện chỉ có duy nhất trường `status`. Khi Frontend gửi `{ status: 'REJECTED', reason: 'Hết món' }`, Backend từ chối request và trả về lỗi 400 Bad Request.

### Vấn đề 2: Lý do từ chối (`reason`) chưa được lưu vào Database
- **Tệp:** `backend/src/orders/orders.repository.ts` (hàm `cancelOrderAtomicTx`)
- **Nguyên nhân:** Hàm `cancelOrderAtomicTx(orderId, reason, ...)` nhận tham số `reason`, nhưng trong câu lệnh `tx.order.update`, Backend chỉ cập nhật `orderStatus: targetStatus` và `paymentStatus: 'REFUND_PENDING'`, **không hề lưu `reason` vào trường nào trong bảng `orders`**.
- **Điểm thuận lợi:** Bảng `orders` trong schema Prisma **đã có sẵn trường `failureNote` (`failure_note` text)** và DTO `OrderResponseDto` cũng đã map trường này. Chỉ cần lưu `reason` vào `failureNote`.

### Vấn đề 3: API `PATCH /orders/:id/status` đang hardcode lý do, thiếu `reason` trong Socket
- **Tệp:** `backend/src/orders/orders.service.ts` (hàm `updateOrderStatus`)
- **Nguyên nhân:** 
  1. Đang hardcode lý do: `newStatus === 'REJECTED' ? 'Cửa hàng từ chối tiếp nhận đơn' : 'Cập nhật hủy đơn'` thay vì nhận `reason` từ request body của chủ quán.
  2. Sự kiện Socket.IO `ORDER_STATUS_CHANGED` gửi đến khách hàng chỉ gửi `{ order, storeId, customerId }`, thiếu trường `reason`.

---

## 2. CHI TIẾT CÁC FILE CẦN CHỈNH SỬA & CODE GỢI Ý

### Bước 1: Bổ sung trường `reason` vào `UpdateOrderStatusDto`
- **File:** `backend/src/orders/dto/update-order-status.dto.ts`
- **Thay đổi:** Thêm `@IsOptional()` và `@IsString()` cho trường `reason`.

```typescript
// backend/src/orders/dto/update-order-status.dto.ts
import { IsNotEmpty, IsString, IsIn, IsOptional } from 'class-validator';
import { Transform } from 'class-transformer';

export class UpdateOrderStatusDto {
  @IsNotEmpty({ message: 'Trạng thái đơn hàng không được để trống' })
  @IsString()
  @Transform(({ value }) => {
    if (typeof value === 'string') {
      const trimmed = value.trim().toUpperCase();
      if (trimmed === 'OUT_FOR_DELIVERY') {
        return 'READY_FOR_DELIVERY';
      }
      return trimmed;
    }
    return value;
  })
  @IsIn([...VALID_ORDER_STATUSES], {
    message: `Trạng thái phải là một trong: ${VALID_ORDER_STATUSES.join(', ')}`,
  })
  status: OrderStatusType;

  // BỔ SUNG TRƯỜNG REASON TÙY CHỌN:
  @IsOptional()
  @IsString()
  reason?: string;
}
```

---

### Bước 2: Nhận `reason` và truyền vào `cancelOrderAtomicTx` trong `orders.service.ts`
- **File:** `backend/src/orders/orders.service.ts`
- **Vị trí:** Trong phương thức `updateOrderStatus`:

```typescript
// backend/src/orders/orders.service.ts
  async updateOrderStatus(orderId: string | number | bigint, newStatus: string, user?: any, reason?: string) {
    // ... (giữ nguyên logic kiểm tra quyền và kiểm tra trạng thái)

    let updated: any;
    if (newStatus === 'COMPLETED') {
      updated = await this.ordersRepo.completeOrderAtomicTx(targetOrderId);
    } else if (['CANCELLED', 'REJECTED'].includes(newStatus)) {
      // SỬ DỤNG REASON ĐƯỢC TRUYỀN LÊN TỪ CLIENT THAY VÌ HARDCODE:
      const finalReason = reason?.trim() || (newStatus === 'REJECTED' ? 'Cửa hàng từ chối tiếp nhận đơn' : 'Cập nhật hủy đơn');
      updated = await this.ordersRepo.cancelOrderAtomicTx(
        targetOrderId,
        finalReason,
        user?.userId || user?.id,
        newStatus as 'CANCELLED' | 'REJECTED',
      );
    } else {
      updated = await this.ordersRepo.transitionOrderStatusAtomicTx(
        targetOrderId,
        newStatus,
        user?.userId || user?.id,
        `Chuyển trạng thái sang ${newStatus}`,
      );
    }

    const formattedOrder = toOrderResponseDto(updated);
    
    // GỬI KÈM REASON TRONG SOCKET ĐỂ CLIENT NHẬN ĐƯỢC NGAY LẬP TỨC:
    const statusPayload = { 
      order: formattedOrder, 
      reason: reason || (newStatus === 'REJECTED' ? 'Cửa hàng từ chối tiếp nhận đơn' : undefined),
      storeId: order.storeId.toString(), 
      customerId: order.customerId ? order.customerId.toString() : null 
    };
    
    this.eventsGateway.emitToStore(order.storeId.toString(), 'ORDER_STATUS_CHANGED', statusPayload);
    if (order.customerId) {
      this.eventsGateway.emitToCustomer(order.customerId.toString(), 'ORDER_STATUS_CHANGED', statusPayload);
    }

    // ...
```

- **File Controller:** `backend/src/orders/orders.controller.ts`
- **Cập nhật:** Truyền `body.reason` vào `this.ordersService.updateOrderStatus`:
```typescript
  @Roles('STORE_OWNER', 'STORE_MANAGER', 'STAFF_ORDER', 'STAFF_DELIVERY', 'SYSTEM_ADMIN', 'SUPER_ADMIN')
  @Patch(':id/status')
  async updateStatus(@Param('id') id: string, @Body() body: UpdateOrderStatusDto, @Request() req: any) {
    const data = await this.ordersService.updateOrderStatus(id, body.status, req.user, body.reason);
    return { success: true, message: `Đã cập nhật trạng thái đơn: ${body.status}`, data };
  }
```

---

### Bước 3: Lưu `reason` vào Database trong `cancelOrderAtomicTx`
- **File:** `backend/src/orders/orders.repository.ts`
- **Vị trí:** Trong hàm `cancelOrderAtomicTx` (khoảng dòng 752):

```typescript
// backend/src/orders/orders.repository.ts
  async cancelOrderAtomicTx(
    orderId: bigint,
    reason: string = 'Khách hàng hủy đơn',
    userId?: any,
    targetStatus: 'CANCELLED' | 'REJECTED' = 'CANCELLED',
  ): Promise<any> {
    return this.prisma.$transaction(async (tx) => {
      // ... (giữ nguyên logic khóa dòng FOR UPDATE và hoàn tồn kho reserved_quantity)

      // CẬP NHẬT: Lưu reason vào failureNote để DB lưu trữ vĩnh viễn:
      const orderUpdateData: any = { 
        orderStatus: targetStatus,
        failureNote: reason || (targetStatus === 'REJECTED' ? 'Cửa hàng từ chối tiếp nhận' : 'Khách hàng hủy đơn'),
        failureReasonCode: targetStatus === 'REJECTED' ? 'STORE_REJECTED' : 'ORDER_CANCELLED',
      };

      if (order.payment_status === 'PAID') {
        orderUpdateData.paymentStatus = 'REFUND_PENDING';
      }

      await tx.order.update({
        where: { orderId },
        data: orderUpdateData,
      });

      // Lịch sử trạng thái và hoàn tồn kho sẽ tự động đồng bộ
      return this.findOrderByIdTx(tx, orderId);
    });
  }
```

---

## 3. LỢI ÍCH SAU KHI BACKEND ÁP DỤNG
1. **Lưu trữ dữ liệu bền vững (Persistent)**: Lý do từ chối của chủ cửa hàng được lưu trực tiếp vào bảng `orders` (cột `failure_note`), khách hàng xem lại lịch sử đơn hàng ở bất kỳ thiết bị nào (điện thoại, máy tính khác, đăng xuất đăng nhập lại) đều thấy chính xác lý do của quán.
2. **Không lỗi 400**: Frontend có thể thoải mái gửi `{ status: 'REJECTED', reason: '...' }` mà không bị `ValidationPipe` chặn.
3. **Đồng bộ Realtime**: Cả WebSockets (`ORDER_STATUS_CHANGED`, `ORDER_CANCELLED`) và FCM Push Notification đều gửi kèm chính xác nội dung lý do từ chối đến máy khách hàng.
