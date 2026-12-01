# Đề nghị backend kiểm tra lỗi 401/502 khi tải đơn hàng và sản phẩm

## Hiện tượng

Console trình duyệt ghi nhận các request sau từ frontend tại `localhost:5173`:

| Request | HTTP | Mục đích trên frontend |
| --- | --- | --- |
| `GET /api/v1/orders?page=2&pageSize=100` | 401, có lần 502 | Tải tiếp trang đơn hàng để có danh sách và thống kê đầy đủ. |
| `GET /api/v1/products?page=1&pageSize=1` | 401 | Đọc tổng số sản phẩm để kiểm tra giới hạn đăng bán của gói cửa hàng. |

Các dòng Console chưa đủ để xác định 401 và 502 có chung nguyên nhân. Frontend có cơ chế làm mới token, gửi lại request sau 401 và thử lại request đọc khi gặp lỗi kết nối tạm thời; mã HTTP của lần thử đầu vẫn có thể xuất hiện trong DevTools.

## Nhờ backend kiểm tra

1. Đối chiếu access log và application log của **từng lần request**, gồm thời điểm, request ID, user ID/role, HTTP cuối cùng và nguyên nhân trả 401. Không ghi token nguyên văn vào log hoặc báo cáo.
2. Xác nhận JWT mới sau `POST /api/v1/auth/refresh` được hai endpoint chấp nhận thống nhất; kiểm tra phân quyền `GET /orders` và `GET /products` cho role đang đăng nhập.
3. Với 502, kiểm tra proxy/upstream, timeout, quá trình khởi động lại và lỗi ứng dụng hoặc cơ sở dữ liệu tại đúng thời điểm. Cho biết 502 xuất phát từ lớp nào.
4. Kiểm tra phân trang `/orders`: `page=2&pageSize=100` có được hỗ trợ và phản hồi ổn định không. Nếu frontend cần tải toàn bộ trang chỉ để lấy số liệu thống kê, cân nhắc trả tổng số và thống kê trạng thái từ API để giảm số request; vui lòng cung cấp hợp đồng API trước khi frontend tích hợp.

## Thông tin cần phản hồi cho frontend

- Mã lỗi và `message`/`code` chuẩn trong response cho 401 và lỗi upstream.
- Request nào đã thành công sau refresh/retry, request nào vẫn thất bại; nguyên nhân xác định từ log.
- Nếu thay đổi hợp đồng API hoặc quyền truy cập, gửi endpoint, role, query và ví dụ response.

Phạm vi ghi chú này là yêu cầu kiểm tra backend. Không có thay đổi mã backend trong lần bàn giao này.
