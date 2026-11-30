ui# Yêu cầu Backend: lý do từ chối đơn và đồng bộ GPS cửa hàng

Ngày: 30/11/2026

## Phạm vi và trạng thái bàn giao

- Theo yêu cầu của người dùng, **không chỉnh sửa backend**. Tài liệu này là yêu cầu gửi đội Backend, không phải xác nhận đã triển khai.
- Đã hoàn tác các thay đổi backend do trợ lý thực hiện trong phiên này ở cả `backend` và `Backend-latest`, gồm mã nguồn, schema Prisma, migration mới, test mới và phần ghi thêm trong `SESSION_HANDOFF.md`.
- Prisma Client local đã được tạo lại theo schema ban đầu. Không chạy migration, không triển khai và không thay đổi database đang hoạt động.
- Giữ lại thay đổi frontend. Các phần phụ thuộc API bên dưới chỉ hoạt động đầy đủ khi Backend bổ sung và triển khai hợp đồng tương ứng.
- Hai thư mục backend có mức hỗ trợ GPS khác nhau; cần kiểm tra đúng nhánh đang triển khai. Không sao chép nguyên nhánh này sang nhánh kia.

## 1. Chủ shop từ chối đơn, khách xem đúng lý do

### Vấn đề

Frontend có hộp chọn/nhập lý do, nhưng mã backend được kiểm tra chưa nhận `reason` trong DTO cập nhật trạng thái. Controller chưa chuyển lý do vào service; service dùng lý do cố định; transaction chưa ghi lý do vào đơn hàng. Socket và FCM chưa truyền đầy đủ lý do.

Lưu lý do trong localStorage chỉ có tác dụng trên trình duyệt đó, không đồng bộ được shop và khách ở thiết bị khác.

### Hợp đồng API yêu cầu

`PATCH /api/v1/orders/:id/status`

```json
{
  "status": "REJECTED",
  "reason": "Địa chỉ giao quá xa / ngoài bán kính"
}
```

1. DTO cho phép `reason` là chuỗi, trim khoảng trắng và giới hạn 1.000 ký tự. Trường này có thể tùy chọn để tương thích client cũ; lý do thiếu/rỗng phải có giá trị mặc định rõ ràng, thống nhất.
2. Controller truyền lý do đã validate vào service; không loại bỏ trường hoặc trả lỗi `property reason should not exist`.
3. Transaction lưu lý do vào `failureNote`; với đơn bị shop từ chối, dùng `failureReasonCode: STORE_REJECTED`. Dùng các trường đã có trong schema nếu phù hợp.
4. Giữ kiểm tra quyền theo shop và đồ thị chuyển trạng thái. Kiểm tra lại trạng thái dưới row lock để tránh tranh chấp với thao tác tiếp nhận/giao hàng.
5. Retry không hoàn tồn kho hai lần, không ghi đè lý do của đơn đã kết thúc; đơn đã thanh toán giữ đúng quy trình hoàn tiền.
6. Lý do nhập tự do có chữ `TIMEOUT`, `EXPIRED` hoặc “Hết hạn” không được vô tình kích hoạt nhánh hủy tự động. Nên phân biệt nguyên nhân hệ thống bằng mã nghiệp vụ riêng.
7. Response cập nhật, API chi tiết và API danh sách đơn phải trả `orderStatus`, `failureNote`, `failureReasonCode` đã lưu. Tải lại trang/đăng nhập thiết bị khác phải nhận cùng lý do.

Ví dụ dữ liệu đơn trả về trong `data`:

```json
{
  "orderId": "123",
  "orderStatus": "REJECTED",
  "failureNote": "Địa chỉ giao quá xa / ngoài bán kính",
  "failureReasonCode": "STORE_REJECTED"
}
```

### Realtime và thông báo

- `ORDER_STATUS_CHANGED` gửi đúng phòng shop và khách, có `order`, `reason`, `storeId`, `customerId`. `reason` lấy từ đơn đã lưu, không lấy một bản request chưa xác nhận.
- Nếu sử dụng `ORDER_CANCELLED` cho luồng từ chối, giữ nguyên trạng thái `REJECTED` và lý do, tránh phát các sự kiện mâu thuẫn.
- FCM kèm lý do trong nội dung và dữ liệu; phân biệt từ chối bởi shop với khách tự hủy.
- Frontend đã đổi toast thành “Cửa hàng từ chối tiếp nhận đơn”, hiển thị đầy đủ lý do. Đây là kết quả xử lý đơn, không phải lỗi hệ thống.

### File Backend cần kiểm tra

- `src/orders/dto/update-order-status.dto.ts`
- `src/orders/orders.controller.ts`
- `src/orders/orders.service.ts`
- `src/orders/orders.repository.ts`
- `src/orders/dto/order-response.dto.ts`
- `src/notifications/notifications.service.ts`

Tham khảo thêm: [Tài liệu khuyến nghị từ chối đơn](BACKEND_ORDER_REJECTION_RECOMMENDATIONS.md).

## 2. Đồng bộ GPS shop với khoảng cách trên trang mua hàng

### Hiện tượng

Ảnh người dùng cung cấp hiển thị shop ở BE3, Vinhomes Grand Park, GPS khoảng `10.844065, 106.845846`; khách ở S2.02 cùng khu nhưng thẻ sản phẩm hiển thị hơn 1.100 km. Chưa kiểm tra trực tiếp dữ liệu production nên chưa khẳng định tọa độ nào đang sai trong database.

Mã nguồn được kiểm tra cho thấy API catalog chưa chọn/trả `latitude`, `longitude` của shop. Frontend trước đó còn lưu kết quả tìm tọa độ theo mã shop, không gắn với địa chỉ, nên có thể dùng dữ liệu cũ sau khi shop đổi vị trí.

### Lưu và trả GPS shop

1. `PATCH /api/v1/stores/me` nhận `latitude`, `longitude` theo quyền chủ shop/quản lý, validate phạm vi vĩ độ [-90, 90], kinh độ [-180, 180], cặp tọa độ hợp lệ và không dùng `(0, 0)` làm vị trí đã xác nhận.
2. Repository lưu GPS thật được chủ shop xác nhận. Không tự điền tọa độ trung tâm thành phố/quận cho shop chưa xác định vị trí.
3. `GET /api/v1/stores/me` trả GPS đã lưu; giao diện cần nhận lại chính dữ liệu server xác nhận sau khi lưu.
4. `GET /api/v1/products/storefront/catalog` chọn GPS trong truy vấn và trả dưới `product.store`, cùng tên/địa chỉ shop. Prisma Decimal cần chuyển thành JSON number hoặc `null`.
5. API danh sách/chi tiết shop dùng cho chọn cửa hàng cũng phải trả tọa độ nhất quán, không chỉ sửa riêng catalog.

Ví dụ phần `store` trong từng sản phẩm:

```json
{
  "store": {
    "id": "123",
    "storeId": "123",
    "name": "Tên cửa hàng",
    "address": "Địa chỉ kho hàng thực tế",
    "latitude": 10.844065,
    "longitude": 106.845846
  }
}
```

Nếu chưa có GPS, trả `null`; không trả tọa độ đoán như dữ liệu chính xác.

### Đồng bộ khi shop đổi địa chỉ/vị trí

- Sau khi lưu thành công, vô hiệu hóa cache shop/catalog và cache báo giá giao hàng có liên quan trên mọi instance.
- Phát sự kiện công khai tối thiểu `STORE_UPDATED` với `{ "storeId": "123" }`; không phát thông tin tài khoản riêng tư. Frontend đã đăng ký sự kiện này để tải lại catalog.
- Khách trên trình duyệt/thiết bị khác phải nhận tọa độ mới từ API. Không dựa vào localStorage của trình duyệt chủ shop.
- Nếu không có realtime, API vẫn phải trả dữ liệu mới khi khách tải lại hoặc polling.

### Đồng bộ khi khách đổi địa chỉ hoặc vị trí giao hàng

- Frontend hiện đã tính lại khoảng cách khi `deliveryLocation` thay đổi. Backend cần hỗ trợ tính lại khoảng cách chính sách giao hàng theo vị trí mới, không dùng kết quả của địa chỉ trước.
- Áp dụng khi khách chọn địa chỉ đã lưu khác, đổi địa chỉ mặc định, nhập địa chỉ mới rồi chọn gợi ý, chọn điểm trên bản đồ hoặc dùng vị trí hiện tại có sự cho phép của khách. Không tự theo dõi GPS liên tục hoặc thay địa chỉ giao hàng khách đã chọn.
- Cần API báo khoảng cách từ **vị trí giao hàng đang chọn** đến từng shop trong danh sách sản phẩm (ưu tiên hỗ trợ nhiều shop trong một request để giảm số lần gọi). Đội Backend xác nhận endpoint và hợp đồng cụ thể; không mặc định API báo giá dành cho nút IoT dùng được cho toàn bộ catalog.
- Với địa chỉ đã lưu, nhận `addressId` và kiểm tra quyền sở hữu. Với địa chỉ mới chưa lưu, cần hỗ trợ tọa độ điểm khách chọn đã được validate. Backend lấy tọa độ shop từ database, không tin GPS shop hoặc số km client gửi lên; giới hạn số shop và tần suất gọi.
- Mỗi kết quả cần có `storeId`, `distanceMeters`, `maxDistanceMeters`, `eligible`, `distanceSource`; response phải gắn với địa chỉ/tọa độ yêu cầu để frontend bỏ kết quả cũ nếu khách đổi vị trí trong lúc chờ.
- Sau khi đổi vị trí, cập nhật số km và màu cho từng shop: xanh khi <= 5.000 m, đỏ khi > 5.000 m, theo cùng nguồn đo với điều kiện đặt hàng. Trong lúc chưa có kết quả mới, không tiếp tục trình bày số km cũ như khoảng cách của địa chỉ mới.
- Cache phải bao gồm phiên bản tọa độ của cả shop và vị trí giao hàng khách. Cùng tài khoản nhưng chọn địa chỉ khác phải có kết quả riêng; không cache chỉ theo customerId hoặc storeId.
- Khi đặt hàng, Backend kiểm tra lại khoảng cách với đúng địa chỉ mới nhất được khách xác nhận và lưu snapshot trên đơn. Không tự sửa vị trí của đơn đã tạo khi khách đổi địa chỉ sau đó.

### Khoảng cách và điều kiện giao 5 km

- Thẻ sản phẩm frontend đang dùng khoảng cách đường chim bay theo tọa độ để tham khảo, hiển thị 1 chữ số thập phân; đây chưa phải quãng đường chạy xe.
- Backend phải tự xác định điều kiện giao khi báo giá/tạo đơn, không tin khoảng cách/màu nhãn/shippingFee do client gửi.
- Nếu chính sách dùng khoảng cách đi xe Goong thì cần trả `distanceMeters`, `maxDistanceMeters`, `eligible`, `distanceSource` để frontend có thể hiển thị theo cùng thước đo. Ngưỡng xét theo số mét gốc: <= 5.000 m hợp lệ, > 5.000 m ngoài phạm vi.
- Cache khoảng cách phải gắn với cả tọa độ shop và địa chỉ khách; thay đổi một bên phải tính lại. Với đơn đã tạo, giữ snapshot giao hàng, không sửa lịch sử theo GPS hiện tại.
- Không tìm được vị trí/đường đi phải trả trạng thái chưa xác định; không biến thành số km giả.

### Khác biệt giữa hai bản backend local

- `backend`: schema Store và DTO/repository hồ sơ shop được kiểm tra chưa có đầy đủ GPS; đội Backend cần migration thêm cột nullable nếu database thực tế còn thiếu, rồi generate Prisma theo schema thống nhất.
- `Backend-latest`: đã có hỗ trợ GPS hồ sơ shop; vẫn cần kiểm tra catalog trả GPS và luồng vô hiệu hóa cache/realtime.
- Kiểm tra database thực tế trước khi migration; không backfill tất cả shop bằng cùng một tọa độ.

File cần rà soát: `prisma/schema.prisma`, migrations, `src/stores/*`, `src/stores/dto/*`, `src/products/products.repository.ts`, `src/products/products.service.ts`, và dịch vụ delivery eligibility/cache.

## 3. Tiêu chí nghiệm thu Backend

1. Hai trình duyệt hoặc hai thiết bị: shop từ chối với lý do riêng; khách thấy đúng nội dung ngay và sau khi tải lại. Thử tiếng Việt, xuống dòng và chuỗi chứa `EXPIRED`.
2. Thiếu quyền/sai shop bị từ chối. Retry và thao tác đồng thời không gây hoàn tồn/hoàn tiền lặp hoặc sửa lý do của đơn đã kết thúc.
3. Shop lưu GPS mới; GET hồ sơ và catalog trả cùng GPS. Khách nhận cập nhật mà không cần xóa dữ liệu trình duyệt thủ công.
4. Kiểm chứng GPS thực tế của BE3 và S2.02: không còn hiện hơn 1.100 km do tọa độ cũ/sai. Không hardcode một khoảng cách kỳ vọng khi chưa đo hai điểm thực tế.
5. Kiểm tra 4.999 m, 5.000 m và 5.001 m bằng cùng nguồn đo với chính sách tạo đơn; không xét dựa trên số km đã làm tròn.
6. Shop chưa có GPS không được nhận tọa độ trung tâm mặc định hoặc hiển thị một khoảng cách giả.
7. Build và test nhánh Backend triển khai phải qua. Các lỗi typecheck thiết bị/IoT và test khác đã quan sát cần được đội Backend kiểm tra riêng; tài liệu này không xác nhận backend build thành công.
8. Khách đổi từ địa chỉ A sang B: mọi shop trong catalog cập nhật số km theo B, không cần tải lại trang. Kiểm tra một shop từ trong 5 km chuyển ra ngoài 5 km và ngược lại.
9. Khách đổi nhanh A → B → C trong khi API phản hồi chậm: chỉ hiển thị kết quả của C; cache/kết quả A hoặc B không ghi đè. Kiểm tra cả địa chỉ đã lưu và địa chỉ mới chưa lưu.

## 4. Lưu ý tích hợp frontend hiện tại

- Frontend đang gửi `{ status: 'REJECTED', reason }`. Backend chưa hỗ trợ DTO này có thể trả HTTP 400; cần triển khai Backend tương ứng trước khi nghiệm thu luồng từ chối.
- Frontend không thể đảm bảo lưu lý do xuyên thiết bị hay sửa GPS trong database thay cho Backend.
- Frontend đã ưu tiên GPS từ API, bỏ cache tọa độ cũ theo mã shop và bỏ cách đoán tâm quận. Khi API thiếu GPS hoặc geocoding thất bại, giao diện có thể hiện “Chưa xác định khoảng cách”.
- Không dùng fallback bỏ trường `reason` để coi là đã hoàn thành yêu cầu: cách đó có thể đổi trạng thái nhưng làm mất lý do khách cần thấy.
