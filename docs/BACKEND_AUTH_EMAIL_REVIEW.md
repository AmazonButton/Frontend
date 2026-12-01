# Kiểm tra email đăng ký và OTP quên mật khẩu

Ngày: 30/11/2026. Chỉ đọc backend; không sửa code, không gửi email thật, không gọi API tạo tài khoản hoặc đổi mật khẩu trên hệ thống đang chạy.

## 1. Email khi đăng ký lần đầu bằng email/mật khẩu

### Bản `backend`

- `POST /api/v1/auth/register` tạo tài khoản trước rồi gọi `sendRegistrationConfirmationEmail` cho khách hàng và chủ cửa hàng.
- Người nhận là email đăng ký đã trim và chuyển về chữ thường.
- Tiêu đề thư: `[Smart Order] Xác nhận đăng ký tài khoản thành công`.
- Nội dung có thông tin tài khoản và thông báo đăng ký thành công, không gửi mật khẩu.
- Gửi thư bất đồng bộ; response thành công hiện nói email đã được gửi dù chưa có xác nhận gửi thành công.

### Bản `Backend-latest`

- Cùng API nhưng gọi `sendRegistrationOtp`, gửi mã OTP xác minh email thay vì thư thông báo đăng ký thành công.
- Cần xác định đúng commit/backend đang triển khai trước khi kết luận người dùng thực tế nhận loại thư nào.
- Kết luận này chỉ áp dụng luồng đăng ký email/mật khẩu đã kiểm tra; không suy ra đăng nhập Google hoặc đăng ký bằng điện thoại cũng gửi thư chào mừng.

## 2. Gửi mã OTP khi quên mật khẩu

- Frontend `ForgotPasswordPage.tsx` gọi `POST /auth/forgot-password` với `{ email }`; global prefix backend là `/api/v1`.
- Cả hai bản backend đều tìm tài khoản bằng email đã chuẩn hóa.
- Chỉ tài khoản tồn tại và có `status = ACTIVE` mới tạo và gửi OTP.
- OTP gồm 6 chữ số, thời hạn 15 phút. OTP cũ chưa dùng bị vô hiệu hóa trước khi lưu OTP mới; OTP được lưu dưới dạng hash.
- Người nhận email là `user.email` lấy từ tài khoản trong database.
- Tiêu đề thư: `[Smart Order] Mã OTP đặt lại mật khẩu`.
- Email không tồn tại hoặc tài khoản không ACTIVE vẫn nhận response chung, nhưng không gửi thư. Đây là cơ chế tránh tiết lộ tài khoản có tồn tại hay không; không nên đổi thành thông báo công khai phân biệt từng trường hợp.

## 3. Các giới hạn/phát hiện cần Backend xử lý

1. **Response không xác nhận thư đã đến:** đăng ký và quên mật khẩu gọi gửi mail bất đồng bộ; API thành công chỉ xác nhận xử lý yêu cầu. Không dùng thông báo đó làm bằng chứng thư đã được SMTP chấp nhận hoặc đã vào inbox.
2. **Nhánh gửi trực tiếp bỏ qua lỗi:** `MailService.enqueueMail` khi không có QueueService gọi `await sendMail(options)` nhưng không kiểm tra kết quả boolean. Khi `sendMail` trả false, hàm vẫn trả `direct-dispatch`; các hàm gửi thư bên ngoài tiếp tục trả true. Đã tái hiện bằng mock ở cả hai bản backend.
3. **Hàng đợi có retry nhưng vẫn có thể thất bại:** cấu hình mail job là 3 lần thử, backoff exponential. Worker dùng `sendMail(..., true)` để lỗi đi vào retry/DLQ. Cần kiểm tra worker thực tế, job thất bại, DLQ và log SMTP khi có phản ánh không nhận thư.
4. **Không gửi thật ở một số chế độ:** thiếu SMTP trong môi trường development, NODE_ENV=test, DISABLE_REAL_EMAIL=true hoặc địa chỉ thuộc danh sách domain thử nghiệm có thể đi vào nhánh mô phỏng. Production thiếu SMTP trả false hoặc throw tùy chế độ gọi.
5. **Không được phá anti-enumeration:** khi sửa theo dõi kết quả gửi OTP, giữ response công khai tương đồng cho email tồn tại/không tồn tại; ghi nhận trạng thái giao mail và lỗi qua cơ chế vận hành nội bộ.
6. Cần đồng bộ hành vi giữa hai nhánh: xác nhận yêu cầu nghiệp vụ là thư đăng ký thành công, OTP xác minh hay cả hai, tránh deploy nhầm bản.

## 4. Cấu hình local đã kiểm tra an toàn

- `backend/.env`: có giá trị SMTP_USER, SMTP_PASSWORD/SMTP_PASS và SMTP_HOST; DISABLE_REAL_EMAIL không bật; NODE_ENV không phải test.
- `Backend-latest/.env`: không có file local tại thời điểm kiểm tra.
- Chỉ kiểm tra có/không; không ghi tài khoản, mật khẩu hoặc OTP vào báo cáo. Không xác nhận credentials đúng, SMTP kết nối được, worker production đang chạy hay email đã vào inbox.

## 5. Kiểm thử đã thực hiện

19 kiểm tra mock read-only thực thi các phương thức lấy trực tiếp từ mã nguồn hai bản backend, không tạo file trong backend:

- Đăng ký khách hàng/chủ cửa hàng gọi đúng hàm gửi sau khi mock tạo tài khoản thành công và chọn đúng email chuẩn hóa.
- Quên mật khẩu với tài khoản ACTIVE, SUSPENDED và email không tồn tại.
- Định dạng OTP 6 số, thời hạn 15 phút, thứ tự vô hiệu hóa OTP cũ rồi tạo mới và gửi.
- Người nhận/nội dung OTP và thư đăng ký thành công của bản `backend`.
- Chính sách retry hàng đợi, lỗi thiếu SMTP production và việc nhánh gửi trực tiếp bỏ qua false.

19/19 kiểm tra xác nhận đúng hành vi hiện có, **bao gồm tái hiện lỗ hổng báo cáo kết quả gửi**; không có nghĩa 19/19 là thư thật đã gửi thành công.

## 6. Nghiệm thu thực tế đề nghị

- Xác định backend/commit đang phục vụ frontend và cấu hình SMTP/worker của instance đó.
- Dùng email thử nghiệm do người kiểm thử kiểm soát để đăng ký một tài khoản mới; kiểm tra recipient, nội dung, Inbox/Spam và trạng thái job/SMTP.
- Bấm Gửi mã ở Quên mật khẩu cho tài khoản ACTIVE; xác nhận mã trong email dùng được cho API đặt lại mật khẩu, mã cũ sau gửi lại không dùng được, mã hết hạn không được chấp nhận.
- Thử SMTP lỗi và kiểm tra retry/DLQ, tránh ghi nhận gửi thành công giả.

Chưa thực hiện các bước có tác động thực tế trên trong lần rà soát này. Không thay đổi backend.
