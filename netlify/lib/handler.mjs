import { createService } from './store.mjs';
import { equal, installKey, resource } from './installer.mjs';
import { filterCatalog } from './catalog.mjs';
import { saveObservation, readObservation } from './diagnostic.mjs';

export function createHandler(store, options = {}) {
  const service = createService(store, options);
  return async request => {
    const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff' } });
    try {
      const url = new URL(request.url), route = url.pathname;
      if (route === '/health' && request.method === 'GET') return json({ ok: true, version: 'netlify-v1', nativeLocketVerified: false });
      if (route.startsWith('/locket-photobooth-status') && request.method === 'GET') return new Response('SHADOWROCKET_HOOK_NOT_APPLIED', { headers: { 'cache-control': 'no-store' } });
      const token = options.token || process.env.PHOTOBOOTH_TOKEN;
      const origin = options.origin || process.env.PHOTOBOOTH_PUBLIC_URL || process.env.URL;
      if (!token || token.length < 24 || !origin || new URL(origin).origin !== origin || !origin.startsWith('https://')) return json({ error: 'service_not_configured' }, 503);
      if (route === '/v1/diagnostic') {
        if (!['GET', 'POST'].includes(request.method)) return json({ error: 'method_not_allowed' }, 405);
        if (!equal(request.headers.get('authorization'), 'Bearer ' + token)) return json({ error: 'unauthorized' }, 401);
        if (request.method === 'GET') return json({ remoteConfig: await readObservation(store) });
        const reader = request.body?.getReader();
        const chunks = []; let size = 0;
        if (reader) {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            size += value.byteLength;
            if (size > 2048) { await reader.cancel(); return json({ error: 'request_too_large' }, 413); }
            chunks.push(Buffer.from(value));
          }
        }
        const report = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        await saveObservation(store, report);
        return json({ ok: true });
      }
      if (route === '/getFilters') {
        if (!['GET', 'POST'].includes(request.method)) return json({ error: 'method_not_allowed' }, 405);
        if (!equal(request.headers.get('authorization'), 'Bearer ' + token)) return json({ error: 'unauthorized' }, 401);
        return json(filterCatalog(origin));
      }
      if (route === '/v1/install' || route === '/v1/shot') {
        if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
        if (!equal(request.headers.get('authorization'), 'Bearer ' + token)) return json({ error: 'unauthorized' }, 401);
        if (route === '/v1/install') return json({ moduleUrl: origin + '/install/' + installKey(token) + '/Locket-Photobooth.module' });
        if (Number(request.headers.get('content-length')) > 20000) return json({ error: 'request_too_large' }, 413);
        // Bound reads even when Content-Length is missing or dishonest.
        let body = '', length = 0;
        const decoder = new TextDecoder();
        for await (const chunk of request.body || []) {
          length += chunk.length;
          if (length > 20000) return json({ error: 'request_too_large' }, 413);
          body += decoder.decode(chunk, { stream: true });
        }
        body += decoder.decode();
        return json(await service.accept(JSON.parse(body), origin));
      }
      const installed = route.match(/^\/install\/([a-f0-9]{64})\/(Locket-Photobooth\.module|photobooth\.js|force\.js)$/);
      if (installed && request.method === 'GET') {
        if (!equal(installed[1], installKey(token))) return json({ error: 'not_found' }, 404);
        return new Response(await resource(installed[2], origin, token), { headers: { 'content-type': installed[2].endsWith('.js') ? 'application/javascript; charset=utf-8' : 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff' } });
      }
      const result = route.match(/^\/results\/([a-f0-9]{32})\.jpg$/);
      if (result && request.method === 'GET') {
        const bytes = await service.result(result[1]);
        return bytes ? new Response(bytes, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } }) : json({ error: 'not_found' }, 404);
      }
      return json({ error: 'not_found' }, 404);
    } catch (error) {
      // Do not log signed photo URLs, private module URLs or account tokens.
      const clientError = error instanceof SyntaxError || ['invalid_request', 'invalid_observation', 'image_host_not_allowed'].includes(error.message);
      return json({ error: clientError ? 'invalid_request' : 'processing_failed_retry' }, clientError ? 400 : 503);
    }
  };
}
