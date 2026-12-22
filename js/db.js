/* IndexedDB layer. Schema is versioned; every future change adds a step in migrate(). */
const DB_NAME = 'fic-db';
export const DB_VERSION = 2;
let _dbPromise = null;

function migrate(db, oldVersion) {
  if (oldVersion < 1) {
    const items = db.createObjectStore('items', { keyPath: 'id' });
    items.createIndex('code', 'code');
    items.createIndex('category', 'category');
    items.createIndex('station', 'station');
    items.createIndex('updatedAt', 'updatedAt');
    items.createIndex('createdAt', 'createdAt');
    items.createIndex('deleted', 'deleted');
    const cats = db.createObjectStore('categories', { keyPath: 'id' });
    cats.createIndex('name', 'name');
    const photos = db.createObjectStore('photos', { keyPath: 'id' });
    photos.createIndex('itemId', 'itemId');
    db.createObjectStore('meta', { keyPath: 'k' });
  }
  if (oldVersion < 2) {
    const models = db.createObjectStore('models', { keyPath: 'id' });
    models.createIndex('code', 'code');
    models.createIndex('name', 'name');
    const bom = db.createObjectStore('bom', { keyPath: 'id' });
    bom.createIndex('modelId', 'modelId');
    bom.createIndex('itemId', 'itemId');
    bom.createIndex('parentId', 'parentId');
  }
  // v3 and later: add stores/indexes here, never drop or rename without copying data.
}

export function openDB() {
  if (_dbPromise) return _dbPromise;
  _dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => migrate(req.result, e.oldVersion);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return _dbPromise;
}

function prom(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function store(name, mode) {
  const db = await openDB();
  return db.transaction(name, mode).objectStore(name);
}

export async function getAll(name) {
  return prom((await store(name, 'readonly')).getAll());
}
export async function getRec(name, key) {
  return prom((await store(name, 'readonly')).get(key));
}
export async function putRec(name, val) {
  return prom((await store(name, 'readwrite')).put(val));
}
export async function delRec(name, key) {
  return prom((await store(name, 'readwrite')).delete(key));
}
export async function countRec(name) {
  return prom((await store(name, 'readonly')).count());
}
export async function clearStore(name) {
  return prom((await store(name, 'readwrite')).clear());
}
export async function putMany(name, rows) {
  const db = await openDB();
  const tx = db.transaction(name, 'readwrite');
  const s = tx.objectStore(name);
  rows.forEach((r) => s.put(r));
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve(rows.length);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}
export async function photosOfItem(itemId) {
  const s = await store('photos', 'readonly');
  return prom(s.index('itemId').getAll(itemId));
}
export async function deletePhotosOfItem(itemId) {
  const rows = await photosOfItem(itemId);
  for (const p of rows) await delRec('photos', p.id);
  return rows.length;
}
export async function getMeta(k, dflt) {
  const r = await getRec('meta', k);
  return r ? r.v : dflt;
}
export async function setMeta(k, v) {
  return putRec('meta', { k, v });
}
export async function exportAll() {
  const [items, categories, photos, meta, models, bom] = await Promise.all([
    getAll('items'), getAll('categories'), getAll('photos'), getAll('meta'),
    getAll('models'), getAll('bom')
  ]);
  return { items, categories, photos, meta, models, bom };
}
export async function replaceAll(data) {
  await clearStore('items');
  await clearStore('categories');
  await clearStore('photos');
  await clearStore('meta');
  await clearStore('models');
  await clearStore('bom');
  await putMany('items', data.items || []);
  await putMany('categories', data.categories || []);
  await putMany('photos', data.photos || []);
  await putMany('meta', data.meta || []);
  await putMany('models', data.models || []);
  await putMany('bom', data.bom || []);
}
