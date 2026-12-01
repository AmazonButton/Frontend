# Đề nghị Backend kiểm tra và đảm bảo gửi email thông báo khi đăng ký tài khoản

## 1. Yêu cầu cần đảm bảo

Khi người dùng đăng ký tài khoản mới trên hệ thống và ấn nút **Đăng ký 1 lần duy nhất**, hệ thống cần đảm bảo gửi email thông báo đăng ký tài khoản thành công tới đúng email của người dùng (áp dụng cho cả `CUSTOMER`, `STORE_OWNER` và các luồng tạo tài khoản tương ứng).

> Trên frontend (`src/pages/auth/AuthPage.tsx`), nút đăng ký đã khóa chống bấm nhiều lần (`disabled={registerLoading}`) và chỉ gửi đúng 1 request `POST /api/v1/auth/register` với `email` đã chuẩn hóa (`trim().toLowerCase()`).

## 2. Các điểm hiện tại trên Backend cần kiểm tra và khắc phục

Qua rà soát mã nguồn backend trước đó (chi tiết tại `docs/BACKEND_AUTH_EMAIL_REVIEW.md`), đang có các vấn đề khiến không thể đảm bảo 100% email được gửi tới người dùng:

1. **API trả thành công trước khi xác nhận gửi mail:**
   - `POST /api/v1/auth/register` tạo tài khoản xong và gọi gửi mail bất đồng bộ, sau đó trả response thành công ngay dù SMTP chưa chắc đã nhận thư.
2. **Nhánh gửi trực tiếp bỏ qua lỗi (`MailService.enqueueMail`):**
   - Khi không đi qua `QueueService`, hàm gọi `await sendMail(options)` nhưng **không kiểm tra giá trị boolean trả về**. Nếu `sendMail` trả `false`, hệ thống vẫn trả về `direct-dispatch` / thành công.
3. **Khác biệt hành vi giữa 2 bản backend (`backend` vs `Backend-latest`):**
   - Bản `backend`: gọi `sendRegistrationConfirmationEmail` (tiêu đề `[Smart Order] Xác nhận đăng ký tài khoản thành công`).
   - Bản `Backend-latest`: gọi `sendRegistrationOtp` (gửi OTP xác minh email thay vì thư thông báo đăng ký thành công).
   - Cần thống nhất đúng bản đang deploy trên production để người dùng nhận đúng loại thư mong muốn.
4. **Cấu hình SMTP & Queue Worker trên môi trường chạy thật:**
   - Kiểm tra các biến môi trường `SMTP_HOST`, `SMTP_USER`, `SMTP_PASSWORD` / `SMTP_PASS`, đảm bảo `DISABLE_REAL_EMAIL` không bật và `NODE_ENV` không rơi vào nhánh mô phỏng.
   - Nếu dùng Queue/Worker, kiểm tra worker có đang chạy ổn định và theo dõi job thất bại / DLQ.
5. **Các luồng tạo tài khoản khác (nếu áp dụng):**
   - Xác nhận xem đăng ký qua Google (`POST /api/v1/auth/google` lần đầu) hoặc các luồng tạo tài khoản khác có cần gửi thư chào mừng/thông báo đăng ký thành công hay không.

## 3. Đề nghị Backend thực hiện và phản hồi

- Kiểm tra và sửa lỗi nuốt kết quả `false` trong `MailService.enqueueMail` nhánh gửi trực tiếp; ghi log rõ khi SMTP lỗi hoặc queue/DLQ thất bại.
- Xác nhận lại bản backend đang chạy trên production gửi đúng email thông báo đăng ký thành công sau 1 lần gọi `POST /api/v1/auth/register`.
- Test thực tế bằng 1 email thật (kiểm tra cả Inbox và Spam) và phản hồi lại kết quả cho frontend.

> Phạm vi tài liệu này là yêu cầu kiểm tra và xử lý phía backend; không có thay đổi mã backend trong lần bàn giao này.
