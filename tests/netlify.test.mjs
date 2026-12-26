import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { createService } from '../netlify/lib/store.mjs';
import { createHandler } from '../netlify/lib/handler.mjs';
import { frames, compose, downloadPhoto } from '../netlify/lib/images.mjs';

// A shared remote store with atomic conditional writes, deliberately yielding
// between reads and writes to reproduce separate concurrent function instances.
class MemoryBlobs {
  values = new Map(); sequence = 0;
  async getWithMetadata(key, { type } = {}) {
    await new Promise(resolve => setImmediate(resolve));
    const item = this.values.get(key);
    if (!item) return null;
    return { ...structuredClone(item), data: type === 'json' ? JSON.parse(item.data) : Buffer.from(item.data) };
  }
  async set(key, value, options = {}) {
    await new Promise(resolve => setImmediate(resolve));
    const previous = this.values.get(key);
    if ((options.onlyIfNew && previous) || (options.onlyIfMatch && previous?.etag !== options.onlyIfMatch)) return { modified: false };
    const etag = String(++this.sequence);
    this.values.set(key, { data: value, metadata: options.metadata || {}, etag });
    return { modified: true, etag };
  }
  setJSON(key, data, options) { return this.set(key, JSON.stringify(data), options); }
  async list() { return { blobs: [...this.values.keys()].map(key => ({ key })) }; }
  async delete(key) { this.values.delete(key); }
}
const origin = 'https://example.netlify.app', token = 'private-test-secret-at-least-24-characters';
const frameId = Object.keys(frames)[0];
const payload = n => ({ frameId, sessionId: 'session-test-123', requestId: 'request-' + n, imageUrl: 'https://storage.googleapis.com/' + n });
const colors = ['#ef1515', '#14ef14', '#1515ef', '#ecec15'];
const photos = await Promise.all(colors.map(background => sharp({ create: { width: 400, height: 400, channels: 3, background } }).jpeg().toBuffer()));
const download = async url => photos[Number(url.split('/').at(-1)) % 4];

test('four distinct shots survive cold starts; delayed retries keep their original result', async () => {
  const store = new MemoryBlobs(); let first, final;
  for (let n = 0; n < 4; n++) {
    const service = createService(store, { download }); // discard all instance state
    final = await service.accept(payload(n), origin);
    first ||= final;
    assert.equal(final.received, n + 1);
    assert.equal(final.complete, n === 3);
    if (n === 1) assert.deepEqual(await createService(store, { download }).accept(payload(0), origin), first);
  }
  const id = final.outputUrl.match(/([a-f0-9]{32})\.jpg$/)[1];
  const jpeg = await createService(store).result(id);
  const { data, info } = await sharp(jpeg).raw().toBuffer({ resolveWithObject: true });
  assert.equal(info.width, 1080);
  for (let i = 0; i < 4; i++) {
    const [x, y, w, h] = frames[frameId].cells[i];
    const offset = (Math.round((y + h / 2) * info.height) * info.width + Math.round((x + w / 2) * info.width)) * info.channels;
    const pixel = [...data.subarray(offset, offset + 3)];
    assert.ok(pixel[i === 3 ? 0 : i] > 140, 'expected source color in cell ' + i);
  }
  assert.deepEqual(await createService(store, { download }).accept(payload(0), origin), first);
  const session = [...store.values.entries()].find(([key]) => key.startsWith('sessions/'))[1];
  assert.equal(JSON.parse(session.data).photos.length, 0, 'source photos removed after completion');
});

test('concurrent duplicate requests from separate instances count one photo', async () => {
  const store = new MemoryBlobs();
  const replies = await Promise.all(Array.from({ length: 4 }, () => createService(store, { download }).accept(payload(0), origin)));
  assert.ok(replies.every(reply => reply.received === 1));
  assert.ok(replies.every(reply => reply.outputUrl === replies[0].outputUrl));
});

test('concurrent distinct requests preserve all four slots without lost updates', async () => {
  const store = new MemoryBlobs();
  const replies = await Promise.all(Array.from({ length: 4 }, (_, n) => createService(store, { download }).accept(payload(n), origin)));
  assert.deepEqual(replies.map(r => r.received).sort(), [1, 2, 3, 4]);
  assert.equal(replies.filter(r => r.complete).length, 1);
});

test('download failure cannot advance session; reset preserves delayed retry records', async () => {
  const store = new MemoryBlobs();
  await assert.rejects(createService(store, { download: async () => { throw Error('offline'); } }).accept(payload(0), origin));
  assert.equal(store.values.size, 0);
  const service = createService(store, { download });
  const first = await service.accept(payload(0), origin);
  await service.accept({ ...payload(9), reset: true }, origin);
  assert.deepEqual(await service.accept(payload(0), origin), first);
  assert.equal((await service.accept(payload(1), origin)).received, 1);
});

test('expired results are denied and cleanup removes sources without relying on a warm instance', async () => {
  let time = 1_000_000;
  const store = new MemoryBlobs(), service = createService(store, { download, now: () => time });
  const first = await service.accept(payload(0), origin);
  time += 3_700_000;
  assert.equal(await service.result(first.outputUrl.match(/([a-f0-9]{32})\.jpg$/)[1]), null);
  await service.cleanup();
  assert.ok([...store.values.keys()].every(key => !key.startsWith('results/')));
  const state = JSON.parse([...store.values.values()][0].data);
  assert.deepEqual(state.photos, []);
  assert.deepEqual(state.requests, {});
});

test('installer uses deployed force and bridge; auth, forged origins and large bodies rejected', async () => {
  const handler = createHandler(new MemoryBlobs(), { origin, token, download });
  const req = (route, init) => handler(new Request(origin + route, init));
  assert.equal((await req('/v1/install', { method: 'POST' })).status, 401);
  const install = await (await req('/v1/install', { method: 'POST', headers: { authorization: 'Bearer ' + token, host: 'attacker.invalid' } })).json();
  assert.ok(install.moduleUrl.startsWith(origin));
  const module = await (await handler(new Request(install.moduleUrl))).text();
  assert.ok(module.includes('/force.js?v=netlify-v1'));
  assert.ok(module.includes('/photobooth.js?v=pb-filters-v5'));
  assert.ok(!module.includes('/main/force.js'));
  const script = await (await handler(new Request(install.moduleUrl.replace('Locket-Photobooth.module', 'photobooth.js')))).text();
  assert.ok(script.includes(JSON.stringify(origin)));
  assert.ok(script.includes(JSON.stringify(token)));
  assert.equal((await req('/v1/shot', { method: 'POST', headers: { authorization: 'Bearer ' + token }, body: 'x'.repeat(20001) })).status, 413);
  assert.equal((await req('/v1/shot', { method: 'POST', headers: { authorization: 'Bearer ' + token }, body: '{}' })).status, 400);
});

test('image downloader blocks foreign hosts and redirects without forwarding credentials', async () => {
  await assert.rejects(downloadPhoto('https://localhost/private'));
  await assert.rejects(downloadPhoto('https://user:password@storage.googleapis.com/a'));
  let calls = 0;
  await assert.rejects(downloadPhoto('https://storage.googleapis.com/a', async (url, options) => {
    calls++; assert.equal(options.headers, undefined);
    return new Response(null, { status: 302, headers: { location: 'https://attacker.invalid/a' } });
  }));
  assert.equal(calls, 1);
});

test('all ten frames produce JPEG; progress remains explicitly incomplete', async () => {
  for (const frame of Object.values(frames)) {
    assert.equal((await sharp(await compose(frame, photos)).metadata()).width, 1080);
    const partial = await sharp(await compose(frame, photos.slice(0, 1))).metadata();
    const final = await sharp(await compose(frame, photos)).metadata();
    assert.equal(partial.height, final.height + 150);
  }
});
