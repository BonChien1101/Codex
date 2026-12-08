# Noti

Noti giúp người dùng tìm ưu đãi và tích điểm từ các lượt mua được sàn đối soát.

## Language

### Đối soát đơn và Ví điểm

**Dòng đơn**

Một mục hàng do sàn định danh trong một đơn, có trạng thái đối soát và số điểm riêng.

**Phiên bản nguồn**

Số thứ tự sàn gán cho trạng thái của một **Dòng đơn**, độc lập với thứ tự Noti nhận sự kiện.

**Bút toán bù trừ**

Khoản cộng hoặc trừ trong lịch sử Ví điểm để điều chỉnh số điểm của một **Dòng đơn** sau đối soát.

**Điểm cần bù**

Phần điểm phải thu hồi vượt số dư khả dụng tại thời điểm đối soát, được bù từ các lần tích điểm sau theo thể lệ.

### Điểm danh và Hạng thành viên

**Múi giờ chiến dịch**

Múi giờ IANA gắn trên thể lệ chiến dịch, dùng để xác định ngày điểm danh và ranh giới kỳ độc lập với đồng hồ thiết bị.

**Kỳ điểm danh**

Chu kỳ tuần từ Thứ Hai đến Chủ Nhật theo **Múi giờ chiến dịch** (`YYYY-Www`), gồm 7 mốc ngày nhận thưởng được đặt lại khi sang kỳ mới.

**Điểm xét hạng**

Tổng điểm khả dụng tích lũy từ đơn hàng đã đối soát, bù điểm đơn khiếu nại và điểm danh (không bị trừ khi đổi quà), dùng để xếp **Hạng thành viên**.

**Hạng thành viên**

Mức quyền lợi của tài khoản tại thời điểm xét theo ngưỡng **Điểm xét hạng** trong thể lệ đang áp dụng, quyết định phần điểm cộng thêm khi điểm danh.

### Nhiệm vụ hằng ngày

**Nhiệm vụ hằng ngày**

Yêu cầu hoạt động trong ngày theo **Múi giờ chiến dịch** (như xem đủ số deal còn hạn hoặc có đơn mua được đối soát duyệt đạt ngưỡng điểm quy định) để nhận một khoản điểm khả dụng cố định theo phiên bản thể lệ.

**Lượt tham gia nhiệm vụ**

Bản ghi tiến độ của một tài khoản đối với một **Nhiệm vụ hằng ngày** trong một ngày chiến dịch, khóa theo phiên bản thể lệ lúc bắt đầu, chuyển sang hoàn thành khi đủ mục tiêu đúng hạn hoặc hết hạn khi qua thời điểm kết thúc mà chưa đạt.

**Sự kiện đủ chuẩn**

Lượt xem deal còn hạn hoặc đơn mua đã được sàn đối soát duyệt đạt điều kiện của **Lượt tham gia nhiệm vụ**, được định danh duy nhất trong lượt tham gia để chống cộng trùng tiến độ và điểm thưởng.

### Nhiệm vụ cộng đồng

**Nhiệm vụ cộng đồng**

Yêu cầu đóng góp hoặc xác minh thông tin ưu đãi có thời hạn (do chiến dịch phát hành hoặc thành viên tạo theo thể lệ đang áp dụng), quy định mô tả, điều kiện minh chứng ảnh/video, số suất nhận tối đa và mức điểm khả dụng thưởng cho mỗi lượt hoàn thành đạt chuẩn.

**Lượt nhận nhiệm vụ cộng đồng**

Hồ sơ thực hiện một **Nhiệm vụ cộng đồng** của một tài khoản, khóa mức thưởng và phiên bản thể lệ lúc nhận, đi qua các trạng thái nộp minh chứng, cần bổ sung, hết hạn hoặc kết luận duyệt, và tạo đúng một bút toán điểm thưởng khi được duyệt đạt.

**Minh chứng nhiệm vụ**

Tệp ảnh hoặc video riêng tư (JPG, PNG hoặc MP4) do người nhận nộp ban đầu hoặc bổ sung cho **Lượt nhận nhiệm vụ cộng đồng**, chỉ người nộp và nhân sự hỗ trợ được phép xem hoặc tải về.

### Giới thiệu bạn bè

**Mã giới thiệu**

Mã định danh duy nhất gắn với tài khoản người giới thiệu trong chiến dịch **Giới thiệu bạn bè** (do thành viên tạo tự động hoặc tùy chỉnh theo định dạng hợp lệ của thể lệ), dùng để ghi nhận liên kết giới thiệu trong thời hạn chiến dịch.

**Lượt giới thiệu**

Bản ghi liên kết giữa người giới thiệu và người được giới thiệu khi nhập **Mã giới thiệu** hợp lệ, khóa phiên bản thể lệ, ngưỡng đơn đủ chuẩn, thời hạn hoàn thành và mức thưởng của từng bên tại thời điểm ghi nhận, chuyển sang hoàn thành khi đủ mục tiêu đúng hạn hoặc hết hạn khi quá thời hạn mà chưa đạt.

**Phần thưởng giới thiệu**

Khoản điểm khả dụng cộng vào Ví điểm cho đúng bên đủ điều kiện (người giới thiệu, người được giới thiệu hoặc cả hai theo phiên bản thể lệ đã khóa của **Lượt giới thiệu**), được ghi đúng một lần cho mỗi bên khi **Lượt giới thiệu** hoàn thành.

### Chia sẻ deal có thưởng và Bảng vàng

**Chiến dịch chia sẻ deal**

Đợt chương trình thưởng chia sẻ ưu đãi có trạng thái bật hoặc tắt, gắn **Múi giờ chiến dịch**, phiên bản thể lệ, ngưỡng điểm đơn đối soát duyệt tối thiểu, thời hạn ghi nhận đơn sau khi mở liên kết và mức điểm khả dụng thưởng cho người chia sẻ trên mỗi đơn đủ điều kiện.

**Liên kết chia sẻ deal**

Mã và đường dẫn chia sẻ gắn duy nhất một tài khoản người chia sẻ với một deal trong một **Chiến dịch chia sẻ deal**, dùng để ghi nhận **Lượt mở liên kết chia sẻ** tách biệt khỏi đơn mua hàng.

**Lượt mở liên kết chia sẻ**

Sự kiện người nhận khác người chia sẻ mở **Liên kết chia sẻ deal** khi **Chiến dịch chia sẻ deal** đang bật và deal còn hạn, khóa phiên bản thể lệ cùng thời hạn ghi nhận đơn nhưng chưa tự tạo điểm thưởng hay tính là đơn hợp lệ.

**Đơn chia sẻ đủ điều kiện**

Đơn mua phát sinh từ lượt nhấp gắn với **Lượt mở liên kết chia sẻ**, được sàn đối soát duyệt đạt ngưỡng điểm của phiên bản thể lệ đã khóa trong thời hạn ghi nhận; mỗi đơn chỉ được tính thưởng đúng một lần và tự động thu hồi thưởng cùng thành tích nếu đối soát chuyển sang hoàn hàng dưới ngưỡng.

**Bảng vàng**

Bảng xếp hạng người chia sẻ theo từng **Chiến dịch chia sẻ deal**, tổng hợp trực tiếp từ số **Đơn chia sẻ đủ điều kiện**, điểm thưởng thực nhận sau đối soát, tiến độ đơn đang chờ đối soát và số **Lượt mở liên kết chia sẻ**.

### Sự kiện có thưởng và Mini-game

**Sự kiện có thưởng**

Chiến dịch mini-game định kỳ (như Vòng quay hoặc Lắc hộp quà) gắn **Múi giờ chiến dịch**, lịch mở kỳ tham gia và trạng thái duyệt thể lệ; chỉ cho phép tham gia khi đang trong kỳ mở với **Thể lệ mẫu được duyệt**, còn chương trình **Túi Thần Tài** giữ trạng thái chờ đối chiếu cơ chế trước khi kích hoạt thể lệ thật.

**Thể lệ mẫu được duyệt**

Phiên bản thể lệ dùng cho bản chơi thử của **Sự kiện có thưởng**, quy định số lượt chơi tối đa trong mỗi ngày theo **Múi giờ chiến dịch** và danh mục mức thưởng điểm khả dụng phát hành qua bộ kết quả mô phỏng tái lập được.

**Lượt chơi sự kiện**

Một lần tham gia hợp lệ của tài khoản trong kỳ đang mở của **Sự kiện có thưởng**, định danh theo khóa yêu cầu (`requestId`) và thứ tự lượt trong ngày để tái lập phản hồi phát lại, chặn chơi vượt số lượt và không ghi trùng điểm thưởng.

**Phần thưởng sự kiện**

Kết quả nhận được của một **Lượt chơi sự kiện** theo phiên bản **Thể lệ mẫu được duyệt** đã khóa (mức điểm khả dụng trúng thưởng hoặc kết quả không trúng điểm), được lưu trong lịch sử sự kiện và tạo tối đa đúng một bút toán cộng điểm khả dụng trong Ví điểm khi có điểm thưởng.

### Biên tập và Lên lịch deal

**Biên tập viên**

Vai trò quản trị được phân quyền đăng mới, lên lịch mở, cập nhật nội dung, ẩn hoặc hiện lại ưu đãi trên trang quản trị biên tập deal, tách biệt với tài khoản thành viên thường và vai trò hỗ trợ.

**Lịch mở ưu đãi**

Khoảng thời gian hiệu lực của một ưu đãi từ thời điểm mở hiển thị (`startsAt`) đến thời điểm hết hạn (`expiresAt`), kèm tùy chọn thời điểm tự động ẩn (`hideAt`), được nhập và đối chiếu theo giờ local nhưng chuẩn hóa lưu trữ UTC.

**Trạng thái hiển thị ưu đãi**

Tình trạng công khai của ưu đãi tại thời điểm tham chiếu gồm **Đã lên lịch** (chưa tới thời điểm mở và không bị ẩn nên chưa xuất hiện công khai), **Đang mở** (đã tới thời điểm mở, còn hạn và không bị ẩn), **Đã hết hạn** (đã qua thời hạn nhưng không bị ẩn) và **Đã ẩn** (bị **Biên tập viên** ẩn thủ công hoặc đã qua thời điểm tự động ẩn nên bị gỡ khỏi Trang chủ, Deal Feed và liên kết chi tiết).

**Nhật ký biên tập deal**

Bản ghi bất biến lưu người thao tác, vai trò, thời điểm, hành động (`created`, `scheduled`, `updated`, `hidden`, `unhidden`), các trường thay đổi, lý do ghi chú và ảnh chụp nội dung sau mỗi thao tác biên tập ưu đãi.

### Quản trị đối soát đơn và xử lý khiếu nại

**Nhân sự hỗ trợ**

Vai trò vận hành (`support`) được cấp quyền tra cứu **Dòng đơn**, đọc **Sự kiện đối soát đối tác**, xem minh chứng riêng tư, phản hồi hoặc kết luận **Hồ sơ khiếu nại** và truy vết lịch sử quyết định trên trang quản trị, tách biệt với tài khoản thành viên thường (`customer`) và **Biên tập viên** (`editor`).

**Sự kiện đối soát đối tác**

Bản ghi thông điệp trạng thái đối soát từ sàn hoặc bộ mô phỏng local (`approved`, `rejected`, `returned`) gắn khóa sự kiện (`sourceEventId`) và **Phiên bản nguồn** (`sourceVersion`) của một **Dòng đơn**, dùng để đối chiếu thứ tự cập nhật và chống cộng hoặc trừ trùng điểm.

**Hồ sơ khiếu nại**

Yêu cầu tra soát đơn mua (đã khớp hoặc chưa khớp lượt nhấp) hoặc quà đã đổi kèm tệp minh chứng riêng tư của chủ hồ sơ, đi qua các mốc tiếp nhận, kiểm tra, yêu cầu hoặc nhận minh chứng bổ sung và kết luận duyệt hoặc từ chối.

**Nhật ký đối soát và xử lý khiếu nại**

Bản ghi bất biến lưu **Nhân sự hỗ trợ** thao tác, thời điểm, khóa yêu cầu chống xử lý trùng, đối tượng (**Dòng đơn** hoặc **Hồ sơ khiếu nại**), chủ hồ sơ, hành động và kết luận, ghi chú phản hồi, **Bút toán bù trừ** liên quan và ảnh chụp trạng thái tại thời điểm quyết định.

### Quản trị quà và tồn kho

**Nhân sự vận hành**

Vai trò quản trị (`operator`) được phân quyền tạo mới, cập nhật thông tin, điều chỉnh tồn kho, tạm ẩn hoặc mở lại quà trên kho quà, đối chiếu với Cửa hàng đổi quà local, xuất bản **Phiên bản thể lệ chiến dịch**, cập nhật **Cấu hình gửi thông báo** và xác minh gửi push qua `MockPushProvider`, tách biệt với tài khoản thành viên thường (`customer`), **Biên tập viên** (`editor`) và **Nhân sự hỗ trợ** (`support`).

**Hàng đang giữ**

Số suất quà đang bị khóa tạm thời bởi các **Đơn đổi quà** ở trạng thái chờ xử lý (`pending`) hoặc chưa rõ kết quả đối tác (`unknown`), không được tính vào **Tồn có thể đổi** và chỉ trả lại **Tồn có thể đổi** khi nhà cung cấp xác nhận thất bại cuối (`failed`).

**Tồn có thể đổi**

Số suất quà mở cho lượt đổi mới trên Cửa hàng đổi quà local (`availableStock`), bằng tổng tồn kho chưa cấp (`totalStock`) trừ đi **Hàng đang giữ** (`reservedStock`).

**Đơn đổi quà**

Yêu cầu đổi điểm lấy quà đã được thành viên xác nhận, khóa cố định tên quà, **Điểm chốt** (`pointsCost`), **Điều kiện chốt** (`terms`), loại quà và hạn dùng tại thời điểm xác nhận để các lần thay đổi thông tin hoặc mức điểm về sau trong kho quà không làm lệch điểm giữ, điểm trừ hay điều kiện của đơn đã tạo.

**Nhật ký kho quà**

Bản ghi bất biến lưu **Nhân sự vận hành** thao tác, thời điểm, hành động (`created`, `updated`, `stock_adjusted`, `hidden`, `unhidden`), các trường thay đổi, biến động tổng tồn kho — **Hàng đang giữ** — **Tồn có thể đổi**, mức điểm đổi, lý do ghi chú và ảnh chụp thông tin quà sau mỗi thao tác.

### Quản trị thể lệ và cấu hình thông báo

**Phiên bản thể lệ chiến dịch**

Bản ghi cấu hình bất biến theo số thứ tự phiên bản (`v1`, `v2`, …) của từng chương trình vận hành (**Điểm danh và Hạng thành viên**, **Nhiệm vụ hằng ngày**, **Nhiệm vụ cộng đồng**, **Giới thiệu bạn bè**, **Chiến dịch chia sẻ deal** và **Sự kiện có thưởng**); khi **Nhân sự vận hành** xuất bản phiên bản mới, mọi lượt đã bắt đầu trước đó (**Lượt tham gia nhiệm vụ**, **Lượt nhận nhiệm vụ cộng đồng**, **Lượt giới thiệu**, **Lượt mở liên kết chia sẻ**, **Lượt chơi sự kiện** và mốc điểm danh đã nhận) giữ nguyên phiên bản thể lệ đã khóa, còn lượt bắt đầu mới áp dụng phiên bản vừa xuất bản.

**Cấu hình gửi thông báo**

Chính sách điều phối gửi thông báo Deal Feed trên máy chủ do **Nhân sự vận hành** quản lý theo phiên bản (`configVersion`), gồm công tắc phát thông báo toàn cục (`dispatchEnabled`), chính sách lọc mức gửi (`deliveryPolicy`: `respect_member_level` tôn trọng mức cảnh báo từng thành viên hoặc `priority_only` chỉ phát deal nổi bật), danh sách danh mục được phép phát thông báo (`allowedCategoryIds`) và tiền tố tiêu đề tùy chọn (`titlePrefix`), được `MockPushProvider` áp dụng trực tiếp khi phát sự kiện thông báo local.

**Sự kiện kiểm tra thông báo**

Lần phát thử hoặc phát lại sự kiện thông báo qua `MockPushProvider` gắn khóa sự kiện (`eventId`), phiên bản **Cấu hình gửi thông báo** tại thời điểm phát, lý do chặn nếu bị chính sách vận hành chặn (`dispatch_disabled`, `non_priority_filtered`, `category_filtered`) và kết quả đối chiếu từng tài khoản thành viên nhận hoặc bỏ qua trên hộp thông báo local.

**Nhật ký cấu hình thể lệ và thông báo**

Bản ghi bất biến lưu **Nhân sự vận hành** thao tác, thời điểm, phạm vi (`rule` hoặc `notification`), đối tượng chương trình hoặc kênh push, hành động (`rule_published`, `notification_config_updated`, `push_test_dispatched`), phiên bản trước / sau, các trường thay đổi, lý do ghi chú và ảnh chụp cấu hình hoặc kết quả xác minh qua `MockPushProvider`.

### Trợ lý hỏi đáp và Trung tâm trợ giúp

**Trợ lý mua sắm**

Công cụ hỏi đáp ngôn ngữ tự nhiên chạy qua `MockAiProvider` local không cần tài khoản hay API key đối tác, tra cứu danh mục ưu đãi công khai và kho **Bài hướng dẫn trợ giúp** để trả lời có **Nguồn trích dẫn trợ lý**, đính kèm thẻ ưu đãi mở được và điều hướng tới đúng màn chức năng.

**Bài hướng dẫn trợ giúp**

Tài liệu chính thức trong Trung tâm trợ giúp mô tả từng quy trình sử dụng Noti (tìm ưu đãi và thông báo, dán link tích điểm, đổi quà, khiếu nại đơn, điểm danh — nhiệm vụ, so sánh giá), gắn mã định danh cố định, các bước thao tác và đường dẫn màn hình đích.

**Nguồn trích dẫn trợ lý**

Liên kết tham chiếu đính kèm trên mỗi câu trả lời của **Trợ lý mua sắm** trỏ tới **Bài hướng dẫn trợ giúp** (`/assistant/guides/:id`) hoặc ưu đãi công khai (`/offers/:id`) đã dùng để tổng hợp câu trả lời, cho phép người dùng mở kiểm chứng trực tiếp.

**Bộ câu hỏi kiểm chứng trợ lý**

Tập truy vấn mẫu tái lập được (gồm hỏi ưu đãi còn hạn, hỏi ưu đãi đã hết hạn, hỏi cách sử dụng và ca thiếu dữ liệu hoặc ngoài phạm vi) luôn cho cùng kết quả phân loại, nội dung trả lời, **Nguồn trích dẫn trợ lý**, thẻ ưu đãi và lối tắt điều hướng khi chạy lại trên cùng dữ liệu.

**Đề xuất hành động trợ lý**

Bản xem trước thao tác đặt **Lịch nhắc giờ sale** do **Trợ lý mua sắm** tạo khi người dùng yêu cầu hẹn giờ hoặc nhắc săn sale cho một ưu đãi còn hạn, hiển thị rõ tên ưu đãi, sàn, thời điểm nhắc dự kiến, múi giờ và thời hạn **Phiên xác nhận hành động**, chưa phát sinh bất kỳ thay đổi nào cho tới khi người dùng chủ động xác nhận.

**Phiên xác nhận hành động**

Phiên chờ xác nhận có thời hạn (`expiresAt`) gắn mã đề xuất (`proposalId`) và phạm vi tài khoản khởi tạo; nếu người dùng bấm hủy hoặc phiên quá hạn thì kết thúc mà không lưu thay đổi, còn khi thực thi xác nhận sẽ kiểm tra lại phiên đăng nhập, quyền sở hữu tài khoản, vai trò thành viên và hiệu lực ưu đãi, gọi cùng luồng lưu **Lịch nhắc giờ sale** như giao diện **Đồng hồ săn sale**, trả kết quả thực tế và chống tạo lịch trùng khi gửi lại xác nhận.

**Lịch nhắc giờ sale**

Bản ghi hẹn giờ nhắc mở xem một deal còn hạn tại thời điểm UTC xác định (`triggerAt`) kèm múi giờ hiển thị (`timeZone`) và trạng thái thực thi (`scheduled`, `delivered`, `cancelled`), dùng chung giữa giao diện **Đồng hồ săn sale** và hành động đã xác nhận từ **Trợ lý mua sắm**.
