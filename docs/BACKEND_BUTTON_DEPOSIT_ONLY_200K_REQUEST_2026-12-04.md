# Prompt bàn giao Backend: khách nhận nút chỉ cọc 200.000đ, bỏ gói 15/30 ngày

Ngày: 04/12/2026.

Trạng thái: tài liệu yêu cầu sau khi đọc mã nguồn. Lần rà soát này chỉ tạo file Markdown, không sửa mã frontend/backend, cấu hình, database hay dữ liệu tài chính; không gọi API thanh toán hoặc chạy migration.

## 1. Prompt có thể gửi trực tiếp cho Backend

> Nhờ kiểm tra và đồng bộ nghiệp vụ nhận/thuê nút bấm dành cho khách hàng: không còn chọn gói 15 ngày/30 ngày, không thu tiền thuê theo ngày/tháng từ khách; khách chỉ đóng tiền cọc 200.000đ cho trường hợp nhận một nút. Tổng khách phải trả trong trường hợp này là 200.000đ, không cộng thêm phí thuê như 15.000đ hay 30.000đ. Đây là tiền cọc thiết bị, không phải doanh thu bán thiết bị hoặc phí thuê không hoàn lại.
>
> Backend đã có chính sách `STORE_RENT_CUSTOMER_DEPOSIT`, vì vậy hãy ưu tiên rà soát và hoàn thiện chính sách hiện có; không tạo luồng thanh toán mới hoặc xóa toàn bộ cơ chế tính phí thuê của cửa hàng. Không bắt khách gia hạn trả phí để tiếp tục dùng nút theo chu kỳ 15/30 ngày. Nếu quyền sử dụng còn phụ thuộc gói dịch vụ của cửa hàng, phải phân biệt rõ với nghĩa vụ thanh toán của khách và giữ nguyên chính sách cửa hàng hiện hành.
>
> Kiểm tra đồng bộ danh mục gói/nút, DTO tạo hợp đồng, tính tiền, billing charge/charge lines, response hợp đồng, xác nhận thanh toán, bàn giao, thời hạn sử dụng, gia hạn, tác vụ hết hạn, hủy và hoàn cọc. Tổng tiền thanh toán phải do backend tính từ chính sách/snapshot, không nhận số tiền do frontend tự khai. Không chỉ đổi nhãn giao diện hoặc đặt `monthlyPrice = 0` trên toàn hệ thống.
>
> Chủ cửa hàng là người thực hiện hoàn tiền cho khách hủy hợp đồng thuê nút. Với hợp đồng mới chỉ thu cọc, khoản hoàn phải dựa trên tiền cọc thực nhận, điều kiện được hoàn, số đã hoàn và lịch sử chi trả. Giữ nguyên cơ chế phân quyền, idempotency, đối soát và xác nhận payout. Không tự đánh dấu đã thanh toán/đã hoàn thành công trên frontend.
>
> Tuyệt đối không làm thay đổi các luồng thanh toán đơn hàng, hủy đơn hàng sản phẩm, hoàn tiền đơn hàng, giao hàng, xác minh ngân hàng, nạp/rút ví hoặc phí/gói dịch vụ cửa hàng. Không ghi đè giá trị lịch sử của hợp đồng/biên lai/khoản hoàn cũ. Bàn giao schema/API thực tế và kết quả kiểm thử để frontend cập nhật sau. Với nhiều nút, cần chốt rõ 200.000đ là mỗi nút hay mỗi hợp đồng trước khi thay đổi quy tắc tính cọc; không tự mở rộng từ trường hợp một nút.

## 2. Phạm vi hiểu theo yêu cầu người dùng

- Thay đổi phần sản phẩm/đăng ký nút của **khách hàng**: bỏ lựa chọn 15/30 ngày và phí thuê khách phải trả; chỉ đóng cọc 200.000đ cho trường hợp một nút.
- Không đồng nghĩa miễn phí hoặc xóa gói dịch vụ, nghĩa vụ thuê nút của **cửa hàng**.
- Không tự xác định sử dụng vĩnh viễn, thay điều kiện khóa thiết bị hoặc bỏ điều kiện gói cửa hàng. Backend cần mô tả quyền sử dụng theo chính sách hiện hành, không biến ngày hết hạn gói cửa hàng thành yêu cầu khách đóng thêm tiền thuê.
- Chưa có xác nhận 200.000đ là mức cọc cố định cho hợp đồng nhiều nút. Đây là điểm cần chốt, không phải quyền tự thay đổi chính sách nhiều nút.

## 3. Những gì đã xác nhận trong mã nguồn

Đã đọc các phần liên quan trong `src/`, `frontend/src/`, `backend/` và `Backend-latest/`. Chưa đối chiếu database hay API đang triển khai; tên gói 15/30 ngày trên dữ liệu thực cần Backend kiểm tra thêm. Trong mã đã thấy rõ cách tính 30 ngày/tháng và giao diện thu phí theo tháng; không coi mọi số 15/30 trong dự án là thời hạn thuê nút.

| Thành phần | Hiện trạng quan sát được | Backend cần rà soát |
| --- | --- | --- |
| `backend/src/rentals/rentals.repository.ts` | Có hai chính sách `LEGACY_CUSTOMER_RENT` và `STORE_RENT_CUSTOMER_DEPOSIT`. Nhánh mới tạo charge ban đầu chỉ có dòng `DEPOSIT`; nhánh legacy có `RENT + DEPOSIT`. | Giữ phân biệt chính sách, bảo đảm hợp đồng mới áp dụng đúng nhánh và response phản ánh đúng khoản khách phải trả. |
| `backend/src/billing-charges/billing-charges.service.ts` | `createInitialRentalCharge` đã tạo khoản thu bằng tiền cọc và chỉ có dòng `DEPOSIT`, nhưng vẫn gọi hàm định giá có tiền thuê. | Bảo đảm mọi đường tạo/yêu cầu thanh toán đều dùng cùng số tiền cọc, không có đường khác cộng lại tiền thuê của khách. |
| `backend/src/rentals/rental-pricing.ts` | `calculateRentalPricing` yêu cầu giá thuê tháng lớn hơn 0, tính `monthlyPrice × months + deposit`; có chia giá/cọc theo số lượng nút. | Phân biệt giá thuê nội bộ/cửa hàng với phí khách phải trả. Không đổi toàn bộ giá thuê về 0 để vượt qua giao diện vì sẽ xung đột validation và chính sách cửa hàng. |
| `backend/src/rentals/rentals.service.ts` | Khi tạo hợp đồng vẫn đọc `monthsRented`, tính `endDate = startDate + months × 30 ngày`, truyền `totalRentAmount = pricing.totalAmount`. | Làm rõ ý nghĩa từng trường tiền/thời hạn; không để frontend dùng tổng lịch sử/nội bộ làm khoản phải thu khách. |
| `backend/src/rentals/rental-handover.transaction.ts` | Tính quyền sử dụng và ngày hết hạn từ thời gian/khoản thuê; có phân biệt legacy và chính sách cửa hàng thuê, khách cọc. | Hợp đồng mới chỉ cọc vẫn được bàn giao/kích hoạt đúng; không bắt khách trả thêm phí thuê. Giữ điều kiện của cửa hàng nếu đang áp dụng. |
| `backend/src/rentals/rental-renewal.transaction.ts` | Có logic gia hạn và phân biệt chính sách người trả tiền thuê. | Không mở nghĩa vụ gia hạn có phí cho khách thuộc chính sách chỉ cọc; không xóa gia hạn hợp lệ của cửa hàng/legacy. |
| `backend/src/rentals/rental-expiry-cron.service.ts` | Tác vụ xét `effective_expires_at`, chuyển hợp đồng hết hạn và vô hiệu hóa nút. | Tránh hết hạn chỉ vì kỳ thuê khách 15/30 ngày đã bỏ; phân biệt với quyền sử dụng phụ thuộc cửa hàng. Không tắt toàn bộ cron. |
| `src/pages/customer/CustomerRentalsPage.tsx` và bản `frontend/src/` | Vẫn tính/hiển thị phí thuê theo tháng, cộng tiền thuê + tiền cọc ở checkout, có tháng thuê và thao tác gia hạn. | Cần response rõ ràng để frontend thay đổi sau; lần bàn giao này chưa sửa giao diện. |
| `src/services/rentals.service.ts` | Kiểu dữ liệu vẫn có `monthlyPrice`, `monthlyFee`, `monthsRented`, `totalRentAmount`, `depositAmount`, `totalPayableAmount`. | Chốt trường nào là giá nội bộ, giá lịch sử và khoản khách thực phải thanh toán; giữ tương thích khi còn hợp đồng cũ. |
| Các trang quản trị và chi tiết hợp đồng cửa hàng | Vẫn có cấu hình giá thuê, thời gian và phần hiển thị tiền thuê/cọc. | Phân loại nội dung nào dành cho cửa hàng/legacy, nội dung nào phải bỏ khỏi hợp đồng khách mới. Không xóa cấu hình cửa hàng chỉ vì khách không còn trả phí thuê. |

Các phần tương ứng trong `Backend-latest/` cũng cần được so sánh với bản backend thực sự triển khai; không mặc định hai thư mục hoàn toàn giống nhau.

## 4. Kết quả nghiệp vụ cần đạt cho hợp đồng mới

Ví dụ chuẩn để kiểm thử: khách đăng ký nhận **một nút**.

| Nội dung | Kết quả yêu cầu |
| --- | --- |
| Lựa chọn kỳ thuê của khách | Không yêu cầu chọn 15/30 ngày hoặc số tháng để tính tiền khách phải trả. |
| Phí thuê khách phải thanh toán | 0đ. |
| Tiền cọc | 200.000đ. |
| Tổng thanh toán ban đầu | 200.000đ. |
| Dòng tiền khách trả trong charge | Chỉ tiền cọc; không thêm dòng phí thuê khách phải trả. |
| Trạng thái thanh toán | Chỉ xác nhận từ backend/nhà cung cấp theo luồng hiện có. |
| Bàn giao | Sau khi đáp ứng điều kiện hiện hành, gắn đúng khách, cửa hàng và nút; không yêu cầu thanh toán phí thuê khách. |
| Gia hạn của khách | Không phát sinh yêu cầu đóng phí thuê theo chu kỳ 15/30 ngày cho chính sách mới. |
| Hủy khi đã đóng cọc | Tính khoản hoàn từ receipt thực nhận và chính sách hoàn hiện hành; chủ cửa hàng đúng phạm vi xử lý, không chi trùng. |
| Trả nút/hoàn cọc sau sử dụng | Giữ quy trình tiếp nhận, kiểm tra thiết bị và điều kiện hoàn cọc hiện hành. Không suy ra luôn được hoàn toàn bộ trong mọi tình huống. |

## 5. Hợp đồng API cần bàn giao cho frontend

Backend có thể dùng trường hiện hữu nếu đã đủ, hoặc bổ sung theo chuẩn dự án; tên mới dưới đây chỉ là đề xuất, chưa phải schema đã triển khai.

- Dấu hiệu chính sách rõ ràng: `billingPolicy = STORE_RENT_CUSTOMER_DEPOSIT` hoặc giá trị tương đương được chốt.
- `depositAmount` và `totalPayableAmount` phản ánh khoản khách phải trả, ví dụ 200.000đ cho một nút.
- Trường phí thuê khách trả, nếu có, phải bằng 0; phân biệt với phí thuê của cửa hàng và snapshot legacy. Không đưa phí cửa hàng vào tổng checkout của khách.
- Đơn vị/mức cọc, số lượng nút và cách tính tổng cọc cần được xác nhận cho trường hợp nhiều nút.
- Hợp đồng tạo mới không bắt buộc frontend khai kỳ thuê khách để định giá; nếu còn trường thời gian phục vụ vận hành, mô tả rõ ý nghĩa và tính bắt buộc.
- Mô tả ngày hiệu lực/quyền sử dụng: nullable hay phụ thuộc gói cửa hàng; không dùng ngày hết hạn giả rất xa hoặc số tháng giả để mô phỏng không có kỳ thuê khách.
- Trạng thái và dữ liệu khoản hoàn liên kết `rentalId`, số tiền thực nhận/còn được hoàn, `canPayout`, lý do chặn và kết quả payout. Tham chiếu thêm tài liệu hoàn tiền thuê nút đã bàn giao.
- Bàn giao ví dụ response: danh mục đang mở, tạo hợp đồng một nút, tạo thanh toán cọc, xác nhận thanh toán, chi tiết sau bàn giao và hủy/hoàn cọc.

## 6. Tương thích dữ liệu và phạm vi không được ảnh hưởng

1. Không cập nhật hàng loạt tiền thuê/tiền cọc/receipt của hợp đồng cũ về 0 hoặc 200.000đ. Giữ đúng số đã thu và lịch sử kế toán.
2. Chốt thời điểm áp dụng và phiên bản chính sách cho hợp đồng mới. Hợp đồng legacy đang trả tiền/chờ bàn giao cần kế hoạch riêng nếu muốn chuyển đổi; không âm thầm sửa link thanh toán đang tồn tại.
3. Không phát sinh giao dịch mới khi webhook hoặc tác vụ chạy lại; giữ chống thu trùng/hoàn trùng và khả năng đối soát.
4. Giữ nguyên gateway PayOS, xác thực webhook, idempotency và kiểm tra quyền. Chỉ thay thành phần/số tiền khoản khách phải trả theo chính sách mới.
5. Không thay các luồng đơn hàng sản phẩm, thanh toán/hủy/hoàn tiền đơn hàng, giao hàng, xác minh ngân hàng, nạp/rút ví, gói dịch vụ cửa hàng và phí thuê do cửa hàng chịu.
6. Không xóa mọi chỗ có số 15/30: số lượng phân trang, timeout, kỳ gói cửa hàng và chính sách legacy không thuộc yêu cầu bỏ gói thuê khách.

## 7. Tiêu chí nghiệm thu đề nghị Backend

- Khách mới đăng ký một nút: không chọn gói 15/30 ngày; toàn bộ response, charge và link thanh toán thống nhất đúng 200.000đ tiền cọc.
- Backend không tin `totalAmount`, `depositFee` hoặc phí do client tự sửa; vẫn tính tiền từ cấu hình/snapshot hợp lệ.
- Không xuất hiện khoản phí thuê khách phải trả, yêu cầu gia hạn có phí hoặc yêu cầu đóng thêm 15.000đ/30.000đ do gói cũ.
- Đóng cọc thành công → bàn giao → sử dụng đúng quyền; không vô hiệu hóa nút chỉ vì kỳ thuê khách 15/30 ngày đã bỏ. Điều kiện gói cửa hàng nếu có phải giữ nguyên và được mô tả riêng.
- Chưa đóng cọc mà hủy: không tạo nghĩa vụ hoàn giả. Đã đóng cọc rồi hủy: chủ cửa hàng thấy khoản hoàn đúng hợp đồng và xử lý theo chính sách hiện hành; timeout/retry/webhook lặp không chi hai lần.
- Trả nút sau sử dụng: giữ quy trình kiểm tra và hoàn cọc, không coi việc bỏ phí thuê là bỏ điều kiện kiểm tra thiết bị.
- Hợp đồng cũ, phí/gói cửa hàng và mọi luồng không thuộc phạm vi giữ nguyên hành vi/số tiền/lịch sử.
- Xác nhận trường hợp nhiều nút trước khi nghiệm thu mức cọc tổng.

## 8. Tài liệu liên quan và giới hạn kiểm tra

- `docs/BACKEND_RENTAL_CANCELLATION_REFUND_REQUEST_2026-12-04.md`: tham chiếu quyền chủ cửa hàng xử lý hoàn tiền và liên kết khoản hoàn với hợp đồng. Phần tiền thuê + cọc trong ví dụ hợp đồng cũ ở tài liệu đó là lịch sử cần đối soát, không phải chính sách giá cho hợp đồng mới.
- Tài liệu này cập nhật yêu cầu giá/kỳ thuê của khách cho hợp đồng mới; không xóa lịch sử nghiệp vụ và không tự thay chính sách tính phí cửa hàng.
- Chỉ xác nhận hiện trạng mã đã đọc. Chưa xác nhận dữ liệu gói trên server, chưa chạy thử tiền thật, chưa triển khai và chưa sửa frontend/backend. Không có kết quả kiểm thử triển khai chính sách mới vì chính sách chưa được lập trình trong lần này.
