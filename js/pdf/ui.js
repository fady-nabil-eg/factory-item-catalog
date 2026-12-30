/* Export screen: pick what to print, set the few options that matter, build,
   preview, download. All of it runs on the device. */

import * as DB from '../db.js';
import { t, getLang } from '../i18n.js';
import { generatePdf, estimate } from './browser.js';

const S = {
  mode: 'full',
  modelId: '',
  systemId: '',
  itemId: '',
  detail: 'full',
  includeCommercial: false,
  imagesPerItem: 2,
  company: '',
  title: '',
  revision: '',
  busy: false,
  result: null,
  error: '',
  progress: null,
  models: [],
  items: [],
  bom: []
};

let wired = false;

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const MODES = [
  ['full', 'pdf.mode.full', 'pdf.mode.fullHint'],
  ['model', 'pdf.mode.model', 'pdf.mode.modelHint'],
  ['system', 'pdf.mode.system', 'pdf.mode.systemHint'],
  ['parts', 'pdf.mode.parts', 'pdf.mode.partsHint'],
  ['item', 'pdf.mode.item', 'pdf.mode.itemHint']
];

function treeStats(model) {
  const lines = S.bom.filter((l) => l && l.modelId === model.id);
  const items = new Set(lines.filter((l) => l.itemId).map((l) => l.itemId));
  return { n: items.size, l: lines.length, g: lines.filter((l) => l.kind === 'group').length };
}

function money(bytes) {
  return bytes > 1048576 ? (bytes / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(bytes / 1024)) + ' KB';
}

export function view() {
  const needModel = S.mode === 'model' || S.mode === 'system';
  const needItem = S.mode === 'item';
  const model = S.models.find((m) => m.id === S.modelId) || S.models[0];
  const systems = model ? systemsOf(model.id) : [];

  const modeRows = MODES.map(([id, labelKey, hintKey]) => `
    <label class="pdf-opt${S.mode === id ? ' on' : ''}">
      <input type="radio" name="pdfMode" value="${id}" ${S.mode === id ? 'checked' : ''}>
      <span class="pdf-opt-body">
        <span class="pdf-opt-t">${esc(t(labelKey))}</span>
        <span class="pdf-opt-h">${esc(t(hintKey))}</span>
      </span>
    </label>`).join('');

  const modelSelect = needModel ? `
    <div class="field">
      <label for="pdfModel">${esc(t('pdf.pickModel'))}</label>
      <select id="pdfModel">${S.models.map((m) => {
        const st = treeStats(m);
        return `<option value="${esc(m.id)}" ${m.id === (model && model.id) ? 'selected' : ''}>${esc(`${m.code || ''}${m.name ? ' — ' + m.name : ''} · ${st.n}`)}</option>`;
      }).join('') || `<option value="">${esc(t('pdf.noModels'))}</option>`}</select>
      ${model ? `<div class="hint">${esc(t('pdf.treeSize', treeStats(model)))}</div>` : ''}
    </div>` : '';

  const systemSelect = S.mode === 'system' ? `
    <div class="field">
      <label for="pdfSystem">${esc(t('pdf.pickSystem'))}</label>
      <select id="pdfSystem">${systems.map((s) => `<option value="${esc(s.id)}" ${s.id === S.systemId ? 'selected' : ''}>${esc(s.label)}</option>`).join('') || `<option value="">${esc(t('pdf.noSystems'))}</option>`}</select>
    </div>` : '';

  const itemField = needItem ? `
    <div class="field">
      <label for="pdfItem">${esc(t('pdf.pickItem'))}</label>
      <input id="pdfItem" list="pdfItemList" value="${esc(S.itemId)}" placeholder="${esc(t('pdf.pickItemHint'))}" autocomplete="off">
      <datalist id="pdfItemList">${S.items.slice(0, 4000).map((i) => `<option value="${esc(i.code)}">${esc((i.altName || i.name || '').slice(0, 60))}</option>`).join('')}</datalist>
    </div>` : '';

  const result = S.result ? `
    <div class="card pad pdf-result">
      <div class="pdf-res-head">
        <span class="pdf-dot ok"></span>
        <b>${esc(t('pdf.done'))}</b>
      </div>
      ${S.result.scopeName ? `<div class="kv"><div class="kv-k">${esc(t('pdf.scopeTree'))}</div><div class="kv-v" style="font-size:12px">${esc(S.result.scopeName)}</div></div>` : ''}
      <div class="kv"><div class="kv-k">${esc(t('pdf.pages'))}</div><div class="kv-v mono">${S.result.pages}</div></div>
      <div class="kv"><div class="kv-k">${esc(t('pdf.size'))}</div><div class="kv-v mono">${money(S.result.bytes.length)}</div></div>
      <div class="kv"><div class="kv-k">${esc(t('pdf.bookmarks'))}</div><div class="kv-v mono">${S.result.bookmarks}</div></div>
      <div class="kv"><div class="kv-k">${esc(t('pdf.time'))}</div><div class="kv-v mono">${(S.result.ms / 1000).toFixed(1)}s</div></div>
      ${S.result.dropped ? `<div class="notice warn" style="margin-top:10px">${esc(t('pdf.dropped', { n: S.result.dropped }))}</div>` : ''}
      ${(S.result.warnings || []).map((w) => `<div class="notice warn" style="margin-top:8px">${esc(w)}</div>`).join('')}
      <div class="pdf-actions">
        <button class="btn" data-pdf="preview">${esc(t('pdf.preview'))}</button>
        <button class="btn ghost" data-pdf="download">${esc(t('pdf.download'))}</button>
      </div>
      <div class="hint">${esc(t('pdf.filename'))}: <span class="mono" dir="ltr">${esc(S.result.filename)}</span></div>
    </div>` : '';

  const progress = S.busy ? `
    <div class="card pad pdf-progress">
      <div class="pdf-prog-row"><span class="pdf-spin"></span><span id="pdfPhase">${esc(phaseLabel(S.progress))}</span></div>
      <div class="pdf-bar"><i id="pdfBar" style="width:${S.progress && S.progress.pct ? S.progress.pct : 6}%"></i></div>
      <div class="hint">${esc(t('pdf.keepOpen'))}</div>
    </div>` : '';

  return `
    <div class="notice info">${esc(t('pdf.intro'))}</div>
    <div class="sec-title"><span>${esc(t('pdf.what'))}</span></div>
    <div class="card pad pdf-modes">${modeRows}</div>
    ${(modelSelect || systemSelect || itemField) ? `<div class="card pad">${modelSelect}${systemSelect}${itemField}</div>` : ''}
    <div class="sec-title"><span>${esc(t('pdf.options'))}</span></div>
    <div class="card pad">
      <div class="field">
        <label>${esc(t('pdf.detail'))}</label>
        <div class="pdf-seg">
          <button class="btn ${S.detail === 'full' ? '' : 'ghost'}" data-pdf="detail" data-v="full">${esc(t('pdf.detailFull'))}</button>
          <button class="btn ${S.detail === 'compact' ? '' : 'ghost'}" data-pdf="detail" data-v="compact">${esc(t('pdf.detailCompact'))}</button>
        </div>
        <div class="hint">${esc(t('pdf.detailHint'))}</div>
      </div>
      <label class="pdf-check">
        <input type="checkbox" id="pdfCommercial" ${S.includeCommercial ? 'checked' : ''}>
        <span>${esc(t('pdf.commercial'))}</span>
      </label>
      <div class="hint" style="margin:-4px 0 12px">${esc(t('pdf.commercialHint'))}</div>
      <div class="field">
        <label for="pdfImages">${esc(t('pdf.images'))}</label>
        <select id="pdfImages">
          ${[0, 1, 2].map((n) => `<option value="${n}" ${S.imagesPerItem === n ? 'selected' : ''}>${n === 0 ? esc(t('pdf.imagesNone')) : n}</option>`).join('')}
        </select>
      </div>
      <div class="field">
        <label for="pdfCompany">${esc(t('pdf.company'))}</label>
        <input id="pdfCompany" value="${esc(S.company)}" placeholder="${esc(t('pdf.companyHint'))}" autocomplete="off">
      </div>
      <div class="field">
        <label for="pdfTitle">${esc(t('pdf.title'))}</label>
        <input id="pdfTitle" value="${esc(S.title)}" placeholder="Bus Technical Catalog" autocomplete="off">
      </div>
      <div class="field">
        <label for="pdfRev">${esc(t('pdf.revision'))}</label>
        <input id="pdfRev" value="${esc(S.revision)}" placeholder="${esc(t('pdf.revisionHint'))}" autocomplete="off">
      </div>
    </div>
    ${S.error ? `<div class="notice danger">${esc(S.error)}</div>` : ''}
    ${progress}
    <button class="btn block" data-pdf="run" ${S.busy ? 'disabled' : ''}>${esc(S.busy ? t('pdf.working') : t('pdf.run'))}</button>
    <div class="hint" style="margin-top:8px" id="pdfEstimate">${esc(t('pdf.estimate', { n: S.estimate == null ? '—' : S.estimate }))}</div>
    ${result}`;
}

function systemsOf(modelId) {
  const lines = S.bom.filter((l) => l && l.modelId === modelId);
  const groups = lines.filter((l) => l.kind === 'group' && !l.parentId);
  const out = groups.map((g) => ({ id: g.id, label: g.label || g.id }));
  if (lines.some((l) => !l.parentId && l.kind !== 'group')) out.push({ id: '', label: t('pdf.looseItems') });
  return out;
}

function phaseLabel(p) {
  if (!p) return t('pdf.phase.start');
  const map = {
    'loading-engine': t('pdf.phase.engine'),
    'loading-fonts': t('pdf.phase.fonts'),
    'reading-data': t('pdf.phase.data'),
    measuring: t('pdf.phase.measure'),
    rendering: t('pdf.phase.render'),
    section: t('pdf.phase.section', { s: p.section || '' })
  };
  return map[p.phase] || t('pdf.phase.render');
}

function setProgress(p) {
  S.progress = p;
  const phase = document.getElementById('pdfPhase');
  if (phase) phase.textContent = phaseLabel(p);
  const bar = document.getElementById('pdfBar');
  if (bar) {
    const base = { 'loading-engine': 8, 'loading-fonts': 14, 'reading-data': 20, measuring: 32, rendering: 48, section: 60 }[p.phase];
    let pct = p.pct;
    if (pct == null && base != null) pct = base;
    if (p.phase === 'section' && p.total) pct = 48 + Math.round((p.index / p.total) * 46);
    if (pct != null) bar.style.width = Math.min(97, pct) + '%';
  }
}

function refresh() {
  const v = document.getElementById('view');
  if (!v) return;
  v.innerHTML = view();
  mount(v);
}

export async function mount(root) {
  if (!root) root = document.getElementById('view');
  if (!root) return;

  if (!S.models.length || !S.items.length) {
    const [models, items, bom] = await Promise.all([DB.getAll('models'), DB.getAll('items'), DB.getAll('bom')]);
    S.models = models.filter((m) => m && !m.deleted);
    S.items = items.filter((i) => i && !i.deleted).sort((a, b) => String(a.code).localeCompare(String(b.code)));
    S.bom = bom;
    if (!S.modelId && S.models[0]) S.modelId = S.models[0].id;
    if (!S.systemId) {
      const sys = systemsOf(S.modelId);
      if (sys[0]) S.systemId = sys[0].id;
    }
    if (!S.itemId && S.items[0]) S.itemId = S.items[0].code;
    refresh();
    return;
  }

  root.addEventListener('change', (e) => {
    const el = e.target;
    if (el.name === 'pdfMode') { S.mode = el.value; S.result = null; S.error = ''; refresh(); return; }
    if (el.id === 'pdfModel') {
      S.modelId = el.value;
      const sys = systemsOf(S.modelId);
      S.systemId = sys[0] ? sys[0].id : '';
      refresh();
      return;
    }
    if (el.id === 'pdfSystem') { S.systemId = el.value; refreshEstimate(); return; }
    if (el.id === 'pdfImages') { S.imagesPerItem = Number(el.value) || 0; return; }
    if (el.id === 'pdfCommercial') { S.includeCommercial = el.checked; return; }
    if (el.id === 'pdfCompany') { S.company = el.value; return; }
    if (el.id === 'pdfTitle') { S.title = el.value; return; }
    if (el.id === 'pdfRev') { S.revision = el.value; return; }
    if (el.id === 'pdfItem') { S.itemId = el.value; return; }
  });

  root.addEventListener('input', (e) => {
    const el = e.target;
    if (el.id === 'pdfCompany') S.company = el.value;
    if (el.id === 'pdfTitle') S.title = el.value;
    if (el.id === 'pdfRev') S.revision = el.value;
    if (el.id === 'pdfItem') S.itemId = el.value;
  });

  root.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-pdf]');
    if (!btn) return;
    const act = btn.getAttribute('data-pdf');
    if (act === 'detail') { S.detail = btn.getAttribute('data-v'); refresh(); return; }
    if (act === 'preview') { if (S.result) window.open(S.result.url, '_blank'); return; }
    if (act === 'download') {
      if (!S.result) return;
      const a = document.createElement('a');
      a.href = S.result.url;
      a.download = S.result.filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      return;
    }
    if (act === 'run') { await run(); }
  });

  // estimate, quietly
  refreshEstimate();
}

async function refreshEstimate() {
  try {
    const n = await estimate({ mode: S.mode, modelId: S.modelId, systemId: S.systemId, detail: S.detail });
    S.estimate = n;
    const el = document.getElementById('pdfEstimate');
    if (el) el.textContent = t('pdf.estimate', { n });
  } catch (err) { /* an estimate is not worth an error */ }
}

async function run() {
  if (S.busy) return;
  S.busy = true;
  S.error = '';
  S.result = null;
  S.progress = { phase: 'loading-engine' };
  refresh();
  try {
    const res = await generatePdf({
      mode: S.mode,
      modelId: S.modelId,
      systemId: S.systemId,
      itemId: itemIdOf(S.itemId),
      detail: S.detail,
      includeCommercial: S.includeCommercial,
      imagesPerItem: S.imagesPerItem,
      company: S.company,
      title: S.title,
      revision: S.revision
    }, (p) => setProgress(p));
    S.result = res;
    S.busy = false;
    refresh();
  } catch (err) {
    S.busy = false;
    const msg = String((err && err.message) || err);
    S.error = /EMPTY_CATALOG/.test(msg) ? t('pdf.errEmpty')
      : /LIB_LOAD_FAILED/.test(msg) ? t('pdf.errLib')
        : /FONT/.test(msg) ? t('pdf.errFont')
          : t('pdf.errGeneric') + ' ' + msg;
    refresh();
  }
}

function itemIdOf(codeOrId) {
  if (!codeOrId) return '';
  const byCode = S.items.find((i) => i.code === codeOrId);
  if (byCode) return byCode.id;
  const byId = S.items.find((i) => i.id === codeOrId);
  return byId ? byId.id : codeOrId;
}
