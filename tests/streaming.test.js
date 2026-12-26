"use strict";
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), vm = require('node:vm');
const code = fs.readFileSync(require('node:path').join(__dirname, '../photobooth.js'), 'utf8')
  .replace('var PB_BACKEND_URL = "";', 'var PB_BACKEND_URL = "https://test.netlify.app";')
  .replace('var PB_BACKEND_TOKEN = "";', 'var PB_BACKEND_TOKEN = "private-test-token-with-24-characters";');
const outputUrl = 'https://test.netlify.app/results/' + 'a'.repeat(32) + '.jpg';
function execute(headers, received = 4) {
  let response, postCount = 0;
  vm.runInNewContext(code, {
    $request: { url: 'https://api.locketcamera.com/generateFilteredImage', headers, body: JSON.stringify({ data: { filterId: 'photobooth_4cut', imageUrl: 'https://storage.googleapis.com/test.jpg' } }) },
    $persistentStore: { read() { return null; }, write() { return true; } },
    $httpClient: { post(options, callback) {
      postCount++;
      assert.equal(options.headers.Accept, undefined, 'backend private API still uses JSON');
      callback(null, { status: 200 }, JSON.stringify({ version: 1, received, required: 4, complete: received === 4, outputUrl }));
    } },
    $done: value => { response = value.response; }
  }, { timeout: 1000 });
  assert.equal(postCount, 1);
  return response;
}
test('explicit event-stream clients receive a final SSE data frame instead of raw JSON', () => {
  for (const headers of [{ Accept: 'text/event-stream' }, { aCcEpT: 'TEXT/EVENT-STREAM; charset=utf-8' }, { accept: 'application/json;q=0.5, text/event-stream' }]) {
    const response = execute(headers);
    assert.match(response.headers['Content-Type'], /^text\/event-stream/);
    assert.ok(response.body.endsWith('\n\n'));
    const payload = JSON.parse(response.body.slice(6).trim());
    assert.equal(payload.result.outputUrl, outputUrl);
    assert.equal(payload.result.photobooth.complete, true);
  }
});
test('default, JSON-preferred and explicitly rejected SSE clients keep JSON responses', () => {
  for (const headers of [{}, { Accept: 'application/json' }, { Accept: 'text/event-stream;q=0, */*' }, { Accept: 'text/event-stream;q=0.2, application/json;q=1' }]) {
    const response = execute(headers);
    assert.match(response.headers['Content-Type'], /^application\/json/);
    assert.equal(JSON.parse(response.body).result.outputUrl, outputUrl);
  }
});
test('SSE response does not claim an incomplete capture contains four photos', () => {
  const response = execute({ Accept: 'text/event-stream' }, 2);
  const result = JSON.parse(response.body.slice(6).trim()).result;
  assert.equal(result.photobooth.received, 2);
  assert.equal(result.photobooth.complete, false);
});
