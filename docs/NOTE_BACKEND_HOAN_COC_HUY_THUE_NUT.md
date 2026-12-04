# Bàn giao backend: hoàn tiền khi khách hủy đăng ký thuê nút đã trả PayOS

Ngày kiểm tra: 04/12/2026, múi giờ Asia/Saigon.

## Kết luận

**Đã có các thành phần của luồng hoàn cọc, nhưng chưa thể xác nhận luồng hiện tại hoàn tiền thành công từ đầu đến cuối.** Dữ liệu tại thời điểm kiểm tra còn khoản hoàn chờ duyệt và khoản hoàn chờ chi có sự kiện chi trả bị lỗi.

Đây là ghi chú kiểm tra và đề xuất bàn giao, **không phải bản sửa backend đã triển khai**. Trong lượt kiểm tra này chỉ đọc mã nguồn, đọc dữ liệu tổng hợp và chạy kiểm thử dùng dữ liệu giả lập. Không sửa backend/frontend, không cập nhật trạng thái tài chính, không thử chuyển tiền thật, không chạy migration, không khởi động worker.

Các thay đổi backend đã có từ các công việc trước được giữ nguyên; không dùng `git reset`/`git checkout` để xóa thay đổi sẵn có.

## Luồng người dùng yêu cầu

1. Khách đăng ký thuê nút tại một cửa hàng và thanh toán tiền cọc qua PayOS.
2. Backend xác minh thanh toán, ghi chứng từ và sổ cọc; chủ cửa hàng nhận thông báo có đơn đã thanh toán, chờ nhận nút.
3. Khách hủy trước khi được bàn giao nút; backend tạo đúng một yêu cầu hoàn cho phần tiền thực tế đã thu, chưa hoàn.
4. Chủ cửa hàng nhận thông báo đơn hủy, thấy khoản tiền và trạng thái cần hoàn, mở đúng hợp đồng để bấm hoàn tiền.
5. Backend xác minh quyền sở hữu cửa hàng, tài khoản nhận và số tiền; tạo lệnh chi PayOS có chống trùng.
6. Chỉ khi có bằng chứng chi trả thành công mới ghi `REFUNDED`, cập nhật sổ cọc, thông báo cho khách và cập nhật trạng thái cho cửa hàng.

Phạm vi chính là **hủy trước bàn giao**. Sau khi khách đã nhận nút phải đi qua luồng trả/kiểm tra thiết bị; không tự động áp dụng hoàn toàn bộ như hủy trước bàn giao.

## Bằng chứng từ cơ sở dữ liệu — chỉ đọc

Các số dưới đây là ảnh chụp tại thời điểm kiểm tra, có thể thay đổi sau đó. Không lưu tên, số điện thoại, số tài khoản, token hoặc khóa bí mật trong tài liệu.

| Nội dung | Kết quả |
|---|---|
| Hợp đồng PayOS `CANCELLED` có khoản thu ban đầu `PAID` | 2 hợp đồng |
| Trong đó khoản hoàn `PENDING_APPROVAL` | 1 |
| Trong đó khoản hoàn `PENDING_PAYOUT` | 1 |
| Khoản hoàn `REFUNDED` trong tập dữ liệu hoàn cọc đang kiểm tra | Chưa có |
| Sự kiện `DEPOSIT_REFUND_APPROVED` | 1 sự kiện `FAILED`, đã xử lý 3 lần |
| Khoản `PENDING_PAYOUT` có đủ 5 trường snapshot tài khoản nhận | 1 |
| Khoản `PENDING_PAYOUT` đã lưu `provider_reference_id` | 0 |
| Thông báo tới tài khoản đang là chủ cửa hàng | `RENTAL_PAYMENT_CONFIRMED`: 2; `RENTAL_CREATED`: 1 |
| Thông báo `RENTAL_CANCELLED` tới tài khoản đang là chủ cửa hàng | Không thấy trong truy vấn tổng hợp |
| Các cột `source_*` trên `billing_payment_receipts` | Đã hiện diện |

Lỗi sự kiện chi trả được phân loại thuộc nhánh tra cứu/retry/không xác định kết quả; không thấy chỉ dấu 401/403/429 trong chuỗi lỗi được kiểm tra. Chưa xác minh chứng từ payout trực tiếp trên PayOS nên **không kết luận rằng ngân hàng chắc chắn chưa chuyển tiền**. Không được gửi lại khoản chi chỉ dựa vào trạng thái chờ trong ứng dụng.

Các hợp đồng hủy khác không có khoản hoàn không tự động đồng nghĩa với mất tiền: truy vấn riêng tập hợp đồng có charge `PAID` cho thấy hai trường hợp đã thanh toán đều có bản ghi khoản hoàn.

## Những phần đã có trong mã nguồn

| Bước | Vị trí | Nhận xét |
|---|---|---|
| Xác nhận đã thu tiền | `backend/src/billing-charges/billing-charges.repository.ts`, `settleChargeAtomicTx` | Ghi nhận qua giao dịch thanh toán, không dựa vào thông báo thành công từ trình duyệt. |
| Thông báo đã thanh toán cho shop | `backend/src/rentals/outbox-consumer.service.ts`, nhánh `BILLING_CHARGE_SETTLED` | Đã tìm thấy gửi `RENTAL_PAYMENT_CONFIRMED` tới `fulfillmentStore.ownerUserId`; dữ liệu cũng có loại thông báo này. |
| Hủy thuê và tính khoản hoàn | `backend/src/rentals/rentals.repository.ts`, `cancelRentalBeforeHandoverTx` | Có khóa bản ghi, kiểm tra khách sở hữu hợp đồng, xử lý lặp, giải phóng nút, hủy liên kết thanh toán chưa trả; tính hoàn từ số cọc đang giữ và tiền thuê ban đầu đã trả theo chính sách hiện có. |
| Tài khoản nhận hoàn | Cùng repository, `resolveRentalRefundTargetInTx` | Ưu tiên chứng từ nguồn PayOS đủ thông tin, sau đó tài khoản ngân hàng khách đã lưu; cần kiểm tra sự đầy đủ trước khi chi. |
| Chủ shop bấm hoàn | `backend/src/rentals/rentals.service.ts`, `refundStoreDeposit`; repository `refundStoreDepositTx` | Có kiểm tra quyền và cửa hàng của hợp đồng; có nhánh PayOS và ngăn xử lý lại khoản đã chờ chi/đã hoàn. |
| Nút trên giao diện | `src/pages/store/StoreButtonOrdersPage.tsx`, `src/components/store/StoreRentalContractDialog.tsx` và các bản mirror | Có nút “Hoàn tiền cọc cho khách” trong chi tiết hợp đồng hủy khi có bằng chứng đã trả tiền. |
| Chi trả và xác minh | `backend/src/rentals/outbox-consumer.service.ts`, `deposit-payout-verifier.ts` | Có outbox, snapshot tài khoản, đối chiếu số tiền/trạng thái/tham chiếu và chống gửi lại trong trạng thái chưa rõ kết quả. |
| Chốt đã hoàn | Repository `confirmDepositRefundPayoutTx`; outbox `DEPOSIT_REFUND_COMPLETED` | Có cập nhật sổ cọc và gửi thông báo hoàn tất cho khách. |

Nơi chủ shop xử lý là **trang đơn nút bấm/hợp đồng thuê của cửa hàng**, không phải mặc định trang `/store/refunds` dành cho hoàn tiền đơn hàng thông thường.

## Các điểm cần backend xử lý

### 1. Ưu tiên cao: khoản chờ chi không có mã payout và sự kiện đã FAILED

Bằng chứng:

- Khoản chờ chi thực tế có snapshot đầy đủ nhưng chưa có `provider_reference_id`; sự kiện chi đã `FAILED` sau 3 lần.
- `RentalsRepository.findPendingDepositRefundReconciliations` hiện chỉ chọn `PENDING_PAYOUT` có `providerReferenceId != null`.
- `OutboxConsumerService` đưa sự kiện vào trạng thái lỗi sau ngưỡng retry; nhánh retry không cho tạo payout mới khi kết quả lần trước chưa xác định.
- `refundStoreDepositTx` trả về `alreadyProcessed` cho khoản `PENDING_PAYOUT`; thao tác của shop không tự khôi phục sự kiện đã lỗi.

Hệ quả: hiện có khoảng trống phục hồi. Khoản chờ chi thiếu mã payout không nằm trong tập đối soát định kỳ, và shop bấm lại không làm nó tiếp tục được.

Đề nghị sửa riêng luồng hoàn cọc:

- Trước tiên đối chiếu PayOS bằng **đúng `refundCode`/business reference** của khoản hoàn; nếu tìm thấy thì lấy ID, kiểm tra đầy đủ chứng từ rồi tiếp tục đối soát.
- Nếu không tìm thấy hoặc tra cứu thất bại, phân biệt rõ “chắc chắn chưa gửi” và “đã gửi/chưa rõ kết quả”; lưu trạng thái dispatch đủ để quyết định an toàn.
- Có cơ chế phục hồi khoản `PENDING_PAYOUT` không có mã payout hoặc sự kiện `FAILED`, kèm thời điểm thử lại và nguyên nhân có thể hiển thị.
- Không reset mù trạng thái, không tạo refund mới, không bấm gửi lại payout khi chưa chứng minh an toàn. Không nới verifier để ép `REFUNDED`.

### 2. Thông báo đơn hủy cho chủ shop có đường gọi nhưng thiếu quan hệ được tải

Bằng chứng:

- `RentalsService.cancelRentalBeforeHandover` chỉ gửi thông báo bền vững cho chủ shop khi có `res.rental.fulfillmentStore.ownerUserId`.
- Các truy vấn `buttonRental.findUnique` trong `cancelRentalBeforeHandoverTx` dùng để trả kết quả hủy trước bàn giao hiện không include `fulfillmentStore`.
- Vì vậy socket tới store vẫn có thể chạy theo `fulfillmentStoreId`, nhưng nhánh gửi thông báo tới chủ shop có thể bị bỏ qua.
- Trong dữ liệu kiểm tra chưa thấy `RENTAL_CANCELLED` gửi tới tài khoản chủ cửa hàng.

Đề nghị:

- Tải đúng `ownerUserId` của cửa hàng phụ trách và ghi sự kiện thông báo qua outbox trong cùng transaction hủy, với khóa idempotency theo hợp đồng/khoản hoàn/người nhận.
- Payload cần có `rentalId`, `rentalCode`, `storeId`, `refundId`, `refundAmount`, `refundStatus`, và đường mở đúng hợp đồng. Không đưa số tài khoản đầy đủ hoặc dữ liệu mã hóa vào thông báo.
- Chỉ thông báo “cần hoàn tiền” nếu thực tế đã thu tiền. Hủy đơn chưa trả tiền phải có nội dung khác.
- Lặp yêu cầu hủy hoặc retry worker không được gửi thông báo trùng và không được tạo thêm khoản hoàn.

### 3. Luồng tự duyệt khi khách hủy chưa khớp yêu cầu shop bấm hoàn

Bằng chứng: `RentalsService.cancelRentalBeforeHandover` hiện gọi `approveDepositRefundTx` ngay sau khi tạo khoản hoàn; nếu lỗi thì catch và giữ `PENDING_APPROVAL`. Comment chỉ nhắc chưa xác minh ngân hàng, nhưng catch thực tế bắt mọi lỗi nên không thể từ đó kết luận nguyên nhân là tài khoản ngân hàng.

Theo yêu cầu người dùng trong task này, đề nghị backend chốt hành vi:

- Khách hủy trước bàn giao → tạo yêu cầu hoàn chờ chủ shop xử lý → gửi thông báo shop → shop gọi API hoàn đã có.
- Không tự duyệt/chi song song với shop cho cùng khoản hoàn. Chỉ đổi phạm vi hủy thuê trước bàn giao; không thay chính sách tự động của hoàn tiền đơn hàng, bảo hành hoặc luồng khác.
- Trả lý do bị chặn có cấu trúc để shop biết cần bổ sung tài khoản nhận, chờ chứng từ hay cần xử lý lỗi đối soát.

### 4. Dữ liệu tài khoản nhận phải đủ cho worker

`resolveRentalRefundTargetInTx` có thể trả `accountName: null`, nhưng worker chi cọc yêu cầu đủ BIN, tài khoản mã hóa, hash, chủ tài khoản và số tài khoản đã che. Vì vậy đủ số tài khoản/BIN chưa đủ để khẳng định chi được.

Đề nghị kiểm tra đủ các trường ngay tại bước chuẩn bị/duyệt khoản hoàn và trả lý do rõ ràng; bảo đảm hash khớp tài khoản giải mã và tài khoản thuộc đúng khách/chứng từ. Không lấy tên chủ tài khoản tùy ý để lấp dữ liệu thiếu.

### 5. Đồng bộ trạng thái hoàn tất cho shop

- Nhánh `DEPOSIT_REFUND_COMPLETED` gửi thông báo bền vững cho khách; chưa thấy nhánh tương ứng thông báo/chủ động đẩy trạng thái hoàn tất cho chủ shop tại đây.
- `refundStoreDeposit` có phát `RENTAL_REFUNDED` ngay khi thao tác shop trả về, kể cả khi kết quả chỉ là `PENDING_PAYOUT`. Payload có trạng thái nhưng tên sự kiện dễ bị hiểu nhầm.

Đề nghị giữ rõ “đã tiếp nhận lệnh”, “đang chi/đối soát”, “đã hoàn thành”. Cửa hàng và khách chỉ hiển thị đã hoàn tiền từ trạng thái kết thúc được backend xác minh; sau khi chốt cần cập nhật cache và phát thông tin tới đúng khách/cửa hàng. Không biến `PENDING_PAYOUT` hoặc HTTP 200 thành bằng chứng hoàn tiền.

### 6. Thông báo đơn mới trước thanh toán

Đường `createRentalContract` dành cho khách tạo hợp đồng PayOS chưa thấy phát `RENTAL_CREATED`; các điểm phát tên sự kiện này tìm thấy thuộc luồng tạo hợp đồng tại cửa hàng. Thông báo **đã thanh toán chờ nhận nút** thì đã có qua `BILLING_CHARGE_SETTLED`.

Nếu yêu cầu shop được báo ngay từ lúc khách tạo đơn chưa trả tiền, cần bổ sung riêng sự kiện này, phân biệt rõ chưa trả tiền và đã trả tiền. Không thay thế hoặc gửi trùng thông báo xác nhận thanh toán hiện có.

## Kiểm thử đã chạy trong lượt kiểm tra

- `node --test tests/store-rental-details.test.mjs tests/rental-payment-integrity.test.mjs tests/rental-store-sync.test.mjs`: **17/17 đạt**.
- `backend/tests/rental-bundle-refund-and-alerts.spec.ts`: **4 nhóm kiểm thử đạt**, chạy bằng Node với TypeScript require hook trong stdin vì tsx CLI ở môi trường này đã gặp lỗi Windows trong lượt trước. Suite này dùng mock, không chi tiền thật.
- Suite backend hiện kiểm tra hủy có tự duyệt và thông báo cho **khách**; fixture không có quan hệ chủ cửa hàng nên việc suite đạt **không chứng minh chủ shop đã nhận thông báo hủy**.
- Không chạy các suite tài chính cần cơ sở dữ liệu ghi dữ liệu lên môi trường thật. Không thực hiện end-to-end chuyển tiền thật hoặc kiểm tra trực tiếp dashboard PayOS.

## Bộ tiêu chí nghiệm thu đề nghị cho backend

| Trường hợp | Kết quả cần xác nhận |
|---|---|
| Tạo đăng ký chưa trả tiền | Shop thấy đúng trạng thái chưa thu tiền; hủy không sinh khoản hoàn tiền giả. |
| Thanh toán PayOS trước hủy | Chứng từ và sổ cọc đúng; shop nhận thông báo đã trả tiền/chờ nhận nút. |
| Hủy trước bàn giao | Một khoản hoàn đúng số tiền thực thu chưa hoàn; shop nhận thông báo có số tiền và mở đúng hợp đồng. |
| Chủ shop bấm hoàn | Chỉ đúng chủ shop/quản lý được cấp quyền của cửa hàng đó được thực hiện; cửa hàng khác/khách không được gọi API thay shop. |
| Thiếu chứng từ/tài khoản nhận | Trả mã lý do rõ; giữ tiền và trạng thái chờ an toàn; không báo đã hoàn. |
| PayOS thành công ngay hoặc sau một thời gian | Chốt duy nhất một lần; sổ cọc không âm; khách/shop đều cập nhật đúng `REFUNDED`. |
| Timeout/crash sau gửi chi, chưa có ID payout | Tra cứu đúng mã tham chiếu để phục hồi; không tự gửi khoản thứ hai. |
| Lookup lỗi trước khi gửi chi | Có trạng thái chứng minh chưa gửi và cơ chế thử lại an toàn; không kẹt vĩnh viễn chỉ vì đã tăng số lần thử. |
| Hàng đợi FAILED | Có quy trình đối soát/phục hồi kiểm soát; không reset mù hay tạo refund trùng. |
| Double click, webhook lặp, cancel lặp | Không chi trùng, không hoàn vượt số tiền thu, thông báo không trùng. |
| Đã bàn giao nút | Chuyển qua trả/kiểm tra thiết bị; không áp dụng nhầm hoàn 100% trước bàn giao. |
| Hồi quy | Hoàn tiền đơn hàng, nhận/kiểm tra nút trả, hoàn tiền mặt, bảo hành, gia hạn và ví shop giữ hành vi đã thống nhất. |

Đề nghị triển khai bằng thay đổi tách biệt cho hoàn cọc hủy trước bàn giao và kiểm thử mục tiêu; không refactor diện rộng các dịch vụ payout/đơn hàng trong cùng bản sửa.
