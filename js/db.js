/* Storage layer.
   Primary: IndexedDB (schema is versioned; every change adds a step in migrate()).
   If the browser refuses IndexedDB (some iOS Safari states abort the open request),
   it falls back to localStorage, and finally to memory, so the app still runs.
   Every failure surfaces as a real Error with a name - never a null rejection. */
const DB_NAME = 'fic-db';
export const DB_VERSION = 2;
const LS_KEY = 'fic-data-v1';
const STORES = ['items', 'categories', 'photos', 'meta', 'models', 'bom'];
const KEY_OF = { items: 'id', categories: 'id', photos: 'id', meta: 'k', models: 'id', bom: 'id' };

let _dbPromise = null;
let BACKEND = 'idb';        // 'idb' | 'local' | 'mem'
let LOCAL = null;           // in-memory mirror used by the fallback backends
let LAST_ERR = null;

export function storageInfo() { return { backend: BACKEND, error: LAST_ERR ? (LAST_ERR.name + (LAST_ERR.message ? ': ' + LAST_ERR.message : '')) : '' }; }

function mkErr(code, cause) {
  const detail = cause && (cause.name || cause.message)
    ? ' (' + (cause.name || '') + (cause.message ? (cause.name ? ': ' : '') + cause.message : '') + ')'
    : '';
  const e = new Error(code + detail);
  e.name = code;
  return e;
}
function toErr(x, code) {
  if (x instanceof Error) return x;
  if (x && typeof x === 'object' && (x.name || x.message)) {
    const e = new Error((x.name || code) + (x.message ? ': ' + x.message : ''));
    e.name = x.name || code;
    return e;
  }
  return mkErr(code);
}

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

function openIdbOnce() {
  return new Promise((resolve, reject) => {
    let done = false;
    const finish = (fn, v) => { if (done) return; done = true; clearTimeout(timer); fn(v); };
    let req;
    try {
      req = indexedDB.open(DB_NAME, DB_VERSION);
    } catch (e) {
      const err = toErr(e, 'IDB_BLOCKED');
      done = true;
      reject(err);
      return;
    }
    const timer = setTimeout(() => finish(reject, mkErr('IDB_TIMEOUT')), 8000);
    req.onupgradeneeded = (e) => {
      try { migrate(req.result, e.oldVersion); }
      catch (err) { finish(reject, toErr(err, 'IDB_MIGRATE_FAILED')); }
    };
    req.onsuccess = () => finish(resolve, req.result);
    req.onerror = () => finish(reject, toErr(req.error, 'IDB_OPEN_FAILED'));
    // onblocked: another tab holds an older version - the timeout decides
  });
}

async function openIdbWithRetry(tries) {
  let last = null;
  for (let i = 0; i < tries; i++) {
    try { return await openIdbOnce(); }
    catch (e) { last = e; await new Promise((r) => setTimeout(r, 250 + i * 500)); }
  }
  throw last || mkErr('IDB_OPEN_FAILED');
}

function emptyLocal() {
  const o = {};
  STORES.forEach((s) => { o[s] = []; });
  return o;
}
function useLocal() {
  try {
    const raw = localStorage.getItem(LS_KEY);
    LOCAL = raw ? JSON.parse(raw) : emptyLocal();
    STORES.forEach((s) => { if (!Array.isArray(LOCAL[s])) LOCAL[s] = []; });
    BACKEND = 'local';
    return true;
  } catch (e) {
    LOCAL = emptyLocal();
    BACKEND = 'mem';
    if (!LAST_ERR) LAST_ERR = toErr(e, 'LOCAL_STORAGE_BLOCKED');
    return false;
  }
}
function localSave() {
  if (BACKEND !== 'local') return;
  try {
    // blobs cannot be serialised: photos keep their metadata only
    const copy = {};
    STORES.forEach((s) => { copy[s] = LOCAL[s]; });
    copy.photos = LOCAL.photos.map((p) => ({ id: p.id, itemId: p.itemId, kind: p.kind, mime: p.mime, createdAt: p.createdAt }));
    localStorage.setItem(LS_KEY, JSON.stringify(copy));
  } catch (e) {
    BACKEND = 'mem';
    LAST_ERR = toErr(e, 'LOCAL_STORAGE_FULL');
  }
}
const localAll = (name) => (LOCAL[name] || []).slice();
function localPut(name, val) {
  const key = KEY_OF[name];
  const k = val == null ? undefined : val[key];
  const arr = LOCAL[name];
  const i = arr.findIndex((r) => r && r[key] === k);
  if (i >= 0) arr[i] = val; else arr.push(val);
  localSave();
  return val;
}
function localDel(name, key) {
  const keyName = KEY_OF[name];
  LOCAL[name] = LOCAL[name].filter((r) => !(r && r[keyName] === key));
  localSave();
}

export async function openDB() {
  if (BACKEND !== 'idb') return null;
  if (!_dbPromise) {
    _dbPromise = openIdbWithRetry(3).catch((err) => {
      LAST_ERR = err;
      _dbPromise = null;
      useLocal();
      return null;
    });
  }
  return _dbPromise;
}

function prom(req, code) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(toErr(req.error, code || 'IDB_REQUEST_FAILED'));
  });
}

async function store(name, mode) {
  const db = await openDB();
  if (!db) throw mkErr('NO_IDB');
  return db.transaction(name, mode).objectStore(name);
}

export async function getAll(name) {
  await openDB();
  if (BACKEND !== 'idb') return localAll(name);
  return prom((await store(name, 'readonly')).getAll(), 'READ_FAILED');
}
export async function getRec(name, key) {
  await openDB();
  if (BACKEND !== 'idb') return (LOCAL[name] || []).find((r) => r && r[KEY_OF[name]] === key);
  return prom((await store(name, 'readonly')).get(key), 'READ_FAILED');
}
export async function putRec(name, val) {
  await openDB();
  if (BACKEND !== 'idb') return localPut(name, val);
  return prom((await store(name, 'readwrite')).put(val), 'WRITE_FAILED');
}
export async function delRec(name, key) {
  await openDB();
  if (BACKEND !== 'idb') { localDel(name, key); return; }
  return prom((await store(name, 'readwrite')).delete(key), 'DELETE_FAILED');
}
export async function countRec(name) {
  await openDB();
  if (BACKEND !== 'idb') return (LOCAL[name] || []).length;
  return prom((await store(name, 'readonly')).count(), 'COUNT_FAILED');
}
export async function clearStore(name) {
  await openDB();
  if (BACKEND !== 'idb') { LOCAL[name] = []; localSave(); return; }
  return prom((await store(name, 'readwrite')).clear(), 'CLEAR_FAILED');
}
export async function putMany(name, rows) {
  await openDB();
  if (BACKEND !== 'idb') { (rows || []).forEach((r) => localPut(name, r)); return (rows || []).length; }
  const db = await openDB();
  const tx = db.transaction(name, 'readwrite');
  const s = tx.objectStore(name);
  (rows || []).forEach((r) => s.put(r));
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve((rows || []).length);
    tx.onerror = () => reject(toErr(tx.error, 'IDB_TX_FAILED'));
    tx.onabort = () => reject(toErr(tx.error, 'IDB_TX_ABORTED'));
  });
}
export async function photosOfItem(itemId) {
  await openDB();
  if (BACKEND !== 'idb') return (LOCAL.photos || []).filter((p) => p && p.itemId === itemId);
  return prom((await store('photos', 'readonly')).index('itemId').getAll(itemId), 'READ_FAILED');
}
export async function deletePhotosOfItem(itemId) {
  const rows = await photosOfItem(itemId);
  for (const p of rows) await delRec('photos', p.id);
  return rows.length;
}
export async function getBomByModel(modelId) {
  await openDB();
  if (BACKEND !== 'idb') return (LOCAL.bom || []).filter((l) => l && l.modelId === modelId);
  return prom((await store('bom', 'readonly')).index('modelId').getAll(modelId), 'READ_FAILED');
}
export async function getAllBom() {
  return getAll('bom');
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
  for (const s of STORES) await clearStore(s);
  await putMany('items', data.items || []);
  await putMany('categories', data.categories || []);
  await putMany('photos', data.photos || []);
  await putMany('meta', data.meta || []);
  await putMany('models', data.models || []);
  await putMany('bom', data.bom || []);
}
