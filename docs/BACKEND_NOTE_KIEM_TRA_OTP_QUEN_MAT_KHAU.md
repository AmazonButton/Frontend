# Kiểm tra OTP quên mật khẩu không về email ngay lần gửi đầu

Ngày: 03/12/2026

## Hiện tượng người dùng báo

- Người dùng chọn **Quên mật khẩu**, nhập email đã đăng ký và gửi yêu cầu nhưng chưa nhận được OTP trong lần gửi đầu.
- Có lần frontend local hiển thị: “Kết nối tới máy chủ bị gián đoạn. Vui lòng thử lại sau ít giây.”
- Cần kiểm tra từ yêu cầu tạo OTP đến kết quả gửi email, không chỉ dựa vào API trả HTTP 200 hoặc `success: true`.

## Luồng hiện tại đã đối chiếu trong mã backend

Endpoint: `POST /api/v1/auth/forgot-password`.

### `src/auth/auth.service.ts` — `AuthService.forgotPassword()`

1. Chuẩn hóa email, tìm tài khoản theo email.
2. Chỉ tạo và gửi OTP khi có tài khoản và `user.status === 'ACTIVE'`.
3. Vô hiệu hóa OTP khôi phục chưa sử dụng trước đó.
4. Tạo OTP mới, lưu hash và thời hạn 15 phút.
5. Chờ `mailService.sendPasswordResetOtp()`.
6. Nếu phương thức gửi trả `false` hoặc ném lỗi, ghi log; sau đó vẫn trả phản hồi chung `success: true`.

### `src/mail/mail.service.ts` — `MailService.sendPasswordResetOtp()`

- Thử gửi trực tiếp qua `sendMail(payload, false)`.
- Nếu gửi trực tiếp thất bại và có `queueService`, gọi `enqueueMail(payload)` để thử lại.
- Kết quả enqueue thành công không chứng minh email đã được nhà cung cấp chấp nhận hoặc đã vào hộp thư người nhận.

**Phản hồi chung phục vụ chống dò tìm tài khoản. Không đề nghị bỏ cơ chế này hay công khai tài khoản có tồn tại hay không.** Cần có bằng chứng xử lý nội bộ để truy vết việc gửi email.

## Backend cần kiểm tra

1. **Đúng tài khoản và đúng môi trường:** email chuẩn hóa có khớp tài khoản, tài khoản có `ACTIVE`, node xử lý có kết nối đúng database hay không. Không suy ra email tồn tại chỉ từ HTTP 200.
2. **Gửi trực tiếp:** xác định provider được chọn, lỗi kết nối/xác thực, timeout, giới hạn gửi và kết quả chấp nhận email. Ghi nhận request ID/message ID nếu nhà cung cấp hỗ trợ.
3. **Hàng đợi:** job có thực sự được lưu, worker có nhận xử lý, retry có chạy và job có rơi vào trạng thái thất bại/DLQ không. Phân biệt rõ queued, đang xử lý, nhà cung cấp chấp nhận và giao email thất bại.
4. **Tính đồng bộ giữa các node:** kiểm tra cấu hình provider, queue và worker trên Render Node-1, Node-2 và AWS Node-3; đối chiếu phiên bản đang triển khai.
5. **Thời gian phản hồi:** nhánh HTTPS gửi email có thể chờ khoảng 10 giây, SMTP dự phòng có thể chờ thêm khoảng 15 giây theo mã đã đối chiếu, chưa tính truy vấn database. Kiểm tra thời gian thực tế và giới hạn timeout ở từng tầng.
6. **Gửi lại OTP:** một yêu cầu mới hiện làm mất hiệu lực OTP cũ. Kiểm tra tình huống email bị chậm, job cũ đến sau job mới hoặc người dùng bấm gửi lại. Không để email đến muộn khiến người dùng nhầm mã đang hợp lệ.
7. **Khả năng truy vết:** liên kết request gửi OTP với node xử lý, kết quả gửi trực tiếp, queue job và provider message ID. Không ghi mã OTP, mật khẩu hay key dịch vụ vào log.

## Trạng thái frontend

- Gọi đúng `/auth/forgot-password` với email đã trim và chuyển chữ thường.
- Một lần bấm gửi tạo một yêu cầu; frontend không tự lặp POST khi mất kết nối.
- Đã tăng thời gian chờ riêng cho yêu cầu này: proxy local chờ upstream 45 giây, client chờ 50 giây.
- Nếu hết thời gian chờ hoặc proxy mất kết nối, giao diện thông báo chưa xác nhận được kết quả và hướng dẫn kiểm tra hộp thư trước khi gửi lại.
- Việc tăng timeout chỉ giảm tình trạng ngắt kết nối sớm, không sửa được lỗi gửi email phía server.

## Tiêu chí nghiệm thu

- Một yêu cầu hợp lệ với tài khoản đủ điều kiện tạo được OTP và kích hoạt gửi email, không yêu cầu người dùng bấm lại để khởi động việc gửi.
- Nếu gửi trực tiếp thất bại, backend tự xử lý lại theo chính sách; có thể truy vết kết quả đến provider hoặc trạng thái thất bại cuối cùng.
- Nếu API trả phản hồi chung để chống dò tài khoản, nội bộ vẫn phân biệt được không đủ điều kiện gửi, đang chờ gửi, provider chấp nhận và gửi thất bại.
- OTP nhận được có thể xác thực và đặt lại mật khẩu theo đúng thời hạn, số lần thử và chính sách bảo mật hiện có.
- Kiểm tra tình huống provider chậm, provider từ chối, worker ngừng hoạt động, gửi lại OTP và nhiều node xử lý.
- Không xác nhận “email đã vào hộp thư” chỉ dựa trên HTTP 200, queue job được tạo hoặc provider chấp nhận yêu cầu.

## Giới hạn xác minh

Mã được đối chiếu từ nhánh backend `origin/main` tại commit `f80992d`. Chưa có log production hoặc sự kiện từ nhà cung cấp email cho lần gửi cụ thể của người dùng, nên chưa xác định nguyên nhân trực tiếp.

Kiểm tra kết nối local và endpoint bằng dữ liệu rỗng trước đó nhận phản hồi validation bình thường; kiểm tra đó không kích hoạt gửi OTP và không xác nhận dịch vụ email hoạt động.

**Ghi chú này không kèm chỉnh sửa backend và không thực hiện gửi thêm OTP.**
