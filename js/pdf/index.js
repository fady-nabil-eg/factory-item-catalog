/* Catalog assembly: turns stored data into a finished PDF.
   Runs the layout twice (a measuring pass, then the real one) so the table of
   contents can print real page numbers and the PDF gets a real bookmark tree. */

import { Doc, A4, PALETTE, fmtDate, clean } from './core.js';
import { buildCatalog, modelItems } from './model.js';
import * as S from './sections.js';

export const MODES = ['full', 'model', 'system', 'parts', 'item'];

const FONT_KEYS = ['reg', 'med', 'semi', 'bold'];

async function embedFonts(lib, pdf, fontBytes) {
  const out = {};
  for (const k of FONT_KEYS) {
    const bytes = fontBytes[k];
    if (!bytes) throw new Error('FONT_MISSING:' + k);
    out[k] = await pdf.embedFont(bytes, { subset: true });
  }
  return out;
}

/** Sequential page number for a page index (cover and other unnumbered pages count 0). */
function pageNumbers(pages) {
  const out = [];
  let n = 0;
  pages.forEach((p, i) => { if (p.numbered) n++; out[i] = p.numbered ? n : null; });
  return out;
}

/**
 * @param {object} o
 * @param {object} o.lib        pdf-lib namespace
 * @param {object} o.fontkit    @pdf-lib/fontkit
 * @param {object} o.fontBytes  { reg, med, semi, bold } Uint8Array
 * @param {object} o.data       { items, categories, models, bom }
 * @param {object} o.options    see resolveOptions()
 * @param {object} o.images     { get(photoId) -> Promise<{bytes,mime,width,height}|null> }
 * @param {object} o.logo       optional { bytes, mime, width, height }
 * @param {function} o.onProgress
 */
export async function renderCatalog({ lib, fontkit, fontBytes, data, options = {}, images, logo = null, onProgress }) {
  const t0 = Date.now();
  const opts = resolveOptions(options);
  const cat = buildCatalog({
    items: data.items || [],
    categories: data.categories || [],
    models: data.models || [],
    bom: data.bom || [],
    options: opts
  });
  const report = (phase, extra = {}) => { if (onProgress) { try { onProgress(Object.assign({ phase }, extra)); } catch (e) {} } };

  if (!cat.items.length) throw new Error('EMPTY_CATALOG');

  /* image resolution: metadata always, bytes only in the real pass */
  const metaCache = new Map();
  const embedCache = new Map();
  const measure = async (pid) => {
    if (!pid) return null;
    if (metaCache.has(pid)) return metaCache.get(pid);
    let m = null;
    try { m = await images.get(pid); } catch (e) { m = null; }
    metaCache.set(pid, m);
    return m;
  };

  const plan = buildPlan(cat, opts);

  /* ---- measuring passes: repeat until the bookmark count stops moving ---- */
  let tocRows = null;
  let numbers = null;
  let dryDoc = null;
  for (let attempt = 0; attempt < 4; attempt++) {
    report('measuring', { attempt });
    const dry = await makeDoc({ lib, fontkit, fontBytes, opts, dry: true });
    dryDoc = dry.doc;
    const ctxDry = makeCtx({ cat, opts, doc: dryDoc, mode: 'measure', measure, embedCache, logo });
    await buildAll(dryDoc, cat, opts, ctxDry, tocRows, plan, []);
    const entries = dryDoc.toc.filter((e) => e.toc !== false);
    numbers = pageNumbers(dryDoc.pages);
    const stable = tocRows && tocRows.length === entries.length;
    tocRows = entries.map((e) => ({ title: e.title, level: e.level, number: e.number, target: { pageIndex: e.pageIndex, y: e.y }, pageNo: numbers[e.pageIndex] }));
    if (stable) break;
  }

  /* ---- the real pass ---- */
  report('rendering');
  const pdf = await makeDoc({ lib, fontkit, fontBytes, opts, dry: false });
  const doc = pdf.doc;
  const ctx = makeCtx({ cat, opts, doc, mode: 'real', measure, embedCache, logo });
  ctx.tocData = tocRows;
  await buildAll(doc, cat, opts, ctx, tocRows, plan, dryDoc ? dryDoc.pages : []);
  doc.finish();

  const bytes = await pdf.pdf.save();
  const pages = doc.pages.length;
  const warnings = [];
  if (doc.toc.filter((e) => e.toc !== false).length !== tocRows.length) {
    warnings.push('The contents list and the printed pages drifted apart in the final pass.');
  }

  return {
    bytes,
    pages,
    bookmarks: doc.toc.length,
    tocRows: tocRows.length,
    stats: doc.stats,
    counts: cat.counts,
    dropped: cat.dropped.values,
    warnings,
    mode: opts.mode,
    scopeLabel: plan.item ? plan.item.code
      : plan.model ? (plan.system ? `${plan.model.code}-${plan.system.label}` : plan.model.code)
        : '',
    scopeName: plan.item ? `${plan.item.code} — ${plan.item.name || plan.item.altName || ''}`.trim()
      : plan.model ? `${plan.model.code}${plan.model.name ? ' — ' + plan.model.name : ''}${plan.system ? ' · ' + plan.system.label : ''}`
        : '',
    title: opts.title,
    revision: opts.revision,
    date: opts.date,
    ms: Date.now() - t0
  };
}

async function makeDoc({ lib, fontkit, fontBytes, opts, dry }) {
  const pdf = await lib.PDFDocument.create();
  if (fontkit) pdf.registerFontkit(fontkit);
  const fonts = await embedFonts(lib, pdf, fontBytes);
  const doc = new Doc({
    lib,
    pdf,
    fonts,
    dry,
    meta: {
      title: opts.title,
      subject: opts.subtitle,
      author: opts.company,
      keywords: 'bus, technical catalog, components, spare parts, bill of materials',
      creator: 'Factory Item Catalog',
      headerTitle: opts.title.toUpperCase(),
      footerLeft: [opts.company, 'Technical catalog'].filter(Boolean).join(' · '),
      revision: opts.revision,
      date: opts.date
    }
  });
  return { pdf, doc };
}

function makeCtx({ cat, opts, doc, mode, measure, embedCache, logo }) {
  const ctx = {
    cat,
    opts,
    doc,
    mode,
    logo: null,
    logoMeta: logo,
    coverImage: null,
    modelImage(model) { return modelImageOf(cat, model); },
    async img(pid) {
      const meta = await measure(pid);
      if (!meta) return null;
      if (mode !== 'real') return { width: meta.width, height: meta.height, ref: null };
      if (embedCache.has(pid)) return embedCache.get(pid);
      let img = null;
      try {
        const bytes = meta.bytes;
        const ref = /png/i.test(meta.mime || '') ? await doc.pdf.embedPng(bytes) : await doc.pdf.embedJpg(bytes);
        img = { width: meta.width, height: meta.height, ref };
      } catch (e) {
        img = null;
      }
      embedCache.set(pid, img);
      return img;
    }
  };
  return ctx;
}

function modelImageOf(cat, model) {
  // the tree's own photo first, then the first item photo inside the tree
  if (model.photoIds && model.photoIds.length) return model.photoIds[0];
  const items = modelItems(model);
  const withPhoto = items.find((i) => i.photoIds.length);
  return withPhoto ? withPhoto.photoIds[0] : null;
}

function coverImageOf(cat) {
  const modelPhoto = cat.models.find((m) => m.photoIds && m.photoIds.length);
  if (modelPhoto) return modelPhoto.photoIds[0];
  const finished = cat.items.find((i) => i.photoIds.length && /finished|منتجات تامة/i.test(i.categoryRaw || ''));
  if (finished) return finished.photoIds[0];
  const model = cat.models.find((m) => modelItems(m).some((i) => i.photoIds.length));
  if (model) return modelItems(model).find((i) => i.photoIds.length).photoIds[0];
  const any = cat.items.find((i) => i.photoIds.length);
  return any ? any.photoIds[0] : null;
}

export function resolveOptions(o = {}) {
  const mode = MODES.indexOf(o.mode) >= 0 ? o.mode : 'full';
  const now = new Date();
  const rev = clean(o.revision, '') || `Rev. ${String(now.getFullYear()).slice(2)}.${String(now.getMonth() + 1).padStart(2, '0')}`;
  return {
    mode,
    modelId: o.modelId || '',
    systemId: o.systemId || '',
    itemId: o.itemId || '',
    company: clean(o.company, '') || 'Factory Item Catalog',
    title: clean(o.title, '') || 'Bus Technical Catalog',
    subtitle: clean(o.subtitle, '') || 'Components · Spare Parts · Vehicle Systems',
    subtitle2: clean(o.subtitle2, ''),
    edition: clean(o.edition, '') || `Edition ${now.getFullYear()}`,
    revision: rev,
    date: fmtDate(now),
    includeCommercial: !!o.includeCommercial,
    detail: o.detail === 'compact' ? 'compact' : 'full',
    imagesPerItem: Math.max(0, Math.min(3, o.imagesPerItem == null ? 2 : o.imagesPerItem)),
    aboutIntro: clean(o.aboutIntro, '') ||
      'This edition is generated directly from the item master and the bills of materials held in the Factory Item Catalog. Nothing in it is retyped: codes, descriptions, specifications and the models an item fits are the stored records, and the page order follows the catalog structure.'
  };
}

/** Which sections this mode prints. */
function flattenNodes(nodes, out = []) {
  nodes.forEach((n) => { out.push(n); flattenNodes(n.children, out); });
  return out;
}

/** One branch of a model, shaped like a model so every page builder works on it. */
function scopeModelToSystem(model, system) {
  const tree = system.node ? [system.node] : model.tree.filter((n) => n.kind === 'item');
  const flat = flattenNodes(tree);
  return Object.assign({}, model, {
    tree,
    flat,
    systems: [system],
    stats: {
      lines: flat.length,
      items: flat.filter((n) => n.kind === 'item').length,
      groups: flat.filter((n) => n.kind === 'group').length,
      depth: flat.reduce((d, n) => Math.max(d, n.depth || 0), 0),
      systems: 1
    }
  });
}

function buildPlan(cat, opts) {
  const sections = [];
  const push = (s) => { s.number = sections.length + 1; sections.push(s); };
  let model = opts.mode === 'model' || opts.mode === 'system'
    ? cat.models.find((m) => m.id === opts.modelId) || cat.models[0]
    : null;
  const system = model && opts.mode === 'system'
    ? model.systems.find((s) => s.id === opts.systemId) || model.systems[0]
    : null;
  // A branch edition prints the tree below that group only, so the bill of
  // materials, the specifications and the item pages cannot pull in the rest
  // of the vehicle.
  if (model && system) model = scopeModelToSystem(model, system);
  const item = opts.mode === 'item' ? cat.byId.get(opts.itemId) || cat.items[0] : null;

  if (opts.mode === 'item') {
    push({ id: 'item', title: 'Item data sheet', build: async (doc, ctx) => S.itemDatasheet(doc, cat, opts, item, ctx) });
    return { sections, model, system, item, single: true, scopeItemIds: null };
  }

  const scopeModels = model ? [model] : cat.models;
  const scopeItems = opts.mode === 'parts' ? cat.spares : (model ? modelItems(model) : cat.items);

  if (scopeModels.length) {
    push({
      id: 'models', title: 'Bus models', kicker: 'Model overview and bill of materials',
      build: async (doc, ctx) => {
        doc.sectionOpener(ctx.sectionNo, 'Bus models', 'Model overview and bill of materials');
        doc.bookmark('Bus models', 1);
        doc.para('Each model opens with its identity and structure, then prints the complete bill of materials with level, quantity, unit of measure and fitting station. Groups are the vehicle systems inside the model.', { size: 9.2, gap: 12 });
        doc.h3('Models in this edition');
        doc.table({
          cols: [{ label: 'Code', width: 74 }, { label: 'Model', flex: 2 }, { label: 'Systems', width: 56, align: 'right' }, { label: 'BOM lines', width: 66, align: 'right' }, { label: 'Item lines', width: 62, align: 'right' }, { label: 'Levels', width: 50, align: 'right' }],
          rows: scopeModels.map((m) => [m.code, m.name, String(m.stats.systems), String(m.stats.lines), String(m.stats.items), String(m.stats.depth)]),
          zebra: true, size: 8.2, gapAfter: 10
        });
        for (const m of scopeModels) {
          await S.modelOverview(doc, cat, opts, m, ctx);
          S.modelBom(doc, cat, opts, m, ctx);
        }
      }
    });
    push({
      id: 'specs', title: 'Technical specifications',
      build: async (doc, ctx) => {
        doc.sectionOpener(ctx.sectionNo, 'Technical specifications', 'Specification matrix, one table per model');
        doc.bookmark('Technical specifications', 1);
        doc.para('Wide tables are printed on landscape pages so no column is squeezed. Every row is an item of the model with the technical data held against it. Items with no technical data are listed in the bill of materials only.', { size: 9.2, gap: 12 });
        doc.h3('Items with technical data');
        doc.table({
          cols: [{ label: 'Code', width: 74 }, { label: 'Model', flex: 2 }, { label: 'Items in model', width: 90, align: 'right' }, { label: 'With technical data', width: 110, align: 'right' }, { label: 'Page', width: 46, align: 'right' }],
          rows: scopeModels.map((m) => {
            const items = require_items(m);
            return [m.code, m.name, String(items.length), String(items.filter((i) => i.specs || i.material || i.dimensions || i.weight || i.manufacturer).length), '—'];
          }),
          zebra: true, size: 8.2, gapAfter: 10
        });
        for (const m of scopeModels) S.modelSpecs(doc, cat, opts, m, ctx);
      }
    });
    push({
      id: 'systems', title: 'Vehicle systems',
      build: async (doc, ctx) => {
        doc.sectionOpener(ctx.sectionNo, 'Vehicle systems', 'What each system of the model is built from');
        doc.bookmark('Vehicle systems', 1);
        doc.para('A system is a group in the model bill of materials. Each system page lists the items fitted in it, with quantity, unit of measure and fitting station.', { size: 9.2, gap: 12 });
        doc.h3('Systems across the edition');
        doc.table({
          cols: [{ label: 'Model', width: 84 }, { label: 'System', flex: 2.4 }, { label: 'Lines', width: 50, align: 'right' }, { label: 'Items', width: 46, align: 'right' }],
          rows: scopeModels.reduce((acc, m) => acc.concat(m.systems.map((sy) => [m.code, sy.label, String(sy.lines.filter((l) => l.kind === 'item').length), String(sy.lines.filter((l) => l.item).length)])), []),
          zebra: true, size: 8, gapAfter: 10
        });
        for (const m of scopeModels) S.systemPages(doc, cat, opts, m, ctx);
      }
    });
  }

  function require_items(m) { return modelItems(m); }

  const components = opts.mode === 'system' && system
    ? Array.from(new Set(system.lines.filter((l) => l.item).map((l) => l.item)))
    : (opts.mode === 'parts' ? [] : scopeItems);

  if (components.length) {
    push({
      id: 'components', title: 'Components catalog',
      build: async (doc, ctx) => {
        S.componentsIndex(doc, cat, opts, components, ctx);
        if (opts.detail === 'full') {
          for (const it of components) await S.componentPage(doc, cat, opts, it, ctx);
        }
      }
    });
  }

  const spares = opts.mode === 'parts' ? cat.spares
    : opts.mode === 'system' ? components.filter((i) => cat.spares.indexOf(i) >= 0)
      : (model ? modelItems(model).filter((i) => cat.spares.indexOf(i) >= 0) : cat.spares);
  if (opts.mode !== 'system' && spares.length) {
    push({
      id: 'spares', title: 'Spare parts',
      build: async (doc, ctx) => {
        S.sparesPages(doc, cat, opts, spares, ctx);
        if (opts.detail === 'full') {
          for (const it of spares) await S.componentPage(doc, cat, opts, it, ctx);
        }
      }
    });
  }

  const drawings = (opts.mode === 'system' ? components : scopeItems).filter((i) => i.photoIds.length || i.installPhotoIds.length);
  if (drawings.length && opts.imagesPerItem > 0) {
    push({
      id: 'drawings', title: 'Technical drawings & photographs',
      build: async (doc, ctx) => S.drawingPages(doc, cat, opts, drawings, ctx)
    });
  }

  const maint = (opts.mode === 'system' ? components : scopeItems).filter((i) => i.station || i.machine || i.storageLocation || i.remarks);
  if (maint.length) {
    push({
      id: 'maintenance', title: 'Maintenance information',
      build: async (doc, ctx) => S.maintenancePages(doc, cat, opts, maint, ctx)
    });
  }

  const scopeItemIds = (model || opts.mode === 'parts')
    ? new Set((model ? modelItems(model) : cat.spares).map((i) => i.id))
    : null;

  return { sections, model, system, item, single: false, scopeItemIds };
}

async function buildAll(doc, cat, opts, ctx, tocRows, plan, measured = []) {
  const { sections } = plan;

  // cover
  if (ctx.logoMeta && !ctx.logo) {
    try {
      const ref = /png/i.test(ctx.logoMeta.mime || '') ? await doc.pdf.embedPng(ctx.logoMeta.bytes) : await doc.pdf.embedJpg(ctx.logoMeta.bytes);
      ctx.logo = { ref, width: ctx.logoMeta.width, height: ctx.logoMeta.height };
    } catch (e) { ctx.logo = null; }
  }
  // section page counts are only known after the measuring pass
  // Section page counts come from the level-1 bookmarks: every section opens
  // with one, and the next section's page ends the range.
  const tops = (tocRows || []).filter((r) => r.level === 1);
  const sectionPages = (plan.sections || []).map((sec) => {
    const i = tops.findIndex((r) => r.title === sec.title);
    if (i < 0) return { number: sec.number, title: sec.title, pages: '—' };
    const from = tops[i].target.pageIndex;
    const to = i + 1 < tops.length ? tops[i + 1].target.pageIndex : (measured.length || from + 1);
    return { number: sec.number, title: sec.title, pages: String(Math.max(1, to - from)) };
  });
  const coverPid = coverImageOf(cat);
  if (coverPid && !ctx.coverImage) ctx.coverImage = await ctx.img(coverPid);
  const scopeName = plan.model ? `${plan.model.code}${plan.model.name ? ' — ' + plan.model.name : ''}` : '';
  const treeItems = plan.model ? modelItems(plan.model).length : 0;
  const records = plan.item ? `1 item · ${plan.item.code}`
    : plan.model ? `${treeItems} items · ${plan.model.stats.lines} lines${plan.system ? ' · ' + plan.system.label : ''}`
      : `${cat.counts.items} items · ${cat.counts.models} models`;
  await S.cover(doc, cat, {
    company: opts.company,
    title: opts.title,
    subtitle: opts.subtitle,
    subtitle2: opts.subtitle2 || (plan.model
      ? `${scopeName}${plan.system ? ' · ' + plan.system.label : ''}`
      : ''),
    edition: opts.edition,
    revision: opts.revision,
    date: opts.date,
    records,
    scopeNote: plan.single
      ? 'This data sheet is generated from the item master of the Factory Item Catalog.'
      : plan.model
        ? `This edition covers one ${plan.system ? 'branch' : 'tree'} only: ${scopeName}${plan.system ? ', system ' + plan.system.label : ''}. Nothing outside it is printed.`
        : 'Generated from the item master and the bills of materials of the Factory Item Catalog. Every value is a stored record; empty fields print as a dash.',
    footerNote: 'Generated from the Factory Item Catalog',
    sections: plan.single ? [] : sectionPages.filter((s) => s.pages !== '—' && s.pages !== '0')
  }, ctx);

  // contents
  if (!plan.single) {
    S.toc(doc, cat, opts, tocRows || [], (tocRows || []).map((r) => r.pageNo));
  }

  // about
  ctx.scope = { model: plan.model, system: plan.system };
  ctx.scopeItemIds = plan.scopeItemIds;
  if (!plan.single) S.about(doc, cat, opts, ctx);

  for (let i = 0; i < sections.length; i++) {
    const s = sections[i];
    ctx.sectionNo = s.number;
    if (ctx.onSection) ctx.onSection(s.title);
    await s.build(doc, ctx);
    if (ctx.onProgress) ctx.onProgress({ phase: 'section', section: s.title, index: i + 1, total: sections.length });
  }
}
