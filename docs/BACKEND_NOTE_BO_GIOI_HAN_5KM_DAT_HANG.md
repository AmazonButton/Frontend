# Yêu cầu backend: Bỏ giới hạn 5 km cho đơn mua hàng thông thường

Ngày: 03/12/2026

## Quy tắc nghiệp vụ cần áp dụng

- Khách vãng lai và khách đã đăng nhập được đặt hàng thông thường ở mọi khoảng cách.
- Cửa hàng quyết định tiếp nhận hoặc từ chối đơn theo khả năng giao hàng.
- Thanh toán thành công không đồng nghĩa cửa hàng đã tiếp nhận đơn.
- **Chỉ luồng thuê nút bấm áp dụng giới hạn bán kính 5 km.**

## Hiện tượng

Khách đặt hàng tại `/shop`, nhập địa chỉ và chọn PayOS hoặc COD nhưng backend trả thông báo:

> Địa chỉ giao hàng nằm ngoài phạm vi 5 km của cửa hàng.

Mã lỗi liên quan: `ADDRESS_OUTSIDE_DELIVERY_AREA`.

## Điểm cần kiểm tra

Trong mã backend nhánh `origin/main` đã đối chiếu:

1. `POST /api/v1/storefront/orders`.
2. `src/orders/orders.service.ts`: `OrdersService.createStorefrontOrder()`.
3. `src/orders/delivery-eligibility.service.ts`: `DeliveryEligibilityService.verifyForStorefrontOrder()`.

Luồng tạo đơn gọi kiểm tra khoảng cách và có thể từ chối khi vượt 5.000 mét. Cần kiểm tra cả nhánh dùng địa chỉ lưu sẵn và nhánh nhận tọa độ trực tiếp; không chỉ bỏ điều kiện ở một nhánh.

## Thay đổi đề nghị

- Bỏ điều kiện từ chối đơn mua hàng thông thường vì khoảng cách vượt 5 km, cho cả khách vãng lai và khách đăng nhập.
- Không bắt buộc tọa độ GPS chỉ để xét điều kiện bán kính khi mua hàng thông thường. Vẫn kiểm tra thông tin người nhận, số điện thoại và địa chỉ hợp lệ.
- Có thể lưu khoảng cách và tọa độ hợp lệ để hỗ trợ giao hàng; không dùng chúng làm điều kiện chặn tạo đơn mua hàng.
- Tách chính sách thuê nút khỏi chính sách đặt hàng. Không tăng hoặc vô hiệu hóa hằng số khoảng cách dùng chung khiến luồng thuê nút mất giới hạn 5 km.
- Giữ kiểm tra trạng thái cửa hàng, tồn kho, giá, quyền truy cập, idempotency và điều kiện thanh toán hiện có.
- Không tự động đánh dấu đơn là đã được cửa hàng tiếp nhận chỉ vì khách đã thanh toán.
- Không suy ra thay đổi phí giao hàng từ yêu cầu bỏ giới hạn khoảng cách; phí giao hàng cần theo chính sách được thống nhất riêng.

## Kiểm tra nghiệm thu

| Trường hợp | Kết quả mong muốn |
| --- | --- |
| Khách vãng lai đặt đơn COD ngoài 5 km | Không bị chặn vì khoảng cách; cửa hàng được quyết định nhận đơn |
| Khách đăng nhập đặt đơn COD hoặc PayOS ngoài 5 km | Không bị chặn vì khoảng cách |
| Địa chỉ lưu sẵn ngoài 5 km | Đặt hàng thông thường được phép |
| Địa chỉ nhập mới ngoài 5 km | Đặt hàng thông thường được phép |
| Địa chỉ hợp lệ chưa có GPS | Không bị chặn chỉ vì thiếu GPS để tính bán kính |
| Đơn đã thanh toán | Trạng thái thanh toán và trạng thái cửa hàng tiếp nhận vẫn riêng biệt |
| Thuê nút ngoài 5 km | Vẫn bị chặn theo chính sách thuê nút |
| Thuê nút trong hoặc đúng 5 km | Tiếp tục xét các điều kiện thuê nút hiện có |

Lưu ý: Yêu cầu này bỏ giới hạn khoảng cách, không tự thay đổi yêu cầu đăng nhập của PayOS. Frontend hiện yêu cầu đăng nhập khi thanh toán PayOS; khách chưa đăng nhập có thể chọn COD. Nếu cần PayOS cho khách chưa đăng nhập, phải xác định và xử lý thành yêu cầu riêng.

## Trạng thái frontend

- Đã bỏ phần xét điều kiện bán kính 5 km trong checkout `/shop`.
- Đã cập nhật thông báo: đơn mua hàng không giới hạn khoảng cách, cửa hàng quyết định tiếp nhận.
- Khoảng cách vẫn có thể hiển thị để tham khảo hoặc lọc cửa hàng gần.
- Luồng thuê nút không được chỉnh sửa trong thay đổi này.
- Đã chạy 26 kiểm tra liên quan đến checkout, địa chỉ và thông báo giao hàng: đạt.
- Frontend build thành công; bản sửa chưa được triển khai lên Vercel trong phiên làm việc này.

## Giới hạn xác minh

Ghi chú dựa trên mã nguồn đã đối chiếu và thông báo lỗi trong ảnh người dùng cung cấp. Chưa kiểm tra giao dịch production có đăng nhập cho trường hợp này.

Theo yêu cầu người dùng, chỉ sửa frontend và viết ghi chú; **không chỉnh sửa backend cho thay đổi chính sách khoảng cách này**.
