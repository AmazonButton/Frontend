ửa h# Rà soát độ chính xác tài chính của chủ cửa hàng

Ngày kiểm tra: 30/11/2026. Phạm vi: frontend ở `src` và `frontend/src`. Không sửa backend, không tạo lệnh chuyển tiền hoặc thay đổi dữ liệu tài chính thực tế.

## Kết luận

Chưa có căn cứ xác nhận số liệu toàn hệ thống chính xác tuyệt đối. Kiểm thử local kiểm tra quy tắc xử lý và hiển thị bằng dữ liệu giả, không thay thế đối soát ngân hàng/database production.

## Các phần đã kiểm tra

| Khu vực | Quy tắc đã rà soát |
|---|---|
| Ví cửa hàng | Lấy số dư từ API; phân biệt số dư khả dụng và số dư bị giữ; không tự trừ tiền bị giữ lần nữa; kiểm tra ví thuộc đúng shop. |
| Ngân hàng | Tách trạng thái xác minh chính chủ với trạng thái hoàn tiền; chưa hoàn thành không hiển thị như đã hoàn. |
| Lịch sử đóng phí | Đọc các trang theo metadata API, kiểm tra ID/trùng giao dịch, chỉ cộng trạng thái đã ghi sổ và đúng loại phí. |
| Gói dịch vụ | Phân biệt chưa có gói, đang dùng, gói tương lai, sắp hết hạn và đã hết hạn; không dùng dữ liệu thiếu làm số 0. |
| Dashboard/biểu đồ | Doanh số tạm tính được ghi nhãn riêng với tiền đã thu; không cộng đơn hủy/từ chối vào doanh số tạm tính. |

## Sửa frontend trong lần rà soát này

1. `bankMoney` không đổi chuỗi rỗng, boolean, mảng hoặc object thành `0 ₫`; dữ liệu chưa hợp lệ hiển thị `—`. Giá trị 0 thật vẫn hiển thị `0 ₫`. Không hiển thị số vượt phạm vi nguyên an toàn của JavaScript như số tiền chính xác.
2. Lịch sử hoàn tiền xác minh của shop không lấy `expectedAmount` để khẳng định số tiền hoàn. Tiền yêu cầu, tiền thực nhận và tiền thực hoàn là ba thông tin khác nhau.
3. Bỏ khẳng định thời gian hoàn 12–24 giờ khi chưa có dữ liệu xác nhận trong hợp đồng API đã kiểm tra.
4. Với hoàn tiền chờ xử lý/đang xử lý, thông báo rõ chưa xác nhận tiền đã về tài khoản. Không thay đổi trạng thái hay quy trình thanh toán.

## Cần Backend xác nhận/bổ sung

- API ví phải trả định nghĩa rõ `balance`, `availableBalance`, `frozenBalance` và thời điểm chốt số liệu; số dư không đồng nghĩa số dư tài khoản ngân hàng thực tế.
- API xác minh ngân hàng cần trả riêng số tiền yêu cầu, thực nhận, nghĩa vụ hoàn, đã hoàn và còn chờ; kèm mã giao dịch ngân hàng, trạng thái đối soát và thời điểm xác nhận. Không suy số tiền đã hoàn từ trạng thái hoặc từ tiền yêu cầu.
- Dashboard và trang phân tích đang đọc `/orders` rồi tổng hợp. Cần kiểm tra pagination thực tế: chỉ đọc một trang không đủ để gọi là tổng toàn bộ cửa hàng. Nên cung cấp endpoint thống kê theo shop/khoảng thời gian, hoặc frontend phải đọc đủ tất cả các trang theo hợp đồng API được xác nhận.
- Trả ranh giới kỳ báo cáo và múi giờ rõ ràng; thống nhất các trường doanh số đơn, tiền đã thu, tiền hoàn, phí và thu nhập ròng.
- Xác định các trạng thái được tính cho từng chỉ tiêu; báo cáo doanh thu thực nhận không được dùng tổng đơn chưa thanh toán, đơn hủy/từ chối hoặc tiền đã hoàn.
- Dữ liệu tài chính phải được giới hạn đúng tenant/shop từ server; frontend không thay thế kiểm tra quyền backend.
- Đối soát một tập mã đơn, giao dịch ví, giao dịch thu/hoàn ngân hàng trên môi trường thực tế trước khi xác nhận chính xác toàn hệ thống.

## Kiểm chứng đã chạy

- 120/120 kiểm thử PASS: `store-bank-amount-accuracy`, `dashboard-metrics`, `wallet-live-data`, `store-subscription-overview`, `store-subscription-policy`, `store-finance-flow`, `banking-current-contract`.
- Bộ `banking-integration` sau sửa còn 4 test lỗi ở luồng tạo tài khoản ngân hàng khách hàng (hai bản frontend); không phải kiểm thử thống kê chủ cửa hàng. Lỗi này đã tồn tại trước sửa trong lần rà soát và cần kiểm tra riêng.
- Bộ `dashboard-loaders` có 2 test lỗi `ReferenceError: currentPage is not defined` trong test harness của trang sản phẩm (hai bản frontend). Không xác nhận bộ này đã qua.
- Không thực hiện kiểm thử chuyển khoản thật hoặc đối soát số dư ngân hàng production.

Tài liệu này là kết quả rà soát và yêu cầu phối hợp, không phải xác nhận Backend đã triển khai các bổ sung nêu trên.
