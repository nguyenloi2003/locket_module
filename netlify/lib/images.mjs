import sharp from 'sharp';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

export const root = process.cwd();
export const frames = Object.fromEntries(JSON.parse(await readFile(path.join(root, 'assets/photobooth/frames.json'), 'utf8')).frames.map(f => [f.id, f]));
export async function normalizePhoto(bytes) {
  return sharp(bytes, { limitInputPixels: 30_000_000, animated: false }).rotate()
    .resize(1600, 1600, { fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#ffffff' }).jpeg({ quality: 88 }).toBuffer();
}
export async function compose(frame, photos) {
  if (!photos.length || photos.length > 4) throw Error('invalid_photo_count');
  const width = 1080, height = Math.max(1080, Math.round(width * frame.height / frame.width));
  const layers = [];
  for (let i = 0; i < photos.length; i++) {
    const [x, y, w, h] = frame.cells[i];
    const left = Math.max(0, Math.round(x * width) - 3), top = Math.max(0, Math.round(y * height) - 3);
    const right = Math.min(width, Math.round((x + w) * width) + 3), bottom = Math.min(height, Math.round((y + h) * height) + 3);
    layers.push({ input: await sharp(photos[i]).resize(right - left, bottom - top, { fit: 'cover' }).toBuffer(), left, top });
  }
  layers.push({ input: await sharp(path.join(root, frame.image)).resize(width, height).png().toBuffer(), left: 0, top: 0 });
  const preview = await sharp({ create: { width, height, channels: 3, background: '#19191e' } }).composite(layers).jpeg({ quality: 92 }).toBuffer();
  if (photos.length === 4) return preview;
  const caption = Buffer.from(`<svg width="1080" height="150"><rect width="1080" height="150" fill="#121318"/><text x="540" y="55" text-anchor="middle" font-family="sans-serif" font-size="34" fill="white">Da nhan ${photos.length}/4 anh</text><text x="540" y="110" text-anchor="middle" font-family="sans-serif" font-size="25" fill="white">Bam X, giu nguyen khung, chup anh tiep theo</text></svg>`);
  return sharp({ create: { width, height: height + 150, channels: 3, background: '#121318' } })
    .composite([{ input: preview, left: 0, top: 0 }, { input: caption, left: 0, top: height }]).jpeg({ quality: 92 }).toBuffer();
}

export async function downloadPhoto(value, fetcher = fetch) {
  const allowed = new Set((process.env.PHOTOBOOTH_IMAGE_HOSTS || 'firebasestorage.googleapis.com,storage.googleapis.com').split(',').map(s => s.trim()));
  let url = value;
  const signal = AbortSignal.timeout(15_000);
  for (let hop = 0; hop < 4; hop++) {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.port || !allowed.has(parsed.hostname)) throw Error('image_host_not_allowed');
    // Never forward the caller's Locket/Firebase Authorization or cookies.
    const response = await fetcher(parsed, { redirect: 'manual', signal });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      await response.body?.cancel();
      url = new URL(response.headers.get('location'), parsed).href;
      continue;
    }
    if (!response.ok || Number(response.headers.get('content-length')) > 12 * 1024 * 1024) throw Error('image_download_failed');
    const chunks = []; let size = 0;
    for await (const chunk of response.body) {
      size += chunk.length;
      if (size > 12 * 1024 * 1024) throw Error('image_too_large');
      chunks.push(chunk);
    }
    return normalizePhoto(Buffer.concat(chunks));
  }
  throw Error('too_many_redirects');
}
