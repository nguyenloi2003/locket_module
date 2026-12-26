# Kết quả tự kiểm tra — giới hạn xác nhận

Đây là kiểm tra trên Windows, Node.js và Chrome thật chạy headless với profile thử riêng. Không có thiết bị iPhone/Shadowrocket trong môi trường này. **Không xem các kết quả dưới đây là chứng nhận module chạy được trong Shadowrocket hoặc Locket.**

## Lỗi đã tái hiện

URL cũ `https://cdn.jsdelivr.net/locket-photobooth-local-probe` trả HTTP 400 và chuỗi `Invalid URL. The URL structure is /project/version/file.js` khi request đi thẳng tới CDN. Bản v2 dùng file CDN tồn tại thật và response hook; không còn phụ thuộc việc synthetic response ở request phase được hỗ trợ.

File upstream `probe/status.txt` chứa marker `SHADOWROCKET_PROBE_NOT_APPLIED`. Nếu hook không chạy thì người dùng đọc được marker rõ ràng thay cho lỗi URL. Ảnh upstream là ảnh xám 1×1; ảnh từ hook là 2×2 (fixture) hoặc 256×256 (Canvas), giúp tránh báo thành công giả chỉ vì browser tải được một ảnh.

## Kiểm tra bằng trình duyệt thật

Chạy `python tools/test_probe_in_chrome.py`. Harness chỉ mô phỏng context request/response bằng Node VM và chuyển kết quả qua HTTP local. Nó không mô phỏng toàn bộ Shadowrocket, MITM hay iOS.

| Trường hợp | Kết quả quan sát |
|---|---|
| Không chạy hook | Trình duyệt hiện marker fallback, không phải trang probe thành công |
| Hook HTML và PNG chạy trong harness | Trang hiển thị được; ảnh PNG bốn màu 2×2; báo `imageHookApplied: true` |
| Chỉ hook HTML, không hook ảnh | Trang báo ảnh upstream 1×1, `imageHookApplied: false` |
| Script chạy trong DOM thật của Chromium | Canvas xuất PNG 256×256; đọc lại pixel đỏ/vàng đúng giá trị kỳ vọng |

Trường hợp Node VM không có DOM vẫn hiển thị được ảnh fixture, nhưng `scriptRuntime.canvas2d: false`. Vì thế **bốn ô màu xuất hiện không tự chứng minh có Canvas trong runtime Shadowrocket**.

Ảnh chụp từ các lần chạy này:

- `docs/probe-browser-preview.png`: trang HTML + fixture PNG trong harness, runtime Node VM không có Canvas.
- `docs/probe-chromium-canvas.png`: cùng script vẽ bằng Canvas thật trong Chromium, không phải Shadowrocket.

## Kiểm tra tự động khác

- 13 kiểm tra Node: catalog/asset, bảo toàn filter khác, parse payload, chẩn đoán không lộ dữ liệu, passthrough khi lỗi, PNG bytes, các URL hợp lệ và response hook.
- 8 kiểm tra Python cho compositor/backend: vị trí ảnh, số lượt, retry, asset, URL allowlist và ảnh lỗi.
- Kiểm tra cú pháp JavaScript và `git diff --check`.

## Những điều chưa kiểm chứng

- File module có được Shadowrocket trên iPhone áp dụng đúng vào config đang dùng không.
- Cơ chế MITM, engine WebView và hỗ trợ `bodyBytes` của bản Shadowrocket cụ thể.
- Đọc/giải mã ảnh chụp, lưu nhiều lượt trong runtime iOS và việc Locket tải ảnh kết quả local.
- Backend đã triển khai Render Free; chưa có kết quả chạy Photobooth end-to-end trong Locket.

## Kiểm tra bản Render đã triển khai — 2026-12-26

URL: https://locket-photobooth-x60l.onrender.com. Code triển khai: `8626885f5f9249e82667545feb351fd7bf1e912e`.

- `/health` HTTP 200, nhận diện đúng service và 10 khung.
- Module riêng và script cấu hình tự động đều HTTP 200. Không công bố token/link riêng trong repo.
- Gửi 4 request HTTP thật với ảnh Labrador mẫu công khai của TensorFlow trên Google Storage: tiến độ 1/4, 2/4, 3/4, 4/4; chỉ lượt cuối báo complete.
- Retry lượt đầu trả cùng kết quả, không tăng số ảnh.
- Tải URL kết quả thật và giải mã JPEG 1080×1080 thành công; đã reset phiên thử.
- Kiểm tra này dùng cùng ảnh mẫu cho bốn lượt để xác nhận đường mạng và API. Kiểm tra thứ tự bốn ảnh khác màu có trong test local.
- 10 test Python và 14 test Node đạt. Chưa chạy Docker local vì máy không có lệnh Docker; Render đã build và chạy image thành công.
- Không sử dụng tài khoản hoặc ảnh cá nhân Locket. Chưa kiểm chứng giao diện/endpoint thực tế trên iPhone.

Nhánh `main` không được cập nhật bằng bản thử này. Cần bằng chứng từ runtime Shadowrocket thật trước khi gọi đây là bản Photobooth dùng được trên iPhone.
