/* Tests ONLY a generated color chart. No photos, account data, or backend.
 * Install the companion .module and open the status URL in Safari.
 * A successful chart proves the local image-response path in Safari, not yet
 * that Locket's image loader accepts it or that remote photos can be decoded.
 */
(function () {
    "use strict";
    var STORE = "LocketPhotoboothLocalProbeV1";
    var FIXTURE = "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGN47+KidDSOwbrp26vNHAApbgYVfMfd9gAAAABJRU5ErkJggg==";
    function decodeBase64(value) {
        var alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        var clean = value.replace(/=+$/, ""), result = [], buffer = 0, bits = 0;
        for (var i = 0; i < clean.length; i++) {
            var n = alphabet.indexOf(clean.charAt(i));
            if (n < 0) continue;
            buffer = (buffer << 6) | n; bits += 6;
            if (bits >= 8) { bits -= 8; result.push((buffer >> bits) & 255); }
        }
        return new Uint8Array(result);
    }
    function runtime() {
        var info = { document: typeof document !== "undefined", offscreenCanvas: typeof OffscreenCanvas !== "undefined", typedArrays: typeof Uint8Array !== "undefined", canvas2d: false, pngEncode: false };
        var base64 = FIXTURE;
        try {
            if (info.document) {
                var canvas = document.createElement("canvas");
                canvas.width = 256; canvas.height = 256;
                var ctx = canvas.getContext("2d");
                info.canvas2d = !!ctx;
                if (ctx) {
                    var colors = ["#ef4444", "#22c55e", "#3b82f6", "#eab308"];
                    for (var i = 0; i < 4; i++) {
                        ctx.fillStyle = colors[i];
                        ctx.fillRect((i % 2) * 128, Math.floor(i / 2) * 128, 128, 128);
                    }
                    var uri = canvas.toDataURL("image/png");
                    if (typeof uri === "string" && uri.indexOf("data:image/png;base64,") === 0) {
                        base64 = uri.slice(22); info.pngEncode = true;
                    }
                }
            }
        } catch (_) { info.canvasError = true; }
        info.imageSource = info.pngEncode ? "script_canvas" : "embedded_fixture";
        return { info: info, base64: base64 };
    }
    var probe = runtime();
    var request = typeof $request !== "undefined" ? $request : { url: "" };
    var url = request.url || "";
    if (typeof $response !== "undefined") {
        if (!/^https?:\/\/(?:cdn\.jsdelivr\.net|firebaseremoteconfig\.googleapis\.com)\/locket-photobooth-probe\.png(?:\?.*)?$/.test(url)) return $done({ body: $response.body });
        var bytes = decodeBase64(probe.base64);
        probe.info.phase = "image_response";
        probe.info.bytes = bytes.length;
        try { $persistentStore.write(JSON.stringify(probe.info), STORE); } catch (_) {}
        return $done({ status: 200, headers: { "Content-Type": "image/png", "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*" }, bodyBytes: bytes.buffer });
    }
    var previous = null;
    try { previous = JSON.parse($persistentStore.read(STORE) || "null"); } catch (_) {}
    var info = { requestRuntime: probe.info, previousImageResponse: previous };
    var raw = JSON.stringify(info, null, 2);
    var safe = raw.replace(/&/g, "&amp;").replace(/</g, "&lt;");
    var html = '<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Thử ghép local</title><style>body{font:16px system-ui;margin:24px;line-height:1.6;color:#243c32;background:#f5f5f0}img{width:256px;height:256px;border:8px solid white;border-radius:12px;image-rendering:pixelated}textarea{display:block;width:100%;min-height:260px;font:13px monospace;padding:12px;box-sizing:border-box}button{padding:12px;margin:16px 0}</style><h1>Thử ảnh local trong Shadowrocket</h1><p>Đây là ảnh bốn màu tạo từ code/fixture, không có ảnh cá nhân. Nếu thấy đủ bốn màu, đường trả PNG local hoạt động trong Safari. Canvas trong script và việc Locket chấp nhận ảnh vẫn là hai kiểm tra riêng.</p><img id="chart" alt="Đang kiểm tra đường PNG"><p id="status">Đang tải ảnh thử…</p><button onclick="location.reload()">Tải lại báo cáo</button><textarea id="report" readonly>' + safe + '</textarea><script>var report=JSON.parse(document.getElementById("report").value);var img=document.getElementById("chart");function update(ok){report.safariImageLoaded=ok;report.width=img.naturalWidth;report.height=img.naturalHeight;document.getElementById("report").value=JSON.stringify(report,null,2);document.getElementById("status").textContent=ok?"Đã nhận ảnh PNG local. Tải lại báo cáo một lần để lấy thông tin engine của response.":"Chưa nhận được PNG: cần kiểm tra hook, MITM hoặc bodyBytes của engine.";}img.onload=function(){update(true)};img.onerror=function(){update(false)};img.src="/locket-photobooth-probe.png?t="+Date.now();</script></html>';
    $done({ response: { status: 200, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" }, body: html } });
})();
