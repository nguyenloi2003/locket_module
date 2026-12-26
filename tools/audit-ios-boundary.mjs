// Checks the delivered configuration, not the proprietary Locket UI/runtime.
import assert from 'node:assert/strict';
import vm from 'node:vm';
import sharp from 'sharp';
import { mkdir, writeFile } from 'node:fs/promises';

const privateModule = process.env.PHOTOBOOTH_TEST_MODULE_URL;
if (!privateModule) throw Error('Set PHOTOBOOTH_TEST_MODULE_URL privately');
async function read(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  assert.equal(response.status, 200, 'resource must return HTTP 200');
  return response;
}
const moduleText = await (await read(privateModule)).text();
const rcRule = moduleText.split(/\r?\n/).find(line => line.startsWith('locket_rc ='));
assert.ok(rcRule, 'Remote Config response rule is active');
const pattern = rcRule.match(/pattern=(.*?), script-path=/)[1];
const sourceURL = rcRule.match(/script-path=([^,\s]+)/)[1];
assert.equal(new URL(sourceURL).origin, new URL(privateModule).origin);
const source = await (await read(sourceURL)).text();
// RCNConfigFetch.m constructServerURL uses options.projectID and firebase:fetch.
const sdkURL = 'https://firebaseremoteconfig.googleapis.com/v1/projects/locket-4252a/namespaces/firebase:fetch?key=REDACTED_TEST_KEY';
assert.ok(new RegExp(pattern).test(sdkURL), 'module matches SDK URL structure');
const checkedStates = [];
let config;
for (const state of ['UPDATE', 'NO_CHANGE', 'EMPTY_CONFIG', 'NO_TEMPLATE']) {
  let output;
  vm.runInNewContext(source, {
    $request: { url: sdkURL, headers: { 'User-Agent': 'FirebaseRemoteConfig/11 CFNetwork/1', 'X-Ios-Bundle-Identifier': 'com.locket.Locket' } },
    $response: { status: 200, body: JSON.stringify({ state, entries: {} }) },
    console: { log() {} }, $done: value => { output = JSON.parse(value.body); }
  }, { timeout: 1000 });
  assert.equal(output.state, 'UPDATE');
  assert.ok(Object.values(output.entries).every(value => typeof value === 'string'));
  config = JSON.parse(output.entries.camera_filter_config);
  assert.equal(config.showFilterButton, true);
  assert.equal(config.show_filter_button, true);
  assert.equal(config.sheetEnabled, true);
  assert.equal(config.sheet_enabled, true);
  assert.equal(output.entries.camera_filter_picker_enabled, 'true');
  assert.equal(output.entries.cameraFilterConfig, output.entries.camera_filter_config);
  checkedStates.push(state);
}
const photobooth = config.filters.filter(item => item.category === 'Photobooth');
assert.equal(photobooth.length, 10);
const assets = [...new Set(photobooth.flatMap(item => [item.imageUrl, item.iconUrl]).filter(Boolean))];
for (let offset = 0; offset < assets.length; offset += 4) {
  await Promise.all(assets.slice(offset, offset + 4).map(async url => {
    const bytes = Buffer.from(await (await read(url)).arrayBuffer());
    const metadata = await sharp(bytes).metadata();
    assert.ok(metadata.width > 0 && metadata.height > 0, 'frame is a decodable image');
  }));
}
const report = {
  backend: new URL(privateModule).origin,
  moduleRuleActive: true, moduleMatchesFirebaseSDKURL: true,
  hostedForceUsed: true, checkedStates,
  buttonFlagsEnabled: true, pickerEnabled: true, configAliasesMatch: true, photoboothFilters: photobooth.length,
  imageURLsLoadedAndDecoded: assets.length,
  nativeConfigActivationVerified: false, nativeButtonVisibleVerified: false,
  nativeFourShotCameraVerified: false,
  scope: 'Hosted module + JavaScript VM + real image downloads; no iOS runtime.'
};
await mkdir('test-output/ios-boundary', { recursive: true });
await writeFile('test-output/ios-boundary/report.json', JSON.stringify(report, null, 2));
console.log(JSON.stringify(report));
