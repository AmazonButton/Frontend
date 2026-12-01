# Báo cáo lỗi `502 Bad Gateway` đồng loạt trên `/auth/refresh`, `/orders` và `/products`

## 1. Hiện tượng ghi nhận

Ngay sau khi người dùng đăng nhập và vào màn hình `StoreDashboard`, Console trình duyệt ghi nhận cả 3 endpoint độc lập đồng loạt trả về **`502 (Bad Gateway)`**:

| Thời điểm / Luồng | Method & Endpoint | HTTP Status |
| --- | --- | --- |
| Làm mới token (`api.ts:300`) | `POST /api/v1/auth/refresh` | `502 Bad Gateway` |
| Tải danh sách đơn hàng (`StoreDashboard.tsx:474`) | `GET /api/v1/orders?page=2&pageSize=100` | `502 Bad Gateway` |
| Kiểm tra giới hạn sản phẩm (`useStoreListingAccess.ts:33`) | `GET /api/v1/products?page=1&pageSize=1` | `502 Bad Gateway` |

## 2. Nhận định nguyên nhân

- Lỗi **`502 Bad Gateway`** phát sinh từ tầng Reverse Proxy / Upstream (Render hoặc kết nối tới backend/DB), **không phải lỗi từ code frontend**.
- Việc cả `/auth/refresh`, `/orders` và `/products` cùng lúc bị `502` cho thấy tại thời điểm gọi, instance backend trên Render đang gặp một trong các tình trạng:
  1. Instance đang khởi động lại / cold start / vừa deploy lại.
  2. Process NestJS bị crash hoặc quá tải event loop khi nhận các request sau đăng nhập.
  3. Kết nối DB Supabase pooler (port `6543`) bị chập chờn hoặc hết connection khiến request timeout ở tầng proxy.

## 3. Đề nghị Backend kiểm tra

1. Kiểm tra log Render (deploy/restart events, memory/CPU spike, unhandled exception) quanh thời điểm **22:11 (giờ VN) ngày 01/12/2026**.
2. Kiểm tra kết nối tới Supabase pooler (`6543`) xem có lỗi `Can't reach database server` / transaction timeout hay không.
3. Kiểm tra riêng endpoint `POST /api/v1/auth/refresh`: đảm bảo không bị nghẽn query/DB lock khi có nhiều request gọi đồng thời sau lúc đăng nhập.
4. Nếu có cấu hình healthcheck / auto-restart hoặc multi-node trên Render, nhờ backend kiểm tra lại để tránh rớt `502` khi người dùng vừa đăng nhập xong.

> Phạm vi tài liệu này là báo cáo sự cố `502` để backend kiểm tra hạ tầng và server log; không có thay đổi mã backend trong lần bàn giao này.
