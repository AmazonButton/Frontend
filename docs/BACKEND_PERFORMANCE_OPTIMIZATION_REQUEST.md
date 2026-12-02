# Đề xuất Backend tối ưu tốc độ tải trang cho 3 vai trò (Admin, Chủ cửa hàng, Khách hàng)

Tài liệu này tổng hợp các điểm nghẽn API hiện tại ở Frontend (đã tối ưu code-splitting + `React.lazy` + WebSocket) và đề xuất phía Backend hỗ trợ để tăng tốc độ phản hồi mà **không làm thay đổi luồng nghiệp vụ**.

---

## 1. Vai trò Admin (`/admin/dashboard` & các trang đối soát)

### Điểm nghẽn hiện tại
- `AdminDashboard.tsx` hiện phải gọi đồng thời **9 API** qua `Promise.all` ngay khi mở trang (`pending`, `stats`, `logs`, `unassigned`, `stores`, `users`, `service-plans`, `devices`, `memberships`). Tốc độ mở trang phụ thuộc vào API chậm nhất trong 9 API này.

### Đề xuất cho Backend
1. **Tạo API tổng hợp nhẹ cho màn hình tổng quan Admin** (hoặc hỗ trợ tham số `summary=true`):
   - Trả về bộ số liệu đếm (`pendingStoresCount`, `totalStores`, `totalUsers`, `totalDevices`, `pendingWithdrawalsCount`, `pendingRefundsCount`) trong **1 request** với các câu query `COUNT` / `GROUP BY` có index.
   - Các tab chi tiết (`stores`, `users`, `devices`, `logs`, `service-plans`) chỉ tải khi Admin chuyển sang tab tương ứng.
2. **Phân trang & rút gọn payload ở Backend**:
   - Các endpoint danh sách (`stores`, `users`, `devices`, `orders`, `audit-logs`) hỗ trợ `page` & `pageSize` mặc định (ví dụ `20`) và không join các bảng nặng không cần thiết ở danh sách bảng.
3. **Đánh index Database** cho các cột hay lọc/sắp xếp: `status`, `storeId`, `createdAt`, `updatedAt`.

---

## 2. Vai trò Chủ cửa hàng (`/store/dashboard`, `/store/refunds`, `/store/devices`, `/store/products`)

### Điểm nghẽn hiện tại
- Ở `/store/refunds`, khi mở chi tiết một khoản hoàn tiền (`GET /store/payment-refunds/obligations/:id`), payload của `obligation.order` hiện chỉ có `orderCode`, `orderStatus`, `paymentStatus`, nên Frontend phải gọi thêm **1 API** `GET /orders/:orderId` để lấy `createdAt`, `customer`, `shippingPhone`, `shippingAddress`, `store.name`, `items`.

### Đề xuất cho Backend
1. **Nhúng sẵn thông tin đơn hàng cơ bản vào `GET /store/payment-refunds/obligations/:id`**:
   - Trả thêm `createdAt`, `customer { fullName, phone }`, `shippingRecipientName`, `shippingPhone`, `shippingAddress`, `store { name }`, `items` ngay trong `obligation.order` để Frontend bỏ được request `GET /orders/:orderId` dư thừa khi mở popup chi tiết.
2. **Tối ưu danh sách đơn hàng & sản phẩm của cửa hàng**:
   - Đảm bảo `GET /orders` (lọc theo `storeId`) và `GET /products` có phân trang chuẩn, index theo `(storeId, status, createdAt)` và bật nén `gzip` / `brotli` ở HTTP response.
3. **Đẩy đủ sự kiện WebSocket theo `storeId`**:
   - Đảm bảo emit `ORDER_CREATED`, `ORDER_STATUS_CHANGED`, `ORDER_CANCELLED`, `ORDER_PAYMENT_CONFIRMED`, `ORDER_REFUND_REQUIRED`, `ORDER_REFUNDED`, `WALLET_UPDATED` đúng room `storeId` để Chủ cửa hàng nhận cập nhật tức thì mà không cần tăng tần suất polling.

---

## 3. Vai trò Khách hàng (`/shop`, `/customer/orders`, `/customer/banking`, `/customer/rentals`)

### Đề xuất cho Backend
1. **Trang Mua sắm (`/shop` & `/customer/home`)**:
   - Hỗ trợ `Cache-Control` ngắn (ví dụ `public, max-age=30, stale-while-revalidate=60`) cho danh mục sản phẩm & danh sách cửa hàng công khai để khách chuyển qua lại giữa các trang gần như tức thì.
   - Trả ảnh sản phẩm dạng URL đã tối ưu kích thước (thumbnail) thay vì ảnh gốc dung lượng lớn hoặc base64.
2. **Trang Đơn hàng & Xác minh ngân hàng (`/customer/orders`, `/customer/banking`)**:
   - Giữ payload lịch sử xác minh (`verification-sessions`) gọn nhẹ, có phân trang (`page`, `pageSize`).
   - Emit sự kiện WebSocket về room `customerId` khi trạng thái đơn hàng, thanh toán PayOS, hoặc xác minh ngân hàng hoàn tất (`VERIFIED` / `REFUNDED`) để trang khách hàng cập nhật ngay lập tức.

---

## 4. Tối ưu hạ tầng chung phía Backend (tác động nhanh nhất)
- **Bật nén HTTP (`compression` gzip/brotli)** cho toàn bộ JSON API.
- **Connection pooling & Redis cache** cho các query đọc lặp lại nhiều (`products`, `service-plans`, `store stats`).
- **Tối ưu N+1 query** ở các endpoint trả về danh sách đơn hàng, hoàn tiền và thiết bị.
