# Yêu cầu Backend: Cửa hàng tạo hợp đồng thuê nút & gắn nút kích hoạt cho khách hàng

- **Ngày**: 04/12/2026
- **Commit Backend tham chiếu**: `d1d800d` (`origin/main`)
- **Màn hình Frontend đã dựng sẵn**:
  - `src/pages/store/StoreButtonOrdersPage.tsx` (Form tạo hợp đồng thuê nút tại cửa hàng + tick thanh toán tiền cọc tại cửa hàng / QR PayOS)
  - `src/components/store/StoreRentalContractDialog.tsx` (Chọn nút trong kho cửa hàng & bấm kích hoạt cho hợp đồng đã thanh toán cọc)
  - `src/services/rentals.service.ts` (`createStoreRental`, `handoverAndActivateStoreRental`)

---

## 1. Bối cảnh & Khoảng trống hiện tại trên Backend (`d1d800d`)

1. **`POST /api/v1/rentals/order`** (`rentals.controller.ts`) hiện chặn cứng `if (!req.user.customerProfileId) throw ForbiddenException`, nên `STORE_OWNER` / `STORE_MANAGER` không thể tạo hợp đồng thuê nút hộ khách hàng đến trực tiếp cửa hàng.
2. **`POST /api/v1/stores/:storeId/rentals/:rentalId/confirm-cash-collection`** (`store-cash.controller.ts`) hiện bắt buộc phải có `chargeId` và `voucherToken` (64 ký tự hex) do tài khoản `CUSTOMER` tự gọi `POST /rentals/:rentalId/cash-vouchers` tạo ra. Khi cửa hàng tạo hợp đồng tại quầy, khách không cần tự thao tác tạo voucher trên app.
3. **Các API gắn nút & kích hoạt hiện tại** (`POST /admin/rentals/:id/assign-fulfillment`, `POST /admin/rentals/:id/handover`, `POST /rentals/:id/activate`) đều gắn `@Roles('ADMIN', 'SYSTEM_ADMIN', 'SUPER_ADMIN')`, chưa cho phép `STORE_OWNER` / `STORE_MANAGER` / `STAFF_BUTTON` gắn nút từ kho cửa hàng và kích hoạt hợp đồng sau khi khách thanh toán tiền cọc xong.

---

## 2. API đề xuất Backend bổ sung

### 2.0. Điều kiện bắt buộc: Khách hàng phải có tài khoản trên hệ thống (Kiểm tra backend `d1d800d`: CHƯA CÓ)
- Hiện tại trong `stores.controller.ts` và `customers.controller.ts` **chưa có** API cho cửa hàng tra cứu/xác minh tài khoản khách hàng theo SĐT hoặc Email.
- **Yêu cầu nghiệp vụ**:
  1. Khách hàng **bắt buộc phải có tài khoản (`User` + `CustomerProfile` đang hoạt động, `role = CUSTOMER`)** mới được tạo hợp đồng thuê nút và thu tiền cọc tại cửa hàng (**không tự động tạo tài khoản hộ / không cho thuê dạng khách vãng lai**).
  2. Nếu không tìm thấy tài khoản theo `customerPhone` hoặc `customerEmail`, backend trả về HTTP `404` với `errorCode: "CUSTOMER_ACCOUNT_REQUIRED"` và thông báo rõ để cửa hàng hướng dẫn khách đăng ký tài khoản trước.
  3. *(Khuyến nghị bổ sung thêm)* `GET /api/v1/stores/:storeId/customers/lookup?query=<phoneOrEmail>` (Role: `STORE_OWNER`, `STORE_MANAGER`, `STAFF_BUTTON`) để cửa hàng kiểm tra trước tên & trạng thái tài khoản khách hàng trước khi bấm tạo hợp đồng.

### 2.1. Cửa hàng tạo hợp đồng thuê nút & khoản cọc cho khách hàng
- **Endpoint**: `POST /api/v1/stores/:storeId/rentals`
- **Role**: `STORE_OWNER`, `STORE_MANAGER`, `STAFF_BUTTON` (kiểm tra quyền sở hữu/nhân sự của `storeId`)
- **Request Body**:
```json
{
  "customerPhone": "0901234567",
  "customerEmail": "khachhang@email.com",
  "recipientName": "Nguyễn Văn A",
  "packageId": "1",
  "paymentMethod": "CASH_STORE",
  "note": "Khách đến cửa hàng nhận nút trực tiếp"
}
```
- **Quy tắc xử lý**:
  1. Tìm khách hàng (`CustomerProfile`) theo `customerPhone` hoặc `customerEmail` (trả `404` nếu chưa có tài khoản khách hàng).
  2. Lấy gói thuê `packageId` từ DB (mô hình chỉ cọc `depositFee`, `monthlyPrice = 0`, `billingPolicy = STORE_RENT_CUSTOMER_DEPOSIT`).
  3. Tạo hợp đồng thuê (`ButtonRental`) gắn `fulfillmentStoreId = storeId`, `pickupStoreId = storeId`:
     - Nếu `paymentMethod === 'CASH_STORE'`: ghi nhận thanh toán tiền cọc tại cửa hàng (`collect` / đối trừ ví cửa hàng theo rule `store-cash` hiện tại, không cần `voucherToken`) và chuyển trạng thái hợp đồng sang `PENDING_HANDOVER` (`paymentStatus = 'PAID'`).
     - Nếu `paymentMethod === 'PAYOS'`: giữ trạng thái `PENDING_PAYMENT`, đồng thời tạo payment request PayOS cho khoản cọc và trả về `qrCode`, `checkoutUrl`, `amount` trong `data`.
  4. Phát socket event `RENTAL_CREATED` (và `RENTAL_PAID` nếu `CASH_STORE`) tới room cửa hàng & khách hàng.
- **Response `201`**:
```json
{
  "success": true,
  "data": {
    "rentalId": "123",
    "rentalCode": "RNT-...",
    "status": "PENDING_HANDOVER",
    "paymentStatus": "PAID",
    "paymentMethod": "CASH_STORE",
    "depositAmount": 200000,
    "totalPayableAmount": 200000,
    "qrCode": null,
    "checkoutUrl": null
  }
}
```

### 2.2. Cửa hàng gắn nút trong kho & kích hoạt hợp đồng đã thanh toán cọc
- **Endpoint**: `POST /api/v1/stores/:storeId/rentals/:rentalId/handover-activate`
  *(hoặc mở quyền `STORE_OWNER` / `STORE_MANAGER` / `STAFF_BUTTON` cho `assign-fulfillment` + `handover` + `activate` với kiểm tra đúng `fulfillmentStoreId === storeId`)*
- **Role**: `STORE_OWNER`, `STORE_MANAGER`, `STAFF_BUTTON`
- **Request Body**:
```json
{
  "buttonIds": ["45"]
}
```
- **Quy tắc xử lý**:
  1. Kiểm tra hợp đồng thuộc `storeId` và đang ở trạng thái đã thanh toán tiền cọc (`PENDING_HANDOVER` / `PAID` / `PAID_PENDING_HANDOVER`).
  2. Kiểm tra `buttonIds` đủ số lượng theo gói (`buttonQuantity`), thuộc kho `storeId` và đang ở trạng thái khả dụng (`IN_STORE_INVENTORY` / `AVAILABLE`).
  3. Thực hiện gắn thiết bị cho hợp đồng, chuyển custody sang `IN_CUSTOMER_CUSTODY`, chuyển trạng thái hợp đồng sang `ACTIVE` (`startDate`, `effectiveExpiresAt` nếu có), và phát socket `RENTAL_ACTIVATED` tới store + customer.
- **Response `200`**:
```json
{
  "success": true,
  "message": "Đã gắn nút và kích hoạt hợp đồng thành công",
  "data": {
    "rentalId": "123",
    "status": "ACTIVE"
  }
}
```

### 2.3. Chủ cửa hàng thực hiện hoàn tiền cọc nút cho khách hàng
- **Hiện trạng Backend (`d1d800d`)**: `approveDepositRefund` (`POST /rentals/refunds/:refundId/approve`) chỉ cho phép `ADMIN`/`SYSTEM_ADMIN`/`SUPER_ADMIN`; chủ cửa hàng (`STORE_OWNER`) chưa có quyền tự hoàn tiền cọc cho hợp đồng thuê nút.
- **Endpoint đề xuất**: `POST /api/v1/stores/:storeId/rentals/:rentalId/refund-deposit`
- **Role**: `STORE_OWNER`, `STORE_MANAGER` (kiểm tra đúng `fulfillmentStoreId === storeId`)
- **Request Body**:
```json
{
  "note": "Hoàn cọc thuê nút cho khách"
}
```
- **Quy tắc xử lý**:
  1. Kiểm tra hợp đồng thuộc `storeId`, khách đã thanh toán tiền cọc (`depositAmount > 0`), và hợp đồng ở trạng thái hợp lệ để hoàn cọc (`CANCELLED` trước bàn giao hoặc đã trả nút `RETURN_REQUESTED`/`TERMINATED` chưa hoàn cọc).
  2. Nếu thanh toán gốc qua PayOS (`PAYOS`): kích hoạt lệnh hoàn tiền cọc qua PayOS Payout (trừ đối soát cửa hàng / quỹ cọc theo chính sách) về tài khoản ngân hàng đã `VERIFIED` của khách hàng; nếu thanh toán tiền mặt tại cửa hàng (`CASH_STORE`): ghi nhận hoàn cọc tại quầy và cập nhật trạng thái khoản hoàn sang `REFUNDED`.
  3. Cập nhật `paymentStatus` / `refundStatus` sang `REFUND_PENDING` hoặc `REFUNDED` và phát socket `RENTAL_REFUNDED` để đồng bộ cả 2 bên.
