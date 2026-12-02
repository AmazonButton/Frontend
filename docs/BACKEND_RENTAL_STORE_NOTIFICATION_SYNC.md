# Đồng bộ đăng ký thuê nút, thanh toán và thông báo đến đúng cửa hàng

Ngày bàn giao: 02/12/2026.

## 1. Mục tiêu cần backend xác nhận và triển khai

Khách chọn một cửa hàng nhận nút khi đăng ký thuê. Hợp đồng phải được lưu gắn với đúng cửa hàng này, để cửa hàng xem thông tin khách và nhận thông báo tương ứng:

- Thanh toán tại quầy: “Khách sẽ đến cửa hàng thanh toán tiền mặt và nhận nút”. Chưa được đánh dấu đã thanh toán.
- Chuyển khoản: chỉ sau khi backend xác minh thanh toán thành công mới thông báo “Khách đã thanh toán chuyển khoản, chờ nhận nút”.
- Cửa hàng khác không được xem hoặc nhận thông báo của hợp đồng này.

Đây là tài liệu đề xuất hợp đồng tích hợp, chưa phải xác nhận các trường/API/sự kiện bên dưới đã hoạt động trên server. Lần bàn giao này không chỉnh sửa backend. Sau khi backend chốt contract, frontend cần cập nhật theo contract đó.

## 2. Hiện trạng đã kiểm tra trong mã nguồn local

- Frontend `src/services/rentals.service.ts`, hàm `createRentalOrder`, hiện chỉ gửi `packageId` và `monthsRented` tới `POST /api/v1/rentals/order`.
- Tên người nhận, điện thoại, địa chỉ và ghi chú hiện có phần lưu localStorage; dữ liệu này không thay thế được lưu trữ backend và không bảo đảm đồng bộ giữa thiết bị khách/shop.
- Cửa hàng và phương thức khách chọn trên form chưa được gửi trong yêu cầu tạo hợp đồng hiện tại.
- Shop đã có màn hình “Đơn nút bấm trực tiếp”, đang gọi `GET /api/v1/stores/:storeId/rentals`. Cần backend xác nhận endpoint này có trên bản triển khai và trả những hợp đồng nào.
- Frontend đã có các listener cho sự kiện thuê nút, nhưng chưa thấy backend local phát các sự kiện tương ứng đến shop sau khi đăng ký/nhận tiền.
- Trong backend local, nhánh xử lý `BILLING_CHARGE_SETTLED` của `rentals/outbox-consumer.service.ts` có thông báo `PAYMENT_RECEIVED` cho khách; cần bổ sung thông báo đến đúng shop nhận nút.
- Backend local có API tạo phiếu tiền mặt, xem trước bàn giao và xác nhận thu tiền. Tạo phiếu chưa đồng nghĩa cửa hàng đã nhận tiền.

Không kết luận bản server đang chạy giống hoàn toàn mã local. Nhờ backend đối chiếu phiên bản triển khai trước khi sửa.

## 3. Thống nhất dữ liệu khi tạo hợp đồng

Đề xuất mở rộng `POST /api/v1/rentals/order` với các trường sau (tên chính thức cần backend xác nhận):

```json
{
  "packageId": 1,
  "monthsRented": 1,
  "paymentMethod": "CASH_STORE",
  "collectingStoreId": "12",
  "recipientName": "Khách hàng minh họa",
  "recipientPhone": "0912345678",
  "deliveryAddress": "Địa chỉ khách khai báo",
  "note": "Khách đến nhận tại quầy"
}
```

- `paymentMethod`: thống nhất `PAYOS` hoặc `CASH_STORE`; cả hai đều có shop nhận nút được chọn.
- Có thể dùng `pickupStoreId` thay cho `collectingStoreId`, nhưng cần thống nhất một tên trên API, database, response và socket. Phân biệt rõ với shop thu hộ/shop bàn giao nếu hệ thống đang có nhiều khái niệm.
- Địa chỉ khách khai báo là thông tin khách; không mặc định biến lựa chọn nhận tại cửa hàng thành giao tận nhà.
- Backend lấy danh tính khách từ token, kiểm tra cửa hàng hoạt động và đủ điều kiện phục vụ.
- Backend tự tính tiền theo gói/chính sách; không tin `amount`, giá thuê, tiền cọc hoặc danh tính khách do frontend tự gửi.
- Lưu các thông tin trên vào hợp đồng phía server. Không dùng localStorage hoặc BroadcastChannel làm nguồn dữ liệu chính.
- Chốt quy tắc idempotency cho thao tác tạo: gửi lại cùng yêu cầu không tạo hợp đồng mới, không tự hủy hợp đồng khác ngoài nghiệp vụ đã thống nhất.

Response cần đủ để hai bên hiển thị cùng dữ liệu: mã hợp đồng, trạng thái, thông tin người nhận, shop nhận nút (ID/tên/điện thoại/địa chỉ), phương thức thanh toán, mã khoản thu, phí thuê, tiền cọc, tổng phải trả và thời điểm tạo.

## 4. Hai luồng cần đồng bộ

### A. Khách chọn trả tiền mặt tại cửa hàng

1. Khách chọn shop và xác nhận đăng ký.
2. Backend tạo hợp đồng chờ thanh toán, lưu đúng shop và phương thức tiền mặt.
3. Sau khi transaction thành công, lưu/phát thông báo cho chủ shop hoặc nhân sự có quyền xử lý nút tại shop đó.
4. Shop thấy hợp đồng trong danh sách, kèm tên khách, điện thoại, gói, số nút, số tiền và ghi chú.
5. Khách đến quầy; nhân viên thực nhận tiền rồi thực hiện API xác nhận thu tiền hiện có.
6. Backend kiểm tra quyền shop, phiếu, số tiền, số dư ví và việc bàn giao theo cơ chế hiện có; chỉ thành công mới cập nhật trạng thái và phát thông báo kết quả.

Không thông báo “đã thanh toán” chỉ vì khách bấm xác nhận trên web. Không bắt khách chọn lại shop sau khi đã lưu shop khi tạo hợp đồng.

Các API tiền mặt đang có trong mã local:

- `POST /api/v1/rentals/:rentalId/cash-vouchers`
- `GET /api/v1/stores/:storeId/rentals/:rentalId/handover-preview`
- `POST /api/v1/stores/:storeId/rentals/:rentalId/confirm-cash-collection`

Nhờ backend chốt: phiếu được tạo kèm lúc đăng ký hay tạo bằng API riêng. Frontend không tự suy ra `chargeId` từ `rentalId`; cần trả mã khoản thu chính xác trong response.

### B. Khách chọn chuyển khoản

1. Tạo hợp đồng gắn shop nhận nút và phương thức `PAYOS`.
2. Gọi `POST /api/v1/rentals/:rentalId/payment-requests`.
3. Backend trả QR, số tiền, mã khoản thu và liên kết thanh toán thuộc đúng hợp đồng. Frontend hiển thị nguyên dữ liệu này.
4. Backend nhận và xác minh kết quả thanh toán, đối soát đúng khoản thu và số tiền.
5. Cập nhật trạng thái và lưu/phát thông báo đến khách cùng đúng shop nhận nút.
6. Shop thấy “Đã thanh toán — chờ nhận nút”, kiểm tra thông tin và bàn giao bằng quy trình hiện có.

Không đánh dấu đã thanh toán từ return URL, thao tác bấm nút hoặc thông báo tự tạo của frontend.

## 5. Thống nhất số tiền thuê và cọc

Yêu cầu của sản phẩm: khách trả một lần gồm tiền thuê kỳ đầu và tiền cọc. Ví dụ: 15.000đ + 200.000đ = 215.000đ.

- Tổng trên hợp đồng, khoản thu, response thanh toán và nội dung QR phải khớp nhau.
- Vẫn lưu riêng hai dòng tiền thuê/cọc để hoàn cọc đúng số tiền và giữ nguyên nghiệp vụ hoàn tiền.
- Tránh thu trùng tiền thuê từ khách và ví shop. Backend cần chốt chính sách đang áp dụng trước khi frontend đổi cách diễn giải.
- Hợp đồng/khoản thu cũ cần có cách xử lý rõ ràng; không chỉ đổi con số hiển thị thành 215.000đ khi khoản thu thực vẫn là 200.000đ.

## 6. API danh sách và chi tiết cho shop

Đề nghị xác nhận hoặc bổ sung `GET /api/v1/stores/:storeId/rentals` với phân trang và response thống nhất.

Mỗi bản ghi cần có:

- `rentalId`, `rentalCode`, `createdAt`, `status`.
- `recipientName`, `recipientPhone`, địa chỉ khách, `note`.
- Shop nhận nút, tên gói, số nút, số tháng.
- Phương thức và trạng thái thanh toán; phân biệt chờ trả tiền mặt, chờ chuyển khoản, đã trả tiền/chờ bàn giao, đã bàn giao, đã hủy.
- `chargeId`, tiền thuê, tiền cọc, tổng phải trả và thực nhận nếu có.

Lọc quyền bằng shop trong token và quan hệ hợp đồng phía server; không chỉ tin `storeId` URL. API chi tiết và bàn giao phải kiểm tra quyền tương tự. Không đưa token bí mật của phiếu vào danh sách đại trà hoặc thông báo.

Chốt response là `{ success, data, pagination }` hoặc cấu trúc khác cụ thể. Trả lỗi rõ khi chưa có API; frontend không được hiểu HTTP 404/403/500 là “không có đơn”.

## 7. Sự kiện thông báo đề xuất

Chỉ cần thống nhất một bộ tên; không phát nhiều alias cho cùng thao tác gây trùng thông báo.

| Thời điểm | Tên đề xuất | Nội dung phía shop |
| --- | --- | --- |
| Tạo hợp đồng trả tiền tại quầy thành công | `RENTAL_CASH_VISIT_CREATED` | Khách sẽ đến thanh toán tiền mặt và nhận nút |
| Backend xác minh chuyển khoản thành công | `RENTAL_PAYMENT_CONFIRMED` | Khách đã chuyển khoản, chờ nhận nút |
| Thu tiền mặt thành công | `RENTAL_CASH_COLLECTED` | Đã ghi nhận thu tiền mặt |
| Bàn giao thành công | `RENTAL_HANDOVER_COMPLETED` | Đã bàn giao nút cho khách |
| Hợp đồng bị hủy | `RENTAL_CANCELLED` | Hợp đồng đã hủy, cập nhật danh sách |

Payload tối thiểu đề xuất:

```json
{
  "eventId": "unique-event-id",
  "rentalId": "123",
  "rentalCode": "RNT-EXAMPLE",
  "storeId": "12",
  "paymentMethod": "CASH_STORE",
  "status": "PENDING_PAYMENT",
  "totalAmount": 215000,
  "occurredAt": "2026-12-02T10:00:00.000Z"
}
```

- Lưu thông báo bền vững và phát sau commit, ưu tiên outbox/retry hiện có.
- Chỉ gửi đến room/tài khoản có quyền tại shop nhận nút. Shop khác không được nhận.
- Frontend dùng sự kiện để làm mới API, không coi socket là bằng chứng độc lập để thay đổi trạng thái tiền.
- Webhook gửi lại nhiều lần không được ghi tiền, bàn giao hoặc thông báo nhiều lần.
- Đăng nhập lại/mất socket vẫn xem được đơn và thông báo đã lưu.
- Frontend hiện có listener một số tên như `RENTAL_PAID`, `RENTAL_PAYMENT_CONFIRMED`, `RENTAL_CREATED`; cần chốt tên chính thức rồi đồng bộ, không coi các listener này là bằng chứng backend đã phát sự kiện.

## 8. Kiểm thử nghiệm thu chung

1. Khách chọn shop A và trả tiền mặt: A thấy đơn chờ khách đến, B không thấy/không nhận thông báo.
2. Khách chọn shop A và chuyển khoản: trước thanh toán không hiện “đã trả tiền”; sau xác minh thành công A nhận thông báo và danh sách cập nhật.
3. Tổng 215.000đ: hợp đồng, khoản thu, QR và tiền nhận khớp; tiền thuê và tiền cọc vẫn có hai dòng kế toán riêng.
4. Chỉ quay về return URL chưa thanh toán: vẫn chờ thanh toán.
5. Tải lại trang hoặc dùng hai máy/trình duyệt khác nhau: thông tin khách/shop vẫn đúng, không phụ thuộc localStorage.
6. Ví shop thiếu tiền: báo đúng lỗi/số thiếu, không xác nhận thu hoặc bàn giao thành công giả.
7. Bấm xác nhận hai lần/webhook trùng: không tạo/thu/bàn giao/thông báo trùng.
8. Hủy hợp đồng: hai phía cập nhật trạng thái đúng; không tự đổi nhãn để che trạng thái API.
9. Tạo mới không trả nhầm hợp đồng đã hủy. Chốt rõ chính sách tự hủy đơn nháp cũ nếu backend đang áp dụng.
10. Shop B đổi ID URL sang hợp đồng của A: bị từ chối.

## 9. Backend cần bàn giao lại cho frontend

- Swagger hoặc mẫu request/response chính thức, bao gồm các trường mới.
- Tên sự kiện, payload, room nhận và API lịch sử thông báo.
- Quyền từng role và danh sách mã lỗi liên quan.
- Chính sách tiền thuê/cọc, cách xử lý khoản thu cũ và thời điểm bắt đầu tính hạn thuê.
- Phiên bản/commit đã triển khai và môi trường để hai bên kiểm thử bằng hai tài khoản khách–shop riêng.
- Bằng chứng kiểm thử các tình huống trên. Không gửi token đăng nhập, khóa PayOS hoặc dữ liệu khách thật trong tài liệu bàn giao.
