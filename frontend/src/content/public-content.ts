export interface PublicArticle {
  path: string;
  category: 'Hướng dẫn' | 'Chính sách';
  title: string;
  description: string;
  notice: string;
  sections: {
    id: string;
    title: string;
    paragraphs: string[];
    steps?: string[];
    methods?: { title: string; description: string; note: string }[];
    flows?: { name: string; payer: string; receiver: string; description: string }[];
    links?: { to: string; label: string }[];
  }[];
  support?: { title: string; description: string; to: string; label: string };
  related?: { id: string; title: string; description: string; links: { id?: string; to: string; label: string }[] };
  action: { to: string; label: string };
}

export const PUBLIC_LINK_GROUPS = [
  { title: 'Khám phá', links: [
    { to: '/shop', label: 'Mua sắm trực tuyến' },
    { to: '/#how-it-works', label: 'Cách hoạt động' },
    { to: '/#partners', label: 'Đối tác đồng hành' },
    { to: '/#enterprise', label: 'Giải pháp cửa hàng' },
  ] },
  { title: 'Hỗ trợ & hướng dẫn', links: [
    { to: '/help/ordering', label: 'Đặt hàng & giao nhận' },
    { to: '/help/device-setup', label: 'Kết nối nút bấm' },
    { to: '/help/rentals', label: 'Thuê nút & hợp đồng' },
    { to: '/help/store-partners', label: 'Dành cho chủ cửa hàng' },
  ] },
  { title: 'Thông tin & chính sách', links: [
    { to: '/policies/terms', label: 'Điều khoản sử dụng' },
    { to: '/policies/privacy', label: 'Bảo mật & quyền riêng tư' },
    { to: '/policies/payments', label: 'Thanh toán & hoàn tiền' },
    { to: '/policies/warranty', label: 'Bảo hành thiết bị' },
  ] },
];

// One information menu for all articles. Hash links open an existing topic in its article.
export const PUBLIC_INFORMATION_GROUPS = [
  { title: 'Mua hàng', links: [
    { to: '/policies/payments', label: 'Thanh toán & hoàn tiền' },
    { to: '/help/ordering', label: 'Đặt hàng & giao nhận' },
  ] },
  { title: 'Thiết bị & hợp đồng', links: [
    { to: '/help/rentals', label: 'Thuê nút & hợp đồng' },
    { to: '/help/rentals#verification', label: 'Tài khoản nhận hoàn tiền' },
    { to: '/policies/warranty', label: 'Bảo hành thiết bị' },
    { to: '/help/device-setup', label: 'Kết nối nút bấm' },
  ] },
  { title: 'Dành cho cửa hàng', links: [
    { to: '/help/store-partners', label: 'Hướng dẫn chủ cửa hàng' },
    { to: '/help/store-partners#plans', label: 'Gói dịch vụ cửa hàng' },
  ] },
  { title: 'Thông tin chung', links: [
    { to: '/policies/terms', label: 'Điều khoản sử dụng' },
    { to: '/policies/privacy', label: 'Bảo mật & quyền riêng tư' },
  ] },
];

export const PUBLIC_ARTICLES: PublicArticle[] = [
  {
    path: '/help/ordering', category: 'Hướng dẫn', title: 'Đặt hàng & giao nhận',
    description: 'Chọn mua nhu yếu phẩm trên website hoặc đặt lại sản phẩm bằng nút bấm đã kết nối.',
    notice: 'Đặt hàng trên website và nhấn nút bấm đã kích hoạt có thể tạo đơn hàng thật. Hãy kiểm tra sản phẩm, số lượng và thông tin nhận hàng trước khi xác nhận.',
    sections: [
      { id: 'shopping', title: '01. Mua sắm trên website', paragraphs: ['Danh mục mua sắm hiển thị sản phẩm, cửa hàng cung cấp, giá và lượng hàng đang được công bố. Mỗi đơn chỉ gồm sản phẩm của cùng một cửa hàng.'], steps: ['Tìm sản phẩm tại trang Mua sắm và thêm vào giỏ hàng.', 'Kiểm tra các mặt hàng được chọn, số lượng và tổng tiền.', 'Điền tên, số điện thoại, địa chỉ nhận hàng và vị trí giao nếu có.', 'Chọn phương thức thanh toán đang khả dụng rồi xác nhận đơn.'] },
      { id: 'button', title: '02. Đặt hàng bằng nút bấm', paragraphs: ['Đăng nhập tài khoản khách hàng để quản lý nút của bạn. Sau khi ghép nối và cấu hình, nút đặt sản phẩm đã được liên kết với cửa hàng.', 'Trước khi sử dụng, kiểm tra sản phẩm gắn với nút, địa chỉ nhận hàng và tình trạng kết nối. Chờ phản hồi của thiết bị hoặc kiểm tra đơn trên tài khoản trước khi nhấn lại.'] },
      { id: 'delivery', title: '03. Theo dõi và xử lý giao nhận', paragraphs: ['Khách hàng đã đăng nhập theo dõi đơn tại mục Đơn hàng. Cửa hàng tiếp nhận, xử lý và tổ chức giao theo trạng thái thực tế của đơn. Phạm vi phục vụ, thời gian giao và phí phát sinh phụ thuộc cửa hàng và đơn cụ thể.', 'Khi nhận hàng, đối chiếu sản phẩm, số lượng và tình trạng hàng với thông tin đơn. Chỉ hủy khi đơn còn cho phép thao tác; sau đó, trao đổi với cửa hàng để kiểm tra.', 'Nếu đã trừ tiền nhưng chưa có xác nhận, giữ mã đơn và mã giao dịch, kiểm tra lại trạng thái trước khi thanh toán lần nữa. Không gửi mật khẩu, mã OTP hay thông tin thẻ để nhờ hỗ trợ.'] },
    ], action: { to: '/shop', label: 'Bắt đầu mua sắm' },
  },
  {
    path: '/help/device-setup', category: 'Hướng dẫn', title: 'Kết nối nút bấm',
    description: 'Chuẩn bị thiết bị, ghép nối tài khoản và kiểm tra sản phẩm trước lần đặt hàng đầu tiên.',
    notice: 'Mã QR hoặc mã nhận thiết bị dành cho người được nhận nút. Không đăng công khai mã nhận, mật khẩu Wi-Fi hay thông tin đăng nhập.',
    sections: [
      { id: 'prepare', title: '01. Trước khi kết nối', paragraphs: ['Chuẩn bị nút được bàn giao, mã nhận hoặc QR đi kèm, tài khoản khách hàng và mạng Wi-Fi phù hợp với thiết bị. Đặt nút gần bộ phát khi cấu hình.', 'Với thiết bị thuê, kiểm tra trạng thái thanh toán và kích hoạt hợp đồng. Hoàn tất thanh toán chưa đồng nghĩa nút đã được bàn giao hoặc sẵn sàng sử dụng.'] },
      { id: 'pair', title: '02. Ghép nối với tài khoản', paragraphs: ['Đăng nhập bằng tài khoản khách hàng, mở Nút của tôi và chọn ghép nối thiết bị. Quét QR hoặc nhập mã theo hướng dẫn trên màn hình.'], steps: ['Kiểm tra đúng thiết bị và cửa hàng được hiển thị.', 'Chọn sản phẩm liên kết nếu màn hình yêu cầu.', 'Kiểm tra thông tin rồi xác nhận nhận thiết bị.', 'Thực hiện cấu hình kết nối theo hướng dẫn của thiết bị được bàn giao.'] },
      { id: 'check', title: '03. Kiểm tra trước khi sử dụng', paragraphs: ['Kiểm tra nút đã xuất hiện trong tài khoản, sản phẩm liên kết, địa chỉ nhận hàng, nguồn điện hoặc pin và tình trạng kết nối.', 'Nếu chưa kết nối được, kiểm tra nguồn, khoảng cách đến Wi-Fi và thông tin mạng. Không tự tháo hoặc can thiệp phần cứng. Ghi mã thiết bị, trạng thái đèn và thông báo lỗi để trao đổi với đơn vị bàn giao.', 'Thay đổi Wi-Fi hoặc ghép nối lại cần thực hiện bằng chức năng và hướng dẫn tương ứng. Không xóa tài khoản hay thanh toán gói mới chỉ để xử lý lỗi kết nối.'] },
    ], action: { to: '/customer/home', label: 'Mở Nút của tôi' },
  },
  {
    path: '/help/rentals', category: 'Hướng dẫn', title: 'Thuê nút & hợp đồng',
    description: 'Ai trả phí thuê, ai đóng tiền cọc và cần kiểm tra gì khi nhận hoặc trả nút bấm?',
    notice: 'Phí thuê do cửa hàng trả cho nền tảng và tiền cọc của khách là hai nghĩa vụ riêng. Chỉ thực hiện khoản thu đúng với hợp đồng, chứng từ và người nhận được xác nhận cho bạn.',
    sections: [
      {
        id: 'choose', title: '01. Phân biệt các khoản tiền',
        paragraphs: ['Trong mô hình cửa hàng chịu phí thuê, các bên có trách nhiệm riêng như dưới đây. Đây là quan hệ nghiệp vụ; tài khoản nhận tiền và kênh thu thực tế phải được kiểm tra trên chứng từ hoặc phiên thanh toán của từng hợp đồng.'],
        flows: [
          { name: 'Phí thuê nút', payer: 'Cửa hàng', receiver: 'Nền tảng', description: 'Chi phí thuê hoặc duy trì thiết bị theo nghĩa vụ của cửa hàng; không gộp vào tiền cọc khách phải đóng.' },
          { name: 'Tiền cọc thiết bị', payer: 'Khách hàng', receiver: 'Cửa hàng phụ trách', description: 'Khoản cọc gắn với thiết bị và hợp đồng; việc thu, giữ và hoàn cần có chứng từ đối chiếu riêng.' },
        ],
      },
      { id: 'activate', title: '02. Kiểm tra hợp đồng và bàn giao', paragraphs: ['Khách hàng xem gói và Hợp đồng của tôi tại Thuê nút bấm. Đối chiếu số thiết bị, khoản phải trả, chứng từ thu và đơn vị phụ trách trước khi xác nhận. Không lấy tổng giá niêm yết của gói làm căn cứ kết luận khách phải trả cả phí thuê lẫn tiền cọc.', 'Một số hợp đồng cũ có thể áp dụng cách thu phí khác. Cần đối chiếu chính sách được ghi nhận trên hợp đồng đó; thông tin tại đây không tự đổi nghĩa vụ của hợp đồng đã có.', 'Đã ghi nhận tiền chưa đồng nghĩa thiết bị đã được bàn giao hoặc hợp đồng đã hoạt động. Theo dõi trạng thái hợp đồng; không thanh toán lần nữa chỉ vì đang chờ bàn giao.'] },
      { id: 'return', title: '03. Trả thiết bị và theo dõi hoàn cọc', paragraphs: ['Khi ngừng sử dụng, trao đổi với cửa hàng hoặc đơn vị phụ trách hợp đồng để làm thủ tục trả thiết bị. Việc nhận lại thiết bị, kiểm tra và ghi nhận yêu cầu hoàn cọc là các bước riêng.', 'Yêu cầu hoàn cọc có thể còn chờ duyệt hoặc chờ chi trả. Chỉ xem là hoàn xong khi có kết quả chi trả được xác nhận; không coi việc đã gửi trả nút là bằng chứng tiền đã về.', 'Số tiền được hoàn phải đối chiếu với tiền cọc đã thu, hồ sơ thiết bị và kết quả xử lý hợp đồng. Trang này không tự ấn định mức hoàn, mức khấu trừ hoặc thời hạn hoàn chung.'] },
      { id: 'verification', title: '04. Tài khoản ngân hàng nhận hoàn tiền', paragraphs: ['Lưu ngân hàng, số tài khoản và tên người nhận tại mục Tài khoản nhận hoàn tiền. Kiểm tra thông tin và chọn tài khoản mặc định để nhận tiền.', 'Nếu khách hủy đơn đã chuyển khoản hoặc cửa hàng từ chối đơn đã chuyển khoản, khoản hoàn được xử lý theo giao dịch thực tế. Không cần chuyển tiền xác minh ngân hàng.', 'Kết quả hoàn tiền chỉ được ghi nhận khi hệ thống xác nhận chi trả thành công.'], links: [{ to: '/customer/banking', label: 'Quản lý tài khoản nhận hoàn tiền' }] },
      { id: 'store-plans', title: '05. Hướng dẫn liên quan', paragraphs: ['Thông tin gói dịch vụ gian hàng được trình bày riêng trong hướng dẫn dành cho chủ cửa hàng.', 'Khi thiết bị có lỗi, kiểm tra quyền lợi bảo hành của thiết bị hoặc hợp đồng. Bảo hành, đổi thiết bị và hoàn cọc là các việc khác nhau.'], links: [{ to: '/help/store-partners', label: 'Hướng dẫn dành cho chủ cửa hàng' }, { to: '/help/store-partners#plans', label: 'Gói dịch vụ cửa hàng' }, { to: '/policies/warranty', label: 'Đọc thông tin bảo hành thiết bị' }] },
    ], action: { to: '/customer/rentals', label: 'Xem gói thuê nút bấm' },
  },
  {
    path: '/help/store-partners', category: 'Hướng dẫn', title: 'Dành cho chủ cửa hàng',
    description: 'Kết nối danh mục sản phẩm, đơn hàng và thiết bị của cửa hàng trong cùng một quy trình.',
    notice: 'Quyền mở bán, giới hạn sản phẩm và quyền thao tác được xác định theo tài khoản, trạng thái cửa hàng và gói dịch vụ được hệ thống ghi nhận.',
    sections: [
      { id: 'register', title: '01. Đăng ký và chuẩn bị mở bán', paragraphs: ['Tại trang Đăng ký, chọn vai trò chủ cửa hàng và cung cấp thông tin được yêu cầu. Theo dõi kết quả xét duyệt trước khi sử dụng các chức năng cần cửa hàng được chấp thuận.'] },
      { id: 'plans', title: '02. Gói dịch vụ cửa hàng', paragraphs: ['Gói cung cấp quyền lợi cho gian hàng, có kỳ hạn và danh mục riêng; không phải tiền cọc hay phí thuê nút của khách.', 'Chủ cửa hàng xem danh mục tại Gói & ngân hàng → Đăng ký gói dịch vụ. Kiểm tra giá, thời hạn, giới hạn sản phẩm và lịch sử đóng tiền. Gói đang dùng và kỳ tiếp theo tuân theo lịch hệ thống.'] },
      { id: 'orders', title: '03. Sản phẩm, thiết bị và đơn hàng', paragraphs: ['Quản lý sản phẩm, giá và tồn kho trong khu vực cửa hàng. Kiểm tra sản phẩm liên kết với nút để đơn phát sinh được gửi đúng cửa hàng.', 'Theo dõi đơn trực tiếp, kiểm tra thông tin người nhận và cập nhật tiến độ theo thao tác đang được cho phép. Nhân viên chỉ thao tác trong phạm vi được phân quyền.'] },
      { id: 'finance', title: '04. Ngân hàng và ví cửa hàng', paragraphs: ['Chủ cửa hàng thêm tài khoản ngân hàng, tra cứu tên và thực hiện xác minh chính chủ. Tra cứu được tên chưa có nghĩa tài khoản đã được xác minh.', 'Xem số dư và yêu cầu rút trong Báo cáo doanh thu → Ví & rút tiền. Gửi yêu cầu rút chưa đồng nghĩa ngân hàng đã nhận tiền; theo dõi trạng thái chi trả và thông tin người nhận thực tế.'] },
    ], action: { to: '/register', label: 'Đăng ký tài khoản cửa hàng' },
  },
  {
    path: '/policies/terms', category: 'Chính sách', title: 'Điều khoản sử dụng',
    description: 'Nguyên tắc sử dụng tài khoản, đặt hàng, thuê nút bấm chỉ thu cọc và trả thiết bị trên Smart Order Button.',
    notice: 'Nội dung này mô tả quy trình vận hành hiện hành của nền tảng. Chi tiết đơn hàng, tiền cọc, gói dịch vụ cửa hàng và biên bản bàn giao/trả nút cần đối chiếu trực tiếp trên hồ sơ giao dịch tương ứng.',
    sections: [
      { id: 'scope', title: '01. Giới thiệu và phạm vi áp dụng', paragraphs: ['Smart Order Button kết nối khách hàng và cửa hàng thông qua mua sắm trực tuyến và nút bấm đặt hàng vật lý. Các quy định tại đây áp dụng cho toàn bộ tài khoản khách hàng, cửa hàng, nhân viên và quản trị viên khi thao tác trên hệ thống.', 'Khả năng cung ứng sản phẩm, khu vực giao nhận (bao gồm kiểm tra địa chỉ/toạ độ giao hàng) và tồn kho nút bấm phụ thuộc vào dữ liệu thực tế của từng cửa hàng tại thời điểm đặt.'] },
      { id: 'account', title: '02. Tài khoản và điều kiện thuê nút', paragraphs: ['Để tạo hợp đồng thuê nút bấm (kể cả khi làm hợp đồng trực tiếp tại quầy cửa hàng), khách hàng bắt buộc phải có tài khoản đang hoạt động trên hệ thống Smart Order Button.', 'Nền tảng không sử dụng bước xác minh danh tính eKYC bên thứ ba; tuy nhiên bạn có trách nhiệm giữ thông tin liên hệ (họ tên, email, số điện thoại), địa chỉ nhận hàng và thông tin bảo mật đăng nhập (mật khẩu, OTP, mã ghép nối thiết bị) chính xác và an toàn.'] },
      { id: 'responsibilities', title: '03. Trách nhiệm khi đặt hàng và dùng nút bấm', paragraphs: ['Kiểm tra kỹ sản phẩm liên kết, số lượng đặt cấu hình trên nút, cửa hàng phục vụ và địa chỉ nhận hàng trước khi xác nhận đơn hoặc nhấn nút bấm đã kích hoạt.', 'Mỗi lần nhấn nút đã kích hoạt sẽ tạo đơn hàng thực tế gửi về cửa hàng. Nếu gặp gián đoạn mạng, hãy kiểm tra trạng thái đơn trên tài khoản trước khi thao tác lại để tránh tạo trùng đơn.'] },
      { id: 'parties', title: '04. Mô hình thuê nút chỉ thu tiền cọc & vai trò các bên', paragraphs: ['Đối với hợp đồng thuê nút mới, khách hàng chỉ đóng tiền cọc theo số lượng nút thuê (mức chuẩn 200.000 đ/nút) và không phải trả phí thuê hằng tháng; gói dịch vụ gian hàng là nghĩa vụ riêng của cửa hàng với nền tảng.', 'Cửa hàng chịu trách nhiệm quản lý sản phẩm, xử lý đơn hàng, thu cọc tại quầy hoặc tạo mã QR PayOS, gắn nút trong kho để kích hoạt hợp đồng và thực hiện hoàn cọc hoặc tiếp nhận kiểm tra trả nút theo đúng phân quyền.'], links: [{ to: '/help/rentals', label: 'Xem chi tiết thuê nút & tiền cọc' }] },
      { id: 'transactions', title: '05. Huỷ hợp đồng, trả nút và quy định sử dụng', paragraphs: ['Hợp đồng huỷ trước khi bàn giao thiết bị được chuyển sang quy trình hoàn lại 100% tiền cọc đã thu. Hợp đồng đang hoạt động hoặc đã hết hạn khi huỷ/yêu cầu trả sẽ được đưa vào hàng đợi thu hồi & kiểm tra thiết bị.', 'Nghiêm cấm giả mạo giao dịch, can thiệp trái phép phần cứng nút bấm hoặc sử dụng tài khoản/dữ liệu của người khác ngoài phạm vi được cấp quyền.'] },
      { id: 'support', title: '06. Giải quyết sự cố và đối chiếu chứng từ', paragraphs: ['Khi có phát sinh về đơn hàng, bàn giao nút, khấu trừ trả nút hoặc hoàn tiền, các bên đối chiếu theo mã đơn, mã hợp đồng, biên lai PayOS/tiền mặt và biên bản kiểm tra thiết bị ghi nhận trên hệ thống.', 'Không chia sẻ mật khẩu hoặc mã OTP khi liên hệ hỗ trợ. Chỉ các trạng thái đã được hệ thống xác nhận hoàn tất mới là căn cứ chốt kết quả giao dịch.'] },
    ], action: { to: '/help/ordering', label: 'Đọc hướng dẫn đặt hàng' },
    support: { title: 'Cần biết cách thực hiện?', description: 'Xem hướng dẫn đặt hàng, giao nhận và xử lý khi giao dịch chưa rõ kết quả.', to: '/help/ordering', label: 'Đọc hướng dẫn đặt hàng' },
  },
  {
    path: '/policies/privacy', category: 'Chính sách', title: 'Bảo mật & quyền riêng tư',
    description: 'Cách hệ thống thu thập, sử dụng và bảo vệ thông tin tài khoản, địa chỉ giao hàng, thiết bị và dữ liệu thanh toán/hoàn tiền.',
    notice: 'Tuyệt đối không cung cấp mật khẩu đăng nhập, mật khẩu ngân hàng, mã OTP hoặc mã PIN cho bất kỳ ai. Hệ thống không yêu cầu chuyển khoản 2.000 đ xác minh hay gửi giấy tờ eKYC.',
    sections: [
      { id: 'data', title: '01. Những thông tin được sử dụng', paragraphs: ['Hệ thống thu thập và xử lý thông tin hồ sơ tài khoản (họ tên, email, số điện thoại, vai trò), địa chỉ và toạ độ GPS giao nhận hàng, dữ liệu đơn hàng, hợp đồng thuê nút và trạng thái hoạt động của thiết bị gắn với tài khoản.', 'Với luồng hoàn tiền và rút tiền, hệ thống lưu thông tin tài khoản ngân hàng bạn tự cấu hình (ngân hàng/mã BIN, số tài khoản, tên chủ tài khoản) và thông tin tài khoản nguồn đã được che/mã hoá từ biên lai thanh toán PayOS (nếu có). Nền tảng không thu thập hồ sơ định danh eKYC.'] },
      { id: 'purposes', title: '02. Mục đích sử dụng', paragraphs: ['Thông tin tài khoản và liên hệ phục vụ đăng nhập, đồng bộ phiên làm việc và đối chiếu khách hàng khi tạo hợp đồng thuê nút tại cửa hàng hoặc trực tuyến.', 'Địa chỉ/toạ độ giao hàng phục vụ kiểm tra phạm vi giao và điều phối giao nhận. Thông tin thiết bị phục vụ ghép nối, cấu hình sản phẩm và theo dõi tình trạng kết nối/sức khoẻ thiết bị. Thông tin ngân hàng và biên lai thanh toán chỉ dùng cho đối soát và chi trả hoàn tiền/rút tiền hợp lệ.'] },
      { id: 'browser', title: '03. Lưu trữ trên trình duyệt và bảo vệ phiên đăng nhập', paragraphs: ['Trình duyệt lưu trữ cục bộ trạng thái phiên đăng nhập (hỗ trợ đồng bộ làm mới token giữa các tab và tự tải lại khi có bản cập nhật giao diện), giỏ hàng và tuỳ chọn hiển thị.', 'Luôn đăng xuất nếu sử dụng thiết bị dùng chung. Việc xoá dữ liệu trình duyệt chỉ xoá phiên cục bộ và giỏ hàng trên máy đó, không xoá tài khoản hay hợp đồng trên máy chủ.'] },
      { id: 'sharing', title: '04. Chia sẻ thông tin khi thực hiện dịch vụ', paragraphs: ['Thông tin người nhận và đơn hàng chỉ được chia sẻ cho cửa hàng phụ trách và nhân sự giao nhận trong phạm vi xử lý đơn/hợp đồng tương ứng.', 'Khi bạn thực hiện thanh toán qua PayOS, tra cứu ngân hàng qua VietQR hoặc định vị địa chỉ qua Goong Maps, dữ liệu cần thiết của phiên giao dịch được truyền qua cổng kết nối bảo mật của đối tác tương ứng.'] },
      { id: 'control', title: '05. Kiểm tra và cập nhật thông tin', paragraphs: ['Bạn có thể xem, chỉnh sửa thông tin cá nhân tại mục Tài khoản và tự thêm, xoá hoặc chọn tài khoản ngân hàng mặc định nhận hoàn tiền bất kỳ lúc nào mà không cần giao dịch xác minh 2.000 đ.', 'Đối với các dữ liệu gắn với chứng từ thanh toán, biên bản trả nút hoặc nhật ký hợp đồng đã phát sinh, hệ thống lưu giữ để phục vụ đối soát và nghĩa vụ hoàn tiền.'] },
      { id: 'privacy-support', title: '06. Yêu cầu hỗ trợ về bảo mật', paragraphs: ['Khi cần kiểm tra hoặc điều chỉnh dữ liệu liên quan đến tài khoản và giao dịch, hãy liên hệ qua kênh chính thức của cửa hàng phụ trách hoặc đơn vị vận hành nền tảng kèm mã đơn/hợp đồng.', 'Chỉ gửi ảnh chụp hoặc bằng chứng đã che thông tin nhạy cảm; không gửi mật khẩu, mã OTP hay thông tin thẻ.'] },
    ], action: { to: '/policies/terms', label: 'Xem điều khoản sử dụng' },
    support: { title: 'Kiểm tra thông tin của bạn', description: 'Mở hồ sơ tài khoản để xem các thông tin và thao tác cập nhật đang được hỗ trợ.', to: '/profile', label: 'Mở hồ sơ tài khoản' },
  },
  {
    path: '/policies/payments', category: 'Chính sách', title: 'Thanh toán & hoàn tiền',
    description: 'Quy định thanh toán đơn hàng, thu tiền cọc thuê nút (200.000 đ/nút), hoàn tiền về tài khoản nguồn PayOS và quyết toán trả nút.',
    notice: 'Không cần chuyển khoản 2.000 đ để xác minh tài khoản ngân hàng nhận hoàn tiền. Với đơn thanh toán qua PayOS, hệ thống hỗ trợ hoàn tiền trực tiếp về tài khoản nguồn đã thanh toán hoặc tài khoản ngân hàng mặc định bạn đã lưu.',
    sections: [
      {
        id: 'methods', title: '01. Phương thức thanh toán đơn hàng & tiền cọc nút',
        paragraphs: ['Đơn mua sắm hỗ trợ COD và PayOS. Riêng hợp đồng thuê nút chỉ thu tiền cọc theo số lượng nút (200.000 đ/nút, phí thuê hằng tháng 0 đ) qua tiền mặt tại quầy cửa hàng hoặc QR PayOS.'],
        methods: [
          { title: 'Tiền mặt khi nhận hàng · COD / Tại cửa hàng', description: 'Thanh toán COD khi nhận đơn hàng giao tận nơi, hoặc đóng tiền cọc trực tiếp tại quầy khi làm hợp đồng thuê nút tại cửa hàng.', note: 'Cửa hàng xác nhận thu tiền cọc tại quầy và cấn trừ qua ví cửa hàng trước khi gắn nút kích hoạt.' },
          { title: 'Thanh toán trực tuyến · PayOS', description: 'Thanh toán chuyển khoản qua mã QR hoặc liên kết PayOS được tạo cho đơn hàng hoặc hợp đồng thuê nút.', note: 'Hệ thống tự động đối soát trạng thái PAID và lưu thông tin tài khoản nguồn để phục vụ hoàn trả nếu phát sinh.' },
        ],
      },
      { id: 'confirmation', title: '02. Xác nhận giao dịch và đối soát PayOS', paragraphs: ['Đơn hàng hoặc hợp đồng chỉ được xem là đã thanh toán khi hệ thống ghi nhận trạng thái PAID từ cổng PayOS hoặc xác nhận thu cọc tại cửa hàng.', 'Nếu PayOS đã trừ tiền nhưng giao diện chưa kịp cập nhật, hệ thống sẽ tự đối soát khi kiểm tra lại trạng thái; vui lòng giữ mã đơn/hợp đồng và không thanh toán lặp lại.'] },
      { id: 'eligibility', title: '03. Các trường hợp được hoàn tiền & hoàn cọc', paragraphs: ['Đơn mua hàng đã thanh toán qua PayOS nhưng bị huỷ hợp lệ hoặc bị cửa hàng từ chối sẽ được chuyển sang quy trình hoàn tiền do chủ cửa hàng xử lý và hệ thống chi trả.', 'Hợp đồng thuê nút huỷ trước khi bàn giao thiết bị được hoàn 100% tiền cọc (chủ/quản lý cửa hàng có thể thực hiện lệnh hoàn cọc trực tiếp tại cửa hàng hoặc qua PayOS).', 'Hợp đồng đã bàn giao nút khi yêu cầu trả thiết bị hoặc huỷ hợp đồng đang hoạt động sẽ đi qua bước kiểm tra phân loại A/B/C/D: phần tiền cọc sau khi trừ khấu trừ hư hỏng (nếu có theo biên bản) sẽ được hoàn lại cho khách (qua chuyển khoản PayOS hoặc quyết toán tiền mặt trực tiếp).'] },
      { id: 'request', title: '04. Theo dõi và thực hiện yêu cầu hoàn tiền', paragraphs: ['Bạn có thể theo dõi trạng thái hoàn tiền trực tiếp trên chi tiết đơn hàng hoặc chi tiết hợp đồng thuê nút mà không cần mở yêu cầu thủ công ngoài hệ thống.'], steps: ['Với đơn hàng huỷ/từ chối hoặc hợp đồng huỷ trước bàn giao, kiểm tra trạng thái hoàn tại mục Đơn hàng hoặc Thuê nút của tôi.', 'Với nút đang sử dụng muốn trả lại, gửi yêu cầu trả nút ngay trên trang Chi tiết thiết bị hoặc Thuê nút của tôi.', 'Đem/gửi nút về cửa hàng để nhân viên kiểm tra tình trạng A/B/C/D và xác nhận số tiền cọc được hoàn.', 'Đối chiếu trạng thái chi trả hoàn tất (REFUNDED) trên giao dịch tương ứng.'] },
      { id: 'refund-method', title: '05. Kênh nhận tiền hoàn và tài khoản ngân hàng', paragraphs: ['Khách hàng không còn bắt buộc phải chuyển khoản xác minh 2.000 đ mới được nhận tiền hoàn. Hệ thống hỗ trợ chi trả hoàn tiền trực tiếp về tài khoản nguồn PayOS đã ghi nhận lúc thanh toán, hoặc về tài khoản ngân hàng mặc định mà bạn đã lưu trong mục Tài khoản nhận hoàn tiền.', 'Đối với giao dịch thu cọc tiền mặt tại cửa hàng, việc hoàn cọc có thể được cửa hàng quyết toán trực tiếp hoặc qua kênh chi trả được hệ thống ghi nhận.'] },
      { id: 'pending', title: '06. Khi giao dịch đang chờ xử lý', paragraphs: ['Trạng thái đang chờ chi trả (PENDING_PAYOUT / REFUND_PENDING) có nghĩa lệnh hoàn đã được duyệt và đang chờ cổng chi trả hoàn tất chuyển khoản. Hãy kiểm tra lại trạng thái trên hệ thống hoặc liên hệ cửa hàng kèm mã đơn/hợp đồng nếu cần đối chiếu.', 'Không cung cấp mật khẩu, mã OTP hay thông tin đăng nhập ngân hàng cho bất kỳ ai trong quá trình kiểm tra hoàn tiền.'] },
    ], action: { to: '/help/rentals', label: 'Tìm hiểu hợp đồng thuê' },
    support: { title: 'Kiểm tra đơn hàng đang có vấn đề?', description: 'Mở lịch sử để đối chiếu mã đơn và trạng thái thanh toán trước khi trao đổi với cửa hàng. Đường dẫn này yêu cầu tài khoản khách hàng.', to: '/customer/orders', label: 'Mở Đơn hàng của tôi' },
    related: {
      id: 'rental', title: 'Bạn đang tìm thông tin về thiết bị?',
      description: 'Tiền cọc thiết bị, quy trình trả nút và gói dịch vụ cửa hàng được giải thích riêng trong phần hợp đồng.',
      links: [{ to: '/help/rentals', label: 'Tìm hiểu hợp đồng thuê' }, { id: 'verification', to: '/help/rentals#verification', label: 'Tài khoản nhận hoàn tiền' }],
    },
  },
  {
    path: '/policies/warranty', category: 'Chính sách', title: 'Bảo hành thiết bị',
    description: 'Chính sách theo dõi sức khoẻ nút bấm, xử lý lỗi phần cứng và phân biệt với quy trình kiểm tra trả nút A/B/C/D.',
    notice: 'Bảo hành đổi/sửa thiết bị lỗi kỹ thuật và quy trình thu hồi trả nút hoàn cọc (chấm điểm A/B/C/D) là hai nghiệp vụ riêng biệt. Hệ thống không áp dụng cập nhật firmware OTA từ xa.',
    sections: [
      { id: 'coverage', title: '01. Phạm vi áp dụng', paragraphs: ['Chính sách này áp dụng cho các nút bấm vật lý Smart Order Button đã được cửa hàng bàn giao và kích hoạt gắn với hợp đồng thuê hợp lệ trên hệ thống.', 'Vấn đề liên quan đến chất lượng hàng hoá đặt mua qua nút được xử lý theo đơn hàng và chính sách của cửa hàng cung cấp sản phẩm đó.'] },
      { id: 'conditions', title: '02. Theo dõi sức khoẻ thiết bị & điều kiện hỗ trợ', paragraphs: ['Khách hàng và quản trị có thể theo dõi tình trạng kết nối/sức khoẻ của thiết bị trực tiếp trên tài khoản. Khi thiết bị phát sinh sự cố phần cứng trong thời gian sử dụng bình thường, hãy chuẩn bị mã thiết bị, mã hợp đồng và chứng từ bàn giao để cửa hàng phụ trách kiểm tra.', 'Quyền lợi sửa chữa hoặc đổi thiết bị phụ thuộc vào tình trạng thực tế của nút bấm và nguyên nhân lỗi được xác nhận khi kiểm tra.'] },
      { id: 'exclusions', title: '03. Các trường hợp không thuộc phạm vi đổi/bảo hành miễn phí', paragraphs: ['Thiết bị bị vào nước, rơi vỡ, cháy nổ do nguồn điện không phù hợp, mất linh kiện hoặc có dấu hiệu tự ý tháo mở/can thiệp phần cứng ngoài hướng dẫn bàn giao sẽ không thuộc diện đổi miễn phí.', 'Khi phát sinh các dấu hiệu hư hỏng vật lý nêu trên, nếu khách thực hiện trả nút để kết thúc hợp đồng, thiết bị sẽ được đánh giá mức độ hư hỏng khi nghiệm thu.'] },
      { id: 'request', title: '04. Chuẩn bị thông tin báo lỗi thiết bị', paragraphs: ['Trước khi mang thiết bị đến cửa hàng bàn giao, vui lòng kiểm tra nhanh các yếu tố kết nối cơ bản và ghi nhận thông tin sau:'], steps: ['Kiểm tra nguồn điện/pin, khoảng cách đến Wi-Fi và thông tin sản phẩm đã gắn trên nút.', 'Ghi lại mã thiết bị, mã hợp đồng và trạng thái đèn/thông báo lỗi trên trang Chi tiết thiết bị.', 'Không tự ý cạy mở vỏ hoặc sửa mạch điện tử bên trong nút.', 'Liên hệ cửa hàng bàn giao thiết bị để được kiểm tra và hướng dẫn xử lý.'] },
      { id: 'diagnosis', title: '05. Kiểm tra lỗi và phân loại trả nút A / B / C / D', paragraphs: ['Cần phân biệt lỗi kết nối mạng/hết hàng với hỏng phần cứng. Nếu khách kết thúc sử dụng hoặc huỷ hợp đồng đang hoạt động để trả lại nút, cửa hàng sẽ tiếp nhận thiết bị ở hàng đợi trả nút và kiểm tra theo 4 mức phân loại A / B / C / D (từ nguyên vẹn đến hư hỏng/thiếu bộ phận).', 'Kết quả phân loại A/B/C/D là căn cứ xác định mức khấu trừ (nếu có hư hỏng) trước khi hoàn phần tiền cọc còn lại cho khách hàng.'] },
      { id: 'deposit', title: '06. Tách biệt bảo hành và hoàn cọc thuê nút', paragraphs: ['Việc tiếp nhận bảo hành/đổi nút lỗi để tiếp tục sử dụng không làm phát sinh hoàn cọc. Ngược lại, khi khách gửi yêu cầu trả nút trực tiếp từ trang Chi tiết thiết bị để chấm dứt hợp đồng, khoản hoàn cọc sẽ được xử lý sau khi cửa hàng hoàn tất kiểm tra thu hồi thiết bị.'], links: [{ to: '/help/rentals', label: 'Xem thông tin trả nút và tiền cọc' }, { to: '/policies/payments', label: 'Thanh toán và hoàn tiền' }] },
    ], action: { to: '/help/device-setup', label: 'Xem hướng dẫn kết nối' },
    support: { title: 'Kiểm tra thiết bị trước khi báo lỗi', description: 'Mở Nút của tôi để đối chiếu thiết bị và tình trạng kết nối. Đường dẫn này yêu cầu tài khoản khách hàng.', to: '/customer/home', label: 'Mở Nút của tôi' },
  },
];
