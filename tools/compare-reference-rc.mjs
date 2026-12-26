// Compare delivered config shapes locally. No network/account access.
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import vm from 'node:vm';
async function run(file, reference = false) {
  let output;
  vm.runInNewContext(await readFile(file, 'utf8'), {
    $request: { url: 'https://firebaseremoteconfig.googleapis.com/v1/projects/locket-4252a/namespaces/firebase:fetch', headers: {} },
    $response: { body: '{"state":"NO_CHANGE","entries":{}}' },
    // Local fixture selects the reference script's enabled-config branch.
    $persistentStore: { read: key => reference && key === 'lkg_gold_allowed' ? '1' : null, write() { return true; } },
    $httpClient: { get() { throw Error('External requests are forbidden in this comparison'); } },
    console: { log() {} }, $done: value => { output = JSON.parse(value.body); }
  }, { timeout: 2000 });
  if (!output) throw Error('rewrite_did_not_finish');
  return output;
}
const own = await run('force.js'), reference = await run('../research/LocketGold-minhquan/js/locket_remote.js', true);
const ownConfig = JSON.parse(own.entries.camera_filter_config), referenceConfig = JSON.parse(reference.entries.camera_filter_config);
const entryDiff = Object.entries(reference.entries).filter(([key, value]) => /filter.*(enabled|selection|selectable)|sheet_filters_selectable/i.test(key) && own.entries[key] !== value)
  .map(([key, value]) => ({ key, own: own.entries[key] ?? null, reference: value }));
const scalarDiff = Object.entries(referenceConfig).filter(([key, value]) => (value === null || typeof value !== 'object') && ownConfig[key] !== value)
  .map(([key, value]) => ({ key, own: ownConfig[key] ?? null, reference: value }));
const report = { entryDiff, scalarDiff, ownCamelCaseAliasMatches: own.entries.cameraFilterConfig === own.entries.camera_filter_config, referenceCamelCaseAliasMatches: reference.entries.cameraFilterConfig === reference.entries.camera_filter_config, ownFilterCount: ownConfig.filters.length, referenceFilterCount: referenceConfig.filters.length, networkRequests: 0, nativeLocketVerified: false };
await mkdir('test-output/rc-comparison', { recursive: true });
await writeFile('test-output/rc-comparison/report.json', JSON.stringify(report, null, 2));
console.log(JSON.stringify(report));
