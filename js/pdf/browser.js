/* Browser glue for the catalog export: loads the PDF libraries on demand,
   reads the stored records, turns photos into embeddable images, and hands the
   whole thing to renderCatalog(). Nothing is uploaded anywhere. */

import * as DB from '../db.js';
import { renderCatalog } from './index.js';

const LIB_CACHE = { lib: null, fontkit: null };
const FONT_FILES = {
  reg: 'vendor/fonts/Barlow-Regular.ttf',
  med: 'vendor/fonts/Barlow-Medium.ttf',
  semi: 'vendor/fonts/Barlow-SemiBold.ttf',
  bold: 'vendor/fonts/Barlow-Bold.ttf'
};
let FONT_CACHE = null;

function loadScript(src, globalName) {
  return new Promise((resolve, reject) => {
    if (window[globalName]) { resolve(window[globalName]); return; }
    const s = document.createElement('script');
    s.src = src;
    s.async = true;
    s.onload = () => {
      if (window[globalName]) resolve(window[globalName]);
      else reject(new Error('LIB_GLOBAL_MISSING:' + globalName));
    };
    s.onerror = () => reject(new Error('LIB_LOAD_FAILED:' + src));
    document.head.appendChild(s);
  });
}

async function loadLibs(onProgress) {
  if (!LIB_CACHE.lib) {
    onProgress && onProgress({ phase: 'loading-engine' });
    LIB_CACHE.lib = await loadScript('vendor/pdf-lib.min.js', 'PDFLib');
  }
  if (!LIB_CACHE.fontkit) {
    LIB_CACHE.fontkit = await loadScript('vendor/fontkit.umd.min.js', 'fontkit');
  }
  return LIB_CACHE;
}

async function fetchBytes(url) {
  const r = await fetch(url, { cache: 'force-cache' });
  if (!r.ok) throw new Error('FETCH_FAILED:' + url);
  return new Uint8Array(await r.arrayBuffer());
}

async function loadFonts(onProgress) {
  if (FONT_CACHE) return FONT_CACHE;
  onProgress && onProgress({ phase: 'loading-fonts' });
  const out = {};
  for (const k of Object.keys(FONT_FILES)) out[k] = await fetchBytes(FONT_FILES[k]);
  FONT_CACHE = out;
  return out;
}

/** Pixel size of an image blob, without decoding the whole picture twice. */
async function measure(blob) {
  try {
    if (typeof createImageBitmap === 'function') {
      const bmp = await createImageBitmap(blob);
      const size = { width: bmp.width, height: bmp.height };
      if (bmp.close) bmp.close();
      return size;
    }
  } catch (e) { /* fall through to the <img> path */ }
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => { resolve({ width: img.naturalWidth || 800, height: img.naturalHeight || 600 }); URL.revokeObjectURL(url); };
    img.onerror = () => { resolve({ width: 800, height: 600 }); URL.revokeObjectURL(url); };
    img.src = url;
  });
}

const PHOTO_CACHE = new Map();

/** Image provider for renderCatalog: photoId -> {bytes, mime, width, height} */
function imageProvider() {
  return {
    async get(pid) {
      if (!pid) return null;
      if (PHOTO_CACHE.has(pid)) return PHOTO_CACHE.get(pid);
      let rec = null;
      try { rec = await DB.getRec('photos', pid); } catch (e) { rec = null; }
      if (!rec || !rec.blob) { PHOTO_CACHE.set(pid, null); return null; }
      const mime = rec.mime || rec.blob.type || 'image/jpeg';
      const size = await measure(rec.blob);
      const bytes = new Uint8Array(await rec.blob.arrayBuffer());
      const out = { bytes, mime, width: size.width, height: size.height };
      PHOTO_CACHE.set(pid, out);
      return out;
    }
  };
}

async function loadLogo() {
  try {
    const r = await fetch('icons/icon-512.png', { cache: 'force-cache' });
    if (!r.ok) return null;
    const blob = await r.blob();
    const size = await measure(blob);
    return { bytes: new Uint8Array(await blob.arrayBuffer()), mime: 'image/png', width: size.width, height: size.height };
  } catch (e) { return null; }
}

function stamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/**
 * Build the PDF from the stored catalog.
 * @param {object} o  { mode, modelId, systemId, itemId, ...options }
 */
export async function generatePdf(o = {}, onProgress) {
  const { lib, fontkit } = await loadLibs(onProgress);
  const fontBytes = await loadFonts(onProgress);
  onProgress && onProgress({ phase: 'reading-data' });

  const [items, categories, models, bom] = await Promise.all([
    DB.getAll('items'), DB.getAll('categories'), DB.getAll('models'), DB.getAll('bom')
  ]);
  const data = { items, categories, models, bom };
  if (!items.filter((i) => !i.deleted).length) throw new Error('EMPTY_CATALOG');

  const logo = await loadLogo();

  const res = await renderCatalog({
    lib,
    fontkit,
    fontBytes,
    data,
    options: o,
    images: imageProvider(),
    logo,
    onProgress: (p) => onProgress && onProgress(p)
  });

  const blob = new Blob([res.bytes], { type: 'application/pdf' });
  // A one-tree catalog is named after the tree, so the files stay apart on his phone.
  const tag = String(res.scopeLabel || '').replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  const name = `FACTORY-ITEM-CATALOG_${stamp()}_${res.mode}${tag ? '_' + tag : ''}.pdf`;
  return Object.assign({}, res, { blob, url: URL.createObjectURL(blob), filename: name });
}

/** Every BOM line at or below one node of a model tree. */
function subtree(bom, modelId, rootId) {
  const kids = new Map();
  bom.forEach((l) => {
    if (!l || l.modelId !== modelId) return;
    const k = l.parentId || null;
    if (!kids.has(k)) kids.set(k, []);
    kids.get(k).push(l);
  });
  const out = [];
  const walk = (id) => (kids.get(id) || []).forEach((l) => { out.push(l); walk(l.id); });
  if (rootId) walk(rootId); else (kids.get(null) || []).forEach((l) => { out.push(l); walk(l.id); });
  return out;
}

/** Rough page estimate so the screen can warn before a long run. */
export async function estimate(o = {}) {
  const [items, models, bom] = await Promise.all([DB.getAll('items'), DB.getAll('models'), DB.getAll('bom')]);
  const live = items.filter((i) => !i.deleted);
  const liveModels = models.filter((m) => !m.deleted);
  const perItem = o.detail === 'compact' ? 0 : 1;
  const fixed = 8; // cover, contents, about, and the section openers
  if (o.mode === 'item') return 2;
  if (o.mode === 'system') {
    const model = liveModels.find((m) => m.id === o.modelId) || liveModels[0];
    const lines = subtree(bom, model && model.id, o.systemId);
    const itemsIn = new Set(lines.filter((l) => l.itemId).map((l) => l.itemId));
    return fixed + itemsIn.size * perItem + 1 + Math.ceil(lines.length / 22);
  }
  if (o.mode === 'model') {
    const model = liveModels.find((m) => m.id === o.modelId) || liveModels[0];
    const lines = bom.filter((l) => l && l.modelId === (model && model.id));
    const itemsIn = new Set(lines.filter((l) => l.itemId).map((l) => l.itemId));
    const systems = lines.filter((l) => l.kind === 'group' && !l.parentId).length + (lines.some((l) => !l.parentId && l.kind !== 'group') ? 1 : 0);
    return fixed + itemsIn.size * perItem + systems + Math.ceil(lines.length / 22);
  }
  if (o.mode === 'parts') {
    const spares = live.filter((i) => /spare|قطع غيار/i.test(i.category || '') || /spare/i.test(i.type || ''));
    return fixed + spares.length * perItem + 2;
  }
  return 10 + liveModels.length * 4 + live.length * perItem;
}
