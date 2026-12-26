import { createHmac, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { root } from './images.mjs';

export const installKey = token => createHmac('sha256', token).update('locket-photobooth-private-installer-v1').digest('hex');
export function equal(a, b) {
  return typeof a === 'string' && Buffer.byteLength(a) === Buffer.byteLength(b) && timingSafeEqual(Buffer.from(a), Buffer.from(b));
}
export async function resource(name, origin, token) {
  if (!['force.js', 'photobooth.js', 'Locket-Photobooth.module'].includes(name)) return null;
  let source = await readFile(path.join(root, name.endsWith('.module') ? 'locketv3.module' : name), 'utf8');
  const base = `${origin}/install/${installKey(token)}/`;
  if (name === 'force.js') source = source.replace('var RC_OBSERVATION_URL = "";', `var RC_OBSERVATION_URL = ${JSON.stringify(origin + '/v1/diagnostic')};`).replace('var RC_OBSERVATION_TOKEN = "";', `var RC_OBSERVATION_TOKEN = ${JSON.stringify(token)};`);
  if (name === 'photobooth.js') source = source.replace('var PB_BACKEND_URL = "";', `var PB_BACKEND_URL = ${JSON.stringify(origin)};`).replace('var PB_BACKEND_TOKEN = "";', `var PB_BACKEND_TOKEN = ${JSON.stringify(token)};`);
  if (name.endsWith('.module')) {
    const cdn = 'https://cdn.jsdelivr.net/gh/nguyenloi2003/locket_module@c9cc607b7a971a2a59c7896bd2c4d89b5a8c3468/';
    source = source.replace(/https:\/\/raw\.githubusercontent\.com\/nguyenloi2003\/locket_module\/refs\/heads\/[^\s,]+\/(header\.js|locketfix\.js)(?:\?[^\s,]+)?/g, (_, file) => cdn + file);
    source = source.replace(/https:\/\/raw\.githubusercontent\.com\/[^\s,]+\/(force\.js|photobooth\.js)(?:\?[^\s,]+)?/g, (_, file) => base + file + (file === 'photobooth.js' ? '?v=pb-filters-v5' : '?v=rc-observe-v5'));
    const escaped = origin.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replaceAll('/', '\\/');
    source = source.split(/\r?\n/).filter(line => !line.startsWith('# locket_rc =')).map(line => {
      if (line.startsWith('locket_pb_status =')) return `locket_pb_status = type=http-response, pattern=^${escaped}\\/locket-photobooth-status(?:\\/reset)?(?:\\?json(?:=1)?)?$, script-path=${base}photobooth.js?v=pb-filters-v5, requires-body=true, timeout=10`;
      if (line.startsWith('hostname =')) return line + ', ' + new URL(origin).hostname;
      return line;
    }).join('\n');
    source = '#!name=Locket Photobooth Netlify\n#!desc=Module rieng; khong chia se link. Tich hop iPhone dang kiem chung.\n' + source;
  }
  return source;
}
