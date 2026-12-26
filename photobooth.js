/* Photobooth request bridge for Shadowrocket. No AI and no camera UI injection.
 * Keep the two settings empty to collect a local, redacted diagnostic only.
 * Supply YOUR backend origin and its separate token after deploying backend/.
 * Never put a Locket/Firebase token here.
 */
var PB_BACKEND_URL = ""; // Example: https://photos.example.com
var PB_BACKEND_TOKEN = "";

(function (root) {
    "use strict";
    var STORE = "LocketPhotoboothDiagnosticV1";
    var SESSION_STORE = "LocketPhotoboothSessionV1";
    var IDS = ["frame_berry_days", "frame_happy_snap", "frame_sky_diary", "photobooth_4cut", "photobooth_cute", "pb_holo_4cut", "pb_scrapbook_ripped_4cut", "pb_ripped_paper_4cut", "pb_denim_ripped_2x2", "frame_classic_pb"];
    var ALIASES = { pb_strawberry: "frame_berry_days", pb_vintage: "frame_happy_snap", pb_galaxy: "frame_sky_diary", photoboot: "frame_classic_pb" };
    var KEYS = ["data", "result", "input", "request", "filter", "selectedFilter", "filterId", "filter_id", "id", "uid", "prompt", "imageUrl", "image_url", "inputUrl", "input_url", "photoUrl", "photo_url", "downloadUrl", "download_url", "images", "photos", "imageUrls", "image_urls", "outputUrl", "output_url", "status", "error", "message", "details", "url"];

    function get(obj, path) {
        var keys = path.split(".");
        for (var i = 0; i < keys.length; i++) {
            if (!obj || typeof obj !== "object") return undefined;
            obj = obj[keys[i]];
        }
        return obj;
    }
    function normalizeId(value) {
        if (typeof value !== "string") return null;
        if (IDS.indexOf(value) >= 0) return value;
        return Object.prototype.hasOwnProperty.call(ALIASES, value) ? ALIASES[value] : null;
    }
    function extractShot(body) {
        if (!body || typeof body !== "object" || Array.isArray(body)) return null;
        // Additional explicit fields match ExtractPhotoURLAndFilterID in the
        // reference repo's proxy/handler/photobooth.go. No recursive URL scan.
        var idPaths = ["filterId", "filter_id", "filterUid", "filter_uid", "filter", "data.filterId", "data.filter_id", "data.filterUid", "data.filter_uid", "data.filter", "filter.id", "filter.uid", "data.filter.id", "data.filter.uid", "selectedFilter.id", "data.selectedFilter.id", "prompt", "data.prompt"];
        var imagePaths = ["imageUrl", "image_url", "photoUrl", "photo_url", "inputUrl", "input_url", "downloadUrl", "download_url", "url", "data.imageUrl", "data.image_url", "data.photoUrl", "data.photo_url", "data.inputUrl", "data.input_url", "data.downloadUrl", "data.download_url", "data.url", "input.imageUrl", "input.image_url"];
        var id = null, image = null, idPath = null, imagePath = null;
        for (var i = 0; i < idPaths.length && !id; i++) {
            id = normalizeId(get(body, idPaths[i]));
            if (id) idPath = idPaths[i];
        }
        for (var j = 0; j < imagePaths.length && !image; j++) {
            var value = get(body, imagePaths[j]);
            if (typeof value === "string" && /^https:\/\/[^\s]+$/.test(value)) {
                image = value; imagePath = imagePaths[j];
            }
        }
        return id && image ? { frameId: id, imageUrl: image, idPath: idPath, imagePath: imagePath } : null;
    }
    function shape(value, depth) {
        depth = depth || 0;
        if (value === null) return "null";
        if (depth >= 4) return Array.isArray(value) ? "array" : typeof value;
        if (Array.isArray(value)) return { type: "array", length: value.length, sample: value.length ? shape(value[0], depth + 1) : null };
        if (typeof value !== "object") return typeof value;
        var result = {}, other = 0;
        Object.keys(value).slice(0, 100).forEach(function (key) {
            if (KEYS.indexOf(key) >= 0) result[key] = shape(value[key], depth + 1);
            else other++;
        });
        if (other) result.otherKeyCount = other;
        return result;
    }
    function escapeHtml(value) {
        return String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    }
    function parseJson(body) {
        if (typeof body !== "string" || !body || body.length > 2000000) return null;
        try { return JSON.parse(body); } catch (_) { return null; }
    }
    function read(key) {
        try { return typeof $persistentStore !== "undefined" ? $persistentStore.read(key) : null; } catch (_) { return null; }
    }
    function write(key, value) {
        try { if (typeof $persistentStore !== "undefined") $persistentStore.write(value, key); } catch (_) {}
    }
    function newId() {
        return "pb_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 14);
    }
    function shotId(sessionId, shot) {
        // A deterministic identifier, not an authentication credential. Do not
        // persist the signed photo URL. Identical deliveries get the same ID.
        var input = sessionId + "\n" + shot.frameId + "\n" + shot.imageUrl;
        var hashes = [2166136261, 2246822519, 3266489917, 668265263];
        for (var i = 0; i < input.length; i++) {
            for (var j = 0; j < hashes.length; j++) {
                hashes[j] = Math.imul(hashes[j] ^ input.charCodeAt(i), 16777619) >>> 0;
            }
        }
        return "shot_" + hashes.map(function (n) { return ("00000000" + n.toString(16)).slice(-8); }).join("");
    }
    function passRequest(request) {
        var out = { url: request.url, method: request.method, headers: request.headers };
        if (request.bodyBytes !== undefined) out.bodyBytes = request.bodyBytes;
        else if (request.body !== undefined) out.body = request.body;
        return out;
    }
    function synthetic(body, contentType) {
        return { response: { status: 200, headers: { "Content-Type": contentType || "application/json; charset=utf-8", "Cache-Control": "no-store" }, body: body } };
    }
    function resultPayload(data) {
        var urls = { outputUrl: data.outputUrl, output_url: data.outputUrl, url: data.outputUrl, imageUrl: data.outputUrl, image_url: data.outputUrl };
        var result = Object.assign({}, urls, { status: 200, data: urls, photobooth: { received: data.received, required: data.required, complete: data.complete } });
        return JSON.stringify({ result: result });
    }
    function wantsEventStream(headers) {
        var accept = "";
        Object.keys(headers || {}).forEach(function (key) {
            if (key.toLowerCase() === "accept") accept = String(headers[key]);
        });
        var streamQuality = 0, jsonQuality = 0;
        accept.split(",").forEach(function (entry) {
            var parts = entry.toLowerCase().trim().split(";");
            var type = parts.shift().trim(), quality = 1;
            parts.forEach(function (parameter) {
                var match = /^\s*q\s*=\s*([0-9.]+)\s*$/.exec(parameter);
                if (match) quality = Number(match[1]);
            });
            if (!(quality >= 0 && quality <= 1)) quality = 0;
            if (type === "text/event-stream") streamQuality = Math.max(streamQuality, quality);
            if (type === "application/json") jsonQuality = Math.max(jsonQuality, quality);
        });
        return streamQuality > 0 && streamQuality >= jsonQuality;
    }
    function resultResponse(data, headers) {
        var payload = resultPayload(data);
        // Firebase callable streaming uses SSE data frames. A completed image
        // can be returned as one final frame; no fake progress or camera events.
        if (wantsEventStream(headers)) return synthetic("data: " + payload + "\n\n", "text/event-stream; charset=utf-8");
        return synthetic(payload);
    }
    function validBackend(origin) {
        return typeof origin === "string" && /^https:\/\/[A-Za-z0-9.-]+(?::[0-9]+)?$/.test(origin);
    }
    function validResult(data, origin) {
        return data && data.version === 1 && typeof data.received === "number" && data.received >= 1 && data.received <= 4 && data.required === 4 && data.complete === (data.received === 4) && typeof data.outputUrl === "string" && data.outputUrl.indexOf(origin + "/results/") === 0 && /^[a-f0-9]{32}\.jpg$/.test(data.outputUrl.slice((origin + "/results/").length));
    }
    function diagnostic(reason, value, extra) {
        var previous = parseJson(read(STORE)) || { version: 1 };
        previous.updated = new Date().toISOString();
        previous.reason = reason;
        if (value !== undefined) previous.requestShape = shape(value);
        if (extra) Object.keys(extra).forEach(function (key) { previous[key] = extra[key]; });
        write(STORE, JSON.stringify(previous));
    }
    function runtimeCapabilities() {
        var info = { document: typeof document !== "undefined", offscreenCanvas: typeof OffscreenCanvas !== "undefined", httpClient: typeof $httpClient !== "undefined" };
        try { info.canvas2d = info.document && !!document.createElement("canvas").getContext("2d"); } catch (_) { info.canvas2d = false; }
        return info;
    }
    function handleStatus(request) {
        if (/\/locket-photobooth-status\/reset(?:\?|$)/.test(request.url)) {
            // Rotate the session locally. Old server shots expire automatically.
            write(SESSION_STORE, newId());
            write(STORE, "");
        }
        var report = parseJson(read(STORE)) || { version: 1, reason: "no_photobooth_request_seen" };
        report.backendConfigured = validBackend(PB_BACKEND_URL) && PB_BACKEND_TOKEN.length >= 24;
        report.runtime = runtimeCapabilities();
        report.remoteConfig = parseJson(read("LocketRemoteConfigDiagnosticV1")) || { reason: "no_remote_config_hook_seen" };
        if (/\?json(?:=1)?$/.test(request.url)) return synthetic(JSON.stringify(report, null, 2));
        var html = '<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Photobooth</title><style>body{font:16px system-ui;margin:24px;line-height:1.6;background:#f5f5f1;color:#243c32}pre{white-space:pre-wrap;overflow-wrap:anywhere;padding:16px;background:white;border-radius:12px}a{color:#24643f}</style><h1>Chẩn đoán Photobooth</h1><p>Chụp thử một ảnh trong Locket rồi tải lại trang này. Báo cáo chỉ giữ tên trường/kiểu dữ liệu; không giữ ảnh, URL ảnh, token hoặc nội dung prompt.</p><pre>' + escapeHtml(JSON.stringify(report, null, 2)) + '</pre><p><a href="/locket-photobooth-status?json=1">Mở báo cáo JSON</a> · <a href="/locket-photobooth-status/reset">Bắt đầu phiên mới</a></p></html>';
        return synthetic(html, "text/html; charset=utf-8");
    }
    function main() {
        var request = $request;
        if (/^https?:\/\/(?:cdn\.jsdelivr\.net|firebaseremoteconfig\.googleapis\.com)\/locket-photobooth-status(?:\/reset)?(?:\?json(?:=1)?)?$/.test(request.url) || (validBackend(PB_BACKEND_URL) && request.url.indexOf(PB_BACKEND_URL + "/locket-photobooth-status") === 0)) {
            var statusResponse = handleStatus(request).response;
            return $done(typeof $response !== "undefined" ? { body: statusResponse.body, headers: statusResponse.headers } : { response: statusResponse });
        }
        var parsed = parseJson(request.body);
        if (typeof $response !== "undefined") {
            var responseBody = parseJson($response.body);
            diagnostic("upstream_response", undefined, { responseShape: shape(responseBody), responseStatus: String($response.status || $response.statusCode || "unknown").slice(0, 32) });
            return $done($response.bodyBytes !== undefined ? { bodyBytes: $response.bodyBytes } : { body: $response.body });
        }
        var shot = extractShot(parsed);
        if (!shot) {
            diagnostic("payload_not_supported", parsed);
            return $done(passRequest(request));
        }
        diagnostic("request_observed", parsed, { frameId: shot.frameId, idPath: shot.idPath, imagePath: shot.imagePath });
        if (!validBackend(PB_BACKEND_URL) || PB_BACKEND_TOKEN.length < 24) {
            diagnostic("backend_not_configured");
            return $done(passRequest(request));
        }
        if (typeof $httpClient === "undefined" || typeof $httpClient.post !== "function") {
            diagnostic("http_client_unavailable");
            return $done(passRequest(request));
        }
        var sessionId = read(SESSION_STORE);
        if (!sessionId || !/^[A-Za-z0-9_-]{8,100}$/.test(sessionId)) { sessionId = newId(); write(SESSION_STORE, sessionId); }
        var finished = false;
        var deadline = null;
        function finish(result) {
            if (!finished) {
                finished = true;
                if (deadline !== null && typeof clearTimeout === "function") clearTimeout(deadline);
                $done(result);
            }
        }
        if (typeof setTimeout === "function") deadline = setTimeout(function () {
            diagnostic("backend_deadline_exceeded");
            finish(passRequest(request));
        }, 28000);
        try {
            $httpClient.post({ url: PB_BACKEND_URL + "/v1/shot", headers: { "Content-Type": "application/json", Authorization: "Bearer " + PB_BACKEND_TOKEN }, body: JSON.stringify({ frameId: shot.frameId, imageUrl: shot.imageUrl, sessionId: sessionId, requestId: shotId(sessionId, shot) }), timeout: 25 }, function (error, response, body) {
                if (finished) return;
                var output = parseJson(body);
                var code = response && Number(response.status || response.statusCode);
                if (error || code !== 200 || !validResult(output, PB_BACKEND_URL)) {
                    diagnostic("backend_failed", undefined, { backendStatus: isFinite(code) ? code : 0 });
                    return finish(passRequest(request));
                }
                diagnostic("backend_result", undefined, { received: output.received, complete: output.complete, eventStream: wantsEventStream(request.headers) });
                finish(resultResponse(output, request.headers));
            });
        } catch (_) {
            diagnostic("backend_call_failed");
            finish(passRequest(request));
        }
    }
    if (typeof module !== "undefined" && module.exports) module.exports = { extractShot: extractShot, shape: shape, passRequest: passRequest, validBackend: validBackend, validResult: validResult, resultPayload: resultPayload, ids: IDS };
    if (typeof $request !== "undefined" && typeof $done === "function") main();
})(this);
