# Locket Photobooth

Mục tiêu: cài một module, sau đó chụp trong Locket trên iPhone, không mở trang web trong quá trình sử dụng.

**Trạng thái: chưa xác nhận tích hợp native Locket.** Bộ ghép và giao tiếp HTTP đã có kiểm tra tự động; không coi đó là chứng nhận nút mặt cười hoặc luồng chụp trong app đã hoạt động. Bản Render Free đang chạy là môi trường thử nghiệm, không đáp ứng yêu cầu luôn sẵn sàng.

**Đích triển khai hiện tại: Netlify Functions + Blobs**, xem [DEPLOY_NETLIFY.md](DEPLOY_NETLIFY.md). Không cần mở web đánh thức; có thể có độ trễ khởi tạo hàm và giới hạn gói miễn phí. Backend Python bên dưới được giữ làm bản tham chiếu/tương thích Render.

Kiểm chứng phần iPhone: [IOS_VERIFICATION.md](IOS_VERIFICATION.md). Đã thử rule/config/20 ảnh từ deployment thật; chưa có thiết bị iOS để xác nhận nút và camera bốn lượt. Backend hiện gom bốn request riêng, chưa tự điều khiển camera chụp tiếp.

## Cấu trúc chính

- `force.js`: cấu hình giao diện/filter. Bản ZIP cũ đã bật các cờ hiện nút; report hook không chứng minh app đã activate giá trị.
- `photobooth.js`: cầu nối Shadowrocket; chỉ xử lý 10 ID Photobooth, ID lượt ổn định cho cùng session/khung/URL nguồn, có deadline 28 giây. Schema app vẫn cần bằng chứng thực tế.
- `backend/compositor.py`: crop, đặt ảnh vào ô, phủ PNG và xuất JPEG.
- `backend/storage.py`: SQLite giữ ảnh/phiên và cache request đã xử lý; một process/replica. Gửi trùng không tăng lượt, dữ liệu có thể khôi phục khi process khởi động lại trên cùng ổ đĩa.
- `backend/server.py`: HTTP, xác thực riêng, kiểm tra URL nguồn và phân phối kết quả.
- `backend/installer.py`: tạo duy nhất module riêng; URL/token tự điền từ service. Trang thiết lập là công cụ quản trị một lần, không phải bước chụp.

Các file `Photobooth-Local-Probe*`, `force1.js` và tài liệu cũ chỉ được giữ làm tham khảo, không cần cài thêm để dùng module chính.

## Hosting

`render.yaml` giữ gói Free hiện tại để thử nghiệm; không tự thay đổi chi phí của tài khoản.

`render.always-on.yaml` là cấu hình tùy chọn **có phí**: một web service Starter và disk 1 GB tại `/data`, `PHOTOBOOTH_DATA_DIR=/data`. Chưa triển khai và chưa được phê duyệt chi phí. Đây là một service riêng nên không tự thay thế link module hiện tại. Cần kiểm tra giá và quota của Render khi triển khai.

Không dùng ping giữ thức hoặc bắt mở Safari trước khi chụp. Cấu hình Free ngủ không thể được gọi là bản sử dụng hàng ngày ổn định. Không có cam kết luôn sẵn sàng chỉ bằng việc sửa Python/JavaScript.

## Tự kiểm tra

```text
node --test tests/photobooth.test.js tests/reference_contract.test.js
python -m unittest discover -s tests -p "test_*.py" -v
node tools/test_integration.js
python tools/preview_photobooth.py
```

Integration test chạy script trong Node VM và backend trong process Python riêng qua HTTP thật. Dùng ảnh màu tự tạo; restart process sau ảnh thứ hai, retry ảnh cũ rồi chụp tiếp đến lượt bốn và tải JPEG. Không dùng tài khoản hay ảnh cá nhân. **Không phải giả lập iOS/Shadowrocket.**

Ảnh mẫu và báo cáo nằm trong `test-output/`, không commit ảnh hay token. Xem [REBUILD_STATUS.md](REBUILD_STATUS.md) để biết kết quả bản sửa mới, [AUDIT_PHOTOBOOTH.md](AUDIT_PHOTOBOOTH.md) cho đánh giá trước khi sửa.

## Lưu trữ và giới hạn

Ảnh nguồn được giữ tạm trong SQLite tối đa 10 phút không hoạt động; ảnh kết quả hết hạn sau 1 giờ. Hoàn tất bộ ảnh sẽ xóa các ảnh nguồn của bộ đó. Ai có URL kết quả có thể tải trong TTL. Cleanup xóa bản ghi logic; không hứa xóa vật lý tức thì khỏi mọi trang SQLite, backup hoặc snapshot của nhà cung cấp.

Tối đa 8 phiên và 128 kết quả đang lưu. Quá giới hạn trả lỗi, không âm thầm xóa kết quả còn hạn. Dữ liệu tại `PHOTOBOOTH_DATA_DIR`; mặc định `runtime-data/`, được gitignore. Không dùng chung SQLite qua nhiều replica/process. Cho phép tải ảnh nguồn chỉ từ danh sách hostname HTTPS đã cấu hình; không chuyển Authorization/Cookie của tài khoản Locket sang backend.

Link module riêng có quyền dùng dịch vụ: không đăng công khai. Bản thân repo không chứa token cá nhân. Các asset kế thừa Aqua được ghi tại [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Điều kiện còn thiếu để phát hành

1. Có fixture request/response hiện hành từ nguồn thực tế đã được phép, thay cho schema đang suy đoán.
2. Xác nhận Locket nhận cấu hình, hiện nút và hiển thị/lưu/gửi ảnh ghép trên iOS.
3. Chọn và cấp quyền hosting không ngủ có lưu trữ bền vững; chạy kiểm tra triển khai trên đúng gói đó.

Chưa đáp ứng các điều kiện này thì không hứa rằng người dùng chỉ mở Locket là chụp được. Không yêu cầu người dùng lặp lại các probe cũ để bù cho kiểm chứng còn thiếu.
