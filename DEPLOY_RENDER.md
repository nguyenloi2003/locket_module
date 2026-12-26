# Triển khai Photobooth trên Render Free

> Tài liệu của prototype Free. Không đáp ứng yêu cầu dùng hàng ngày không phải đánh thức server. Code mới dùng SQLite; chỉ giữ dữ liệu qua restart nếu hosting có ổ đĩa bền vững. Xem README và `render.always-on.yaml` cho cấu hình triển khai cần xem xét trước khi phát hành.

[Mở cấu hình triển khai đã chuẩn bị](https://render.com/deploy?repo=https%3A%2F%2Fgithub.com%2Fnguyenloi2003%2Flocket_module%2Ftree%2Fcodex%2Fphotobooth-repair)

Đây là backend ghép ảnh, không phải app chụp ảnh web. Bạn vẫn chụp trong Locket. Luồng Locket/Shadowrocket cần kiểm chứng trên thiết bị; triển khai backend thành công không tự chứng minh app sẽ nhận được kết quả.

## Tạo dịch vụ

1. Đăng nhập Render bằng tài khoản của bạn, mở link trên.
2. Kiểm tra chỉ có **một Web Service**, plan **Free**, region **Singapore**, branch **codex/photobooth-repair**. Không thêm database, disk hay dịch vụ trả phí.
3. Triển khai. `render.yaml` tự tạo `PHOTOBOOTH_TOKEN`; backend tự lấy HTTPS URL từ `RENDER_EXTERNAL_URL`. Không cần mua domain hay điền URL bằng tay.
4. Khi Render báo Live, mở URL `https://<ten-dich-vu>.onrender.com` được cấp. Không dùng nguyên URL mẫu này.

Không thêm phương thức thanh toán nếu chỉ muốn thử miễn phí. Render có thể yêu cầu xác minh tài khoản theo chính sách riêng; nếu giao diện bắt thanh toán, dừng lại để kiểm tra, không đổi sang gói trả phí.

## Lấy module riêng

1. Trong Render → service → Environment, xem giá trị `PHOTOBOOTH_TOKEN`.
2. Dán token vào trang chủ backend vừa mở, bấm **Lấy link module riêng**.
3. Dùng link đó trong Shadowrocket → Module → dấu +. Backend tự sinh script chứa URL/token phù hợp. Không commit script hay link module riêng lên GitHub.
4. Module này giữ các hook Locket trong `locketv3.module` và thêm bộ ghép. Tắt các module Locket cũ cùng sửa Remote Config/endpoint để tránh ghi đè. Module probe Canvas cũ không cần dùng.
5. Bật module và giải mã HTTPS cho các host trong phần MITM của module. Chứng chỉ Shadowrocket cần được cài và tin cậy trên iPhone.

Link module và script có cùng quyền dùng backend như token. URL được tạo bằng HMAC từ secret của dịch vụ; không phải token tài khoản Locket. Access log phía ứng dụng tắt, nhưng nhà cung cấp hosting có thể ghi URL. Không chia sẻ link. Đổi `PHOTOBOOTH_TOKEN` và redeploy để vô hiệu hóa các link cũ; sau đó lấy module mới.

## Kiểm tra

Mở `/health`: phải nhận JSON có `service: locket-photobooth`, `frames: 10`.

Trang chủ mở được đồng nghĩa máy chủ đã thức. Render Free ngủ sau 15 phút không có traffic, đánh thức mất khoảng một phút. Mở trang chủ và đợi tải xong trước khi chụp để tránh timeout trong Shadowrocket. Không dùng dịch vụ ping tự động để cố giữ máy luôn chạy.

Luồng dự kiến: chọn cùng khung, chụp một ảnh, nhận thẻ tiến độ 1/4, đóng bằng X rồi chụp tiếp; lượt 4 trả ảnh ghép. Backend không tự thêm bốn lần bấm máy vào giao diện Locket. Cấu trúc request/response thật của app vẫn chưa được ghi nhận, nên có thể cần chỉnh parser.

Nếu cần báo cáo, dùng **URL backend thật** cộng `/locket-photobooth-status`. Với module và giải mã HTTPS hoạt động, response hook thay trang bằng báo cáo tên trường/kiểu dữ liệu. Nếu thấy `SHADOWROCKET_HOOK_NOT_APPLIED`, backend vẫn hoạt động nhưng hook chưa áp dụng. Không dùng link Firebase hay đường CDN giả trước đây.

## Giới hạn và dữ liệu

Nguồn ảnh chỉ tải từ các host cho phép; không gửi Authorization/Cookie của Locket tới backend. Ảnh gốc trong RAM hết hạn sau 10 phút không hoạt động; ảnh kết quả hết hạn sau 1 giờ. Ai có URL kết quả có thể xem ảnh trong thời gian đó. Restart, sleep hoặc redeploy làm mất ảnh và phiên đang chụp. Locket cần tải/lưu ảnh hoàn chỉnh trước khi kết quả hết hạn.

Tắt auto-deploy để tránh những lần sửa repo tự làm gián đoạn phiên. Muốn cập nhật thì dùng Render → Manual Deploy. Muốn dừng thử nghiệm thì Suspend/Delete service trong Render. Không thay đổi nhánh `main`.

Nguồn chính thức: [Render Free](https://render.com/docs/free), [Deploy button và branch](https://render.com/docs/deploy-to-render), [Blueprint](https://render.com/docs/blueprint-spec), [biến môi trường](https://render.com/docs/environment-variables).
