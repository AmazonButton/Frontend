# Đề nghị Backend kiểm tra hoàn tiền xác minh ngân hàng bị giữ ở trạng thái `Chờ hoàn tiền`

## 1. Hiện tượng ghi nhận

Trên màn hình **Ngân hàng của tôi → Lịch sử xác minh & hoàn tiền** (`CustomerBankingPage.tsx`):
- Phiên xác minh tài khoản ngân hàng (ví dụ: Ngân hàng TMCP Quân đội `******468`, phiên lúc `00:18:17 2/12/2026`) đã ghi nhận:
  - **Kết quả:** `Đã xác minh` (*Đã hoàn tất phiên*)
  - **Thực nhận:** `2.000 ₫`
  - **Đã hoàn / Còn chờ:** `0 ₫` / `Chờ: 2.000 ₫`
  - **Trạng thái hoàn:** `Chờ hoàn tiền (12–24h)` (`PENDING_REFUND`)
- Sau khi xác minh thành công, khoản `2.000 ₫` vẫn chưa được hoàn về tài khoản ngân hàng của khách hàng.

## 2. Cơ chế hiện tại trong mã nguồn Backend

- Khi nhận chuyển khoản `2.000 ₫` hợp lệ, `CustomerBankPennyVerificationService` tạo bản ghi nghĩa vụ hoàn tiền (`refundStatus = "PENDING_REFUND"`).
- Việc hoàn trả thực tế được xử lý nền bởi cronjob **`CustomerBankRefundWorker`** (`backend/src/customers/customer-bank-refund.worker.ts`), chạy mỗi 2 phút (`*/2 * * * *`) để gọi `processRefundWorkerBatch` → `PayOSPayoutService.createPayout(...)` và đối soát `reconcilePendingRefundPayouts(...)`.

## 3. Các điểm nhờ Backend kiểm tra trên môi trường Production

1. **Cấu hình bộ khóa PayOS Chi hộ (Payout):**
   - Kiểm tra xem trên server production đã cấu hình đầy đủ 3 biến môi trường bắt buộc theo `PayOSPayoutService.getCredentials()` hay chưa:
     - `PAYOS_PAYOUT_CLIENT_ID`
     - `PAYOS_PAYOUT_API_KEY`
     - `PAYOS_PAYOUT_CHECKSUM_KEY`
   - Kiểm tra tài khoản PayOS đã được kích hoạt quyền **Chi hộ (Payout)** (tránh lỗi `601` / `PAYOS_PAYOUT_NOT_CONFIGURED`) và **số dư tài khoản chi hộ** có đủ để thực hiện lệnh chuyển `2.000 ₫` hay không.
2. **Hoạt động của `CustomerBankRefundWorker` & bảng log `attempt`:**
   - Kiểm tra log của `CustomerBankRefundWorker` xem cronjob có đang chạy đều mỗi 2 phút trên instance production không, hay có bị lỗi khi gọi `PayOSPayoutService.createPayout`.
   - Kiểm tra trạng thái các bản ghi trong bảng nghĩa vụ hoàn tiền (`refundObligation`) và lịch sử gọi payout (`payoutAttempt`) của phiên xác minh lúc `00:18:17 2/12/2026` xem đang kẹt ở `PENDING_REFUND`, `PROCESSING_REFUND`, hay `REFUND_FAILED` / `PENDING_RECONCILIATION`.
3. **Khả năng chi trả lại nếu bị kẹt:**
   - Xác nhận cơ chế tự động retry hoặc API/lệnh cho phép xử lý lại các nghĩa vụ hoàn tiền đang bị kẹt để khách hàng nhận lại `2.000 ₫`.

> Phạm vi tài liệu này là yêu cầu kiểm tra và xử lý phía backend/hạ tầng PayOS Payout; không có thay đổi mã backend trong lần bàn giao này.
