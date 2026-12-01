# Đề nghị backend kiểm tra lỗi 502 và tối ưu API ưu đãi sản phẩm (`GET /products/:id/discounts`)

## 1. Hiện tượng ghi nhận

Console trình duyệt ghi nhận lỗi `502 (Bad Gateway)` khi frontend gọi API lấy danh sách ưu đãi của sản phẩm:

- **Endpoint:** `GET /api/v1/products/47/discounts` (ví dụ `productId = 47`)
- **HTTP Status:** `502 Bad Gateway`
- **Vị trí gọi trên frontend:** `src/services/product-discounts.ts` → `src/hooks/useProductDiscounts.ts`

## 2. Nguyên nhân phía luồng gọi hiện tại

Hiện tại, để hiển thị giá ưu đãi cho danh sách sản phẩm (trên trang mua sắm, trang chủ khách hàng, quản lý sản phẩm cửa hàng), frontend phải gọi `GET /api/v1/products/:id/discounts` **riêng lẻ cho từng sản phẩm** theo từng batch 4 request song song (`N+1` request).

Khi danh sách có nhiều sản phẩm hoặc người dùng chuyển tab / nhận sự kiện cập nhật danh mục (`CATALOG_UPDATED`, `PRODUCT_UPDATED`):
- Số lượng request đồng thời tăng cao lên backend và DB pooler (Supabase port 6543).
- Nếu gặp thời điểm instance Render đang khởi động lại hoặc kết nối DB pooler chập chờn, tầng Reverse Proxy/Edge dễ trả về `502 Bad Gateway` cho các request này.

## 3. Đề nghị backend kiểm tra và hỗ trợ

1. **Kiểm tra lỗi `502` ở endpoint `GET /api/v1/products/:id/discounts`:**
   - Kiểm tra xem endpoint này có query nặng, timeout, hay bị nghẽn DB pooler khi nhận nhiều request song song hay không.

2. **Cung cấp cơ chế lấy ưu đãi theo danh sách (giảm từ N+1 request xuống 1 request):**
   Đề xuất backend hỗ trợ **1 trong 2 phương án** sau (ưu tiên Phương án A):

   - **Phương án A (Ưu tiên): Trả kèm `discounts` trong danh sách sản phẩm**
     - Khi gọi `GET /api/v1/products` và `GET /api/v1/products/storefront/catalog`, mỗi item sản phẩm trả kèm trường `discounts` (các chương trình giảm giá `ACTIVE` hoặc toàn bộ danh sách theo schema hiện tại của `ProductDiscount`: `discountId`, `productId`, `discountPercent`, `discountAmount`, `startAt`, `endAt`, `status`).

   - **Phương án B: Bổ sung endpoint batch**
     - Ví dụ: `GET /api/v1/products/discounts?productIds=1,2,3,47`
     - Trả về object map theo `productId` hoặc mảng các `ProductDiscount` để frontend gộp vào state chỉ bằng **1 request duy nhất**.

## 4. Thông tin cần backend phản hồi

- Tình trạng lỗi `502` trên `GET /api/v1/products/:id/discounts` (do hạ tầng Render/DB hay do xử lý trong endpoint).
- Phương án tối ưu backend chọn triển khai (Phương án A hay B), kèm ví dụ response và quyền truy cập (public cho storefront hay yêu cầu JWT) để frontend tích hợp đồng bộ.

> Phạm vi tài liệu này là đề nghị kiểm tra và bổ sung từ phía backend; không có thay đổi mã backend trong lần bàn giao này.
