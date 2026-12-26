import { frames, compose } from '../netlify/lib/images.mjs';
import { resource } from '../netlify/lib/installer.mjs';
import sharp from 'sharp';
import { cp, mkdir } from 'node:fs/promises';
import { filterCatalog } from '../netlify/lib/catalog.mjs';
await mkdir('public/assets', { recursive: true });
await cp('assets/photobooth', 'public/assets/photobooth', { recursive: true });
if (filterCatalog('https://example.netlify.app').data.filters.length !== 10) throw Error('invalid_catalog');
const sample = await sharp({ create: { width: 320, height: 320, channels: 3, background: '#ff7700' } }).jpeg().toBuffer();
for (const frame of Object.values(frames)) {
  const output = await compose(frame, [sample, sample, sample, sample]);
  const metadata = await sharp(output).metadata();
  if (metadata.width !== 1080 || metadata.format !== 'jpeg') throw Error('invalid_frame_output');
}
const module = await resource('Locket-Photobooth.module', 'https://example.netlify.app', 'build-test-secret-do-not-use-in-production');
if (!module.includes('https://example.netlify.app/install/') || /script-path=.*\/main\/force\.js/.test(module)) throw Error('invalid_module');
console.log('Netlify build check: 10 frames render; private module uses deployed force and bridge.');
