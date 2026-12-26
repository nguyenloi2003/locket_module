# Repo Photobooth: lần theo đường đi ảnh — 2026-12-26

## Nguồn có cả module và backend

### nguyenhominhquan0502-gif/LocketGold

https://github.com/nguyenhominhquan0502-gif/LocketGold

- `locketgoldbyMQ.sgmodule`: rule 307 chuyển POST generateFilteredImage/getFilters sang Cloudflare Worker. Request giữ body; không phải camera mới.
- `worker/src/index.js`, `handleGeneratePost`/`handlePhotoboothFilter`: đọc một imageUrl và filterId. Session theo hash token + filter; KV giữ danh sách URL nguồn, TTL phiên 120 giây. Cứ thêm một URL rồi ghép lại [1], [1,2], [1,2,3], [1,2,3,4]; xóa phiên sau ảnh thứ tư.
- `composeToId` gọi Vercel `compose-api/api/compose.js`, Sharp resize/crop các ảnh vào ô rồi phủ PNG. Hỗ trợ layout 1/2/4/6 ô. Không nhân một ảnh thành bốn ảnh chụp khác nhau; ô chưa có ảnh không được điền bởi vòng lặp.
- `nativeFilterResponse`: khách gửi Accept text/event-stream nhận `data: {"result":{"outputUrl":...}}` với dòng trống kết thúc; khách khác nhận JSON result/alias.
- Trả URL ảnh ngay rồi `/img/...jpg` đợi bộ ghép xử lý. Không có chỉ thị điều khiển camera chụp tiếp trong đoạn này.
- Kiểm tra bằng `node tools/research-photobooth.mjs`: chạy mã Worker tham khảo với KV giả và fetch composer bị chặn/giả lập; cells lần lượt [1,2,3,4], SSE trả được, xóa session sau bốn lượt. Không gọi dịch vụ tác giả/không dùng tài khoản thật. Không phải kiểm tra native Locket.

Đây là nguồn backend mới hữu ích nhất. Kết luận trước “chưa tìm được backend công khai” đã được cập nhật; vẫn chưa tìm thấy mã tự điều khiển bốn lần chụp camera iOS bằng Shadowrocket trong nguồn này.

## Nguồn có phần ghép nhưng nối chưa đầy đủ

### luuthetoan5-coder/locket-photobooth

https://github.com/luuthetoan5-coder/locket-photobooth

- `locket_photobooth.js`: gửi nguyên body tới `/generateFilteredImage`.
- `render-server/server.js`: route ghép thực tế là POST `/compose`, nhận mảng photos base64. Không khai báo route `/generateFilteredImage` trong file server đã đọc; module và backend chưa khớp.
- Vòng lặp chọn `decoded[i] || decoded[decoded.length - 1]`: thiếu ảnh sẽ lặp lại ảnh cuối để lấp ô. Bốn ô không chứng minh bốn ảnh chụp.

## Nguồn gắn nhãn Photobooth nhưng làm việc khác

| Repo | Đường xử lý quan sát từ mã |
| --- | --- |
| `minhthoaine/Locket-Shadowrocket` | Chuyển generateFilteredImage tới Worker bên ngoài; mã server ghép không có trong repo đã đọc. |
| `Xwuan19/locket-gold-hub` | `BuildMockFilterResponse` trả lại URL ảnh đầu vào bằng nhiều alias; không tự gom bốn ảnh. |
| `mwuandz/LocketGold-PTB` | Module dẫn tới script HexDen; bản thân repo chỉ có module/README, không có compositor. |
| `hugly2327-pixel/locket-photobooth-shadowrocket` | Flask + trang HTML camera/web client, đăng nhập và upload qua locketlam; luồng web riêng. |
| `tranduclap/Locket-Photobooth-Helper` | Chỉ rule định tuyến DIRECT; không có bộ ghép hoặc điều khiển camera. |
| `justisdat/locket-photobooth-mod` | Tweak Objective-C/Theos thêm UI trong app; chọn tối đa bốn ảnh bằng PhotoLibrary rồi ghép CoreGraphics, không phải module Shadowrocket hay tự chụp bốn lần. |
| `anhtuan1402/aqua-patches` | Android native: countdown, preview Bitmap, shutter touch và Canvas; có quyền chạy trong app Android. |

## Phần đã áp dụng vào dự án

`photobooth.js` trước đây luôn trả JSON. Bổ sung content negotiation: chỉ trả SSE khi Accept yêu cầu text/event-stream và không ưu tiên JSON cao hơn. Một frame cuối chứa result/outputUrl; không phát các sự kiện giả điều khiển camera. Backend nội bộ vẫn JSON, không chuyển account headers sang backend. URL script installer tăng version `pb-stream-v4`.

Cơ sở bổ sung ngoài repo: Firebase Functions iOS SDK `Functions.swift`, `makeRequestForStreamableContent` đặt Accept text/event-stream; parser đọc dòng bắt đầu data: và nhận khóa result/message. https://github.com/firebase/firebase-ios-sdk/blob/main/FirebaseFunctions/Sources/Functions.swift

Thêm 3 test streaming (header hoa/thường, q=0/ưu tiên JSON, ảnh chưa đủ vẫn complete=false). 24 test bridge/reference/streaming + 8 Netlify + 18 Python đều qua, build 10 khung qua. Chưa có request thực tế của Locket để kết luận app đang dùng streaming; đây là sửa thiếu tương thích đã tái hiện, không phải chứng nhận đã hết lỗi trong app.

Luồng chụp hiện tại vẫn là app chụp một ảnh → bridge → Netlify giữ phiên/ghép → trả URL kết quả. Repo mới củng cố cách gom ảnh phía server, chưa cung cấp bằng chứng cho tự chụp camera bốn lượt trong Locket iOS.

## Bổ sung đối chiếu nút và ảnh tạm

Chạy hai script Remote Config với cùng fixture enabled (chỉ local, không gọi server phê duyệt của tác giả) phát hiện code mình thiếu `camera_filter_picker_enabled` và alias `cameraFilterConfig`. Đã thêm hai mục này. Cờ showFilterButton/show_filter_button/sheetEnabled/sheet_enabled và các scalar còn lại trong config đã trùng từ trước; không cần thêm tên cờ phỏng đoán. Sau sửa, báo cáo `test-output/rc-comparison/report.json` có entryDiff=[], scalarDiff=[], alias khớp ở cả hai bản. Số mẫu 83 và 138 khác nhau có chủ đích, không sao chép các filter ngoài phạm vi compositor.

Theo module Minh Quân, bổ sung chặn QUIC có giới hạn cho đúng ba host bị hook; không áp dụng rule UDP/443 toàn cục của họ. Ảnh ghép tạm Netlify giữ nguyên kích thước cuối, chỉ có nhãn n/4 trong khung. Trước đây footer hướng dẫn tăng chiều cao 150px; đã bỏ để không đổi tỉ lệ ảnh giữa các lượt. Kiểm thử live được mở rộng tải/đo ảnh ở cả bốn lượt; vẫn không đồng nghĩa đã quan sát camera native.
