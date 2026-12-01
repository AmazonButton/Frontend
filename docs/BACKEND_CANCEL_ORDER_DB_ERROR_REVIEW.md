# Báo cáo lỗi truy vấn dữ liệu khi khách hàng hủy đơn (`POST /orders/:id/cancel`)

## 1. Hiện tượng

Khi khách hàng bấm **Xác nhận hủy đơn hàng** (đơn đã thanh toán qua PayOS, trạng thái `CONFIRMED` / *Đã tiếp nhận*):
- Lần bấm 1 và lần bấm 2: Backend trả về lỗi với thông báo **`"Đã có lỗi xảy ra khi truy vấn dữ liệu. Vui lòng thử lại sau."`**
- Lần bấm 3: Hủy đơn thành công.

## 2. Nguyên nhân nhận định phía Backend

- Thông báo `"Đã có lỗi xảy ra khi truy vấn dữ liệu. Vui lòng thử lại sau."` phát sinh từ lỗi DB/Prisma ở backend trong hàm `cancelOrderAtomicTx` (`backend/src/orders/orders.repository.ts`), chạy bên trong `this.prisma.$transaction(...)`.
- Trong transaction hủy đơn có nhiều bước truy vấn tuần tự (`SELECT ... FOR UPDATE` trên `orders`, `findMany` trên `orderItem`, 2 lần `SELECT ... FOR UPDATE` trên `inventory`, `UPDATE inventory`, `set_config`, `order.update`, và tạo bản ghi hoàn tiền nếu `PAID`).
- Khi kết nối qua Supabase Transaction Pooler (port `6543`) đang lạnh hoặc có tranh chấp khóa dòng (`FOR UPDATE`), Prisma `$transaction` dễ vượt quá timeout mặc định (5s) và văng lỗi `P2028` / lỗi truy vấn DB ở 1–2 lần thử đầu tiên.

## 3. Đề nghị Backend kiểm tra

1. Kiểm tra log lỗi Prisma/Postgres cho endpoint `POST /api/v1/orders/:id/cancel` (mã `P2028` / transaction timeout / lock contention).
2. Cân nhắc gộp truy vấn `SELECT ... FOR UPDATE` trên `inventory` (hiện đang query 2 lần cho mỗi item trong vòng lặp) và tăng `timeout` / `maxWait` cho `this.prisma.$transaction(...)` của `cancelOrderAtomicTx`.

> Trên frontend (`src/pages/customer/CustomerOrdersPage.tsx`), đã bổ sung cơ chế tự động thử lại tối đa 2 lần (cách nhau `650ms`) nếu `POST /orders/:id/cancel` gặp lỗi tạm thời `5xx` (tận dụng tính idempotent của API hủy đơn) để người dùng không phải bấm lại nhiều lần.
