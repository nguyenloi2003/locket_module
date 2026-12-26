// Execute the public reference worker against an in-memory KV and fake composer.
// No images/accounts are sent to the reference author's service.
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
const file = process.argv[2] || '../research/LocketGold-minhquan/worker/src/index.js';
const source = await readFile(file, 'utf8');
const entries = new Map(), specs = [], pending = [];
const kv = {
  get: async key => entries.get(key) || null,
  put: async (key, value) => { entries.set(key, value); },
  delete: async key => { entries.delete(key); }
};
const sandbox = {
  URL, Request, Response, Headers, TextEncoder, TextDecoder, crypto: webcrypto,
  AbortController, setTimeout, clearTimeout, console: { log() {}, error() {} },
  btoa: value => Buffer.from(value, 'binary').toString('base64'),
  atob: value => Buffer.from(value, 'base64').toString('binary'),
  fetch: async (url, options) => {
    assert.equal(url, 'https://composer.invalid/api/compose');
    specs.push(JSON.parse(options.body));
    return new Response(new Uint8Array([255, 216, 255, 217]), { status: 200 });
  }
};
vm.createContext(sandbox);
vm.runInContext(source.replace(/export default\s*\{/, 'globalThis.worker = {'), sandbox, { timeout: 2000 });
const env = { CAPTURE: kv, COMPOSE_URL: 'https://composer.invalid/api/compose', COMPOSE_SECRET: 'reference-test-only', IMG_SIGNING_KEY: 'reference-test-signing-key-not-used-in-production' };
const responses = [];
for (let i = 1; i <= 4; i++) {
  const request = new Request('https://reference.invalid/generateFilteredImage', { headers: { Accept: 'text/event-stream' } });
  const response = await sandbox.handlePhotoboothFilter(env, new URL(request.url), {}, { waitUntil: promise => pending.push(promise) }, `https://firebasestorage.googleapis.com/v0/b/locket-img/o/reference-${i}.jpg?alt=media`, 'photobooth_4cut', sandbox.wantsStreamFrom(request), 'Bearer FAKE_TEST_ACCOUNT');
  const body = await response.text();
  assert.match(response.headers.get('content-type'), /^text\/event-stream/);
  assert.ok(JSON.parse(body.replace(/^data: /, '').trim()).result.outputUrl);
  responses.push({ contentType: response.headers.get('content-type'), imageResponseBeforeAllFour: i < 4 });
}
await Promise.all(pending);
assert.deepEqual(specs.map(spec => spec.cells.length), [1, 2, 3, 4]);
assert.equal(new Set(specs[3].cells).size, 4);
assert.ok(![...entries.keys()].some(key => key.startsWith('pbsess:')), 'session clears after fourth request');
const report = { reference: 'nguyenhominhquan0502-gif/LocketGold', tested: 'handlePhotoboothFilter + nativeFilterResponse with mocked KV/composer', composedPhotoCounts: specs.map(spec => spec.cells.length), sseSupported: true, returnsPartialImageAfterEachRequest: true, cameraControlExecuted: false, nativeLocketVerified: false, externalRequests: 0 };
await mkdir('test-output/reference-worker', { recursive: true });
await writeFile('test-output/reference-worker/report.json', JSON.stringify(report, null, 2));
console.log(JSON.stringify(report));
