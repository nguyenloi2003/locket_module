import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { root, frames } from './images.mjs';

// The same catalog used by Remote Config, without executing the rewrite script
// on the server or maintaining a second list of filter definitions.
const source = await readFile(path.join(root, 'force.js'), 'utf8');
const start = source.indexOf('[', source.indexOf('var customPhotoboothFilters'));
const catalog = JSON.parse(source.slice(start, source.indexOf(';', start)));
export function filterCatalog(origin) {
  const filters = catalog.filter(item => Object.hasOwn(frames, item.id)).map(item => {
    const frame = frames[item.id];
    const image = origin + '/' + frame.image, thumbnail = origin + '/' + frame.thumbnail;
    return { ...item, imageUrl: image, iconUrl: thumbnail, overlayImageUrl: image, overlayImageURL: image,
      icon: { ...item.icon, url: thumbnail, iconUrl: thumbnail, remoteImage: thumbnail } };
  });
  if (filters.length !== Object.keys(frames).length) throw Error('catalog_frame_mismatch');
  const data = { filters, friend_filters: [] };
  return { result: { data, status: 200 }, data, status: 200 };
}
