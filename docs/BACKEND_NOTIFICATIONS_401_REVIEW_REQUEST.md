# Yêu cầu kiểm tra HTTP 401 khi tải thông báo

Ngày: 01/12/2026

## Hiện tượng

Frontend chạy tại `http://localhost:5173` ghi nhận request sau trả HTTP **401 Unauthorized**:

```http
GET /api/v1/notifications?page=1&pageSize=20
```

Chuỗi gọi trong console:

```text
AuthContext → NotificationBellPopover → notifications.service → api.ts → GET /notifications
```

Chưa có response body, request headers đã che thông tin nhạy cảm hoặc log backend tương ứng, nên chưa xác định chắc chắn nguyên nhân. HTTP 401 thể hiện yêu cầu không được xác thực; không đủ căn cứ kết luận lỗi thuộc frontend hay backend.

## Frontend đã kiểm tra

- `src/components/common/NotificationBellPopover.tsx` có điều kiện chặn tải khi thiếu `user`, thiếu `token` hoặc `isLoading` còn true.
- `src/services/notifications.service.ts` gọi `api.get('/notifications', { params: { page: 1, pageSize: 20 } })`.
- Axios dùng cơ chế gắn Bearer token và xử lý làm mới token của ứng dụng. Cần kiểm tra request thực tế để xác nhận token có được gửi và retry có dùng token mới không; biến token tồn tại ở frontend không đồng nghĩa backend chấp nhận token đó.
- Chưa thay đổi luồng xác thực, chưa bỏ guard và chưa che lỗi 401. Không chỉnh sửa backend trong lần ghi nhận này.

## Đề nghị Backend kiểm tra

1. **Route và guard:** xác nhận `GET /api/v1/notifications` dùng đúng JWT guard và cho phép các vai trò đăng nhập có quyền đọc thông báo của chính mình.
2. **Nhận token:** kiểm tra request đến backend có header `Authorization: Bearer ...` không, bao gồm đường đi qua Vite proxy/gateway. Chỉ ghi nhận có/không hoặc metadata an toàn, không log token nguyên bản.
3. **Lý do 401:** phân biệt token thiếu, hết hạn, sai chữ ký, token bị thu hồi, user bị khóa/không tồn tại hoặc định danh trong token không được ánh xạ đúng. Đối chiếu bằng mã lỗi/log nội bộ; không làm lộ thông tin nhạy cảm trong response.
4. **Refresh token:** kiểm tra `POST /api/v1/auth/refresh`, thời hạn và trạng thái refresh token, đồng thời xác nhận access token mới được API thông báo chấp nhận.
5. **Đa instance:** nếu API đi qua nhiều node, kiểm tra JWT secret, issuer/audience nếu có, đồng hồ hệ thống và trạng thái thu hồi phiên có nhất quán giữa các node không. Đây là các khả năng cần kiểm chứng, chưa phải nguyên nhân đã xác định.
6. **Đối chiếu endpoint khác:** cùng access token gọi `/auth/me` và `/notifications`. Nếu `/auth/me` thành công nhưng `/notifications` trả 401, kiểm tra riêng guard/định danh/đường đi của API thông báo. Nếu cả hai cùng 401, kiểm tra phiên đăng nhập chung.
7. **Phạm vi dữ liệu:** khi hợp lệ, API chỉ trả thông báo thuộc người dùng hiện tại; không sửa lỗi bằng cách bỏ xác thực hoặc cho phép đọc thông báo người khác.

## Phân biệt trường hợp tạm thời và lỗi kéo dài

- Một request cũ trả 401 rồi refresh thành công và retry trả 200 có thể là quá trình khôi phục phiên bình thường; console vẫn có thể giữ dòng request thất bại ban đầu.
- Nhiều request 401 liên tiếp, refresh thất bại hoặc access token mới vẫn nhận 401 là lỗi cần xử lý.
- Nếu token thực sự không hợp lệ và không thể khôi phục, frontend phải hướng dẫn đăng nhập lại, không giả lập danh sách rỗng hoặc coi đã tải thành công.

## Thông tin đề nghị Backend phản hồi

- Commit/phiên bản và instance đã kiểm tra.
- HTTP status, response body và mã lỗi của request thất bại, kèm thời điểm/request ID để đối chiếu. Che email, cookie, token và các dữ liệu cá nhân.
- Kết quả refresh và retry: thành công hay thất bại; kết quả gọi `/auth/me` với cùng phiên.
- Nguyên nhân đã xác định và thay đổi hợp đồng API nếu có để frontend cập nhật đúng.

## Tiêu chí nghiệm thu

1. Sau khi đăng nhập với token hợp lệ, danh sách thông báo tải được và đúng người dùng.
2. Access token hết hạn, refresh token còn hợp lệ: làm mới được và retry tải thông báo thành công, không lặp vô hạn.
3. Phiên bị thu hồi hoặc refresh token không còn hợp lệ: trả lỗi xác thực đúng và frontend kết thúc việc gọi lặp, yêu cầu đăng nhập lại.
4. Khi chuyển tài khoản hoặc đăng xuất trong lúc request đang chạy, không đưa thông báo của phiên cũ sang tài khoản mới.
5. Nếu chạy nhiều instance, kết quả xác thực nhất quán giữa các node.

Tài liệu này là yêu cầu điều tra từ log frontend, **không phải kết luận Backend đã có lỗi cụ thể hoặc đã sửa xong**. Chưa gọi API thật bằng tài khoản người dùng và chưa thay đổi dữ liệu hệ thống.
