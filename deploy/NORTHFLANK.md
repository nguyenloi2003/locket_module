# Northflank Sandbox — ứng viên miễn phí không ngủ

Đã đối chiếu ngày 2026-12-26: trang chính thức ghi Sandbox Free, hai service, hai job, một database, tối đa $20/tháng tài nguyên Northflank Cloud, "Always on, no sleeping". Tất cả tài khoản cần phương thức thanh toán để xác minh. Không đồng nghĩa SLA 100% hay mọi tài nguyên đều được miễn phí. Chưa có tài khoản được kết nối; chưa triển khai.

## Cấu hình đã chuẩn bị

`northflank-service.json` dùng cấu trúc Combined service của hướng dẫn chính thức: repo `nguyenloi2003/locket_module`, nhánh `codex/photobooth-repair`, Dockerfile `/backend/Dockerfile`, context `/`, một instance, port HTTP công khai 8080. Compute plan trong ví dụ chính thức là `nf-compute-20`; phải kiểm tra plan được phép và tổng quota trên chính tài khoản Sandbox trước khi tạo. Không dùng file này với tài khoản Pay as you go rồi gọi là miễn phí.

File là cấu hình khởi đầu, **chưa chứa** secret hoặc volume cụ thể vì chúng phụ thuộc tài khoản/project. Trước khi service được coi là sẵn sàng:

- Chủ tài khoản hoàn tất đăng ký/đăng nhập, chấp nhận điều khoản và xác minh phương thức thanh toán. Agent không nhập thẻ hay chấp nhận các bước đó thay người dùng.
- Chọn Sandbox, xác minh quota/tổng chi phí hiển thị. Không tự chuyển sang gói trả phí hay tăng tài nguyên ngoài phạm vi miễn phí.
- Đặt `PHOTOBOOTH_TOKEN` qua secret/environment riêng (ít nhất 24 ký tự); không commit giá trị vào JSON.
- Gắn persistent volume vào `/data`, chỉ một replica/process. Kiểm tra volume cũng nằm trong hạn mức miễn phí của tài khoản. Nếu không, dừng triển khai thay vì âm thầm bỏ độ bền hoặc tạo chi phí.
- Backend tự đọc hostname duy nhất từ `NF_HOSTS`; nếu nhà cung cấp không cấp biến này như mong đợi thì đặt `PHOTOBOOTH_PUBLIC_URL` bằng origin HTTPS đã cấp. Không dùng Host header từ request để tạo link riêng.
- Health check: `GET /health`, port 8080. Kiểm tra build commit, trạng thái COMPLETED và HTTP thật. Sau đó kiểm tra idle và restart trên chính hosting.
- Tạo module riêng một lần. Trang quản trị không phải bước chụp hàng ngày. Không đưa link/token cá nhân vào repo.

## Những gì nguồn tham khảo thực sự cho biết

`Xwuan-Tweaks/proxy/handler/photobooth.go` đọc các field `imageUrl`, `image_url`, `inputUrl`, `input_url`, `url`, `downloadUrl`, `download_url`; ID từ `filterId`, `filter_id`, `filterUid`, `filter_uid`, `filter`, ở root hoặc `data` tùy trường. Response chứa `result.status: 200`, các alias URL trực tiếp và trong `result.data`.

Đã bổ sung đúng các đường dẫn rõ ràng đó vào bridge, không dò URL bất kỳ trong JSON. Response trả URL ảnh ghép thật và `status` như mẫu. Có 70 biến thể input trong test source-derived. Đây là kiểm tra tương thích với code nguồn, **không phải traffic Locket được ghi lại**.

Hàm tham khảo tên `BuildMockFilterResponse` trả URL ảnh đầu vào, không tạo bộ ghép bốn ảnh. Không được lấy riêng comment "renders overlay frames natively" làm bằng chứng iOS hiện tại tự chụp bốn lượt. Bản Shadowrocket khác redirect tới Worker ngoài; mã compositor Worker không có trong nguồn đã đọc. Vì vậy chưa tuyên bố đã xác minh app native.

## Nguồn

- https://northflank.com/pricing/
- https://northflank.com/docs/v1/application/billing/pricing-on-northflank
- https://northflank.com/guides/how-to-deploy-a-docker-container-from-a-git-repository
- https://northflank.com/guides/how-to-deploy-prefect (biến NF_HOSTS)
- https://github.com/Xwuan19/Xwuan-Tweaks/blob/main/proxy/handler/photobooth.go

Render Free ngủ sau 15 phút; Koyeb Free không tắt được scale-to-zero sau một giờ; PythonAnywhere Free có web app hết hạn sau một tháng. Các phương án này không được chọn làm lời hứa "cài một lần rồi không quản lý nữa".
