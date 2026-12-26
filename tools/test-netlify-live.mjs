// No credentials are accepted on the command line: the private bridge URL is
// supplied through PHOTOBOOTH_TEST_MODULE_URL, and its token stays in memory.
import assert from 'node:assert/strict';
import { writeFile, mkdir } from 'node:fs/promises';
import sharp from 'sharp';
import vm from 'node:vm';
const moduleUrl = process.env.PHOTOBOOTH_TEST_MODULE_URL;
if (!moduleUrl) throw Error('Set PHOTOBOOTH_TEST_MODULE_URL privately');
const origin = new URL(moduleUrl).origin;
async function read(url, init) {
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(45_000) });
  if (!response.ok) throw Error(`HTTP ${response.status} on ${new URL(url).pathname.split('/')[1]}`);
  return response;
}
const bridge = await (await read(moduleUrl.replace('Locket-Photobooth.module', 'photobooth.js'))).text();
const token = JSON.parse(bridge.match(/var PB_BACKEND_TOKEN = ("[^"]+");/)[1]);
const headers = { authorization: 'Bearer ' + token, 'content-type': 'application/json' };
const module = await (await read(moduleUrl)).text();
assert.ok(module.includes(origin + '/install/') && !module.includes('/main/force.js'));
const health = await (await read(origin + '/health')).json();
assert.equal(health.version, 'netlify-v1');
const sources = [
  'https://storage.googleapis.com/download.tensorflow.org/example_images/YellowLabradorLooking_new.jpg',
  'https://storage.googleapis.com/download.tensorflow.org/example_images/592px-Red_sunflower.jpg',
  'https://storage.googleapis.com/download.tensorflow.org/example_images/grace_hopper.jpg',
  'https://storage.googleapis.com/cloud-samples-data/vision/face/faces.jpeg'
];
const sessionId = 'live-' + crypto.randomUUID(), timings = [], responses = [], dimensions = [];
for (let n = 0; n < 4; n++) {
  const payload = { frameId: 'frame_happy_snap', sessionId, requestId: sessionId + '-' + n, imageUrl: sources[n] };
  const start = performance.now();
  const output = await (await read(origin + '/v1/shot', { method: 'POST', headers, body: JSON.stringify(payload) })).json();
  timings.push(Math.round(performance.now() - start));
  assert.equal(output.received, n + 1); assert.equal(output.complete, n === 3);
  responses.push(output);
  const photo = await sharp(Buffer.from(await (await read(output.outputUrl)).arrayBuffer())).metadata();
  dimensions.push([photo.width, photo.height]);
  const retry = await (await read(origin + '/v1/shot', { method: 'POST', headers, body: JSON.stringify(payload) })).json();
  assert.deepEqual(retry, output);
}
const final = Buffer.from(await (await read(responses[3].outputUrl)).arrayBuffer());
const metadata = await sharp(final).metadata();
assert.equal(metadata.format, 'jpeg'); assert.equal(metadata.width, 1080);
assert.ok(dimensions.every(([width, height]) => width === metadata.width && height === metadata.height), 'partial and final images keep identical dimensions');
// Execute the actual hosted Shadowrocket script, with a real HTTPS backend
// request. This validates bridge wiring, not the proprietary iOS runtime/UI.
const persistent = new Map();
async function runHostedBridge(accept) { return new Promise((resolve, reject) => {
  const deadline = setTimeout(() => reject(Error('bridge_timeout')), 30_000);
  const context = {
    $request: { url: 'https://api.locketcamera.com/generateFilteredImage', method: 'POST', headers: { Authorization: 'Bearer ACCOUNT_MUST_NOT_LEAK', Accept: accept }, body: JSON.stringify({ data: { filterId: 'frame_happy_snap', imageUrl: sources[0] } }) },
    $persistentStore: { read: key => persistent.get(key) || null, write: (value, key) => { persistent.set(key, value); return true; } },
    $httpClient: { post: (options, callback) => {
      assert.equal(options.url, origin + '/v1/shot');
      assert.ok(!JSON.stringify(options).includes('ACCOUNT_MUST_NOT_LEAK'));
      fetch(options.url, { method: 'POST', headers: options.headers, body: options.body, signal: AbortSignal.timeout(25_000) })
        .then(async response => callback(null, { status: response.status }, await response.text())).catch(error => callback(String(error)));
    } },
    $done: result => { clearTimeout(deadline); resolve(result); },
    setTimeout, clearTimeout, console: { log() {} }
  };
  vm.runInNewContext(bridge, context, { timeout: 1000 });
}); }
const bridged = await runHostedBridge('application/json');
assert.equal(bridged.response.status, 200);
const bridgedBody = JSON.parse(bridged.response.body);
assert.ok(bridgedBody.result.outputUrl.startsWith(origin + '/results/'));
const streamed = await runHostedBridge('text/event-stream');
assert.match(streamed.response.headers['Content-Type'], /^text\/event-stream/);
assert.ok(streamed.response.body.endsWith('\n\n'));
const streamBody = JSON.parse(streamed.response.body.slice(6).trim());
assert.ok(streamBody.result.outputUrl.startsWith(origin + '/results/'));
await mkdir('test-output/netlify-live', { recursive: true });
await writeFile('test-output/netlify-live/final.jpg', final);
const report = { backend: origin, passed: true, distinctSourceURLs: 4, duplicateRetries: 4, hostedBridgeNodeVM: true, hostedBridgeJSONAndSSE: true, received: responses.map(r => r.received), imageDimensions: dimensions, milliseconds: timings, jpeg: { width: metadata.width, height: metadata.height, bytes: final.length }, nativeLocketVerified: false };
await writeFile('test-output/netlify-live/report.json', JSON.stringify(report, null, 2));
console.log(JSON.stringify(report));
