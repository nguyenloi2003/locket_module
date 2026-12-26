# Bản sửa độ tin cậy — 2026-12-26

## Bổ sung tương thích theo repo và hosting không ngủ

Đã đối chiếu `proxy/handler/photobooth.go` và script request của các repo tham khảo: bổ sung các trường explicit `filterUid`, `filter_uid`, `filter` và URL ở root/data; response có `result.status: 200` và URL ảnh ghép trong các alias như nguồn. Test source-derived bao phủ 70 tổ hợp input và ba nhóm kiểm tra; không phải bản ghi traffic app thật. Tổng mới: 21 test Node + 18 test Python = 39, đều đạt; kiểm tra HTTP/restart cũng đạt sau thay đổi.

Đã tìm Northflank Sandbox, được trang chính thức mô tả miễn phí và không ngủ; đã chuẩn bị `deploy/northflank-service.json` và tài liệu `deploy/NORTHFLANK.md`. Public URL có thể tự lấy từ `NF_HOSTS`; đã test việc ưu tiên biến explicit và từ chối hostname không hợp lệ. Chưa triển khai: trang quản trị đang yêu cầu đăng nhập; nhà cung cấp yêu cầu chủ tài khoản xác minh phương thức thanh toán. Phải kiểm tra compute/volume đều nằm trong quota Sandbox trước khi tạo. Không hứa free vô điều kiện hoặc SLA.

## Đã hoàn tất trong code

- Tách trạng thái khỏi HTTP handler: SQLite tại `PHOTOBOOTH_DATA_DIR`, không giữ ảnh/phiên chỉ trong biến RAM.
- Cache tất cả request đã xử lý trong TTL; retry cũ sau một ảnh khác không tăng lượt. Lock chung của store giới hạn một lượt tải/giải mã/ghép tại một thời điểm cho service cá nhân một process.
- ID lượt ổn định theo session, khung và URL ảnh. URL không được ghi vào persistent store của bridge. Nếu app cấp URL khác cho cùng ảnh thì chưa bảo đảm nhận diện trùng; cần contract app để dùng mã ảnh chính thức.
- Deadline độc lập 28 giây, xử lý callback trễ đúng một lần, không treo vô hạn theo logic bridge khi timer khả dụng trong runtime.
- Health check trả lời không chờ lock ghép ảnh. Giới hạn socket idle 20 giây.
- README mới chỉ mô tả một module chính; probe cũ là công cụ phát triển, không phải bước sử dụng.
- Cấu hình hosting luôn chạy có disk được chuẩn bị ở `render.always-on.yaml`. Không đổi gói/chi phí, không triển khai profile có phí.

## Tự kiểm tra

18 test Node và 17 test Python đạt. Các trường hợp mới gồm retry đồng thời, retry trễ, reload store, lỗi download không commit nửa chừng, reset phiên, hết hạn, callback trễ và health check trong lúc xử lý ảnh.

`node tools/test_integration.js` đạt: Node VM chạy script bridge → HTTP thật → backend Python process riêng → SQLite. Dùng bốn ảnh thử sinh bằng code. Sau ảnh hai, dừng process backend thật và chạy process mới trên cùng thư mục dữ liệu. URL kết quả trước restart vẫn tải được, ảnh thứ ba/tư tiếp tục đúng thứ tự, JPEG cuối tải được và header tài khoản giả lập không bị gửi tới backend.

`python tools/preview_photobooth.py`: 10 khung render được, retry trễ không tăng ảnh, reload store phục hồi được kết quả. Lần chạy sau sửa: trung bình 0,059 giây/khung, tối đa 0,078 giây trên máy local; không bao gồm mạng/Render.

## Chưa hoàn tất và không tuyên bố đã hoàn tất

- Schema input/output Locket vẫn chưa có fixture thực tế được xác minh. Các test tạo đúng schema code hiện hỗ trợ; không chứng minh app đọc đúng.
- Nút mặt cười, giao diện chụp bốn ảnh, việc Locket activate cấu hình và lưu/gửi ảnh cho bạn bè chưa được xác nhận native.
- Windows hiện tại không có Locket/iOS runtime. Node VM và HTTP harness không giả lập được bộ giải mã và giao diện app.
- SQLite trên ổ ephemeral vẫn mất dữ liệu khi nhà cung cấp thay instance. Profile Free cũ không đạt độ bền hay trạng thái luôn sẵn sàng. Không khắc phục bằng yêu cầu người dùng mở web trước hoặc ping giữ thức.
- Chưa triển khai bản thay đổi lưu trữ này lên Render; service hiện tại vẫn là bản trước. Cần xác minh hợp đồng app trước khi hứa dùng hàng ngày hoặc yêu cầu trả phí hosting.

Các kiểm tra này không dùng ảnh cá nhân, không yêu cầu người dùng thử trên iPhone và không thay đổi tài khoản thanh toán.
