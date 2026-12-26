export const DIAGNOSTIC_KEY = 'diagnostics/remote-config', DIAGNOSTIC_TTL = 86_400_000;
const fields = new Set(['version', 'reason', 'httpStatus', 'rewriteApplied', 'upstreamState', 'outputState', 'showFilterButton', 'sheetEnabled', 'pickerEnabled', 'configAliasesMatch', 'filterCount']);
const reasons = ['response_seen', 'rewritten', 'unrelated_request', 'invalid_json', 'http_error', 'unexpected_shape'];
const states = ['UPDATE', 'NO_CHANGE', 'EMPTY_CONFIG', 'NO_TEMPLATE', 'other_or_missing'];
export function validObservation(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !fields.has(key))) return false;
  if (value.version !== 'rc-observe-v5' || !reasons.includes(value.reason) || typeof value.rewriteApplied !== 'boolean') return false;
  if (value.httpStatus !== null && (!Number.isInteger(value.httpStatus) || value.httpStatus < 100 || value.httpStatus > 599)) return false;
  for (const key of ['upstreamState', 'outputState']) if (key in value && !states.includes(value[key])) return false;
  for (const key of ['showFilterButton', 'sheetEnabled', 'pickerEnabled', 'configAliasesMatch']) if (key in value && typeof value[key] !== 'boolean') return false;
  return !('filterCount' in value) || (Number.isInteger(value.filterCount) && value.filterCount >= 0 && value.filterCount <= 2000);
}
export async function saveObservation(store, report, now = Date.now()) {
  if (!validObservation(report)) throw Error('invalid_observation');
  for (let i = 0; i < 5; i++) {
    const previous = await store.getWithMetadata(DIAGNOSTIC_KEY, { type: 'json' });
    const saved = await store.setJSON(DIAGNOSTIC_KEY, { report, receivedAt: now }, { ...(previous ? { onlyIfMatch: previous.etag } : { onlyIfNew: true }), metadata: { expires: now + DIAGNOSTIC_TTL } });
    if (saved.modified && saved.etag) return;
  }
  throw Error('diagnostic_busy');
}
export async function readObservation(store, now = Date.now()) {
  const entry = await store.getWithMetadata(DIAGNOSTIC_KEY, { type: 'json' });
  return entry?.metadata.expires > now && validObservation(entry.data?.report) ? entry.data : null;
}
