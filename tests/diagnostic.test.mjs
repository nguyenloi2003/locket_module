import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';
import { resource } from '../netlify/lib/installer.mjs';
import { createHandler } from '../netlify/lib/handler.mjs';
import { createService } from '../netlify/lib/store.mjs';
import { saveObservation, readObservation, validObservation, DIAGNOSTIC_KEY, DIAGNOSTIC_TTL } from '../netlify/lib/diagnostic.mjs';
const origin = 'https://test.netlify.app', token = 'private-observation-secret-at-least-24-characters';
const publicCode = await readFile('force.js', 'utf8');
const privateCode = await resource('force.js', origin, token);
function execute(options = {}) {
  const posts = [], done = [];
  let timer, callback;
  vm.runInNewContext(options.public ? publicCode : privateCode, {
    $request: { url: 'https://firebaseremoteconfig.googleapis.com/v1/projects/locket-4252a/namespaces/firebase:fetch?key=PRIVATE_API_KEY', headers: { Authorization: 'ACCOUNT_TOKEN', Cookie: 'PRIVATE_COOKIE' } },
    $response: { status: options.status || 200, body: options.body ?? '{"state":"NO_CHANGE","entries":{"privateValue":"PRIVATE_PAYLOAD"}}' },
    $httpClient: { post(request, cb) { posts.push(request); callback = cb; if (!options.defer) cb('offline'); } },
    setTimeout(fn) { timer = fn; return 1; }, clearTimeout() {}, console: { log() {} },
    $done: value => done.push(value)
  }, { timeout: 1000 });
  return { posts, done, timeout: () => timer(), callback: () => callback(null, { status: 200 }, '{}') };
}
test('private force reports only whitelisted hook state and preserves the rewritten config on observation failure', () => {
  const result = execute();
  assert.equal(result.posts.length, 1);
  const post = result.posts[0], report = JSON.parse(post.body);
  assert.equal(post.url, origin + '/v1/diagnostic');
  assert.equal(post.headers.Authorization, 'Bearer ' + token);
  assert.ok(validObservation(report));
  assert.equal(report.reason, 'rewritten');
  assert.equal(report.pickerEnabled, true);
  for (const secret of ['ACCOUNT_TOKEN', 'PRIVATE_COOKIE', 'PRIVATE_API_KEY', 'PRIVATE_PAYLOAD']) assert.ok(!post.body.includes(secret));
  assert.equal(result.done.length, 1);
  assert.equal(JSON.parse(result.done[0].body).entries.privateValue, 'PRIVATE_PAYLOAD');
});
test('observation deadline completes config exactly once even with a late callback', () => {
  const result = execute({ defer: true });
  assert.equal(result.done.length, 0);
  result.timeout(); result.callback();
  assert.equal(result.done.length, 1);
  assert.equal(JSON.parse(result.done[0].body).state, 'UPDATE');
});
test('invalid JSON, HTTP errors and unexpected shapes are reported without fabricating valid config', () => {
  for (const [body, status, reason] of [['<html>failure</html>', 200, 'invalid_json'], ['{"error":{"message":"PRIVATE_PAYLOAD"}}', 403, 'http_error'], ['[]', 200, 'unexpected_shape']]) {
    const result = execute({ body, status });
    assert.equal(result.done[0].body, body);
    const report = JSON.parse(result.posts[0].body);
    assert.equal(report.reason, reason);
    assert.ok(validObservation(report));
    assert.ok(!result.posts[0].body.includes('PRIVATE_PAYLOAD'));
  }
});
test('public raw force does not publish diagnostics', () => {
  assert.equal(execute({ public: true }).posts.length, 0);
});
class Store {
  value = null; seq = 0;
  async getWithMetadata() { return structuredClone(this.value); }
  async setJSON(key, data, options = {}) {
    assert.equal(key, DIAGNOSTIC_KEY);
    if ((options.onlyIfNew && this.value) || (options.onlyIfMatch && this.value?.etag !== options.onlyIfMatch)) return { modified: false };
    this.value = { data: structuredClone(data), metadata: options.metadata || {}, etag: String(++this.seq) };
    return { modified: true, etag: this.value.etag };
  }
  async list() { return { blobs: this.value ? [{ key: DIAGNOSTIC_KEY }] : [] }; }
}
test('diagnostic API requires own auth, validates fields and bounds request size', async () => {
  const store = new Store(), handler = createHandler(store, { origin, token });
  const request = (method, body, auth = true) => handler(new Request(origin + '/v1/diagnostic', { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }), headers: auth ? { Authorization: 'Bearer ' + token } : {} }));
  assert.equal((await request('GET', undefined, false)).status, 401);
  assert.equal((await request('DELETE')).status, 405);
  assert.deepEqual(await (await request('GET')).json(), { remoteConfig: null });
  const report = JSON.parse(execute().posts[0].body);
  assert.equal((await request('POST', { ...report, imageUrl: 'DO_NOT_STORE' })).status, 400);
  assert.equal(store.value, null);
  assert.equal((await request('POST', { ...report, filterCount: 'DO_NOT_STORE' })).status, 400);
  assert.equal((await request('POST', 'x'.repeat(3000))).status, 413);
  assert.equal((await request('POST', report)).status, 200);
  assert.deepEqual((await (await request('GET')).json()).remoteConfig.report, report);
});
test('observations expire after 24h and cleanup removes their data with a conditional write', async () => {
  const store = new Store(), time = Date.now(), report = JSON.parse(execute().posts[0].body);
  await saveObservation(store, report, time);
  assert.ok(await readObservation(store, time));
  assert.equal(await readObservation(store, time + DIAGNOSTIC_TTL + 1), null);
  await createService(store, { now: () => time + DIAGNOSTIC_TTL + 1 }).cleanup();
  assert.deepEqual(store.value.data, {});
});
