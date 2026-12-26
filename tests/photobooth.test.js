"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { execFileSync } = require("node:child_process");
const bridge = require("../photobooth.js");
const root = path.resolve(__dirname, "..");
const script = fs.readFileSync(path.join(root, "photobooth.js"), "utf8");
const source = fs.readFileSync(path.join(root, "force.js"), "utf8");
function readCatalog(text) {
    const start = text.indexOf("[", text.indexOf("var customPhotoboothFilters"));
    return JSON.parse(text.slice(start, text.indexOf(";", start)));
}
function run(extra, configured) {
    let code = script;
    if (configured) code = code.replace('var PB_BACKEND_URL = "";', 'var PB_BACKEND_URL = "https://photos.example.com";').replace('var PB_BACKEND_TOKEN = "";', 'var PB_BACKEND_TOKEN = "own-backend-token-1234567890";');
    let calls = [];
    const store = {};
    const context = Object.assign({ $done: x => calls.push(x), $persistentStore: { read: k => store[k] || null, write: (value, key) => { store[key] = value; return true; } } }, extra);
    vm.runInNewContext(code, context, { timeout: 1000 });
    return { calls, store };
}
const request = { url: "https://api.locketcamera.com/generateFilteredImage", method: "POST", headers: { Authorization: "Bearer LOCKET_SECRET", Cookie: "SESSION_SECRET" }, body: JSON.stringify({ data: { filterId: "photobooth_4cut", imageUrl: "https://firebasestorage.googleapis.com/p.jpg?token=PHOTO_SECRET" } }) };

test("replace all ten dead Photobooth entries, preserve all 73 other entries", () => {
    const before = readCatalog(execFileSync("git", ["show", "HEAD:force.js"], { cwd: root, encoding: "utf8" }));
    const after = readCatalog(source);
    assert.equal(after.length, 83);
    assert.deepEqual(after.filter(x => x.category !== "Photobooth"), before.filter(x => x.category !== "Photobooth"));
    const changed = after.filter(x => x.category === "Photobooth");
    assert.equal(changed.length, 10);
    assert.deepEqual(changed.map(x => x.id), before.filter(x => x.category === "Photobooth").map(x => x.id));
    for (const item of changed) {
        assert.ok(item.imageUrl.startsWith("https://raw.githubusercontent.com/nguyenloi2003/locket_module/refs/heads/"));
        assert.ok(item.imageUrl.includes("/assets/photobooth/"));
        assert.ok(!JSON.stringify(item).includes("mhiep20077"));
        const asset = item.imageUrl.split("/assets/photobooth/")[1];
        assert.ok(fs.existsSync(path.join(root, "assets/photobooth", asset)));
    }
});
test("Locket Remote Config enables the filter button without an app-specific User-Agent", () => {
    const url = "https://firebaseremoteconfig.googleapis.com/v1/projects/locket-4252a/namespaces/firebase:fetch";
    for (const headers of [{ "User-Agent": "FirebaseRemoteConfig/11.0 CFNetwork/1" }, {}]) {
        let output;
        vm.runInNewContext(source, { $request: { url, headers }, $response: { body: JSON.stringify({ entries: {} }) }, console: { log() {} }, $done: value => { output = JSON.parse(value.body); } });
        const config = JSON.parse(output.entries.camera_filter_config);
        assert.equal(config.showFilterButton, true);
        assert.equal(config.sheetEnabled, true);
        assert.equal(output.entries.camera_filter_sheet_enabled, "true");
        assert.equal(output.entries.camera_filter_picker_enabled, "true");
        assert.equal(output.entries.cameraFilterConfig, output.entries.camera_filter_config);
        assert.equal(JSON.parse(output.entries.feature_gates).camera_filter_sheet, "enabled");
        assert.equal(config.filters.filter(x => x.category === "Photobooth").length, 10);
    }
    let output;
    vm.runInNewContext(source, { $request: { url: "https://firebaseremoteconfig.googleapis.com/v1/projects/unrelated/namespaces/firebase:fetch", headers: {} }, $response: { body: '{"entries":{"keep":"unchanged"}}' }, console: { log() {} }, $done: value => { output = JSON.parse(value.body); } });
    assert.deepEqual(output.entries, { keep: "unchanged" });
});
test("rewritten configs use UPDATE so Firebase does not discard entries on NO_CHANGE", () => {
    for (const state of ["NO_CHANGE", "EMPTY_CONFIG", "UPDATE"]) {
        let output, diagnostic;
        vm.runInNewContext(source, {
            $request: { url: "https://firebaseremoteconfig.googleapis.com/v1/projects/locket-4252a/namespaces/firebase:fetch", headers: {} },
            $response: { body: JSON.stringify({ state, entries: {} }) }, console: { log() {} },
            $persistentStore: { write: (value, key) => { assert.equal(key, "LocketRemoteConfigDiagnosticV1"); diagnostic = JSON.parse(value); } },
            $done: value => { output = JSON.parse(value.body); }
        });
        assert.equal(output.state, "UPDATE");
        assert.equal(diagnostic.upstreamState, state);
        assert.equal(diagnostic.rewriteApplied, true);
        assert.equal(diagnostic.show_filter_button, true);
        assert.equal(diagnostic.pickerEnabled, true);
        assert.equal(diagnostic.configAliasesMatch, true);
        assert.equal(diagnostic.filterCount, 83);
        // Mirrors the early NO_CHANGE return in Firebase's RCNConfigContent.m.
        const sdkReadsEntries = response => response.state === "UPDATE" ? response.entries : null;
        assert.ok(sdkReadsEntries(output).camera_filter_config);
        assert.equal(sdkReadsEntries({ state: "NO_CHANGE", entries: output.entries }), null);
    }
});
test("extract only known Photobooth IDs and explicit input image fields", () => {
    assert.equal(bridge.extractShot(JSON.parse(request.body)).frameId, "photobooth_4cut");
    assert.equal(bridge.extractShot({ filterId: "unknown_ai", imageUrl: "https://example.com/a.jpg" }), null);
    assert.equal(bridge.extractShot({ filterId: "photobooth_4cut", iconUrl: "https://example.com/icon.png" }), null);
    assert.equal(bridge.extractShot({ prompt: "pb_strawberry", imageUrl: "https://example.com/a.jpg" }).frameId, "frame_berry_days");
});
test("diagnostics do not store photo URLs, account headers, prompt values, or arbitrary keys", () => {
    const input = JSON.parse(request.body);
    input.data.prompt = "PRIVATE_PROMPT";
    input.data.email = "person@example.com";
    input.data["PRIVATE_UID_AS_KEY"] = "value";
    const result = run({ $request: { ...request, body: JSON.stringify(input) } });
    assert.equal(result.calls.length, 1);
    assert.equal(result.calls[0].body, JSON.stringify(input));
    const stored = JSON.stringify(result.store);
    for (const secret of ["PHOTO_SECRET", "PRIVATE_PROMPT", "person@example.com", "PRIVATE_UID_AS_KEY", "LOCKET_SECRET", "SESSION_SECRET"]) assert.ok(!stored.includes(secret));
});
test("configured request sends only own-backend authentication and completes with real server result", () => {
    let sent;
    const result = run({ $request: request, $httpClient: { post: (req, callback) => {
        sent = req;
        callback(null, { status: 200 }, JSON.stringify({ version: 1, received: 1, required: 4, complete: false, outputUrl: "https://photos.example.com/results/" + "a".repeat(32) + ".jpg" }));
    } } }, true);
    assert.equal(result.calls.length, 1);
    assert.equal(result.calls[0].response.status, 200);
    assert.equal(sent.headers.Cookie, undefined);
    assert.ok(!JSON.stringify(sent).includes("LOCKET_SECRET"));
    assert.equal(JSON.parse(result.calls[0].response.body).result.photobooth.complete, false);
});
test("duplicate deliveries reuse a request ID without storing the photo URL", () => {
    const memory = {}; const sent = [];
    const extra = { $request: request, $persistentStore: { read: k => memory[k], write: (v,k) => { memory[k]=v; } }, $httpClient: { post: req => sent.push(JSON.parse(req.body)) } };
    run(extra, true); run(extra, true);
    assert.equal(sent[0].requestId, sent[1].requestId);
    assert.equal(sent[0].sessionId, sent[1].sessionId);
    assert.ok(!JSON.stringify(memory).includes('PHOTO_SECRET'));
});
test("independent deadline finishes once and ignores a late backend callback", () => {
    let fireDeadline, reply;
    const result = run({ $request: request, setTimeout: fn => { fireDeadline=fn;return 1; }, clearTimeout: () => {}, $httpClient: { post: (_,cb) => { reply=cb; } } }, true);
    assert.equal(result.calls.length, 0);
    fireDeadline();
    assert.equal(result.calls.length, 1);
    reply(null,{status:200},JSON.stringify({version:1,received:1,required:4,complete:false,outputUrl:'https://photos.example.com/results/'+'a'.repeat(32)+'.jpg'}));
    assert.equal(result.calls.length, 1);
});
test("backend errors preserve original request and never fake a successful image", () => {
    const result = run({ $request: request, $httpClient: { post: (_, callback) => callback(null, { status: 502 }, '{"error":"failed"}') } }, true);
    assert.equal(result.calls.length, 1);
    assert.equal(result.calls[0].response, undefined);
    assert.equal(result.calls[0].body, request.body);
    assert.equal(result.calls[0].headers.Authorization, request.headers.Authorization);
});
test("response diagnostic passes original body or bytes unchanged", () => {
    const raw = '{"error":{"message":"PRIVATE_ERROR"}}';
    const result = run({ $request: request, $response: { status: 403, body: raw } });
    assert.equal(result.calls[0].body, raw);
    assert.ok(!JSON.stringify(result.store).includes("PRIVATE_ERROR"));
    const bytes = new Uint8Array([31, 139, 8]);
    const binary = run({ $request: request, $response: { status: 200, bodyBytes: bytes } });
    assert.deepEqual(binary.calls[0].bodyBytes, bytes);
});
test("status page and reset remain local synthetic responses", () => {
    const result = run({ $request: { url: "https://cdn.jsdelivr.net/locket-photobooth-status?json=1" } });
    assert.equal(JSON.parse(result.calls[0].response.body).reason, "no_photobooth_request_seen");
});
test("hosted status replaces the real upstream response", () => {
    const result = run({ $request: { url: "https://photos.example.com/locket-photobooth-status?json=1" }, $response: { status: 200, body: "SHADOWROCKET_HOOK_NOT_APPLIED" } }, true);
    assert.equal(result.calls[0].response, undefined);
    assert.equal(JSON.parse(result.calls[0].body).backendConfigured, true);
    assert.equal(result.calls[0].headers["Content-Type"], "application/json; charset=utf-8");
});

test("local probe returns a valid embedded PNG even without DOM", () => {
    const probe = fs.readFileSync(path.join(root, "photobooth-local-probe.js"), "utf8");
    let result, report;
    vm.runInNewContext(probe, { $request: { url: "https://cdn.jsdelivr.net/locket-photobooth-probe.png" }, $response: { status: 404, body: "not found" }, $persistentStore: { write: value => { report = JSON.parse(value); } }, $done: value => { result = value; } }, { timeout: 1000 });
    const bytes = Buffer.from(result.bodyBytes);
    assert.equal(bytes.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
    assert.equal(bytes.readUInt32BE(16), 2);
    assert.equal(bytes.readUInt32BE(20), 2);
    assert.equal(report.imageSource, "embedded_fixture");
    assert.equal(report.canvas2d, false);
    assert.equal(result.status, 200);
});

test("probe distinguishes script Canvas encoding from browser Canvas", () => {
    const probe = fs.readFileSync(path.join(root, "photobooth-local-probe.js"), "utf8");
    let report, rectangles = 0;
    vm.runInNewContext(probe, { document: { createElement: () => ({ getContext: () => ({ fillRect: () => { rectangles++; } }), toDataURL: () => "data:image/png;base64,iVBORw0KGgo=" }) }, $request: { url: "https://cdn.jsdelivr.net/locket-photobooth-probe.png" }, $response: {}, $persistentStore: { write: value => { report = JSON.parse(value); } }, $done: () => {} }, { timeout: 1000 });
    assert.equal(rectangles, 4);
    assert.equal(report.imageSource, "script_canvas");
    assert.equal(report.pngEncode, true);
});

test("the legacy probe host remains supported and unrelated CDN responses are unchanged", () => {
    const probe = fs.readFileSync(path.join(root, "photobooth-local-probe.js"), "utf8");
    let legacy, unrelated;
    vm.runInNewContext(probe, { $request: { url: "https://firebaseremoteconfig.googleapis.com/locket-photobooth-probe.png" }, $response: { body: "old" }, $done: value => { legacy = value; } }, { timeout: 1000 });
    assert.equal(legacy.status, 200);
    vm.runInNewContext(probe, { $request: { url: "https://cdn.jsdelivr.net/gh/user/repo/file.js" }, $response: { body: "unrelated source" }, $done: value => { unrelated = value; } }, { timeout: 1000 });
    assert.equal(unrelated.body, "unrelated source");
    assert.equal(unrelated.bodyBytes, undefined);
});

test("real upstream text is rewritten using a response hook, without synthetic-request assumptions", () => {
    const probe = fs.readFileSync(path.join(root, "photobooth-local-probe.js"), "utf8");
    const marker = fs.readFileSync(path.join(root, "probe/status.txt"), "utf8");
    let result;
    vm.runInNewContext(probe, { $request: { url: "https://cdn.jsdelivr.net/gh/nguyenloi2003/locket_module@fixture/probe/status.txt" }, $response: { status: 200, body: marker }, $done: value => { result = value; } }, { timeout: 1000 });
    assert.equal(result.status, 200);
    assert.equal(result.response, undefined);
    assert.equal(result.headers["Content-Type"], "text/html; charset=utf-8");
    assert.ok(result.body.includes('"htmlHookApplied": true'));
    assert.ok(result.body.includes('img.src="color-chart.png"'));
    assert.ok(!result.body.includes("SHADOWROCKET_PROBE_NOT_APPLIED"));
});

test("real image route is replaced with PNG rather than passing the upstream fixture unchanged", () => {
    const probe = fs.readFileSync(path.join(root, "photobooth-local-probe.js"), "utf8");
    let result;
    vm.runInNewContext(probe, { $request: { url: "https://cdn.jsdelivr.net/gh/nguyenloi2003/locket_module@fixture/probe/color-chart.png?t=123" }, $response: { status: 200, body: "" }, $done: value => { result = value; } }, { timeout: 1000 });
    const bytes = Buffer.from(result.bodyBytes);
    assert.equal(bytes.readUInt32BE(16), 2);
    assert.equal(bytes.readUInt32BE(20), 2);
});

test("both installable probe modules use real files and response hooks on the non-Firebase host", () => {
    for (const file of ["Photobooth-Local-Probe.module", "Photobooth-Local-Probe-CDN.module"]) {
        const text = fs.readFileSync(path.join(root, file), "utf8");
        assert.ok(!text.includes("firebaseremoteconfig"));
        assert.ok(text.includes("hostname = %APPEND% cdn.jsdelivr.net"));
        const patterns = [...text.matchAll(/pattern=([^,]+), script-path=/g)].map(match => new RegExp(match[1]));
        assert.equal(patterns.length, 2);
        assert.equal((text.match(/type=http-response/g) || []).length, 2);
        assert.ok(!text.includes("type=http-request"));
        const ref = /locket_module@([0-9a-f]{40})/.exec(text)[1];
        const base = "https://cdn.jsdelivr.net/gh/nguyenloi2003/locket_module@" + ref + "/probe/";
        assert.ok(patterns[0].test(base + "status.txt"));
        assert.ok(patterns[1].test(base + "color-chart.png?t=123"));
        assert.ok(patterns.every(pattern => !pattern.test("https://cdn.jsdelivr.net/gh/user/repo/script.js")));
    }
});
