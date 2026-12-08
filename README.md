# Noti

## Kiểm tra Trợ lý đề xuất hành động có xác nhận

Chạy `docker compose up --build --wait` ở thư mục gốc để khởi động API, migration và dữ liệu mẫu. Mở Flutter web từ `apps/mobile` tại `http://127.0.0.1:8080` trong Chrome (bật `--dart-define=NOTI_MOCK_SALE_CLOCK=true` để thử nhanh tiến đồng hồ **`+1 phút`** ngay trên **Đồng hồ săn sale**). Luồng dùng `MockAiProvider` local tái lập được và không cần API key đối tác.

```powershell
cd apps/mobile
flutter run -d web-server --web-hostname=127.0.0.1 --web-port=8080 --no-web-resources-cdn --dart-define=NOTI_MOCK_SALE_CLOCK=true
```

1. Kiểm tra **xem trước đề xuất chưa lưu thay đổi, bấm hủy hoặc hết phiên xác nhận đều không phát sinh lịch nhắc**:
   - Trên `http://127.0.0.1:8080`, mở **Trợ lý & Trợ giúp**, bấm **Đăng nhập thử → Tài khoản A** ngay trong khung tài khoản đầu màn.
   - Tại mục **Đề xuất nhắc giờ sale có xác nhận**, chạm **`Nhắc tôi săn sale Bình giữ nhiệt lúc 12:00`**:
     - Trợ lý hiện thẻ **Xem trước đề xuất nhắc giờ sale** ở trạng thái **`Chờ xác nhận · Chưa lưu thay đổi`**, nêu rõ ưu đãi (**Bình giữ nhiệt · Shopee · 159.000 ₫**), thời điểm nhắc dự kiến, cơ sở thời gian và hạn phiên xác nhận 5 phút.
     - Chạm lối tắt **Mở Đồng hồ săn sale** để đối chiếu: màn hình vẫn hiện **`Chưa có lịch nhắc sắp tới.`** (bước xem trước chưa lưu bất kỳ thay đổi nào), sau đó quay lại **Trợ lý & Trợ giúp**.
   - Bấm **Hủy đề xuất**: thẻ chuyển sang **`Đã hủy đề xuất · Không lưu thay đổi`** và **Đồng hồ săn sale** vẫn giữ `0` lịch nhắc.
   - Nhập hoặc chạm **`Đặt lịch nhắc giờ sale Tai nghe Bluetooth lúc 20:00`**, sau đó bấm **Mô phỏng hết phiên xác nhận**: thẻ chuyển sang **`Hết phiên xác nhận · Không lưu thay đổi`**. Bấm tiếp **Thử gửi xác nhận sau khi hết hạn** để xác nhận máy chủ từ chối (`409` — **`Phiên xác nhận đã hết hạn. Không có lịch nhắc nào được lưu.`**) và không phát sinh lịch nhắc.
2. Kiểm tra **kiểm tra lại quyền và phạm vi tài khoản tại thời điểm thực thi**:
   - Đang ở **Tài khoản A**, chạm gợi ý **`Nhắc giờ sale Bình giữ nhiệt sau 30 giây`** để tạo phiên chờ xác nhận gắn với **Tài khoản A**.
   - Bấm **Đăng xuất** ngay trên khung tài khoản rồi thử bấm **Xác nhận đặt lịch nhắc**: giao diện chặn thực thi với thông báo **`Hãy đăng nhập tài khoản thành viên trước khi xác nhận đặt lịch nhắc.`** (và nếu gọi thẳng API không token hoặc token đã đăng xuất sẽ bị chặn `401`).
   - Bấm **Đăng nhập thử → Tài khoản B** rồi bấm **Xác nhận đặt lịch nhắc** trên đề xuất của **Tài khoản A**: máy chủ kiểm tra lại quyền sở hữu phiên xác nhận và từ chối (`403` — **`Phiên xác nhận này thuộc tài khoản khác, không thể thực thi.`**), giữ nguyên `0` lịch nhắc trên cả hai tài khoản.
3. Kiểm tra **xác nhận dùng cùng luồng đặt lịch như giao diện Đồng hồ săn sale, trả kết quả thực và gửi lại xác nhận không tạo lịch trùng**:
   - Bấm **Đăng xuất → Đăng nhập thử → Tài khoản A**, sau đó bấm **Xác nhận đặt lịch nhắc** trên đề xuất **`Nhắc giờ sale Bình giữ nhiệt sau 30 giây`**:
     - Thẻ chuyển sang **`Đã xác nhận · Đã lưu lịch nhắc`**, hiện **`Kết quả thực thi: Đã lưu lịch nhắc giờ sale thành công.`**, **`Mã lịch nhắc`** thực tế từ máy chủ và giờ kích hoạt theo thiết bị.
   - Bấm **Gửi lại xác nhận** ngay trên thẻ kết quả: hệ thống báo **`Phát lại xác nhận: Giữ nguyên lịch nhắc đã lưu, không tạo lịch trùng.`** với đúng cùng **`Mã lịch nhắc`**.
   - Bấm **Mở Đồng hồ săn sale**: mục **Lịch nhắc** chỉ có duy nhất **1** dòng **Bình giữ nhiệt** đang đếm ngược (không bị nhân đôi). Bấm **`+1 phút`** để đồng hồ vượt qua mốc 30 giây: thông báo **`Thông báo lịch nhắc`** của **Bình giữ nhiệt** phát đúng một lần và chạm vào mở thẳng trang **Chi tiết ưu đãi** (`/offers/thermos`).

Để kiểm tra nhanh bằng PowerShell các ca **xem trước chưa lưu (`0` lịch)**, **hủy (`409` khi cố xác nhận lại)**, **hết hạn phiên theo đồng hồ (`409`, `0` lịch)**, **kiểm tra lại quyền khi thực thi (`401` đã đăng xuất / khách, `403` sai tài khoản hoặc vai trò quản trị)** và **xác nhận + gửi lại xác nhận không tạo lịch trùng trên cùng API `/account/sale-reminders`**, chạy khi API local đang chạy:

```powershell
$api = 'http://127.0.0.1:3000'
function New-DemoSession($credential) {
  $s = Invoke-RestMethod "$api/auth/session" -Method Post -ContentType 'application/json' -Body (@{ credential = $credential } | ConvertTo-Json)
  [pscustomobject]@{
    Token = $s.token
    Headers = @{ Authorization = "Bearer $($s.token)" }
  }
}
$memberA = New-DemoSession 'demo-a'
$memberB = New-DemoSession 'demo-b'
$operator = New-DemoSession 'demo-operator'

# Cố định đồng hồ tham chiếu tái lập được và dọn lịch nhắc cũ của Tài khoản A
Invoke-RestMethod "$api/admin/operations/mock-clock" -Headers $operator.Headers -Method Post -ContentType 'application/json' -Body '{"at":"2026-12-09T03:00:00Z"}' | Out-Null
foreach ($r in (Invoke-RestMethod "$api/account/sale-reminders" -Headers $memberA.Headers).reminders) {
  Invoke-RestMethod "$api/account/sale-reminders/$($r.id)" -Headers $memberA.Headers -Method Delete | Out-Null
}

# 1. Xem trước đề xuất -> chưa lưu lịch nhắc; hủy đề xuất -> vẫn 0 lịch nhắc
$pCancel = (Invoke-RestMethod "$api/assistant/ask" -Headers $memberA.Headers -Method Post -ContentType 'application/json' -Body (@{
  question = 'Nhắc tôi săn sale Bình giữ nhiệt lúc 12:00'
  timeZone = 'Asia/Ho_Chi_Minh'
} | ConvertTo-Json)).actionProposal
$countAfterPreview = @( (Invoke-RestMethod "$api/account/sale-reminders" -Headers $memberA.Headers).reminders ).Count
$cancelled = Invoke-RestMethod "$api/assistant/actions/$($pCancel.id)/cancel" -Headers $memberA.Headers -Method Post -ContentType 'application/json' -Body '{}'
$countAfterCancel = @( (Invoke-RestMethod "$api/account/sale-reminders" -Headers $memberA.Headers).reminders ).Count

# 2. Tạo đề xuất rồi tiến đồng hồ vượt quá hạn 5 phút -> xác nhận bị từ chối (409) và giữ nguyên 0 lịch nhắc
$pExpire = (Invoke-RestMethod "$api/assistant/ask" -Headers $memberA.Headers -Method Post -ContentType 'application/json' -Body (@{
  question = 'Đặt lịch nhắc giờ sale Tai nghe Bluetooth lúc 20:00'
  timeZone = 'Asia/Ho_Chi_Minh'
} | ConvertTo-Json)).actionProposal
Invoke-RestMethod "$api/admin/operations/mock-clock" -Headers $operator.Headers -Method Post -ContentType 'application/json' -Body '{"at":"2026-12-09T03:06:00Z"}' | Out-Null
$expiredCode = try { Invoke-WebRequest "$api/assistant/actions/$($pExpire.id)/confirm" -Headers $memberA.Headers -Method Post -ContentType 'application/json' -Body '{}' -UseBasicParsing } catch { [int]$_.Exception.Response.StatusCode }

# 3. Kiểm tra lại quyền tại thời điểm thực thi: sai tài khoản (403), vai trò vận hành (403) và phiên đã đăng xuất (401)
$pAuth = (Invoke-RestMethod "$api/assistant/ask" -Headers $memberA.Headers -Method Post -ContentType 'application/json' -Body (@{
  question = 'Nhắc tôi săn sale Bình giữ nhiệt lúc 12:00'
  timeZone = 'Asia/Ho_Chi_Minh'
} | ConvertTo-Json)).actionProposal
$wrongOwnerCode = try { Invoke-WebRequest "$api/assistant/actions/$($pAuth.id)/confirm" -Headers $memberB.Headers -Method Post -ContentType 'application/json' -Body '{}' -UseBasicParsing } catch { [int]$_.Exception.Response.StatusCode }
$guestPreview = (Invoke-RestMethod "$api/assistant/ask" -Method Post -ContentType 'application/json' -Body (@{
  question = 'Nhắc tôi săn sale Bình giữ nhiệt lúc 12:00'
} | ConvertTo-Json)).actionProposal
$operatorRoleCode = try { Invoke-WebRequest "$api/assistant/actions/$($guestPreview.id)/confirm" -Headers $operator.Headers -Method Post -ContentType 'application/json' -Body '{}' -UseBasicParsing } catch { [int]$_.Exception.Response.StatusCode }
Invoke-RestMethod "$api/auth/session" -Headers $memberA.Headers -Method Delete | Out-Null
$revokedSessionCode = try { Invoke-WebRequest "$api/assistant/actions/$($pAuth.id)/confirm" -Headers $memberA.Headers -Method Post -ContentType 'application/json' -Body '{}' -UseBasicParsing } catch { [int]$_.Exception.Response.StatusCode }

# 4. Đăng nhập lại Tài khoản A, xác nhận hợp lệ và gửi lại xác nhận -> trả kết quả thực, không tạo lịch trùng
$memberA = New-DemoSession 'demo-a'
$firstConfirm = Invoke-RestMethod "$api/assistant/actions/$($pAuth.id)/confirm" -Headers $memberA.Headers -Method Post -ContentType 'application/json' -Body '{}'
$replayConfirm = Invoke-RestMethod "$api/assistant/actions/$($pAuth.id)/confirm" -Headers $memberA.Headers -Method Post -ContentType 'application/json' -Body '{}'
$savedList = @( (Invoke-RestMethod "$api/account/sale-reminders" -Headers $memberA.Headers).reminders )

[pscustomobject]@{
  CountAfterPreview = $countAfterPreview
  CancelledStatus = $cancelled.proposal.status
  CountAfterCancel = $countAfterCancel
  ExpiredConfirmHttp = $expiredCode
  WrongAccountHttp = $wrongOwnerCode
  OperatorRoleHttp = $operatorRoleCode
  RevokedSessionHttp = $revokedSessionCode
  ConfirmedReminderId = $firstConfirm.reminder.id
  ReplayReplayed = $replayConfirm.replayed
  SameIdOnReplay = ($firstConfirm.reminder.id -eq $replayConfirm.reminder.id)
  TotalSavedReminders = $savedList.Count
}

# Dọn dữ liệu thử và khôi phục đồng hồ thực
foreach ($r in $savedList) {
  Invoke-RestMethod "$api/account/sale-reminders/$($r.id)" -Headers $memberA.Headers -Method Delete | Out-Null
}
Invoke-RestMethod "$api/admin/operations/mock-clock" -Headers $operator.Headers -Method Post -ContentType 'application/json' -Body '{"at":null}' | Out-Null
```

Chạy `npm run build` rồi `node --test services/api/assistant/assistant.test.cjs` khi API đang chạy để kiểm tra API, chạy `flutter test test/assistant_test.dart test/sale_reminders_test.dart` trong `apps/mobile` để kiểm tra widget & đồng bộ lịch nhắc, và dùng target `integration_test/assistant_action_test.dart` (kèm `--dart-define=NOTI_MOCK_SALE_CLOCK=true`) trong lệnh `flutter drive` ở mục **Smoke test tự động** để kiểm tra end-to-end trên Chrome.

## Kiểm tra Trợ lý hỏi đáp bằng Mock AI Provider

Chạy `docker compose up --build --wait` ở thư mục gốc để khởi động API, migration và dữ liệu mẫu. Mở Flutter web từ `apps/mobile` tại `http://127.0.0.1:8080` trong Chrome. Luồng dùng `MockAiProvider` local tái lập được, **không cần đăng nhập tài khoản** và **không cần API key của nhà cung cấp AI**.

```powershell
cd apps/mobile
flutter run -d web-server --web-hostname=127.0.0.1 --web-port=8080 --no-web-resources-cdn
```

1. Kiểm tra **mở Trợ lý với tư cách khách và chạy lại bộ câu hỏi mẫu cho kết quả xác định (kể cả ca thiếu dữ liệu)**:
   - Tại Trang chủ (`http://127.0.0.1:8080`), giữ nguyên trạng thái **Đang duyệt với tư cách khách** (chưa đăng nhập) rồi bấm lối tắt **Trợ lý & Trợ giúp**.
   - Kiểm tra thẻ đầu trang hiện **Trợ lý mua sắm · Mock AI local** và thông báo hoạt động không cần tài khoản hay API key.
   - Bấm **Kiểm chứng bộ câu hỏi mẫu**: màn hình chạy lặp 2 lượt trên bộ 6 câu hỏi mẫu (gồm hỏi deal còn hạn, hỏi theo sàn, hỏi cách tích điểm, cách đổi quà, deal đã hết hạn và ca thiếu dữ liệu) và báo **`Đã chạy lại 6 câu hỏi mẫu: Kết quả xác định (gồm 2 ca thiếu dữ liệu).`**.
2. Kiểm tra **hỏi về deal, mở thẻ ưu đãi hoặc nguồn trích dẫn và kiểm chứng tính xác định khi hỏi lại**:
   - Chạm gợi ý **`Có deal bình giữ nhiệt hoặc mã giảm giá Shopee nào còn hạn không?`** (hoặc nhập không dấu `binh giu nhiet shopee con han khong` rồi bấm **Gửi câu hỏi**):
     - Trợ lý trả lời danh sách ưu đãi Shopee còn hạn từ dữ liệu công khai, hiển thị mục **Thẻ ưu đãi mở được** gồm **Bình giữ nhiệt** (`159.000 ₫ · Còn hạn`) và **Giảm 20.000 ₫ đồ gia dụng** (`Mã NOTI20K · Còn hạn`), đồng thời không lộ deal ẩn hay deal chưa tới giờ mở.
     - Chạm vào thẻ **Bình giữ nhiệt** (hoặc mục **`Nguồn: Bình giữ nhiệt`**) để mở trực tiếp trang **Chi tiết ưu đãi** (`/offers/thermos`), sau đó quay lại màn **Trợ lý & Trợ giúp**.
     - Bấm **Hỏi lại** ngay trên thẻ câu trả lời để xác nhận lần chạy lại tạo ra cùng nội dung trả lời, cùng thẻ ưu đãi, cùng nguồn tham chiếu và cùng lối tắt điều hướng.
3. Kiểm tra **hỏi cách sử dụng, mở bài hướng dẫn nguồn và đi đến màn phù hợp**:
   - Chạm gợi ý **`Làm sao dán link mua hàng tích điểm và khi nào điểm được duyệt?`** (hoặc hỏi về đổi quà, khiếu nại đơn, điểm danh, so sánh giá):
     - Trợ lý tổng hợp quy trình 4 bước, đính kèm nguồn **`Nguồn: Dán link sàn và mua hàng tích điểm`** và các nút trong mục **Đi đến màn phù hợp** (**Mở Dán link tích điểm**, **Mở Ví điểm**).
     - Chạm vào **`Nguồn: Dán link sàn và mua hàng tích điểm`** để mở màn **Chi tiết hướng dẫn** (`/assistant/guides/earn-points`) đọc đầy đủ các bước và lưu ý, rồi bấm **Mở Dán link tích điểm** để chuyển thẳng tới màn `/purchase`.
   - Cuộn xuống mục **Trung tâm trợ giúp** cuối màn **Trợ lý & Trợ giúp** để mở trực tiếp bất kỳ bài hướng dẫn nào trong 6 chủ đề chính thức.
4. Kiểm tra **trạng thái thiếu dữ liệu, deal đã hết hạn và câu hỏi ngoài phạm vi**:
   - Chạm gợi ý **`Deal túi tote canvas hiện còn hạn áp dụng không?`**: thẻ câu trả lời gắn nhãn **`Thiếu dữ liệu khớp trực tiếp`**, nêu rõ chỉ ghi nhận ưu đãi đã kết thúc (**Túi tote canvas — Đã hết hạn**) và cho phép mở thẻ để đối chiếu mà không báo nhầm là còn hạn.
   - Chạm gợi ý **`Có deal tủ lạnh Side by Side Inverter nào còn hạn không?`** hoặc nhập câu ngoài phạm vi như **`Noti có hỗ trợ rút điểm về tài khoản ngân hàng không?`**: trợ lý gắn nhãn **`Thiếu dữ liệu khớp trực tiếp`**, không bịa giá hay mã voucher, dẫn nguồn bài hướng dẫn liên quan và gợi ý nút chuyển tới **Mở Deal Feed**, **Mở So sánh giá** hoặc **Mở Cửa hàng đổi quà**.

Để kiểm tra nhanh bằng PowerShell ở chế độ **khách (không cần `Authorization` header và không cần biến môi trường API key AI)** các ca **hỏi deal mở được thẻ/nguồn**, **hỏi cách sử dụng & điều hướng màn**, **thiếu dữ liệu / ngoài phạm vi** và **chạy lại bộ câu hỏi mẫu xác định**, chạy khi API local đang chạy:

```powershell
$api = 'http://127.0.0.1:3000'

# Tổng quan trợ lý cho khách (requiresAccount = False, requiresApiKey = False)
(Invoke-RestMethod "$api/assistant/overview").provider

# Hỏi deal còn hạn (không cần đăng nhập) và kiểm chứng mọi đường dẫn thẻ deal + nguồn đều mở được (HTTP 200)
$dealAns = Invoke-RestMethod "$api/assistant/ask" -Method Post -ContentType 'application/json' -Body (@{
  question = 'Có deal bình giữ nhiệt hoặc mã giảm giá Shopee nào còn hạn không?'
} | ConvertTo-Json)
$dealAns | Select-Object intent, status, answer
foreach ($d in $dealAns.deals) {
  (Invoke-RestMethod "$api$($d.route)") | Select-Object id, title, expired
}
foreach ($s in $dealAns.sources) {
  (Invoke-RestMethod "$api$($s.route)") | Select-Object id, title
}

# Hỏi cách sử dụng -> nhận nguồn bài hướng dẫn mở được và đường dẫn màn phù hợp (/purchase, /points-wallet)
$usageAns = Invoke-RestMethod "$api/assistant/ask" -Method Post -ContentType 'application/json' -Body (@{
  question = 'Làm sao dán link mua hàng tích điểm và khi nào điểm được duyệt?'
} | ConvertTo-Json)
[pscustomobject]@{
  Status = $usageAns.status
  Sources = ($usageAns.sources.route -join ', ')
  TargetScreens = ($usageAns.suggestedActions.route -join ', ')
}

# Kiểm chứng chạy lại bộ câu hỏi mẫu (gồm cả các ca thiếu dữ liệu) cho kết quả xác định tuyệt đối giữa 2 lần gọi
$run1 = Invoke-RestMethod "$api/assistant/replay" -Method Post -ContentType 'application/json' -Body '{}'
$run2 = Invoke-RestMethod "$api/assistant/replay" -Method Post -ContentType 'application/json' -Body '{}'
[pscustomobject]@{
  Deterministic = $run1.deterministic
  TotalQuestions = $run1.totalQuestions
  InsufficientDataCases = $run1.insufficientDataCount
  IdenticalAcrossRuns = (($run1 | ConvertTo-Json -Depth 10 -Compress) -eq ($run2 | ConvertTo-Json -Depth 10 -Compress))
}
```

Chạy `npm run build` rồi `node --test services/api/assistant/assistant.test.cjs` khi API đang chạy để kiểm tra API, chạy `flutter test test/assistant_test.dart` trong `apps/mobile` để kiểm tra widget, và dùng target `integration_test/assistant_qa_test.dart` trong lệnh `flutter drive` ở mục **Smoke test tự động** để kiểm tra end-to-end trên Chrome.

## Kiểm tra Admin cấu hình thể lệ và thông báo

Chạy `docker compose up --build --wait` ở thư mục gốc để khởi động API, migration và dữ liệu mẫu. Mở Flutter web từ `apps/mobile` tại `http://127.0.0.1:8080` và mở trang quản trị thể lệ & thông báo tại `http://127.0.0.1:3000/admin/operations` trong Chrome.

```powershell
cd apps/mobile
flutter run -d web-server --web-hostname=127.0.0.1 --web-port=8080 --no-web-resources-cdn
```

Dữ liệu mẫu khởi tạo sẵn tài khoản **Vận hành mẫu** (`demo-operator`, vai trò `operator`, tách biệt với thành viên thường `customer`, **Biên tập viên mẫu** `editor` và **Hỗ trợ mẫu** `support`), phiên bản mặc định `v1` cho cả 6 chương trình thể lệ (**Nhiệm vụ hằng ngày**, **Giới thiệu bạn bè**, **Chia sẻ deal có thưởng**, **Điểm danh tuần & Hạng thành viên**, **Nhiệm vụ cộng đồng**, **Sự kiện có thưởng**), phiên bản `v1` của **Cấu hình gửi thông báo** (`dispatchEnabled = true`, `deliveryPolicy = respect_member_level`, bật đủ 4 danh mục `home`, `tech`, `beauty`, `fashion`) cùng thuê bao nhận thông báo mẫu trên **Tài khoản C** (`demo-c`, bật thông báo mức `Tất cả deal`, theo dõi **Nhà cửa** và **Công nghệ**) dùng `MockPushProvider` local không cần API key đối tác.

1. Kiểm tra **phân quyền quản trị đúng vai trò**: trên `http://127.0.0.1:3000/admin/operations`, lần lượt chọn **Tài khoản A**, **Đăng xuất → Biên tập viên mẫu** và **Đăng xuất → Tài khoản Hỗ trợ**. Cả ba vai trò đều bị chặn với thông báo **Tài khoản này không có quyền cấu hình thể lệ và thông báo.** và không mở được biểu mẫu thể lệ, cấu hình thông báo hay nhật ký. Chọn **Đăng xuất → Vận hành mẫu** để mở không gian cấu hình vận hành.
2. Kiểm tra **lượt đã bắt đầu giữ đúng phiên bản thể lệ cũ, lượt mới áp dụng bản mới**:
   - Trên app Flutter (`http://127.0.0.1:8080`), chọn **Đăng nhập thử → Tài khoản A**, mở **Nhiệm vụ hằng ngày**: thẻ đầu trang hiện **Nhiệm vụ hằng ngày Noti · Thể lệ v1**. Tại thẻ **Khám phá 2 deal còn hạn** (`+20 điểm khả dụng · Thể lệ v1`), bấm **Tham gia nhiệm vụ → Mở Deal Feed → Bình giữ nhiệt** rồi quay lại màn **Nhiệm vụ hằng ngày** để thấy `Tiến độ: 1/2 · Chưa đủ điều kiện`. (Để nguyên thẻ thứ hai **Đơn mua đủ chuẩn trong ngày** ở trạng thái **Chưa tham gia**).
   - Trên `/admin/operations`, tại mục **Xuất bản phiên bản thể lệ chiến dịch**, giữ chương trình **Nhiệm vụ hằng ngày**, đổi **Tên phiên bản thể lệ** thành `Nhiệm vụ hằng ngày Đợt 2`, tại **Nhiệm vụ #1 (`deal-explorer`)** nâng **Số lượng mục tiêu cần đạt** lên `3` và **Điểm khả dụng thưởng** lên `45`, tại **Nhiệm vụ #2 (`qualifying-order`)** nâng **Ngưỡng điểm đơn đối soát tối thiểu** lên `150` và **Điểm khả dụng thưởng** lên `60`, nhập **Ghi chú nhật ký xuất bản thể lệ** rồi bấm **Xuất bản phiên bản thể lệ mới**. Trang cập nhật ngay nhãn **Thể lệ v2 đang áp dụng**.
   - Quay lại màn **Nhiệm vụ hằng ngày** trên app Flutter của **Tài khoản A** và bấm biểu tượng **Làm mới nhiệm vụ**:
     - Tiêu đề chiến dịch chuyển sang **Nhiệm vụ hằng ngày Đợt 2 · Thể lệ v2**.
     - Lượt đã bắt đầu trước đó (**Khám phá 2 deal còn hạn**) hiện rõ **`+20 điểm khả dụng · Giữ thể lệ v1 đã bắt đầu`** với tiến độ `1/2`; bấm **Mở Deal Feed → Tai nghe Bluetooth** rồi quay lại để thấy lượt này hoàn thành ngay ở mốc **`2/2 · Đã hoàn thành (+20 điểm)`** theo đúng `v1` (không bị ép lên `3` deal và không cộng `45` điểm).
     - Nhiệm vụ chưa bắt đầu (**Đơn mua đủ chuẩn trong ngày**) hiện **`+60 điểm khả dụng · Thể lệ v2`** và `Ngưỡng đơn đủ chuẩn: tối thiểu 150 điểm đã duyệt.`; bấm **Tham gia nhiệm vụ** (hoặc đăng nhập **Tài khoản B** để tham gia mới) sẽ khóa đúng **Thể lệ v2**.
   - Bấm **Làm mới dữ liệu** trên `/admin/operations`: bảng **Đối chiếu lượt tham gia nhiệm vụ (đã bắt đầu vs bản mới)** gắn nhãn song song **`Giữ thể lệ v1 đã bắt đầu`** cho lượt cũ của **Tài khoản A** và **`Áp dụng thể lệ hiện hành v2`** cho các lượt mới bắt đầu sau khi xuất bản `v2` (có thể chuyển dropdown sang **Giới thiệu bạn bè**, **Chia sẻ deal có thưởng**, **Điểm danh tuần & Hạng thành viên**, **Nhiệm vụ cộng đồng** hoặc **Sự kiện có thưởng** để xuất bản và đối chiếu tương tự).
3. Kiểm tra **thay đổi cấu hình gửi thông báo local, xác minh qua `MockPushProvider` và nhật ký quản trị**:
   - Trên app Flutter của **Tài khoản A**, mở **Hộp thông báo → Cài đặt thông báo**, bật **Thông báo Deal Feed**, chọn **Tất cả deal**, tích chọn **Nhà cửa** và **Công nghệ** rồi bấm **Lưu cài đặt** và quay lại **Hộp thông báo**.
   - Trên `/admin/operations`, tại mục **Cấu hình gửi thông báo Deal Feed trên local**, giữ **Bật phát thông báo Deal Feed toàn cục**, đổi **Chính sách lọc mức thông báo** sang **Chỉ phát thông báo deal nổi bật (chặn tin thường toàn cục)**, bỏ chọn danh mục **Công nghệ (`tech`)** (chỉ giữ **Nhà cửa**), nhập **Tiền tố tiêu đề thông báo** `[Canh sale]`, nhập **Ghi chú nhật ký cấu hình thông báo** rồi bấm **Lưu cấu hình thông báo mới** (`Push v2 · Đang bật`).
   - Tại mục **Xác minh cấu hình qua Mock Push Provider**:
     - Chọn **Bình giữ nhiệt · Nhà cửa**, bỏ chọn **Đánh dấu là Deal nổi bật (priority)**, nhập ghi chú rồi bấm **Phát thử qua Mock Push Provider**: hộp kết quả báo chặn theo cấu hình `v2` (`Chặn tin thường (chỉ phát deal nổi bật)`, `0 tài khoản nhận`).
     - Chọn **Tai nghe Bluetooth · Công nghệ**, tích chọn **Đánh dấu là Deal nổi bật (priority)**, nhập ghi chú rồi bấm **Phát thử qua Mock Push Provider**: hộp kết quả báo chặn (`Danh mục đang tắt trong cấu hình quản trị`, `0 tài khoản nhận`).
     - Chọn **Bình giữ nhiệt · Nhà cửa**, giữ tích **Đánh dấu là Deal nổi bật (priority)**, nhập ghi chú rồi bấm **Phát thử qua Mock Push Provider**: hộp kết quả báo phát thành công **`"[Canh sale] Bình giữ nhiệt"`** theo `v2`, liệt kê từng tài khoản mẫu (**Tài khoản A: NHẬN TIN**, **Tài khoản C: NHẬN TIN**). Bấm tiếp **Phát lại cùng mã sự kiện** để xác nhận chống gửi trùng (`duplicate`).
   - Quay lại màn **Hộp thông báo** trên app Flutter của **Tài khoản A** và bấm **Làm mới thông báo**: hộp thư chỉ nhận đúng 1 tin **`[Canh sale] Bình giữ nhiệt`** kèm dòng **`Cấu hình push v2`** (không có tin thường và không có tin Công nghệ); chạm vào tin để mở đúng trang **Chi tiết ưu đãi**.
   - Thử bỏ tích **Bật phát thông báo Deal Feed toàn cục** trên `/admin/operations` rồi lưu cấu hình `v3`, sau đó trên app Flutter bấm **Mô phỏng thông báo → Bình giữ nhiệt → Phát sự kiện mới**: hộp thoại báo ngay **Cấu hình quản trị đang tạm tắt gửi thông báo Deal Feed.**.
   - Cuối trang `/admin/operations`, kiểm tra bảng **Nhật ký quản trị thể lệ và thông báo** (lọc theo **Xuất bản thể lệ chiến dịch** hoặc **Cấu hình & kiểm tra thông báo**) hiển thị đầy đủ người thao tác **Vận hành mẫu (`operator`)**, thời điểm, bước chuyển phiên bản (`v1 → v2 → v3`), trường thay đổi và ghi chú lý do. Có thể bấm **Khôi phục cấu hình mẫu v1** trên thanh công cụ để đưa toàn bộ thể lệ và cấu hình push về mặc định.

Để kiểm tra nhanh bằng PowerShell các ca **phân quyền (`401`/`403`)**, **xuất bản thể lệ `v2` giữ nguyên `v1` cho lượt đã bắt đầu & áp dụng `v2` cho lượt mới**, **xác minh cấu hình gửi thông báo qua `MockPushProvider`**, **nhật ký quản trị** và **khôi phục mặc định**, chạy khi API local đang chạy:

```powershell
$api = 'http://127.0.0.1:3000'
function New-DemoHeaders($credential) {
  $s = Invoke-RestMethod "$api/auth/session" -Method Post -ContentType 'application/json' -Body (@{ credential = $credential } | ConvertTo-Json)
  @{ Authorization = "Bearer $($s.token)" }
}
$memberA = New-DemoHeaders 'demo-a'
$memberB = New-DemoHeaders 'demo-b'
$memberC = New-DemoHeaders 'demo-c'
$editor = New-DemoHeaders 'demo-editor'
$support = New-DemoHeaders 'demo-support'
$operator = New-DemoHeaders 'demo-operator'

# Khách (401) và các vai trò customer / editor / support (403) đều bị chặn trên /admin/operations
try { Invoke-WebRequest "$api/admin/operations/overview" -UseBasicParsing } catch { [int]$_.Exception.Response.StatusCode }
foreach ($h in @($memberA, $editor, $support)) {
  try { Invoke-WebRequest "$api/admin/operations/overview" -Headers $h -UseBasicParsing } catch { [int]$_.Exception.Response.StatusCode }
}

# Đặt lại dữ liệu vận hành mẫu và giờ chiến dịch tái lập được
Invoke-RestMethod "$api/admin/operations/mock-reset" -Headers $operator -Method Post -ContentType 'application/json' -Body '{"reset":true,"clearTestArtifacts":true}' | Out-Null
Invoke-RestMethod "$api/admin/operations/mock-clock" -Headers $operator -Method Post -ContentType 'application/json' -Body '{"at":"2026-12-09T03:00:00Z"}' | Out-Null

# Tài khoản A bắt đầu lượt nhiệm vụ xem deal dưới Thể lệ v1 (2 deal -> +20 điểm) và xem trước 1 deal
Invoke-RestMethod "$api/loyalty/missions/deal-explorer/join" -Headers $memberA -Method Post | Out-Null
Invoke-RestMethod "$api/loyalty/missions/deal-views" -Headers $memberA -Method Post -ContentType 'application/json' -Body '{"offerId":"thermos"}' | Out-Null

# Nhân sự vận hành xuất bản Thể lệ Nhiệm vụ hằng ngày v2 (3 deal -> +45 điểm; đơn >= 150 điểm -> +60 điểm)
$ruleV2 = @{
  title = 'Nhiệm vụ hằng ngày Đợt 2 (PowerShell)'
  timeZone = 'Asia/Ho_Chi_Minh'
  missions = @(
    @{ key = 'deal-explorer'; title = 'Khám phá 3 deal còn hạn'; description = 'Xem 3 deal còn hạn.'; eventKind = 'deal_view'; targetCount = 3; minOrderPoints = 0; rewardPoints = 45 },
    @{ key = 'qualifying-order'; title = 'Đơn mua từ 150 điểm'; description = 'Đơn duyệt >= 150 điểm.'; eventKind = 'qualifying_order'; targetCount = 1; minOrderPoints = 150; rewardPoints = 60 }
  )
  note = 'Xuất bản thể lệ nhiệm vụ v2 qua PowerShell.'
} | ConvertTo-Json -Depth 5
Invoke-RestMethod "$api/admin/operations/rules/daily-missions/publish" -Headers $operator -Method Post -ContentType 'application/json' -Body $ruleV2 | Out-Null

# Tài khoản B bắt đầu lượt mới sau khi xuất bản v2 -> khóa v2 (3 deal -> +45 điểm), còn A hoàn thành ngay ở deal thứ 2 với +20 điểm của v1
$joinB = (Invoke-RestMethod "$api/loyalty/missions/deal-explorer/join" -Headers $memberB -Method Post).participation
$completeA = (Invoke-RestMethod "$api/loyalty/missions/deal-views" -Headers $memberA -Method Post -ContentType 'application/json' -Body '{"offerId":"earbuds"}').updates[0]
[pscustomobject]@{
  StartedBeforePublish_Rule = $completeA.ruleVersion
  StartedBeforePublish_Target = $completeA.targetCount
  StartedBeforePublish_Awarded = $completeA.awardedPoints
  StartedAfterPublish_Rule = $joinB.ruleVersion
  StartedAfterPublish_Target = $joinB.targetCount
  StartedAfterPublish_Reward = $joinB.rewardPoints
}

# Cập nhật cấu hình gửi thông báo sang v2 (priority_only, chỉ danh mục home, tiền tố [Canh sale]) và xác minh qua MockPushProvider
$pushCfg = @{
  dispatchEnabled = $true
  deliveryPolicy = 'priority_only'
  allowedCategoryIds = @('home')
  titlePrefix = '[Canh sale]'
  note = 'Chỉ phát tin nổi bật ngành Nhà cửa kèm tiền tố [Canh sale].'
} | ConvertTo-Json
Invoke-RestMethod "$api/admin/operations/notifications/config" -Headers $operator -Method Put -ContentType 'application/json' -Body $pushCfg | Out-Null

$blockedNormal = (Invoke-RestMethod "$api/admin/operations/notifications/verify" -Headers $operator -Method Post -ContentType 'application/json' -Body '{"dealId":"thermos","priority":false,"note":"Kiểm tra chặn tin thường."}').verification
$blockedTech = (Invoke-RestMethod "$api/admin/operations/notifications/verify" -Headers $operator -Method Post -ContentType 'application/json' -Body '{"dealId":"earbuds","priority":true,"note":"Kiểm tra chặn danh mục Công nghệ."}').verification
$deliveredHome = (Invoke-RestMethod "$api/admin/operations/notifications/verify" -Headers $operator -Method Post -ContentType 'application/json' -Body '{"dealId":"thermos","priority":true,"note":"Kiểm tra phát tin nổi bật Nhà cửa."}').verification
[pscustomobject]@{
  NormalSuppression = $blockedNormal.suppressionReason
  TechSuppression = $blockedTech.suppressionReason
  DeliveredTitle = $deliveredHome.formattedTitle
  DeliveredCount = $deliveredHome.deliveredCount
  MemberCReceivedTitle = ((Invoke-RestMethod "$api/account/notifications" -Headers $memberC).notifications | Where-Object { $_.id -eq $deliveredHome.eventId }).title
}

# Đối chiếu nhật ký quản trị rồi khôi phục mặc định
(Invoke-RestMethod "$api/admin/operations/history" -Headers $operator).logs |
  Select-Object action, scope, targetKey, previousVersion, newVersion, actorName, actorRole, note
Invoke-RestMethod "$api/admin/operations/mock-reset" -Headers $operator -Method Post -ContentType 'application/json' -Body '{"reset":true,"clearTestArtifacts":true}' | Out-Null
```

Chạy `npm run build` rồi `node --test services/api/operations/admin-operations.test.cjs` khi API đang chạy để kiểm tra API, chạy `flutter test test/admin_operations_sync_test.dart` trong `apps/mobile` để kiểm tra widget, và dùng target `integration_test/admin_operations_test.dart` trong lệnh `flutter drive` ở mục **Smoke test tự động** để kiểm tra end-to-end trên Chrome.

## Kiểm tra Admin quản lý quà và tồn kho

Chạy `docker compose up --build --wait` ở thư mục gốc để khởi động API, migration và dữ liệu mẫu. Mở Flutter web từ `apps/mobile` tại `http://127.0.0.1:8080` và mở trang quản trị kho quà tại `http://127.0.0.1:3000/admin/rewards` trong Chrome.

```powershell
cd apps/mobile
flutter run -d web-server --web-hostname=127.0.0.1 --web-port=8080 --no-web-resources-cdn
```

Dữ liệu mẫu khởi tạo sẵn tài khoản **Vận hành mẫu** (`demo-operator`, vai trò `operator`, tách biệt với thành viên thường `customer`, **Biên tập viên mẫu** `editor` và **Hỗ trợ mẫu** `support`) cùng 5 mặt hàng quà mẫu (`Voucher mẫu 20.000 ₫` 60 điểm · 1 suất, `Voucher mẫu 50.000 ₫` 100 điểm · 0 suất, `Voucher mẫu 100.000 ₫` 500 điểm · 3 suất, `Thẻ điện thoại mẫu 20.000 ₫` 40 điểm · 10 suất và `Túi vải Noti mẫu` 70 điểm · 10 suất) dùng `MockSupplier` local không cần API key đối tác.

1. Kiểm tra **phân quyền quản trị đúng vai trò**: trên `http://127.0.0.1:3000/admin/rewards`, lần lượt chọn **Tài khoản A**, **Đăng xuất → Biên tập viên mẫu** và **Đăng xuất → Tài khoản Hỗ trợ**. Cả ba vai trò đều bị chặn với thông báo **Tài khoản này không có quyền quản lý quà và tồn kho.** và không mở được kho quà, đơn đổi hay nhật ký. Chọn **Đăng xuất → Vận hành mẫu** để mở không gian quản trị kho quà.
2. Kiểm tra **hàng đang giữ không tính vào tồn có thể đổi**:
   - Trên app Flutter (`http://127.0.0.1:8080`), chọn **Đăng nhập thử → Tài khoản A**, mở **Bình giữ nhiệt → Mua tích điểm → Xác nhận → Mô phỏng đơn khớp → Mở Ví điểm → Shopee · Chờ duyệt → Mô phỏng duyệt điểm** để có **120 điểm khả dụng**.
   - Mở **Đổi quà**, tại thẻ **Voucher mẫu 20.000 ₫** (`60 điểm · Còn 1 suất`), bấm **Đổi voucher**, tích chọn **Mô phỏng xử lý chậm** rồi bấm **Xác nhận đổi**. Đơn chuyển sang **Đang xử lý** (giữ `60` điểm và `1` suất quà); quay lại **Đổi quà** để thấy thẻ hiện `60 điểm · Còn 0 suất` và `Quà đã hết hàng.`.
   - Trên `/admin/rewards`, bấm **Làm mới dữ liệu**: thẻ **Voucher mẫu 20.000 ₫** hiện **Tổng tồn chưa cấp: 1 suất · Hàng đang giữ: 1 suất · Tồn có thể đổi: 0 suất** (`Đang giữ 1 suất`).
   - Bấm **Chỉnh sửa thông tin & tồn** trên thẻ **Voucher mẫu 20.000 ₫**: thử nhập **Tổng tồn kho chưa cấp** `0` sẽ thấy cảnh báo không được nhỏ hơn `1` suất đang giữ. Đổi **Tên quà** thành `Voucher mẫu 20.000 ₫ (Đợt mới)`, **Điểm cần đổi** thành `90`, **Tổng tồn kho chưa cấp** thành `3`, **Điều kiện áp dụng** thành `Dùng một lần cho đơn mẫu từ 199.000 ₫.`, nhập **Ghi chú nhật ký kho quà** rồi bấm **Lưu cập nhật quà** — dòng xem trước và thẻ sau lưu hiện rõ **Tổng tồn chưa cấp: 3 suất · Hàng đang giữ: 1 suất · Tồn có thể đổi: 2 suất**.
   - Quay lại màn **Đổi quà** trên app Flutter và bấm **Làm mới**: cửa hàng local cập nhật ngay `Voucher mẫu 20.000 ₫ (Đợt mới)`, **`90 điểm · Còn 2 suất`** (1 suất đang giữ không tính vào tồn có thể đổi) và điều kiện mới `199.000 ₫`.
3. Kiểm tra **đơn đổi đã tạo giữ điểm chốt và điều kiện của lần xác nhận**:
   - Trên app Flutter của **Tài khoản A**, mở **Quà của tôi**: đơn đã tạo trước đó vẫn giữ nguyên **Voucher mẫu 20.000 ₫**, **`Điểm chốt: 60 điểm`** và **`Điều kiện chốt: Dùng một lần cho đơn mẫu từ 99.000 ₫.`**.
   - Bấm **Mô phỏng cấp quà** rồi kiểm tra **Ví điểm**: hệ thống nhận mã `MOCK-…` và chỉ trừ đúng **`-60 điểm khả dụng`** theo điểm chốt lúc xác nhận (còn **60 điểm khả dụng**, không trừ `90` điểm mới).
   - Trên `/admin/rewards`, bấm **Làm mới dữ liệu** (hoặc **Xem đơn đổi & nhật ký**): mục **Đối chiếu Đơn đổi quà đã tạo** gắn nhãn **Giữ nguyên mốc xác nhận**, đối chiếu song song **Điểm chốt: 60 điểm / Điều kiện chốt: 99.000 ₫** với **Điểm hiện tại: 90 điểm / Điều kiện hiện tại: 199.000 ₫** (không lộ mã thẻ bí mật của thành viên), và mục **Nhật ký kho quà** lưu đầy đủ người thao tác **Vận hành mẫu (`operator`)**, thời điểm, biến động điểm/tồn và ghi chú lý do.

Để kiểm tra nhanh bằng PowerShell các ca **phân quyền (`401`/`403`)**, **hàng đang giữ không tính vào tồn có thể đổi & chặn hạ tồn dưới mức đang giữ (`409`)**, **đơn đổi đã tạo giữ điểm chốt & điều kiện chốt**, **nhật ký kho quà** và **khôi phục dữ liệu mẫu mặc định**, chạy khi API local đang chạy:

```powershell
$api = 'http://127.0.0.1:3000'
function New-DemoHeaders($credential) {
  $s = Invoke-RestMethod "$api/auth/session" -Method Post -ContentType 'application/json' -Body (@{ credential = $credential } | ConvertTo-Json)
  @{ Authorization = "Bearer $($s.token)" }
}
$memberA = New-DemoHeaders 'demo-a'
$memberB = New-DemoHeaders 'demo-b'
$editor = New-DemoHeaders 'demo-editor'
$support = New-DemoHeaders 'demo-support'
$operator = New-DemoHeaders 'demo-operator'

# Khách (401) và các vai trò customer / editor / support (403) đều bị chặn trên API quản trị kho quà
try { Invoke-WebRequest "$api/admin/rewards/items" -UseBasicParsing } catch { [int]$_.Exception.Response.StatusCode }
foreach ($h in @($memberA, $editor, $support)) {
  try { Invoke-WebRequest "$api/admin/rewards/items" -Headers $h -UseBasicParsing } catch { [int]$_.Exception.Response.StatusCode }
}

# Tạo quà mẫu 1 suất giá 55 điểm và cấp 120 điểm khả dụng cho Tài khoản B để giữ 1 suất (defer = true)
Invoke-RestMethod "$api/admin/rewards/mock-reset" -Headers $operator -Method Post -ContentType 'application/json' -Body '{"reset":true}' | Out-Null
$createBody = @{
  id = 'voucher-ps-local'
  kind = 'voucher'
  title = 'Voucher Kiểm thử Đợt 1'
  terms = 'Áp dụng đơn mẫu từ 99.000 ₫.'
  pointsCost = 55
  totalStock = 1
  expiresAt = '2027-08-01T17:00:00+07:00'
  note = 'Khởi tạo quà 1 suất giá 55 điểm qua PowerShell.'
} | ConvertTo-Json
Invoke-RestMethod "$api/admin/rewards/items" -Headers $operator -Method Post -ContentType 'application/json' -Body $createBody | Out-Null

$url = 'https://shopee.vn/product/1001/2001'
$pv = Invoke-RestMethod "$api/affiliate/preview" -Method Post -ContentType 'application/json' -Body (@{ url = $url } | ConvertTo-Json)
$ck = Invoke-RestMethod "$api/affiliate/clicks" -Headers $memberB -Method Post -ContentType 'application/json' -Body (@{ url = $url; requestId = $pv.requestId; expectedProductUrl = $pv.productUrl } | ConvertTo-Json)
$ord = Invoke-RestMethod "$api/affiliate/clicks/$($ck.id)/mock-orders" -Headers $memberB -Method Post -ContentType 'application/json' -Body '{"scenario":"matched"}'
$lineId = ((Invoke-RestMethod "$api/account/points-wallet" -Headers $memberB).orders | Where-Object { $_.orderNumber -eq $ord.orderNumber }).id
Invoke-RestMethod "$api/affiliate/orders/$lineId/mock-settlement" -Headers $memberB -Method Post -ContentType 'application/json' -Body '{"scenario":"approved"}' | Out-Null

$heldOrder = Invoke-RestMethod "$api/rewards/voucher-ps-local/redeem" -Headers $memberB -Method Post -ContentType 'application/json' -Body (@{ requestId = [guid]::NewGuid().ToString(); defer = $true } | ConvertTo-Json)

# Cập nhật quà lên 90 điểm, điều kiện mới và tổng tồn 3 suất -> cửa hàng local chỉ mở 2 suất có thể đổi (trừ 1 suất đang giữ)
$updateBody = @{
  title = 'Voucher Kiểm thử Đợt 2'
  terms = 'Áp dụng đơn mẫu từ 249.000 ₫.'
  pointsCost = 90
  totalStock = 3
  note = 'Nâng điểm cần đổi lên 90 và nhập tổng kho 3 suất.'
} | ConvertTo-Json
(Invoke-RestMethod "$api/admin/rewards/items/voucher-ps-local" -Headers $operator -Method Put -ContentType 'application/json' -Body $updateBody).item |
  Select-Object id, title, pointsCost, totalStock, reservedStock, availableStock
((Invoke-RestMethod "$api/rewards" -Headers $memberA).rewards | Where-Object { $_.id -eq 'voucher-ps-local' }) |
  Select-Object id, title, pointsCost, stock, terms

# Xác nhận cấp quà cho đơn đã giữ -> giữ nguyên Điểm chốt 55 và Điều kiện chốt 99.000 ₫
$issuedOrder = Invoke-RestMethod "$api/rewards/my-gifts/$($heldOrder.id)/mock-callback" -Headers $memberB -Method Post -ContentType 'application/json' -Body '{"outcome":"issued"}'
$issuedOrder | Select-Object title, pointsCost, terms, status
(Invoke-RestMethod "$api/admin/rewards/history?rewardId=voucher-ps-local" -Headers $operator).logs |
  Select-Object action, actorName, actorRole, newPointsCost, newTotalStock, reservedStock, newAvailableStock, note
Invoke-RestMethod "$api/admin/rewards/mock-reset" -Headers $operator -Method Post -ContentType 'application/json' -Body '{"reset":true}' | Out-Null
```

Chạy `npm run build` rồi `node --test services/api/rewards/admin-rewards.test.cjs` khi API đang chạy để kiểm tra API, chạy `flutter test test/admin_rewards_sync_test.dart` trong `apps/mobile` để kiểm tra widget, và dùng target `integration_test/admin_rewards_test.dart` trong lệnh `flutter drive` ở mục **Smoke test tự động** để kiểm tra end-to-end trên Chrome.

## Kiểm tra Admin đối soát đơn và xử lý khiếu nại

Chạy `docker compose up --build --wait` ở thư mục gốc để khởi động API, migration và dữ liệu mẫu. Mở Flutter web từ `apps/mobile` tại `http://127.0.0.1:8080` và mở trang quản trị đối soát & khiếu nại tại `http://127.0.0.1:3000/admin/reconciliation` trong Chrome.

```powershell
cd apps/mobile
flutter run -d web-server --web-hostname=127.0.0.1 --web-port=8080 --no-web-resources-cdn
```

Dữ liệu mẫu khởi tạo sẵn tài khoản **Hỗ trợ mẫu** (`demo-support`, vai trò `support`, tách biệt với thành viên thường `customer` và **Biên tập viên mẫu** `editor`) cùng bộ dữ liệu đối soát mẫu trên **Tài khoản C** (`demo-c`) để kiểm thử ngay không cần API key đối tác:
- Dòng đơn đã khớp lượt nhấp `MOCK-SEED-SHOPEE-C1` (*Bình giữ nhiệt*, Shopee, `120` điểm chờ duyệt, phiên bản nguồn `v1`).
- Dòng báo cáo sàn chưa khớp lượt nhấp `SHOP-CHUA-KHOP-C1` kèm hồ sơ khiếu nại đơn `KN-…` của **Tài khoản C** (đính kèm tệp minh chứng riêng tư `anh-don-shopee-mau.png`).

1. Kiểm tra **phân quyền nhân sự có thẩm quyền**: trên `http://127.0.0.1:3000/admin/reconciliation`, lần lượt bấm **Tài khoản A** rồi **Đăng xuất → Biên tập viên mẫu**. Cả hai vai trò đều bị chặn với thông báo **Tài khoản này không có quyền đối soát đơn và xử lý khiếu nại.** và không mở được danh sách đơn, hồ sơ, tệp minh chứng hay nhật ký. Chọn **Đăng xuất → Tài khoản Hỗ trợ** để mở không gian nghiệp vụ hỗ trợ.
2. Kiểm tra **tìm đơn, đọc sự kiện đối tác mock, đối soát và phát lại giữ một bút toán duy nhất**:
   - Tại tab **Đối soát đơn tích điểm**, nhập `MOCK-SEED-SHOPEE-C1` (hoặc chọn bộ lọc **Shopee / Chờ duyệt**), bấm **Tìm đơn** rồi bấm **Xem & đối soát**.
   - Đọc mục **Báo cáo & sự kiện đối tác mock (`MockAffiliateProvider`)**, chọn gợi ý **Sự kiện duyệt điểm (`approved`)**, nhập **Ghi chú nhật ký đối soát** rồi bấm **Áp dụng sự kiện đối soát**.
   - Bấm tiếp **Gửi lại sự kiện vừa áp dụng**: hệ thống báo sự kiện trùng mã (`duplicate`) và giữ nguyên đúng **1** bút toán cộng `+120 điểm khả dụng` trong danh sách **Bút toán Ví điểm của dòng đơn**.
   - Trên app Flutter (`http://127.0.0.1:8080`), chọn **Đăng nhập thử → Tài khoản C → Ví điểm**: đơn `MOCK-SEED-SHOPEE-C1` hiện **Đã duyệt điểm** và số dư cập nhật đúng **120 điểm khả dụng** (`0 điểm chờ duyệt`).
3. Kiểm tra **tìm hồ sơ khiếu nại, xem minh chứng riêng tư, phản hồi yêu cầu bổ sung và duyệt điều chỉnh một bút toán duy nhất**:
   - Trên `/admin/reconciliation`, mở tab **Hồ sơ khiếu nại**, nhập `SHOP-CHUA-KHOP-C1` rồi bấm **Tìm hồ sơ → Xem & xử lý**. Bấm **Xem minh chứng** để xem trực tiếp ảnh minh chứng riêng tư `anh-don-shopee-mau.png` và đối chiếu mục **Đối chiếu sự kiện đối tác mock**.
   - Trong biểu mẫu **Phản hồi hoặc yêu cầu bổ sung minh chứng**, chọn **Yêu cầu bổ sung minh chứng (`evidence_requested`)**, nhập nội dung hướng dẫn rồi bấm **Gửi phản hồi** (có thể bấm thêm **Gửi lại phản hồi vừa lưu** để kiểm tra chống ghi trùng mốc lịch sử).
   - Quay lại app Flutter của **Tài khoản C**, mở **Ví điểm → Khiếu nại**, chạm vào hồ sơ `KN-… · Shopee` (hoặc bấm **Làm mới khiếu nại**): màn hình hiện **Cần bổ sung minh chứng** cùng dòng `Phản hồi hỗ trợ (Hỗ trợ mẫu): …`. Bấm **Chọn minh chứng bổ sung**, chọn `apps/mobile/assets/offers/thermos.jpg` (hoặc `thermos.mp4`) rồi bấm **Gửi minh chứng bổ sung**.
   - Trên `/admin/reconciliation`, bấm **Làm mới dữ liệu**, kiểm tra tệp bổ sung mới, sau đó tại mục **Kết luận duyệt / từ chối hồ sơ** chọn **Chấp nhận khiếu nại (`approved`)**, giữ hoặc nhập số điểm bù (ví dụ `120`), nhập lý do kết luận rồi bấm **Lưu kết luận hồ sơ**.
   - Bấm **Gửi lại tác vụ điều chỉnh vừa thực hiện**: trang xác nhận phát lại (`replayed`) với cùng mã bút toán và không cộng trùng điểm.
   - Trên app Flutter của **Tài khoản C**, bấm **Làm mới khiếu nại** rồi quay về **Ví điểm** bấm **Làm mới Ví điểm**: hồ sơ hiện **Chấp nhận khiếu nại** cùng **Bút toán điều chỉnh +120 điểm khả dụng**, số dư tăng lên **240 điểm khả dụng** và **Lịch sử điểm** chỉ có đúng **1** bút toán mang mã hồ sơ `KN-…`.
4. Kiểm tra **truy vết lịch sử quyết định**: tại bảng **Nhật ký đối soát và xử lý khiếu nại** ở cuối trang `/admin/reconciliation`, nhập `Tài khoản C` (hoặc mã đơn / mã `KN-…`) rồi bấm **Lọc nhật ký** để xem đầy đủ người thao tác **Hỗ trợ mẫu (`support`)**, chủ hồ sơ, thời điểm, mã sự kiện nguồn, mã bút toán Ví điểm và ghi chú lý do của từng thao tác.

Để kiểm tra nhanh bằng PowerShell các ca **phân quyền (`401`/`403`)**, **đối soát sự kiện mock & phát lại**, **phản hồi & gửi lại tác vụ duyệt bù điểm giữ đúng 1 bút toán**, **truy vết lịch sử** và **khôi phục dữ liệu mẫu mặc định**, chạy khi API local đang chạy:

```powershell
$api = 'http://127.0.0.1:3000'
function New-DemoHeaders($credential) {
  $s = Invoke-RestMethod "$api/auth/session" -Method Post -ContentType 'application/json' -Body (@{ credential = $credential } | ConvertTo-Json)
  @{ Authorization = "Bearer $($s.token)" }
}
$memberA = New-DemoHeaders 'demo-a'
$memberC = New-DemoHeaders 'demo-c'
$editor = New-DemoHeaders 'demo-editor'
$support = New-DemoHeaders 'demo-support'

# Tài khoản thường và Biên tập viên đều bị từ chối (403) trên API đối soát & khiếu nại
try { Invoke-WebRequest "$api/admin/reconciliation/orders" -Headers $memberA -UseBasicParsing } catch { [int]$_.Exception.Response.StatusCode }
try { Invoke-WebRequest "$api/admin/reconciliation/complaints" -Headers $editor -UseBasicParsing } catch { [int]$_.Exception.Response.StatusCode }

# Đặt lại dữ liệu đối soát mẫu trên Tài khoản C trước khi thử
Invoke-RestMethod "$api/admin/reconciliation/mock-reset" -Headers $support -Method Post -ContentType 'application/json' -Body '{"reset":true}' | Out-Null

# Tìm dòng đơn mẫu của Tài khoản C, đọc sự kiện mock gợi ý và gửi 2 lần liên tiếp -> applied rồi duplicate (1 bút toán)
$order = (Invoke-RestMethod "$api/admin/reconciliation/orders?q=MOCK-SEED-SHOPEE-C1" -Headers $support).orders[0]
$feed = (Invoke-RestMethod "$api/admin/reconciliation/orders/$($order.id)" -Headers $support).mockFeed
$evt = $feed.suggestedEvents | Where-Object { $_.status -eq 'approved' } | Select-Object -First 1
$evtBody = @{ eventId = $evt.eventId; version = $evt.version; status = 'approved'; note = 'Đối soát duyệt đơn mẫu Shopee qua PowerShell.' } | ConvertTo-Json
(Invoke-RestMethod "$api/admin/reconciliation/orders/$($order.id)/events" -Headers $support -Method Post -ContentType 'application/json' -Body $evtBody) | Select-Object outcome, replayed
(Invoke-RestMethod "$api/admin/reconciliation/orders/$($order.id)/events" -Headers $support -Method Post -ContentType 'application/json' -Body $evtBody) | Select-Object outcome, replayed

# Tìm hồ sơ khiếu nại mẫu của Tài khoản C, duyệt bù +120 điểm và gửi lại cùng tác vụ -> giữ đúng 1 bút toán duy nhất
$case = (Invoke-RestMethod "$api/admin/reconciliation/complaints?q=SHOP-CHUA-KHOP-C1" -Headers $support).complaints[0]
$reqId = [guid]::NewGuid().ToString()
$decideBody = @{ requestId = $reqId; outcome = 'approved'; adjustmentPoints = 120; note = 'Xác minh hóa đơn mẫu hợp lệ, duyệt bù 120 điểm.' } | ConvertTo-Json
$first = Invoke-RestMethod "$api/admin/reconciliation/complaints/$($case.id)/decide" -Headers $support -Method Post -ContentType 'application/json' -Body $decideBody
$replay = Invoke-RestMethod "$api/admin/reconciliation/complaints/$($case.id)/decide" -Headers $support -Method Post -ContentType 'application/json' -Body $decideBody
[pscustomobject]@{ FirstReplayed = $first.replayed; ReplayReplayed = $replay.replayed; SameAdjustmentId = ($first.complaint.decision.adjustment.id -eq $replay.complaint.decision.adjustment.id) }

# Đối chiếu Ví điểm của Tài khoản C (240 điểm khả dụng, đúng 1 bút toán khiếu nại) và nhật ký quyết định, sau đó khôi phục mặc định
$walletC = Invoke-RestMethod "$api/account/points-wallet" -Headers $memberC
[pscustomobject]@{ Available = $walletC.balances.available; Pending = $walletC.balances.pending; ComplaintEntries = @($walletC.entries | Where-Object { $_.complaintId -eq $case.id }).Count }
(Invoke-RestMethod "$api/admin/reconciliation/history?q=Tài%20khoản%20C" -Headers $support).logs | Select-Object action, targetCode, outcome, pointsDelta, actorName, recordedAt
Invoke-RestMethod "$api/admin/reconciliation/mock-reset" -Headers $support -Method Post -ContentType 'application/json' -Body '{"reset":true}' | Out-Null
```

Chạy `npm run build` rồi `node --test services/api/reconciliation/admin-reconciliation.test.cjs` khi API đang chạy để kiểm tra API, chạy `flutter test test/admin_reconciliation_sync_test.dart` trong `apps/mobile` để kiểm tra widget, và dùng target `integration_test/admin_reconciliation_test.dart` trong lệnh `flutter drive` ở mục **Smoke test tự động** để kiểm tra end-to-end trên Chrome.

## Kiểm tra Admin biên tập và lên lịch deal

Chạy `docker compose up --build --wait` ở thư mục gốc để khởi động API, migration và dữ liệu ưu đãi mẫu. Mở Flutter web từ `apps/mobile` tại `http://127.0.0.1:8080` và mở trang quản trị biên tập deal tại `http://127.0.0.1:3000/admin/deals` trong Chrome.

```powershell
cd apps/mobile
flutter run -d web-server --web-hostname=127.0.0.1 --web-port=8080 --no-web-resources-cdn
```

Dữ liệu mẫu khởi tạo sẵn tài khoản **Biên tập viên mẫu** (`demo-editor`, vai trò `editor`, tách biệt với `customer` và `support`) cùng đủ bốn trạng thái hiển thị ưu đãi để kiểm thử ngay: **Đang mở** (`thermos`, `earbuds`, `sunscreen`, …), **Đã lên lịch** (`scheduled-flash-deal` — *Đèn bàn học chống cận mẫu*), **Đã hết hạn** (`tote`, `beauty-10k`) và **Đã ẩn** (`hidden-deal` — *Deal mẫu đã ẩn*).

1. Kiểm tra **phân quyền quản trị**: trên `http://127.0.0.1:3000/admin/deals`, lần lượt chọn **Tài khoản A** rồi **Đăng xuất → Tài khoản Hỗ trợ**. Cả hai vai trò đều bị chặn với thông báo **Tài khoản này không có quyền biên tập deal.** và không mở được danh sách hay nhật ký. Chọn **Đăng xuất → Biên tập viên mẫu** để mở bảng điều khiển biên tập.
2. Kiểm tra **lên lịch mở và tự động ẩn theo giờ local** khi chưa tới giờ mở:
   - Tại mục **Đồng hồ tham chiếu theo giờ local**, nhập `2026-12-08T09:30` rồi bấm **Áp dụng giờ kiểm thử**.
   - Trong biểu mẫu **Đăng hoặc lên lịch ưu đãi mới**, nhập mã `flash-sale-10h`, tiêu đề `Máy sấy tóc ion âm khung 10h`, mô tả, chọn **Shopee** và **Nhà cửa**, giá `189000`, liên kết `https://shopee.vn/product/1001/2001`, đặt **Thời điểm mở hiển thị (giờ local)** `2026-12-08T10:00`, **Thời điểm tự động ẩn (giờ local, tùy chọn)** `2026-12-08T12:00`, **Thời điểm hết hạn ưu đãi (giờ local)** `2026-12-08T18:00`, thứ tự `-1`, nhập **Ghi chú nhật ký biên tập** rồi bấm **Lưu ưu đãi**.
   - Kiểm tra thẻ mới mang nhãn **Đã lên lịch** và mục **Nhật ký biên tập nội dung** ghi nhận `Lên lịch · Máy sấy tóc ion âm khung 10h` kèm người thao tác **Biên tập viên mẫu (`editor`)**, thời điểm và lý do.
   - Trên app Flutter (`http://127.0.0.1:8080`), bấm biểu tượng **Làm mới ưu đãi** ở Trang chủ, mở **Deal Feed** và truy cập trực tiếp `http://127.0.0.1:8080/#/offers/flash-sale-10h`: deal chưa xuất hiện trên feed và liên kết chi tiết báo **Không tìm thấy ưu đãi này.**.
3. Kiểm tra **mở đúng giờ local và cập nhật nội dung**:
   - Trên `/admin/deals`, bấm **+30 phút** để chuyển đồng hồ sang `10:00` giờ local: thẻ chuyển sang **Đang mở**.
   - Quay lại app Flutter, bấm **Làm mới chi tiết ưu đãi** trên màn `/#/offers/flash-sale-10h` và bấm **Làm mới** trên **Deal Feed**: deal xuất hiện ngay đầu danh sách với giá `189.000 ₫`, dòng `Còn hạn · …` theo giờ local và nút **Mua tích điểm**.
   - Trên `/admin/deals`, bấm **Chỉnh sửa** trên thẻ `flash-sale-10h`, đổi giá thành `149000`, nhập ghi chú lý do rồi bấm **Lưu cập nhật**. Làm mới lại trên app để đối chiếu giá mới `149.000 ₫` và kiểm tra dòng `Cập nhật nội dung · …` (`Trường thay đổi: Giá ưu đãi`) trong nhật ký.
4. Kiểm tra **ẩn theo giờ local và ẩn / hiện lại thủ công**:
   - Trên `/admin/deals`, bấm **+2 giờ** để dời đồng hồ tới `12:00` giờ local (đúng mốc tự động ẩn): thẻ chuyển sang **Đã ẩn theo lịch**. Bấm làm mới trên **Trang chủ**, **Deal Feed** và `/#/offers/flash-sale-10h`: deal biến mất khỏi feed và liên kết chi tiết hiện **Không tìm thấy ưu đãi này.**.
   - Trên thẻ `flash-sale-10h`, mở **Hiện lại ưu đãi**, nhập lý do rồi bấm **Xác nhận hiện lại** để công khai lại ưu đãi; sau đó mở **Ẩn ưu đãi**, nhập lý do và bấm **Xác nhận ẩn** để ẩn thủ công ngay lập tức. Mọi thao tác đều lưu vết trong **Nhật ký biên tập nội dung**.
   - Cuối buổi kiểm thử, bấm **Dùng giờ thực** để trả đồng hồ về thời gian thực.

Để kiểm tra nhanh bằng PowerShell các ca **phân quyền (`401`/`403`)**, **mở/ẩn theo giờ local có múi giờ**, **nhật ký biên tập** và **khôi phục dữ liệu mẫu mặc định**, chạy khi API local đang chạy:

```powershell
$api = 'http://127.0.0.1:3000'
function New-DemoHeaders($credential) {
  $s = Invoke-RestMethod "$api/auth/session" -Method Post -ContentType 'application/json' -Body (@{ credential = $credential } | ConvertTo-Json)
  @{ Authorization = "Bearer $($s.token)" }
}
$memberA = New-DemoHeaders 'demo-a'
$support = New-DemoHeaders 'demo-support'
$editor = New-DemoHeaders 'demo-editor'

# Tài khoản thường và Hỗ trợ đều bị từ chối (403) trên API biên tập deal
try { Invoke-WebRequest "$api/admin/deals/offers" -Headers $memberA -UseBasicParsing } catch { [int]$_.Exception.Response.StatusCode }
try { Invoke-WebRequest "$api/admin/deals/offers" -Headers $support -UseBasicParsing } catch { [int]$_.Exception.Response.StatusCode }

# Đặt đồng hồ kiểm thử lúc 09:30 giờ Việt Nam (+07:00) và lên lịch deal mở 10:00, tự ẩn 11:30
Invoke-RestMethod "$api/admin/deals/mock-clock" -Headers $editor -Method Post -ContentType 'application/json' -Body '{"at":"2026-12-08T09:30:00+07:00"}' | Out-Null
$dealBody = @{
  id = 'deal-ps-local'
  kind = 'deal'
  title = 'Bàn phím cơ không dây 10h'
  description = 'Kiểm thử mở và tự ẩn theo giờ local'
  marketplaceId = 'lazada'
  categoryId = 'tech'
  priceVnd = 459000
  affiliateUrl = 'https://www.lazada.vn/products/ban-phim-flash-i9031.html'
  startsAt = '2026-12-08T10:00:00+07:00'
  hideAt = '2026-12-08T11:30:00+07:00'
  expiresAt = '2026-12-08T16:00:00+07:00'
  sortOrder = -1
  note = 'Lên lịch mở 10:00 và tự ẩn 11:30 theo giờ local.'
} | ConvertTo-Json
Invoke-RestMethod "$api/admin/deals/offers" -Headers $editor -Method Post -ContentType 'application/json' -Body $dealBody | Out-Null

# Trước 10:00 (+07:00): /offers/deal-ps-local trả 404; đúng 10:00: mở (200); đúng 11:30: tự ẩn (404)
try { Invoke-WebRequest "$api/offers/deal-ps-local" -UseBasicParsing } catch { [int]$_.Exception.Response.StatusCode }
Invoke-RestMethod "$api/admin/deals/mock-clock" -Headers $editor -Method Post -ContentType 'application/json' -Body '{"at":"2026-12-08T10:00:00+07:00"}' | Out-Null
(Invoke-RestMethod "$api/offers/deal-ps-local") | Select-Object id, title, priceVnd, expired
Invoke-RestMethod "$api/admin/deals/mock-clock" -Headers $editor -Method Post -ContentType 'application/json' -Body '{"at":"2026-12-08T11:30:00+07:00"}' | Out-Null
try { Invoke-WebRequest "$api/offers/deal-ps-local" -UseBasicParsing } catch { [int]$_.Exception.Response.StatusCode }

# Đọc nhật ký biên tập rồi đặt lại đồng hồ thật và dữ liệu ưu đãi mẫu mặc định
(Invoke-RestMethod "$api/admin/deals/history?offerId=deal-ps-local" -Headers $editor).logs | Select-Object action, actorName, actorRole, note, recordedAt
Invoke-RestMethod "$api/admin/deals/mock-reset" -Headers $editor -Method Post -ContentType 'application/json' -Body '{"reset":true}' | Out-Null
```

Chạy `npm run build` rồi `node --test services/api/deals/admin-deals.test.cjs` khi API đang chạy để kiểm tra API, chạy `flutter test test/admin_deal_sync_test.dart` trong `apps/mobile` để kiểm tra widget, và dùng target `integration_test/admin_deals_test.dart` trong lệnh `flutter drive` ở mục **Smoke test tự động** để kiểm tra end-to-end trên Chrome.

## Kiểm tra chơi thử sự kiện có thưởng

Chạy `docker compose up --build --wait` ở thư mục gốc để khởi động API, migration và dữ liệu mẫu của các sự kiện có thưởng. Mở Flutter web từ `apps/mobile` và truy cập `http://127.0.0.1:8080` trong Chrome.

```powershell
cd apps/mobile
flutter run -d web-server --web-hostname=127.0.0.1 --web-port=8080 --no-web-resources-cdn
```

Dữ liệu mẫu khởi tạo sẵn ba mục sự kiện để kiểm thử tái lập đầy đủ các trạng thái:
- **Vòng quay săn sale mẫu** (`vong-quay-san-sale-mau`, **Đang mở**, dùng **Thể lệ mẫu được duyệt cho bản thử** `v1`, múi giờ `Asia/Ho_Chi_Minh`, `2` lượt mỗi ngày chiến dịch, gồm 3 kết quả mock: **Thưởng 15 điểm khả dụng** `+15` điểm, **Giải may mắn 30 điểm khả dụng** `+30` điểm và **Chúc may mắn lần sau** `0` điểm).
- **Lắc hộp quà cuối tuần mẫu** (`lac-hop-qua-cuoi-tuan-mau`, **Đã hết kỳ**, dùng **Thể lệ mẫu được duyệt cho bản thử** `v1`) để tái lập ngay ca sự kiện đã kết thúc kỳ tham gia.
- **Túi Thần Tài** (`tui-than-tai`, **Chờ đối chiếu**) giữ trạng thái **Chờ đối chiếu cơ chế trước khi dùng thể lệ thật** (chặn mở thưởng cho đến khi đối chiếu xong nguồn lượt chơi, lịch mở, hạn mức tồn thưởng và cách trao giải).

1. Từ Trang chủ ở chế độ khách, bấm **Sự kiện có thưởng → Đăng nhập thử → Tài khoản A**. Kiểm tra thẻ **Vòng quay săn sale mẫu** hiển thị **Thể lệ mẫu được duyệt cho bản thử**, múi giờ `Asia/Ho_Chi_Minh` và `Lượt khả dụng hôm nay: 2/2 lượt`.
2. Kiểm tra **ca thành công** và **ca phát lại không ghi trùng điểm thưởng**:
   - Chọn chip kết quả mock **Thưởng 15 điểm khả dụng (+15 điểm)** (hoặc giữ **Theo lượt mẫu (Auto)**) rồi bấm **Chơi thử nhận thưởng**. Màn hình ghi nhận `SKCT-1` trúng `+15 điểm khả dụng`, lượt còn lại giảm xuống `1/2 lượt` và dòng thưởng xuất hiện trong **Lịch sử lượt chơi và phần thưởng**.
   - Bấm **Phát lại lượt vừa chơi** để gửi lại đúng `requestId` vừa thực hiện: hệ thống trả về thông báo phát lại `SKCT-1`, giữ nguyên `1/2 lượt` còn lại và không tạo thêm bút toán trùng.
3. Kiểm tra **lượt 0 điểm** và **ca hết lượt**:
   - Chọn chip **Chúc may mắn lần sau (0 điểm)** rồi bấm **Chơi thử nhận thưởng**: lịch sử thêm lượt `2/2` (`0 điểm thưởng · Không phát sinh bút toán`) và chuyển sang `0/2 lượt`.
   - Bấm **Thử chơi khi hết lượt**: máy chủ từ chối với lý do đã dùng hết `2/2` lượt trong ngày chiến dịch và báo thời điểm mở lượt ngày mới.
4. Kiểm tra **ca hết kỳ** và **Túi Thần Tài chờ đối chiếu cơ chế**:
   - Chọn chip **Lắc hộp quà cuối tuần mẫu (Đã hết kỳ)** rồi bấm **Thử chơi sự kiện hết kỳ**: máy chủ báo sự kiện đã kết thúc kỳ tham gia, không phát sinh lượt chơi hay điểm thưởng.
   - Chọn chip **Túi Thần Tài (Chờ đối chiếu)** rồi bấm **Kiểm tra trạng thái Túi Thần Tài**: màn hình hiển thị rõ cơ chế của **Túi Thần Tài** cần đối chiếu trước khi dùng thể lệ thật.
5. Bấm **Mở Ví điểm** để đối chiếu số dư tăng đúng **+15 điểm khả dụng** và mục **Lịch sử điểm** chỉ có đúng **1** bút toán `Sự kiện có thưởng SKCT-… · Vòng quay săn sale mẫu` (không ghi trùng khi phát lại, không ghi dòng 0 điểm). Chạm vào bút toán để mở lại màn **Sự kiện có thưởng**.

Để kiểm tra thêm bằng PowerShell cho các ca **đua song song trên cùng `requestId` / lượt cuối**, **sang ngày mới đặt lại lượt**, **khóa phiên bản thể lệ mẫu (`v1` sang `v2`)**, **chuyển sự kiện đang mở sang hết kỳ bằng `mock-clock`** và **chặn kích hoạt Túi Thần Tài**, chạy khi API local đang chạy:

```powershell
$api = 'http://127.0.0.1:3000'
function New-DemoHeaders($credential) {
  $s = Invoke-RestMethod "$api/auth/session" -Method Post -ContentType 'application/json' -Body (@{ credential = $credential } | ConvertTo-Json)
  @{ Authorization = "Bearer $($s.token)" }
}
$memberC = New-DemoHeaders 'demo-c'
$support = New-DemoHeaders 'demo-support'

# Đặt đồng hồ tại 2026-12-07T08:00:00Z và khôi phục cấu hình sự kiện mẫu mặc định
Invoke-RestMethod "$api/loyalty/reward-events/mock-event" -Headers $support -Method Post -ContentType 'application/json' -Body '{"reset":true}' | Out-Null
Invoke-RestMethod "$api/loyalty/mock-clock" -Headers $support -Method Post -ContentType 'application/json' -Body '{"at":"2026-12-07T08:00:00Z"}' | Out-Null

# Ca thành công (lượt 1 trúng +30 điểm) và phát lại cùng requestId -> played rồi replayed (chỉ 1 bút toán Ví điểm)
$req1 = [guid]::NewGuid().ToString()
$body1 = @{ requestId = $req1; mockOutcome = 'bonus_30' } | ConvertTo-Json
(Invoke-RestMethod "$api/loyalty/reward-events/vong-quay-san-sale-mau/play" -Headers $memberC -Method Post -ContentType 'application/json' -Body $body1).outcome
(Invoke-RestMethod "$api/loyalty/reward-events/vong-quay-san-sale-mau/play" -Headers $memberC -Method Post -ContentType 'application/json' -Body $body1).outcome

# Dùng nốt lượt 2 rồi gọi thêm lượt 3 -> out_of_turns
$body2 = @{ requestId = [guid]::NewGuid().ToString(); mockOutcome = 'good_luck' } | ConvertTo-Json
(Invoke-RestMethod "$api/loyalty/reward-events/vong-quay-san-sale-mau/play" -Headers $memberC -Method Post -ContentType 'application/json' -Body $body2).outcome
$body3 = @{ requestId = [guid]::NewGuid().ToString(); mockOutcome = 'bonus_15' } | ConvertTo-Json
(Invoke-RestMethod "$api/loyalty/reward-events/vong-quay-san-sale-mau/play" -Headers $memberC -Method Post -ContentType 'application/json' -Body $body3) | Select-Object outcome, eligible, reason

# Ca hết kỳ (trên sự kiện mẫu đã kết thúc kỳ) và ca Túi Thần Tài chờ đối chiếu cơ chế
(Invoke-RestMethod "$api/loyalty/reward-events/lac-hop-qua-cuoi-tuan-mau/play" -Headers $memberC -Method Post -ContentType 'application/json' -Body (@{ requestId = [guid]::NewGuid().ToString() } | ConvertTo-Json)) | Select-Object outcome, eligible, reason
(Invoke-RestMethod "$api/loyalty/reward-events/tui-than-tai/play" -Headers $memberC -Method Post -ContentType 'application/json' -Body (@{ requestId = [guid]::NewGuid().ToString() } | ConvertTo-Json)) | Select-Object outcome, eligible, reason

# Đặt lại đồng hồ thật và thể lệ mẫu mặc định sau khi thử
Invoke-RestMethod "$api/loyalty/mock-clock" -Headers $support -Method Post -ContentType 'application/json' -Body '{"at":null}' | Out-Null
Invoke-RestMethod "$api/loyalty/reward-events/mock-event" -Headers $support -Method Post -ContentType 'application/json' -Body '{"reset":true}' | Out-Null
```

Chạy `npm run build` rồi `node --test services/api/loyalty/reward-events.test.cjs` khi API đang chạy để kiểm tra API, chạy `flutter test test/reward_events_test.dart` trong `apps/mobile` để kiểm tra widget, và dùng target `integration_test/reward_events_test.dart` trong lệnh `flutter drive` ở mục **Smoke test tự động** để kiểm tra end-to-end trên Chrome.

## Kiểm tra chia sẻ deal có thưởng và Bảng vàng

Chạy `docker compose up --build --wait` ở thư mục gốc để khởi động API, migration và dữ liệu chiến dịch chia sẻ deal mẫu. Mở Flutter web từ `apps/mobile` và truy cập `http://127.0.0.1:8080` trong Chrome.

```powershell
cd apps/mobile
flutter run -d web-server --web-hostname=127.0.0.1 --web-port=8080 --no-web-resources-cdn
```

Dữ liệu mẫu khởi tạo sẵn hai chiến dịch để kiểm thử bật/tắt và xếp hạng theo từng chiến dịch:
- **Bảng vàng chia sẻ deal Đợt 1** (`bang-vang-dot-1`, **Đang bật**, thể lệ `v1`, múi giờ `Asia/Ho_Chi_Minh`): người nhận khác người chia sẻ mở link khi chiến dịch đang bật và hoàn thành đơn đối soát duyệt từ `100` điểm trở lên trong vòng `3 ngày (72 giờ)` giúp người chia sẻ nhận **+40 điểm khả dụng / đơn đủ điều kiện**.
- **Chiến dịch chia sẻ Flash Sale mẫu** (`bang-vang-dot-mau-tat`, **Đang tắt**, thể lệ `v1`) kèm mã chia sẻ mẫu `SHARE-TAT-MAU`.

1. Từ Trang chủ ở chế độ khách, mở deal **Bình giữ nhiệt**, bấm **Chia sẻ nhận thưởng → Đăng nhập thử → Tài khoản A**.
2. Kiểm tra dữ liệu mẫu **chiến dịch đang tắt**: chọn chip **Chiến dịch chia sẻ Flash Sale mẫu (Đang tắt)**, bấm **Tạo link chia sẻ** rồi nhập `SHARE-TAT-MAU` vào ô **Nhập mã hoặc dán link chia sẻ deal** và bấm **Mở link chia sẻ**. Cả hai thao tác đều báo chiến dịch đang tắt và không ghi nhận lượt mở tính thưởng.
3. Chọn lại **Bảng vàng chia sẻ deal Đợt 1 (Đang bật)**, nhập `DEAL-A1` (hoặc để trống để hệ thống cấp tự động) rồi bấm **Tạo link chia sẻ**. Dán `http://127.0.0.1:8080/#/share/DEAL-A1` vào mục **Mở link chia sẻ nhận deal** ngay trên phiên **Tài khoản A** để kiểm tra thông báo chặn tự mở link (`Không tính thưởng khi bạn tự mở liên kết chia sẻ của chính mình.`).
4. Kiểm tra **tách lượt mở link khỏi đơn đủ điều kiện**: quay về Trang chủ, chọn **Đăng xuất → Đăng nhập thử → Tài khoản B**, mở **Chia sẻ deal & Bảng vàng**:
   - Chọn **Tai nghe Bluetooth**, nhập `DEAL-B1` rồi bấm **Tạo link chia sẻ** để đưa thêm **Tài khoản B** lên **Bảng vàng**.
   - Dán `http://127.0.0.1:8080/#/share/DEAL-A1` vào mục **Mở link chia sẻ nhận deal** rồi bấm **Mở link chia sẻ** (hoặc mở trực tiếp địa chỉ `http://127.0.0.1:8080/#/share/DEAL-A1`). Trên **Bảng vàng**, dòng của **Tài khoản A** tăng `Lượt mở link: 1` nhưng vẫn giữ `Đơn đủ điều kiện: 0 · Điểm thưởng: +0 điểm khả dụng`.
5. Kiểm tra **đơn được tính một lần** và **xếp hạng khớp tiến độ cùng kết quả đối soát**:
   - Trong thẻ **Deal đã mở từ link chia sẻ** (`Bình giữ nhiệt`), bấm **Mua deal qua link chia sẻ → Xác nhận → Mô phỏng đơn khớp hai dòng**. Quay lại **Chia sẻ deal & Bảng vàng** để kiểm tra tiến độ `Đơn chờ đối soát: 1` và `Đơn đủ điều kiện: 0`.
   - Bấm **Mở Ví điểm**, lần lượt mở cả hai dòng thuộc cùng mã đơn (`Bình giữ nhiệt` `120` điểm và `Phụ kiện mẫu` `30` điểm) rồi bấm **Mô phỏng duyệt điểm** cho từng dòng.
   - Quay về Trang chủ, chọn **Đăng xuất → Đăng nhập thử → Tài khoản A**, mở **Chia sẻ deal & Bảng vàng**: kiểm tra **Hạng #1 · Tài khoản A (Bạn)** ghi nhận đúng **`1` đơn đủ điều kiện** và **`+40 điểm khả dụng`** (không cộng trùng cho dòng thứ hai của cùng mã đơn). Bấm **Mở Ví điểm** để đối chiếu đúng **1** bút toán `+40 điểm khả dụng` (`Chia sẻ deal CSDL-… · Bình giữ nhiệt`) và chạm vào bút toán để quay lại màn **Bảng vàng**.
   - Nếu trên phiên **Tài khoản B** tiếp tục bấm **Mô phỏng hoàn dòng này** cho dòng `Bình giữ nhiệt` (`120` điểm), điểm duyệt của đơn giảm xuống dưới ngưỡng `100` điểm nên hệ thống tự động thu hồi `-40` điểm thưởng chia sẻ và cập nhật lại thứ hạng trên **Bảng vàng** khớp kết quả đối soát.

Để kiểm tra thêm thao tác **bật/tắt động chiến dịch đang chạy**, **khóa phiên bản thể lệ / quá thời hạn ghi nhận** và **chống cộng trùng khi phát lại sự kiện đối soát**, chạy PowerShell khi API local đang chạy:

```powershell
$api = 'http://127.0.0.1:3000'
function New-DemoHeaders($credential) {
  $s = Invoke-RestMethod "$api/auth/session" -Method Post -ContentType 'application/json' -Body (@{ credential = $credential } | ConvertTo-Json)
  @{ Authorization = "Bearer $($s.token)" }
}
$sharerA = New-DemoHeaders 'demo-a'
$buyerC = New-DemoHeaders 'demo-c'
$support = New-DemoHeaders 'demo-support'

# Đảm bảo Tài khoản A có link chia sẻ cho Bình giữ nhiệt
$link = (Invoke-RestMethod "$api/loyalty/deal-shares/links" -Headers $sharerA -Method Post -ContentType 'application/json' -Body '{"offerId":"thermos"}').link

# Tạm tắt chiến dịch bang-vang-dot-1 -> lượt mở mới trả về campaign_disabled (eligible = False)
Invoke-RestMethod "$api/loyalty/deal-shares/mock-campaign" -Headers $support -Method Post -ContentType 'application/json' -Body '{"campaignKey":"bang-vang-dot-1","enabled":false}' | Out-Null
Invoke-RestMethod "$api/loyalty/deal-shares/open" -Headers $buyerC -Method Post -ContentType 'application/json' -Body (@{ codeOrUrl = $link.shareUrl } | ConvertTo-Json) | Select-Object outcome, eligible, reason

# Bật lại chiến dịch với thể lệ v2 (hạn ghi nhận 1 giờ, thưởng +65 điểm) và kiểm tra ca quá hạn ghi nhận
Invoke-RestMethod "$api/loyalty/mock-clock" -Headers $support -Method Post -ContentType 'application/json' -Body '{"at":"2026-12-06T08:00:00Z"}' | Out-Null
$v2Body = @{
  campaignKey = 'bang-vang-dot-1'
  enabled = $true
  rule = @{ timeZone = 'Asia/Ho_Chi_Minh'; minOrderPoints = 80; sharerRewardPoints = 65; attributionHours = 1; maxRewardedOrdersPerSharer = 50 }
} | ConvertTo-Json -Depth 4
Invoke-RestMethod "$api/loyalty/deal-shares/mock-campaign" -Headers $support -Method Post -ContentType 'application/json' -Body $v2Body | Out-Null
$open = (Invoke-RestMethod "$api/loyalty/deal-shares/open" -Headers $buyerC -Method Post -ContentType 'application/json' -Body (@{ codeOrUrl = $link.shareUrl } | ConvertTo-Json)).open

# Dời đồng hồ sang 09:05Z (quá hạn 1 giờ) trước khi tạo đơn -> đơn chuyển sang expired (0 điểm thưởng)
Invoke-RestMethod "$api/loyalty/mock-clock" -Headers $support -Method Post -ContentType 'application/json' -Body '{"at":"2026-12-06T09:05:00Z"}' | Out-Null
$preview = Invoke-RestMethod "$api/affiliate/preview" -Method Post -ContentType 'application/json' -Body '{"offerId":"thermos"}'
$click = Invoke-RestMethod "$api/affiliate/clicks" -Headers $buyerC -Method Post -ContentType 'application/json' -Body (@{ offerId = 'thermos'; requestId = $preview.requestId; expectedProductUrl = $preview.productUrl; shareOpenId = $open.id } | ConvertTo-Json)
$order = Invoke-RestMethod "$api/affiliate/clicks/$($click.id)/mock-orders" -Headers $buyerC -Method Post -ContentType 'application/json' -Body '{"scenario":"matched"}'
$line = ((Invoke-RestMethod "$api/account/points-wallet" -Headers $buyerC).orders | Where-Object { $_.orderNumber -eq $order.orderNumber })[0]
Invoke-RestMethod "$api/affiliate/orders/$($line.id)/mock-settlement" -Headers $buyerC -Method Post -ContentType 'application/json' -Body '{"scenario":"approved"}' | Out-Null
(Invoke-RestMethod "$api/loyalty/deal-shares/order-events" -Headers $buyerC -Method Post -ContentType 'application/json' -Body (@{ orderLineId = $line.id } | ConvertTo-Json)).update | Select-Object orderNumber, outcome, state, netAwardedPoints, note

# Đặt lại đồng hồ thật và cấu hình chiến dịch mặc định sau khi thử
Invoke-RestMethod "$api/loyalty/mock-clock" -Headers $support -Method Post -ContentType 'application/json' -Body '{"at":null}' | Out-Null
Invoke-RestMethod "$api/loyalty/deal-shares/mock-campaign" -Headers $support -Method Post -ContentType 'application/json' -Body '{"reset":true}' | Out-Null
```

Chạy `npm run build` rồi `node --test services/api/loyalty/deal-shares.test.cjs` khi API đang chạy để kiểm tra API, chạy `flutter test test/deal_shares_test.dart` trong `apps/mobile` để kiểm tra widget, và dùng target `integration_test/deal_shares_test.dart` trong lệnh `flutter drive` ở mục **Smoke test tự động** để kiểm tra end-to-end trên Chrome.

## Kiểm tra giới thiệu bạn bè

Chạy `docker compose up --build --wait` ở thư mục gốc để khởi động API, migration và dữ liệu giới thiệu bạn bè mẫu. Mở Flutter web từ `apps/mobile` và truy cập `http://127.0.0.1:8080` trong Chrome.

```powershell
cd apps/mobile
flutter run -d web-server --web-hostname=127.0.0.1 --web-port=8080 --no-web-resources-cdn
```

Thể lệ mặc định (`v1`, múi giờ `Asia/Ho_Chi_Minh`) yêu cầu người được giới thiệu hoàn thành `1` đơn được sàn đối soát duyệt từ `100` điểm trở lên trong vòng `7 ngày (168 giờ)` kể từ lúc nhập mã, thưởng **+50 điểm khả dụng** cho người giới thiệu và **+30 điểm khả dụng** cho người được giới thiệu, đồng thời cung cấp sẵn mã mẫu quá hạn `NOTI-HET-HAN`.

1. Từ Trang chủ ở chế độ khách, chọn **Giới thiệu bạn bè → Đăng nhập thử → Tài khoản A**. Trong mục **Mã giới thiệu của bạn**, nhập `BANBE-A1` (hoặc để trống để tạo tự động) rồi bấm **Tạo mã giới thiệu**.
2. Ngay trên màn của **Tài khoản A**, kiểm tra hai ca từ chối tại mục **Nhập mã giới thiệu**:
   - Nhập `BANBE-A1` rồi bấm **Áp dụng mã giới thiệu**: app báo **Không thể nhập mã giới thiệu của chính bạn.** (ca tự giới thiệu).
   - Nhập `NOTI-HET-HAN` rồi bấm **Áp dụng mã giới thiệu**: app báo **Mã giới thiệu này đã hết hạn áp dụng.** (ca mã quá hạn).
3. Quay về Trang chủ, chọn **Đăng xuất → Đăng nhập thử → Tài khoản B**, mở **Giới thiệu bạn bè**, nhập `BANBE-A1` rồi bấm **Áp dụng mã giới thiệu**. Kiểm tra **Lượt giới thiệu** khóa **Thể lệ v1 (đã khóa)** và tiến độ `0/1 · Đang chờ đơn hợp lệ`.
4. Kiểm tra ca **đơn không đạt điều kiện**: bấm **Tạo đơn mua mẫu**, dán link Lazada `https://www.lazada.vn/products/noti-tai-nghe-i2002.html` (`80` điểm), chọn **Xem trước → Xác nhận → Mô phỏng đơn khớp → Mở Ví điểm**, mở đơn Lazada rồi bấm **Mô phỏng duyệt điểm** (hoặc **Mô phỏng từ chối điểm**). Mở lại **Giới thiệu bạn bè**: tiến độ giữ ở `0/1 · Đang chờ đơn hợp lệ` kèm ghi chú `80/100 điểm duyệt — chưa đạt điều kiện đơn hợp lệ của thể lệ v1`.
5. Kiểm tra ca **đơn hợp lệ, đúng bên được thưởng và ghi một lần**: bấm **Tạo đơn mua mẫu**, dán link Shopee `https://shopee.vn/product/1001/2001` (`120` điểm), chọn **Xem trước → Xác nhận → Mô phỏng đơn khớp → Mở Ví điểm**, mở đơn Shopee rồi bấm **Mô phỏng duyệt điểm**.
   - Trong **Ví điểm** của **Tài khoản B**, kiểm tra chỉ có đúng **1** bút toán `+30 điểm khả dụng` (`Giới thiệu bạn bè GTBB-… · Nhập mã BANBE-A1`). Chạm vào bút toán để mở lại màn **Giới thiệu bạn bè** với trạng thái `1/1 · Đã nhận thưởng (+30 điểm khả dụng)`.
   - Đăng xuất và đăng nhập **Tài khoản A**, mở **Giới thiệu bạn bè** và **Mở Ví điểm** để đối chiếu đúng **1** bút toán `+50 điểm khả dụng` (`Giới thiệu bạn bè GTBB-… · Người giới thiệu (BANBE-A1)`).

Để kiểm tra thêm ca **quá hạn hoàn thành đơn**, **khóa phiên bản thể lệ khi đổi sang thể lệ chỉ thưởng một bên (`v2`)** và **chống cộng trùng khi phát lại sự kiện**, chạy PowerShell khi API local đang chạy:

```powershell
$api = 'http://127.0.0.1:3000'
function New-DemoHeaders($credential) {
  $s = Invoke-RestMethod "$api/auth/session" -Method Post -ContentType 'application/json' -Body (@{ credential = $credential } | ConvertTo-Json)
  @{ Authorization = "Bearer $($s.token)" }
}
$inviterA = New-DemoHeaders 'demo-a'
$inviteeC = New-DemoHeaders 'demo-c'
$support = New-DemoHeaders 'demo-support'

# Đảm bảo Tài khoản A đã có mã giới thiệu
$codeA = (Invoke-RestMethod "$api/loyalty/referrals/code" -Headers $inviterA -Method Post -ContentType 'application/json' -Body '{}').myCode.code

# Phát hành thể lệ v2: hạn hoàn thành 1 giờ, CHỈ thưởng người giới thiệu +65 điểm (người được giới thiệu 0 điểm)
Invoke-RestMethod "$api/loyalty/mock-clock" -Headers $support -Method Post -ContentType 'application/json' -Body '{"at":"2026-12-05T08:00:00Z"}' | Out-Null
$ruleV2 = @{
  title = 'Giới thiệu bạn bè v2'
  timeZone = 'Asia/Ho_Chi_Minh'
  targetOrders = 1
  minOrderPoints = 80
  completionHours = 1
  inviterRewardPoints = 65
  inviteeRewardPoints = 0
} | ConvertTo-Json
Invoke-RestMethod "$api/loyalty/referrals/mock-rule" -Headers $support -Method Post -ContentType 'application/json' -Body $ruleV2 | Out-Null

# Tài khoản C nhập mã của A dưới v2 (hạn 09:00Z), sau đó đồng hồ sang 09:05Z -> chuyển sang expired (0 điểm dù sau đó có đơn duyệt)
Invoke-RestMethod "$api/loyalty/referrals/apply" -Headers $inviteeC -Method Post -ContentType 'application/json' -Body (@{ code = $codeA } | ConvertTo-Json) | Out-Null
Invoke-RestMethod "$api/loyalty/mock-clock" -Headers $support -Method Post -ContentType 'application/json' -Body '{"at":"2026-12-05T09:05:00Z"}' | Out-Null
(Invoke-RestMethod "$api/loyalty/referrals" -Headers $inviteeC).invitedBy | Select-Object referralCode, ruleVersion, state, lastNote

# Đặt lại đồng hồ thật và thể lệ mặc định v1 sau khi thử
Invoke-RestMethod "$api/loyalty/mock-clock" -Headers $support -Method Post -ContentType 'application/json' -Body '{"at":null}' | Out-Null
Invoke-RestMethod "$api/loyalty/referrals/mock-rule" -Headers $support -Method Post -ContentType 'application/json' -Body '{"reset":true}' | Out-Null
```

Chạy `npm run build` rồi `node --test services/api/loyalty/referrals.test.cjs` khi API đang chạy để kiểm tra API, chạy `flutter test test/referrals_test.dart` trong `apps/mobile` để kiểm tra widget, và dùng target `integration_test/referrals_test.dart` trong lệnh `flutter drive` ở mục **Smoke test tự động** để kiểm tra end-to-end trên Chrome.

## Kiểm tra nhiệm vụ cộng đồng có minh chứng

Chạy `docker compose up --build --wait` ở thư mục gốc để khởi động API, migration và dữ liệu nhiệm vụ cộng đồng mẫu. Mở Flutter web từ `apps/mobile` và truy cập `http://127.0.0.1:8080` trong Chrome.

```powershell
cd apps/mobile
flutter run -d web-server --web-hostname=127.0.0.1 --web-port=8080 --no-web-resources-cdn
```

Thể lệ mặc định (`v1`, múi giờ `Asia/Ho_Chi_Minh`) cho phép thành viên tạo nhiệm vụ cộng đồng mới (`+25` điểm khả dụng cho mỗi hồ sơ duyệt đạt) và cung cấp sẵn 3 nhiệm vụ mẫu: **Kiểm tra mã giảm giá Shopee Mall** (`+45` điểm), **Quay video hoặc chụp ảnh xác nhận deal Lazada** (`+60` điểm) và **Xác minh deal túi tote cuối tuần** (mẫu **Đã hết hạn**, không cho nhận). Minh chứng nhận tệp riêng tư JPG, PNG hoặc MP4 tối đa 5 MiB.

1. Từ Trang chủ ở chế độ khách, chọn **Nhiệm vụ cộng đồng → Đăng nhập thử → Tài khoản A**. Chuyển sang bộ lọc **Đã hết hạn** để kiểm tra **Xác minh deal túi tote cuối tuần** hiển thị trạng thái **Đã hết hạn**, rồi quay về **Đang mở**.
2. Bấm **Tạo nhiệm vụ cộng đồng**, nhập tiêu đề, mô tả, điều kiện minh chứng, liên kết `https://shopee.vn/product/1001/2001`, giữ hạn **Sau 48 giờ** rồi bấm **Đăng nhiệm vụ cộng đồng**. Kiểm tra thẻ mới xuất hiện trong **Nhiệm vụ tôi tạo** và nút **Nhiệm vụ của bạn** ngăn người tạo tự nhận việc của mình.
3. Quay về Trang chủ, chọn **Đăng xuất → Đăng nhập thử → Tài khoản B**, mở lại **Nhiệm vụ cộng đồng** và bấm **Nhận nhiệm vụ** trên nhiệm vụ vừa do Tài khoản A tạo (ghi lại mã `HSNV-…`).
4. Trên màn **Chi tiết nhiệm vụ cộng đồng**, bấm **Chọn ảnh hoặc video**, chọn video `apps/mobile/assets/offers/thermos.mp4`, bật **Mô phỏng tải lên lỗi một lần** rồi bấm **Gửi minh chứng**. Kiểm tra thông báo lỗi giữ nguyên tệp đã chọn, sau đó bấm **Thử tải lại**. Chạm vào tệp `thermos.mp4` trong mục **Minh chứng đã nộp** để kiểm tra quyền tải minh chứng riêng tư của người nộp.
5. Mở PowerShell khi API local đang chạy để kiểm tra phân quyền xem bằng chứng (`200` cho Hỗ trợ, `404` cho Tài khoản A dù A là người tạo nhiệm vụ) và yêu cầu **Cần bổ sung minh chứng**:

```powershell
$api = 'http://127.0.0.1:3000'
function New-DemoHeaders($credential) {
  $s = Invoke-RestMethod "$api/auth/session" -Method Post -ContentType 'application/json' -Body (@{ credential = $credential } | ConvertTo-Json)
  @{ Authorization = "Bearer $($s.token)" }
}
$creatorA = New-DemoHeaders 'demo-a'
$claimerB = New-DemoHeaders 'demo-b'
$support = New-DemoHeaders 'demo-support'

$claim = (Invoke-RestMethod "$api/loyalty/community-missions" -Headers $claimerB).myClaims | Select-Object -First 1
$claimUrl = "$api/loyalty/community-missions/claims/$($claim.id)"
$detail = Invoke-RestMethod $claimUrl -Headers $claimerB
$evidenceUrl = "$claimUrl/evidence/$($detail.evidence[0].id)"

# Hỗ trợ đọc được minh chứng (200), còn Tài khoản A bị chặn (404)
(Invoke-WebRequest $evidenceUrl -Headers $support -UseBasicParsing).StatusCode
try { Invoke-WebRequest $evidenceUrl -Headers $creatorA -UseBasicParsing } catch { [int]$_.Exception.Response.StatusCode }

# Chuyển sang Đang kiểm tra rồi yêu cầu bổ sung minh chứng
Invoke-RestMethod "$claimUrl/mock-review" -Headers $support -Method Post | Out-Null
$reqBody = @{ note = 'Vui lòng bổ sung thêm ảnh chụp rõ dòng giảm giá.' } | ConvertTo-Json
Invoke-RestMethod "$claimUrl/mock-request-evidence" -Headers $support -Method Post -ContentType 'application/json' -Body $reqBody | Out-Null
```

6. Quay lại app (phiên **Tài khoản B**), bấm **Làm mới hồ sơ nhiệm vụ**. Khi hiện **Cần bổ sung minh chứng**, bấm **Chọn minh chứng bổ sung**, chọn ảnh `apps/mobile/assets/offers/thermos.jpg` rồi bấm **Gửi minh chứng bổ sung**. Chạm vào ảnh vừa nộp để xem hộp thoại xem trước.
7. Trong cùng cửa sổ PowerShell, duyệt hồ sơ hai lần liên tiếp để kiểm chứng chống cộng trùng thưởng, đồng thời kiểm tra ca **hết hạn** bằng `mock-clock`:

```powershell
# Duyệt lặp 2 lần chỉ tạo đúng 1 bút toán thưởng +25 điểm khả dụng
$approveBody = @{ outcome = 'approved'; message = 'Đã xác minh đầy đủ video và ảnh bổ sung.' } | ConvertTo-Json
$first = Invoke-RestMethod "$claimUrl/mock-decision" -Headers $support -Method Post -ContentType 'application/json' -Body $approveBody
$replay = Invoke-RestMethod "$claimUrl/mock-decision" -Headers $support -Method Post -ContentType 'application/json' -Body $approveBody
$wallet = Invoke-RestMethod "$api/account/points-wallet" -Headers $claimerB
@($wallet.entries | Where-Object { $_.communityMissionClaimId -eq $claim.id }).Count

# Kiểm tra ca nhận nhiệm vụ nhưng để quá hạn nộp minh chứng -> chuyển sang expired (0 điểm)
Invoke-RestMethod "$api/loyalty/mock-clock" -Headers $support -Method Post -ContentType 'application/json' -Body '{"at":"2026-12-05T09:00:00Z"}' | Out-Null
$shortReq = @{
  requestId = [guid]::NewGuid().ToString()
  title = 'Nhiệm vụ thử quá hạn 1 giờ'
  description = 'Kiểm tra tự động hết hạn khi quá giờ nộp minh chứng.'
  requirements = 'Ảnh chụp màn hình ưu đãi.'
  expiresAt = '2026-12-05T10:00:00Z'
} | ConvertTo-Json
$shortMission = (Invoke-RestMethod "$api/loyalty/community-missions" -Headers $creatorA -Method Post -ContentType 'application/json' -Body $shortReq).mission
$shortClaim = (Invoke-RestMethod "$api/loyalty/community-missions/$($shortMission.id)/claim" -Headers $claimerB -Method Post).claim
Invoke-RestMethod "$api/loyalty/mock-clock" -Headers $support -Method Post -ContentType 'application/json' -Body '{"at":"2026-12-05T10:05:00Z"}' | Out-Null
(Invoke-RestMethod "$api/loyalty/community-missions/claims/$($shortClaim.id)" -Headers $claimerB).status

# Đặt lại đồng hồ thật và thể lệ mặc định sau khi thử
Invoke-RestMethod "$api/loyalty/mock-clock" -Headers $support -Method Post -ContentType 'application/json' -Body '{"at":null}' | Out-Null
Invoke-RestMethod "$api/loyalty/community-missions/mock-rule" -Headers $support -Method Post -ContentType 'application/json' -Body '{"reset":true}' | Out-Null
```

8. Trên app, bấm **Làm mới hồ sơ nhiệm vụ** để thấy **Đã duyệt đạt** và **Phần thưởng +25 điểm khả dụng**, sau đó bấm **Kiểm tra trong Ví điểm** để đối chiếu đúng một bút toán `Nhiệm vụ cộng đồng HSNV-…` và chạm vào bút toán để mở lại hồ sơ.

Chạy `npm run build` rồi `node --test services/api/loyalty/community-missions.test.cjs` khi API đang chạy để kiểm tra API, chạy `flutter test test/community_missions_test.dart` trong `apps/mobile` để kiểm tra widget, và dùng target `integration_test/community_missions_test.dart` trong lệnh `flutter drive` ở mục **Smoke test tự động** để kiểm tra end-to-end trên Chrome.

## Kiểm tra nhiệm vụ hằng ngày và tiến độ

Chạy `docker compose up --build --wait` ở thư mục gốc để khởi động API, migration và dữ liệu nhiệm vụ mẫu. Mở Flutter web từ `apps/mobile` và truy cập `http://127.0.0.1:8080` trong Chrome.

```powershell
cd apps/mobile
flutter run -d web-server --web-hostname=127.0.0.1 --web-port=8080 --no-web-resources-cdn
```

Thể lệ nhiệm vụ mẫu mặc định (`v1`, múi giờ chiến dịch `Asia/Ho_Chi_Minh`) gồm hai nhiệm vụ hằng ngày: **Khám phá 2 deal còn hạn** (`+20` điểm khả dụng khi mở chi tiết 2 deal khác nhau còn hiệu lực) và **Đơn mua đủ chuẩn trong ngày** (`+35` điểm khả dụng khi có 1 đơn khớp được sàn đối soát duyệt từ `100` điểm trở lên).

1. Từ Trang chủ ở chế độ khách, chọn **Nhiệm vụ hằng ngày → Đăng nhập thử → Tài khoản A**. Bấm **Tham gia nhiệm vụ** trên cả hai thẻ **Khám phá 2 deal còn hạn** và **Đơn mua đủ chuẩn trong ngày** để khóa thể lệ `v1` và bắt đầu ghi nhận tiến độ (`0/2` và `0/1`).
2. Quay lại Trang chủ:
   - Mở **Bình giữ nhiệt**: thẻ tiến độ hiện `1/2 (chưa đủ điều kiện nhận thưởng)`.
   - Quay lại và mở lại **Bình giữ nhiệt** lần thứ hai: app báo sự kiện lặp (`1/2`), không cộng trùng tiến độ.
   - Chuyển sang tab **Đã hết hạn**, mở **Túi tote canvas**: app báo deal đã hết hạn nên không tính tiến độ (`1/2`).
   - Chuyển về **Còn hạn**, mở **Tai nghe Bluetooth**: nhiệm vụ hoàn thành `2/2` và cộng **+20 điểm khả dụng**. Mở thêm **Kem chống nắng SPF 50**: app báo nhiệm vụ đã hoàn thành (`2/2`) và không cộng thêm điểm thưởng.
3. Chọn **Xem nhiệm vụ → Tạo đơn mua mẫu**, dán link Lazada `https://www.lazada.vn/products/noti-tai-nghe-i2002.html` (`80` điểm), bấm **Xem trước → Xác nhận → Mô phỏng đơn khớp → Mở Ví điểm**, mở dòng đơn Lazada rồi bấm **Mô phỏng duyệt điểm**. Quay lại **Nhiệm vụ hằng ngày**: nhiệm vụ đơn vẫn ở `0/1 · Chưa đủ điều kiện` vì đơn chỉ đạt `80/100` điểm duyệt.
4. Bấm **Tạo đơn mua mẫu**, dán link Shopee `https://shopee.vn/product/1001/2001` (`120` điểm), chọn **Xem trước → Xác nhận → Mô phỏng đơn khớp → Mở Ví điểm**, mở dòng đơn Shopee rồi bấm **Mô phỏng duyệt điểm**. Ví điểm ghi nhận `+120` điểm đơn và tự động cộng đúng một bút toán **+35 điểm khả dụng** cho `Nhiệm vụ <ngày> · Đơn mua đủ chuẩn trong ngày` (cùng bút toán `+20` điểm của nhiệm vụ xem deal trước đó). Chạm vào bút toán nhiệm vụ để mở lại màn **Nhiệm vụ hằng ngày** và kiểm tra trạng thái **Đã nhận thưởng**.

Để kiểm tra ca hết hạn qua nửa đêm, thay đổi phiên bản thể lệ (`v1` sang `v2` giữ nguyên lượt đã bắt đầu) và sự kiện lặp bằng vai trò hỗ trợ mẫu, chạy PowerShell khi API local đang chạy:

```powershell
$api = 'http://127.0.0.1:3000'
function New-SessionHeaders($credential) {
  $s = Invoke-RestMethod "$api/auth/session" -Method Post -ContentType 'application/json' -Body (@{ credential = $credential } | ConvertTo-Json)
  @{ Authorization = "Bearer $($s.token)" }
}
$member = New-SessionHeaders 'demo-b'
$support = New-SessionHeaders 'demo-support'

# Ngày 2026-12-05 (Asia/Ho_Chi_Minh): tham gia nhiệm vụ xem deal dưới thể lệ v1 (mục tiêu 2 deal, +20 điểm), mới xem 1/2 deal
Invoke-RestMethod "$api/loyalty/missions/mock-rule" -Headers $support -Method Post -ContentType 'application/json' -Body '{"reset":true}' | Out-Null
Invoke-RestMethod "$api/loyalty/mock-clock" -Headers $support -Method Post -ContentType 'application/json' -Body '{"at":"2026-12-05T10:00:00Z"}' | Out-Null
$day1 = Invoke-RestMethod "$api/loyalty/missions/deal-explorer/join" -Headers $member -Method Post
(Invoke-RestMethod "$api/loyalty/missions/deal-views" -Headers $member -Method Post -ContentType 'application/json' -Body '{"offerId":"thermos"}').outcome
(Invoke-RestMethod "$api/loyalty/missions/deal-views" -Headers $member -Method Post -ContentType 'application/json' -Body '{"offerId":"thermos"}').outcome

# Sang 00:00:10 ngày 2026-12-06 theo Asia/Ho_Chi_Minh: lượt 1/2 của ngày cũ chuyển sang expired và chặn sự kiện trễ
Invoke-RestMethod "$api/loyalty/mock-clock" -Headers $support -Method Post -ContentType 'application/json' -Body '{"at":"2026-12-05T17:00:10Z"}' | Out-Null
$lateBody = @{ offerId = 'earbuds'; participationId = $day1.participation.id } | ConvertTo-Json
(Invoke-RestMethod "$api/loyalty/missions/deal-views" -Headers $member -Method Post -ContentType 'application/json' -Body $lateBody).outcome

# Bắt đầu deal-explorer ở ngày mới (khóa v1: 2 deal, +20 điểm), sau đó phát hành thể lệ v2
Invoke-RestMethod "$api/loyalty/missions/deal-explorer/join" -Headers $member -Method Post | Out-Null
$ruleV2 = @{
  title = 'Nhiệm vụ hằng ngày v2'
  timeZone = 'Asia/Ho_Chi_Minh'
  missions = @(
    @{ key = 'deal-explorer'; title = 'Khám phá 3 deal'; description = 'Xem 3 deal còn hạn.'; eventKind = 'deal_view'; targetCount = 3; rewardPoints = 40 },
    @{ key = 'qualifying-order'; title = 'Đơn mua từ 80 điểm'; description = 'Có 1 đơn duyệt từ 80 điểm.'; eventKind = 'qualifying_order'; targetCount = 1; minOrderPoints = 80; rewardPoints = 50 }
  )
} | ConvertTo-Json -Depth 5
Invoke-RestMethod "$api/loyalty/missions/mock-rule" -Headers $support -Method Post -ContentType 'application/json' -Body $ruleV2 | Out-Null

# deal-explorer đã bắt đầu vẫn giữ v1 (targetCount=2, rewardPoints=20), còn qualifying-order chưa bắt đầu nhận v2 (minOrderPoints=80, rewardPoints=50)
(Invoke-RestMethod "$api/loyalty/missions" -Headers $member).missions | Select-Object missionKey, ruleVersion, ruleLocked, targetCount, minOrderPoints, rewardPoints

# Đặt lại đồng hồ và thể lệ mặc định sau khi thử
Invoke-RestMethod "$api/loyalty/mock-clock" -Headers $support -Method Post -ContentType 'application/json' -Body '{"at":null}' | Out-Null
Invoke-RestMethod "$api/loyalty/missions/mock-rule" -Headers $support -Method Post -ContentType 'application/json' -Body '{"reset":true}' | Out-Null
```

Chạy `npm run build` rồi `node --test services/api/loyalty/daily-missions.test.cjs` khi API đang chạy để kiểm tra API, chạy `flutter test test/daily_missions_test.dart` trong `apps/mobile` để kiểm tra widget, và dùng target `integration_test/daily_missions_test.dart` trong lệnh `flutter drive` ở mục **Smoke test tự động** để kiểm tra end-to-end trên Chrome.

## Kiểm tra điểm danh và hạng thành viên

Chạy `docker compose up --build --wait` ở thư mục gốc để bật API, migration và dữ liệu thể lệ mẫu. Mở Flutter web từ `apps/mobile` và truy cập `http://127.0.0.1:8080` trong Chrome.

```powershell
cd apps/mobile
flutter run -d web-server --web-hostname=127.0.0.1 --web-port=8080 --no-web-resources-cdn
```

Thể lệ mẫu mặc định (`v1`) tính ngày và chu kỳ tuần Thứ Hai – Chủ Nhật (`YYYY-Www`) theo múi giờ chiến dịch `Asia/Ho_Chi_Minh`, gồm 7 mốc cơ bản `10, 15, 20, 25, 30, 35, 50` điểm và ba hạng thành viên theo điểm xét hạng: **Đồng** (từ `0` điểm, `+0` điểm), **Bạc** (từ `100` điểm, `+5` điểm) và **Vàng** (từ `250` điểm, `+15` điểm).

1. Từ Trang chủ ở chế độ khách, chọn **Điểm danh & hạng → Đăng nhập thử → Tài khoản A**. Kiểm tra **Hạng Đồng**, kỳ tuần hiện tại, múi giờ `Asia/Ho_Chi_Minh` và mốc **Ngày 1 · +10 điểm**.
2. Mở thêm cửa sổ ẩn danh tại `http://127.0.0.1:8080` (thiết bị 2), đăng nhập **Tài khoản A** và mở sẵn màn **Điểm danh & hạng**. Có thể đổi múi giờ trình duyệt trong Chrome DevTools → **Sensors** → **Location** (ví dụ Tokyo hoặc London) để kiểm tra ngày và kỳ vẫn giữ theo `Asia/Ho_Chi_Minh`.
3. Ở cửa sổ đầu, bấm **Điểm danh hôm nay** để nhận **+10 điểm khả dụng**. Chuyển sang cửa sổ ẩn danh chưa làm mới và bấm **Điểm danh hôm nay**: app báo tài khoản đã điểm danh hôm nay, chuyển sang **Đã nhận hôm nay** và không cộng thêm lần nhận. Bấm **Mở Ví điểm** để kiểm tra chỉ có một bút toán `Điểm danh <kỳ> · Ngày 1`.
4. Đăng xuất và đăng nhập **Tài khoản B**. Vào **Dán link**, nhập `https://shopee.vn/product/1001/2001`, chọn **Xem trước → Xác nhận → Mô phỏng đơn khớp → Mở Ví điểm**, mở đơn vừa tạo rồi bấm **Mô phỏng duyệt điểm** (`+120` điểm). Chọn **Điểm danh & hạng**, kiểm tra **Hạng Bạc · Đang áp dụng** (`Điểm xét hạng: 120 điểm`, quyền lợi `+5` điểm) và **Ngày 1 · +15 điểm**. Bấm **Điểm danh hôm nay**, rồi quay lại **Ví điểm** để đọc bút toán `+15 điểm khả dụng` (`10 điểm mốc ngày + 5 điểm hạng Bạc, thể lệ v1`).

Để kiểm tra ranh giới nửa đêm đổi kỳ tuần theo múi giờ chiến dịch và thay đổi phiên bản thể lệ bằng vai trò hỗ trợ mẫu, chạy PowerShell khi API local đang chạy:

```powershell
$api = 'http://127.0.0.1:3000'
function New-SessionHeaders($credential) {
  $s = Invoke-RestMethod "$api/auth/session" -Method Post -ContentType 'application/json' -Body (@{ credential = $credential } | ConvertTo-Json)
  @{ Authorization = "Bearer $($s.token)" }
}
$device1 = New-SessionHeaders 'demo-a'
$device2 = New-SessionHeaders 'demo-a'
$support = New-SessionHeaders 'demo-support'

# 23:59:50 Chủ nhật giờ Việt Nam (kỳ 2026-W49)
Invoke-RestMethod "$api/loyalty/mock-clock" -Headers $support -Method Post -ContentType 'application/json' -Body '{"at":"2026-12-06T16:59:50Z"}'
(Invoke-RestMethod "$api/loyalty/check-in" -Headers $device1 -Method Post).outcome
(Invoke-RestMethod "$api/loyalty/check-in" -Headers $device2 -Method Post).outcome

# 20 giây sau: vẫn 2026-12-06 theo UTC nhưng đã sang 00:00:10 Thứ hai 2026-12-07 (kỳ mới 2026-W50) theo Asia/Ho_Chi_Minh
Invoke-RestMethod "$api/loyalty/mock-clock" -Headers $support -Method Post -ContentType 'application/json' -Body '{"at":"2026-12-06T17:00:10Z"}'
(Invoke-RestMethod "$api/loyalty/check-in" -Headers $device1 -Method Post).checkIn

# Đặt lại đồng hồ và thể lệ mặc định sau khi thử
Invoke-RestMethod "$api/loyalty/mock-clock" -Headers $support -Method Post -ContentType 'application/json' -Body '{"at":null}' | Out-Null
Invoke-RestMethod "$api/loyalty/mock-rule" -Headers $support -Method Post -ContentType 'application/json' -Body '{"reset":true}' | Out-Null
```

Hai lần gọi ở `2026-W49` trả về `claimed` rồi `already_claimed`; sau mốc nửa đêm giờ Việt Nam, tài khoản nhận được `Ngày 1` của kỳ mới `2026-W50`.

Chạy `npm run build` rồi `node --test services/api/loyalty/loyalty.test.cjs` khi API đang chạy để kiểm tra API, chạy `flutter test test/loyalty_checkin_test.dart` trong `apps/mobile` để kiểm tra widget, và dùng target `integration_test/loyalty_checkin_test.dart` trong lệnh `flutter drive` ở mục **Smoke test tự động** để kiểm tra end-to-end trên Chrome.

## Kiểm tra widget Tạo link và Mở sàn mẫu

Chạy `docker compose up --build --wait` ở thư mục gốc để bật API local. Trong `apps/mobile`, cài bản debug bằng `flutter run -d <device-id>`. Với Android Emulator, thêm `--dart-define=API_BASE_URL=http://10.0.2.2:3000`. Với iOS Simulator chạy trên cùng máy với API, dùng URL mặc định. Mở Noti một lần để hệ điều hành nhận diện widget.

1. Trên Android, nhấn giữ màn hình chính, chọn **Widgets → Noti → Lối tắt Noti** rồi bấm **Add** hoặc kéo widget ra màn hình chính. Trên iOS, chọn **Sửa → Thêm tiện ích → Noti** và thêm widget cỡ vừa **Lối tắt Noti**.
2. Khi đang ở chế độ khách, đóng Noti khỏi màn hình đa nhiệm rồi chạm **Tạo link**. Màn **Tạo lượt mua giả lập** mở ra. Dán `https://shopee.vn/product/1001/2001`, chọn **Xem trước → Đăng nhập thử → Tài khoản A**. Kiểm tra link và phần xem trước vẫn giữ nguyên, rồi chọn **Xác nhận** để tạo lượt nhấp.
3. Quay về Trang chủ, chọn **Đăng xuất**, đóng Noti rồi chạm **Mở sàn mẫu**. Chọn **Đăng nhập thử → Tài khoản A**. Trình duyệt sẽ mở trang **Sàn mẫu** với dòng **Sàn: Shopee** từ API local. Quay lại màn hình chính và chạm lại hai nút khi Noti còn chạy để kiểm tra mở nóng.

Có thể gọi hai URL trực tiếp để kiểm tra điều hướng tách khỏi giao diện widget.

```sh
adb shell am start -a android.intent.action.VIEW -d noti://widget/create-link com.noti.noti_mobile
adb shell am start -a android.intent.action.VIEW -d noti://widget/marketplace com.noti.noti_mobile
xcrun simctl openurl booted noti://widget/create-link
xcrun simctl openurl booted noti://widget/marketplace
```

Chạy `flutter test test/widget_shortcuts_test.dart` trong `apps/mobile` để kiểm tra điều hướng mở lạnh/mở nóng và giữ tác vụ qua đăng nhập, và chạy `node --test services/api/affiliate/affiliate.test.cjs` khi API đang chạy để kiểm tra trang **Sàn mẫu** và luồng tạo lượt nhấp.

## Kiểm tra đồng hồ săn sale và lịch nhắc

Khởi động API và dữ liệu mẫu bằng `docker compose up --build --wait`. Trong `apps/mobile`, bật đồng hồ thử và mở `http://127.0.0.1:8080` trong Chrome.

```powershell
flutter run -d web-server --web-hostname=127.0.0.1 --web-port=8080 --no-web-resources-cdn --dart-define=NOTI_MOCK_SALE_CLOCK=true
```

1. Mở **Đồng hồ săn sale** từ Trang chủ. Kiểm tra giờ thiết bị và bộ đếm tới mốc sale mẫu lúc 12:00 giờ Việt Nam.
2. Chọn **Thêm lịch nhắc**, chọn **Tai nghe Bluetooth**, bấm **Sau 30 giây → Lưu lịch nhắc**, rồi bấm **Hủy lịch nhắc** trên dòng tai nghe.
3. Thêm lịch tương tự cho **Bình giữ nhiệt**. Bấm **+10 giây**, kiểm tra lịch vẫn đang đếm ngược, rồi chọn **Sửa lịch nhắc → Sau 30 giây → Lưu lịch nhắc** để dời mốc. Ghi lại giờ trên dòng lịch.
4. Tải lại trang bằng cùng hồ sơ Chrome và cùng địa chỉ, rồi mở lại **Đồng hồ săn sale**. Kiểm tra giờ hẹn đã lưu. Phần thời gian tăng bằng nút thử được đặt lại khi mở lại app.
5. Bấm **+1 phút**. Chỉ **Bình giữ nhiệt** xuất hiện trong **Thông báo lịch nhắc**. Chạm vào thông báo trong danh sách, nút **Mở deal** trên cảnh báo trong app hoặc thông báo hệ thống nếu đã cấp quyền. Cả ba mở chi tiết **Bình giữ nhiệt**. Tiến thêm một phút để kiểm tra lịch không phát lại.

Để kiểm tra đổi múi giờ, dùng **Chọn ngày** và **Chọn giờ** để đặt một lịch vào ngày mai. Đổi múi giờ trong Chrome DevTools → **Sensors** → **Location**, rồi tải lại trang. Giờ hiển thị đổi theo múi giờ mới, còn thời điểm đích và thời gian đếm ngược vẫn dựa trên cùng một mốc UTC.

Bản local lưu lịch trên thiết bị hoặc hồ sơ trình duyệt hiện tại. Khi app đang chạy, bộ hẹn kiểm tra mỗi giây. Nếu app đã đóng lúc đến hạn, lịch được xử lý khi mở lại.

Chạy `flutter test test/sale_reminders_test.dart` để kiểm tra mốc chính xác, lịch hủy và việc khôi phục. Với ChromeDriver đang chạy trên cổng 4444, dùng lệnh sau để thử luồng Flutter với API local.

```powershell
flutter drive -d web-server --web-hostname=127.0.0.1 --no-web-resources-cdn --dart-define=NOTI_MOCK_SALE_CLOCK=true --driver=test_driver/integration_test.dart --target=integration_test/sale_clock_test.dart
```

## Chạy trên máy local

Cài Docker với Docker Compose v2 và Flutter 3.50.1 stable. Dùng Chrome để chạy bản web. Docker chạy API, worker, PostgreSQL và Redis. Flutter chạy trên máy host. Lần đầu cần Internet để tải image và các gói phụ thuộc. Dữ liệu mẫu và tác vụ kiểm tra chạy cục bộ, không cần API key đối tác. [Docker Desktop cho Windows](https://docs.docker.com/desktop/setup/install/windows-install/) · [Flutter SDK](https://docs.flutter.dev/install/archive)

Từ thư mục gốc của repo, mở Docker rồi chạy các lệnh sau.

```powershell
docker compose up --build --wait
docker compose ps
Invoke-RestMethod http://127.0.0.1:3000/health | ConvertTo-Json -Depth 3
```

Compose đợi PostgreSQL sẵn sàng, chạy migration và seed Trang chủ, rồi khởi động API. API đọc PostgreSQL và trả về `status: ok` cùng bản ghi `Dữ liệu mẫu Noti`. Xem log bằng `docker compose logs migrate seed`.

Mở terminal khác ở thư mục gốc để chạy Flutter.

```powershell
cd apps/mobile
flutter pub get
flutter run -d chrome --web-hostname=127.0.0.1 --no-web-resources-cdn
```

Cuộn xuống và bấm **Kiểm tra kết nối**. App hiển thị **Dữ liệu mẫu Noti**, **Tác vụ Redis đã hoàn tất** và mã tác vụ. Chạy `docker compose logs worker --tail 20` từ thư mục gốc để đối chiếu mã tác vụ với log worker.

Với Android Emulator, chạy `flutter run -d <device-id> --dart-define=API_BASE_URL=http://10.0.2.2:3000`. Lấy mã thiết bị bằng `flutter devices`. Với Android nối USB, chạy `adb reverse tcp:3000 tcp:3000` rồi dùng URL mặc định của app.

Nếu cổng `3000` đang được dùng, đặt `$env:NOTI_API_PORT = '3001'` trước khi chạy Compose. Khi chạy Flutter web, thêm `--dart-define=API_BASE_URL=http://127.0.0.1:3001`.

## Kiểm tra Trang chủ và seed

Trang chủ mở ở **Còn hạn** và hiển thị deal cùng voucher. Trong **Lối tắt**, chọn **Shopee**, **Lazada** hoặc **TikTok Shop** và một danh mục để lọc. Bấm lại lối tắt đang chọn để bỏ lọc theo mục đó. Chọn **Đã hết hạn** để xem các ưu đãi đã kết thúc.

Từ thư mục gốc, chạy seed hai lần trên cùng cơ sở dữ liệu và xem danh mục trả về từ API.

```powershell
docker compose run --rm seed
docker compose run --rm seed
Invoke-RestMethod http://127.0.0.1:3000/home | ConvertTo-Json -Depth 5
```

Seed thêm các bản ghi còn thiếu theo ID cố định. Thời hạn tính từ lần tạo đầu tiên của từng ưu đãi và được giữ nguyên khi chạy lại.

Để thử trạng thái lỗi trên web, chạy `docker compose stop api` và tải lại Trang chủ. Chạy `docker compose start api`, chờ API sẵn sàng rồi bấm **Thử lại**.

## Kiểm tra đăng nhập thử và khôi phục phiên

Sau khi chạy `docker compose up --build --wait`, mở terminal ở thư mục gốc và chạy:

```powershell
cd apps/mobile
flutter run -d web-server --web-hostname=127.0.0.1 --web-port=8080 --no-web-resources-cdn
```

Mở `http://127.0.0.1:8080` trong Chrome. Khi thử mở lại app, dùng cùng hồ sơ Chrome và cùng địa chỉ để đọc phiên đã lưu.

1. Mở **Bình giữ nhiệt** với tư cách khách. Chọn **Đăng nhập thử** rồi **Hủy**. App vẫn ở **Chi tiết ưu đãi** và hiển thị trạng thái khách.
2. Mở **Đăng nhập thử** lần nữa và chọn **Mô phỏng lỗi**. Hộp thoại báo lỗi và cho chọn lại tài khoản.
3. Chọn **Tài khoản A**. Hộp thoại đóng, màn chi tiết vẫn mở và hiển thị **Đã lưu: Đèn bàn**.
4. Tải lại trang hoặc đóng tab rồi mở lại cùng địa chỉ. Trang chủ hiển thị **Tài khoản A** và **Đã lưu: Đèn bàn**.
5. Chọn **Đăng xuất** rồi tải lại trang. App trở về trạng thái khách. Đăng nhập **Tài khoản B** và kiểm tra dữ liệu riêng **Đã lưu: Tai nghe**.

## Kiểm tra hồ sơ, giao diện và quyền riêng tư

Dùng dữ liệu mẫu mới và mở app theo hướng dẫn đăng nhập thử ở trên.

1. Đăng nhập **Tài khoản A** và mở **Cài đặt tài khoản**. Đổi **Tên hiển thị**, chọn **Tối** rồi bấm **Lưu thay đổi**. Kiểm tra giao diện tối và tải lại trang. Tên mới và giao diện tối vẫn được áp dụng.
2. Chọn **Sáng** và lưu để kiểm tra giao diện sáng. Sau đó lưu **Theo máy** và đổi chế độ sáng/tối của hệ điều hành để kiểm tra app đổi theo.
3. Trong **Quyền riêng tư**, bấm **Yêu cầu xóa tài khoản** rồi **Hủy**. Mở lại hộp thoại và chọn **Tài khoản B** để kiểm tra thông báo xác thực lại thất bại.
4. Chọn **Tài khoản A** trong hộp thoại. Kiểm tra trạng thái **Đã gửi yêu cầu xóa tài khoản. Đang chờ xử lý.** Tải lại trang, mở cài đặt và kiểm tra trạng thái vẫn hiển thị.
5. Đăng xuất và đăng nhập **Tài khoản B**. Kiểm tra tên, giao diện và trạng thái yêu cầu xóa riêng của B.

## Smoke test tự động

Giữ các dịch vụ Compose đang chạy. Cài ChromeDriver tương thích với Chrome và chạy `chromedriver --port=4444` ở một terminal riêng. [Hướng dẫn kiểm thử web của Flutter](https://docs.flutter.dev/testing/integration-tests#test-in-a-web-browser)

```powershell
cd apps/mobile
flutter drive -d web-server --web-hostname=127.0.0.1 --no-web-resources-cdn --driver=test_driver/integration_test.dart --target=integration_test/local_smoke_test.dart
```

Test bấm nút trên giao diện Flutter, kiểm tra bản ghi từ API và đợi worker hoàn tất tác vụ Redis. App đối chiếu kết quả tác vụ với ID bản ghi đọc từ PostgreSQL.

Để kiểm tra Trang chủ với dữ liệu seed, đổi target thành `integration_test/home_catalog_test.dart`. Chạy `flutter test test/home_offers_test.dart` để kiểm tra trạng thái tải, rỗng, lỗi và thử lại.

Để kiểm tra đăng nhập thử trên cùng stack, đổi target thành `integration_test/demo_auth_test.dart`.

Để kiểm tra hồ sơ, giao diện và quyền riêng tư, đổi target thành `integration_test/account_settings_test.dart`. Chạy test này trên dự án Compose có dữ liệu mẫu mới vì test lưu thay đổi và gửi yêu cầu xóa cho tài khoản A.

## Kiểm tra dữ liệu sau khi khởi động lại

Chạy từ thư mục gốc. So sánh ID của bản ghi do PostgreSQL sinh khi chạy migration.

```powershell
$before = (Invoke-RestMethod http://127.0.0.1:3000/health).fixture.id
docker compose down
docker compose up --wait
$after = (Invoke-RestMethod http://127.0.0.1:3000/health).fixture.id
if ($before -ne $after) { throw 'ID dữ liệu mẫu đã thay đổi' }
Write-Output "Dữ liệu được giữ lại. ID $after"
```

Dùng `docker compose down` để dừng stack và giữ volume PostgreSQL và Redis.

## Kiểm tra đối soát hoàn từng dòng

1. Khởi động stack local và đăng nhập tài khoản demo trên Flutter. Chọn **Dán link**, nhập `https://shopee.vn/product/1001/2001`, rồi chọn **Xem trước → Xác nhận → Mô phỏng đơn khớp hai dòng → Mở Ví điểm**.
2. Tìm hai dòng có cùng mã đơn. Mở từng dòng và chọn **Mô phỏng duyệt điểm**. Ví ghi thêm 120 điểm khả dụng cho sản phẩm chính và 30 điểm cho phụ kiện.
3. Trên dòng sản phẩm chính, chọn **Mô phỏng hoàn dòng này**. Dòng đó hiện **Đã hoàn hàng**, lịch sử giữ bút toán cộng và thêm bút toán thu hồi 120 điểm. Dòng phụ kiện vẫn **Đã duyệt điểm** và giữ 30 điểm.

Để thử sự kiện tới sai thứ tự, phát lại và hoàn sau khi dùng điểm, mở PowerShell khi API local đang chạy. Các lệnh sau tạo đơn mẫu mới cho tài khoản B và mô phỏng dùng số điểm khả dụng của tài khoản demo đó.

```powershell
$api = 'http://127.0.0.1:3000'
$session = Invoke-RestMethod "$api/auth/session" -Method Post -ContentType 'application/json' -Body '{"credential":"demo-b"}'
$headers = @{ Authorization = "Bearer $($session.token)" }
function Send-Mock($path, $data) {
  Invoke-RestMethod "$api$path" -Method Post -Headers $headers -ContentType 'application/json' -Body ($data | ConvertTo-Json -Compress)
}
$url = 'https://shopee.vn/product/1001/2001'
$preview = Send-Mock '/affiliate/preview' @{ url = $url }
$click = Send-Mock '/affiliate/clicks' @{ url = $url; requestId = $preview.requestId; expectedProductUrl = $preview.productUrl }
$order = Send-Mock "/affiliate/clicks/$($click.id)/mock-orders" @{ scenario = 'matched' }
$wallet = Invoke-RestMethod "$api/account/points-wallet" -Headers $headers
$line = $wallet.orders | Where-Object { $_.orderNumber -eq $order.orderNumber }
$linePath = "/affiliate/orders/$($line.id)"
Send-Mock "$linePath/mock-settlement" @{ scenario = 'approved' } | Out-Null
$wallet = Invoke-RestMethod "$api/account/points-wallet" -Headers $headers
Send-Mock "$linePath/mock-spend" @{ requestId = [guid]::NewGuid().ToString(); points = $wallet.balances.available } | Out-Null
$returnEvent = @{ eventId = [guid]::NewGuid().ToString(); version = 3; status = 'returned' }
(Send-Mock "$linePath/mock-events" $returnEvent).outcome
(Send-Mock "$linePath/mock-events" $returnEvent).outcome
(Send-Mock "$linePath/mock-events" @{ eventId = [guid]::NewGuid().ToString(); version = 2; status = 'approved' }).outcome
Invoke-RestMethod "$api/account/points-wallet" -Headers $headers | ConvertTo-Json -Depth 6
```

Ba sự kiện trả về `applied`, `duplicate`, rồi `stale`. Đơn giữ trạng thái `returned` và lịch sử chỉ có một bút toán thu hồi 120 điểm. Với `carry-debt`, `pointsDebt` bằng 120 và điểm kiếm sau bù vào đó trước. Để thử thể lệ miễn phần thiếu, đặt `$env:NOTI_AFFILIATE_RETURN_POLICY = 'waive-shortfall'`, chạy `docker compose up --wait api` rồi tạo lượt mua mới trên ví demo có số dư và nợ bằng 0. Ví ghi thêm bút toán bù 120 điểm và `pointsDebt` bằng 0. Thể lệ được gắn khi tạo dòng đơn, nên các dòng đã tồn tại giữ thể lệ ban đầu.

## Kiểm tra gửi và theo dõi khiếu nại đơn

Khởi động Compose và Flutter theo hướng dẫn ở trên. Thể lệ mô phỏng tính theo ngày đặt hàng tại Việt Nam. Shopee nhận từ ngày thứ 2 đến 30, Lazada từ ngày thứ 3 đến 45, TikTok Shop từ ngày thứ 1 đến 14. Minh chứng JPG, PNG hoặc MP4 tối đa 5 MiB được lưu riêng trong PostgreSQL local.

1. Đăng nhập **Tài khoản A**, mở **Ví điểm → Khiếu nại → Gửi khiếu nại đơn**. Chọn **Shopee** và nhập một mã chưa ghi nhận, ví dụ `DEMO-KHIEU-NAI-01`.
2. Chọn hôm nay. App báo ngày có thể mở khiếu nại. Đổi sang ngày cách đây 5 ngày, rồi chọn ảnh `apps/mobile/assets/offers/thermos.jpg`.
3. Bật **Mô phỏng tải lên lỗi một lần** và bấm **Gửi hồ sơ**. Khi app báo lỗi, kiểm tra ngày, mã đơn và tệp vẫn còn. Bấm **Thử tải lại**.
4. Kiểm tra mã `KN-…`, **Chưa khớp đơn** và mốc **Đã gửi**. Bấm **thermos.jpg** để mở ảnh. Quay lại danh sách và kiểm tra hồ sơ vừa gửi.
5. Đăng xuất rồi đăng nhập **Tài khoản B**. Mở **Khiếu nại** và kiểm tra danh sách của B không chứa hồ sơ vừa gửi.

Để thử quyền của vai trò hỗ trợ, chạy PowerShell từ thư mục gốc khi API local đang chạy. Đoạn lệnh lấy hồ sơ mới nhất của A, đọc tệp bằng vai trò hỗ trợ và chuyển hồ sơ sang **Đang kiểm tra**.

```powershell
$api = 'http://127.0.0.1:3000'
function Get-DemoHeaders($credential) {
  $session = Invoke-RestMethod "$api/auth/session" -Method Post -ContentType 'application/json' -Body (@{ credential = $credential } | ConvertTo-Json)
  @{ Authorization = "Bearer $($session.token)" }
}
$owner = Get-DemoHeaders 'demo-a'
$other = Get-DemoHeaders 'demo-b'
$support = Get-DemoHeaders 'demo-support'
$case = (Invoke-RestMethod "$api/order-complaints" -Headers $owner).complaints | Select-Object -First 1
$caseUrl = "$api/order-complaints/$($case.id)"
$detail = Invoke-RestMethod $caseUrl -Headers $owner
$evidenceUrl = "$caseUrl/evidence/$($detail.evidence[0].id)"
(Invoke-WebRequest $evidenceUrl -Headers $support -UseBasicParsing).StatusCode
try { Invoke-WebRequest $evidenceUrl -Headers $other -UseBasicParsing } catch { [int]$_.Exception.Response.StatusCode }
(Invoke-RestMethod "$caseUrl/mock-review" -Headers $support -Method Post).history
```

Kết quả đọc tệp của hỗ trợ là `200`, của B là `404`. Quay lại app với A, mở chi tiết hồ sơ và bấm **Làm mới khiếu nại** để thấy cả **Đã gửi** và **Đang kiểm tra**.

## Kiểm tra bổ sung minh chứng và kết luận

Khởi động lại stack bằng `docker compose up --build --wait` rồi mở Flutter. Gửi khiếu nại đơn theo hướng dẫn trên, nhập một mã đơn mẫu mới và ghi lại mã hồ sơ `KN-…`. Dùng PowerShell để yêu cầu bổ sung minh chứng với vai trò hỗ trợ mẫu.

```powershell
$api = 'http://127.0.0.1:3000'
function Get-DemoHeaders($credential) {
  $session = Invoke-RestMethod "$api/auth/session" -Method Post -ContentType 'application/json' -Body (@{ credential = $credential } | ConvertTo-Json)
  @{ Authorization = "Bearer $($session.token)" }
}
$owner = Get-DemoHeaders 'demo-a'
$support = Get-DemoHeaders 'demo-support'
function Get-CaseUrl($code) {
  $case = (Invoke-RestMethod "$api/order-complaints" -Headers $owner).complaints |
    Where-Object { $_.code -eq $code }
  if (!$case) { throw "Không tìm thấy hồ sơ $code" }
  "$api/order-complaints/$($case.id)"
}
$caseUrl = Get-CaseUrl (Read-Host 'Nhập mã hồ sơ đơn')
Invoke-RestMethod "$caseUrl/mock-request-evidence" -Headers $support -Method Post
```

Trong app, bấm **Làm mới khiếu nại**. Khi hiện **Cần bổ sung minh chứng**, bấm **Chọn minh chứng bổ sung**, chọn `apps/mobile/assets/offers/thermos.jpg` và bấm **Gửi minh chứng bổ sung**. Kiểm tra mốc **Đã bổ sung minh chứng** và hai tệp trong hồ sơ.

Chạy hai lần cùng quyết định và đối chiếu bút toán trên API. Giữ cùng cửa sổ PowerShell.

```powershell
function Approve-And-Replay($url) {
  $decision = @{ outcome = 'approved' } | ConvertTo-Json -Compress
  $first = Invoke-RestMethod "$url/mock-decision" -Headers $support -Method Post -ContentType 'application/json' -Body $decision
  $replay = Invoke-RestMethod "$url/mock-decision" -Headers $support -Method Post -ContentType 'application/json' -Body $decision
  $adjustment = $first.decision.adjustment
  $wallet = Invoke-RestMethod "$api/account/points-wallet" -Headers $owner
  $entries = @($wallet.entries | Where-Object { $_.complaintId -eq $first.id })
  if (!$adjustment -or $adjustment.id -ne $replay.decision.adjustment.id -or
      $entries.Count -ne 1 -or $entries[0].id -ne $adjustment.id -or
      $entries[0].points -ne $adjustment.points) { throw 'Bút toán không khớp' }
  $entries[0]
}
Approve-And-Replay $caseUrl
```

1. Bấm **Làm mới khiếu nại**. Hồ sơ đơn hiện **Chấp nhận khiếu nại** và **Bút toán điều chỉnh +120 điểm khả dụng**. Mở **Ví điểm → Lịch sử điểm** và kiểm tra chỉ có một bút toán mang mã hồ sơ đó. Bấm vào bút toán để mở lại hồ sơ.
2. Dùng 40 điểm đổi **Thẻ điện thoại mẫu 20.000 ₫**. Từ **Quà của tôi**, chọn **Khiếu nại quà này** trên thẻ vừa đổi, đính kèm ảnh và ghi lại mã hồ sơ. Trong PowerShell, chạy `Approve-And-Replay (Get-CaseUrl (Read-Host 'Nhập mã hồ sơ quà'))`. Làm mới hồ sơ để thấy bút toán **+40 điểm khả dụng**. Ví giữ bút toán đổi quà **−40 điểm** và ghi đúng một bút toán hoàn **+40 điểm**.
3. Để thử kết luận từ chối, tạo hồ sơ mẫu khác và gửi `{"outcome":"rejected"}` đến `mock-decision` bằng vai trò hỗ trợ. Hồ sơ hiện **Từ chối khiếu nại** và Ví điểm giữ nguyên số dư.

Chạy test API với dữ liệu mẫu bằng `node --test services/api/complaints/complaints.test.cjs`. Để chạy bài kiểm tra Flutter cùng API thật, dùng dữ liệu mẫu mới và đặt target `integration_test/complaint_outcomes_test.dart` trong lệnh `flutter drive` ở phần Smoke test tự động.

## Kiểm tra đăng bài Cộng đồng

Chạy `docker compose up --build --wait` từ thư mục gốc. Mở Flutter web theo hướng dẫn đăng nhập thử ở trên, rồi truy cập `http://127.0.0.1:8080`.

1. Mở **Cộng đồng → Soạn bài** và chọn **Tài khoản A**. Nhập tiêu đề, nội dung và liên kết `http://127.0.0.1:3000/health`. Chọn ảnh `apps/mobile/assets/offers/thermos.jpg`, rồi bấm **Lưu bản nháp**. App hỗ trợ một ảnh JPG hoặc PNG tối đa 5 MiB và lưu ảnh trong PostgreSQL local.
2. Quay lại **Cộng đồng → Bài của tôi**, mở bản nháp và chọn **Sửa bản nháp → Xem trước**. Kiểm tra nội dung, ảnh và liên kết. Bấm **Gửi duyệt**, kiểm tra trạng thái **Chờ duyệt**, rồi sao chép URL bài từ thanh địa chỉ.
3. Mở URL trong cửa sổ ẩn danh. Khách thấy **Bài này không hiển thị.** và feed chỉ có bài công khai. Đăng nhập **Tài khoản B** trong cửa sổ này rồi mở lại URL để kiểm tra quyền của tài khoản khác.
4. Dùng PowerShell bên dưới để công khai bài bằng vai trò hỗ trợ mẫu. Làm mới feed ở cửa sổ ẩn danh, mở bài từ feed và kiểm tra ảnh. Bấm liên kết đính kèm để thấy API trả về `status: ok`. Mở lại URL đã sao chép để kiểm tra đường dẫn trực tiếp.
5. Chạy `Set-CommunityPostStatus 'hidden'`. Làm mới feed và mở lại URL bằng Tài khoản B. Bài biến mất khỏi feed và URL báo **Bài này không hiển thị.**. Tài khoản A vẫn thấy bài với trạng thái **Đã ẩn** trong **Bài của tôi**.

```powershell
$api = 'http://127.0.0.1:3000'
$postUrl = [uri](Read-Host 'Dán URL bài Cộng đồng')
$postId = $postUrl.Fragment.Split('/')[-1]
$support = Invoke-RestMethod "$api/auth/session" -Method Post -ContentType 'application/json' -Body '{"credential":"demo-support"}'
$headers = @{ Authorization = "Bearer $($support.token)" }
function Set-CommunityPostStatus($status) {
  $body = @{ status = $status } | ConvertTo-Json -Compress
  Invoke-RestMethod "$api/community/posts/$postId/mock-moderation" -Method Post -Headers $headers -ContentType 'application/json' -Body $body
}
Set-CommunityPostStatus 'published'
```

Chạy `node --test services/api/community/community.test.cjs` để kiểm tra API. Dùng target `integration_test/community_posts_test.dart` trong lệnh `flutter drive` ở phần Smoke test tự động để kiểm tra luồng qua Chrome.

## Kiểm tra bình chọn, bình luận, lưu và chia sẻ bài

Chạy `docker compose up --build --wait` từ thư mục gốc rồi mở Flutter web tại `http://127.0.0.1:8080` theo hướng dẫn đăng nhập thử ở trên.

1. Mở **Cộng đồng → Kinh nghiệm canh ưu đãi**, chọn **Đăng nhập thử** và đăng nhập **Tài khoản A** nếu đang là khách.
2. Nếu A đã bình chọn trước đó, bấm lại mũi tên đang chọn để hủy. Ghi lại điểm hiện tại, rồi bấm **Bình chọn tăng**, **Bình chọn giảm** và bấm lại mũi tên giảm. Điểm lần lượt cao hơn điểm ban đầu một điểm, thấp hơn một điểm rồi trở về điểm ban đầu.
3. Bình chọn tăng một lần nữa, viết và gửi bình luận, rồi bấm **Lưu bài**. Tải lại trang bằng cùng hồ sơ Chrome. Mở **Cộng đồng → Đã lưu** để mở lại bài và kiểm tra phiếu tăng, bình luận và nút **Bỏ lưu bài**.
4. Bấm **Chia sẻ → Sao chép liên kết** rồi dán vào cửa sổ ẩn danh. Cùng bài và bình luận mở được với tư cách khách.
5. Trong phiên A, bấm **Bỏ lưu bài** rồi quay lại **Cộng đồng → Đã lưu**. Bài biến mất khỏi mục này và vẫn xuất hiện trong danh sách công khai.

Flutter web tạo liên kết chia sẻ từ địa chỉ đang mở. Khi chạy Flutter trên thiết bị, có thể đặt `--dart-define=COMMUNITY_WEB_URL=http://<máy-chạy-Flutter-web>:8080/` để người nhận dùng được địa chỉ web của bản demo.

Để chạy test tích hợp, dùng target `integration_test/community_interactions_test.dart` trong lệnh `flutter drive` ở phần Smoke test tự động.

## Kiểm tra báo cáo bài và kiểm duyệt trên Admin

Khởi động API bằng `docker compose up --build --wait` và mở Flutter web tại `http://127.0.0.1:8080`. Trang Admin chạy cùng API ở `http://127.0.0.1:3000/admin/moderation`. Nếu đã đổi cổng API, dùng cổng đó cho trang Admin.

1. Trên Flutter, đăng nhập **Tài khoản A**, vào **Cộng đồng → Soạn bài**, nhập tiêu đề và nội dung riêng cho lần thử này, rồi chọn **Xem trước → Gửi duyệt**.
2. Trên Admin, chọn **Tài khoản A**. Trang báo tài khoản thiếu quyền và hàng đợi cùng nhật ký không xuất hiện. **Đăng xuất**, chọn **Tài khoản Hỗ trợ**, mở bài vừa gửi trong **Hàng đợi kiểm duyệt**, chọn **Công khai bài**, nhập lý do và bấm **Lưu quyết định**.
3. Trên Flutter, đăng nhập **Tài khoản B**, mở bài từ **Cộng đồng**, chọn **Chia sẻ → Sao chép liên kết**. Kiểm tra liên kết mở được trong cửa sổ ẩn danh. Trở lại phiên B, chọn **Báo cáo bài**, nhập lý do, bấm **Gửi báo cáo** và kiểm tra thông báo xác nhận.
4. Trên Admin, bấm **Làm mới** và mở bài để đọc lý do của B. Chọn **Ẩn bài**, nhập lý do quyết định rồi bấm **Lưu quyết định**. Bài rời hàng đợi. **Nhật ký quyết định** hiển thị người thao tác, thời điểm và lý do của cả hai quyết định.
5. Làm mới feed của B và tải lại URL trong cửa sổ ẩn danh. Bài biến mất khỏi feed, URL hiện **Bài này không hiển thị.**. Tác giả vẫn thấy trạng thái **Đã ẩn** trong **Bài của tôi**.

Để thử **Giữ bài công khai**, dùng một bài khác và chọn quyết định này ở bước 4. Báo cáo rời hàng đợi và URL tiếp tục mở được. Mỗi tài khoản gửi được một báo cáo cho mỗi bài.

Chạy `node --test services/api/community/community.test.cjs` khi API đang chạy để kiểm tra quyền, gửi lại báo cáo và tác động của quyết định. Dùng target `integration_test/community_interactions_test.dart` trong lệnh `flutter drive` ở phần Smoke test tự động để kiểm tra gửi báo cáo từ Flutter.

## So sánh giá bằng dữ liệu mẫu

Khởi động Compose và Flutter theo mục **Chạy trên máy local**. Từ Trang chủ, mở **So sánh giá** với tư cách khách. Nhập từ khóa rồi bấm Enter hoặc nút kính lúp.

1. Tìm `sua tuoi khong duong` và chọn **1 hộp × 180 ml**. Trong khoảng quan sát 30 ngày, giá thấp nhất và phổ biến lần lượt là **8.000 ₫** và **8.500 ₫** ở siêu thị, **7.000 ₫** và **7.500 ₫** trên sàn. Mỗi mẫu có nguồn và ngày quan sát. Mẫu Shopee **4.500 ₫** hiện **Dữ liệu cũ**, còn một mẫu Lazada hiện **Chưa ghi nhận giá**.
2. Quay lại, chọn **4 hộp × 180 ml**. Giá thấp nhất là **30.000 ₫** ở siêu thị và **26.000 ₫** trên sàn. Chọn **1 hộp × 1 lít** để xem trường hợp sàn chỉ có mẫu cũ.
3. Tìm `gao st25` và chọn **1 túi × 2 kg**. Cả hai nhóm báo **Chưa có giá trong khoảng quan sát.** Tìm `khong-co-mat-hang` để kiểm tra trạng thái không có kết quả.

Cửa sổ 30 ngày tính cả hôm nay theo ngày Việt Nam. Giá phổ biến là mức giá lặp nhiều nhất trong từng nhóm. Nếu nhiều mức cùng tần suất cao nhất, màn hình hiện tất cả các mức có lặp. Mẫu ngoài cửa sổ và mẫu thiếu giá không được dùng để tính.

Chạy `npm run build` rồi `node --test services/api/prices/price-comparison.test.cjs` khi API đang chạy. Dùng target `integration_test/price_comparison_test.dart` trong lệnh `flutter drive` ở mục **Smoke test tự động** để kiểm tra từ Trang chủ tới kết quả trên Chrome.

## Kiểm tra theo dõi danh mục và thông báo mẫu

Chạy `docker compose up --build --wait` từ thư mục gốc. Mở Flutter trên Chrome theo mục **Kiểm tra đăng nhập thử và khôi phục phiên**. Mock Push Provider dùng dữ liệu mẫu và không cần API key đối tác.

1. Đăng nhập **Tài khoản A**. Mở **Hộp thông báo → Cài đặt thông báo** bằng biểu tượng bánh răng. Bật **Thông báo Deal Feed**, chọn **Chỉ deal nổi bật**, theo dõi **Nhà cửa** và **Thời trang** rồi bấm **Lưu cài đặt**. Bỏ chọn **Công nghệ** nếu danh mục này đang được theo dõi.
2. Khi Chrome hỏi quyền, chọn **Chặn**. Nếu trình duyệt đã lưu quyết định trước đó, có thể đổi quyền từ biểu tượng cạnh thanh địa chỉ. Kiểm tra cài đặt vẫn lưu và màn hình hướng dẫn cách bật lại quyền. Trên Android hoặc iOS, dùng **Mở cài đặt thiết bị** để mở cài đặt thông báo của Noti.
3. Quay lại **Hộp thông báo → Mô phỏng thông báo**. Phát **Tai nghe Bluetooth** với ô **Deal nổi bật** được chọn, rồi phát **Bình giữ nhiệt** với ô đó bỏ chọn. Cả hai lần đều báo tài khoản không khớp cài đặt nhận tin.
4. Chọn **Bình giữ nhiệt**, đánh dấu **Deal nổi bật**, bấm **Phát sự kiện mới** rồi **Phát lại sự kiện**. Đóng hộp thoại. Hộp thông báo thêm đúng một tin. Mở tin để kiểm tra đúng deal và quay lại để thấy trạng thái **Đã đọc**.
5. Phát **Túi tote canvas (tin cũ)** với ô **Deal nổi bật** được chọn. Mở tin mới thêm và kiểm tra màn chi tiết hiển thị **Đã hết hạn**.
6. Đổi quyền thông báo thành **Cho phép** rồi phát một sự kiện **Bình giữ nhiệt** nổi bật mới. Kiểm tra cảnh báo hệ thống và tin tương ứng trong hộp thông báo.

Thông báo mẫu được lưu vào hộp của mỗi tài khoản có tùy chọn phù hợp. Khi phát một deal còn hạn trong app, thiết bị đang chạy mô phỏng có thể hiện cảnh báo hệ thống nếu tài khoản hiện tại nhận được tin và thiết bị đã cấp quyền. Thiết bị khác có thể bấm **Làm mới thông báo** để đọc tin đã gửi.

Chạy `npm run build` rồi `node --test services/api/notifications/notifications.test.cjs` khi API đang chạy. Để kiểm tra toàn bộ luồng với ChromeDriver, chạy từ `apps/mobile`.

```powershell
flutter drive -d web-server --headless --web-hostname=127.0.0.1 --no-web-resources-cdn --driver=test_driver/integration_test.dart --target=integration_test/deal_notifications_test.dart
```
