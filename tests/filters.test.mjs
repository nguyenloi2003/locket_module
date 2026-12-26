import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';
import { filterCatalog } from '../netlify/lib/catalog.mjs';
import { createHandler } from '../netlify/lib/handler.mjs';
import { resource } from '../netlify/lib/installer.mjs';
import { frames } from '../netlify/lib/images.mjs';

const origin = 'https://test.netlify.app', token = 'private-catalog-test-secret-24-characters';
const source = (await readFile('photobooth.js', 'utf8')).replace('var PB_BACKEND_URL = "";', `var PB_BACKEND_URL = "${origin}";`).replace('var PB_BACKEND_TOKEN = "";', `var PB_BACKEND_TOKEN = "${token}";`);
const catalog = filterCatalog(origin);
const upstream = () => ({ result: { status: 200, data: { filters: [{ id: 'native-filter', name: 'Keep me' }, { id: 'pb_strawberry', old: true }], friend_filters: [{ id: 'friend-filter', owner: 'LOCAL_ONLY' }], cursor: 'keep-cursor' } }, status: 200, custom: true });
function run(body, options = {}) {
  const calls = [], posts = [], writes = [];
  let callback, timer;
  vm.runInNewContext(source, {
    $request: { url: options.url || 'https://api.locketcamera.com/getFilters?limit=50', method: 'POST', headers: { Authorization: 'Bearer ACCOUNT_MUST_NOT_LEAK', Cookie: 'SESSION_MUST_NOT_LEAK' }, body: '{"private":"DO_NOT_SEND"}' },
    $response: { status: options.status || 200, body: typeof body === 'string' ? body : JSON.stringify(body), ...(options.bytes ? { bodyBytes: options.bytes } : {}), headers: { ETag: 'old-tag', 'Content-Length': '10', 'Content-Encoding': 'gzip', 'X-Keep': 'yes' } },
    $persistentStore: { read() { return null; }, write(value, key) { writes.push([key, value]); return true; } },
    $httpClient: { post(request, cb) { posts.push(request); callback = cb; if (!options.defer) cb(options.error || null, { status: options.backendStatus || 200 }, JSON.stringify(options.catalog || catalog)); } },
    setTimeout(fn) { timer = fn; return 1; }, clearTimeout() {},
    $done: value => calls.push(value)
  }, { timeout: 1000 });
  return { calls, posts, writes, timeout: () => timer(), callback: () => callback(null, { status: 200 }, JSON.stringify(catalog)) };
}

test('backend exposes authenticated reference-shaped getFilters without storage or account auth', async () => {
  const handler = createHandler({}, { origin, token });
  const request = (method, auth) => handler(new Request(origin + '/getFilters', { method, headers: auth ? { Authorization: auth } : {} }));
  assert.equal((await request('POST')).status, 401);
  assert.equal((await request('POST', 'Bearer ACCOUNT_TOKEN')).status, 401);
  assert.equal((await request('DELETE', 'Bearer ' + token)).status, 405);
  for (const method of ['GET', 'POST']) {
    const response = await request(method, 'Bearer ' + token), body = await response.json();
    assert.equal(response.status, 200);
    assert.deepEqual(body.result.data, body.data);
    assert.deepEqual(body.data.friend_filters, []);
    assert.deepEqual(body.data.filters.map(item => item.id).sort(), Object.keys(frames).sort());
    for (const item of body.data.filters) {
      assert.equal(item.imageUrl, origin + '/' + frames[item.id].image);
      assert.equal(item.icon.url, origin + '/' + frames[item.id].thumbnail);
    }
  }
});

test('response hook replaces owned aliases once and preserves native/friend filters and metadata', () => {
  const original = upstream(), result = run(original);
  assert.equal(result.posts.length, 1);
  assert.equal(result.posts[0].url, origin + '/getFilters');
  assert.equal(result.posts[0].headers.Authorization, 'Bearer ' + token);
  assert.equal(result.posts[0].body, '{}');
  assert.ok(!JSON.stringify(result.posts).includes('ACCOUNT_MUST_NOT_LEAK'));
  assert.ok(!JSON.stringify(result.posts).includes('SESSION_MUST_NOT_LEAK'));
  assert.ok(!JSON.stringify(result.posts).includes('LOCAL_ONLY'));
  const response = result.calls[0], body = JSON.parse(response.body);
  assert.equal(body.result.data.filters.length, 11);
  assert.deepEqual(body.result.data.filters[0], original.result.data.filters[0]);
  assert.deepEqual(body.result.data.friend_filters, original.result.data.friend_filters);
  assert.equal(body.result.data.cursor, 'keep-cursor');
  assert.equal(body.custom, true);
  assert.equal(response.headers['X-Keep'], 'yes');
  assert.equal(response.headers.ETag, undefined);
  assert.equal(response.headers['Content-Length'], undefined);
  assert.equal(response.headers['Content-Encoding'], undefined);
  assert.equal(JSON.parse(run(body).calls[0].body).result.data.filters.length, 11);
});

test('all supported envelope positions and both Locket hosts merge consistently', () => {
  for (const data of [{ filters: [], friend_filters: ['keep'] }, { data: { filters: [], friend_filters: ['keep'] } }, catalog]) {
    const result = run(data, { url: 'https://us-central1-locket-4252a.cloudfunctions.net/getFilters' });
    const body = JSON.parse(result.calls[0].body);
    const containers = [body, body.data, body.result?.data].filter(item => item?.filters);
    assert.ok(containers.every(item => item.filters.length === 10));
  }
});

test('upstream HTTP/application errors and unsupported bodies are passed unchanged', () => {
  for (const [body, status] of [[upstream(), 401], [{ result: { status: 403, data: { filters: [] } } }, 200], [{ error: { message: 'denied' }, filters: [] }, 200], [{ unexpected: true }, 200], ['not-json', 200]]) {
    const result = run(body, { status });
    assert.equal(result.posts.length, 0);
    assert.equal(result.calls[0].body, typeof body === 'string' ? body : JSON.stringify(body));
  }
});

test('backend errors, malformed/foreign catalogs and timeout preserve original bytes; late replies ignored', () => {
  const foreign = structuredClone(catalog); foreign.data.filters[0].imageUrl = 'https://foreign.invalid/a.png';
  for (const options of [{ backendStatus: 503 }, { error: 'offline' }, { catalog: {} }, { catalog: foreign }]) {
    const result = run(upstream(), { ...options, bytes: [1, 2, 3] });
    assert.deepEqual([...result.calls[0].bodyBytes], [1, 2, 3]);
  }
  const result = run(upstream(), { defer: true });
  result.timeout(); result.callback();
  assert.equal(result.calls.length, 1);
  assert.equal(result.calls[0].body, JSON.stringify(upstream()));
});

test('private module installs an exact getFilters response hook using the versioned private bridge', async () => {
  const module = await resource('Locket-Photobooth.module', origin, token);
  const rule = module.split('\n').find(line => line.startsWith('locket_pb_filters ='));
  assert.ok(rule.includes('type=http-response'));
  assert.ok(rule.includes(origin + '/install/'));
  assert.ok(rule.includes('photobooth.js?v=pb-filters-v5'));
  const regex = new RegExp(rule.match(/pattern=(.*?), script-path=/)[1]);
  assert.ok(regex.test('https://api.locketcamera.com/getFilters?test=1'));
  assert.ok(regex.test('https://us-central1-locket-4252a.cloudfunctions.net/getFilters'));
  assert.ok(!regex.test('https://api.locketcamera.com/getFiltersOther'));
  assert.ok(!regex.test('https://foreign.invalid/getFilters'));
  const udpRules = module.split('\n').filter(line => line.startsWith('AND,'));
  assert.equal(udpRules.length, 3);
  for (const host of ['firebaseremoteconfig.googleapis.com', 'api.locketcamera.com', 'us-central1-locket-4252a.cloudfunctions.net']) {
    assert.ok(udpRules.includes(`AND,((DOMAIN,${host}),(PROTOCOL,UDP),(DEST-PORT,443)),REJECT`));
  }
});
