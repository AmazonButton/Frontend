# Bàn giao Backend: hoàn tiền hợp đồng thuê nút đã chuyển khoản rồi hủy

Ngày: 04/12/2026.

Trạng thái: yêu cầu xác nhận/bổ sung hợp đồng API. Chưa tích hợp thao tác chi trả hoàn tiền thuê nút cho cửa hàng. Lần xử lý frontend này không chỉnh sửa backend và không thực hiện giao dịch tiền thật.

**Nghiệp vụ đã được người dùng xác nhận:** chủ cửa hàng là người thực hiện hoàn tiền cho khách hàng hủy hợp đồng thuê nút bấm. Tài liệu này yêu cầu nối đúng nghiệp vụ đó với giao diện, không đề nghị chuyển thao tác hoàn tiền sang quản trị viên, không thay đổi quy trình hủy hợp đồng hoặc các luồng thanh toán/hoàn tiền/giao hàng khác.

## 1. Nội dung gửi Backend

Khách hàng đã chuyển khoản thành công cho hợp đồng thuê nút, sau đó hủy trước khi bàn giao. Theo phản ánh của người dùng, cửa hàng đã nhận thông báo hủy và thấy hợp đồng `CANCELLED`, nhưng chưa thấy khoản hoàn tiền tương ứng để chủ cửa hàng xử lý.

Nhờ Backend xác nhận API đang triển khai và bổ sung phần còn thiếu để `STORE_OWNER` của đúng cửa hàng xem khoản hoàn, kiểm tra số tiền/người nhận và thực hiện hoàn tiền thuê nút. Chỉ thay đổi luồng hoàn do hủy hợp đồng thuê nút; giữ nguyên các luồng khác.

Nếu backend triển khai thực tế đã hỗ trợ chủ cửa hàng hoàn tiền thuê nút, chỉ cần bàn giao schema và endpoint hiện hữu để frontend tích hợp; không tạo một quy trình mới, không đổi nguồn tiền hoặc chính sách hoàn tiền đang áp dụng.

Trường hợp cần kiểm tra: hợp đồng `RNT-1796355583446-346`, hình thức chuyển khoản, trạng thái đã hủy. Ảnh giao diện hiển thị tổng tiền theo hợp đồng 215.000 ₫, gồm tiền thuê 15.000 ₫ và tiền cọc 200.000 ₫. Đây là số tiền hiển thị trên hợp đồng, **chưa phải bằng chứng số tiền thực nhận hoặc số tiền được hoàn**; Backend cần đối soát giao dịch gốc.

## 2. Kết quả kiểm tra mã hiện có

- Frontend gọi danh sách hợp đồng tại `GET /stores/:storeId/rentals` và gửi yêu cầu hủy tại `POST /rentals/:id/cancel`.
- Nút “Xem hợp đồng” trước đây gọi `GET /stores/:storeId/rentals/:rentalId/handover-preview`. API này phục vụ kiểm tra bàn giao/kho, không phải hợp đồng dữ liệu hoàn tiền.
- Frontend đã có dịch vụ hoàn tiền đơn hàng tại `/store/payment-refunds/obligations`, gồm danh sách, chi tiết, `payout`, `sync`. Kiểu dữ liệu hiện tại có liên kết `orderId`, chưa có hợp đồng dữ liệu rõ ràng liên kết khoản hoàn do hủy thuê nút với `rentalId`.
- Trong hai bản mã `backend/` và `Backend-latest/` đã kiểm tra, chưa tìm thấy API cho chủ cửa hàng chi trả hoàn tiền do hủy hợp đồng thuê đã thanh toán. Các route `POST /rentals/refunds/:refundId/approve` và `POST /admin/rentals/refunds/:refundId/confirm-payout` hiện phục vụ hoàn cọc và giới hạn quyền quản trị; không dùng thay cho luồng cần bổ sung.
- Đây là kết quả kiểm tra mã trong workspace, **không phải xác nhận toàn bộ API đang chạy trên môi trường triển khai**. Nếu Backend đã có API phù hợp, vui lòng bàn giao endpoint, quyền và response thực tế để frontend tích hợp.

## 3. Frontend đã xử lý và phần đang chờ

- “Xem hợp đồng” mở hộp chi tiết từ dữ liệu danh sách do server trả về; xem được cả hợp đồng đã hủy mà không phụ thuộc kiểm tra kho bàn giao.
- Với hợp đồng `CANCELLED`, phương thức `PAYOS`, có `paymentStatus = PAID` hoặc `chargeStatus = PAID`, giao diện hiện “Đã chuyển khoản · Cần đối soát hoàn tiền”. Đây chỉ là dấu hiệu cần kiểm tra, không khẳng định khoản hoàn đã đủ điều kiện chi trả.
- Nếu thiếu xác nhận đã thu tiền, frontend hiển thị chưa xác nhận chuyển khoản thành công. Không suy ra đã thanh toán chỉ từ `paymentMethod = PAYOS` hoặc tổng tiền hợp đồng.
- Nếu server trả trạng thái thanh toán/khoản thu `REFUNDED`, frontend hiển thị thông tin đã hoàn theo dữ liệu đó.
- Chưa có nút chi trả thực tế cho khoản hoàn do hủy thuê nút. Không tự tạo số tiền hoàn, tài khoản thụ hưởng hoặc đánh dấu hoàn tất trên trình duyệt.
- Giao diện xác định rõ chủ cửa hàng thực hiện hoàn tiền cho khách, đã bỏ hướng dẫn liên hệ quản trị viên để xử lý hoàn tiền. Khi thiếu dữ liệu khoản hoàn/điều kiện chi trả, giao diện báo chưa thể chi trả; không chuyển sang luồng hoàn tiền đơn hàng hoặc API quản trị.
- Sau khi API được chốt, frontend vẫn cần tích hợp danh sách/chi tiết khoản hoàn và thao tác chi trả. Bổ sung backend không tự động làm nút chi trả hoạt động.

Mã frontend liên quan, có bản tương ứng trong `frontend/src/`:

- `src/components/store/StoreRentalInbox.tsx`
- `src/components/store/StoreRentalContractDialog.tsx`
- `src/services/store-rental-refund-display.ts`
- `src/services/store-payment-refunds.ts`
- `src/services/admin-payment-refunds.ts`

## 4. Dữ liệu Backend cần cung cấp

Tên trường dưới đây là **đề xuất bàn giao**, chưa phải schema backend đã triển khai.

| Nhóm | Dữ liệu cần có |
| --- | --- |
| Định danh | `rentalId`, `rentalCode`, `storeId`, `customerId`, `obligationId` hoặc `refundId`, loại hoàn riêng cho hủy thuê nút. ID trả dạng chuỗi. |
| Khoản thu gốc | `chargeId`, `receiptId`, mã giao dịch nhà cung cấp, trạng thái đối soát, số tiền thực nhận và thời điểm nhận. |
| Số tiền hoàn | Tiền thuê được hoàn, tiền cọc được hoàn, tổng được hoàn, số đã hoàn và số còn được chi trả; Backend tính theo chính sách hiện hành. |
| Người nhận | Liên kết tài khoản khách đã được xác minh/đối soát, tên ngân hàng, số tài khoản đã che và tên người nhận. Không để chủ cửa hàng nhập hoặc đổi tài khoản thụ hưởng. |
| Quyền thao tác | `canPayout`, `blockedReasonCode`, `blockedReasonMessage`. Backend kiểm tra lại khi POST. |
| Nguồn chi | `fundingSource`, số tiền ví cần có nếu áp dụng, số dư khả dụng và số thiếu. Không mặc định mọi khoản hoàn đều trừ ví cửa hàng. |
| Tiến trình | Trạng thái khoản hoàn, trạng thái/lịch sử lần chi trả, mã tham chiếu nhà cung cấp, thời điểm hoàn thành và lý do thất bại. |

Backend cần xác nhận chính sách hoàn phần tiền thuê và tiền cọc khi hủy trước bàn giao. Không để frontend tự mặc định tổng 215.000 ₫ là số được hoàn trong mọi trường hợp.

## 5. API đề nghị xác nhận/bổ sung

Có thể mở rộng nhóm `/store/payment-refunds/obligations` hiện frontend đang dùng nếu kiến trúc backend phù hợp, hoặc cung cấp nhóm API riêng. Không thay đổi hành vi hoàn đơn hàng hiện có.

| Chức năng | Yêu cầu |
| --- | --- |
| Danh sách | Phân trang server `page`, `pageSize`; lọc loại hoàn thuê nút, trạng thái và `rentalId`; chỉ trả khoản thuộc cửa hàng hiện tại. |
| Chi tiết | Tra cứu bằng ID khoản hoàn; trả đầy đủ liên kết hợp đồng, khoản thu, số tiền và điều kiện chi trả. |
| Liên kết từ hợp đồng | Có trường tham chiếu khoản hoàn trên hợp đồng hoặc API tra cứu theo `rentalId`, để “Xem hợp đồng” mở đúng khoản hoàn. Không dùng mã hợp đồng thay ID khoản hoàn. |
| Chi trả | POST bằng ID khoản hoàn, ghi chú tùy chọn, `x-idempotency-key`; không nhận số tiền hoặc tài khoản thụ hưởng tùy ý từ frontend. |
| Đồng bộ | API đọc/đồng bộ kết quả payout cho trường hợp đang xử lý, timeout hoặc chờ đối soát. |

Vui lòng bàn giao response `{ success, message, data, pagination }`, HTTP status, mã lỗi và enum trạng thái chính thức. Các trạng thái frontend hoàn đơn hàng hiện hiểu gồm `READY_FOR_PAYOUT`, `PROCESSING_PAYOUT`, `PENDING_RECONCILIATION`, `REFUNDED`, `FAILED`, `REJECTED`; nếu API thuê nút dùng trạng thái khác, cần chỉ rõ ánh xạ.

## 6. Giới hạn nghiệp vụ và chống chi trùng

1. Chỉ cấp thao tác cho `STORE_OWNER` của đúng cửa hàng được Backend xác định từ quan hệ hợp đồng và khoản thu. Không suy ra quyền chi trả từ thông báo hoặc `storeId` do client gửi. Không tự mở quyền cho manager/nhân viên.
2. Phải có tiền thực nhận đã đối soát và hợp đồng hủy thuộc phạm vi hoàn trước bàn giao. Không coi ảnh chuyển khoản, phương thức thanh toán hoặc dữ liệu localStorage là bằng chứng thu tiền.
3. Bảo toàn liên kết hợp đồng → khoản thu → nghĩa vụ hoàn → người nhận → lần chi trả; xác định đúng nguồn tiền theo sổ cái hiện có.
4. Không tạo khoản hoàn/lệnh chi trùng khi khách gửi hủy lại, webhook lặp, hai tab thao tác, retry khác idempotency key hoặc đồng thời có đường xử lý quản trị hiện hữu.
5. Timeout chưa rõ kết quả phải chờ đồng bộ/đối soát. Chỉ trả hoàn tất khi có xác nhận thành công từ nhà cung cấp; HTTP 200 nhận lệnh không đồng nghĩa khách đã nhận tiền.
6. Nếu đã giữ/trừ tiền ví cho lần chi trả, xử lý một lần và bảo toàn sổ cái khi thành công/thất bại. Không thay đổi quy tắc ví cho các nghiệp vụ khác.
7. Không tạo lại hoặc chi lại các khoản đã hoàn/đang chi. Với hợp đồng cũ như trường hợp báo lỗi, kiểm tra lịch sử thu/hoàn trước khi bổ sung nghĩa vụ còn thiếu.
8. Giữ nguyên thông báo hủy hiện hữu. Nếu bổ sung thông báo hoàn tiền, gửi đúng cửa hàng/khách liên quan và chỉ báo thành công khi payout đã được xác nhận.

## 7. Phạm vi không thay đổi

- Tạo hợp đồng, tạo thanh toán PayOS, xác nhận thu tiền và bàn giao nút.
- Luồng tiền mặt, hoàn tiền đơn hàng mua sản phẩm và hoàn tiền xác minh ngân hàng.
- Nạp/rút ví, gói dịch vụ cửa hàng và luồng hoàn cọc sau trả nút đang có.
- Quyền quản trị ngoài phần cần kiểm tra chống chi trùng với khoản hoàn hủy thuê nút.

Không dùng API rút tiền cửa hàng, xác nhận thu tiền mặt hoặc hoàn cọc quản trị làm đường thay thế cho hoàn do hủy hợp đồng thuê.

## 8. Tiêu chí nghiệm thu

- Chuyển khoản thuê nút thành công → hủy trước bàn giao: cửa hàng đúng phạm vi thấy hợp đồng và khoản hoàn liên kết; mở chi tiết, thấy số tiền/điều kiện và bấm chi trả khi `canPayout = true`.
- Chưa thanh toán hoặc chỉ chọn chuyển khoản rồi hủy: không có khoản chi trả sai.
- Thiếu đối soát người nhận hoặc dữ liệu khoản thu: chặn chi trả, trả lý do rõ ràng.
- Nếu cần dùng ví mà thiếu số dư: chặn theo chính sách backend, không ghi nhận hoàn thành; không áp điều kiện ví cho nguồn tiền không yêu cầu dùng ví.
- Cửa hàng khác, manager/nhân viên không có quyền: không đọc/chi trả được khoản hoàn bằng cách sửa ID.
- Bấm hai lần, hai tab, retry, timeout và webhook lặp: chỉ chi một lần; kết quả không rõ được đồng bộ về trạng thái thực tế.
- Đã hoàn thành: hiển thị đúng lịch sử và không cho chi lại. Khách hàng nhìn thấy kết quả hoàn tương ứng.
- Hồi quy xác nhận các luồng liệt kê tại mục 7 giữ nguyên hành vi.

## 9. Kiểm tra frontend đã thực hiện

- `npx.cmd tsc --noEmit`: đạt.
- `npx.cmd tsc --noEmit -p frontend/tsconfig.json`: đạt.
- `node --test tests/store-rental-details.test.mjs tests/store-owner-refunds.test.mjs tests/rental-payment-integrity.test.mjs`: 34 kiểm thử đạt.

Các kiểm tra trên xác nhận mã frontend và tình huống mô phỏng, không chứng minh API hoàn tiền thuê nút đã chạy hoặc đã chi trả trên môi trường thật.
