# Locket Photobooth — bản sửa đang kiểm tra tích hợp

Giữ chụp bằng app Locket và dùng Shadowrocket làm cầu nối. Không có app camera hoặc trang web chụp riêng.

**Trạng thái:** đã thay 10 URL khung cũ trả 404, thêm ảnh PNG/thumbnail trong repo, bộ ghép deterministic và script bridge. Backend đã triển khai tại https://locket-photobooth-x60l.onrender.com và kiểm tra HTTP thật đủ 4 lượt, retry và tải JPEG thành công. **Chưa chạy trên iPhone, chưa xác nhận schema request/response hiện tại của Locket.** Không coi kiểm tra backend là đã xác nhận Photobooth hoạt động trong app.

Nhánh thử riêng: `codex/photobooth-repair`. Không tự áp dụng lên `main`.

- [Module thử Canvas/local PNG, không server](https://raw.githubusercontent.com/nguyenloi2003/locket_module/refs/heads/codex/photobooth-repair/Photobooth-Local-Probe.module)
- Nếu tải raw GitHub bị timeout: dùng file `Photobooth-Local-Probe-CDN.module`; cả hai `script-path` trong đó tải từ jsDelivr và ghim commit. Chỉ bật một trong hai module probe vì chúng dùng cùng URL kiểm tra.
- [Module đầy đủ đã sửa asset và thêm chẩn đoán](https://raw.githubusercontent.com/nguyenloi2003/locket_module/refs/heads/codex/photobooth-repair/locketv3.module)

Nếu mục tiêu là bỏ server, thử module Canvas/local PNG trước. Module này không thay catalog/filter; nó chỉ phục vụ phép thử khi mở đúng URL trong Safari. Có thể dùng cùng module Locket hiện có nếu không có rule khác trùng hai URL probe.

## Bản sửa có gì

- Giữ nguyên 10 ID Photobooth cũ để không làm hỏng tham chiếu picker/group.
- Thay ảnh bằng 10 khung lấy từ snapshot Aqua/Elingo đang truy cập được, xuất PNG và thumbnail, host bằng chính repo này khi publish.
- Lưu tọa độ từng ô trong `assets/photobooth/frames.json`.
- `backend/compositor.py`: crop giữa ảnh cho vừa ô, vẽ từng ảnh, phủ khung, xuất JPEG. Cùng nguyên lý Bitmap/Canvas của Aqua, thực thi bằng Pillow ở backend; không cần AI.
- `backend/server.py`: nhận bốn lần chụp riêng, trả ảnh tiến độ sau mỗi lần, chỉ tạo kết quả hoàn chỉnh khi đủ bốn ảnh. Lượt thứ năm bắt đầu bộ mới. Gửi lại cùng `requestId` không tính thêm ảnh.
- `photobooth.js`: chỉ xử lý 10 ID Photobooth đã biết. Không đổi hiệu ứng AI/sticker khác. Backend chưa cấu hình thì giữ nguyên request và ghi chẩn đoán cục bộ.
- Module bổ sung hook đúng endpoint `generateFilteredImage` và trang trạng thái.

73 mục ngoài Photobooth và các script tài khoản/header được giữ nguyên về hành vi.

## Các khung mới

Nơ hồng, Locket đen, Instagram, Locket vàng, Hello Kitty hồng, Matcha Latte, My Melody, Sinh nhật bóng bay, Denim 4 ô, Thư Giáng Sinh.

Nguồn và tọa độ từng khung có trong manifest. Xem `THIRD_PARTY_NOTICES.md`.

## Bước cần làm trên iPhone trước khi bật backend

Sau khi các file mới được publish lên GitHub, cập nhật module và tắt các module Locket khác đang cùng sửa endpoint để tránh hai script ghi đè nhau.

1. Bật module mới, mở Locket, chọn một mẫu Photobooth rồi chụp thử một ảnh.
2. Mở Safari tới: `https://cdn.jsdelivr.net/locket-photobooth-status`
3. Chọn **Mở báo cáo JSON**, gửi nội dung báo cáo để đối chiếu schema. Báo cáo chỉ có tên trường/kiểu dữ liệu và số lượng; không có token, URL ảnh hoặc ảnh.

Các lý do có thể thấy:

| Reason | Ý nghĩa |
|---|---|
| `no_photobooth_request_seen` | Chưa bắt được endpoint đã khai báo; có thể app không gọi endpoint này hoặc hook chưa chạy |
| `payload_not_supported` | Có request nhưng tên trường chưa khớp; cần sửa parser theo báo cáo thật |
| `backend_not_configured` | Đã nhận ra ID và URL ảnh, chưa cấu hình dịch vụ ghép |
| `upstream_response` | Đã nhìn thấy phản hồi gốc, xem thêm `responseStatus` và `responseShape` |
| `backend_failed` | Dịch vụ không trả kết quả hợp lệ; giữ nguyên request gốc |
| `backend_result` | Đã nhận được ảnh từ backend; chưa tự chứng minh app hiển thị ảnh đúng |

Nếu Safari không hiện trang JSON/HTML thì cần kiểm tra đúng module, host MITM và cơ chế response của bản Shadowrocket đang dùng; đây là điều chưa kiểm chứng trên máy thật. Runtime report có kiểm tra có DOM/Canvas hay không, không mặc định rằng mọi script engine giống trình duyệt.

## Thử khả năng không cần backend trước

`Photobooth-Local-Probe.module` và `photobooth-local-probe.js` là phép thử riêng, không dùng ảnh cá nhân. Sau khi publish script/module, mở `https://cdn.jsdelivr.net/gh/nguyenloi2003/locket_module@e9468191d8b17793aad2b6c2d962ea52a1acd573/probe/status.txt` trong Safari khi bật module. Nếu bản Shadowrocket có lựa chọn engine WebView trong trình sửa script thì có thể thử engine đó cho hai entry probe.

Probe v2 dùng file CDN thật và hai hook response. Nếu chưa áp dụng hook, file vẫn tải HTTP 200 và hiện `SHADOWROCKET_PROBE_NOT_APPLIED`, không còn lỗi Invalid URL. Tắt module probe cũ khi dùng bản v2; không cần gỡ chặn Firebase.

Probe kiểm tra hai việc độc lập:

1. Script runtime có DOM/Canvas 2D và xuất PNG được không (khác với Canvas trong trang Safari).
2. Hook response có trả một ảnh PNG local qua URL HTTPS được không. Trình duyệt hiển thị được ảnh chỉ chứng minh đường này hoạt động trong Safari; chưa chứng minh Locket chấp nhận.

Nếu cả hai đạt thì có cơ sở tiếp tục làm compositor ngay trong runtime, rồi kiểm tra tải/giải mã ảnh chụp, lưu phiên nhiều ảnh và đường tải ảnh của Locket. **Chưa khẳng định bộ ghép trực tiếp đã hoạt động.** Nếu Canvas không có, probe vẫn trả ảnh bốn màu đóng gói sẵn để tách lỗi runtime với lỗi binary response.

Tính năng engine WebView được nêu trong lịch sử phát hành Shadowrocket, nhưng không thể mặc định mọi script có browser API: https://apps.apple.com/jp/app/shadowrocket/id932747118

## Triển khai bộ ghép backend (hướng đã có code xử lý ảnh)

**Có sẵn cấu hình Render Free, tự tạo token và link module riêng:** xem [DEPLOY_RENDER.md](DEPLOY_RENDER.md). Bản cá nhân đã được triển khai và kiểm tra HTTP. Không cần module thử Canvas cũ cho hướng này.

Nếu dùng backend được chuẩn bị trong repo này thì backend cần HTTPS công khai để iPhone gửi request và Locket lấy ảnh kết quả. GitHub chỉ host source và ảnh khung tĩnh; GitHub Pages không chạy Python backend này.

```text
pip install -r backend/requirements.txt
```

Thiết lập các biến môi trường:

```text
PHOTOBOOTH_TOKEN=<token riêng của bộ ghép, tối thiểu 24 ký tự>
PHOTOBOOTH_PUBLIC_URL=https://domain-cua-ban
PHOTOBOOTH_IMAGE_HOSTS=firebasestorage.googleapis.com,storage.googleapis.com
PHOTOBOOTH_BIND=127.0.0.1
PORT=8080
```

Sau đó chạy `python backend/server.py`, đặt HTTPS reverse proxy phía trước. Có Dockerfile tại `backend/Dockerfile`, build từ root repo bằng `docker build -f backend/Dockerfile .` nếu hạ tầng dùng container. Chưa chạy Docker build trong phiên này.

Chỉ thêm hostname ảnh nguồn thực tế vào allowlist sau khi xác minh. Không cho phép IP riêng, URL HTTP hay host tùy ý. Bộ ghép không sử dụng token Firebase/Locket.

Trong `photobooth.js`, điền `PB_BACKEND_URL` bằng HTTPS origin của dịch vụ và `PB_BACKEND_TOKEN` bằng token riêng. Không commit token vào repo công khai; điền trong bản script riêng trên thiết bị hoặc host riêng có kiểm soát. Bản public giữ hai trường rỗng để chỉ chẩn đoán. Nếu cần phân phối nhiều người phải bổ sung cách cấp token riêng từng người.

## Luồng chụp dự kiến khi đã khớp schema và backend hoạt động

1. Chọn một khung Photobooth trong Locket, chụp ảnh 1.
2. Bridge gửi URL ảnh và ID khung tới backend, không gửi Authorization/Cookie của Locket.
3. Backend trả một ảnh tiến độ “đã nhận 1/4 ảnh”.
4. Đóng kết quả bằng X, giữ cùng khung và chụp ảnh tiếp theo.
5. Đủ 4 lượt thì trả ảnh ghép hoàn chỉnh. Không giả lập thao tác bấm máy hay tự thêm giao diện native.

**Các bước hiển thị/đóng kết quả trong app là luồng tích hợp dự kiến cần test trên iPhone.** Nếu app không chấp nhận response template đang chuẩn bị, sửa theo response quan sát được; không trả thành công giả với URL ảnh gốc.

Trang `/locket-photobooth-status/reset` đổi session cục bộ khi muốn bỏ bộ ảnh đang chụp. Các ảnh của session cũ hết hạn sau 10 phút.

## Dữ liệu và giới hạn

- Ảnh nguồn của phiên chụp chỉ ở RAM, tối đa 8 session; phiên không hoạt động hết hạn sau 10 phút.
- Kết quả JPEG ở RAM, tối đa 64 ảnh, hết hạn sau 1 giờ. Người có URL kết quả có thể tải ảnh trong thời gian đó; URL dùng UUID ngẫu nhiên. Không bật access log chứa URL ảnh ở reverse proxy.
- Dừng/restart backend làm mất phiên và ảnh kết quả; đây là dịch vụ nhỏ cho cá nhân, chưa có lưu trữ dùng chung cho nhiều replica.
- Chỉ nhận ảnh qua HTTPS từ allowlist, có giới hạn kích thước tải và số pixel.
- Trình phân tích request chỉ hỗ trợ các trường khai báo rõ trong `extractShot()`. Không dò URL bất kỳ trong body và không coi ảnh icon là ảnh chụp.
- Giữ nguyên các ID/prompt cũ để không tự suy đoán schema mới, nhưng điều này không đảm bảo backend Locket chấp nhận hoặc tự ghép khung mới. Cần bridge hoạt động để dùng compositor riêng.

## Kiểm tra local

```text
node --test tests/photobooth.test.js
python -m unittest discover -s tests -p "test_*.py" -v
```

Kiểm tra gồm: 73 filter ngoài Photobooth không đổi, đủ 10 asset giải mã được, ghép đúng màu vào từng ô, không hoàn tất khi thiếu ảnh, retry không thêm lượt, chặn URL ngoài allowlist, không lưu/gửi token tài khoản trong chẩn đoán và request tới backend.

`tools/prepare_photobooth.py` tái tạo asset/catalog từ nguồn đã ghi. Cần Python/Pillow và network; mặc định URL xuất trỏ nhánh thử `codex/photobooth-repair` của `nguyenloi2003/locket_module`. Khi phát hành ở `main`, dùng `--ref main` và cập nhật URL trong module tương ứng.
