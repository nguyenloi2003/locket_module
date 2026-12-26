# Netlify Photobooth

Backend chính mới: Node.js Functions, Sharp, Netlify Blobs. Không chạy Python/SQLite trong filesystem tạm của Functions. Không có ping giữ thức hay bước mở Safari trước mỗi lần chụp. Hàm có thể khởi tạo lạnh; không cam kết độ trễ bằng 0 hoặc uptime tuyệt đối.

## Triển khai

- Import `nguyenloi2003/locket_module`, branch `codex/photobooth-repair`.
- Netlify tự đọc `netlify.toml`: `npm run build`, publish `public`, functions `netlify/functions`, Node 22.
- Đặt secret runtime `PHOTOBOOTH_TOKEN` tối thiểu 24 ký tự ngẫu nhiên. Không dùng token/mật khẩu Locket.
- Origin lấy từ biến Netlify `URL`; có thể đặt `PHOTOBOOTH_PUBLIC_URL` là HTTPS origin không có dấu `/` cuối. Không lấy từ Host của request.
- POST `/v1/install` với `Authorization: Bearer <secret riêng>` trả URL module riêng. Chỉ cài module đó một lần; không công khai link. Cài/chọn MITM certificate của Shadowrocket vẫn là thiết lập ban đầu của thiết bị.
- `force.js` và `photobooth.js` được phục vụ bởi cùng deployment, không tải force từ `main`. Các script tài khoản cũ được giữ nguyên và pin CDN commit.

## Lưu trữ và giới hạn

Blobs site-wide, namespace theo `CONTEXT`, strong consistency. Một document phiên chứa các ảnh JPEG nguồn, thứ tự ảnh và toàn bộ cache request của 10 phút; commit bằng ETag conditional write. Kết quả JPEG bất biến được ghi trước rồi mới công bố URL khi commit phiên thành công. Hai function đồng thời không dựa vào RAM chung hay transaction nhiều key. Lỗi storage được báo lỗi, không giả thành chụp thành công.

Ảnh nguồn hết hiệu lực sau 10 phút không hoạt động; xóa khỏi document khi chụp đủ 4 ảnh. Ảnh kết quả hết quyền truy cập sau 1 giờ. Scheduled cleanup mỗi 10 phút loại ảnh hết hạn; thời gian lưu thực tế có thể dài hơn TTL tới lần cleanup tiếp theo, hoặc lâu hơn nếu lịch chạy lỗi/site bị pause. Tombstone phiên giữ hash ngẫu nhiên của session/khung, không giữ ảnh hay request ID; không cam kết xóa vật lý khỏi backup của nhà cung cấp. Ai có URL kết quả có thể xem trước khi hết hạn. Link module là quyền sử dụng backend; đổi token để thu hồi.

Gói Free có quota; nếu dùng hết có thể bị pause. Không bật tự trả phí hoặc thêm thẻ. Đây là Functions theo request, không phải server được dành riêng chạy 24/7.

## Kiểm tra

`npm ci`, `npm run build`, `npm run test:netlify`.

Test ảnh màu tự tạo: 10 khung, 4 ảnh phân biệt, cold instance giữa các lượt, retry muộn, nhiều yêu cầu trùng/khác nhau đồng thời, reset, download failure, TTL/cleanup, URL nguồn/redirect allowlist, module tự điền URL/token. Các kiểm tra bridge cũ vẫn chạy bằng `node --test tests/photobooth.test.js tests/reference_contract.test.js`.

**Chưa xác minh native iPhone:** chưa có capture thực tế chứng minh Locket activate Remote Config, hiện nút mặt cười, chấp nhận response synthetic của Shadowrocket và tiếp tục chụp 4 lượt. Ảnh progress hiện hướng dẫn đóng X/chụp tiếp; module mạng không tự thêm camera/countdown native vào app. Backend test thành công không chứng minh yêu cầu “mở Locket là chụp photobooth” đã hoàn tất.

## Kết quả triển khai 2026-12-26

Production: https://locket-photobooth-nguyenloi.netlify.app — project riêng trên team hiện có, không nhập thẻ hoặc nâng gói. Dashboard xác nhận build `c691028` published, 2 functions hoạt động, cleanup scheduled mỗi 10 phút; chạy thử cleanup báo invoked successfully.

Kiểm thử local: 8 test Netlify + 21 test bridge/config/reference + 18 test Python đều qua. Trên HTTPS production: 4 URL ảnh mẫu công khai khác nhau, lượt nhận [1,2,3,4], 4 retry trả nguyên kết quả, JPEG 1080×1080/325210 byte. Chạy chính bridge đang phục vụ trong Node VM gọi backend thật thành công; không chuyển token tài khoản giả lập. Thời gian từng lượt ở lần thử thứ hai: 1022,1600,1040,1719 ms; chỉ là đo tại thời điểm thử, không phải SLA hay đo trên iPhone. Mã tái kiểm tra: `tools/test-netlify-live.mjs`, URL module riêng đưa qua environment, không commit secret/link private.

Ảnh và báo cáo local: `test-output/netlify-live/final.jpg`, `test-output/netlify-live/report.json` (được gitignore). `nativeLocketVerified` vẫn false.
