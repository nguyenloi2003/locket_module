/* Local HTTP harness for the diagnostic page, not a Shadowrocket emulator.
 * Normal hooks execute in Node VM; browser-runtime runs the same probe in the
 * actual Chromium DOM to verify Canvas drawing/PNG encoding separately.
 */
"use strict";
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const root = path.resolve(__dirname, "..");
const source = fs.readFileSync(path.join(root, "photobooth-local-probe.js"), "utf8");
const marker = fs.readFileSync(path.join(root, "probe/status.txt"), "utf8");
const fixture = fs.readFileSync(path.join(root, "probe/color-chart.png"));
const store = {};
const base = "/gh/nguyenloi2003/locket_module@fixture/probe/";
function invoke(file, upstream, mode) {
    let output;
    vm.runInNewContext(source, {
        $request: { url: "https://cdn.jsdelivr.net" + base + file },
        $response: upstream,
        $persistentStore: { read: key => store[key], write: (value, key) => { store[key] = value; } },
        $done: result => { output = result; },
    }, { timeout: 1000 });
    if (!output) throw Error("Probe did not complete");
    return output;
}
const browserRuntime = `<!doctype html><meta charset="utf-8"><title>Actual Chromium Canvas test</title><h1>Actual Chromium Canvas test</h1><img id="chart"><pre id="report">pending</pre><script>
var saved;
var $request={url:"https://cdn.jsdelivr.net${base}color-chart.png"};
var $response={status:200,body:""};
var $persistentStore={write:function(value){saved=JSON.parse(value)}};
function $done(result){var img=document.getElementById('chart');img.onload=function(){var c=document.createElement('canvas');c.width=img.naturalWidth;c.height=img.naturalHeight;var ctx=c.getContext('2d');ctx.drawImage(img,0,0);saved.width=c.width;saved.height=c.height;saved.topLeft=Array.from(ctx.getImageData(32,32,1,1).data);saved.bottomRight=Array.from(ctx.getImageData(200,200,1,1).data);document.getElementById('report').textContent=JSON.stringify(saved)};img.src=URL.createObjectURL(new Blob([result.bodyBytes],{type:'image/png'}));}
</script><script src="/runtime-source.js"></script>`;
const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    if (url.pathname === "/runtime-source.js") {
        res.writeHead(200, { "Content-Type": "application/javascript" });res.end(source);return;
    }
    if (url.pathname === "/browser-runtime.html") {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });res.end(browserRuntime);return;
    }
    if (!url.pathname.startsWith(base)) { res.writeHead(404);res.end("not found");return; }
    const isPage = url.pathname.endsWith("/status.txt");
    const isImage = url.pathname.endsWith("/color-chart.png");
    if (!isPage && !isImage) { res.writeHead(404);res.end("not found");return; }
    // A cookie carries only the selected test scenario, never account data.
    let mode = url.searchParams.get("mode") || /mode=(off|image-off|on)/.exec(req.headers.cookie || "")?.[1] || "on";
    res.setHeader("Set-Cookie", "mode=" + mode + "; Path=/; SameSite=Lax");
    if (mode === "off" || (isImage && mode === "image-off")) {
        res.writeHead(200, { "Content-Type": isImage ? "image/png" : "text/plain; charset=utf-8" });
        res.end(isImage ? fixture : marker);return;
    }
    try {
        const response = invoke(isPage ? "status.txt" : "color-chart.png", { status: 200, body: isPage ? marker : "", bodyBytes: isImage ? fixture.buffer.slice(fixture.byteOffset, fixture.byteOffset + fixture.byteLength) : undefined });
        const body = response.bodyBytes !== undefined ? Buffer.from(response.bodyBytes) : Buffer.from(response.body || "");
        res.writeHead(response.status || 200, { ...(response.headers || {}), "Content-Length": body.length });
        res.end(body);
    } catch (error) { res.writeHead(500);res.end(String(error)); }
});
server.listen(0, "127.0.0.1", () => process.stdout.write(JSON.stringify({ port: server.address().port, base }) + "\n"));
