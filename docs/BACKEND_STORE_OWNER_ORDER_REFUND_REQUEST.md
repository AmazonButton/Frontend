# Yêu cầu Backend: chủ cửa hàng hoàn tiền đơn hủy bằng ví cửa hàng

Ngày: 02/12/2026. Trạng thái: **yêu cầu nghiệp vụ và đề xuất hợp đồng API, chưa triển khai**.

## 1. Nội dung có thể gửi trực tiếp cho Backend

> Nhờ Backend chuyển quyền thực hiện hoàn tiền **đơn hàng đã chuyển khoản thành công nhưng bị hủy** từ Admin sang **STORE_OWNER của đúng cửa hàng có khoản thu đó**. Mỗi chủ cửa hàng chỉ được xem và hoàn tiền đơn của cửa hàng mình, sử dụng số dư khả dụng của chính ví cửa hàng đang dùng để rút tiền. Tiền hoàn phải chuyển thẳng về tài khoản ngân hàng đã xác minh của đúng khách hàng thanh toán, được đối chiếu với giao dịch chuyển khoản gốc; chủ cửa hàng không được nhập hoặc thay đổi người thụ hưởng. Cần tách rõ ngân hàng đã nhận tiền của đơn, ví cửa hàng bị ghi nợ và ngân hàng khách nhận hoàn, tránh hoàn nhầm giữa các shop, khách hoặc giao dịch. Nếu thiếu bằng chứng khoản thu, chưa đối chiếu được tài khoản người chuyển hoặc ví không đủ tiền thì chặn chi trả và trả lý do rõ ràng. Chỉ thay đổi nghiệp vụ hoàn tiền đơn hủy; giữ nguyên luồng thanh toán, xác minh ngân hàng, hoàn tiền xác minh, tiền cọc và các nghiệp vụ khác. Nhờ bàn giao API có kiểm tra quyền theo shop, chống hoàn trùng, giữ/trừ/giải phóng tiền ví đúng một lần và chỉ báo hoàn tất khi nhà cung cấp xác nhận chuyển tiền thành công.

## 2. Căn cứ từ frontend hiện tại

- `src/services/admin-payment-refunds.ts` và bản tương ứng trong `frontend/src` gọi các API `/admin/payment-refunds/obligations`, chi tiết, `/payout` và `/sync`.
- Dữ liệu frontend đã mô tả `orderId`, `sourcePaymentTransactionId`, `receiptId`, `customerBankAccountId`, `targetBankBin`, `targetAccountMasked`, `snapshotLockedAt` và các lần chi trả. Đây là kiểu dữ liệu phía frontend, không phải bằng chứng backend đang triển khai đủ mọi trường.
- `src/services/wallet.service.ts` dùng `/store/wallet`, `/store/wallet/transactions`, `/store/wallet/withdrawals`. Yêu cầu rút tiền đang phục vụ nghiệp vụ rút tiền cửa hàng; không được mặc định dùng API này để chuyển sang bất kỳ tài khoản khách nào.
- Hai bản frontend có cùng nhóm dịch vụ trên. Backend cần xác nhận hợp đồng đang chạy thật trước khi frontend tích hợp thay đổi.

Tài liệu này chỉ bổ sung yêu cầu bàn giao. Không sửa mã nguồn frontend/backend, không tạo lệnh chuyển tiền và không thay đổi dữ liệu tài chính.

## 3. Phạm vi và quyền

1. Chuyển thao tác hoàn tiền đơn hủy cho `STORE_OWNER` của đúng shop. Quyền nạp ví của `STORE_MANAGER` không đồng nghĩa có quyền hoàn tiền; không mở quyền hoàn cho manager/nhân viên theo yêu cầu này.
2. Backend kiểm tra quan hệ chủ sở hữu đang có hiệu lực và chuỗi `owner → store → order → receipt/payment → refund obligation → wallet` ở cả danh sách, chi tiết, tạo chi trả và đồng bộ trạng thái. Không tin `storeId`, `walletId` hoặc `customerId` do frontend gửi.
3. Một chủ sở hữu nhiều shop vẫn phải dùng đúng ví của shop phát sinh khoản thu; không tự bù tiền từ shop khác.
4. Chỉ áp dụng cho nghĩa vụ hoàn của **đơn đã hủy và có tiền chuyển khoản thực nhận được đối soát**. Không chỉ kiểm tra `paymentMethod = PAYOS`, ảnh chuyển khoản hoặc trạng thái thanh toán trên trình duyệt.
5. Các khoản hoàn xác minh ngân hàng của khách/shop, cọc thuê nút, phí/gói dịch vụ và tiền thừa không liên quan đơn hủy giữ nguyên nghiệp vụ hiện có. Không chuyển toàn bộ danh sách nghĩa vụ của Admin cho Store Owner.
6. Gỡ quyền chi trả thông thường của Admin đối với nhóm đã chuyển cho chủ cửa hàng; backend phải chặn cả đường gọi API Admin cũ cho nhóm này. Các nghiệp vụ hoàn khác của Admin giữ nguyên. Có thể giữ quyền xem/đối soát theo quyền hiện có.

## 4. Xác định đúng khoản thu và ngân hàng

Phải phân biệt các thành phần sau, không dùng trường ngân hàng mặc định hiện tại để thay thế lịch sử:

| Thành phần | Cách xác định bắt buộc |
|---|---|
| Khoản thu gốc | Receipt đã đối soát, mã giao dịch nhà cung cấp, số tiền thực nhận, đơn hàng và shop tương ứng. |
| Ngân hàng đã nhận tiền thanh toán | Tài khoản/kênh thu thực tế tại thời điểm nhận tiền, gắn với receipt và shop được hưởng khoản thu. Không suy ra từ tài khoản rút tiền shop vừa thay đổi. |
| Ví chịu khoản hoàn | Ví của chính shop trên đơn và khoản thu, được backend xác định. |
| Người nhận hoàn | Đúng khách hàng/người thanh toán được liên kết với khoản thu; tài khoản khách đã xác minh và đối chiếu với tài khoản chuyển tiền gốc. |
| Nguồn tiền chi trả thực tế | Kênh/tài khoản payout do backend xác định và đối soát; số dư sổ cái ví không tự chứng minh tài khoản ngân hàng payout đủ tiền. |

Yêu cầu xử lý:

- Dùng định danh ngân hàng và định danh tài khoản được bảo vệ để so khớp phía server; không so bằng tên chủ tài khoản, vài số cuối hoặc chuỗi đã che.
- Xác minh tài khoản ngân hàng thành công chứng minh quyền sở hữu tài khoản; **không tự chứng minh tài khoản đó đã thanh toán đơn này**. Không lấy giao dịch nạp xác minh làm bằng chứng thanh toán đơn hàng.
- Chỉ hoàn về tài khoản đã xác minh khớp nguồn chuyển của receipt. Không tự chọn tài khoản mặc định khác hoặc cho Store Owner nhập số tài khoản thụ hưởng. Không có bằng chứng nguồn chuyển đáng tin cậy thì chờ đối soát, không suy đoán.
- Khóa ảnh chụp thông tin người thụ hưởng và khoản thu trước khi tạo lệnh chi; thay đổi tài khoản mặc định của khách/shop sau đó không được đổi đích của lệnh đang xử lý. Kiểm tra lại điều kiện tài khoản trước khi bắt đầu chi trả.
- Nếu người chuyển khác khách đặt đơn, đơn khách vãng lai, tài khoản chưa xác minh, tài khoản bị vô hiệu hoặc không khớp nguồn chuyển: chặn luồng Store Owner tự chi trả và trả lý do để xử lý đối soát. Không yêu cầu đổi cơ chế xác minh hiện có.
- Nếu khoản thu đi qua tài khoản thu hộ nền tảng, ghi rõ tài khoản thu hộ và shop hưởng khoản thu; không hiển thị như tiền đã vào ngân hàng cá nhân của chủ cửa hàng.
- Nếu dữ liệu hiện có không lưu được tài khoản thu/nguồn chuyển của giao dịch cũ, backend cần nêu rõ thiếu dữ liệu và giữ trạng thái chờ đối soát. Không sửa luồng thanh toán để lấp khoảng trống bằng dữ liệu suy đoán.

## 5. Sử dụng ví cửa hàng và chống ghi nợ hai lần

1. Dùng cùng ví/số dư khả dụng đang phục vụ rút tiền của shop để tài trợ khoản hoàn. Đây là nghiệp vụ `hoàn tiền khách hàng`, có sổ cái riêng và người thụ hưởng là khách; không tạo thêm một lần rút tiền về ngân hàng shop rồi đánh dấu khách đã nhận.
2. Backend trả rõ `availableBalance`, khoản đang giữ và số tiền cần tài trợ. Không để frontend tự suy công thức số dư hoặc trừ `frozenBalance` lần thứ hai.
3. Khi tạo chi trả: khóa nghĩa vụ hoàn và ví trong cùng giao dịch database, kiểm tra điều kiện và giữ tiền đúng một lần. Chống tranh chấp với rút tiền, hoàn đơn khác và các khoản khấu trừ ví.
4. Thành công: chuyển khoản giữ sang khoản ghi nợ hoàn tiền đúng một lần. Thất bại chắc chắn/chưa gửi lệnh: giải phóng khoản giữ đúng một lần. Timeout hoặc chưa rõ nhà cung cấp có chi tiền hay chưa: giữ trạng thái chờ đối soát, không tự mở tiền và tạo lệnh mới.
5. Số tiền do backend tính từ khoản thu thực tế và chính sách hoàn hiện có; tổng đã hoàn + đang giữ để hoàn không vượt nghĩa vụ còn lại. Không cho frontend/Store Owner tự sửa số tiền, phí hoặc người nhận.
6. **Cần xác nhận cách hạch toán khoản thu chưa ghi có vào ví:** bản local `Backend-latest/src/payments/payments.service.ts` có nhánh xác nhận thanh toán giữ tiền theo escrow, chưa ghi có ví. Backend phải đối chiếu bản đang deploy và mô tả cách giải phóng khoản giữ/đảo bút toán, cùng khoản ghi nợ ví theo yêu cầu mới, để không vừa giữ tiền khách ở escrow vừa trừ thêm tiền shop mà không xử lý khoản thu gốc. Không thay đổi thời điểm ghi nhận thanh toán hoặc ghi có doanh thu trong phạm vi này.
7. Nếu không thể đáp ứng việc dùng ví cho khoản thu đang giữ mà vẫn giữ nguyên luồng thanh toán, backend phải báo rõ điểm cần quyết định nghiệp vụ trước khi triển khai; không tự đổi nguồn tiền hoặc công nhận đã thu vào ví.
8. Ví âm do `COD_COMMISSION_DEBIT` vẫn hiển thị số âm và giữ nguyên chính sách COD. Không tạo thêm dư nợ để hoàn; chỉ cho chi khi số dư khả dụng đủ tài trợ khoản hoàn theo hợp đồng backend.
9. Thiếu tiền: trả `STORE_WALLET_INSUFFICIENT_BALANCE`, số dư khả dụng, số tiền cần tài trợ và số thiếu. Frontend có thể mở luồng nạp PayOS đã được mô tả; chỉ kiểm tra lại sau khi API xác nhận tiền nạp vào ví. Trang returnUrl không phải bằng chứng đã nạp thành công.
10. Nếu số tiền thiếu nhỏ hơn mức nạp tối thiểu 10.000đ, gợi ý 10.000đ. Nếu vượt mức 50.000.000đ/lần, hướng dẫn chia lần nạp theo hợp đồng nạp hiện có. Không đổi giới hạn nạp/rút để phục vụ hoàn tiền.
11. Xác nhận quy tắc phí và giới hạn payout cho khoản hoàn nhỏ; không tự áp dụng mức rút tiền tối thiểu của shop cho tiền hoàn khách, không tự khấu trừ khoản khách được nhận.

## 6. API đề xuất để Backend chốt và bàn giao

**Các endpoint, trường bổ sung và mã lỗi dưới đây là đề xuất, chưa được xác nhận tồn tại.** Backend có thể điều chỉnh tên, nhưng phải giữ các ràng buộc nghiệp vụ trên.

| API đề xuất | Mục đích |
|---|---|
| `GET /api/v1/store/payment-refunds/obligations?page=1&pageSize=20` | Chỉ liệt kê nghĩa vụ đơn hủy thuộc shop được phép; hỗ trợ lọc trạng thái/đơn. |
| `GET /api/v1/store/payment-refunds/obligations/:id` | Chi tiết khoản thu, ví tài trợ, người nhận đã xác minh, số tiền và lý do cho phép/chặn. |
| `POST /api/v1/store/payment-refunds/obligations/:id/payout` | Store Owner xác nhận hoàn; body chỉ `{ "note": "..." }`, bắt buộc `x-idempotency-key`. |
| `POST /api/v1/store/payment-refunds/obligations/:id/sync` | Đối soát lệnh hiện có; không tạo lệnh mới. |

- Response dùng envelope chuẩn hiện có, pagination phía server và giới hạn truy vấn. Kiểm tra quyền của mọi ID, không chỉ lọc ở frontend.
- Đề nghị trả tối thiểu: `obligationId`, `orderId/orderCode`, `storeId`, `customerId`, `receiptId`, `sourcePaymentTransactionId`, số thực nhận, số đã hoàn, số còn được hoàn, số đang xử lý, `refundAmount`, `currency`, trạng thái và lý do chặn.
- Trả riêng snapshot ngân hàng đã nhận khoản thanh toán, nguồn chuyển của khách và tài khoản khách nhận hoàn: định danh ngân hàng, số tài khoản đã che, trạng thái bằng chứng/đối chiếu/xác minh. Thêm `walletId`, `availableBalance`, số tiền giữ/ghi nợ cho lần hoàn, mã giao dịch ví và định danh payout để truy vết. Các tên trường bổ sung cần Backend chốt.
- Có thể trả `canPayout` và `blockedReasonCode` cho UI; backend vẫn kiểm tra lại khi POST. Không trả số tài khoản đầy đủ hay khóa nhà cung cấp cho Store Owner.
- Cùng idempotency key + cùng yêu cầu phải trả cùng kết quả; cùng key khác yêu cầu trả conflict. Khóa/ràng buộc theo nghĩa vụ và receipt vẫn phải ngăn chi trùng khi khác key, khác tab hoặc đi qua API Admin cũ.
- Phân biệt `PENDING`, `DISPATCHING`, `PENDING_RECONCILIATION`, `SETTLED`, `FAILED` theo hợp đồng cuối cùng. HTTP 200/201 chỉ nhận lệnh không đồng nghĩa `SETTLED`. Chỉ báo khách đã nhận sau xác nhận thành công từ nhà cung cấp.
- Mã lỗi đề xuất: `REFUND_STORE_ACCESS_DENIED`, `REFUND_NOT_ELIGIBLE`, `REFUND_SOURCE_RECEIPT_UNCONFIRMED`, `REFUND_SOURCE_BANK_UNRESOLVED`, `REFUND_RECIPIENT_NOT_VERIFIED`, `REFUND_RECIPIENT_MISMATCH`, `REFUND_ALREADY_SETTLED`, `REFUND_IN_PROGRESS`, `REFUND_RECONCILIATION_REQUIRED`, `STORE_WALLET_INSUFFICIENT_BALANCE`. Cần bàn giao HTTP status và schema cụ thể, không dùng tên lỗi đề xuất như hợp đồng đã có.

## 7. Chuyển các khoản đang chờ từ Admin

- Chỉ chuyển nghĩa vụ đúng phạm vi và có bằng chứng liên kết shop/khoản thu đầy đủ; giữ nguyên obligation ID, số đã hoàn, lịch sử payout, idempotency và snapshot người nhận.
- Khoản đang chi trả/chưa rõ kết quả tiếp tục đối soát lệnh cũ; không tạo nghĩa vụ hay lệnh chi mới khi đổi người thao tác.
- Kiểm tra đã có khoản giữ/ghi nợ ví hay chưa trước khi áp dụng cơ chế tài trợ mới; không giữ/trừ lần thứ hai.
- Khóa khả năng chi trả chồng lấn giữa đường Admin, đường Store Owner và worker nền. Việc chuyển quyền không được khiến worker tự tạo payout mới ngoài bước xác nhận của chủ cửa hàng.
- Khoản dữ liệu cũ thiếu shop, nguồn chuyển hoặc ngân hàng nhận tiền để chờ đối soát và trả lý do. Giữ nguyên lịch sử đã hoàn; không hồi tố ghi nợ các khoản đã hoàn xong.
- Audit tối thiểu: người thao tác, shop, đơn, receipt, obligation, ví, khoản giữ/ghi nợ/giải phóng, thời gian, idempotency, payout reference và các lần chuyển trạng thái; che dữ liệu ngân hàng nhạy cảm.

## 8. Tiêu chí nghiệm thu cần Backend chứng minh

| Tình huống | Kết quả cần đạt |
|---|---|
| Chủ A, đơn shop A đã hủy, receipt xác nhận, ngân hàng khách khớp và ví đủ | Chi đúng khách, giữ/ghi nợ ví A một lần, hoàn tất sau xác nhận nhà cung cấp. |
| Chủ A truy cập ID đơn/nghĩa vụ/receipt/ví của shop B | Không xem được dữ liệu hoặc chi trả; không lộ ngân hàng khách shop B. |
| Cùng chủ có shop A và B | Hoàn đơn A chỉ dùng ví A. |
| Manager/nhân viên gọi payout | Bị từ chối dù có quyền xem ví/nạp tiền. |
| Đơn chưa thu được tiền, chưa hủy hoặc giao dịch không thuộc đơn | Không được chi trả. |
| Khách có nhiều tài khoản đã xác minh hoặc vừa đổi tài khoản mặc định | Hoàn đúng tài khoản nguồn chuyển khớp receipt, không theo tài khoản mặc định mới. |
| Thiếu nguồn chuyển, nguồn khác khách đặt đơn hoặc ngân hàng chưa xác minh | Chặn chi trả, trả lý do chờ xác minh/đối soát; không chọn tài khoản thay thế. |
| Shop đổi ngân hàng nhận tiền/rút tiền sau ngày thanh toán | Vẫn giữ đúng ngân hàng nhận tiền gốc và người nhận hoàn đã khóa. |
| Ví âm/không đủ, hoặc rút tiền và hoàn cùng lúc | Không phát sinh khoản chi vượt số dư khả dụng; trả lỗi thiếu tiền đúng. |
| Thanh toán đang escrow, chưa có `ORDER_REVENUE` | Chứng minh bảo toàn tiền, xử lý nghĩa vụ khoản thu gốc và ví mà không ghi nợ hai lần. |
| Bấm lặp, khác key, hai tab, Admin cũ hoặc worker cùng xử lý | Chỉ một lệnh chi hợp lệ cho cùng nghĩa vụ/số tiền; không trừ ví hai lần. |
| Timeout, webhook lặp/đến trễ, crash sau nhà cung cấp nhận lệnh | Đối soát đúng lệnh gốc, không chi lại; ghi nợ/giải phóng đúng một lần. |
| Nhà cung cấp báo thất bại chắc chắn | Không báo đã hoàn, giải phóng tiền giữ một lần, retry theo trạng thái an toàn. |
| Khoản hoàn xác minh 2.000đ, tiền cọc hoặc nghĩa vụ ngoài phạm vi | Không chuyển quyền, không tự ghi nợ ví shop. |
| Nghĩa vụ Admin đang chạy khi chuyển luồng | Tiếp tục lệnh cũ, không phát sinh khoản giữ/ghi nợ/payout mới. |

Backend cần phản hồi hợp đồng API chính thức, cách hạch toán escrow/ví, dữ liệu bằng chứng ngân hàng khả dụng, quy tắc phí, cơ chế chuyển khoản đang chờ và kết quả kiểm thử trước khi frontend thay màn hình Admin bằng thao tác Store Owner. Tài liệu này chưa xác nhận tính năng đã chạy hoặc kiểm thử chuyển tiền thực tế.
