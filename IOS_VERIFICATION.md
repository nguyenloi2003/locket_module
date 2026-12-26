# Kiểm chứng nút filter và camera bốn ảnh — 2026-12-26

## Kết luận hiện tại

Phản hồi thiết bị: người dùng xác nhận **từ đầu chưa thấy nút**, không phải nút từng có rồi mất sau bản mới. Bản `rc-observe-v5` thêm quan sát tự động trạng thái hook qua backend riêng để lấy bằng chứng từ lần mở app thật. Chưa có kết quả quan sát iPhone tại thời điểm viết; không gọi báo cáo chạy bằng Node là báo cáo thiết bị.

Mục tiêu “mở Locket iPhone và chụp Photobooth bốn ảnh” **chưa đạt**. Triển khai Netlify giải quyết lưu trữ/ghép ảnh và bỏ bước đánh thức Render; không tự thêm điều khiển camera native.

Đối chiếu bổ sung với Minh Quân: thêm `camera_filter_picker_enabled` và alias entry `cameraFilterConfig`, cùng nội dung `camera_filter_config`. Công cụ `tools/compare-reference-rc.mjs` chạy hai rewrite với cùng fixture, không có network. Sau sửa, không còn khác biệt trong nhóm cờ filter bật/chọn và các giá trị scalar của camera_filter_config được so sánh. Đây là khớp cấu hình nguồn, chưa phải xác nhận UI iPhone.

Module thêm 3 rule chỉ từ chối UDP/443 cho Firebase Remote Config và hai host Locket bị hook, để app chuyển sang TCP thay vì bỏ qua HTTP hook qua QUIC. Không chặn UDP toàn hệ thống, không chặn host realtime hoặc thay khu vực tài khoản.

Netlify compositor hiện giữ ảnh tạm và ảnh hoàn tất cùng kích thước khung, hiển thị huy hiệu 1/4, 2/4, 3/4 trong ảnh tạm; bỏ footer tăng chiều cao và chỉ dẫn bấm X của bản trước. API vẫn khai báo complete=false trước lượt bốn. Phiên gom bốn request riêng được giữ nguyên vì code Worker Minh Quân cũng làm như vậy.

Không phát hành thêm các cờ camera đoán tên hoặc khẳng định nút đã hiện khi chưa quan sát app. Không thay bốn ảnh khác nhau bằng cách nhân một ảnh thành bốn ô.

## Đã tự kiểm tra trên bản đang phục vụ

`tools/audit-ios-boundary.mjs`, URL module riêng cấp qua environment (không commit), báo cáo local `test-output/ios-boundary/report.json`:

- Rule `locket_rc` đang bật, tải `force.js` cùng origin Netlify; không tải force từ main.
- Regex module khớp URL được dựng theo `constructServerURL` của Firebase iOS SDK: projectID `locket-4252a`, namespace `firebase:fetch`.
- Chạy chính force đang phục vụ với User-Agent Firebase và các state UPDATE/NO_CHANGE/EMPTY_CONFIG/NO_TEMPLATE; output UPDATE, entries là string, showFilterButton/show_filter_button/sheetEnabled/sheet_enabled đều true.
- Có 10 filter Photobooth; 20 URL ảnh/thumbnail khác nhau đều HTTP 200 và giải mã được bằng Sharp.
- Đây là xác minh cấu hình được phân phối; chưa chứng minh Firebase trong Locket đã fetch/activate hoặc UI đọc các trường này.

Thiết bị Windows: không phát hiện iPhone/iPad/Apple Mobile Device hiện diện qua PnP; không có xcrun/iOS Simulator/ideviceinfo/pymobiledevice3 trong PATH, không có HAR/PCAP/IPA trong workspace. Không có kết nối công cụ điều khiển iOS trong phiên. Node VM không phải trình giả lập iOS.

## Đối chiếu camera bốn ảnh

- Aqua `LocketPhotobooth.java`: có countdown, truy cập Activity/View, dispatchNativeShutterTap bằng MotionEvent, lấy preview rồi ghép Bitmap. Đây là patch Android chạy trong app; Shadowrocket script không có các API đó.
- `Locket-Shadowrocket/Locket Filter AI/js/locket_pb_req.js`: request được chuyển tới Worker bên ngoài với một input ảnh; không có mã điều khiển camera bốn lượt trong file. Mã server Worker không có trong repo.
- Repo kiểm tra bổ sung `Xwuan19/locket-gold-hub`, `proxy/handler/photobooth.go`: `BuildMockFilterResponse` trả URL ảnh đầu vào với các alias; không phải bộ chụp bốn ảnh. README quảng bá không phải bằng chứng chạy thực tế.
- `photobooth.js` của dự án chỉ gửi một imageUrl cho mỗi request; `netlify/lib/store.mjs` gom bốn request riêng và tạo progress sau mỗi request. Không có tín hiệu đã được xác minh buộc camera iOS tự chụp tiếp. Bản trước có chỉ dẫn đóng X/chụp lại; đã bỏ chỉ dẫn chưa được xác minh này.

## Điểm chặn để nghiệm thu

Cần truy cập một thiết bị iPhone chạy Locket + Shadowrocket để quan sát UI và request thực tế (hoặc trace đã được chủ thiết bị cho phép, đã bỏ thông tin riêng). Phải kiểm chứng app activate cấu hình, nút hiện, nội dung request/response đúng và app chấp nhận ảnh ghép. Nếu app iOS không có sẵn camera bốn lượt được điều khiển bằng Remote Config, cần thay đổi ở tầng app; đổi hosting hay bổ sung alias JSON không thay được phần đó.

Nguồn SDK đã đối chiếu (không chạy SDK native trên Windows):
https://github.com/firebase/firebase-ios-sdk/blob/main/FirebaseRemoteConfig/Sources/RCNConfigFetch.m — constructServerURL, kiểm tra cache trước fetch, lưu fetched config. HTTP hook không buộc được hàm fetch chạy khi SDK trả từ cache nội bộ trước khi tạo request.
