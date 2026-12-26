import { getStore } from '@netlify/blobs';
import { createHash, randomBytes } from 'node:crypto';
import { compose, downloadPhoto, frames } from './images.mjs';

export const SESSION_TTL = 600_000, RESULT_TTL = 3_600_000;
// Fail closed on upstream errors, including SDK versions that incorrectly report
// a failed conditional write as successful. 412 is the expected CAS conflict.
export async function checkedFetch(input, init) {
  const response = await fetch(input, init);
  if (!response.ok && ![304, 404, 412].includes(response.status)) throw Error('blob_service_unavailable');
  return response;
}
export function productionStore() {
  return getStore({ name: 'photobooth-v1-' + (process.env.CONTEXT || 'production'), consistency: 'strong', fetch: checkedFetch });
}
export function createService(store, { download = downloadPhoto, render = compose, now = Date.now } = {}) {
  async function accept(payload, origin) {
    const { frameId, sessionId, requestId } = payload;
    const valid = value => typeof value === 'string' && /^[A-Za-z0-9_-]{8,100}$/.test(value);
    if (!frames[frameId] || !valid(sessionId) || !valid(requestId)) throw Error('invalid_request');
    const key = 'sessions/' + createHash('sha256').update(JSON.stringify([sessionId, frameId])).digest('hex');
    let photo;
    for (let attempt = 0; attempt < 12; attempt++) {
      const current = await store.getWithMetadata(key, { type: 'json' });
      const time = now();
      const state = current?.data || { photos: [], requests: {}, updated: time };
      state.requests = Object.fromEntries(Object.entries(state.requests).filter(([, r]) => r.expires > time));
      if (state.requests[requestId]) return state.requests[requestId].response;
      if (state.updated + SESSION_TTL <= time) state.photos = [];
      let response;
      if (payload.reset === true) {
        state.photos = [];
        response = { version: 1, reset: true, received: 0, required: 4, complete: false };
      } else {
        // Retain retry records for the full session TTL; reject floods rather
        // than evicting old records and counting a delayed retry as a new shot.
        if (Object.keys(state.requests).length >= 128) throw Error('session_request_limit');
        photo ??= await download(payload.imageUrl);
        state.photos.push(photo.toString('base64'));
        const result = await render(frames[frameId], state.photos.map(s => Buffer.from(s, 'base64')));
        const id = randomBytes(16).toString('hex'), expires = time + RESULT_TTL;
        await store.set('results/' + id, result, { metadata: { expires } });
        response = { version: 1, received: state.photos.length, required: 4, complete: state.photos.length === 4, outputUrl: origin + '/results/' + id + '.jpg' };
        if (response.complete) state.photos = [];
      }
      state.updated = time;
      state.requests[requestId] = { response, expires: time + SESSION_TTL };
      // All photo ordering + deduplication is committed in ONE conditional blob
      // write. No process-local lock, no multi-key transaction assumption.
      const saved = await store.setJSON(key, state, { ...(current ? { onlyIfMatch: current.etag } : { onlyIfNew: true }), metadata: { expires: time + SESSION_TTL } });
      if (saved.modified && saved.etag) return response;
      // Unpublished result is immutable and cleaned by the scheduled sweeper.
    }
    throw Error('session_busy_retry');
  }
  async function result(id) {
    const item = await store.getWithMetadata('results/' + id, { type: 'arrayBuffer' });
    return item && item.metadata.expires > now() ? item.data : null;
  }
  async function cleanup() {
    // Results never change, so deletion cannot race with an overwrite. Mutable
    // sessions are CAS-tombstoned (not deleted), preventing a late cleanup from
    // erasing a new capture. Tombstones contain no photos or request IDs.
    const { blobs } = await store.list();
    let cleaned = 0;
    for (const { key } of blobs) {
      const item = await store.getWithMetadata(key, { type: key.startsWith('sessions/') || key.startsWith('diagnostics/') ? 'json' : 'arrayBuffer' });
      if (!item || !item.metadata.expires || item.metadata.expires > now()) continue;
      if (key.startsWith('results/')) { await store.delete(key); cleaned++; }
      else if (key.startsWith('sessions/')) {
        const saved = await store.setJSON(key, { photos: [], requests: {}, updated: 0 }, { onlyIfMatch: item.etag, metadata: {} });
        if (saved.modified) cleaned++;
      } else if (key.startsWith('diagnostics/')) {
        const saved = await store.setJSON(key, {}, { onlyIfMatch: item.etag, metadata: {} });
        if (saved.modified) cleaned++;
      }
    }
    return cleaned;
  }
  return { accept, result, cleanup };
}
