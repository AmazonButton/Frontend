# Yêu cầu API tổng hợp gói dịch vụ của các cửa hàng

Ngày: 01/12/2026

## Vấn đề hiện tại

Trang Admin → Gói dịch vụ → Cửa hàng đã mua & sử dụng gói đang phải gọi `GET /api/v1/store/subscriptions/current?storeId=...` riêng cho từng cửa hàng. Với 38 cửa hàng, frontend phải gửi khoảng 38 request để lấy thông tin gói, ngoài request lấy danh sách cửa hàng. Bảng phải chờ các request hoàn tất nên lần mở đầu chậm.

Frontend đã dùng bộ nhớ đệm 30 giây và dùng chung request đang chạy để giảm gọi trùng. Nút cập nhật chủ động vẫn lấy dữ liệu mới. Đây chỉ là giảm tải khi quay lại trang; cần API tổng hợp để cải thiện lần tải đầu.

## API đề xuất

`GET /api/v1/admin/store-subscriptions/overview?page=1&pageSize=10&search=&filter=ALL`

Tên route có thể điều chỉnh theo quy ước backend. Vui lòng gửi lại hợp đồng API chính thức để frontend tích hợp.

Tham số:

- `page`: trang hiện tại, bắt đầu từ 1.
- `pageSize`: số dòng mỗi trang, mặc định 10, tối đa 100.
- `search`: tìm tên cửa hàng, mã cửa hàng, chủ shop, email hoặc số điện thoại.
- `filter`: `ALL`, `SUBSCRIBED`, `UNSUBSCRIBED`, `EXEMPT`.

API phải trả cả cửa hàng chưa đăng ký gói, không chỉ các bản ghi subscription.

## Dữ liệu phản hồi đề xuất

```json
{
  "success": true,
  "data": {
    "items": [
      {
        "storeId": "123",
        "storeName": "Cửa hàng mẫu",
        "storeCode": "STORE-EXAMPLE",
        "storeStatus": "ACTIVE",
        "ownerName": "Chủ cửa hàng",
        "email": "owner@example.com",
        "phone": "0900000000",
        "isGrandfathered": true,
        "subscription": {
          "subscriptionId": "51",
          "status": "ACTIVE",
          "startDate": "2026-11-14T16:21:00.000Z",
          "endDate": "2026-12-14T16:21:00.000Z",
          "daysRemaining": 14,
          "plan": {
            "planId": "1",
            "planCode": "TRIAL",
            "planName": "Gói dùng thử 30 ngày",
            "price": 0,
            "durationDays": 30,
            "maxProducts": 100
          }
        },
        "statusCategory": "SUBSCRIBED",
        "canListProducts": true,
        "listingStatusReason": "GRANDFATHERED"
      }
    ],
    "summary": {
      "totalStores": 38,
      "subscribedStores": 4,
      "unsubscribedStores": 3,
      "exemptStores": 31
    },
    "asOf": "2026-12-01T07:30:00.000Z"
  },
  "pagination": {
    "page": 1,
    "pageSize": 10,
    "totalItems": 38,
    "totalPages": 4,
    "hasNextPage": true,
    "hasPrevPage": false
  }
}
```

Ví dụ trên chỉ minh họa cấu trúc, không phải dữ liệu đối soát thực tế.

## Quy tắc nghiệp vụ cần thống nhất

- Có gói đăng ký thì luôn trả ngày bắt đầu, hết hạn, trạng thái và thông tin gói thực tế, kể cả cửa hàng được miễn trừ. Không thay thời hạn gói đã mua bằng “Vô thời hạn”.
- Cửa hàng không có gói trả `subscription: null`. Quyền miễn trừ và quyền đăng bán là các trường độc lập với thời hạn gói.
- Backend xác định gói hiện tại một cách nhất quán khi có lịch sử nhiều gói hoặc gói gia hạn chưa bắt đầu; không chọn ngẫu nhiên một bản ghi.
- `daysRemaining` tính từ `endDate` và thời gian server: làm tròn lên số ngày còn lại, tối thiểu 0. Trả `asOf` để biết thời điểm tính. Ngày giờ trả ISO 8601 có múi giờ; frontend hiển thị theo giờ Việt Nam.
- Các nhóm thống kê phải có định nghĩa rõ, không đếm trùng. Gói dùng thử miễn phí không được ghi thành “đã mua gói trả phí”. Nếu cần số cửa hàng trả phí, bổ sung trường thống kê riêng và mô tả cách tính.
- `summary` lấy trên toàn bộ phạm vi người dùng được phép xem, không chỉ 10 dòng của trang. Đề xuất áp dụng `search` nhưng không áp dụng `filter` vào các bộ đếm nhóm; vui lòng xác nhận quy tắc trong tài liệu API.
- `pagination.totalItems` phản ánh đúng cả `search` và `filter`. Sắp xếp ổn định để chuyển trang không lặp hoặc mất dòng.
- Lỗi truy vấn phải trả lỗi rõ ràng; không trả danh sách rỗng hoặc `subscription: null` để thay cho lỗi hệ thống.

## Phân quyền và hiệu suất

- Chỉ cho vai trò quản trị có quyền xem gói dịch vụ. Kiểm tra quyền tại server; không mở public và không cho chủ cửa hàng xem dữ liệu cửa hàng khác.
- Dùng truy vấn tổng hợp/join hoặc batch query; tránh gọi lại logic truy vấn riêng từng cửa hàng trong vòng lặp gây N+1 ở backend.
- Giữ nguyên các API đăng ký, thanh toán, cập nhật gói và quyền đăng bán hiện có. API này phục vụ đọc báo cáo.
- Nếu có cache, cần làm mới phù hợp khi đăng ký, gia hạn, đổi trạng thái gói hoặc thay đổi cửa hàng. Nêu rõ thời gian cache và cách lấy bản mới khi Admin bấm cập nhật.

## Tiêu chí nghiệm thu

1. Trang Admin chỉ cần một request tới API tổng hợp để nhận danh sách, thống kê và phân trang; không cần gọi current subscription theo từng cửa hàng.
2. Đối chiếu được dữ liệu với API gói hiện tại trên cửa hàng có gói, hết hạn, chưa mua, dùng thử và miễn trừ nhưng vẫn có gói.
3. Tìm kiếm, bộ lọc, chuyển trang trả đủ và đúng dữ liệu; thống kê không bị giới hạn theo số dòng của trang.
4. Kiểm tra quyền truy cập và các trường hợp API lỗi.
5. Backend cung cấp route/DTO cuối cùng, ví dụ response, quy tắc thống kê và kết quả đo thời gian phản hồi để frontend tích hợp.

## Phạm vi thay đổi

Đây là tài liệu yêu cầu gửi backend. Chưa chỉnh sửa backend và chưa tích hợp route đề xuất vào frontend.
