import * as DB from './db.js';
import { t, setLang, getLang, isRTL } from './i18n.js';
import { seedIfEmpty, seedBuses } from './seed.js';
import * as PDFUI from './pdf/ui.js';
import * as Photos from './photos.js';

const appEl = document.getElementById('app');
const modalRoot = document.getElementById('modal-root');

const state = {
  view: 'dashboard', id: null, productId: null,
  q: '', pq: '', fCat: '', fStation: '', status: 'all', showDeleted: false, limit: 40,
  collapsed: new Set()
};
let ITEMS = new Map();
let CATS = [];
let MODELS = new Map();
const BOM = new Map();
let SEEDED = false;
let deferredInstall = null;
const urlCache = new Map();
let formState = null;

/* ---------- helpers ---------- */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'id-' + Date.now() + '-' + Math.random().toString(16).slice(2));

function normalize(s) {
  return String(s == null ? '' : s).toLowerCase()
    .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
    .replace(/[^\w\u0600-\u06FF\s.-]/g, ' ')
    .replace(/\s+/g, ' ').trim();
}
function searchKey(it) {
  return normalize([it.code, it.name, it.altName, it.description, it.partNo, it.modelNo,
    it.manufacturer, it.brand, it.supplier, it.category, it.subcategory, it.station,
    it.department, it.machine, it.storageLocation].join(' '));
}
function fmtDate(iso) {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleDateString(getLang() === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  } catch (e) { return iso.slice(0, 10); }
}
function toast(msg) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  document.body.appendChild(el);
  requestAnimationFrame(() => el.classList.add('show'));
  setTimeout(() => { el.classList.remove('show'); setTimeout(() => el.remove(), 220); }, 1900);
}
function photoUrl(pid) {
  if (urlCache.has(pid)) return Promise.resolve(urlCache.get(pid));
  return DB.getRec('photos', pid).then((p) => {
    if (!p || !p.blob) return null;
    const u = URL.createObjectURL(p.blob);
    urlCache.set(pid, u);
    return u;
  }).catch(() => null);
}
function hydratePhotos(root = document) {
  $$('[data-photo]', root).forEach(async (el) => {
    const u = await photoUrl(el.getAttribute('data-photo'));
    if (!u) return;
    const img = document.createElement('img');
    img.src = u;
    img.alt = '';
    el.innerHTML = '';
    el.appendChild(img);
  });
}

/* ---------- data ---------- */
async function reload() {
  const [items, cats] = await Promise.all([DB.getAll('items'), DB.getAll('categories')]);
  ITEMS = new Map(items.map((i) => [i.id, i]));
  CATS = cats.sort((a, b) => a.name.localeCompare(b.name, 'ar'));
  const models = await DB.getAll('models');
  MODELS = new Map(models.map((m) => [m.id, m]));
  SEEDED = !!(await DB.getMeta('seeded', 0));
}
const alive = () => Array.from(ITEMS.values()).filter((i) => !i.deleted);
function catOptions() {
  const used = new Set(alive().map((i) => i.category).filter(Boolean));
  CATS.forEach((c) => used.add(c.name));
  return Array.from(used).sort((a, b) => a.localeCompare(b, 'ar'));
}
function stationOptions() {
  return Array.from(new Set(alive().map((i) => i.station).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'ar'));
}

/* ---------- shell ---------- */
const ICONS = {
  dash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7.5" height="7.5" rx="1.6"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="1.6"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="1.6"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.6"/></svg>',
  items: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M4 12h16M4 17h10"/></svg>',
  add: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  cats: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7.5A1.5 1.5 0 0 1 4.5 6h4l2 2.5h7A1.5 1.5 0 0 1 19 10v7a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 3 17z"/></svg>',
  backup: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v11m0 0 4-4m-4 4-4-4"/><path d="M4 16v2.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V16"/></svg>',
  search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/></svg>',
  chev: '<svg class="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 6 6 6-6 6"/></svg>',
  back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 6-6 6 6 6"/></svg>',
  product: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.2 20.5 7.6v8.8L12 20.8 3.5 16.4V7.6Z"/><path d="M3.5 7.6 12 12l8.5-4.4M12 12v8.8"/></svg>',
  excel: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M5 4h9l5 5v11a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Z"/><path d="M14 4v5h5M8.5 12l4 5M12.5 12l-4 5"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  pencil: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4l10-10-4-4L4 16z"/></svg>',
  chevDown: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>',
  photo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="8.5" cy="10" r="1.5"/><path d="m5 17 4.5-4.5 3 3L16 12l3 3"/></svg>'
};

function renderShell() {
  document.documentElement.lang = getLang();
  document.documentElement.dir = isRTL() ? 'rtl' : 'ltr';
  appEl.innerHTML = `
    <header class="appbar" id="appbar"></header>
    <main class="view" id="view"></main>
    <nav class="tabbar" id="tabbar"></nav>`;
}

function renderAppbar() {
  const bar = $('#appbar');
  if (!bar) return;
  const tabOf = { dashboard: 'dashboard', items: 'items', item: 'items', edit: 'items', new: 'add', categories: 'categories', settings: 'backup', products: 'products', product: 'products', import: 'backup', flat: 'backup', export: 'backup' }[state.view] || 'dashboard';
  let title = t('app.title');
  let sub = t('app.sub');
  let back = '';
  let action = '';
  if (state.view === 'dashboard') { title = t('app.title'); sub = t('app.sub'); }
  else if (state.view === 'items') { title = t('items.title'); sub = t('items.count', { n: alive().length }); }
  else if (state.view === 'item') { const it = ITEMS.get(state.id); title = it ? it.name : t('items.title'); sub = it ? it.code : ''; back = '<button class="back-btn" data-act="back" aria-label="back">' + ICONS.back + '</button>'; }
  else if (state.view === 'new') { title = t('form.new'); sub = t('app.sub'); back = '<button class="back-btn" data-act="back">' + ICONS.back + '</button>'; }
  else if (state.view === 'edit') { title = t('form.edit'); sub = (ITEMS.get(state.id) || {}).code || ''; back = '<button class="back-btn" data-act="back">' + ICONS.back + '</button>'; }
  else if (state.view === 'categories') { title = t('cat.title'); sub = t('items.count', { n: catOptions().length }); }
  else if (state.view === 'settings') { title = t('set.title'); sub = t('app.sub'); }
  else if (state.view === 'export') { title = t('pdf.view.title'); sub = t('pdf.view.sub'); back = '<button class="back-btn" data-act="back" aria-label="back">' + ICONS.back + '</button>'; }
  else if (state.view === 'products') { title = t('products.title'); sub = t('products.count', { n: MODELS.size }); }
  else if (state.view === 'import') { title = t('x.title'); sub = importState ? importState.fileName : t('x.sub'); back = '<button class="back-btn" data-act="back" aria-label="back">' + ICONS.back + '</button>'; }
  else if (state.view === 'flat') { title = t('flatx.title'); sub = flatState ? flatState.fileName : t('x.sub'); back = '<button class="back-btn" data-act="back">' + ICONS.back + '</button>'; }
  else if (state.view === 'product') { const m = MODELS.get(state.productId); title = m ? (m.name || m.code) : t('products.title'); sub = m ? (m.code || '') : ''; back = '<button class="back-btn" data-act="back">' + ICONS.back + '</button>'; }
  action = `<button class="icon-btn" data-act="lang">${getLang() === 'ar' ? 'EN' : 'ع'}</button>`;
  bar.innerHTML = `<div class="appbar-row">${back}<div style="flex:1;min-width:0"><div class="appbar-title">${esc(title)}</div><div class="appbar-sub">${esc(sub)}</div></div>${action}</div>`;

  const isForm = state.view === 'new' || state.view === 'edit';
  $('#tabbar').style.display = isForm ? 'none' : 'flex';
  $('#tabbar').innerHTML = [
    ['dashboard', 'dash', t('nav.dashboard')],
    ['items', 'items', t('nav.items')],
    ['new', 'add', t('nav.add')],
    ['products', 'product', t('nav.products')],
    ['categories', 'cats', t('nav.categories')],
    ['settings', 'backup', t('nav.backup')]
  ].map(([key, icon, label]) => {
    const on = tabOf === key ? ' on' : '';
    const add = key === 'new' ? ' add' : '';
    const inner = key === 'new' ? `<span class="tab-ico">${ICONS[icon]}</span>` : ICONS[icon];
    return `<button class="tab${on}${add}" data-act="go" data-to="${key}">${inner}<span>${esc(label)}</span></button>`;
  }).join('');
}

/* ---------- views ---------- */
function render() {
  renderAppbar();
  const v = $('#view');
  v.className = 'view' + (state.view === 'new' || state.view === 'edit' ? ' form' : '');
  if (state.view === 'dashboard') v.innerHTML = viewDashboard();
  else if (state.view === 'items') v.innerHTML = viewItems();
  else if (state.view === 'item') v.innerHTML = viewItem(state.id);
  else if (state.view === 'new' || state.view === 'edit') v.innerHTML = viewForm();
  else if (state.view === 'categories') v.innerHTML = viewCategories();
  else if (state.view === 'settings') v.innerHTML = viewSettings();
  else if (state.view === 'products') v.innerHTML = viewProducts();
  else if (state.view === 'product') v.innerHTML = viewProduct(state.productId);
  else if (state.view === 'import') v.innerHTML = viewImport();
  else if (state.view === 'flat') v.innerHTML = viewFlat();
  else if (state.view === 'export') v.innerHTML = PDFUI.view();
  hydratePhotos(v);
  if (state.view === 'items') { const s = $('#searchInput'); if (s && state.q) { s.value = state.q; } }
  if (state.view === 'export') PDFUI.mount(v);
}

function statCard(k, v, cls = '') {
  return `<div class="stat ${cls}"><div class="stat-k">${esc(k)}</div><div class="stat-v">${v}</div></div>`;
}
function rowItem(it) {
  const first = it.photoIds && it.photoIds[0];
  const thumb = first
    ? `<div class="thumb" data-photo="${esc(first)}"></div>`
    : `<div class="thumb">${esc((it.name || '?').trim().slice(0, 2))}</div>`;
  const meta = [it.code, it.station || it.category].filter(Boolean).join(' · ');
  const badge = it.deleted ? `<span class="tag off">${esc(t('items.deletedTag'))}</span>` : (it.status === 'inactive' ? `<span class="tag warn">${esc(t('items.inactive'))}</span>` : '');
  return `<div class="row" data-act="open" data-id="${esc(it.id)}">
    ${thumb}
    <div class="row-main"><div class="row-t">${esc(it.name)}</div><div class="row-s mono">${esc(meta)}</div></div>
    <div class="row-end">${badge}${ICONS.chev}</div>
  </div>`;
}

function viewDashboard() {
  const items = alive();
  const total = items.length;
  const cats = catOptions().length;
  const subcats = new Set(items.filter((i) => i.subcategory).map((i) => i.category + '|' + i.subcategory)).size;
  const withPhotos = items.filter((i) => (i.photoIds || []).length).length;
  const missing = items.filter((i) => !i.specs && !i.material && !i.dimensions && !i.weight).length;
  const active = items.filter((i) => i.status === 'active').length;
  const byNew = [...items].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')).slice(0, 5);
  const byUpd = [...items].sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || '')).slice(0, 5);
  if (!total) {
    return `<div class="empty"><div class="big">${esc(t('dash.empty'))}</div><div class="sub">${esc(t('dash.emptySub'))}</div>
      <div style="margin-top:16px"><button class="btn" data-act="go" data-to="new" style="max-width:220px;margin:0 auto">${ICONS.add}<span>${esc(t('dash.addFirst'))}</span></button></div></div>`;
  }
  return `
    <div class="grid2">
      <div class="stat hero"><div class="stat-k">${esc(t('dash.total'))}</div><div class="stat-v">${total}</div><div class="stat-foot">${esc(t('dash.active'))}: ${active}</div></div>
      ${statCard(t('dash.cats'), cats)}
      ${statCard(t('dash.subcats'), subcats)}
      ${statCard(t('dash.photos'), withPhotos)}
      ${statCard(t('dash.missing'), missing, missing ? 'warn' : '')}
      ${statCard(t('dash.products'), MODELS.size)}
    </div>
    ${SEEDED ? `<div class="notice info" style="margin-top:14px">${esc(t('dash.seedNote'))}</div>` : ''}
    <div class="sec-title"><span>${esc(t('dash.recentAdd'))}</span><button class="link" data-act="go" data-to="items">${esc(t('common.all'))}</button></div>
    <div class="list">${byNew.map(rowItem).join('')}</div>
    <div class="sec-title"><span>${esc(t('dash.recentUpd'))}</span></div>
    <div class="list">${byUpd.map(rowItem).join('')}</div>`;
}

function filteredItems() {
  let list = Array.from(ITEMS.values());
  list = state.showDeleted ? list.filter((i) => i.deleted) : list.filter((i) => !i.deleted);
  if (state.status !== 'all') list = list.filter((i) => i.status === state.status);
  if (state.fCat) list = list.filter((i) => i.category === state.fCat);
  if (state.fStation) list = list.filter((i) => i.station === state.fStation);
  const q = normalize(state.q);
  if (q) {
    const toks = q.split(' ').filter(Boolean);
    list = list.filter((i) => { const k = searchKey(i); return toks.every((tk) => k.includes(tk)); });
  }
  return list.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
}

function listHTML() {
  const list = filteredItems();
  const shown = list.slice(0, state.limit);
  if (!list.length) {
    return `<div class="empty"><div class="big">${esc(t('items.empty'))}</div><div class="sub">${esc(t('items.emptySub'))}</div></div>`;
  }
  return `<div class="list">${shown.map(rowItem).join('')}</div>
    <div style="text-align:center;margin-top:12px;color:var(--ink-3);font-size:12.5px">${shown.length} ${esc(t('common.of'))} ${list.length}</div>
    ${list.length > shown.length ? `<div style="display:flex;margin-top:10px"><button class="btn ghost" data-act="more">${esc(t('items.more'))}</button></div>` : ''}`;
}

function viewItems() {
  const cats = catOptions();
  const stations = stationOptions();
  return `
  <div class="searchbar">
    <div class="search">${ICONS.search}<input id="searchInput" type="search" inputmode="search" autocomplete="off" placeholder="${esc(t('items.search'))}" value="${esc(state.q)}" data-act="search"><button class="clear" data-act="clearSearch" aria-label="clear">×</button></div>
  </div>
  <div class="chips">
    <button class="chip ${state.status === 'all' && !state.showDeleted ? 'on' : ''}" data-act="status" data-v="all">${esc(t('common.all'))}</button>
    <button class="chip ${state.status === 'active' && !state.showDeleted ? 'on' : ''}" data-act="status" data-v="active">${esc(t('items.active'))}</button>
    <button class="chip ${state.status === 'inactive' && !state.showDeleted ? 'on' : ''}" data-act="status" data-v="inactive">${esc(t('items.inactive'))}</button>
    <button class="chip ${state.showDeleted ? 'on' : ''}" data-act="status" data-v="deleted">${esc(t('items.showDeleted'))}</button>
  </div>
  <div class="grid2" style="margin-bottom:10px">
    <select class="chip" style="width:100%;padding:10px 12px;font-size:13px" data-act="fcat">
      <option value="">${esc(t('items.fCat'))}</option>
      ${cats.map((c) => `<option value="${esc(c)}" ${state.fCat === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}
    </select>
    <select class="chip" style="width:100%;padding:10px 12px;font-size:13px" data-act="fstation">
      <option value="">${esc(t('items.fStation'))}</option>
      ${stations.map((s) => `<option value="${esc(s)}" ${state.fStation === s ? 'selected' : ''}>${esc(s)}</option>`).join('')}
    </select>
  </div>
  <div id="listArea">${listHTML()}</div>`;
}

function itemLabel(it) {
  if (!it) return '—';
  return String(it.name || '').trim() || String(it.code || '').trim() || '—';
}
function kvE(k, v) {
  const empty = v == null || String(v).trim() === '';
  return `<div class="kv"><div class="kv-k">${esc(k)}</div><div class="kv-v${empty ? ' empty' : ''}">${empty ? `<span class="empty-chip">${esc(t('empty.notEntered'))}</span>` : esc(String(v))}</div></div>`;
}
function kv(k, v) {
  if (!v) return '';
  return `<div class="kv"><div class="kv-k">${esc(k)}</div><div class="kv-v">${esc(v)}</div></div>`;
}
function addTile(inputId, kind) {
  return `<label class="add-photo">${ICONS.photo}<span>${esc(t('form.photoAdd'))}</span><input type="file" id="${inputId}" data-kind="${kind}" accept="image/*" multiple hidden></label>`;
}
function viewItem(id) {
  const it = ITEMS.get(id);
  if (!it) return `<div class="empty"><div class="big">${esc(t('items.empty'))}</div></div>`;
  const hero = (it.photoIds || [])[0];
  const heroHTML = hero ? `<div class="detail-hero" data-photo="${esc(hero)}"></div>` : `<div class="detail-hero">${esc(itemLabel(it).slice(0, 2))}</div>`;
  const photos = (it.photoIds || []).map((p) => `<figure><div data-photo="${esc(p)}" style="width:100%;height:100%"></div><button class="del" data-act="delphoto" data-id="${esc(p)}" data-item="${esc(it.id)}">×</button></figure>`).join('');
  const inst = (it.installPhotoIds || []).map((p) => `<figure><div data-photo="${esc(p)}" style="width:100%;height:100%"></div><button class="del" data-act="delphoto" data-id="${esc(p)}" data-item="${esc(it.id)}">×</button></figure>`).join('');
  const fieldRows = (g) => fieldsOf(g).map((f) => [fieldLabel(f), it[f.key]]);
  const sections = [
    ['detail.basic', fieldRows('basic').concat([
      [t('f.created'), it.createdAt ? fmtDate(it.createdAt) : ''],
      [t('f.updated'), it.updatedAt ? fmtDate(it.updatedAt) : '']
    ])],
    ['detail.tech', fieldRows('tech')],
    ['detail.factory', fieldRows('factory')]
  ];
  const isBlank = (v) => String(v == null ? '' : v).trim() === '';
  const missing = FIELD_DEFS.reduce((n, f) => n + (isBlank(it[f.key]) ? 1 : 0), 0);
  return `
  ${it.deleted ? `<div class="notice">${esc(t('detail.deletedNotice'))}</div>` : ''}
  <div class="detail-head">
    ${heroHTML}
    <div class="detail-head-body">
      <h2 class="detail-name">${esc(itemLabel(it))}</h2>
      <div class="detail-code mono">${esc(it.code || '—')}${it.altName ? ' · ' + esc(it.altName) : ''}</div>
      <div class="detail-tags">
        <span class="tag ${it.deleted ? 'off' : (it.status === 'active' ? 'ok' : 'warn')}">${esc(it.deleted ? t('items.deletedTag') : (it.status === 'active' ? t('items.active') : t('items.inactive')))}</span>
        ${it.category ? `<span class="tag">${esc(it.category)}${it.subcategory ? ' › ' + esc(it.subcategory) : ''}</span>` : `<span class="tag off">${esc(t('empty.notEntered'))}</span>`}
        ${it.station ? `<span class="tag st">${esc(it.station)}</span>` : ''}
      </div>
    </div>
  </div>
  ${missing ? `<div class="notice info">${esc(t('empty.note'))} · ${esc(t('empty.count', { n: missing }))}</div>` : ''}
  ${sections.map(([titleKey, rows]) => `<div class="sec-title"><span>${esc(t(titleKey))}</span></div>
  <div class="card pad">${rows.map(([k, v]) => kvE(k, v)).join('')}</div>`).join('')}
  ${it.attrs && Object.keys(it.attrs).length ? `<div class="sec-title"><span>${esc(t('x.attrs'))}</span></div>
  <div class="card pad">${Object.entries(it.attrs).map(([k, v]) => kvE(k, String(v))).join('')}</div>` : ''}
  <div class="sec-title"><span>${esc(t('detail.photos'))}</span></div>
  <div class="photo-grid">${photos}${addTile('detailPhotoItem', 'item')}</div>
  <div class="sec-title"><span>${esc(t('detail.install'))}</span></div>
  <div class="photo-grid">${inst}${addTile('detailPhotoInstall', 'install')}</div>
  <div class="sec-title"><span>${esc(t('item.usedIn'))}</span></div>
  <div id="usedIn" class="list" style="padding:12px"><div style="color:var(--ink-3);font-size:13px">…</div></div>
  <div class="sep"></div>
  <div style="display:flex;gap:10px">
    <button class="btn" data-act="go" data-to="edit/${esc(it.id)}">${esc(t('common.edit'))}</button>
    ${it.deleted
      ? `<button class="btn ghost" data-act="restore" data-id="${esc(it.id)}">${esc(t('common.restore'))}</button>`
      : `<button class="btn danger" data-act="delete" data-id="${esc(it.id)}">${esc(t('common.delete'))}</button>`}
  </div>`;
}

/* ============================================================
   الحقول / Fields — كل حقل بيتعرّف هنا بسطر واحد.
   To add one field later: add ONE line to FIELD_DEFS below with
   key, ar, en, aliases, group ('basic'|'tech'|'factory') and
   optional control ('text'|'textarea'|'select'), half:true
   (two per row), required:true, hintKey, errKey.
   What happens by itself: the add/edit form, the item page, the
   Excel template and the export all show the new field, and the
   BOM/Excel import fills it whenever a sheet column header matches
   one of its aliases. No other file needs to change.
   ============================================================ */
const FIELD_DEFS = [
  { key: 'code', ar: 'كود الصنف', en: 'Item code', aliases: ['code', 'item code', 'itemcode', 'item no', 'itemno', 'item', 'sku', 'part code', 'material code', 'كود الصنف', 'الكود', 'كود', 'رقم الصنف', 'رقم البند', 'كود المنتج', 'كود المادة', 'الكود الكود'], group:'basic', required:true, errKey:'form.errCode', hintKey:'f.codeHint', ph:'RM-0001' },
  { key: 'name', ar: 'اسم الصنف', en: 'Item name', aliases: ['name', 'item name', 'itemname', 'part name', 'partname', 'item', 'اسم الصنف', 'اسم', 'الاسم', 'الصنف', 'البيان', 'بيان', 'وصف الصنف', 'المادة', 'الخامة'], group:'basic', required:true, errKey:'form.errName' },
  { key: 'altName', ar: 'اسم بديل', en: 'Alternative name', aliases: ['alternative name', 'alt name', 'altname', 'english name', 'name en', 'english', 'اسم بديل', 'الاسم البديل', 'الاسم بالانجليزي', 'الاسم الانجليزي'], group:'basic' },
  { key: 'description', ar: 'الوصف', en: 'Description', aliases: ['description', 'desc', 'details', 'long text', 'الوصف', 'وصف', 'تفاصيل', 'الشرح'], group:'basic', control:'textarea' },
  { key: 'category', ar: 'التصنيف', en: 'Category', aliases: ['category', 'group', 'main category', 'class', 'type of item', 'التصنيف', 'الفئة', 'المجموعة', 'فئة', 'البند'], group:'basic', half:true, list:'catList' },
  { key: 'subcategory', ar: 'تصنيف فرعي', en: 'Subcategory', aliases: ['subcategory', 'sub category', 'sub-category', 'sub group', 'تصنيف فرعي', 'التصنيف الفرعي', 'فئة فرعية', 'مجموعة فرعية'], group:'basic', half:true },
  { key: 'type', ar: 'النوع', en: 'Item type', aliases: ['type', 'item type', 'itemtype', 'kind', 'النوع', 'نوع الصنف', 'نوع'], group:'basic', half:true },
  { key: 'uom', ar: 'وحدة القياس', en: 'UOM', aliases: ['uom', 'unit', 'units', 'unit of measure', 'measure', 'وحدة القياس', 'الوحدة', 'وحدة', 'الوحده'], group:'basic', half:true, ph:'قطعة / متر / كجم' },
  { key: 'status', ar: 'الحالة', en: 'Status', aliases: ['status', 'state', 'active', 'الحالة', 'الوضع', 'حالة الصنف'], group:'basic', control:'select', options:[{v:'active',k:'items.active'},{v:'inactive',k:'items.inactive'}] },
  { key: 'specs', ar: 'المواصفات الفنية', en: 'Specifications', aliases: ['specifications', 'specs', 'spec', 'technical specs', 'technical', 'المواصفات الفنية', 'المواصفات', 'مواصفات', 'المواصفه'], group:'tech', control:'textarea' },
  { key: 'material', ar: 'الخامة', en: 'Material', aliases: ['material', 'made of', 'الخامة', 'المادة', 'المواد', 'خامة'], group:'tech', half:true },
  { key: 'dimensions', ar: 'الأبعاد', en: 'Dimensions', aliases: ['dimensions', 'dimension', 'size', 'dims', 'الأبعاد', 'المقاس', 'القياسات', 'مقاس', 'أبعاد'], group:'tech', half:true },
  { key: 'weight', ar: 'الوزن', en: 'Weight', aliases: ['weight', 'wt', 'الوزن', 'وزن'], group:'tech', half:true },
  { key: 'modelNo', ar: 'رقم الموديل', en: 'Model number', aliases: ['model number', 'model no', 'modelno', 'model', 'موديل', 'رقم الموديل', 'الموديل'], group:'tech', half:true },
  { key: 'partNo', ar: 'رقم القطعة', en: 'Part number', aliases: ['part number', 'part no', 'partno', 'part', 'oem', 'رقم القطعة', 'كود القطعة', 'رقم القطعه', 'قطعة رقم'], group:'tech', half:true },
  { key: 'manufacturer', ar: 'المصنّع', en: 'Manufacturer', aliases: ['manufacturer', 'maker', 'mfg', 'made by', 'المصنع', 'المصنّع', 'الشركة المصنعة', 'الماركة المصنعة'], group:'tech', half:true },
  { key: 'brand', ar: 'الماركة', en: 'Brand', aliases: ['brand', 'trade mark', 'الماركة', 'العلامة التجارية', 'الماركه', 'ماركة'], group:'tech', half:true },
  { key: 'supplier', ar: 'المورد', en: 'Supplier', aliases: ['supplier', 'vendor', 'seller', 'المورد', 'الموردون'], group:'tech' },
  { key: 'cost', ar: 'التكلفة', en: 'Cost', aliases: ['cost', 'unit cost', 'cost price', 'standard cost', 'last cost', 'price', 'unit price', 'التكلفة', 'تكلفة', 'تكلفة الوحدة', 'السعر', 'سعر', 'اخر تكلفة'], group:'tech', half:true, control:'number' },
  { key: 'countryOfOrigin', ar: 'بلد المنشأ', en: 'Country of origin', aliases: ['country of origin', 'origin', 'country', 'made in', 'بلد المنشأ', 'بلد المنشا', 'المنشأ', 'بلد'], group:'tech', half:true },
  { key: 'department', ar: 'القسم', en: 'Department', aliases: ['department', 'dept', 'section', 'division', 'القسم', 'الإدارة', 'الادارة'], group:'factory', half:true },
  { key: 'machine', ar: 'الماكينة', en: 'Machine', aliases: ['machine', 'equipment', 'asset', 'الماكينة', 'المعدة', 'المعدات', 'الماكينه'], group:'factory', half:true },
  { key: 'station', ar: 'محطة التركيب', en: 'Station', aliases: ['station', 'installation station', 'assembly station', 'work station', 'workstation', 'line', 'محطة التركيب', 'المحطة', 'محطة', 'الخط', 'خط الانتاج'], group:'factory', list:'stationList' },
  { key: 'storageLocation', ar: 'مكان التخزين', en: 'Storage location', aliases: ['storage location', 'location', 'store', 'storage', 'bin', 'shelf', 'مكان التخزين', 'المخزن', 'الموقع', 'الرف', 'المستودع'], group:'factory' },
  { key: 'remarks', ar: 'ملاحظات', en: 'Remarks', aliases: ['remarks', 'remark', 'notes', 'note', 'comment', 'comments', 'ملاحظات', 'ملاحظة', 'الملاحظات', 'تعليق'], group:'factory', control:'textarea' },
];


const FIELD_GROUPS = [
  { id: 'basic', titleKey: 'detail.basic', open: true },
  { id: 'tech', titleKey: 'detail.tech', open: false },
  { id: 'factory', titleKey: 'detail.factory', open: true }
];
function fieldLabel(f) { return getLang() === 'ar' ? f.ar : f.en; }
function fieldsOf(group) { return FIELD_DEFS.filter((f) => (f.group || 'tech') === group); }
function fieldInput(f, val) {
  const name = f.key;
  const v = val == null ? '' : String(val);
  if (f.control === 'textarea') return `<textarea id="f_${name}" name="${name}" placeholder="${esc(f.ph || '')}">${esc(v)}</textarea>`;
  if (f.control === 'select') return `<select id="f_${name}" name="${name}">${(f.options || []).map((o) => `<option value="${esc(o.v)}" ${v === o.v ? 'selected' : ''}>${esc(t(o.k))}</option>`).join('')}</select>`;
  return `<input id="f_${name}" name="${name}" value="${esc(v)}" placeholder="${esc(f.ph || '')}"${f.control === 'number' ? ' inputmode="decimal"' : ''}${f.list ? ` list="${f.list}"` : ''} autocomplete="off">`;
}
function fieldHTML(f, it) {
  return `
  <div class="field" data-f="${f.key}">
    <label for="f_${f.key}">${esc(fieldLabel(f))}${f.required ? ' <span style="color:var(--danger)">*</span>' : ''}</label>
    ${fieldInput(f, it[f.key])}
    <div class="err">${esc(f.errKey ? t(f.errKey) : '')}</div>
    ${f.hintKey ? `<div class="hint">${esc(t(f.hintKey))}</div>` : ''}
  </div>`;
}
function fieldsHTML(list, it) {
  let out = '', buf = [];
  const flush = () => { if (buf.length) { out += `<div class="field-row">${buf.join('')}</div>`; buf = []; } };
  list.forEach((f) => {
    const h = fieldHTML(f, it);
    if (f.half) { buf.push(h); if (buf.length === 2) flush(); } else { flush(); out += h; }
  });
  flush();
  return out;
}
function attrsSection(it) {
  const entries = Object.entries(it.attrs || {});
  const rows = entries.map(([k, v]) => `
      <div class="field" data-attr="${esc(k)}">
        <label>${esc(k)}<button type="button" class="mini-del" data-act="rmattr" data-k="${esc(k)}" title="${esc(t('attr.remove'))}">×</button></label>
        <input name="attr__${esc(k)}" value="${esc(v)}" autocomplete="off">
      </div>`).join('');
  return `
    <details class="form-sec" ${entries.length ? 'open' : ''}>
      <summary><span>${esc(t('attr.title'))}</span><span class="cnt">${entries.length}</span></summary>
      <div class="form-body">
        ${rows}
        <div class="field-row">
          <div class="field"><label for="attrNewName">${esc(t('attr.name'))}</label><input id="attrNewName" autocomplete="off"></div>
          <div class="field"><label for="attrNewVal">${esc(t('attr.value'))}</label><input id="attrNewVal" autocomplete="off"></div>
        </div>
        <button type="button" class="btn ghost" data-act="addattr">${esc(t('attr.add'))}</button>
        <div class="hint">${esc(t('attr.hint'))}</div>
      </div>
    </details>`;
}

/* ---------- form ---------- */
const F = (labelKey, name, opts = {}) => `
  <div class="field" data-f="${name}">
    <label for="f_${name}">${esc(t(labelKey))}${opts.required ? ' <span style="color:var(--danger)">*</span>' : ''}${opts.en ? ` <span class="en">${esc(opts.en)}</span>` : ''}</label>
    ${opts.textarea
      ? `<textarea id="f_${name}" name="${name}" placeholder="${esc(opts.ph || '')}">${esc(opts.value || '')}</textarea>`
      : `<input id="f_${name}" name="${name}" value="${esc(opts.value || '')}" placeholder="${esc(opts.ph || '')}" ${opts.type ? `type="${opts.type}"` : ''} ${opts.inputmode ? `inputmode="${opts.inputmode}"` : ''} ${opts.list ? `list="${opts.list}"` : ''} autocomplete="off">`}
    <div class="err">${esc(opts.err || '')}</div>
    ${opts.hint ? `<div class="hint">${esc(opts.hint)}</div>` : ''}
  </div>`;

function blankItem() {
  const o = {
    id: uid(), photoIds: [], installPhotoIds: [], attrs: {},
    createdAt: '', updatedAt: '', deleted: 0
  };
  FIELD_DEFS.forEach((f) => { o[f.key] = f.control === 'select' ? ((f.options && f.options[0] && f.options[0].v) || '') : ''; });
  return o;
}

function viewForm() {
  const isNew = state.view === 'new';
  let it;
  const reusable = formState && formState.mode === state.view && (isNew || formState.id === state.id);
  if (reusable) {
    it = formState.item;
  } else {
    it = isNew ? blankItem() : Object.assign({}, ITEMS.get(state.id) || blankItem());
    formState = { id: it.id, mode: state.view, item: it, newPhotos: [], removed: [] };
  }
  const fs = formState;
  const kept = (it.photoIds || []).filter((p) => !fs.removed.includes(p));
  const keptInst = (it.installPhotoIds || []).filter((p) => !fs.removed.includes(p));
  const pending = fs.newPhotos.map((p) => ({ id: p.tmpId, url: p.url, kind: p.kind }));
  const photoTiles = (ids, kind) => ids.map((pid) => `<figure><div data-photo="${esc(pid)}" style="width:100%;height:100%"></div><button class="del" data-act="rmphoto" data-id="${esc(pid)}">×</button></figure>`).join('')
    + pending.filter((p) => p.kind === kind).map((p) => `<figure><img src="${p.url}" alt=""><button class="del" data-act="rmpending" data-id="${esc(p.id)}">×</button></figure>`).join('');
  const addBtn = (kind) => `<button type="button" class="add-photo" data-act="addphoto" data-kind="${kind}">${ICONS.photo}<span>${esc(t('form.photoAdd'))}</span></button>`;
  return `
  <form id="itemForm" autocomplete="off">
    ${FIELD_GROUPS.map((g) => `<details class="form-sec" ${g.open ? 'open' : ''}>
      <summary><span>${esc(t(g.titleKey))}</span></summary>
      <div class="form-body">${fieldsHTML(fieldsOf(g.id), it)}</div>
    </details>`).join('')}
    ${attrsSection(it)}
    <details class="form-sec" ${fs.newPhotos.length || kept.length ? 'open' : ''}>
      <summary><span>${esc(t('detail.photos'))}</span><span class="cnt">${kept.length + pending.filter((p) => p.kind === 'item').length}</span></summary>
      <div class="form-body">
        <div class="photo-grid">${photoTiles(kept, 'item')}${addBtn('item')}</div>
        <div class="hint" style="margin-top:8px">${esc(t('form.photoHint'))}</div>
      </div>
    </details>
    <details class="form-sec" ${fs.newPhotos.length || keptInst.length ? 'open' : ''}>
      <summary><span>${esc(t('detail.install'))}</span><span class="cnt">${keptInst.length + pending.filter((p) => p.kind === 'install').length}</span></summary>
      <div class="form-body">
        <div class="photo-grid">${photoTiles(keptInst, 'install')}${addBtn('install')}</div>
        <div class="hint" style="margin-top:8px">${esc(t('form.installHint'))}</div>
      </div>
    </details>
    <datalist id="catList">${catOptions().map((c) => `<option value="${esc(c)}"></option>`).join('')}</datalist>
    <datalist id="stationList">${stationOptions().map((x) => `<option value="${esc(x)}"></option>`).join('')}</datalist>
    <input type="file" id="photoInputItem" data-kind="item" accept="image/*" multiple hidden>
    <input type="file" id="photoInputInstall" data-kind="install" accept="image/*" multiple hidden>
    <div class="sticky-actions">
      <button type="submit" class="btn">${esc(t('common.save'))}</button>
      <button type="button" class="btn ghost" data-act="back" style="flex:0 0 auto;min-width:110px">${esc(t('common.cancel'))}</button>
    </div>
  </form>`;
}

function collectForm() {
  const f = $('#itemForm');
  const out = {};
  FIELD_DEFS.forEach((fd) => {
    const el = f.elements[fd.key];
    out[fd.key] = el ? String(el.value).trim() : '';
  });
  const attrs = {};
  f.querySelectorAll('[name^="attr__"]').forEach((el) => {
    const k = el.getAttribute('name').slice(6);
    const v = String(el.value).trim();
    if (k && v) attrs[k] = v;
  });
  out.attrs = attrs;
  return out;
}

async function compressImage(file) {
  try {
  const bmp = await createImageBitmap(file);
  const max = 1400;
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * scale), h = Math.round(bmp.height * scale);
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  cv.getContext('2d').drawImage(bmp, 0, 0, w, h);
  const blob = await new Promise((res) => cv.toBlob(res, 'image/jpeg', 0.82));
  return blob || file;
  } catch (e) { return file; }
}

function syncFormToState() {
  if (!formState) return;
  try { Object.assign(formState.item, collectForm()); } catch (e) {}
}

async function saveItem() {
  const f = $('#itemForm');
  const data = collectForm();
  let bad = false;
  const setErr = (name, msg) => {
    const field = $(`.field[data-f="${name}"]`, f);
    if (!field) return;
    field.classList.add('invalid');
    const e = $('.err', field);
    if (e && msg) e.textContent = msg;
    bad = true;
  };
  $$('.field.invalid', f).forEach((el) => el.classList.remove('invalid'));
  if (!data.code) setErr('code', t('form.errCode'));
  if (!data.name) setErr('name', t('form.errName'));
  if (data.code) {
    const nc = normalize(data.code);
    const dup = Array.from(ITEMS.values()).find((i) => i.id !== formState.id && !i.deleted && normalize(i.code) === nc);
    if (dup) setErr('code', t('form.errDup'));
  }
  if (bad) { toast(t('form.fix')); return; }

  const fs = formState;
  const base = ITEMS.get(fs.id) || {};
  const now = new Date().toISOString();
  const item = Object.assign({}, base, data, {
    id: fs.id,
    photoIds: (base.photoIds || []).filter((p) => !fs.removed.includes(p)),
    installPhotoIds: (base.installPhotoIds || []).filter((p) => !fs.removed.includes(p)),
    createdAt: base.createdAt || now,
    updatedAt: now,
    deleted: base.deleted || 0,
    deletedAt: base.deletedAt || null
  });
  for (const pid of fs.removed) { await DB.delRec('photos', pid); urlCache.delete(pid); }
  for (const p of fs.newPhotos) {
    const pid = uid();
    await DB.putRec('photos', { id: pid, itemId: fs.id, kind: p.kind, mime: p.blob.type || 'image/jpeg', blob: p.blob, createdAt: now });
    if (p.kind === 'install') item.installPhotoIds.push(pid); else item.photoIds.push(pid);
  }
  await DB.putRec('items', item);
  await DB.setMeta('schemaVersion', DB.DB_VERSION);
  formState = null;
  await reload();
  toast(t('form.saved'));
  go('item/' + item.id);
}

/* ---------- categories ---------- */
function viewCategories() {
  const items = alive();
  const counts = new Map();
  items.forEach((i) => { if (i.category) counts.set(i.category, (counts.get(i.category) || 0) + 1); });
  const names = catOptions();
  const rows = names.map((n) => {
    const subs = Array.from(new Set(items.filter((i) => i.category === n && i.subcategory).map((i) => i.subcategory)));
    return `<div class="row" data-act="gocat" data-cat="${esc(n)}">
      <div class="thumb">${esc(n.slice(0, 2))}</div>
      <div class="row-main"><div class="row-t">${esc(n)}</div><div class="row-s">${esc(t('cat.items', { n: counts.get(n) || 0 }))}${subs.length ? ' · ' + esc(subs.slice(0, 3).join('، ')) : ''}</div></div>
      <div class="row-end">${ICONS.chev}</div>
    </div>`;
  }).join('');
  return `
    <div class="notice info">${esc(t('cat.title'))} · ${names.length}</div>
    <div class="list">${rows || `<div class="empty"><div class="big">${esc(t('cat.empty'))}</div></div>`}</div>
    <div style="margin-top:14px"><button class="btn ghost" data-act="addcat">${esc(t('cat.add'))}</button></div>`;
}

/* ---------- settings ---------- */
function viewSettings() {
  const items = Array.from(ITEMS.values());
  const photos = items.reduce((n, i) => n + (i.photoIds || []).length + (i.installPhotoIds || []).length, 0);
  return `
    <div class="notice info">${esc(t('set.dataNote'))}</div>
    <div class="card pad" style="margin-bottom:14px">
      <div class="kv"><div class="kv-k">${esc(t('dash.total'))}</div><div class="kv-v mono">${items.filter((i) => !i.deleted).length}</div></div>
      <div class="kv"><div class="kv-k">${esc(t('set.storage'))}</div><div class="kv-v mono" id="storageVal">…</div></div>
      <div class="kv"><div class="kv-k">${esc(t('set.schema'))}</div><div class="kv-v mono">v${DB.DB_VERSION}</div></div>
      <div class="kv"><div class="kv-k">${esc(t('common.items'))} · ${esc(t('detail.photos'))}</div><div class="kv-v mono">${esc(t('set.counts', { items: items.length, photos, cats: catOptions().length }))}</div></div>
    </div>
    <div class="sec-title"><span>${esc(t('set.diag'))}</span></div>
    <div class="card pad">
      <div class="kv"><div class="kv-k">${esc(t('set.diagStore'))}</div><div class="kv-v mono">${esc(t('set.backend.' + DB.storageInfo().backend))}</div></div>
      <div class="kv"><div class="kv-k">${esc(t('set.diagErr'))}</div><div class="kv-v mono" style="font-size:11.5px;word-break:break-word;text-align:left;direction:ltr">${esc(DB.storageInfo().error || LAST_JS_ERR || t('set.diagNone'))}</div></div>
      <div class="hint" style="margin-top:6px">${esc(t('set.diagHint'))}</div>
    </div>
    <div class="sec-title"><span>${esc(t('set.lang'))}</span></div>
    <div style="display:flex;gap:10px;margin-bottom:6px">
      <button class="btn ${getLang() === 'ar' ? '' : 'ghost'}" data-act="setlang" data-v="ar">العربية</button>
      <button class="btn ${getLang() === 'en' ? '' : 'ghost'}" data-act="setlang" data-v="en">English</button>
    </div>
    <div class="sec-title"><span>${esc(t('pdf.view.title'))}</span></div>
    <div class="card pad" style="margin-bottom:14px">
      <div style="display:flex;align-items:center;gap:8px"><span style="width:18px;height:18px;display:inline-flex;color:var(--navy-2)">${ICONS.excel}</span><b style="font-size:14px">${esc(t('pdf.view.title'))}</b></div>
      <div class="hint" style="margin:6px 0 10px">${esc(t('pdf.view.sub'))}</div>
      <button class="btn block" data-act="go" data-to="export">${esc(t('pdf.run'))}</button>
    </div>
    <div class="sec-title"><span>${esc(t('set.photos'))}</span></div>
    <div class="card pad">
      <div class="kv"><div class="kv-k">${esc(t('set.photosCount'))}</div><div class="kv-v mono" id="photoStat">…</div></div>
      <button class="btn block" data-act="export-photos" id="photosBtn">${esc(t('set.photosBtn'))}</button>
      <div class="hint" style="margin:6px 0 0">${esc(t('set.photosHint'))}</div>
    </div>
    <div class="sec-title"><span>${esc(t('set.data'))}</span></div>
    <div class="card pad">
      <button class="btn ghost block" data-act="export">${esc(t('set.export'))}</button>
      <div class="hint" style="margin:6px 0 14px">${esc(t('set.exportHint'))}</div>
      <button class="btn ghost block" data-act="import">${esc(t('set.import'))}</button>
      <div class="hint" style="margin:6px 0 0">${esc(t('set.importHint'))}</div>
      <input type="file" id="importInput" accept="application/json,.json" hidden>
    </div>
    <div class="sec-title"><span>${esc(t('x.section'))}</span></div>
    <div class="card pad" style="margin-bottom:14px">
      <div style="display:flex;align-items:center;gap:8px"><span style="width:18px;height:18px;display:inline-flex;color:var(--navy-2)">${ICONS.excel}</span><b style="font-size:14px">${esc(t('flatx.title'))}</b></div>
      <div class="hint" style="margin:6px 0 10px">${esc(t('flatx.hint'))}</div>
      <button class="btn block" data-act="flat-import">${esc(t('flatx.btn'))}</button>
      <input type="file" id="flatExcelInput" accept=".xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv" hidden>
    </div>
    <div class="card pad">
      <button class="btn block" data-act="excel-import">${esc(t('x.import'))}</button>
      <div class="hint" style="margin:6px 0 14px">${esc(t('x.importHint'))}</div>
      <button class="btn ghost block" data-act="excel-template">${esc(t('x.template'))}</button>
      <div class="hint" style="margin:6px 0 14px">${esc(t('x.templateHint'))}</div>
      <button class="btn ghost block" data-act="excel-export">${esc(t('x.export'))}</button>
      <div class="hint" style="margin:6px 0 0">${esc(t('x.exportHint'))}</div>
      <input type="file" id="excelInput" accept=".xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv" hidden>
    </div>
    <div class="sec-title"><span>${esc(t('common.install'))}</span></div>
    <div class="card pad">
      <button class="btn ghost block" data-act="install">${esc(t('app.title'))} — ${esc(t('common.install'))}</button>
      <div class="hint" style="margin-top:6px">iPhone: Safari ← مشاركة ← إضافة إلى الشاشة الرئيسية · Android: Chrome ← ⋮ ← تثبيت التطبيق</div>
    </div>
    <div class="sec-title"><span>${esc(t('set.danger'))}</span></div>
    <div class="card pad">
      <button class="btn danger block" data-act="wipe">${esc(t('set.wipe'))}</button>
      <div class="hint" style="margin-top:6px">${esc(t('set.wipeBody'))}</div>
    </div>
    <div class="notice" style="margin-top:14px">${esc(t('set.next'))}</div>`;
}

async function fillStorage() {
  const el = $('#storageVal');
  if (!el) return;
  try {
    const est = await navigator.storage.estimate();
    el.textContent = (est.usage / 1048576).toFixed(1) + ' MB';
  } catch (e) { el.textContent = '—'; }
}

/* ---------- photos out ---------- */
async function fillPhotoStats() {
  const val = $('#photoStat');
  const btn = $('#photosBtn');
  if (!val && !btn) return;
  try {
    const s = await Photos.photoSummary();
    if (val) val.textContent = s.count ? t('set.photosSize', { n: s.count, size: s.sizeText }) : t('set.photosNone');
    if (btn) {
      btn.disabled = !s.count;
      btn.textContent = s.count ? t('set.photosBtnN', { n: s.count, size: s.sizeText }) : t('set.photosBtn');
    }
  } catch (e) {
    if (val) val.textContent = '—';
  }
}

async function exportPhotos() {
  const btn = $('#photosBtn');
  const label = btn ? btn.textContent : '';
  if (btn) { btn.disabled = true; btn.textContent = t('set.photosWorking'); }
  try {
    const res = await Photos.exportPhotosZip();
    if (!res.count) { toast(t('set.photosNone')); return; }
    Photos.downloadBlob(res.blob, res.filename);
    toast(t('set.photosDone', { n: res.count, size: (res.blob.size / 1048576).toFixed(1) + ' MB' }));
  } catch (e) {
    console.error('export-photos', e);
    toast(t('set.photosErr'));
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = label; }
  }
}

/* ---------- backup ---------- */
function blobToDataURL(blob) {
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(blob); });
}
async function exportBackup() {
  try {
  const data = await DB.exportAll();
  const photos = [];
  for (const p of data.photos) {
    if (!p || !p.blob) continue;
    photos.push({ id: p.id, itemId: p.itemId, modelId: p.modelId || null, kind: p.kind, mime: p.mime, createdAt: p.createdAt, data: await blobToDataURL(p.blob) });
  }
  const payload = {
    app: 'factory-item-catalog', format: 1, schemaVersion: DB.DB_VERSION,
    exportedAt: new Date().toISOString(),
    items: data.items, categories: data.categories, photos,
    models: data.models || [], bom: data.bom || []
  };
  const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'FIC-backup-' + new Date().toISOString().slice(0, 10) + '.json';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  toast(t('set.exported'));
  } catch (e) {
    console.error('export-backup', e);
    toast(t('set.exportErr'));
  }
}
async function importBackup(file) {
  const text = await file.text();
  let data;
  try { data = JSON.parse(text); } catch (e) { toast(t('set.importErr')); return; }
  if (!data || data.app !== 'factory-item-catalog' || !Array.isArray(data.items)) { toast(t('set.importErr')); return; }
  showModal({
    title: t('set.replaceTitle'), body: t('set.replaceBody'),
    actions: [
      { label: t('common.cancel'), cls: 'ghost' },
      { label: t('common.confirm'), cls: 'danger', onClick: async () => {
        const photos = [];
        for (const p of (data.photos || [])) {
          const blob = await (await fetch(p.data)).blob();
          photos.push({ id: p.id, itemId: p.itemId || null, modelId: p.modelId || null, kind: p.kind || 'item', mime: p.mime || blob.type, blob, createdAt: p.createdAt || new Date().toISOString() });
        }
        await DB.replaceAll({ items: data.items, categories: data.categories || [], photos, models: data.models || [], bom: data.bom || [], meta: [{ k: 'seeded', v: 1 }, { k: 'schemaVersion', v: DB.DB_VERSION }] });
        urlCache.clear(); BOM.clear();
        await reload();
        toast(t('set.imported'));
        go('dashboard');
      } }
    ]
  });
}

/* ---------- modal ---------- */
function showModal({ title, body, actions = [], input = null }) {
  modalRoot.innerHTML = `
    <div class="modal-back">
      <div class="modal" role="dialog" aria-modal="true">
        <h3>${esc(title)}</h3>
        ${body ? `<p>${esc(body)}</p>` : ''}
        ${input ? `<div class="field"><label>${esc(input.label)}</label><input id="modalInput" value="${esc(input.value || '')}" placeholder="${esc(input.ph || '')}" autocomplete="off"></div>` : ''}
        <div class="modal-actions">
          ${actions.map((a, i) => `<button class="btn ${a.cls || ''}" data-modal-i="${i}">${esc(a.label)}</button>`).join('')}
        </div>
      </div>
    </div>`;
  const close = () => { modalRoot.innerHTML = ''; };
  $$('[data-modal-i]', modalRoot).forEach((btn) => {
    btn.addEventListener('click', async () => {
      const a = actions[Number(btn.getAttribute('data-modal-i'))];
      const val = input ? ($('#modalInput') || {}).value : null;
      close();
      if (a && a.onClick) await a.onClick(val);
    });
  });
  if (input) setTimeout(() => { const el = $('#modalInput'); if (el) el.focus(); }, 60);
}

/* ---------- boot failure, storage fallback ---------- */
let LAST_JS_ERR = '';
const STEP_LABEL = { lang: 'boot.step.lang', db: 'boot.step.db', seed: 'boot.step.seed', load: 'boot.step.load', render: 'boot.step.render', sw: 'boot.step.sw' };

function describeErr(err, step) {
  let name = '', msg = '';
  if (err && typeof err === 'object') { name = err.name || ''; msg = err.message || ''; }
  else if (err != null) { msg = String(err); }
  const detail = [name, msg].filter(Boolean).join(': ') || t('boot.errUnknown');
  const where = step && STEP_LABEL[step] ? ' · ' + t('boot.errWhere') + ': ' + t(STEP_LABEL[step]) : '';
  return detail + where;
}

function bootFail(err, step) {
  try { console.error('FIC boot failed at', step, err); } catch (e) {}
  appEl.innerHTML = `<div class="boot" style="padding:24px;text-align:center">
      <div class="boot-logo">!</div>
      <div class="boot-txt" style="max-width:330px;line-height:1.75;color:var(--navy)">${esc(t('boot.errTitle'))}</div>
      <div style="max-width:330px;margin-top:8px;font-size:12.5px;color:#4A5B72;line-height:1.6;word-break:break-word;direction:ltr;text-align:center">${esc(describeErr(err, step))}</div>
      <div style="display:flex;gap:10px;margin-top:18px;width:100%;max-width:330px">
        <button class="btn" id="ficRetry">${esc(t('boot.retry'))}</button>
        <button class="btn ghost" id="ficRepair">${esc(t('boot.repair'))}</button>
      </div>
      <div class="hint" style="max-width:330px;margin-top:10px">${esc(t('boot.repairHint'))}</div>
    </div>`;
  const r = document.getElementById('ficRetry');
  if (r) r.onclick = () => location.reload();
  const f = document.getElementById('ficRepair');
  if (f) f.onclick = () => { if (window.__ficRepair) window.__ficRepair(); };
}

async function repairAndReload() {
  try { if ('serviceWorker' in navigator) { const rs = await navigator.serviceWorker.getRegistrations(); for (const r of rs) await r.unregister(); } } catch (e) {}
  try { if (window.caches) { const ks = await caches.keys(); for (const k of ks) await caches.delete(k); } } catch (e) {}
  location.replace(location.pathname + '?r=' + Date.now());
}

function showStorageBanner(info) {
  const el = document.createElement('div');
  el.className = 'notice';
  el.style.cssText = 'background:#FFF4E5;color:#7A4B00;border:1px solid #F0D6A8;border-radius:10px;margin:0 0 10px;font-size:12px;line-height:1.6';
  el.textContent = info.backend === 'local' ? t('boot.fallbackLocal') : t('boot.fallbackMem');
  document.body.insertBefore(el, document.body.firstChild);
}

window.addEventListener('error', (e) => { try { LAST_JS_ERR = describeErr(e.error || e.message, ''); } catch (x) {} });
window.addEventListener('unhandledrejection', (e) => { try { LAST_JS_ERR = describeErr(e.reason, ''); } catch (x) {} });

/* ---------- routing ---------- */
function go(path) {
  const h = '#/' + path;
  if (location.hash === h) { route(); } else { location.hash = h; }
}
async function route() {
  const raw = location.hash.replace(/^#\/?/, '');
  const parts = raw.split('/');
  const seg = parts[0] || 'dashboard';
  if (seg === 'item') { state.view = 'item'; state.id = decodeURIComponent(parts[1] || ''); }
  else if (seg === 'edit') { state.view = 'edit'; state.id = decodeURIComponent(parts[1] || ''); formState = null; }
  else if (seg === 'new') { state.view = 'new'; formState = null; }
  else if (seg === 'items') { state.view = 'items'; }
  else if (seg === 'categories') { state.view = 'categories'; }
  else if (seg === 'products' || seg === 'buses') { state.view = 'products'; }
  else if (seg === 'import') { state.view = 'import'; }
  else if (seg === 'flat') { state.view = 'flat'; }
  else if (seg === 'product' || seg === 'bus') { state.view = 'product'; state.productId = decodeURIComponent(parts[1] || ''); }
  else if (seg === 'settings') { state.view = 'settings'; }
  else if (seg === 'export' || seg === 'pdf') { state.view = 'export'; }
  else { state.view = 'dashboard'; }
  if (state.view === 'products') { await loadAllBom(); }
  if (state.view === 'product' && state.productId) { await loadBom(state.productId); }
  render();
  if (state.view === 'settings') { fillStorage(); fillPhotoStats(); }
  if (state.view === 'item') fillUsedIn(state.id);
  window.scrollTo(0, 0);
}

/* ---------- products & BOM ---------- */
async function loadBom(modelId) {
  const lines = await DB.getBomByModel(modelId);
  BOM.set(modelId, lines);
  return lines;
}
const bomLines = (modelId) => BOM.get(modelId) || [];
async function loadAllBom() {
  const all = await DB.getAllBom();
  BOM.clear();
  for (const l of all) {
    const arr = BOM.get(l.modelId) || [];
    arr.push(l);
    BOM.set(l.modelId, arr);
  }
}
function childLines(modelId, parentId) {
  return bomLines(modelId)
    .filter((l) => (l.parentId || null) === (parentId || null))
    .sort((a, b) => (a.sort || 0) - (b.sort || 0) || String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
}
function bomStats(modelId) {
  const lines = bomLines(modelId);
  const items = lines.filter((l) => l.kind === 'item');
  const qty = items.reduce((n, l) => n + (Number(l.qty) || 0), 0);
  return { lines: lines.length, items: items.length, groups: lines.length - items.length, qty };
}
function nextSort(modelId, parentId) {
  const kids = childLines(modelId, parentId);
  return kids.length ? Math.max(...kids.map((k) => k.sort || 0)) + 1 : 1;
}

function productRow(m) {
  const st = bomStats(m.id);
  const own = (m.photoIds || [])[0];
  return `<div class="row" data-act="goproduct" data-id="${esc(m.id)}">
      ${own ? `<div class="thumb" data-photo="${esc(own)}"></div>` : `<div class="thumb" style="background:#E4EBF5;color:var(--navy)">${ICONS.product}</div>`}
      <div class="row-main">
        <div class="row-t">${esc(m.name || m.code || '—')}</div>
        <div class="row-s mono">${esc(m.code || '—')} · ${esc(t('products.itemsCount', { n: st.items }))} · ${esc(t('products.linesCount', { n: st.lines }))}</div>
      </div>
      <div class="row-end">${ICONS.chev}</div>
    </div>`;
}

function itemProductCount(itemId) {
  let n = 0;
  BOM.forEach((lines) => { if (lines.some((l) => l.kind === 'item' && l.itemId === itemId)) n++; });
  return n;
}

function prodItemRow(it) {
  const n = itemProductCount(it.id);
  const tag = n ? `<span class="tag st">${esc(t('products.inN', { n }))}</span>` : `<span class="tag off">${esc(t('products.notInAny'))}</span>`;
  return `<div class="row" data-act="open" data-id="${esc(it.id)}">
      <div class="thumb">${esc(itemLabel(it).slice(0, 2))}</div>
      <div class="row-main"><div class="row-t">${esc(itemLabel(it))}</div>
        <div class="row-s mono">${esc(it.code || '—')}${it.station ? ' · ' + esc(it.station) : ''}</div></div>
      <div class="row-end">${tag}${ICONS.chev}</div>
    </div>`;
}

function prodListHTML() {
  const q = normalize(state.pq);
  const toks = q.split(' ').filter(Boolean);
  const models = Array.from(MODELS.values()).sort((a, b) => String(a.name || a.code || '').localeCompare(String(b.name || b.code || ''), 'ar'));
  const shown = q ? models.filter((m) => { const k = normalize([m.code, m.name, m.customer, m.notes].join(' ')); return toks.every((tk) => k.includes(tk)); }) : models;
  const items = q ? alive().filter((it) => { const k = searchKey(it); return toks.every((tk) => k.includes(tk)); }).slice(0, 15) : [];
  let html = '';
  if (shown.length) html += `<div class="list">${shown.map(productRow).join('')}</div>`;
  if (q) {
    html += `<div class="sec-title"><span>${esc(t('products.itemsRef'))}</span></div>`;
    html += items.length ? `<div class="list">${items.map(prodItemRow).join('')}</div>`
      : `<div class="hint" style="padding:0 4px">${esc(t('products.itemsRefNone'))}</div>`;
    if (!shown.length && !items.length) html += `<div class="hint" style="margin-top:10px;padding:0 4px">${esc(t('products.itemsRefHint'))}</div>`;
  } else if (!models.length) {
    html = `<div class="empty"><div class="big">${esc(t('products.empty'))}</div><div class="sub">${esc(t('products.emptySub'))}</div>
      <div style="margin-top:16px"><button class="btn" data-act="addproduct" style="max-width:240px;margin:0 auto">${ICONS.plus}<span>${esc(t('products.add'))}</span></button></div></div>`;
  }
  return html;
}

function viewProducts() {
  return `
  <div class="searchbar">
    <div class="search">${ICONS.search}<input id="prodSearch" type="search" inputmode="search" autocomplete="off" placeholder="${esc(t('products.search'))}" value="${esc(state.pq)}" data-act="psearch"><button class="clear" data-act="clearProdSearch" aria-label="clear">×</button></div>
  </div>
    <div class="card pad" style="margin-bottom:14px">
      <div style="display:flex;align-items:center;gap:8px"><span style="width:18px;height:18px;display:inline-flex;color:var(--navy-2)">${ICONS.excel}</span><b style="font-size:14px">${esc(t('flatx.title'))}</b></div>
      <div class="hint" style="margin:6px 0 10px">${esc(t('flatx.hint'))}</div>
      <button class="btn block" data-act="flat-import">${esc(t('flatx.btn'))}</button>
      <input type="file" id="flatExcelInput" accept=".xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv" hidden>
    </div>
  <div class="card pad" style="margin-bottom:12px">
    <div style="display:flex;align-items:center;gap:8px"><span style="width:18px;height:18px;display:inline-flex;color:var(--navy-2)">${ICONS.excel}</span><b style="font-size:14px">${esc(t('bulkx.title'))}</b></div>
    <div class="hint" style="margin:6px 0 10px">${esc(t('bulkx.hint'))}</div>
    <button class="btn block" data-act="bulkimport">${esc(t('bulkx.btn'))}</button>
    <input type="file" id="bulkExcelInput" accept=".xlsx,.xls,.csv" hidden>
  </div>
  <div id="prodArea">${prodListHTML()}</div>
  <div style="margin-top:14px"><button class="btn ghost" data-act="addproduct">${esc(t('products.add'))}</button></div>`;
}

function bomRowHTML(modelId, line, depth) {
  const pad = 10 + depth * 16;
  if (line.kind === 'group') {
    const kids = childLines(modelId, line.id);
    const open = !state.collapsed.has(line.id);
    return `<div class="bom-row group" data-act="toggle" data-id="${esc(line.id)}" style="padding-inline-start:${pad}px">
        <span class="tw">${open ? ICONS.chevDown : ICONS.chev}</span>
        <div class="bom-main">
          <div class="bom-t">${esc(line.label || '—')}</div>
          <div class="bom-s">${esc(t('products.linesCount', { n: kids.length }))}</div>
        </div>
        <div class="bom-act">
          <button class="icon-sq" data-act="addline" data-parent="${esc(line.id)}" title="${esc(t('bom.addItem'))}">${ICONS.plus}</button>
          <button class="icon-sq" data-act="addgroup" data-parent="${esc(line.id)}" title="${esc(t('bom.addGroup'))}">${ICONS.cats}</button>
          <button class="icon-sq" data-act="editline" data-id="${esc(line.id)}">${ICONS.pencil}</button>
        </div>
      </div>` + (open ? kids.map((k) => bomRowHTML(modelId, k, depth + 1)).join('') : '');
  }
  const it = ITEMS.get(line.itemId);
  const gone = !it || it.deleted;
  const name = itemLabel(it);
  const code = it ? it.code : '';
  const station = line.station || (it ? it.station : '');
  const first = it && it.photoIds && it.photoIds[0];
  const thumb = first ? `<div class="thumb sm" data-photo="${esc(first)}"></div>` : `<div class="thumb sm">${esc(name.slice(0, 2))}</div>`;
  const kids = childLines(modelId, line.id);
  const open = !state.collapsed.has(line.id);
  return `<div class="bom-row item" data-act="open" data-id="${esc(it ? it.id : '')}" style="padding-inline-start:${pad}px">
      ${kids.length ? `<span class="tw" data-act="toggle" data-id="${esc(line.id)}">${open ? ICONS.chevDown : ICONS.chev}</span>` : '<span class="tw"></span>'}
      ${thumb}
      <div class="bom-main">
        <div class="bom-t">${esc(name)}${gone ? ` <span class="tag off">${esc(t('bom.deletedItem'))}</span>` : ''}</div>
        <div class="bom-s mono">${esc(code || '—')}${station ? ' · ' + esc(station) : ''}${kids.length ? ' · ' + esc(t('products.linesCount', { n: kids.length })) : ''}</div>
      </div>
      <span class="qty">${esc(String(line.qty))} ${esc(line.uom || '')}</span>
      <button class="icon-sq" data-act="addline" data-parent="${esc(line.id)}" title="${esc(t('bom.addItem'))}">${ICONS.plus}</button>
      <button class="icon-sq" data-act="editline" data-id="${esc(line.id)}">${ICONS.pencil}</button>
    </div>` + (kids.length && open ? kids.map((k) => bomRowHTML(modelId, k, depth + 1)).join('') : '');
}

function viewProduct(modelId) {
  const m = MODELS.get(modelId);
  if (!m) return `<div class="empty"><div class="big">${esc(t('products.empty'))}</div></div>`;
  const st = bomStats(modelId);
  const uniq = new Set(bomLines(modelId).filter((l) => l.kind === 'item' && l.itemId).map((l) => l.itemId)).size;
  const roots = childLines(modelId, null);
  const tree = roots.length ? roots.map((l) => bomRowHTML(modelId, l, 0)).join('')
    : `<div class="empty"><div class="big">${esc(t('bom.empty'))}</div><div class="sub">${esc(t('bom.emptySub'))}</div></div>`;
  const mphotos = (m.photoIds || []).map((p) => `<figure><div data-photo="${esc(p)}" style="width:100%;height:100%"></div><button class="del" data-act="delmodelphoto" data-id="${esc(p)}">×</button></figure>`).join('');
  const addModelPhoto = `<button type="button" class="add-photo" data-act="addmodelphoto">${ICONS.photo}<span>${esc(t('products.photoAdd'))}</span></button>`;
  const attrs = m.attrs && typeof m.attrs === 'object' ? Object.entries(m.attrs) : [];
  const attrRows = attrs.map(([k, v]) => `<div class="kv"><div class="kv-k">${esc(k)}</div><div class="kv-v">${esc(String(v == null ? '' : v))}<button class="mini-del" data-act="delmodelattr" data-k="${esc(k)}" title="${esc(t('common.delete'))}">×</button></div></div>`).join('');
  return `
  <div class="card pad" style="margin-bottom:12px">
    ${kvE(t('products.code'), m.code)}
    ${kvE(t('products.name'), m.name)}
    ${kvE(t('products.customer'), m.customer)}
    ${kvE(t('products.notes'), m.notes)}
    <div class="kv"><div class="kv-k">${esc(t('bom.totalQty'))}</div><div class="kv-v mono">${st.qty}</div></div>
    <div class="kv"><div class="kv-k">${esc(t('products.itemsCount', { n: st.items }))}</div><div class="kv-v mono">${esc(t('products.unique', { n: uniq }))} · ${esc(t('products.linesCount', { n: st.lines }))} · ${esc(t('products.groupsCount', { n: st.groups }))}</div></div>
    <div class="kv"><div class="kv-k">${esc(t('products.updated'))}</div><div class="kv-v">${esc(fmtDate(m.updatedAt))}</div></div>
  </div>
  <div class="sec-title"><span>${esc(t('products.photos'))}</span></div>
  <div class="photo-grid">${mphotos}${addModelPhoto}</div>
  <div class="hint" style="margin:6px 0 12px">${esc(t('products.photoHint'))}</div>
  <div class="sec-title"><span>${esc(t('products.attrs'))}</span></div>
  <div class="card pad">
    ${attrRows || `<div class="hint" style="margin:0 0 4px">${esc(t('products.attrsNone'))}</div>`}
    <div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap">
      <input id="modelAttrName" class="chip" style="flex:1;min-width:100px;padding:10px 12px;font-size:13px" placeholder="${esc(t('products.attrName'))}" autocomplete="off">
      <input id="modelAttrVal" class="chip" style="flex:1;min-width:100px;padding:10px 12px;font-size:13px" placeholder="${esc(t('products.attrValue'))}" autocomplete="off">
      <button class="btn" data-act="addmodelattr">${esc(t('products.attrAdd'))}</button>
    </div>
  </div>
  <input type="file" id="modelPhotoInput" accept="image/*" hidden>
  <div class="sec-title"><span>${esc(t('bom.title'))}</span></div>
  <div class="list">${tree}</div>
  <div style="display:flex;gap:10px;margin-top:12px;flex-wrap:wrap">
    <button class="btn" data-act="addline">${ICONS.plus}<span>${esc(t('bom.addItem'))}</span></button>
    <button class="btn ghost" data-act="addgroup">${esc(t('bom.addGroup'))}</button>
  </div>
  <div class="card pad" style="margin-top:12px">
    <div style="display:flex;align-items:center;gap:8px;margin-bottom:6px"><span style="width:18px;height:18px;display:inline-flex;color:var(--navy-2)">${ICONS.excel}</span><b style="font-size:14px">${esc(t('bom.importBom'))}</b></div>
    <div class="hint" style="margin-bottom:10px">${esc(t('bom.importBomHint'))}</div>
    <button class="btn ghost block" data-act="bomimport">${esc(t('bom.importBom'))}</button>
    <input type="file" id="bomExcelInput" accept=".xlsx,.xls,.csv" hidden>
  </div>
  <div class="sep"></div>
  <div style="display:flex;gap:10px;flex-wrap:wrap">
    <button class="btn ghost" data-act="exportbom" data-id="${esc(m.id)}">${esc(t('x.exportBom'))}</button>
    <button class="btn ghost" data-act="editproduct" data-id="${esc(m.id)}">${esc(t('common.edit'))}</button>
    <button class="btn danger" data-act="delproduct" data-id="${esc(m.id)}">${esc(t('common.delete'))}</button>
  </div>`;
}

async function deleteLineTree(modelId, lineId) {
  const lines = bomLines(modelId);
  const ids = new Set([lineId]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const l of lines) {
      if (l.parentId && ids.has(l.parentId) && !ids.has(l.id)) { ids.add(l.id); grew = true; }
    }
  }
  for (const id of ids) await DB.delRec('bom', id);
  await loadBom(modelId);
}

function openProductSheet(opts) {
  const model = opts && opts.model ? opts.model : null;
  const m = model || { id: uid(), code: '', name: '', customer: '', notes: '' };
  const close = () => { modalRoot.innerHTML = ''; };
  modalRoot.innerHTML = `<div class="modal-back"><div class="modal sheet">
    <h3>${esc(model ? t('products.edit') : t('products.add'))}</h3>
    <div class="field"><label>${esc(t('products.code'))}</label><input id="mCode" value="${esc(m.code || '')}" placeholder="GB-1200" autocomplete="off"></div>
    <div class="field"><label>${esc(t('products.name'))} <span class="en">${esc(t('common.optional'))}</span></label><input id="mName" value="${esc(m.name || '')}" placeholder="أتوبيس GB 1200" autocomplete="off"></div>
    <div class="field"><label>${esc(t('products.customer'))} <span class="en">${esc(t('common.optional'))}</span></label><input id="mCust" value="${esc(m.customer || '')}" autocomplete="off"></div>
    <div class="field"><label>${esc(t('products.notes'))} <span class="en">${esc(t('common.optional'))}</span></label><textarea id="mNotes">${esc(m.notes || '')}</textarea></div>
    <div class="hint">${esc(t('empty.note'))}</div>
    <div class="modal-actions" style="margin-top:14px">
      <button class="btn ghost" data-sheet="cancel">${esc(t('common.cancel'))}</button>
      <button class="btn" data-sheet="save">${esc(t('common.save'))}</button>
    </div></div></div>`;
  $('[data-sheet="cancel"]').onclick = close;
  $('[data-sheet="save"]').onclick = async () => {
    const code = $('#mCode').value.trim();
    if (!code) { toast(t('form.fix')); return; }
    const now = new Date().toISOString();
    const rec = Object.assign({}, m, {
      code, name: $('#mName').value.trim(), customer: $('#mCust').value.trim(), notes: $('#mNotes').value.trim(),
      createdAt: m.createdAt || now, updatedAt: now, deleted: 0
    });
    await DB.putRec('models', rec);
    MODELS.set(rec.id, rec);
    close();
    toast(t('form.saved'));
    if (!model) { state.collapsed = new Set(); state.pq = ''; go('product/' + rec.id); } else { await loadAllBom(); render(); }
  };
}

function openLineSheet(opts) {
  const modelId = opts.modelId;
  const parentId = opts.parentId || null;
  const line = opts.line || null;
  const kind = opts.kind || (line ? line.kind : 'item');
  let picked = line && line.kind === 'item' ? ITEMS.get(line.itemId) : null;
  let stage = kind === 'group' ? 'group' : (picked ? 'form' : 'pick');
  const draft = {
    qty: line && line.qty != null ? line.qty : 1,
    uom: line ? (line.uom || '') : (picked ? (picked.uom || '') : ''),
    station: line ? (line.station || '') : (picked ? (picked.station || '') : ''),
    label: line ? (line.label || '') : ''
  };
  const close = () => { modalRoot.innerHTML = ''; };
  const back = () => { close(); render(); };

  function header(title) { return `<h3>${esc(title)}</h3>`; }
  function cancelBtn() { return `<button class="btn ghost" data-sheet="cancel">${esc(t('common.cancel'))}</button>`; }

  function draw() {
    if (stage === 'pick') {
      modalRoot.innerHTML = `<div class="modal-back"><div class="modal sheet">
        ${header(t('bom.pickItem'))}
        <div class="search">${ICONS.search}<input id="pickQ" type="search" placeholder="${esc(t('bom.searchItem'))}" autocomplete="off"><button class="clear" data-sheet="clear">×</button></div>
        <div class="pick-list" id="pickList"></div>
        <div class="modal-actions">${cancelBtn()}</div>
      </div></div>`;
      const drawList = () => {
        const q = normalize(($('#pickQ') || {}).value || '');
        const toks = q.split(' ').filter(Boolean);
        const list = alive().filter((it) => { const k = searchKey(it); return toks.every((tk) => k.includes(tk)); })
          .sort((a, b) => a.code.localeCompare(b.code)).slice(0, 40);
        $('#pickList').innerHTML = list.length ? list.map((it) => `
          <div class="pick-item" data-pick="${esc(it.id)}">
            <div class="thumb sm">${esc(it.name.slice(0, 2))}</div>
            <div class="row-main"><div class="row-t">${esc(it.name)}</div><div class="row-s mono">${esc(it.code)}${it.station ? ' · ' + esc(it.station) : ''}</div></div>
          </div>`).join('') : `<div style="padding:16px;text-align:center;color:var(--ink-3);font-size:13px">${esc(t('items.empty'))}</div>`;
      };
      drawList();
      $('#pickQ').addEventListener('input', drawList);
      $('[data-sheet="clear"]').onclick = () => { $('#pickQ').value = ''; drawList(); };
      $('[data-sheet="cancel"]').onclick = back;
      $('#pickList').addEventListener('click', (e) => {
        const row = e.target.closest('[data-pick]');
        if (!row) return;
        picked = ITEMS.get(row.getAttribute('data-pick'));
        draft.uom = picked.uom || '';
        draft.station = picked.station || '';
        stage = 'form';
        draw();
      });
      return;
    }

    if (stage === 'group') {
      modalRoot.innerHTML = `<div class="modal-back"><div class="modal sheet">
        ${header(line ? t('bom.editLine') : t('bom.addGroup'))}
        <div class="field"><label>${esc(t('bom.groupName'))}</label><input id="gLabel" value="${esc(draft.label)}" placeholder="مجموعة الشاسيه" autocomplete="off"></div>
        <div class="modal-actions">
          ${cancelBtn()}
          <button class="btn" data-sheet="save">${esc(t('common.save'))}</button>
        </div>
        ${line ? `<div style="margin-top:10px"><button class="btn danger block" data-sheet="del">${esc(t('bom.deleteLine'))}</button></div>` : ''}
      </div></div>`;
      $('[data-sheet="cancel"]').onclick = back;
      $('[data-sheet="save"]').onclick = async () => {
        const label = $('#gLabel').value.trim();
        if (!label) { toast(t('form.fix')); return; }
        const now = new Date().toISOString();
        const rec = {
          id: line ? line.id : uid(), modelId, parentId, kind: 'group', itemId: null, label,
          qty: 0, uom: '', station: '',
          sort: line ? (line.sort || 0) : nextSort(modelId, parentId),
          createdAt: line ? line.createdAt : now, updatedAt: now
        };
        await DB.putRec('bom', rec);
        if (parentId) state.collapsed.delete(parentId);
        await loadBom(modelId);
        close(); toast(t('bom.saved')); render();
      };
      const del = $('[data-sheet="del"]');
      if (del) del.onclick = async () => {
        close();
        showModal({ title: t('bom.deleteLine'), body: t('bom.deleteBody'), actions: [
          { label: t('common.cancel'), cls: 'ghost' },
          { label: t('common.delete'), cls: 'danger', onClick: async () => { await deleteLineTree(modelId, line.id); toast(t('toast.deleted')); render(); } }
        ] });
      };
      return;
    }

    // item form
    const it = picked;
    const uoms = Array.from(new Set(alive().map((i) => i.uom).filter(Boolean)));
    const stations = stationOptions();
    modalRoot.innerHTML = `<div class="modal-back"><div class="modal sheet">
      ${header(line ? t('bom.editLine') : t('bom.newLine'))}
      <div class="card pad" style="margin-bottom:12px;box-shadow:none">
        <div class="row-t">${esc(it.name)}</div>
        <div class="row-s mono">${esc(it.code)}${it.station ? ' · ' + esc(it.station) : ''}</div>
      </div>
      <div class="field"><label>${esc(t('bom.qty'))} <span class="en">${esc(t('bom.qtyUnit'))}</span></label><input id="lQty" type="number" inputmode="decimal" min="0" step="any" value="${esc(draft.qty)}"></div>
      <div class="field-row">
        <div class="field"><label>${esc(t('bom.uom'))}</label><input id="lUom" value="${esc(draft.uom)}" list="uomList" autocomplete="off"><datalist id="uomList">${uoms.map((u) => `<option value="${esc(u)}"></option>`).join('')}</datalist></div>
        <div class="field"><label>${esc(t('bom.station'))}</label><input id="lStation" value="${esc(draft.station)}" list="stList" autocomplete="off"><datalist id="stList">${stations.map((x) => `<option value="${esc(x)}"></option>`).join('')}</datalist></div>
      </div>
      <div class="modal-actions">
        ${cancelBtn()}
        <button class="btn" data-sheet="save">${esc(t('common.save'))}</button>
      </div>
      <div style="display:flex;gap:10px;margin-top:10px">
        <button class="btn ghost sm" data-sheet="change">${esc(t('bom.changeItem'))}</button>
        ${line ? `<button class="btn danger sm" data-sheet="del">${esc(t('bom.deleteLine'))}</button>` : ''}
      </div>
    </div></div>`;
    $('[data-sheet="cancel"]').onclick = back;
    $('[data-sheet="change"]').onclick = () => { stage = 'pick'; draw(); };
    $('[data-sheet="save"]').onclick = async () => {
      const qty = Number($('#lQty').value);
      if (!(qty >= 0)) { toast(t('form.fix')); return; }
      const now = new Date().toISOString();
      const rec = {
        id: line ? line.id : uid(), modelId, parentId, kind: 'item', itemId: picked.id,
        label: '', qty, uom: $('#lUom').value.trim(), station: $('#lStation').value.trim(),
        sort: line ? (line.sort || 0) : nextSort(modelId, parentId),
        createdAt: line ? line.createdAt : now, updatedAt: now
      };
      await DB.putRec('bom', rec);
      if (parentId) state.collapsed.delete(parentId);
      await loadBom(modelId);
      close(); toast(t('bom.saved')); render();
    };
    const del = $('[data-sheet="del"]');
    if (del) del.onclick = async () => {
      close();
      showModal({ title: t('bom.deleteLine'), body: t('bom.deleteBody'), actions: [
        { label: t('common.cancel'), cls: 'ghost' },
        { label: t('common.delete'), cls: 'danger', onClick: async () => { await deleteLineTree(modelId, line.id); toast(t('toast.deleted')); render(); } }
      ] });
    };
  }
  draw();
}

async function fillUsedIn(itemId) {
  const el = document.getElementById('usedIn');
  if (!el) return;
  const db = await DB.openDB();
  const lines = await new Promise((res, rej) => {
    const r = db.transaction('bom', 'readonly').objectStore('bom').index('itemId').getAll(itemId);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  const byModel = new Map();
  for (const l of lines) byModel.set(l.modelId, (byModel.get(l.modelId) || 0) + (Number(l.qty) || 0));
  if (!byModel.size) {
    el.innerHTML = `<div style="color:var(--ink-3);font-size:13px">${esc(t('item.usedInNone'))}</div>`;
    return;
  }
  el.innerHTML = Array.from(byModel.entries()).map(([mid, qty]) => {
    const m = MODELS.get(mid);
    if (!m) return '';
    return `<div class="row" data-act="goproduct" data-id="${esc(mid)}">
      <div class="thumb" style="background:#E4EBF5;color:var(--navy)">${ICONS.product}</div>
      <div class="row-main"><div class="row-t">${esc(m.name)}</div><div class="row-s mono">${esc(m.code)}</div></div>
      <div class="row-end"><span class="qty">${esc(t('item.usedInQty', { n: qty }))}</span>${ICONS.chev}</div>
    </div>`;
  }).join('');
}

/* ---------- excel ---------- */
const FIELD_BY_KEY = new Map(FIELD_DEFS.map((f) => [f.key, f]));
const ALIAS = new Map();
FIELD_DEFS.forEach((f) => {
  [f.ar, f.en].concat(f.aliases).forEach((a) => {
    const n = normHeader(a);
    if (n && !ALIAS.has(n)) ALIAS.set(n, f.key);
  });
});
const ALIAS_KEYS = Array.from(ALIAS.keys()).sort((a, b) => b.length - a.length);
let importState = null;
let importResult = null;

function normHeader(v) {
  return normalize(String(v == null ? '' : v).replace(/\u00a0/g, ' '))
    .replace(/^[\s\d]+[).\-:]?\s*/, '')
    .replace(/[^\w\u0600-\u06FF]/g, '');
}
function xlsxReady() { return typeof XLSX !== 'undefined'; }
function todayTag() { return new Date().toISOString().slice(0, 10); }

function matchField(cell) {
  const h = normHeader(cell);
  if (!h) return null;
  if (ALIAS.has(h)) return ALIAS.get(h);
  let bestKey = null, bestLen = 0;
  for (const alias of ALIAS_KEYS) {
    if (alias.length < 3) continue;
    if (h.includes(alias) && alias.length > bestLen) { bestKey = ALIAS.get(alias); bestLen = alias.length; }
  }
  if (bestKey && bestLen >= Math.min(4, Math.max(3, Math.floor(h.length * 0.4)))) return bestKey;
  if (bestKey) return bestKey;
  for (const alias of ALIAS_KEYS) {
    if (alias.length >= 4 && h.length >= 4 && alias.includes(h)) return ALIAS.get(alias);
  }
  return null;
}

function parseStatus(v) {
  const s = normalize(String(v || ''));
  if (!s) return 'active';
  if (/inactive|موقوف|غير مفعل|معطل|متوقف|ايقاف|off/.test(s)) return 'inactive';
  return 'active';
}

function cleanCell(v) {
  if (v == null) return '';
  if (typeof v === 'number') return String(v);
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v).replace(/\u00a0/g, ' ').trim();
}

function findHeader(rows) {
  let best = null;
  const limit = Math.min(rows.length, 15);
  for (let i = 0; i < limit; i++) {
    const row = rows[i] || [];
    const matches = row.filter((c) => matchField(c)).length;
    const filled = row.filter((c) => cleanCell(c) !== '').length;
    if (matches >= 2 && (!best || matches > best.matches)) best = { headerRow: i, matches, filled };
  }
  return best;
}

function buildColumns(rows, headerRow) {
  const header = rows[headerRow] || [];
  const next = rows[headerRow + 1] || [];
  const cols = [];
  const extra = [];
  const used = new Set();
  header.forEach((cell, idx) => {
    const key = matchField(cell);
    if (key && !used.has(key)) { used.add(key); cols.push({ idx, key, label: cleanCell(cell) }); return; }
    if (key && used.has(key)) return;
    const label = cleanCell(cell);
    if (label) extra.push({ idx, label });
  });
  // a second header row below (merged / two-row headers) fills the gaps
  let sub = false;
  const nextFilled = next.filter((c) => cleanCell(c) !== '').length;
  const nextMatches = next.filter((c) => matchField(c)).length;
  if (nextFilled >= 2 && nextMatches >= 2 && nextMatches >= Math.ceil(nextFilled * 0.5)) {
    next.forEach((cell, idx) => {
      const key = matchField(cell);
      if (!key || used.has(key)) return;
      const label = cleanCell(cell);
      const dup = cols.find((c) => c.idx === idx);
      if (dup) return;
      used.add(key);
      cols.push({ idx, key, label });
      sub = true;
    });
    if (sub) {
      const subIdx = new Set(cols.map((c) => c.idx));
      for (let i = extra.length - 1; i >= 0; i--) if (subIdx.has(extra[i].idx)) extra.splice(i, 1);
    }
  }
  return { cols, extra, dataStart: headerRow + (sub ? 2 : 1), sub };
}

function analyzeSheet(name, rows) {
  const head = findHeader(rows);
  if (!head) return { name, ok: false, reason: 'noheaders', rows: 0, errors: [], cols: [], extra: [], out: [] };
  const { cols, extra, dataStart } = buildColumns(rows, head.headerRow);
  const seenCodes = new Map();
  const out = [];
  const errors = [];
  for (let r = dataStart; r < rows.length; r++) {
    const raw = rows[r] || [];
    const excelRow = r + 1;
    const filledCells = raw.map(cleanCell).filter((x) => x !== '');
    if (!filledCells.length) continue;
    const data = {};
    FIELD_DEFS.forEach((f) => { data[f.key] = ''; });
    const attrs = {};
    let mapped = 0;
    cols.forEach(({ idx, key }) => {
      const v = cleanCell(raw[idx]);
      if (v) { mapped++; data[key] = v; }
    });
    extra.forEach(({ idx, label }) => {
      const v = cleanCell(raw[idx]);
      if (v) attrs[label] = v;
    });
    if (!mapped && !Object.keys(attrs).length) { errors.push({ row: excelRow, msg: t('x.errUnreadable'), sheet: name }); continue; }
    let code = data.code.trim();
    const name2 = data.name.trim();
    if (!code && data.partNo) { code = data.partNo.trim(); data.code = code; }
    if (!code) { errors.push({ row: excelRow, msg: t('x.errNoCode'), sheet: name, code: name2 }); continue; }
    if (!name2) { errors.push({ row: excelRow, msg: t('x.errNoName'), sheet: name, code }); continue; }
    const key = normalize(code);
    if (seenCodes.has(key)) { errors.push({ row: excelRow, msg: t('x.errDupFile', { n: seenCodes.get(key) }), sheet: name, code }); continue; }
    seenCodes.set(key, excelRow);
    const existing = Array.from(ITEMS.values()).find((i) => normalize(i.code) === key);
    data.status = parseStatus(data.status);
    out.push({ excelRow, sheet: name, data, attrs, existingId: existing ? existing.id : null, action: existing ? (existing.deleted ? 'restore' : 'update') : 'new' });
  }
  return { name, ok: out.length > 0 || errors.length > 0, rows: out.length, errors, cols, extra, out };
}

function analyzeWorkbook(wb) {
  const sheets = [];
  for (const name of wb.SheetNames) {
    let rows = [];
    try {
      rows = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: '', blankrows: false });
    } catch (e) { rows = []; }
    if (!rows.length) { sheets.push({ name, ok: false, reason: 'empty', rows: 0, errors: [], cols: [], extra: [], out: [] }); continue; }
    sheets.push(analyzeSheet(name, rows));
  }
  return sheets;
}

async function handleExcelFile(file, opts) {
  if (!xlsxReady()) { toast(t('x.errLib')); return; }
  try {
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf, { type: 'array', cellDates: false, codepage: 65001 });
    if (!(opts && opts.itemsOnly) && await routeFlat(wb, file.name)) return;
    const sheets = analyzeWorkbook(wb);
    const usable = sheets.filter((s) => (s.out && s.out.length) || (s.errors && s.errors.length));
    if (!usable.length) { toast(t('x.errHeaders')); return; }
    const rows = [].concat(...usable.map((s) => s.out));
    const errors = [].concat(...usable.map((s) => s.errors));
    const colKeys = new Set();
    const extraLabels = new Set();
    usable.forEach((s) => { s.cols.forEach((c) => colKeys.add(c.key)); s.extra.forEach((e) => extraLabels.add(e.label)); });
    importState = {
      fileName: file.name,
      sheets: usable.map((s) => ({ name: s.name, rows: s.out.length, errors: s.errors.length })),
      ignoredSheets: sheets.filter((s) => !(s.out.length || s.errors.length)).map((s) => s.name),
      rows, errors,
      total: rows.length + errors.length,
      newCount: rows.filter((r) => r.action === 'new').length,
      updCount: rows.filter((r) => r.action !== 'new').length,
      cols: Array.from(colKeys), extraLabels: Array.from(extraLabels)
    };
    importResult = null;
    go('import');
  } catch (e) {
    console.error('xlsx-import', e && (e.stack || e.message || e));
    toast(t('x.errRead'));
  }
}

function colChips(keys) {
  return keys.map((k) => `<span class="tag st">${esc(FIELD_BY_KEY.has(k) ? (getLang() === 'ar' ? FIELD_BY_KEY.get(k).ar : FIELD_BY_KEY.get(k).en) : k)}</span>`).join(' ');
}

function viewImport() {
  if (importResult) return viewImportResult();
  if (!importState) {
    return `<div class="empty"><div class="big">${esc(t('x.emptyTitle'))}</div><div class="sub">${esc(t('x.emptySub'))}</div>
      <div style="margin-top:16px"><button class="btn" data-act="excel-import" style="max-width:240px;margin:0 auto">${esc(t('x.import'))}</button></div></div>`;
  }
  const st = importState;
  const preview = st.rows.slice(0, 8).map((r) => `<div class="row" style="cursor:default">
      <div class="thumb">${esc(r.data.name.slice(0, 2))}</div>
      <div class="row-main"><div class="row-t">${esc(r.data.name)}</div><div class="row-s mono">${esc(r.data.code)}${r.data.station ? ' · ' + esc(r.data.station) : ''}${Object.keys(r.attrs || {}).length ? ' · +' + Object.keys(r.attrs).length : ''}</div></div>
      <span class="tag ${r.action === 'new' ? 'ok' : 'st'}">${esc(r.action === 'new' ? t('x.actNew') : (r.action === 'restore' ? t('x.actRestore') : t('x.actUpdate')))}</span>
    </div>`).join('');
  const errList = st.errors.slice(0, 60).map((e) => `<div class="row" style="cursor:default">
      <span class="tag warn mono">${esc(t('x.row', { n: e.row }))}</span>
      <div class="row-main"><div class="row-s" style="white-space:normal;color:var(--ink)">${esc(e.msg)}${e.code ? ' · ' + esc(e.code) : ''}${st.sheets.length > 1 ? ' · ' + esc(e.sheet) : ''}</div></div>
    </div>`).join('');
  return `
  <div class="card pad" style="margin-bottom:12px">
    <div class="kv"><div class="kv-k">${esc(t('x.file'))}</div><div class="kv-v mono">${esc(st.fileName)}</div></div>
    <div class="kv"><div class="kv-k">${esc(t('x.sheetsUsed'))}</div><div class="kv-v">${st.sheets.map((s) => esc(s.name) + ' (' + s.rows + ')').join(' · ')}</div></div>
    <div class="kv"><div class="kv-k">${esc(t('x.rowsInFile'))}</div><div class="kv-v mono">${st.total}</div></div>
    <div class="kv"><div class="kv-k">${esc(t('x.new'))}</div><div class="kv-v mono">${st.newCount}</div></div>
    <div class="kv"><div class="kv-k">${esc(t('x.updates'))}</div><div class="kv-v mono">${st.updCount}</div></div>
    <div class="kv"><div class="kv-k">${esc(t('x.errors'))}</div><div class="kv-v mono" style="color:${st.errors.length ? 'var(--danger)' : 'var(--ok)'}">${st.errors.length}</div></div>
  </div>
  <div class="sec-title"><span>${esc(t('x.colsFound'))}</span></div>
  <div class="card pad" style="line-height:2">${colChips(st.cols)}</div>
  ${st.extraLabels.length ? `<div class="sec-title"><span>${esc(t('x.extraFound'))}</span></div>
  <div class="card pad"><div style="line-height:2">${st.extraLabels.map((l) => `<span class="tag">${esc(l)}</span>`).join(' ')}</div>
  <div class="hint" style="margin-top:8px">${esc(t('x.extraNote'))}</div></div>` : ''}
  ${st.errors.length ? `<div class="sec-title"><span>${esc(t('x.errTitle'))}</span></div>
    <div class="list">${errList}</div>
    ${st.errors.length > 60 ? `<div class="hint" style="margin-top:6px">${esc(t('x.moreErr', { n: st.errors.length - 60 }))}</div>` : ''}
    <div class="notice" style="margin-top:12px">${esc(t('x.errNote'))}</div>` : ''}
  ${st.rows.length ? `<div class="sec-title"><span>${esc(t('x.preview'))}</span></div>
    <div class="list">${preview}</div>
    ${st.rows.length > 8 ? `<div class="hint" style="margin-top:6px">${esc(t('x.moreRows', { n: st.rows.length - 8 }))}</div>` : ''}` : ''}
  <div style="display:flex;gap:10px;margin-top:16px">
    <button class="btn ghost" data-act="import-cancel" style="flex:0 0 auto;min-width:110px">${esc(t('common.cancel'))}</button>
    <button class="btn" data-act="import-run" ${st.rows.length ? '' : 'disabled'}>${esc(t('x.importN', { n: st.rows.length }))}</button>
  </div>`;
}

function viewImportResult() {
  const r = importResult;
  const reasons = new Map();
  r.errors.forEach((e) => reasons.set(e.msg.replace(/\(.*?\)/g, '').trim(), (reasons.get(e.msg.replace(/\(.*?\)/g, '').trim()) || 0) + 1));
  return `
  <div class="card pad" style="margin-bottom:12px;text-align:center">
    <div style="font-size:34px;font-weight:700;color:var(--navy)">${r.added + r.updated}</div>
    <div style="color:var(--ink-2);font-size:13px">${esc(t('x.doneTitle'))}</div>
  </div>
  <div class="card pad">
    <div class="kv"><div class="kv-k">${esc(t('x.addedN'))}</div><div class="kv-v mono">${r.added}</div></div>
    <div class="kv"><div class="kv-k">${esc(t('x.updatedN'))}</div><div class="kv-v mono">${r.updated}</div></div>
    <div class="kv"><div class="kv-k">${esc(t('x.skippedN'))}</div><div class="kv-v mono" style="color:${r.errors.length ? 'var(--danger)' : 'var(--ok)'}">${r.errors.length}</div></div>
  </div>
  <div class="sec-title"><span>${esc(t('x.colsFound'))}</span></div>
  <div class="card pad" style="line-height:2">${colChips(r.cols)}</div>
  ${r.extraLabels.length ? `<div class="sec-title"><span>${esc(t('x.extraFound'))}</span></div>
    <div class="card pad"><div style="line-height:2">${r.extraLabels.map((l) => `<span class="tag">${esc(l)}</span>`).join(' ')}</div>
    <div class="hint" style="margin-top:8px">${esc(t('x.extraSaved'))}</div></div>` : ''}
  ${r.errors.length ? `<div class="sec-title"><span>${esc(t('x.skippedWhy'))}</span></div>
    <div class="card pad">${Array.from(reasons.entries()).map(([msg, n]) => `<div class="kv"><div class="kv-k" style="flex:1">${esc(msg)}</div><div class="kv-v mono" style="flex:0 0 auto">${n}</div></div>`).join('')}</div>
    <div class="list" style="margin-top:10px">${r.errors.slice(0, 20).map((e) => `<div class="row" style="cursor:default">
      <span class="tag warn mono">${esc(t('x.row', { n: e.row }))}</span>
      <div class="row-main"><div class="row-s" style="white-space:normal;color:var(--ink)">${esc(e.msg)}${e.code ? ' · ' + esc(e.code) : ''}</div></div></div>`).join('')}</div>` : ''}
  <div style="display:flex;gap:10px;margin-top:16px">
    <button class="btn" data-act="import-done">${esc(t('common.close'))}</button>
  </div>`;
}

async function runImport() {
  if (!importState || !importState.rows.length) return;
  const st = importState;
  let added = 0, updated = 0;
  const newCats = new Set();
  for (const r of st.rows) {
    const now = new Date().toISOString();
    const data = Object.assign({}, r.data);
    const existing = r.existingId ? ITEMS.get(r.existingId) : null;
    if (existing) {
      const merged = Object.assign({}, existing, { updatedAt: now, deleted: 0, deletedAt: null });
      Object.keys(data).forEach((k) => {
        if (k === 'status') { merged.status = data.status; return; }
        if (data[k] !== '') merged[k] = data[k];
      });
      if (Object.keys(r.attrs || {}).length) merged.attrs = Object.assign({}, existing.attrs || {}, r.attrs);
      await DB.putRec('items', merged);
      updated++;
    } else {
      const rec = Object.assign({ id: uid(), photoIds: [], installPhotoIds: [], createdAt: now }, data, { updatedAt: now, deleted: 0, deletedAt: null, attrs: Object.assign({}, r.attrs || {}) });
      await DB.putRec('items', rec);
      added++;
    }
    if (data.category) newCats.add(data.category);
  }
  const existingCats = new Set(CATS.map((c) => c.name));
  for (const c of newCats) {
    if (!existingCats.has(c)) await DB.putRec('categories', { id: uid(), name: c, createdAt: new Date().toISOString() });
  }
  importResult = { added, updated, errors: st.errors, cols: st.cols, extraLabels: st.extraLabels };
  importState = null;
  await reload();
  toast(t('x.done', { a: added, u: updated }));
  render();
}

function downloadTemplate() {
  if (!xlsxReady()) { toast(t('x.errLib')); return; }
  const ar = getLang() === 'ar';
  const header = FIELD_DEFS.map((f) => (ar ? f.ar : f.en));
  const ws = XLSX.utils.aoa_to_sheet([header]);
  ws['!cols'] = header.map((h) => ({ wch: Math.max(14, String(h).length + 4) }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, ar ? 'الأصناف' : 'Items');
  const guide = [
    [ar ? 'دليل القالب' : 'Template guide'],
    [''],
    [ar ? 'الأعمدة المطلوبة: كود الصنف، اسم الصنف. الباقي اختياري.' : 'Required columns: Item code, Item name. Everything else is optional.'],
    [ar ? 'الاستيراد بيقرأ العناوين عربي أو إنجليزي، وبيتعرف على الأعمدة حتى لو الاسم مختلف شوية أو فيه بادئة زي «كود الصنف:».' : 'Import reads Arabic or English headers, and recognizes columns even with small spelling differences or a prefix such as "Item code:".'],
    [ar ? 'أي عمود مش معروف بيتحفظ كحقل إضافي على الصنف، مش بيترمي.' : 'Any unrecognized column is kept as an extra attribute on the item, never dropped.'],
    [ar ? 'لو الكود موجود بالفعل، الصف بيحدّث الصنف بدل ما يضيف واحد جديد.' : 'If a code already exists, the row updates that item instead of adding a duplicate.'],
    [ar ? 'الحالة: نشط أو موقوف.' : 'Status: active or inactive.']
  ];
  const ws2 = XLSX.utils.aoa_to_sheet(guide);
  ws2['!cols'] = [{ wch: 100 }, { wch: 40 }];
  XLSX.utils.book_append_sheet(wb, ws2, ar ? 'دليل' : 'Guide');
  XLSX.writeFile(wb, 'FIC-template.xlsx');
  toast(t('x.templateDone'));
}

function extraKeys() {
  const keys = new Set();
  alive().forEach((it) => Object.keys(it.attrs || {}).forEach((k) => keys.add(k)));
  return Array.from(keys).sort();
}

function exportItems() {
  if (!xlsxReady()) { toast(t('x.errLib')); return; }
  const ar = getLang() === 'ar';
  const extras = extraKeys();
  const header = FIELD_DEFS.map((f) => (ar ? f.ar : f.en)).concat(extras);
  const rows = alive().slice().sort((a, b) => String(a.code).localeCompare(String(b.code)))
    .map((it) => FIELD_DEFS.map((f) => {
      if (f.key === 'status') return it.status === 'active' ? (ar ? 'نشط' : 'active') : (ar ? 'موقوف' : 'inactive');
      return it[f.key] == null ? '' : it[f.key];
    }).concat(extras.map((k) => (it.attrs && it.attrs[k]) || '')));
  const ws = XLSX.utils.aoa_to_sheet([header].concat(rows));
  ws['!cols'] = header.map((h) => ({ wch: Math.max(14, Math.min(40, String(h).length + 6)) }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, ar ? 'الأصناف' : 'Items');
  XLSX.writeFile(wb, 'FIC-items-' + todayTag() + '.xlsx');
  toast(t('x.exportDone', { n: rows.length }));
}

function exportBom(modelId) {
  if (!xlsxReady()) { toast(t('x.errLib')); return; }
  const m = MODELS.get(modelId);
  if (!m) return;
  const ar = getLang() === 'ar';
  const header = ar
    ? ['المستوى', 'الكود', 'الاسم', 'الكمية', 'الوحدة', 'محطة التركيب', 'النوع']
    : ['Level', 'Code', 'Name', 'Qty', 'UOM', 'Station', 'Type'];
  const out = [header];
  const walk = (parentId, depth) => {
    childLines(modelId, parentId).forEach((l) => {
      if (l.kind === 'group') {
        out.push([depth + 1, '', l.label, '', '', '', ar ? 'مجموعة' : 'group']);
        walk(l.id, depth + 1);
      } else {
        const it = ITEMS.get(l.itemId);
        out.push([depth + 1, it ? it.code : '', it ? (it.name || it.code) : (ar ? 'صنف محذوف' : 'deleted item'), Number(l.qty) || 0, l.uom || '', l.station || '', ar ? 'صنف' : 'item']);
        walk(l.id, depth + 1);
      }
    });
  };
  walk(null, 0);
  const ws = XLSX.utils.aoa_to_sheet(out);
  ws['!cols'] = [{ wch: 8 }, { wch: 16 }, { wch: 34 }, { wch: 10 }, { wch: 10 }, { wch: 18 }, { wch: 10 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, (m.code || 'BOM').slice(0, 28));
  XLSX.writeFile(wb, 'BOM-' + (m.code || 'model') + '-' + todayTag() + '.xlsx');
  toast(t('x.exportDone', { n: out.length - 1 }));
}

/* ---------- BOM from an Excel sheet, inside one product ---------- */
const BOM_QTY_ALIASES = ['qty', 'quantity', 'qnty', 'qnt', 'count', 'الكمية', 'كمية', 'الكميه', 'العدد', 'عدد'];
let bomxState = null;

function bomQtyHeader(cell) {
  const h = normHeader(cell);
  if (!h) return false;
  return BOM_QTY_ALIASES.some((a) => normHeader(a) === h);
}

function analyzeBomSheet(fileName, sheetName, rows, productId) {
  const head = findHeader(rows);
  let cols = [];
  let dataStart = 0;
  let usedFirstCol = false;
  if (head) {
    const b = buildColumns(rows, head.headerRow);
    cols = b.cols.slice();
    dataStart = b.dataStart;
    const header = rows[head.headerRow] || [];
    const usedIdx = new Set(cols.map((c) => c.idx));
    header.forEach((cell, idx) => {
      if (usedIdx.has(idx)) return;
      if (bomQtyHeader(cell) && !cols.some((c) => c.key === 'qty')) { cols.push({ idx, key: 'qty', label: cleanCell(cell) }); usedIdx.add(idx); }
    });
  }
  let codeCol = cols.find((c) => c.key === 'code');
  if (!codeCol) { codeCol = { idx: 0, key: 'code', label: '' }; usedFirstCol = true; }
  const qtyCol = cols.find((c) => c.key === 'qty');
  const inBom = new Map();
  bomLines(productId).forEach((l) => { if (l.kind === 'item' && l.itemId) inBom.set(l.itemId, l); });
  const byCode = new Map();
  alive().forEach((it) => byCode.set(normalize(it.code), it));
  const seen = new Map();
  const out = [];
  const errors = [];
  for (let r = dataStart; r < rows.length; r++) {
    const raw = rows[r] || [];
    const excelRow = r + 1;
    if (!raw.map(cleanCell).filter((x) => x !== '').length) continue;
    const code = cleanCell(raw[codeCol.idx]);
    if (!code) { errors.push({ row: excelRow, msg: t('bomx.errNoCode') }); continue; }
    const key = normalize(code);
    if (seen.has(key)) { errors.push({ row: excelRow, msg: t('bomx.errDup'), code }); continue; }
    seen.set(key, excelRow);
    const data = {};
    FIELD_DEFS.forEach((f) => { data[f.key] = ''; });
    cols.forEach(({ idx, key: k }) => {
      if (k === 'qty' || idx === codeCol.idx) return;
      const v = cleanCell(raw[idx]);
      if (v) data[k] = v;
    });
    data.code = code;
    let qty = NaN;
    if (qtyCol) qty = Number(cleanCell(raw[qtyCol.idx]).replace(',', '.'));
    const hasQty = isFinite(qty) && qty > 0;
    const existing = byCode.get(key) || null;
    out.push({
      excelRow, code, name: data.name || '', qty: hasQty ? qty : 1, hasQty, data,
      existingId: existing ? existing.id : null, inBom: existing ? !!inBom.get(existing.id) : false
    });
  }
  const labels = cols.filter((c) => c.key !== 'qty').map((c) => c.label || c.key);
  if (qtyCol) labels.push(qtyCol.label || 'qty');
  return { fileName, sheetName, rows: out, errors, cols: labels, usedFirstCol, hasQtyCol: !!qtyCol };
}

async function handleBomFile(file) {
  if (!xlsxReady()) { toast(t('x.errLib')); return; }
  const productId = state.productId;
  try {
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf, { type: 'array', cellDates: false, codepage: 65001 });
    const name = wb.SheetNames[0];
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: '', blankrows: false });
    const st = analyzeBomSheet(file.name, name, rows, productId);
    if (!st.rows.length && !st.errors.length) { toast(t('bomx.empty')); return; }
    bomxState = st;
    openBomPreview();
  } catch (e) {
    console.error('bom-import', e && (e.stack || e.message || e));
    toast(t('x.errRead'));
  }
}

function openBomPreview() {
  const st = bomxState;
  if (!st) return;
  const newItems = st.rows.filter((r) => !r.existingId).length;
  const inBom = st.rows.filter((r) => r.inBom).length;
  const exist = st.rows.length - newItems;
  const preview = st.rows.slice(0, 25).map((r) => `<div class="pick-item" style="cursor:default">
      <div class="row-main">
        <div class="row-t mono">${esc(r.code)}</div>
        <div class="row-s">${esc(r.name || '—')}${r.hasQty ? '' : ' · ' + esc(t('bomx.noQtyRow'))}</div>
      </div>
      <span class="qty">${esc(String(r.qty))}</span>
      <span class="tag ${r.inBom ? 'ok' : (r.existingId ? 'st' : 'warn')}">${esc(r.inBom ? t('bomx.actInBom') : (r.existingId ? t('bomx.actExist') : t('bomx.actNew')))}</span>
    </div>`).join('');
  const errs = st.errors.slice(0, 10).map((e) => `<div class="kv"><div class="kv-k">${esc(t('x.row', { n: e.row }))}</div><div class="kv-v">${esc(e.msg)}${e.code ? ' · ' + esc(e.code) : ''}</div></div>`).join('');
  modalRoot.innerHTML = `<div class="modal-back"><div class="modal sheet">
    <h3>${esc(t('bomx.title'))}</h3>
    <div class="kv"><div class="kv-k">${esc(t('bomx.file'))}</div><div class="kv-v mono">${esc(st.fileName)}</div></div>
    <div class="kv"><div class="kv-k">${esc(t('bomx.cols'))}</div><div class="kv-v">${st.cols.length ? st.cols.map((l) => `<span class="tag st">${esc(l)}</span>`).join(' ') : '—'}</div></div>
    ${st.usedFirstCol ? `<div class="hint">${esc(t('bomx.firstCol'))}</div>` : ''}
    <div class="kv"><div class="kv-k">${esc(t('bomx.rows'))}</div><div class="kv-v mono">${st.rows.length}</div></div>
    <div class="kv"><div class="kv-k">${esc(t('bomx.newItems'))}</div><div class="kv-v mono">${newItems}</div></div>
    <div class="kv"><div class="kv-k">${esc(t('bomx.existingItems'))}</div><div class="kv-v mono">${exist}</div></div>
    <div class="kv"><div class="kv-k">${esc(t('bomx.inBom'))}</div><div class="kv-v mono">${inBom}</div></div>
    <div class="kv"><div class="kv-k">${esc(t('bomx.errors'))}</div><div class="kv-v mono" style="color:${st.errors.length ? 'var(--danger)' : 'var(--ok)'}">${st.errors.length}</div></div>
    ${st.hasQtyCol ? '' : `<div class="notice" style="margin-top:10px">${esc(t('bomx.noQty'))}</div>`}
    <div class="sec-title"><span>${esc(t('bomx.preview'))}</span></div>
    <div class="pick-list">${preview}</div>
    ${st.rows.length > 25 ? `<div class="hint">${esc(t('bomx.more', { n: st.rows.length - 25 }))}</div>` : ''}
    ${errs ? `<div class="sec-title"><span>${esc(t('bomx.errors'))}</span></div><div class="card pad">${errs}</div>` : ''}
    <div class="modal-actions" style="margin-top:14px">
      <button class="btn ghost" data-act="bomx-cancel">${esc(t('common.cancel'))}</button>
      <button class="btn" data-act="bomx-run" ${st.rows.length ? '' : 'disabled'}>${esc(t('bomx.run', { n: st.rows.length }))}</button>
    </div></div></div>`;
}

async function runBomImport() {
  const st = bomxState;
  if (!st || !st.rows.length) return;
  const productId = state.productId;
  const now = new Date().toISOString();
  let addedLines = 0;
  let updatedLines = 0;
  let newItems = 0;
  let sort = nextSort(productId, null);
  const codeMap = new Map();
  alive().forEach((it) => codeMap.set(normalize(it.code), it));
  for (const r of st.rows) {
    let it = r.existingId ? ITEMS.get(r.existingId) : codeMap.get(normalize(r.code));
    if (!it) {
      const rec = Object.assign(blankItem(), { id: uid(), createdAt: now, updatedAt: now, deleted: 0, deletedAt: null, photoIds: [], installPhotoIds: [], attrs: {} });
      Object.keys(r.data).forEach((k) => { if (k !== 'status' && r.data[k] !== '') rec[k] = r.data[k]; });
      rec.code = r.code;
      rec.status = 'active';
      await DB.putRec('items', rec);
      ITEMS.set(rec.id, rec);
      codeMap.set(normalize(rec.code), rec);
      newItems++;
      it = rec;
    } else {
      const merged = Object.assign({}, it);
      let changed = false;
      Object.keys(r.data).forEach((k) => {
        if (k === 'status') return;
        const v = r.data[k];
        if (!v) return;
        if (!String(merged[k] || '').trim()) { merged[k] = v; changed = true; }
      });
      if (changed) { merged.updatedAt = now; await DB.putRec('items', merged); ITEMS.set(merged.id, merged); }
      it = merged;
    }
    const line = bomLines(productId).find((l) => l.kind === 'item' && l.itemId === it.id);
    if (line) {
      const upd = Object.assign({}, line, { qty: r.qty, updatedAt: now });
      if (r.data.uom && !String(line.uom || '').trim()) upd.uom = r.data.uom;
      if (r.data.station && !String(line.station || '').trim()) upd.station = r.data.station;
      await DB.putRec('bom', upd);
      updatedLines++;
    } else {
      const rec = {
        id: uid(), modelId: productId, parentId: null, kind: 'item', itemId: it.id, label: '',
        qty: r.qty, uom: r.data.uom || '', station: r.data.station || '',
        sort: sort++, createdAt: now, updatedAt: now
      };
      await DB.putRec('bom', rec);
      addedLines++;
    }
  }
  await loadBom(productId);
  bomxState = null;
  modalRoot.innerHTML = '';
  await reload();
  toast(t('bomx.done', { a: addedLines, u: updatedLines, i: newItems }));
  render();
}

/* ---------- one big BOM sheet -> one tree per product ---------- */
const BOM_STRUCT = [
  { key: 'product', aliases: ['product', 'product code', 'productcode', 'model', 'model code', 'modelcode', 'finished good', 'finished product', 'fg', 'parent product', 'top item', 'top level', 'المنتج', 'كود المنتج', 'المنتج النهائي', 'الموديل', 'موديل', 'رقم الموديل', 'كود الموديل', 'المنتج التام'] },
  { key: 'parent', aliases: ['parent', 'parent code', 'parentcode', 'parent item', 'parent part', 'assembly', 'upper assembly', 'sub assembly', 'subassembly', 'الأب', 'كود الأب', 'الاب', 'الأصل', 'التجميع', 'المجموعة الأم', 'المنتج الأب'] },
  { key: 'child', aliases: ['child', 'child code', 'childcode', 'component', 'component code', 'componentcode', 'part', 'part no', 'part number', 'partno', 'item', 'item code', 'itemcode', 'code', 'material', 'material code', 'المكون', 'كود المكون', 'القطعة', 'رقم القطعة', 'كود القطعة', 'الصنف', 'كود الصنف', 'الكود', 'كود', 'البند', 'رقم البند', 'المادة', 'كود المادة'] },
  { key: 'qty', aliases: ['qty', 'quantity', 'qnty', 'qnt', 'qty per', 'qtyper', 'usage', 'الكمية', 'كمية', 'الكميه', 'العدد', 'عدد'] },
  { key: 'level', aliases: ['level', 'lvl', 'depth', 'tier', 'bom level', 'المستوى', 'مستوى', 'الليفل', 'المستوي'] },
  { key: 'uom', aliases: ['uom', 'unit', 'units', 'unit of measure', 'الوحدة', 'وحدة', 'الوحده'] },
  { key: 'name', aliases: ['name', 'item name', 'part name', 'component name', 'اسم الصنف', 'الاسم', 'اسم', 'البيان', 'بيان'] },
  { key: 'station', aliases: ['station', 'work station', 'workstation', 'محطة التركيب', 'المحطة', 'محطة'] }
];
let bulkState = null;

function structKey(cell) {
  const h = normHeader(cell);
  if (!h) return null;
  for (const g of BOM_STRUCT) for (const a of g.aliases) if (normHeader(a) === h) return g.key;
  for (const g of BOM_STRUCT) {
    for (const a of g.aliases) {
      const na = normHeader(a);
      if (na.length >= 3 && h.includes(na)) return g.key;
    }
  }
  return null;
}

function numCell(v) {
  const s = String(v == null ? '' : v).replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/,/g, '').replace(/\s/g, '');
  if (!s) return NaN;
  const n = Number(s);
  return isFinite(n) ? n : NaN;
}

function bomColumns(headerRow) {
  const map = {};
  const fields = [];
  (headerRow || []).forEach((cell, idx) => {
    const sk = structKey(cell);
    if (sk) { if (!(sk in map)) map[sk] = idx; return; }
    const fk = matchField(cell);
    if (fk) { if (!fields.some((f) => f.key === fk)) fields.push({ idx, key: fk }); return; }
    if (fk === null && cleanCell(cell) && ['description', 'desc', 'الوصف', 'وصف'].includes(normHeader(cell))) fields.push({ idx, key: 'description' });
  });
  return { map, fields };
}

function bomHeaderRow(rows) {
  let best = null;
  const lim = Math.min(rows.length, 20);
  for (let i = 0; i < lim; i++) {
    const row = rows[i] || [];
    const keys = new Set();
    row.forEach((c) => { const k = structKey(c); if (k) keys.add(k); });
    const fieldCount = row.filter((c) => matchField(c)).length;
    const score = keys.size + (keys.has('child') ? 2 : 0) + (keys.has('qty') ? 1 : 0) + (fieldCount ? 1 : 0);
    const ok = keys.size >= 2 || (keys.has('child') && fieldCount >= 1);
    if (ok && (!best || score > best.score)) best = { idx: i, score };
  }
  return best;
}

function parseBomSheet(sheetName, rows) {
  const out = { name: sheetName, layout: 'sheet', rows: 0, errors: [], cols: [], header: false, products: [] };
  const head = bomHeaderRow(rows);
  let cols;
  let dataStart;
  if (head) { cols = bomColumns(rows[head.idx]); dataStart = head.idx + 1; out.header = true; }
  else { cols = { map: { child: 0 }, fields: [] }; dataStart = 0; out.layout = 'nohdr'; }
  const at = (k) => (cols.map[k] == null ? null : cols.map[k]);
  const entries = [];
  let minLevel = Infinity;
  for (let r = dataStart; r < rows.length; r++) {
    const raw = rows[r] || [];
    if (!raw.map(cleanCell).filter((x) => x !== '').length) continue;
    const cIdx = at('child');
    const child = cIdx == null ? '' : cleanCell(raw[cIdx]);
    if (!child) { out.errors.push({ sheet: sheetName, row: r + 1, msg: t('bulkx.errNoCode') }); continue; }
    const e = { row: r + 1, child, product: '', parent: '', level: null, qty: NaN, uom: '', station: '', name: '', fields: {} };
    if (at('product') != null) e.product = cleanCell(raw[at('product')]);
    if (at('parent') != null) e.parent = cleanCell(raw[at('parent')]);
    if (at('level') != null) { const lv = numCell(cleanCell(raw[at('level')])); if (isFinite(lv)) { e.level = lv; if (lv < minLevel) minLevel = lv; } }
    if (at('qty') != null) e.qty = numCell(cleanCell(raw[at('qty')]));
    if (at('uom') != null) e.uom = cleanCell(raw[at('uom')]);
    if (at('station') != null) e.station = cleanCell(raw[at('station')]);
    if (at('name') != null) e.name = cleanCell(raw[at('name')]);
    cols.fields.forEach((f) => {
      const v = cleanCell(raw[f.idx]);
      if (!v) return;
      if (f.key === 'name') { if (!e.name) e.name = v; return; }
      if (f.key === 'description') { if (!e.name) e.name = v; return; }
      if (f.key === 'uom') { if (!e.uom) e.uom = v; return; }
      if (f.key === 'station') { if (!e.station) e.station = v; return; }
      if (f.key === 'code') return;
      e.fields[f.key] = v;
    });
    entries.push(e);
  }
  const base = isFinite(minLevel) ? minLevel : 0;
  entries.forEach((e) => { if (e.level != null) e.level -= base; });
  out.rows = entries.length;
  out.cols = Object.keys(cols.map).concat(cols.fields.map((f) => f.key));
  if (at('product') != null) out.layout = 'product';
  else if (at('level') != null) out.layout = 'level';
  else if (at('parent') != null) out.layout = 'parent';
  else if (out.header) out.layout = 'sheet';

  const byKey = new Map();
  const ensure = (code, name) => {
    const k = normalize(code);
    let p = byKey.get(k);
    if (!p) { p = { code, name: name || '', edges: new Map(), dups: 0, cycles: 0 }; byKey.set(k, p); }
    if (!p.name && name) p.name = name;
    return p;
  };
  const addEdge = (p, parentCode, e) => {
    const pk = normalize(parentCode || p.code);
    if (!p.edges.has(pk)) p.edges.set(pk, new Map());
    const cm = p.edges.get(pk);
    const ck = normalize(e.child);
    const prev = cm.get(ck);
    if (prev) { prev.dup = (prev.dup || 0) + 1; p.dups++; if (isFinite(e.qty)) prev.qty = (isFinite(prev.qty) ? prev.qty : 0) + e.qty; return; }
    cm.set(ck, { code: e.child, qty: e.qty, uom: e.uom, station: e.station, name: e.name, fields: e.fields, row: e.row });
  };

  if (out.layout === 'product') {
    for (const e of entries) {
      const pcode = e.product || e.parent;
      if (!pcode) { out.errors.push({ sheet: sheetName, row: e.row, msg: t('bulkx.errNoProduct'), code: e.child }); continue; }
      addEdge(ensure(pcode, ''), e.parent || pcode, e);
    }
  } else if (out.layout === 'level') {
    const stack = [];
    for (const e of entries) {
      const lv = e.level == null ? 0 : e.level;
      if (lv <= 0) { ensure(e.child, e.name); stack.length = 0; stack[0] = e; continue; }
      const parentEntry = stack[lv - 1];
      const rootEntry = stack[0];
      if (!parentEntry || !rootEntry) { out.errors.push({ sheet: sheetName, row: e.row, msg: t('bulkx.errNoParent'), code: e.child }); continue; }
      addEdge(ensure(rootEntry.child, rootEntry.name), parentEntry.child, e);
      stack[lv] = e;
      stack.length = lv + 1;
    }
  } else if (out.layout === 'parent') {
    const parentOf = new Map();
    entries.forEach((e) => { if (e.parent) parentOf.set(normalize(e.child), e.parent); });
    const rootOf = (code) => {
      let cur = code;
      const seen = new Set();
      let guard = 0;
      while (parentOf.has(normalize(cur)) && guard++ < 40) {
        const nx = parentOf.get(normalize(cur));
        if (seen.has(normalize(nx))) break;
        seen.add(normalize(nx));
        cur = nx;
      }
      return cur;
    };
    for (const e of entries) {
      const rootCode = rootOf(e.parent || e.child);
      addEdge(ensure(rootCode, ''), e.parent || rootCode, e);
    }
  } else {
    const p = ensure(sheetName, sheetName);
    for (const e of entries) addEdge(p, sheetName, e);
  }
  out.products = Array.from(byKey.values());
  return out;
}

function bulkTree(p) {
  const lines = [];
  const walk = (parentCode, parentLineId, depth, path) => {
    const cm = p.edges.get(normalize(parentCode));
    if (!cm) return;
    let sort = 0;
    for (const [ck, c] of cm) {
      if (path.has(ck)) { p.cycles++; continue; }
      const qtyOk = isFinite(c.qty) && c.qty > 0;
      const id = uid();
      lines.push({ id, parentId: parentLineId, code: c.code, qty: qtyOk ? c.qty : 1, qtyDefault: !qtyOk, uom: c.uom || '', station: c.station || '', name: c.name || '', fields: c.fields || {}, depth, sort: ++sort });
      if (depth < 15) walk(c.code, id, depth + 1, new Set([...path, ck]));
    }
  };
  walk(p.code, null, 0, new Set([normalize(p.code)]));
  return lines;
}

function buildBulk(wb, fileName) {
  const products = new Map();
  const errors = [];
  const sheets = [];
  const layouts = new Set();
  for (const name of wb.SheetNames) {
    let rows = [];
    try { rows = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: '', blankrows: false }); } catch (e) { rows = []; }
    if (!rows.length) continue;
    const parsed = parseBomSheet(name, rows);
    if ((parsed.layout === 'nohdr' || parsed.layout === 'sheet') && /^sheet\s*\d*$/i.test(name)) {
      const base = fileName.replace(/\.[^.]+$/, '');
      parsed.products.forEach((p) => { p.code = base; p.name = p.name === name ? base : p.name; p.edges = new Map(Array.from(p.edges.entries()).map(([k, v]) => [k === normalize(name) ? normalize(base) : k, v])); });
    }
    sheets.push({ name, rows: parsed.rows, layout: parsed.layout, cols: parsed.cols });
    layouts.add(parsed.layout);
    parsed.errors.forEach((e) => errors.push(e));
    parsed.products.forEach((p) => {
      const k = normalize(p.code);
      const prev = products.get(k);
      if (!prev) { products.set(k, p); return; }
      p.edges.forEach((cm, pk) => {
        if (!prev.edges.has(pk)) { prev.edges.set(pk, cm); return; }
        const mine = prev.edges.get(pk);
        cm.forEach((v, ck) => { if (!mine.has(ck)) mine.set(ck, v); });
      });
      prev.dups += p.dups;
      prev.cycles += p.cycles;
      if (!prev.name && p.name) prev.name = p.name;
    });
  }
  const itemMap = new Map();
  const list = [];
  let lineCount = 0;
  products.forEach((p) => {
    const tree = bulkTree(p);
    lineCount += tree.length;
    tree.forEach((l) => {
      const ck = normalize(l.code);
      const prev = itemMap.get(ck);
      if (!prev) { itemMap.set(ck, { code: l.code, name: l.name, uom: l.uom, station: l.station, fields: Object.assign({}, l.fields) }); return; }
      if (!prev.name && l.name) prev.name = l.name;
      if (!prev.uom && l.uom) prev.uom = l.uom;
      if (!prev.station && l.station) prev.station = l.station;
      Object.keys(l.fields).forEach((k) => { if (!prev.fields[k]) prev.fields[k] = l.fields[k]; });
    });
    list.push({ code: p.code, name: p.name, tree, dups: p.dups, cycles: p.cycles, modelId: null });
  });
  const byCode = new Map();
  alive().forEach((it) => byCode.set(normalize(it.code), it));
  const modelByCode = new Map();
  MODELS.forEach((m) => modelByCode.set(normalize(m.code), m));
  let newProducts = 0;
  let existingProducts = 0;
  list.forEach((p) => {
    const m = modelByCode.get(normalize(p.code));
    if (m) { p.modelId = m.id; existingProducts++; } else newProducts++;
  });
  const newItems = Array.from(itemMap.keys()).filter((k) => !byCode.has(k)).length;
  return {
    fileName, sheets, layouts: Array.from(layouts), products: list, itemMap, newItems, newProducts, existingProducts,
    lines: lineCount, errors, dups: list.reduce((n, p) => n + p.dups, 0), cycles: list.reduce((n, p) => n + p.cycles, 0)
  };
}

async function handleBulkFile(file) {
  if (!xlsxReady()) { toast(t('x.errLib')); return; }
  try {
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf, { type: 'array', cellDates: false, codepage: 65001 });
    if (await routeFlat(wb, file.name)) return;
    const st = buildBulk(wb, file.name);
    if (!st.products.length && !st.errors.length) { toast(t('bulkx.empty')); return; }
    bulkState = st;
    openBulkPreview();
  } catch (e) {
    console.error('bulk-bom', e && (e.stack || e.message || e));
    toast(t('x.errRead'));
  }
}

function openBulkPreview() {
  const st = bulkState;
  if (!st) return;
  const layoutLabel = st.layouts.map((l) => t('bulkx.layout.' + l)).join(' · ');
  const rows = st.products.slice(0, 20).map((p) => `<div class="pick-item" style="cursor:default">
      <div class="row-main">
        <div class="row-t mono">${esc(p.code)}</div>
        <div class="row-s">${esc(p.name || '—')} · ${esc(t('products.linesCount', { n: p.tree.length }))}</div>
      </div>
      <span class="tag ${p.modelId ? 'st' : 'ok'}">${esc(p.modelId ? t('bomx.actExist') : t('bomx.actNew'))}</span>
    </div>`).join('');
  const errs = st.errors.slice(0, 10).map((e) => `<div class="kv"><div class="kv-k">${esc(e.sheet)} · ${esc(t('x.row', { n: e.row }))}</div><div class="kv-v">${esc(e.msg)}${e.code ? ' · ' + esc(e.code) : ''}</div></div>`).join('');
  modalRoot.innerHTML = `<div class="modal-back"><div class="modal sheet">
    <h3>${esc(t('bulkx.title'))}</h3>
    <div class="kv"><div class="kv-k">${esc(t('bomx.file'))}</div><div class="kv-v mono">${esc(st.fileName)}</div></div>
    <div class="kv"><div class="kv-k">${esc(t('bulkx.sheets'))}</div><div class="kv-v">${st.sheets.map((s) => esc(s.name) + ' (' + s.rows + ')').join(' · ')}</div></div>
    <div class="kv"><div class="kv-k">${esc(t('bulkx.cols'))}</div><div class="kv-v">${esc(layoutLabel)}</div></div>
    <div class="kv"><div class="kv-k">${esc(t('bulkx.products'))}</div><div class="kv-v mono">${st.products.length}</div></div>
    <div class="kv"><div class="kv-k">${esc(t('bulkx.lines'))}</div><div class="kv-v mono">${st.lines}</div></div>
    <div class="kv"><div class="kv-k">${esc(t('bulkx.items'))}</div><div class="kv-v mono">${st.itemMap.size}</div></div>
    <div class="kv"><div class="kv-k">${esc(t('bulkx.newItems'))}</div><div class="kv-v mono">${st.newItems}</div></div>
    <div class="kv"><div class="kv-k">${esc(t('bulkx.newProducts'))}</div><div class="kv-v mono">${st.newProducts}</div></div>
    <div class="kv"><div class="kv-k">${esc(t('bulkx.existProducts'))}</div><div class="kv-v mono">${st.existingProducts}</div></div>
    ${st.dups ? `<div class="kv"><div class="kv-k">${esc(t('bulkx.dups'))}</div><div class="kv-v mono">${st.dups}</div></div>` : ''}
    ${st.cycles ? `<div class="kv"><div class="kv-k">${esc(t('bulkx.cycles'))}</div><div class="kv-v mono">${st.cycles}</div></div>` : ''}
    <div class="kv"><div class="kv-k">${esc(t('bulkx.errors'))}</div><div class="kv-v mono" style="color:${st.errors.length ? 'var(--danger)' : 'var(--ok)'}">${st.errors.length}</div></div>
    <div class="notice info" style="margin-top:10px">${esc(t('bulkx.replaceNote'))}</div>
    <div class="sec-title"><span>${esc(t('bulkx.preview'))}</span></div>
    <div class="pick-list">${rows}</div>
    ${st.products.length > 20 ? `<div class="hint">${esc(t('bulkx.more', { n: st.products.length - 20 }))}</div>` : ''}
    ${errs ? `<div class="sec-title"><span>${esc(t('bulkx.errors'))}</span></div><div class="card pad">${errs}</div>` : ''}
    <div class="modal-actions" style="margin-top:14px">
      <button class="btn ghost" data-act="bulkx-cancel">${esc(t('common.cancel'))}</button>
      <button class="btn" data-act="bulkx-run" ${st.products.length ? '' : 'disabled'}>${esc(t('bulkx.run', { n: st.products.length }))}</button>
    </div></div></div>`;
}

async function runBulkImport() {
  const st = bulkState;
  if (!st || !st.products.length) return;
  const now = new Date().toISOString();
  const byCode = new Map();
  alive().forEach((it) => byCode.set(normalize(it.code), it));
  let createdItems = 0;
  let createdProducts = 0;
  let writtenLines = 0;
  for (const x of st.itemMap.values()) {
    const key = normalize(x.code);
    const existing = byCode.get(key);
    if (existing) {
      const merged = Object.assign({}, existing);
      let changed = false;
      ['name', 'uom', 'station'].forEach((f) => { if (!String(merged[f] || '').trim() && x[f]) { merged[f] = x[f]; changed = true; } });
      Object.keys(x.fields || {}).forEach((f) => { if (x.fields[f] && !String(merged[f] || '').trim()) { merged[f] = x.fields[f]; changed = true; } });
      if (changed) { merged.updatedAt = now; await DB.putRec('items', merged); ITEMS.set(merged.id, merged); byCode.set(key, merged); }
      continue;
    }
    const rec = Object.assign(blankItem(), { id: uid(), createdAt: now, updatedAt: now, deleted: 0, deletedAt: null, photoIds: [], installPhotoIds: [], attrs: {} });
    rec.code = x.code;
    if (x.name) rec.name = x.name;
    if (x.uom) rec.uom = x.uom;
    if (x.station) rec.station = x.station;
    Object.keys(x.fields || {}).forEach((f) => { if (x.fields[f]) rec[f] = x.fields[f]; });
    await DB.putRec('items', rec);
    ITEMS.set(rec.id, rec);
    byCode.set(key, rec);
    createdItems++;
  }
  for (const p of st.products) {
    let model = p.modelId ? MODELS.get(p.modelId) : null;
    if (!model) model = Array.from(MODELS.values()).find((m) => normalize(m.code) === normalize(p.code)) || null;
    if (!model) {
      model = { id: uid(), code: p.code, name: p.name || '', customer: '', notes: '', createdAt: now, updatedAt: now, deleted: 0 };
      createdProducts++;
    } else {
      model = Object.assign({}, model, { updatedAt: now, deleted: 0 });
      if (!model.name && p.name) model.name = p.name;
    }
    await DB.putRec('models', model);
    MODELS.set(model.id, model);
    const old = await loadBom(model.id);
    for (const l of old) await DB.delRec('bom', l.id);
    const lines = [];
    for (const l of p.tree) {
      const it = byCode.get(normalize(l.code));
      if (!it) continue;
      lines.push({ id: l.id, modelId: model.id, parentId: l.parentId, kind: 'item', itemId: it.id, label: '', qty: l.qty, uom: l.uom, station: l.station, sort: l.sort, createdAt: now, updatedAt: now });
    }
    if (lines.length) await DB.putMany('bom', lines);
    writtenLines += lines.length;
    await loadBom(model.id);
  }
  bulkState = null;
  modalRoot.innerHTML = '';
  await reload();
  toast(t('bulkx.done', { p: st.products.length, l: writtenLines, i: createdItems }));
  state.pq = '';
  go('products');
}

/* ---------- one flat sheet: item master + BOM lines in the same rows ---------- */
/* Columns, in this order: item code, description, UOM, category, supplier, cost, BOM code, rate. */
const FLAT_COLS = [
  { key: 'item', aliases: ['item', 'item code', 'itemcode', 'item no', 'itemno', 'code', 'material', 'material code', 'part', 'part no', 'part number', 'partno', 'component', 'component code', 'sku', 'كود الصنف', 'كود', 'الصنف', 'رقم الصنف', 'كود المادة', 'المادة', 'البند', 'رقم البند', 'كود القطعة', 'القطعة'] },
  { key: 'description', aliases: ['description', 'desc', 'item description', 'item desc', 'item name', 'name', 'details', 'الوصف', 'وصف', 'وصف الصنف', 'اسم الصنف', 'الاسم', 'البيان', 'بيان', 'التفاصيل'] },
  { key: 'uom', aliases: ['uom', 'unit', 'units', 'unit of measure', 'u/m', 'um', 'الوحدة', 'وحدة', 'وحدة القياس', 'الوحده', 'و م'] },
  { key: 'category', aliases: ['category', 'cat', 'group', 'item category', 'item group', 'class', 'التصنيف', 'الفئة', 'فئة', 'المجموعة', 'مجموعة', 'تصنيف الصنف', 'مجموعة الصنف'] },
  { key: 'supplier', aliases: ['supplier', 'vendor', 'seller', 'supp', 'المورد', 'الموردون', 'مورد'] },
  { key: 'cost', aliases: ['cost', 'unit cost', 'cost price', 'standard cost', 'price', 'unit price', 'avg cost', 'average cost', 'last cost', 'التكلفة', 'تكلفة', 'تكلفة الوحدة', 'السعر', 'سعر', 'سعر الوحدة', 'متوسط التكلفة', 'اخر تكلفة'] },
  { key: 'bomCode', aliases: ['bom code', 'bomcode', 'bom no', 'bom number', 'bom id', 'bom', 'product', 'product code', 'model', 'model code', 'كود ال BOM', 'كود BOM', 'كود القائمة', 'قائمة المكونات', 'كود المنتج', 'المنتج', 'الموديل', 'كود الموديل'] },
  { key: 'rate', aliases: ['rate', 'qty', 'quantity', 'qnty', 'qnt', 'usage', 'qty per', 'الكمية', 'كمية', 'الكميه', 'العدد', 'عدد', 'المعدل', 'معدل'] }
];
const FLAT_ORDER = ['item', 'description', 'uom', 'category', 'supplier', 'cost', 'bomCode', 'rate'];
const FLAT_LABEL = {
  item: 'flatx.col.item', description: 'flatx.col.description', uom: 'flatx.col.uom', category: 'flatx.col.category',
  supplier: 'flatx.col.supplier', cost: 'flatx.col.cost', bomCode: 'flatx.col.bom', rate: 'flatx.col.rate'
};
const FLAT_ALIAS = new Map();
FLAT_COLS.forEach((c) => c.aliases.forEach((a) => { const n = normHeader(a); if (n && !FLAT_ALIAS.has(n)) FLAT_ALIAS.set(n, c.key); }));
const FLAT_ALIAS_KEYS = Array.from(FLAT_ALIAS.keys()).sort((a, b) => b.length - a.length);
let flatState = null;
let flatResult = null;

function flatKey(cell) {
  const h = normHeader(cell);
  if (!h) return null;
  if (FLAT_ALIAS.has(h)) return FLAT_ALIAS.get(h);
  let best = null, bestLen = 0;
  for (const a of FLAT_ALIAS_KEYS) {
    if (a.length < 3) continue;
    if (h.includes(a) && a.length > bestLen) { best = FLAT_ALIAS.get(a); bestLen = a.length; }
  }
  return best;
}

function findFlatHeader(rows) {
  let best = null;
  const lim = Math.min(rows.length, 15);
  for (let i = 0; i < lim; i++) {
    const row = rows[i] || [];
    const map = new Map();
    row.forEach((c, idx) => { const k = flatKey(c); if (k && !map.has(k)) map.set(k, idx); });
    if (!map.has('item')) continue;
    if (map.size < 3) continue;
    if (!best || map.size > best.map.size) best = { idx: i, map };
  }
  return best;
}

function flatNum(v) {
  let s = String(v == null ? '' : v).trim()
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06F0))
    .replace(/\s/g, '');
  if (!s) return NaN;
  if (s.includes(',') && s.includes('.')) s = s.replace(/,/g, '');
  else if (s.includes(',')) {
    const p = s.split(',');
    s = (p.length === 2 && p[1].length <= 2) ? p[0] + '.' + p[1] : p.join('');
  }
  const n = Number(s);
  return isFinite(n) ? n : NaN;
}

/* A column that is not a known field is a product column when it carries numbers:
   header = product name, cell = this item's rate inside that product. */
function flatPlaceholder(v) {
  return /^[-\u2013\u2014./\\]+$/.test(v) || /^(n\/?a|none|null|غير مدخل|لا يوجد)$/i.test(v);
}

function numericColumn(rows, start, idx, sample) {
  let seen = 0, num = 0;
  const end = Math.min(rows.length, start + (sample || 800));
  for (let r = start; r < end; r++) {
    const v = cleanCell((rows[r] || [])[idx]);
    if (v === '') continue;
    // placeholders are not evidence either way
    if (flatPlaceholder(v)) continue;
    const n = flatNum(v);
    if (isFinite(n) && n > 0 && n <= 1000000) num++;
    seen++;
    if (seen >= 40) break;
  }
  return seen > 0 && num > 0 && num >= Math.ceil(seen * 0.6);
}

function flatLayout(rows) {
  const fh = findFlatHeader(rows);
  let map = new Map();
  let dataStart = 0;
  let positional = false;
  if (fh) { map = fh.map; dataStart = fh.idx + 1; }
  else {
    let w = 0;
    rows.forEach((r) => { const n = (r || []).length; if (n > w) w = n; });
    if (w < 6) return null;
    positional = true;
    FLAT_ORDER.forEach((k, i) => { if (i < w) map.set(k, i); });
    dataStart = 0;
  }
  if (!map.has('item')) return null;
  let width = 0;
  rows.forEach((r) => { const n = (r || []).length; if (n > width) width = n; });
  const header = fh ? (rows[fh.idx] || []) : [];
  const known = new Set(Array.from(map.values()));
  const productCols = [];
  const attrCols = [];
  for (let idx = 0; idx < width; idx++) {
    if (known.has(idx)) continue;
    const label = fh ? cleanCell(header[idx]) : '';
    if (!label) continue;
    if (numericColumn(rows, dataStart, idx)) productCols.push({ idx, label });
    else attrCols.push({ idx, label });
  }
  return { fh, map, dataStart, positional, header, productCols, attrCols };
}

function analyzeFlat(sheetName, rows) {
  const out = {
    sheetName, header: false, headerRow: -1, positional: false, cols: [], productCols: [], attrCols: [],
    rows: [], errors: [], dups: 0, selfRefs: 0, noRate: 0, items: new Map(), boms: new Map()
  };
  const lay = flatLayout(rows);
  if (!lay) return out;
  const map = lay.map;
  const dataStart = lay.dataStart;
  out.header = !!lay.fh;
  out.headerRow = lay.fh ? lay.fh.idx : -1;
  out.positional = lay.positional;
  out.productCols = lay.productCols;
  out.attrCols = lay.attrCols;
  out.cols = FLAT_ORDER.filter((k) => map.has(k)).map((k) => ({
    key: k, idx: map.get(k), label: lay.header ? cleanCell(lay.header[map.get(k)]) : ''
  }));
  const byCode = new Map();
  Array.from(ITEMS.values()).forEach((it) => byCode.set(normalize(it.code), it));
  const get = (raw, k) => (map.has(k) ? cleanCell(raw[map.get(k)]) : '');
  for (let r = dataStart; r < rows.length; r++) {
    const raw = rows[r] || [];
    const excelRow = r + 1;
    if (!raw.map(cleanCell).filter((x) => x !== '').length) continue;
    const code = get(raw, 'item');
    if (!code) {
      const other = FLAT_ORDER.some((k) => k !== 'item' && get(raw, k))
        || out.productCols.some((pc) => cleanCell(raw[pc.idx]) !== '')
        || out.attrCols.some((ac) => cleanCell(raw[ac.idx]) !== '');
      if (other) out.errors.push({ row: excelRow, msg: t('flatx.errNoCode') });
      continue;
    }
    const desc = get(raw, 'description');
    const uom = get(raw, 'uom');
    const category = get(raw, 'category');
    const supplier = get(raw, 'supplier');
    const cost = get(raw, 'cost');
    const bomCode = get(raw, 'bomCode');
    const rateRaw = get(raw, 'rate');
    const rate = flatNum(rateRaw);
    const key = normalize(code);
    let agg = out.items.get(key);
    if (!agg) { agg = { code, description: '', uom: '', category: '', supplier: '', cost: '', attrs: {}, fields: {}, rows: 0 }; out.items.set(key, agg); }
    agg.rows++;
    if (!agg.description && desc) agg.description = desc;
    if (!agg.uom && uom) agg.uom = uom;
    if (!agg.category && category) agg.category = category;
    if (!agg.supplier && supplier) agg.supplier = supplier;
    if (!agg.cost && cost) agg.cost = cost;
    out.attrCols.forEach((ac) => {
      const v = cleanCell(raw[ac.idx]);
      if (!v) return;
      /* a column that names a known field (any FIELD_DEFS alias) fills that field;
         anything else is kept as an extra field */
      const fk = matchField(ac.label);
      if (fk && FIELD_BY_KEY.has(fk)) { if (!String(agg.fields[fk] || '').trim()) agg.fields[fk] = v; return; }
      if (!agg.attrs[ac.label]) agg.attrs[ac.label] = v;
    });
    out.rows.push({ row: excelRow, code, description: desc, uom, category, supplier, cost, bomCode, rate: isFinite(rate) ? rate : null });
    if (bomCode) {
      if (normalize(bomCode) === key) { out.selfRefs++; continue; }
      const qty = (isFinite(rate) && rate > 0) ? rate : 1;
      if (!(isFinite(rate) && rate > 0)) out.noRate++;
      let b = out.boms.get(normalize(bomCode));
      if (!b) { b = { code: bomCode, name: '', lines: new Map(), fromColumn: false }; out.boms.set(normalize(bomCode), b); }
      const prev = b.lines.get(key);
      if (prev) { prev.qty += qty; prev.dup++; out.dups++; continue; }
      b.lines.set(key, { code, qty, uom, dup: 0 });
      continue;
    }
    for (const pc of out.productCols) {
      const v = cleanCell(raw[pc.idx]);
      if (v === '' || flatPlaceholder(v)) continue;
      const q = flatNum(v);
      if (!isFinite(q) || q <= 0) { out.noRate++; continue; }
      let b = out.boms.get(normalize(pc.label));
      if (!b) { b = { code: pc.label, name: pc.label, lines: new Map(), fromColumn: true }; out.boms.set(normalize(pc.label), b); }
      const prev = b.lines.get(key);
      if (prev) { prev.qty += q; prev.dup++; out.dups++; continue; }
      b.lines.set(key, { code, qty: q, uom, dup: 0 });
    }
  }
  out.boms.forEach((b, k) => {
    if (b.fromColumn) return;
    const it = byCode.get(k);
    const fresh = out.items.get(k);
    b.name = (it && (it.name || it.description)) || (fresh && fresh.description) || '';
  });
  return out;
}

async function prepareFlat(wb, fileName) {
  if (!xlsxReady()) { toast(t('x.errLib')); return null; }
  await loadAllBom();
  const used = [];
  for (const name of wb.SheetNames) {
    let rows = [];
    try { rows = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: '', blankrows: false }); } catch (e) { rows = []; }
    if (!rows.length) continue;
    const a = analyzeFlat(name, rows);
    if (!a.rows.length && !a.errors.length) continue;
    const hasItem = a.cols.some((c) => c.key === 'item');
    const hasBom = a.cols.some((c) => c.key === 'bomCode') || a.cols.some((c) => c.key === 'rate');
    if (!a.positional && !(hasItem && (hasBom || a.productCols.length))) continue;
    used.push(a);
  }
  if (!used.length) return null;
  const items = new Map();
  const boms = new Map();
  used.forEach((s) => {
    s.items.forEach((v, k) => {
      const prev = items.get(k);
      if (!prev) { items.set(k, Object.assign({}, v)); return; }
      prev.rows += v.rows;
      ['description', 'uom', 'category', 'supplier', 'cost'].forEach((f) => { if (!prev[f] && v[f]) prev[f] = v[f]; });
      Object.keys(v.attrs || {}).forEach((a) => { if (!prev.attrs[a]) prev.attrs[a] = v.attrs[a]; });
    });
    s.boms.forEach((b, k) => {
      const prev = boms.get(k);
      if (!prev) { boms.set(k, { code: b.code, name: b.name, fromColumn: b.fromColumn, lines: new Map(b.lines) }); return; }
      if (!prev.name && b.name) prev.name = b.name;
      b.lines.forEach((l, lk) => {
        const p = prev.lines.get(lk);
        if (p) { p.qty += l.qty; p.dup += l.dup + 1; } else prev.lines.set(lk, l);
      });
    });
  });
  const byCode = new Map();
  Array.from(ITEMS.values()).forEach((it) => byCode.set(normalize(it.code), it));
  const modelByCode = new Map();
  MODELS.forEach((m) => modelByCode.set(normalize(m.code), m));
  let newItems = 0, existItems = 0;
  items.forEach((v, k) => { if (byCode.has(k)) existItems++; else newItems++; });
  const bomList = [];
  let newBoms = 0, existBoms = 0, oldLines = 0, lineCount = 0;
  boms.forEach((b, k) => {
    const m = modelByCode.get(k) || null;
    const old = m ? bomLines(m.id).length : 0;
    lineCount += b.lines.size;
    if (m) { existBoms++; oldLines += old; } else newBoms++;
    bomList.push({ code: b.code, name: b.name || '', lines: b.lines.size, modelId: m ? m.id : null, oldLines: old, exists: !!m, fromColumn: !!b.fromColumn });
  });
  bomList.sort((a, b) => String(a.code).localeCompare(String(b.code)));
  const colKeys = [];
  used.forEach((s) => s.cols.forEach((c) => { if (!colKeys.some((k) => k.key === c.key)) colKeys.push({ key: c.key, label: c.label }); }));
  const prodCols = [];
  used.forEach((s) => s.productCols.forEach((pc) => { if (!prodCols.some((x) => x.label === pc.label)) prodCols.push({ label: pc.label }); }));
  const attrCols = [];
  used.forEach((s) => s.attrCols.forEach((ac) => { if (!attrCols.some((x) => x.label === ac.label)) attrCols.push({ label: ac.label }); }));
  prodCols.forEach((pc) => {
    const b = boms.get(normalize(pc.label));
    pc.lines = b ? b.lines.size : 0;
  });
  return {
    fileName,
    sheets: used.map((s) => ({ name: s.sheetName, rows: s.rows.length, errors: s.errors.length, header: s.header, positional: s.positional })),
    cols: colKeys, productCols: prodCols, attrCols,
    items, boms, bomList,
    newItems, existItems, newBoms, existBoms, oldLines, lineCount,
    rowCount: used.reduce((n, s) => n + s.rows.length, 0),
    errors: [].concat(...used.map((s) => s.errors)),
    dups: used.reduce((n, s) => n + s.dups, 0),
    selfRefs: used.reduce((n, s) => n + s.selfRefs, 0),
    noRate: used.reduce((n, s) => n + s.noRate, 0),
    sample: (used[0].rows || []).slice(0, 12)
  };
}

async function handleSheetFile(file) {
  if (!xlsxReady()) { toast(t('x.errLib')); return; }
  try {
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf, { type: 'array', cellDates: false, codepage: 65001 });
    const st = await prepareFlat(wb, file.name);
    if (!st) { await handleExcelFile(file, { itemsOnly: true }); return; }
    flatState = st; flatResult = null;
    go('flat');
  } catch (e) {
    console.error('flat-sheet', e && (e.stack || e.message || e));
    toast(t('x.errRead'));
  }
}

async function routeFlat(wb, fileName) {
  let hit = false;
  for (const name of wb.SheetNames) {
    let rows = [];
    try { rows = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: '', blankrows: false }); } catch (e) { rows = []; }
    if (!rows.length) continue;
    const fh = findFlatHeader(rows);
    if (fh && fh.map.has('item') && fh.map.has('bomCode') && fh.map.has('rate')) { hit = true; break; }
    if (fh && fh.map.has('item')) {
      const lay = flatLayout(rows);
      if (lay && lay.productCols.length >= 2) { hit = true; break; }
    }
    if (!fh) {
      let width = 0;
      rows.forEach((r) => { const w = (r || []).length; if (w > width) width = w; });
      if (width >= 8) { hit = true; break; }
    }
  }
  if (!hit) return false;
  const st = await prepareFlat(wb, fileName);
  if (!st) return false;
  flatState = st; flatResult = null;
  go('flat');
  return true;
}

function viewFlat() {
  if (flatResult) return viewFlatResult();
  if (!flatState) {
    return `<div class="empty"><div class="big">${esc(t('x.emptyTitle'))}</div><div class="sub">${esc(t('flatx.emptySub'))}</div>
      <div style="margin-top:16px"><button class="btn" data-act="flat-import" style="max-width:260px;margin:0 auto">${esc(t('flatx.btn'))}</button></div></div>`;
  }
  const st = flatState;
  const layout = st.sheets.map((s) => esc(s.name) + (s.positional ? ' (' + esc(t('flatx.layout.positional')) + ')' : '')).join(' · ');
  const sample = st.sample.map((r) => `<div class="row" style="cursor:default">
      <div class="thumb">${esc(String(r.code).slice(0, 2))}</div>
      <div class="row-main"><div class="row-t mono">${esc(r.code)}</div>
        <div class="row-s">${esc(r.description || '—')}${r.bomCode ? ' · BOM ' + esc(r.bomCode) : ''}${r.rate != null ? ' · ×' + esc(String(r.rate)) : ''}</div></div>
      ${r.bomCode ? `<span class="tag st">${esc(r.bomCode)}</span>` : `<span class="tag off">${esc(t('flatx.itemOnly'))}</span>`}
    </div>`).join('');
  const prodList = st.productCols.slice(0, 20).map((pc) => `<div class="row" style="cursor:default">
      <div class="row-main"><div class="row-t mono">${esc(pc.label)}</div></div>
      <span class="tag st">${esc(t('products.linesCount', { n: pc.lines }))}</span>
    </div>`).join('');
  const replaced = st.bomList.filter((b) => b.exists);
  const replacedList = replaced.slice(0, 15).map((b) => `<div class="row" style="cursor:default">
      <div class="row-main"><div class="row-t mono">${esc(b.code)}</div><div class="row-s">${esc(b.name || '—')}</div></div>
      <span class="tag warn">${esc(t('flatx.oldLines', { n: b.oldLines }))}</span>
    </div>`).join('');
  const errList = st.errors.slice(0, 20).map((e) => `<div class="row" style="cursor:default">
      <span class="tag warn mono">${esc(t('x.row', { n: e.row }))}</span>
      <div class="row-main"><div class="row-s" style="white-space:normal;color:var(--ink)">${esc(e.msg)}</div></div>
    </div>`).join('');
  return `
  <div class="card pad" style="margin-bottom:12px">
    <div class="kv"><div class="kv-k">${esc(t('x.file'))}</div><div class="kv-v mono">${esc(st.fileName)}</div></div>
    <div class="kv"><div class="kv-k">${esc(t('x.sheet'))}</div><div class="kv-v">${layout}</div></div>
    <div class="kv"><div class="kv-k">${esc(t('flatx.rows'))}</div><div class="kv-v mono">${st.rowCount}</div></div>
    <div class="kv"><div class="kv-k">${esc(t('flatx.items'))}</div><div class="kv-v mono">${st.items.size}</div></div>
    <div class="kv"><div class="kv-k">${esc(t('flatx.newItems'))}</div><div class="kv-v mono">${st.newItems}</div></div>
    <div class="kv"><div class="kv-k">${esc(t('flatx.existItems'))}</div><div class="kv-v mono">${st.existItems}</div></div>
    <div class="kv"><div class="kv-k">${esc(t('flatx.productCols'))}</div><div class="kv-v mono">${st.productCols.length}</div></div>
    <div class="kv"><div class="kv-k">${esc(t('flatx.boms'))}</div><div class="kv-v mono">${st.boms.size}</div></div>
    <div class="kv"><div class="kv-k">${esc(t('flatx.newBoms'))}</div><div class="kv-v mono">${st.newBoms}</div></div>
    <div class="kv"><div class="kv-k">${esc(t('flatx.existBoms'))}</div><div class="kv-v mono">${st.existBoms}</div></div>
    <div class="kv"><div class="kv-k">${esc(t('flatx.lines'))}</div><div class="kv-v mono">${st.lineCount}</div></div>
    ${st.existBoms ? `<div class="kv"><div class="kv-k">${esc(t('flatx.oldTotal'))}</div><div class="kv-v mono" style="color:var(--warn)">${st.oldLines}</div></div>` : ''}
    ${st.dups ? `<div class="kv"><div class="kv-k">${esc(t('flatx.dups'))}</div><div class="kv-v mono">${st.dups}</div></div>` : ''}
    ${st.selfRefs ? `<div class="kv"><div class="kv-k">${esc(t('flatx.self'))}</div><div class="kv-v mono">${st.selfRefs}</div></div>` : ''}
    ${st.noRate ? `<div class="kv"><div class="kv-k">${esc(t('flatx.noRate'))}</div><div class="kv-v mono">${st.noRate}</div></div>` : ''}
    <div class="kv"><div class="kv-k">${esc(t('flatx.errors'))}</div><div class="kv-v mono" style="color:${st.errors.length ? 'var(--danger)' : 'var(--ok)'}">${st.errors.length}</div></div>
  </div>
  <div class="sec-title"><span>${esc(t('flatx.cols'))}</span></div>
  <div class="card pad" style="line-height:2">${st.cols.map((c) => `<span class="tag st">${esc(c.label || t(FLAT_LABEL[c.key]))}</span>`).join(' ')}</div>
  ${st.productCols.length ? `<div class="sec-title"><span>${esc(t('flatx.productCols'))} · ${st.productCols.length}</span></div>
    <div class="list">${prodList}</div>
    ${st.productCols.length > 20 ? `<div class="hint" style="margin-top:6px">${esc(t('flatx.more', { n: st.productCols.length - 20 }))}</div>` : ''}
    <div class="hint" style="margin-top:6px">${esc(t('flatx.productNote'))}</div>` : ''}
  ${st.attrCols.length ? `<div class="sec-title"><span>${esc(t('flatx.attrCols'))}</span></div>
    <div class="card pad"><div style="line-height:2">${st.attrCols.map((a) => `<span class="tag">${esc(a.label)}</span>`).join(' ')}</div></div>` : ''}
  <div class="notice" style="margin-top:12px">${esc(t('flatx.replaceNote'))}</div>
  <div class="notice info" style="margin-top:8px">${esc(t('flatx.fillNote'))}</div>
  ${replaced.length ? `<div class="sec-title"><span>${esc(t('flatx.replaced'))}</span></div>
    <div class="list">${replacedList}</div>
    ${replaced.length > 15 ? `<div class="hint" style="margin-top:6px">${esc(t('flatx.more', { n: replaced.length - 15 }))}</div>` : ''}` : ''}
  ${st.errors.length ? `<div class="sec-title"><span>${esc(t('x.errTitle'))}</span></div>
    <div class="list">${errList}</div>
    ${st.errors.length > 20 ? `<div class="hint" style="margin-top:6px">${esc(t('x.moreErr', { n: st.errors.length - 20 }))}</div>` : ''}
    <div class="hint" style="margin-top:6px">${esc(t('x.errNote'))}</div>` : ''}
  <div class="sec-title"><span>${esc(t('x.preview'))}</span></div>
  <div class="list">${sample}</div>
  <div style="display:flex;gap:10px;margin-top:16px">
    <button class="btn ghost" data-act="flat-cancel" style="flex:0 0 auto;min-width:110px">${esc(t('common.cancel'))}</button>
    <button class="btn" data-act="flat-run" ${st.rowCount ? '' : 'disabled'}>${esc(t('flatx.run', { n: st.items.size, b: st.boms.size }))}</button>
  </div>`;
}

function viewFlatResult() {
  const r = flatResult;
  return `
  <div class="card pad" style="margin-bottom:12px;text-align:center">
    <div style="font-size:34px;font-weight:700;color:var(--navy)">${r.added + r.matched}</div>
    <div style="color:var(--ink-2);font-size:13px">${esc(t('flatx.doneTitle'))}</div>
  </div>
  <div class="card pad">
    <div class="kv"><div class="kv-k">${esc(t('flatx.addedN'))}</div><div class="kv-v mono">${r.added}</div></div>
    <div class="kv"><div class="kv-k">${esc(t('flatx.matchedN'))}</div><div class="kv-v mono">${r.matched}</div></div>
    <div class="kv"><div class="kv-k">${esc(t('flatx.filledN'))}</div><div class="kv-v mono">${r.filled}</div></div>
    <div class="kv"><div class="kv-k">${esc(t('flatx.bomsBuilt'))}</div><div class="kv-v mono">${r.createdBoms + r.replacedBoms}</div></div>
    <div class="kv"><div class="kv-k">${esc(t('flatx.bomsReplaced'))}</div><div class="kv-v mono">${r.replacedBoms}</div></div>
    <div class="kv"><div class="kv-k">${esc(t('flatx.linesWritten'))}</div><div class="kv-v mono">${r.writtenLines}</div></div>
    <div class="kv"><div class="kv-k">${esc(t('x.skippedN'))}</div><div class="kv-v mono" style="color:${r.errors.length ? 'var(--danger)' : 'var(--ok)'}">${r.errors.length}</div></div>
  </div>
  ${r.errors.length ? `<div class="list" style="margin-top:10px">${r.errors.slice(0, 20).map((e) => `<div class="row" style="cursor:default">
      <span class="tag warn mono">${esc(t('x.row', { n: e.row }))}</span>
      <div class="row-main"><div class="row-s" style="white-space:normal;color:var(--ink)">${esc(e.msg)}</div></div></div>`).join('')}</div>` : ''}
  <div style="display:flex;gap:10px;margin-top:16px">
    <button class="btn" data-act="flat-done">${esc(t('flatx.openProducts'))}</button>
  </div>`;
}

async function runFlatImport() {
  const st = flatState;
  if (!st || !st.rowCount) return;
  const now = new Date().toISOString();
  const byCode = new Map();
  Array.from(ITEMS.values()).forEach((it) => byCode.set(normalize(it.code), it));
  const itemIdByKey = new Map();
  const newCats = new Set();
  let added = 0, matched = 0, filled = 0;
  for (const [key, v] of st.items) {
    const existing = byCode.get(key);
    if (existing) {
      const merged = Object.assign({}, existing);
      let changed = false, gotField = false;
      if (merged.deleted) { merged.deleted = 0; merged.deletedAt = null; changed = true; }
      const fill = (f, val) => {
        if (!val) return;
        if (String(merged[f] == null ? '' : merged[f]).trim()) return;
        merged[f] = val; changed = true; gotField = true;
      };
      fill('cost', v.cost); fill('supplier', v.supplier); fill('category', v.category);
      fill('uom', v.uom); fill('description', v.description); fill('name', v.description);
      Object.keys(v.fields || {}).forEach((f) => fill(f, v.fields[f]));
      if (v.attrs && Object.keys(v.attrs).length) {
        const attrs = Object.assign({}, merged.attrs || {});
        let gotAttr = false;
        Object.keys(v.attrs).forEach((a) => { if (!attrs[a]) { attrs[a] = v.attrs[a]; gotAttr = true; } });
        if (gotAttr) { merged.attrs = attrs; changed = true; }
      }
      if (changed) { merged.updatedAt = now; await DB.putRec('items', merged); ITEMS.set(merged.id, merged); byCode.set(key, merged); }
      if (gotField) filled++;
      matched++;
      itemIdByKey.set(key, merged.id);
      if (v.category) newCats.add(v.category);
    } else {
      const rec = Object.assign(blankItem(), {
        id: uid(), createdAt: now, updatedAt: now, deleted: 0, deletedAt: null,
        photoIds: [], installPhotoIds: [], attrs: {}
      });
      rec.code = v.code;
      rec.name = v.description || v.code;
      rec.description = v.description || '';
      rec.uom = v.uom || '';
      rec.category = v.category || '';
      rec.supplier = v.supplier || '';
      rec.cost = v.cost || '';
      Object.keys(v.fields || {}).forEach((f) => { if (v.fields[f] && !String(rec[f] || '').trim()) rec[f] = v.fields[f]; });
      rec.attrs = Object.assign({}, v.attrs || {});
      rec.status = 'active';
      await DB.putRec('items', rec);
      ITEMS.set(rec.id, rec);
      byCode.set(key, rec);
      itemIdByKey.set(key, rec.id);
      added++;
      if (v.category) newCats.add(v.category);
    }
  }
  const existingCats = new Set(CATS.map((c) => c.name));
  for (const c of newCats) {
    if (!existingCats.has(c)) await DB.putRec('categories', { id: uid(), name: c, createdAt: now });
  }
  let createdBoms = 0, replacedBoms = 0, writtenLines = 0;
  for (const b of st.bomList) {
    let model = b.modelId ? MODELS.get(b.modelId) : null;
    if (!model) model = Array.from(MODELS.values()).find((m) => normalize(m.code) === normalize(b.code)) || null;
    if (!model) {
      model = { id: uid(), code: b.code, name: b.name || '', customer: '', notes: '', createdAt: now, updatedAt: now, deleted: 0 };
      createdBoms++;
    } else {
      model = Object.assign({}, model, { updatedAt: now, deleted: 0 });
      if (!model.name && b.name) model.name = b.name;
      replacedBoms++;
    }
    await DB.putRec('models', model);
    MODELS.set(model.id, model);
    const old = await loadBom(model.id);
    for (const l of old) await DB.delRec('bom', l.id);
    const src = st.boms.get(normalize(b.code));
    const lines = [];
    let sort = 0;
    if (src) {
      for (const [lk, l] of src.lines) {
        const itemId = itemIdByKey.get(lk) || (byCode.get(lk) || {}).id;
        if (!itemId) continue;
        lines.push({
          id: uid(), modelId: model.id, parentId: null, kind: 'item', itemId, label: '',
          qty: l.qty, uom: l.uom || '', station: '', sort: ++sort, createdAt: now, updatedAt: now
        });
      }
    }
    if (lines.length) await DB.putMany('bom', lines);
    writtenLines += lines.length;
    await loadBom(model.id);
  }
  flatResult = {
    added, matched, filled, createdBoms, replacedBoms, writtenLines,
    errors: st.errors, dups: st.dups, selfRefs: st.selfRefs, noRate: st.noRate
  };
  flatState = null;
  await reload();
  toast(t('flatx.done', { a: added, u: matched, b: createdBoms + replacedBoms, l: writtenLines }));
  render();
}

/* ---------- events ---------- */
document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const act = el.getAttribute('data-act');
  const id = el.getAttribute('data-id');
  if (act === 'go') { const to = el.getAttribute('data-to'); if (to === 'new') formState = null; go(to); }
  else if (act === 'back') { if (history.length > 1) history.back(); else go('items'); }
  else if (act === 'open') { go('item/' + id); }
  else if (act === 'lang') { await setLanguage(getLang() === 'ar' ? 'en' : 'ar'); }
  else if (act === 'setlang') { await setLanguage(el.getAttribute('data-v')); }
  else if (act === 'status') {
    const v = el.getAttribute('data-v');
    if (v === 'deleted') { state.showDeleted = !state.showDeleted; }
    else { state.status = v; state.showDeleted = false; }
    state.limit = 40;
    renderAppbar(); $('#view').innerHTML = viewItems(); hydratePhotos($('#view'));
  }
  else if (act === 'more') { state.limit += 40; $('#listArea').innerHTML = listHTML(); hydratePhotos($('#listArea')); }
  else if (act === 'clearSearch') { state.q = ''; const s = $('#searchInput'); if (s) s.value = ''; $('#listArea').innerHTML = listHTML(); hydratePhotos($('#listArea')); }
  else if (act === 'delete') {
    showModal({ title: t('common.delete'), body: (ITEMS.get(id) || {}).name || '', actions: [
      { label: t('common.cancel'), cls: 'ghost' },
      { label: t('common.delete'), cls: 'danger', onClick: async () => {
        const it = ITEMS.get(id); if (!it) return;
        it.deleted = 1; it.deletedAt = new Date().toISOString(); it.updatedAt = it.deletedAt;
        await DB.putRec('items', it); await reload(); toast(t('toast.deleted')); go('items');
      } }
    ] });
  }
  else if (act === 'restore') {
    const it = ITEMS.get(id); if (!it) return;
    it.deleted = 0; it.deletedAt = null; it.updatedAt = new Date().toISOString();
    await DB.putRec('items', it); await reload(); toast(t('toast.restored')); render();
  }
  else if (act === 'delphoto') {
    const itemId = el.getAttribute('data-item');
    const it = ITEMS.get(itemId); if (!it) return;
    showModal({ title: t('common.delete'), body: '', actions: [
      { label: t('common.cancel'), cls: 'ghost' },
      { label: t('common.delete'), cls: 'danger', onClick: async () => {
        await DB.delRec('photos', id); urlCache.delete(id);
        it.photoIds = (it.photoIds || []).filter((p) => p !== id);
        it.installPhotoIds = (it.installPhotoIds || []).filter((p) => p !== id);
        it.updatedAt = new Date().toISOString();
        await DB.putRec('items', it); await reload(); toast(t('toast.photoDeleted')); render();
      } }
    ] });
  }
  else if (act === 'addattr') {
    const kn = $('#attrNewName'), vn = $('#attrNewVal');
    const k = kn ? kn.value.trim() : '';
    const v = vn ? vn.value.trim() : '';
    if (!k) { toast(t('attr.errName')); return; }
    syncFormToState();
    formState.item.attrs = Object.assign({}, formState.item.attrs || {}, { [k]: v });
    $('#view').innerHTML = viewForm(); hydratePhotos($('#view'));
  }
  else if (act === 'rmattr') {
    syncFormToState();
    const k = el.getAttribute('data-k');
    const a = Object.assign({}, formState.item.attrs || {}); delete a[k];
    formState.item.attrs = a;
    $('#view').innerHTML = viewForm(); hydratePhotos($('#view'));
  }
  else if (act === 'addphoto') { const kind = el.getAttribute('data-kind'); const inp = $('#photoInput' + (kind === 'install' ? 'Install' : 'Item')); if (inp) inp.click(); }
  else if (act === 'rmphoto') { syncFormToState(); formState.removed.push(id); $('#view').innerHTML = viewForm(); hydratePhotos($('#view')); }
  else if (act === 'rmpending') {
    const p = formState.newPhotos.find((x) => x.tmpId === id);
    if (p) { URL.revokeObjectURL(p.url); formState.newPhotos = formState.newPhotos.filter((x) => x.tmpId !== id); }
    syncFormToState();
    $('#view').innerHTML = viewForm(); hydratePhotos($('#view'));
  }
  else if (act === 'export') { await exportBackup(); }
  else if (act === 'export-photos') { await exportPhotos(); }
  else if (act === 'addmodelphoto') { const inp = $('#modelPhotoInput'); if (inp) inp.click(); }
  else if (act === 'delmodelphoto') {
    const m = MODELS.get(state.productId); if (!m) return;
    showModal({ title: t('common.delete'), body: '', actions: [
      { label: t('common.cancel'), cls: 'ghost' },
      { label: t('common.delete'), cls: 'danger', onClick: async () => {
        await DB.delRec('photos', id); urlCache.delete(id);
        m.photoIds = (m.photoIds || []).filter((p) => p !== id);
        m.updatedAt = new Date().toISOString();
        await DB.putRec('models', m); await reload(); toast(t('toast.photoDeleted')); render();
      } }
    ] });
  }
  else if (act === 'addmodelattr') {
    const m = MODELS.get(state.productId); if (!m) return;
    const k = (($('#modelAttrName') || {}).value || '').trim();
    const v = (($('#modelAttrVal') || {}).value || '').trim();
    if (!k) { toast(t('attr.errName')); return; }
    m.attrs = Object.assign({}, m.attrs || {}, { [k]: v });
    m.updatedAt = new Date().toISOString();
    await DB.putRec('models', m); await reload(); toast(t('form.saved')); render();
  }
  else if (act === 'delmodelattr') {
    const m = MODELS.get(state.productId); if (!m) return;
    const a = Object.assign({}, m.attrs || {}); delete a[el.getAttribute('data-k')];
    m.attrs = a; m.updatedAt = new Date().toISOString();
    await DB.putRec('models', m); await reload(); render();
  }
  else if (act === 'import') { $('#importInput').click(); }
  else if (act === 'install') {
    if (deferredInstall) { deferredInstall.prompt(); deferredInstall = null; }
    else showModal({ title: t('app.title'), body: 'iPhone (Safari): زر المشاركة ← إضافة إلى الشاشة الرئيسية.\nAndroid (Chrome): ⋮ ← تثبيت التطبيق.', actions: [{ label: t('common.close'), cls: '' }] });
  }
  else if (act === 'wipe') {
    showModal({ title: t('set.wipe'), body: t('set.wipeBody'), actions: [
      { label: t('common.cancel'), cls: 'ghost' },
      { label: t('common.delete'), cls: 'danger', onClick: async () => {
        await DB.clearStore('items'); await DB.clearStore('photos'); await DB.clearStore('categories'); await DB.clearStore('meta');
        await DB.clearStore('models'); await DB.clearStore('bom'); BOM.clear();
        await DB.setMeta('seeded', 1); urlCache.clear(); await reload(); toast(t('set.wiped')); go('dashboard');
      } }
    ] });
  }
  else if (act === 'addcat') {
    showModal({ title: t('cat.add'), input: { label: t('cat.name'), ph: 'كهرباء', value: '' }, actions: [
      { label: t('common.cancel'), cls: 'ghost' },
      { label: t('common.save'), cls: '', onClick: async (val) => {
        const name = (val || '').trim(); if (!name) return;
        await DB.putRec('categories', { id: uid(), name, createdAt: new Date().toISOString() });
        await reload(); toast(t('cat.added')); render();
      } }
    ] });
  }
  else if (act === 'excel-import') { const inp = $('#excelInput'); if (inp) inp.click(); else { go('settings'); setTimeout(() => { const i2 = $('#excelInput'); if (i2) i2.click(); }, 150); } }
  else if (act === 'flat-import') { const inp = $('#flatExcelInput'); if (inp) inp.click(); else { go('settings'); setTimeout(() => { const i2 = $('#flatExcelInput'); if (i2) i2.click(); }, 150); } }
  else if (act === 'flat-run') { await runFlatImport(); }
  else if (act === 'flat-cancel') { flatState = null; flatResult = null; go('settings'); }
  else if (act === 'flat-done') { flatResult = null; state.pq = ''; go('products'); }
  else if (act === 'excel-template') { downloadTemplate(); }
  else if (act === 'excel-export') { exportItems(); }
  else if (act === 'exportbom') { exportBom(el.getAttribute('data-id') || state.productId); }
  else if (act === 'import-run') { await runImport(); }
  else if (act === 'import-cancel') { importState = null; importResult = null; go('settings'); }
  else if (act === 'import-done') { importResult = null; go('items'); }
  else if (act === 'goproduct') { go('product/' + el.getAttribute('data-id')); }
  else if (act === 'addproduct') { openProductSheet({}); }
  else if (act === 'editproduct') { openProductSheet({ model: MODELS.get(el.getAttribute('data-id')) }); }
  else if (act === 'clearProdSearch') { state.pq = ''; const ps = $('#prodSearch'); if (ps) ps.value = ''; const pa = $('#prodArea'); if (pa) { pa.innerHTML = prodListHTML(); hydratePhotos(pa); } }
  else if (act === 'bomimport') { const bi = $('#bomExcelInput'); if (bi) bi.click(); }
  else if (act === 'bulkimport') { const bi = $('#bulkExcelInput'); if (bi) bi.click(); }
  else if (act === 'bulkx-run') { await runBulkImport(); }
  else if (act === 'bulkx-cancel') { bulkState = null; modalRoot.innerHTML = ''; }
  else if (act === 'bomx-run') { await runBomImport(); }
  else if (act === 'bomx-cancel') { bomxState = null; modalRoot.innerHTML = ''; }
  else if (act === 'delproduct') {
    const m = MODELS.get(el.getAttribute('data-id'));
    if (!m) return;
    showModal({ title: t('products.deleteProduct'), body: t('products.deleteBody'), actions: [
      { label: t('common.cancel'), cls: 'ghost' },
      { label: t('common.delete'), cls: 'danger', onClick: async () => {
        const lines = await loadBom(m.id);
        for (const l of lines) await DB.delRec('bom', l.id);
        await DB.delRec('models', m.id);
        MODELS.delete(m.id); BOM.delete(m.id);
        toast(t('toast.deleted')); go('products');
      } }
    ] });
  }
  else if (act === 'toggle') {
    const gid = el.getAttribute('data-id');
    if (state.collapsed.has(gid)) state.collapsed.delete(gid); else state.collapsed.add(gid);
    render();
  }
  else if (act === 'addline') { openLineSheet({ modelId: state.productId, parentId: el.getAttribute('data-parent') || null, kind: 'item' }); }
  else if (act === 'addgroup') { openLineSheet({ modelId: state.productId, parentId: el.getAttribute('data-parent') || null, kind: 'group' }); }
  else if (act === 'editline') {
    const lid = el.getAttribute('data-id');
    const l = bomLines(state.productId).find((x) => x.id === lid);
    if (l) openLineSheet({ modelId: state.productId, line: l, kind: l.kind });
  }
  else if (act === 'gocat') { state.fCat = el.getAttribute('data-cat'); state.showDeleted = false; state.status = 'all'; state.limit = 40; go('items'); }
});

document.addEventListener('input', (e) => {
  const pel = e.target.closest('[data-act="psearch"]');
  if (pel) {
    state.pq = pel.value;
    const pa = $('#prodArea');
    if (pa) { pa.innerHTML = prodListHTML(); hydratePhotos(pa); }
    return;
  }
  const el = e.target.closest('[data-act="search"]');
  if (!el) return;
  state.q = el.value;
  state.limit = 40;
  const area = $('#listArea');
  if (area) { area.innerHTML = listHTML(); hydratePhotos(area); }
});
document.addEventListener('change', (e) => {
  const t2 = e.target;
  if ((t2.id === 'photoInputItem' || t2.id === 'photoInputInstall') && t2.files && t2.files.length) {
    const kind = t2.getAttribute('data-kind') || 'item';
    const files = Array.from(t2.files);
    t2.value = '';
    (async () => {
      syncFormToState();
      for (const f of files) {
        try {
          const blob = await compressImage(f);
          formState.newPhotos.push({ tmpId: uid(), kind, blob, url: URL.createObjectURL(blob) });
        } catch (err) { toast('image error'); }
      }
      $('#view').innerHTML = viewForm(); hydratePhotos($('#view'));
      toast(t('toast.photoAdded'));
    })();
  }
  if (t2.id === 'modelPhotoInput' && t2.files && t2.files.length) {
    const files = Array.from(t2.files);
    t2.value = '';
    (async () => {
      const m = MODELS.get(state.productId);
      if (!m) return;
      const now = new Date().toISOString();
      let added = 0;
      for (const f of files) {
        try {
          const blob = await compressImage(f);
          const pid = uid();
          await DB.putRec('photos', { id: pid, itemId: null, modelId: m.id, kind: 'model', mime: blob.type || 'image/jpeg', blob, createdAt: now });
          m.photoIds = (m.photoIds || []).concat(pid);
          added++;
        } catch (err) { toast('image error'); }
      }
      if (added) {
        m.updatedAt = now;
        await DB.putRec('models', m);
        await reload();
        toast(t('toast.photoAdded'));
        render();
      }
    })();
  }
  if ((t2.id === 'detailPhotoItem' || t2.id === 'detailPhotoInstall') && t2.files && t2.files.length) {
    const kind = t2.id === 'detailPhotoInstall' ? 'install' : 'item';
    const files = Array.from(t2.files);
    t2.value = '';
    (async () => {
      const it = ITEMS.get(state.id);
      if (!it) return;
      const now = new Date().toISOString();
      let added = 0;
      for (const f of files) {
        try {
          const blob = await compressImage(f);
          const pid = uid();
          await DB.putRec('photos', { id: pid, itemId: it.id, kind, mime: blob.type || 'image/jpeg', blob, createdAt: now });
          if (kind === 'install') it.installPhotoIds = (it.installPhotoIds || []).concat(pid);
          else it.photoIds = (it.photoIds || []).concat(pid);
          added++;
        } catch (err) { toast('image error'); }
      }
      if (added) {
        it.updatedAt = now;
        await DB.putRec('items', it);
        await reload();
        toast(t('toast.photoAdded'));
        render();
      }
    })();
  }
  if (t2.id === 'importInput' && t2.files && t2.files[0]) { importBackup(t2.files[0]); t2.value = ''; }
  if (t2.id === 'excelInput' && t2.files && t2.files[0]) { const f = t2.files[0]; t2.value = ''; handleExcelFile(f); }
  if (t2.id === 'flatExcelInput' && t2.files && t2.files[0]) { const f = t2.files[0]; t2.value = ''; handleSheetFile(f); }
  if (t2.id === 'bomExcelInput' && t2.files && t2.files[0]) { const f = t2.files[0]; t2.value = ''; handleBomFile(f); }
  if (t2.id === 'bulkExcelInput' && t2.files && t2.files[0]) { const f = t2.files[0]; t2.value = ''; handleBulkFile(f); }
  if (t2.matches('[data-act="fcat"]')) { state.fCat = t2.value; state.limit = 40; $('#listArea').innerHTML = listHTML(); hydratePhotos($('#listArea')); }
  if (t2.matches('[data-act="fstation"]')) { state.fStation = t2.value; state.limit = 40; $('#listArea').innerHTML = listHTML(); hydratePhotos($('#listArea')); }
});
document.addEventListener('submit', async (e) => {
  if (e.target.id !== 'itemForm') return;
  e.preventDefault();
  await saveItem();
});

async function setLanguage(l) {
  setLang(l);
  localStorage.setItem('fic.lang', l);
  renderShell();
  render();
  if (state.view === 'settings') fillStorage();
}

/* ---------- boot ---------- */
async function boot() {
  window.__ficRepair = repairAndReload;
  let step = 'lang';
  try {
    let lang = 'ar';
    try { lang = localStorage.getItem('fic.lang') || 'ar'; } catch (e) {}
    setLang(lang);
    step = 'db';
    await DB.openDB();
    step = 'seed';
    try { await seedIfEmpty(); await seedBuses(); } catch (e) { try { console.error('FIC seed', e); } catch (x) {} }
    step = 'load';
    await reload();
    step = 'render';
    renderShell();
    window.addEventListener('hashchange', route);
    window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredInstall = e; });
    route();
    window.__ficBooted = true;
    const info = DB.storageInfo();
    if (info.backend !== 'idb') showStorageBanner(info);
    step = 'sw';
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js').then((reg) => { try { reg.update(); } catch (e) {} }).catch(() => {});
    }
  } catch (err) {
    bootFail(err, step);
  }
}
boot();
