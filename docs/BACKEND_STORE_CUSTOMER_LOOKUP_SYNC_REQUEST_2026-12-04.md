# Yêu cầu Backend: Đồng bộ tra cứu tất cả tài khoản & sửa trùng route `customers/lookup`

**Ngày:** 2026-12-04  
**Phạm vi:** Tạo hợp đồng thuê nút tại cửa hàng (`lookupStoreCustomer` & `createStoreRental`)

---

## 1. Sửa lỗi trùng route `GET /api/v1/stores/:storeId/customers/lookup` (`INVALID_ID_FORMAT`)

- **Hiện tượng:** Khi Frontend gọi `GET /api/v1/stores/:storeId/customers/lookup?query=0373343839`, Backend trả về `400 Bad Request` — `"Định dạng mã định danh (ID) không hợp lệ"` (`INVALID_ID_FORMAT`).
- **Nguyên nhân:**
  - Trong `src/app.module.ts`, `StoreCustomersModule` (dòng 51) được đăng ký **trước** `StoreCashModule` (dòng 78).
  - `StoreCustomersController` (`src/store-customers/store-customers.controller.ts:37`) có route `@Get(':storeId/customers/:customerId')`.
  - `StoreCashReceiptsController` (`src/store-cash/store-cash.controller.ts:149`) có route `@Get('customers/lookup')` dưới `@Controller('stores/:storeId')`.
  - NestJS khớp nhầm `/stores/:storeId/customers/lookup` vào `:storeId/customers/:customerId` với `customerId = "lookup"`, sau đó ép `BigInt("lookup")` gây lỗi.
- **Cách sửa đề xuất (chọn 1 trong 2):**
  1. Đưa `StoreCashModule` lên **trước** `StoreCustomersModule` trong `src/app.module.ts` để route tĩnh `customers/lookup` được match trước `:customerId`, **hoặc**
  2. Đổi route tra cứu sang đường dẫn không đụng param, ví dụ `@Get('rental-customers/lookup')` (nếu đổi route vui lòng báo lại FE).

---

## 2. Đồng bộ tìm kiếm trên tất cả tài khoản (`users`) thay vì chỉ `customer_profiles`

- **Hiện tượng:** Một số tài khoản đã có trên hệ thống (đúng SĐT/Email, ví dụ tài khoản `STORE_OWNER` hoặc tài khoản lưu SĐT dạng `+84...`) nhưng khi tra cứu hoặc tạo hợp đồng thuê nút tại cửa hàng vẫn báo không tìm thấy (`CUSTOMER_ACCOUNT_REQUIRED`).
- **Nguyên nhân:** `findCustomerProfileByPhoneOrEmail` (`src/rentals/rentals.repository.ts:2063-2086`) hiện chỉ query `prisma.customerProfile.findFirst(...)` và so khớp chuỗi `phone` chính xác.
- **Yêu cầu cập nhật:**
  1. **Tìm trực tiếp trên bảng `users`** (`prisma.user.findFirst` với `status: 'ACTIVE'`, `include: { customerProfile: true }`) theo `email` (case-insensitive) hoặc `phone` (hoặc `customerProfile.phone`).
  2. **Chuẩn hoá các biến thể SĐT Việt Nam** trong điều kiện tìm kiếm (`0xxx` ↔ `+84xxx` ↔ `84xxx`).
  3. **Tự động đồng bộ `CustomerProfile`:**
     - Ở `lookupStoreCustomer`: nếu tìm thấy `user` (`ACTIVE`), trả về thông tin tài khoản (`userId`, `customerId: user.customerProfile?.customerId ?? null`, `fullName`, `phone`, `email`, `status`).
     - Ở `createStoreRental`: nếu tìm thấy `user` (`ACTIVE`) nhưng chưa có `user.customerProfile`, tự động `upsert` tạo bản ghi `customer_profiles` cho `userId` đó trước khi tạo hợp đồng thuê nút.
