# Đánh giá theo mục tiêu: chỉ mở Locket trên iPhone rồi chụp

> Đây là đánh giá prototype trước khi sửa lưu trữ/retry/deadline. Kết quả bản sửa mới xem `REBUILD_STATUS.md`; không dùng các lỗi đã sửa dưới đây làm mô tả code mới.

Kết luận: bản hiện tại là prototype, chưa đạt mục tiêu sử dụng hàng ngày. Không nên tiếp tục coi việc bật cờ giao diện, chạy backend hay pass test local là đã hoàn tất tích hợp Locket.

## Kết quả tự kiểm tra

Chạy ngày 2026-12-26 trên Windows:

- `node --test tests/photobooth.test.js`: 16/16 đạt.
- `python -m unittest discover -s tests -p 'test_*.py' -q`: 10/10 đạt.
- `node tools/audit_photobooth.js`: mô phỏng lỗi bằng Node VM, không phải trình giả lập iOS/Shadowrocket.
- `python tools/preview_photobooth.py`: dùng đúng compositor và 10 khung, bốn ảnh màu có số được tạo để kiểm tra; xuất ảnh tại `test-output/audit/`.
- Ghép một khung hoàn chỉnh: trung bình 0,07 giây, tối đa 0,10 giây trên máy local trong lần chạy này. Không phải benchmark Render, không bao gồm mạng hoặc cold start.

26 kiểm tra đạt chỉ xác nhận các hành vi được kiểm tra. Chúng không xác nhận request/response app thật, bộ giải mã cấu hình native, nút mặt cười, thao tác camera hoặc tải ảnh gửi bạn bè.

## Các vấn đề đã xác định

| Mức | Vấn đề | Bằng chứng / ảnh hưởng |
|---|---|---|
| Chặn mục tiêu | Render Free ngủ sau 15 phút, thức khoảng một phút | Bridge chỉ chờ backend 25 giây. Mô phỏng timeout trả request về Locket gốc, không trả ảnh ghép. |
| Chặn mục tiêu | Chưa xác minh schema Locket hiện tại | `extractShot` dùng danh sách đường dẫn suy đoán; `resultPayload` phát nhiều alias URL. Test tự tạo payload tương thích không thể chứng minh app dùng đúng schema. |
| Chặn mục tiêu | Chưa chứng minh cấu hình tới app và được activate | Report hook chỉ có thể chứng minh response đã được sửa; không chứng minh app đã đọc giá trị hay vẽ nút. |
| Chặn trải nghiệm | Chụp 4 lần qua thẻ tiến độ, đóng bằng X | Backend tích lũy ảnh, không thêm bộ đếm/chụp liên tục native. Đây là luồng tự thiết kế chưa xác nhận hoạt động. |
| Cao | Retry chưa bảo đảm đúng | Bridge sinh requestId mới cho cùng payload khi chạy lại. Backend chỉ nhớ requestId cuối: mô phỏng gửi A, B, rồi retry A làm tiến độ thành 3. |
| Cao | Không có deadline độc lập | Nếu callback HTTP không tới, Node VM ghi nhận 0 lần `$done`. Shadowrocket có timeout riêng, nhưng code không kiểm soát trạng thái khi bị ngắt. |
| Cao | RAM là nơi duy nhất giữ phiên và ảnh | Restart/sleep/redeploy mất dữ liệu. URL kết quả hết hạn sau 1 giờ; chưa kiểm chứng Locket tải/lưu xong trước lúc đó. |
| Vừa | Khả năng tải đồng thời chưa đánh giá đủ | Một lock toàn cục bao quanh ghép ảnh; mỗi request giải mã ảnh trước khi lấy lock; giới hạn session không giới hạn số lần tải/giải mã đồng thời. Chưa benchmark tải trên RAM nhỏ của host. |
| Vừa | Nhiều đường phân phối và chẩn đoán cũ | Raw GitHub, CDN pin commit, backend riêng, probe cũ. README còn hướng dẫn cũ dễ gây nhầm. Cần một module chính và một quy trình cập nhật. |

## Đối chiếu người làm trước

- Aqua: `LocketPhotobooth.java` gọi `grabPreviewBitmap`, bộ đếm qua Android Handler và ghép bằng Bitmap/Canvas. Đây là can thiệp native Android. Học được crop, tọa độ ô, overlay, nhưng không chuyển nguyên API đó thành script mạng iOS.
- Minhthoai: `Locket Filter AI/js/locket_pb_req.js` chuyển request `generateFilteredImage` sang Worker `locket-vip.mhiep20077.workers.dev`. Repo có cầu nối; phần xử lý thật ở dịch vụ ngoài. Đọc file này chưa cung cấp mã backend hay bảo đảm dịch vụ đó hoạt động. Không sao chép cách xóa lỗi rồi ép HTTP 200 để tuyên bố thành công.
- ZIP người dùng: cấu hình `showFilterButton`, `show_filter_button`, `sheetEnabled`, `sheet_enabled` đã bật; không có chức năng thu bốn ảnh hay bộ ghép trong ZIP.

Lỗi cách làm trước: đã đưa backend lên trước khi xác minh hợp đồng tích hợp app; đã diễn giải test local quá gần với kết quả trên iPhone và bắt người dùng thử nhiều bước. Việc sửa thêm cờ không giải quyết được các chặn này.

## Hướng cần đạt trước khi gọi là dùng được

1. Chốt schema từ một nguồn thực tế đã hoạt động hoặc bản ghi được cho phép; dùng fixture cố định làm kiểm tra tương thích. Không tiếp tục đoán tên trường.
2. Dùng duy nhất một module chính; tách cấu hình nút, truyền ảnh và bộ ghép thành các phần có trách nhiệm rõ. Probe cũ chỉ là tài liệu phát triển, không phải bước sử dụng.
3. Nếu xử lý server: host không tự ngủ trong giới hạn gói đã chọn, có lưu phiên/ảnh bền vững và TTL rõ ràng. Không đưa ping giữ thức thành điều kiện sử dụng. Chưa chuyển gói hoặc đăng ký trả phí.
4. RequestId ổn định theo lần chụp, retry có bộ nhớ đủ thời gian, deadline rõ và lỗi có thể khôi phục; kiểm tra trễ mạng, ngắt mạng và khởi động lại.
5. Xác minh native một lần trước khi phát hành: hiện nút, chọn khung, đủ bốn ảnh, gửi ảnh, người nhận xem được, chạy lại sau khi để máy nghỉ. Không thể thay bước này bằng Node VM.

Không yêu cầu người dùng tiếp tục cài probe hoặc gửi ảnh cá nhân trong đợt đánh giá này. Không đổi dịch vụ đang chạy chỉ để tối ưu prototype chưa rõ schema.

Nguồn hosting: https://render.com/docs/free (giới hạn sleep và cold start). Không có cam kết dịch vụ miễn phí sẽ luôn chạy 24/7.
