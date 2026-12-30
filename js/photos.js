/* Photo export: every photo stored on this device, out of the app and into one
   ZIP file, named after the item it belongs to. Runs entirely on the device.

   The JSON backup in Settings is what restores the app; this file is what you
   keep (or send to someone) when you just want the pictures. */

import * as DB from './db.js';
import { zipStore } from './zip.js';

const EXT = {
  'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/png': 'png', 'image/webp': 'webp',
  'image/gif': 'gif', 'image/bmp': 'bmp', 'image/heic': 'heic', 'image/heif': 'heif', 'image/avif': 'avif'
};

const AR = /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/g;

function slug(v, max = 40) {
  const s = String(v == null ? '' : v)
    .replace(AR, ' ')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, max)
    .replace(/-+$/g, '');
  return s;
}

function fileCode(item, photo) {
  const raw = item && (item.code || item.id) ? String(item.code || item.id) : '';
  const s = raw.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 28);
  if (s) return s;
  const id = String((photo && photo.id) || 'x').replace(/[^A-Za-z0-9]+/g, '').slice(-8) || 'x';
  return 'item-' + id;
}

function extOf(photo) {
  const mime = String((photo && (photo.mime || (photo.blob && photo.blob.type))) || '').toLowerCase();
  if (EXT[mime]) return EXT[mime];
  return 'jpg';
}

const pad = (n, w = 2) => String(n).padStart(w, '0');

function csvCell(v) {
  const s = String(v == null ? '' : v);
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

function stamp() {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function mb(bytes) {
  return bytes >= 1048576 ? (bytes / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(bytes / 1024)) + ' KB';
}

/** What the screen shows before the export starts: how many photos, how big. */
export async function photoSummary() {
  const [photos, items] = await Promise.all([DB.getAll('photos'), DB.getAll('items')]);
  const live = photos.filter((p) => p && p.blob);
  let bytes = 0;
  live.forEach((p) => { bytes += p.blob.size || 0; });
  const withItem = live.filter((p) => p.itemId && items.some((i) => i.id === p.itemId)).length;
  return {
    count: live.length,
    bytes,
    sizeText: mb(bytes),
    items: items.filter((i) => (i.photoIds || []).length + (i.installPhotoIds || []).length).length,
    linked: withItem
  };
}

/**
 * Every photo as a file, plus an index and a short read-me, in one ZIP.
 * @returns {{blob:Blob, filename:string, count:number, bytes:number, skipped:number}}
 */
export async function exportPhotosZip({ onProgress } = {}) {
  const [photos, items, models] = await Promise.all([DB.getAll('photos'), DB.getAll('items'), DB.getAll('models')]);
  const byId = new Map(items.map((i) => [i.id, i]));
  const modelById = new Map(models.map((m) => [m.id, m]));

  // A photo belongs either to an item or to a tree (a product). Both come out.
  const usable = photos
    .filter((p) => p && p.blob && p.blob.size)
    .map((p) => {
      const item = p.itemId ? (byId.get(p.itemId) || null) : null;
      const model = !item && p.modelId ? (modelById.get(p.modelId) || null) : null;
      const owner = item || model || null;
      return { photo: p, item, model, owner, tree: !!model };
    })
    .sort((a, b) => {
      const ca = a.owner ? String(a.owner.code || '') : '~';
      const cb = b.owner ? String(b.owner.code || '') : '~';
      if (ca !== cb) return ca.localeCompare(cb, 'en', { numeric: true });
      return String(a.photo.createdAt || '').localeCompare(String(b.photo.createdAt || ''));
    });

  const entries = [];
  const csv = [['file', 'item_code', 'item_name', 'category', 'station', 'photo_type', 'mime', 'size_kb', 'saved'].join(',')];
  const used = new Set();
  const perItem = new Map();
  let bytes = 0;

  for (let i = 0; i < usable.length; i++) {
    const { photo, item, model, owner, tree } = usable[i];
    const base = fileCode(owner, photo);
    const kind = tree ? 'tree' : (photo.kind === 'install' ? 'install' : 'item');
    const n = (perItem.get(base) || 0) + 1;
    perItem.set(base, n);
    const namePart = slug(owner && (owner.altName || owner.name) ? (owner.altName || owner.name) : '');
    let file = [base, namePart, kind === 'install' ? 'install' + pad(n) : (kind === 'tree' ? 'tree' + pad(n) : pad(n))].filter(Boolean).join('_') + '.' + extOf(photo);
    let k = 2;
    while (used.has(file.toLowerCase())) { file = file.replace(/(\.[a-z0-9]+)$/, '_' + k + '$1'); k++; }
    used.add(file.toLowerCase());

    let data;
    try { data = new Uint8Array(await photo.blob.arrayBuffer()); } catch (e) { continue; }
    bytes += data.length;
    entries.push({ name: file, data, date: photo.createdAt ? new Date(photo.createdAt) : new Date() });
    csv.push([
      csvCell(file),
      csvCell(owner ? owner.code : ''),
      csvCell(owner ? (owner.name || owner.altName) : ''),
      csvCell(item ? item.category : ''),
      csvCell(item ? item.station : ''),
      csvCell(tree ? 'product photo' : (kind === 'install' ? 'installation' : 'item photo')),
      csvCell(photo.mime || (photo.blob && photo.blob.type) || ''),
      csvCell(Math.round((data.length / 1024) * 10) / 10),
      csvCell(photo.createdAt || '')
    ].join(','));
    if (onProgress && (i % 5 === 0 || i === usable.length - 1)) onProgress({ done: i + 1, total: usable.length });
  }

  const readme = [
    'FACTORY ITEM CATALOG — photo export',
    'Exported ' + new Date().toLocaleString('en-GB', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }),
    '',
    'What is in this file:',
    '  ' + entries.length + ' photo(s) taken from the app, one image file each,',
    '  named after the item code they belong to: CODE_name_01.jpg',
    '  An installation photo carries the word install: CODE_name_install01.jpg',
    '  A photo of the product (tree) itself carries the word tree: CODE_name_tree01.jpg',
    '  photos.csv lists every photo with its item code, item name, category, station and date.',
    '',
    'What this file is not:',
    '  It is not a backup of the app. To restore the records and photos into the app,',
    '  use the JSON backup from Settings → Your data → Export backup (JSON).',
    '',
    'الصور كلها في الملف ده، كل صورة باسم الصنف أو المنتج بتاعها.',
    'الملف ده مش نسخة احتياطية للتطبيق — للاسترجاع استخدم نسخة الـ JSON من الإعدادات.'
  ].join('\n');

  entries.push({ name: 'photos.csv', data: new TextEncoder().encode('\ufeff' + csv.join('\r\n')), date: new Date() });
  entries.push({ name: 'README.txt', data: new TextEncoder().encode(readme), date: new Date() });

  const blob = zipStore(entries);
  return {
    blob,
    filename: 'FIC-photos-' + stamp() + '.zip',
    count: entries.length - 2,
    bytes,
    skipped: photos.length - usable.length
  };
}

export function downloadBlob(blob, filename) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 8000);
}
