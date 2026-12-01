# Đề nghị Backend bổ sung thông báo cho Cửa hàng khi Khách hàng đặt thuê nút bấm

## 1. Bối cảnh & Hiện trạng

Hiện tại, khi khách hàng đăng ký thuê nút bấm (`POST /api/v1/rentals/order`):
- **Frontend** đã cập nhật luồng thanh toán thuê nút chỉ còn **Tiền mặt tại quầy (`CASH_STORE`)** và **Thanh toán khi nhận (`COD`)** (bỏ Chuyển khoản QR PayOS).
- Frontend có cơ chế `publishRentalPurchased` (`src/services/rental-notifications.ts`), nhưng cơ chế này chỉ hoạt động cục bộ trong **cùng trình duyệt/tab** (`BroadcastChannel` / `localStorage`), không truyền được sang tài khoản `STORE_OWNER` đang đăng nhập trên thiết bị/trình duyệt khác.
- Trên **Backend** (`backend/src/rentals/rentals.service.ts` → `createRentalContract`), hiện chỉ tạo bản ghi `ButtonRental` với trạng thái `PENDING_PAYMENT` và xóa cache, **chưa phát sự kiện Socket.IO và chưa tạo bản ghi `Notification` trong DB cho `STORE_OWNER`**.

## 2. Đề nghị Backend bổ sung

1. **Tạo thông báo trong DB (`notifications`) cho `STORE_OWNER`:**
   - Khi khách hàng tạo hợp đồng thuê nút (`POST /api/v1/rentals/order`) hoặc tạo phiếu nộp tiền mặt tại quầy (`cash-voucher`), backend tạo bản ghi thông báo gửi tới chủ cửa hàng liên quan (hoặc cửa hàng được phân bổ `fulfillmentStoreId` / cửa hàng thu tiền tại quầy) để `GET /api/v1/notifications` trả về trên chuông thông báo (`NotificationBellPopover.tsx`).
2. **Phát sự kiện Socket.IO realtime cho role Cửa hàng:**
   - Emit sự kiện (ví dụ `RENTAL_PURCHASED` / `NOTIFICATION_CREATED`) tới room của cửa hàng (`store:${storeId}`) để tài khoản `STORE_OWNER` nhận thông báo ngay lập tức kèm âm thanh/toast.
3. **API danh sách thuê nút cho Cửa hàng (nếu chưa có):**
   - Cung cấp hoặc xác nhận endpoint lấy danh sách yêu cầu thuê nút của khách hàng thuộc cửa hàng để chủ cửa hàng xem chi tiết và xác nhận thu tiền/giao nút.

> Phạm vi tài liệu này là yêu cầu bổ sung phía backend; không có thay đổi mã backend trong lần bàn giao này.
