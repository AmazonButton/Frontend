# Yêu cầu Backend: Lọc & Đồng bộ đúng dữ liệu Hoàn tiền đơn hủy theo từng Cửa hàng (`storeId`)

## 1. Vấn đề hiện tại
Trên trang **Hoàn tiền đơn hủy** (`/store/refunds`) của Chủ cửa hàng (ví dụ tài khoản **PhatShop**), API `GET /store/payment-refunds/obligations` đang trả về cả những bản ghi cũ (`#15`, `#14`, `#13`, `#6`, `#5`, `#4`, `#3`, `#2`, ...) mà không phải tất cả đều thuộc cửa hàng **PhatShop** (hoặc bản ghi thiếu `storeId`).

- Frontend không dùng mock data; toàn bộ danh sách hiển thị là dữ liệu thật từ `GET /store/payment-refunds/obligations`.
- Trang `/store/refunds` chỉ hiển thị cho `STORE_OWNER`, nhưng nếu backend trả về nhầm bản ghi của cửa hàng khác thì chủ cửa hàng vẫn nhìn thấy và có thể thao tác nhầm.

## 2. Yêu cầu chỉnh sửa phía Backend
1. **Lọc chặt theo `storeId` của cửa hàng đang đăng nhập** trong `GET /store/payment-refunds/obligations` (và `GET /store/payment-refunds/obligations/:id`, `POST .../payout`, `POST .../sync`):
   - Chỉ trả về các nghĩa vụ hoàn tiền (`PaymentRefundObligation`) gắn với đơn hàng (`order.storeId`) thuộc cửa hàng của `STORE_OWNER` đang đăng nhập.
   - Đảm bảo trả về trường `storeId` (hoặc `order.storeId`) trong payload của từng item.
2. **Đồng bộ / dọn dữ liệu cũ trong Database**:
   - Kiểm tra các bản ghi `PaymentRefundObligation` cũ (15 bản ghi hiện có): gán đúng `storeId` theo `order.storeId` tương ứng, hoặc ẩn/xóa các bản ghi test/không hợp lệ không thuộc cửa hàng nào.
3. **Thông báo (`notifications`)**:
   - Khi khách hàng chuyển khoản thành công và hủy đơn ở cửa hàng nào, chỉ phát thông báo hoàn tiền cho **chủ cửa hàng đó** (`order.storeId`), không phát chéo sang cửa hàng khác hoặc Admin.
