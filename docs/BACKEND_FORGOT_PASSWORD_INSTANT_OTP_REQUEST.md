# Đề nghị Backend chỉnh sửa để gửi OTP Quên mật khẩu ngay lập tức

## 1. Mục tiêu

Khi người dùng nhập email và bấm gửi mã OTP ở chức năng **Quên mật khẩu** (`POST /api/v1/auth/forgot-password`), email chứa mã OTP 6 số cần được gửi **ngay lập tức** tới hộp thư người dùng, không bị trễ qua hàng đợi hoặc rớt lỗi âm thầm.

## 2. Nguyên nhân gây chậm / không nhận được OTP hiện tại

Qua kiểm tra mã nguồn backend:

1. **Đang đẩy qua `mail-queue` thay vì gửi SMTP trực tiếp (`backend/src/mail/mail.service.ts`):**
   - `sendPasswordResetOtp` gọi `this.enqueueMail(...)` để xếp hàng vào BullMQ / In-Memory queue. Nếu queue bận hoặc worker chậm, thư bị trễ.
   - Nếu ở môi trường `production` mà Redis/BullMQ mất kết nối (`!isBullMqActive` trong `backend/src/common/queues/queue.service.ts`), `enqueueJob` ném lỗi `QUEUE_UNAVAILABLE`. Do `auth.service.ts` chỉ `.catch(...)` ghi log, API vẫn trả `{ success: true }` trong khi thư không hề được gửi.
2. **Timeout SMTP quá ngắn (`4.5 giây`):**
   - Trong `backend/src/mail/mail.service.ts`: `connectionTimeout = 4000ms`, `greetingTimeout = 3000ms`, `socketTimeout = 5000ms`, và `Promise.race` cắt ở `4500ms`.
   - Kết nối tới `smtp.gmail.com:465` từ cloud server thường có thể vượt 4.5s, làm mail bị timeout rồi rơi vào retry backoff (1s → 2s → 4s) hoặc Dead-Letter Queue (DLQ).
3. **Gọi không `await` trong `auth.service.ts`:**
   - `forgotPassword()` (dòng 1028) gọi `this.mailService.sendPasswordResetOtp(...).catch(...)` không chờ kết quả gửi SMTP.

## 3. Đề xuất chỉnh sửa phía Backend

1. **Gửi trực tiếp (bypass queue) cho email OTP Quên mật khẩu:**
   - Trong `MailService.sendPasswordResetOtp(email, otp)`, gọi trực tiếp `await this.sendMail({ ... }, true)` thay vì đẩy vào `mail-queue`, để OTP được gửi đi ngay lập tức ngay khi người dùng yêu cầu (chỉ fallback sang queue nếu cần retry khi SMTP lỗi tạm thời).
2. **Tăng timeout kết nối & gửi SMTP:**
   - Nâng `connectionTimeout`, `greetingTimeout`, `socketTimeout` và `timeoutPromise` trong `MailService` từ `3s–5s` lên mức an toàn hơn (ví dụ **`10000ms – 15000ms`**) để tránh ngắt kết nối TLS giữa chừng trên Render.
   - Bật `pool: true` (connection pooling) trên `nodemailer` để giữ sẵn kết nối SMTP, giảm độ trễ bắt tay TLS cho các lần gửi OTP liên tiếp.
3. **Đảm bảo gửi thật và giữ anti-enumeration:**
   - Nếu cần giữ cơ chế chống dò email (anti-timing enumeration), có thể vẫn trả response chung nhưng phải đảm bảo hàm gửi SMTP chạy trực tiếp thành công và ghi log cảnh báo rõ ràng nếu SMTP thất bại (không để `QUEUE_UNAVAILABLE` làm mất OTP).
4. **Kiểm tra cấu hình môi trường thực tế:**
   - Đảm bảo `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` / `SMTP_PASS` hợp lệ trên server production và `DISABLE_REAL_EMAIL` không bật.

> Phạm vi tài liệu này là đề nghị chỉnh sửa phía backend; không có thay đổi mã backend trong lần bàn giao này.
