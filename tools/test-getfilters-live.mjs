import assert from 'node:assert/strict';
import vm from 'node:vm';
import sharp from 'sharp';
import { mkdir, writeFile } from 'node:fs/promises';
const moduleURL = process.env.PHOTOBOOTH_TEST_MODULE_URL;
if (!moduleURL) throw Error('Set PHOTOBOOTH_TEST_MODULE_URL privately');
const origin = new URL(moduleURL).origin;
async function read(url, options) {
  const response = await fetch(url, { ...options, signal: AbortSignal.timeout(25_000) });
  assert.equal(response.status, 200, 'expected successful HTTP response');
  return response;
}
const module = await (await read(moduleURL)).text();
const rule = module.split('\n').find(line => line.startsWith('locket_pb_filters ='));
assert.ok(rule, 'getFilters hook deployed');
const bridge = await (await read(rule.match(/script-path=([^,\s]+)/)[1])).text();
const token = JSON.parse(bridge.match(/var PB_BACKEND_TOKEN = ("[^"]+");/)[1]);
assert.equal((await fetch(origin + '/getFilters')).status, 401);
const catalog = await (await read(origin + '/getFilters', { method: 'POST', headers: { Authorization: 'Bearer ' + token } })).json();
assert.equal(catalog.data.filters.length, 10);
assert.deepEqual(catalog.data, catalog.result.data);
const urls = [...new Set(catalog.data.filters.flatMap(item => [item.imageUrl, item.iconUrl]))];
for (let offset = 0; offset < urls.length; offset += 4) {
  await Promise.all(urls.slice(offset, offset + 4).map(async url => {
    assert.equal(new URL(url).origin, origin);
    assert.equal((await sharp(Buffer.from(await (await read(url)).arrayBuffer())).metadata()).format, 'png');
  }));
}
const persistent = new Map();
async function run(request, response) {
  return new Promise((resolve, reject) => {
    const deadline = setTimeout(() => reject(Error('bridge_timeout')), 15_000);
    vm.runInNewContext(bridge, {
      $request: request, ...(response ? { $response: response } : {}),
      $persistentStore: { read: key => persistent.get(key) || null, write: (value, key) => { persistent.set(key, value); return true; } },
      $httpClient: { post: (options, callback) => {
        assert.ok(!JSON.stringify(options).includes('ACCOUNT_MUST_NOT_LEAK'));
        assert.ok(!JSON.stringify(options).includes('FRIEND_LOCAL_ONLY'));
        fetch(options.url, { method: 'POST', headers: options.headers, body: options.body, signal: AbortSignal.timeout(12_000) })
          .then(async value => callback(null, { status: value.status }, await value.text())).catch(error => callback(String(error)));
      } },
      $done: value => { clearTimeout(deadline); resolve(value); }, setTimeout, clearTimeout, console: { log() {} }
    }, { timeout: 1000 });
  });
}
const upstream = { result: { status: 200, data: { filters: [{ id: 'native-filter' }], friend_filters: [{ uid: 'FRIEND_LOCAL_ONLY' }] } } };
const merged = await run({ url: 'https://api.locketcamera.com/getFilters', headers: { Authorization: 'Bearer ACCOUNT_MUST_NOT_LEAK' }, body: '{}' }, { status: 200, body: JSON.stringify(upstream), headers: {} });
const data = JSON.parse(merged.body).result.data;
assert.equal(data.filters.length, 11);
assert.deepEqual(data.friend_filters, upstream.result.data.friend_filters);
const selected = data.filters.find(item => item.id === 'frame_happy_snap');
assert.ok(selected);
const processed = await run({ url: 'https://api.locketcamera.com/generateFilteredImage', headers: { Accept: 'text/event-stream', Authorization: 'Bearer ACCOUNT_MUST_NOT_LEAK' }, body: JSON.stringify({ data: { filterId: selected.id, imageUrl: 'https://storage.googleapis.com/download.tensorflow.org/example_images/592px-Red_sunflower.jpg' } }) });
assert.match(processed.response.headers['Content-Type'], /^text\/event-stream/);
const output = JSON.parse(processed.response.body.slice(6).trim()).result;
assert.equal(output.photobooth.received, 1);
assert.equal((await sharp(Buffer.from(await (await read(output.outputUrl)).arrayBuffer())).metadata()).format, 'jpeg');
const report = { backend: origin, passed: true, filters: 10, pngAssetsDecoded: urls.length, nativeFilterPreserved: true, friendFiltersPreserved: true, selectedFilterToCompositionSSE: true, nativeLocketVerified: false };
await mkdir('test-output/getfilters-live', { recursive: true });
await writeFile('test-output/getfilters-live/report.json', JSON.stringify(report, null, 2));
console.log(JSON.stringify(report));
