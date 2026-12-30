/* Page builders. Each function draws into a Doc and returns nothing.
   Everything is data-driven: a builder only runs when its data exists. */

import { PALETTE, fmtDate } from './core.js';
import { modelItems } from './model.js';

const T = (v, d = '—') => (v == null || v === '' ? d : String(v));
const ctxNo = (ctx) => (ctx && ctx.sectionNo) || null;

/* ---------------- cover ---------------- */
export async function cover(doc, cat, o, ctx) {
  const W = doc.pageW || 595.276;
  const H = doc.pageH || 841.89;
  doc.addPage({ kind: 'cover', numbered: false });
  const page = doc.page.page;
  const rect = (x, y, w, h, c, opacity = 1) => {
    if (!doc.dry) page.drawRectangle({ x, y, width: w, height: h, color: doc.color(c), opacity });
  };
  const line = (x1, y1, x2, y2, c, t, opacity = 1) => {
    if (!doc.dry) page.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: t, color: doc.color(c), opacity });
  };

  rect(0, 0, W, H, PALETTE.white);
  const bandH = 452;
  rect(0, H - bandH, W, bandH, PALETTE.navy);
  rect(0, H - bandH, W, 4, PALETTE.steel);
  // engineering grid, very quiet
  for (let x = 40; x < W; x += 36) line(x, H - bandH + 6, x, H - 6, PALETTE.white, 0.4, 0.05);
  for (let y = H - bandH + 6; y < H - 6; y += 36) line(6, y, W - 6, y, PALETTE.white, 0.4, 0.05);

  // brand row
  let brandX = 46;
  const logo = ctx.logo;
  if (logo) {
    try {
      const h = 26;
      const w = h * (logo.width / logo.height || 1);
      if (!doc.dry) page.drawImage(logo.ref, { x: brandX, y: H - 72, width: w, height: h });
      brandX += w + 12;
    } catch (e) { /* no logo is not a failure */ }
  }
  doc.text(T(o.company, ''), { x: brandX, y: H - 64, size: 11.5, font: 'semi', color: PALETTE.white });
  doc.text(T(o.companyLine, ''), { x: brandX, y: H - 76, size: 7.5, font: 'reg', color: [0.72, 0.8, 0.88] });
  doc.text('TECHNICAL DOCUMENTATION', { x: 46, y: H - 64, size: 7.5, font: 'semi', color: [0.72, 0.8, 0.88], align: 'right', boxW: W - 92 });

  // title block
  const titleLines = doc.wrap(T(o.title, 'TECHNICAL CATALOG').toUpperCase(), W - 140, 'bold', 40);
  let ty = H - 190;
  titleLines.slice(0, 3).forEach((ln) => {
    doc.text(ln, { x: 46, y: ty, size: 40, font: 'bold', color: PALETTE.white });
    ty -= 44;
  });
  ty += 8;
  line(46, ty, 118, ty, PALETTE.steel, 3);
  ty -= 22;
  doc.text(T(o.subtitle, ''), { x: 46, y: ty, size: 11.5, font: 'med', color: [0.82, 0.88, 0.94] });
  ty -= 16;
  doc.text(T(o.subtitle2, ''), { x: 46, y: ty, size: 9, font: 'reg', color: [0.66, 0.75, 0.84] });

  // main image sits at the right of the dark band, cropped by fit (never stretched)
  const main = ctx.coverImage;
  if (main) {
    const boxW = 226;
    const boxH = 196;
    const bx = W - boxW - 46;
    const by = H - bandH + 40;
    const ratio = main.width && main.height ? main.width / main.height : 4 / 3;
    let w = boxW;
    let h = w / ratio;
    if (h > boxH) { h = boxH; w = h * ratio; }
    if (!doc.dry) {
      try {
        page.drawImage(main.ref, { x: bx + (boxW - w) / 2, y: by + (boxH - h) / 2, width: w, height: h });
        page.drawRectangle({ x: bx, y: by, width: boxW, height: boxH, borderColor: doc.color([1, 1, 1]), borderWidth: 0.7, borderOpacity: 0.28 });
      } catch (e) { /* ignore */ }
    }
  }

  // white band: edition facts
  const facts = [
    ['EDITION', T(o.edition)],
    ['REVISION', T(o.revision)],
    ['PUBLISHED', T(o.date)],
    ['RECORDS', T(o.records)]
  ];
  const fy = H - bandH - 96;
  const colW = (W - 92) / facts.length;
  facts.forEach(([k, v], i) => {
    const x = 46 + i * colW;
    doc.text(k, { x, y: fy + 26, size: 6.8, font: 'semi', color: PALETTE.gray });
    doc.text(v, { x, y: fy + 10, size: 11, font: 'semi', color: PALETTE.navy });
    line(x, fy + 32, x + colW - 18, fy + 32, PALETTE.hair, 0.6);
  });

  // contents at a glance
  if (Array.isArray(o.sections) && o.sections.length) {
    let gy = fy - 46;
    doc.text('IN THIS EDITION', { x: 46, y: gy, size: 6.8, font: 'semi', color: PALETTE.gray });
    gy -= 16;
    const colW2 = (W - 92) / 2;
    o.sections.forEach((sec, i) => {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const x = 46 + col * colW2;
      const y = gy - row * 17;
      doc.text(String(sec.number).padStart(2, '0'), { x, y, size: 7.4, font: 'semi', color: PALETTE.steel });
      doc.text(sec.title, { x: x + 20, y, size: 8.6, font: 'reg', color: PALETTE.graphite });
      doc.text(`${sec.pages} pp`, { x, y, size: 7, font: 'reg', color: PALETTE.gray, align: 'right', boxW: colW2 - 16 });
    });
  }

  // scope note + footer
  const scopeY = fy - 44 - (Array.isArray(o.sections) && o.sections.length ? Math.ceil(o.sections.length / 2) * 17 + 26 : 0);
  doc.text(T(o.scopeNote, ''), { x: 46, y: scopeY, size: 8.2, font: 'reg', color: PALETTE.gray, boxW: W - 260 });
  doc.text(T(o.company, ''), { x: 46, y: 54, size: 8, font: 'semi', color: PALETTE.navy });
  doc.text(T(o.footerNote, 'Generated from the Factory Item Catalog'), { x: 46, y: 42, size: 7.2, font: 'reg', color: PALETTE.gray });
  doc.text(T(o.revision) + '  ·  ' + T(o.date), { x: 46, y: 54, size: 7.6, font: 'reg', color: PALETTE.gray, align: 'right', boxW: W - 92 });
  line(46, 74, W - 46, 74, PALETTE.hair, 0.6);
}

/* ---------------- table of contents ---------------- */
export function toc(doc, cat, o, rows, numbers) {
  doc.addPage({ section: 'Contents', kind: 'toc' });
  doc.cursor = doc.contentTop - 6;
  doc.text('CONTENTS', { x: doc.left, y: doc.cursor, size: 20, font: 'semi', color: PALETTE.navy });
  doc.cursor -= 12;
  doc.line(doc.left, doc.cursor, doc.left + 64, doc.cursor, PALETTE.steel, 2);
  doc.cursor -= 26;
  doc.text('Section', { x: doc.left, y: doc.cursor, size: 7, font: 'semi', color: PALETTE.gray });
  doc.text('Page', { x: doc.left, y: doc.cursor, size: 7, font: 'semi', color: PALETTE.gray, align: 'right', boxW: doc.contentW });
  doc.cursor -= 10;
  doc.line(doc.left, doc.cursor, doc.right, doc.cursor, PALETTE.hair, 0.6);
  doc.cursor -= 10;

  rows.forEach((row, i) => {
    const no = numbers[i];
    const entry = { title: row.title, level: row.level, pageNo: no == null ? '' : no, target: row.target };
    if (row.level === 1) doc.cursor -= 6;
    doc.tocRow(entry, { indent: row.level === 1 ? 0 : 14, size: row.level === 1 ? 10 : 9 });
  });
  doc.cursor -= 10;
  doc.text('Page numbers are printed page numbers; this list is clickable and also appears in the PDF bookmarks panel.', {
    x: doc.left, y: doc.cursor, size: 7.2, font: 'reg', color: PALETTE.gray
  });
}

/* ---------------- about / how to read ---------------- */
export function about(doc, cat, o, ctx) {
  const sc = (ctx && ctx.scope) || {};
  const model = sc.model || null;
  const system = sc.system || null;
  doc.sectionOpener(ctxNo(ctx), 'About this edition', 'Scope, structure and conventions');
  doc.bookmark('About this edition', 1);
  const c = cat.counts;

  if (model) {
    const items = modelItems(model);
    const name = `${model.code}${model.name ? ' — ' + model.name : ''}`;
    const stationSet = Array.from(new Set(model.flat.filter((n) => n.kind === 'item' && n.station).map((n) => n.station)));
    doc.para(`This edition covers one ${system ? 'branch of one model' : 'model tree'} only: ${name}${system ? `, system ${system.label}` : ''}. It prints the items inside that tree and nothing else — ${items.length} distinct item${items.length === 1 ? '' : 's'} over ${model.stats.lines} bill-of-materials line${model.stats.lines === 1 ? '' : 's'} and ${model.stats.systems} ${system ? 'branch' : 'vehicle system'}. Items, models and photographs outside this tree are left out on purpose.`, { size: 9.5, gap: 10 });
    doc.table({
      cols: [{ label: 'Contents', flex: 2 }, { label: 'Records', width: 80, align: 'right' }],
      rows: [
        [system ? 'Model and branch' : 'Model tree', name + (system ? ' · ' + system.label : '')],
        ['Distinct items in this tree', String(items.length)],
        ['Bill of materials lines', String(model.stats.lines)],
        ['Levels deep', String(model.stats.depth)],
        ['Categories in this tree', String(new Set(items.map((i) => i.category || 'Uncategorised')).size)],
        ['Fitting stations', String(stationSet.length)],
        ['Items with a photo or drawing', String(items.filter((i) => i.photoIds.length || i.installPhotoIds.length).length)],
        ['Images in this edition', String(items.reduce((n, i) => n + Math.min(i.photoIds.length, o.imagesPerItem || 0) + Math.min(i.installPhotoIds.length, 1), 0))]
      ],
      zebra: true, size: 8.5, gapAfter: 16
    });
    doc.h3('How to read a component page');
    doc.para('Each component page carries the item code and name, the commercial identification (manufacturer, brand, OEM and model numbers), the technical specification block, where the item sits in this tree with its quantity and fitting station, related components from the same tree, and the revision stamp of the record. A dash means the field is empty in the source record, not that the value is zero.', { size: 9, gap: 6 });
  } else {
    doc.para(T(o.aboutIntro, ''), { size: 9.5, gap: 8 });
    doc.table({
      cols: [{ label: 'Contents', flex: 2 }, { label: 'Records', width: 80, align: 'right' }],
      rows: [
        ['Bus models with a bill of materials', String(c.models)],
        ['Catalogued items', String(c.items)],
        ['Bill of materials lines', String(c.bomLines)],
        ['Categories', String(c.categories)],
        ['Items with a photo or drawing', String(c.drawings)],
        ['Images in this edition', String(c.photos)]
      ],
      zebra: true, size: 8.5, gapAfter: 16
    });
    doc.h3('How to read a component page');
    doc.para('Each component page carries the item code and name, the commercial identification (manufacturer, brand, OEM and model numbers), the technical specification block, the bus models the item is fitted to with quantity and fitting station, related components from the same family, and the revision stamp of the record. A dash means the field is empty in the source record, not that the value is zero.', { size: 9, gap: 6 });
  }
  doc.h3('Conventions');
  doc.para('Codes are printed exactly as stored. Quantities are per bus unless stated otherwise. Dimensions are shown as stored, in millimetres unless the record says otherwise. Drawings and photographs keep their original proportions; none are cropped to fit a frame.', { size: 9, gap: 6 });
  if (o.includeCommercial) {
    doc.para('Commercial data (supplier and unit cost) is included in this edition. Treat the file as internal.', { size: 9, color: PALETTE.signal, gap: 6 });
  } else {
    doc.para('Commercial data (supplier and unit cost) is excluded from this edition.', { size: 9, gap: 6 });
  }
}

/* ---------------- bus models ---------------- */
export async function modelOverview(doc, cat, o, model, ctx) {
  doc.addPage({ section: 'Bus models' });
  const modelTitle = [model.code, model.name].filter(Boolean).join(' — ');
  doc.bookmark(`Model ${modelTitle}`, 2);
  doc.pageTitle('Bus model', modelTitle, model.notes || '');
  const top = doc.cursor;
  const imgW = 176;
  const leftW = doc.contentW - imgW - 18;
  const pid = ctx.modelImage(model);
  const photo = pid ? await ctx.img(pid) : null;
  const save = doc.cursor;
  let rightBottom = top;
  if (photo) {
    doc.cursor = top;
    doc.image(photo, { boxW: imgW, boxH: 150, x: doc.left + leftW + 18, caption: `${model.code} — reference view` });
    rightBottom = doc.cursor;
  }
  doc.cursor = save;

  doc.h3('Identity');
  doc.defs([
    { label: 'Model code', value: model.code, strong: true },
    { label: 'Model name', value: model.name },
    { label: 'Customer', value: model.customer },
    { label: 'Notes', value: model.notes }
  ], { labelW: 78, size: 8.8, rowGap: 6 });

  // properties he set on the tree itself
  if (model.attrs && model.attrs.length) {
    doc.ensure(80);
    doc.h3('Product properties');
    doc.defs(model.attrs.slice(0, 16).map(([k, v]) => ({ label: k, value: v })), { labelW: 104, size: 8.4, rowGap: 4 });
  }

  doc.ensure(90);
  doc.h3('Structure');
  doc.table({
    cols: [{ label: 'Levels', width: 58, align: 'right' }, { label: 'Systems', width: 58, align: 'right' }, { label: 'Groups', width: 58, align: 'right' }, { label: 'Item lines', width: 66, align: 'right' }, { label: 'Distinct items', flex: 1, align: 'right' }],
    rows: [[String(model.stats.depth), String(model.stats.systems), String(model.stats.groups), String(model.stats.items), String(modelItems(model).length)]],
    size: 8, headerH: 20, gapAfter: 12
  });

  if (model.systems.length) {
    doc.ensure(110);
    doc.h3('Vehicle systems in this model');
    doc.table({
      cols: [{ label: 'System', flex: 2 }, { label: 'Lines', width: 52, align: 'right' }, { label: 'Items', width: 46, align: 'right' }, { label: 'Fitting stations', flex: 1.8 }],
      rows: model.systems.map((s) => {
        const stations = Array.from(new Set(s.lines.map((l) => l.station).filter(Boolean)));
        return [s.label, String(s.lines.filter((l) => l.kind === 'item').length), String(s.lines.filter((l) => l.item).length), stations.slice(0, 4).join(', ') || '—'];
      }),
      zebra: true, size: 8, gapAfter: 10
    });
  }
  doc.cursor = Math.min(doc.cursor, rightBottom - 6);
}

export function modelBom(doc, cat, o, model, ctx) {
  const rows = [];
  const push = (nodes) => nodes.forEach((n) => {
    if (n.kind === 'group') {
      rows.push({ cells: [n.label || 'Group', `${n.children.length} lines`], type: 'group' });
    } else {
      rows.push([String(n.depth - 1), n.item ? n.item.code : '—', n.item ? (n.item.name || n.item.altName) : n.label, n.qty || '', n.uom || '', n.station || '']);
    }
    push(n.children);
  });
  push(model.tree);
  if (!rows.length) return;
  doc.ensure(150);
  doc.bookmark(`Bill of materials — ${model.code}`, 2, { toc: false });
  doc.h3(`Bill of materials — ${model.code}`, { gapTop: 8 });
  doc.cursor -= 2;
  doc.text(`${model.stats.lines} lines · ${model.stats.items} item lines · ${model.stats.depth} levels`, { x: doc.left, y: doc.cursor, size: 7.6, font: 'reg', color: PALETTE.gray });
  doc.cursor -= 12;
  doc.table({
    cols: [
      { label: 'Lvl', width: 26, align: 'center' },
      { label: 'Item code', width: 74 },
      { label: 'Description', flex: 3 },
      { label: 'Qty', width: 40, align: 'right' },
      { label: 'UOM', width: 38 },
      { label: 'Station', flex: 1.3 }
    ],
    rows, zebra: true, size: 7.8, rowPad: 4, gapAfter: 8
  });
}

export function modelSpecs(doc, cat, o, model, ctx) {
  const items = modelItems(model).filter((i) => i.specs || i.material || i.dimensions || i.weight || i.manufacturer);
  if (!items.length) return;
  doc.addPage({ orientation: 'landscape', section: 'Technical specifications' });
  doc.bookmark(`Technical specifications — ${model.code}`, 3, { toc: false });
  doc.pageTitle('Technical specifications', model.code, `${items.length} items with technical data`);
  doc.table({
    cols: [
      { label: 'Item code', width: 78 },
      { label: 'Description', flex: 2.4 },
      { label: 'Specification', flex: 2.6 },
      { label: 'Material', flex: 1.4 },
      { label: 'Dimensions', width: 96 },
      { label: 'Weight', width: 56 },
      { label: 'UOM', width: 38 },
      { label: 'Manufacturer', width: 86 }
    ],
    rows: items.map((i) => [i.code, i.name || i.altName, i.specs, i.material, i.dimensions, i.weight, i.uom, i.manufacturer]),
    zebra: true, size: 7.6, rowPad: 4
  });
}

/* ---------------- vehicle systems ---------------- */
export function systemPages(doc, cat, o, model, ctx) {
  model.systems.forEach((sys) => {
    if (!sys.lines.length) return;
    doc.addPage({ section: 'Vehicle systems' });
    doc.bookmark(`${model.code} · ${sys.label}`, 3, { toc: false });
    doc.text('VEHICLE SYSTEM', { x: doc.left, y: doc.cursor, size: 7.2, font: 'semi', color: PALETTE.steel });
    doc.cursor -= 16;
    doc.text(sys.label, { x: doc.left, y: doc.cursor, size: 15, font: 'semi', color: PALETTE.navy });
    doc.cursor -= 12;
    doc.line(doc.left, doc.cursor, doc.right, doc.cursor, PALETTE.hair, 0.6);
    doc.cursor -= 14;
    doc.defs([
      { label: 'Bus model', value: `${model.code} — ${model.name}` },
      { label: 'Lines in system', value: String(sys.lines.length) }
    ], { labelW: 84, size: 8.6, rowGap: 5 });
    doc.cursor -= 4;
    doc.table({
      cols: [
        { label: 'Item code', width: 78 },
        { label: 'Description', flex: 3 },
        { label: 'Qty', width: 42, align: 'right' },
        { label: 'UOM', width: 40 },
        { label: 'Station', flex: 1.4 }
      ],
      rows: sys.lines.filter((l) => l.kind === 'item').map((l) => [l.item ? l.item.code : '—', l.item ? (l.item.name || l.item.altName) : l.label, l.qty, l.uom, l.station]),
      zebra: true, size: 7.8, rowPad: 4
    });
  });
}

/* ---------------- components catalog ---------------- */
export function componentsIndex(doc, cat, o, items, ctx) {
  doc.sectionOpener(ctxNo(ctx), 'Components catalog', 'Every catalogued item, grouped by category');
  doc.bookmark('Components catalog', 1);
  doc.para(T(o.componentsIntro, ''), { size: 9.2, gap: 8 });
  const groups = new Map();
  items.forEach((i) => {
    const k = i.category || 'Uncategorised';
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(i);
  });
  Array.from(groups.entries()).forEach(([name, list]) => {
    doc.ensure(70);
    doc.cursor -= 4;
    doc.text(name, { x: doc.left, y: doc.cursor, size: 10.5, font: 'semi', color: PALETTE.navy });
    doc.text(`${list.length} items`, { x: doc.left, y: doc.cursor, size: 8, font: 'med', color: PALETTE.steel, align: 'right', boxW: doc.contentW });
    doc.cursor -= 5;
    doc.line(doc.left, doc.cursor, doc.right, doc.cursor, PALETTE.hair, 0.6);
    doc.cursor -= 6;
    doc.table({
      cols: [
        { label: 'Item code', width: 84 },
        { label: 'Description', flex: 3 },
        { label: 'UOM', width: 42 },
        { label: 'Manufacturer', flex: 1.3 },
        { label: 'Station', flex: 1.2 }
      ],
      rows: list.map((i) => [i.code, i.name || i.altName, i.uom, i.manufacturer, i.station]),
      size: 7.8, rowPad: 4, headerH: 18, gapAfter: 12
    });
  });
}

/** One professional page per component. */
export async function componentPage(doc, cat, o, item, ctx) {
  doc.addPage({ section: 'Components catalog' });
  doc.bookmark(`${item.code} — ${item.name || item.altName}`, 3, { toc: false });
  const top = doc.cursor;
  const imgW = 186;
  const leftW = doc.contentW - imgW - 20;
  const rightX = doc.left + leftW + 20;

  // ---- right column: images
  const photos = item.photoIds.slice(0, o.imagesPerItem || 2);
  const installs = item.installPhotoIds.slice(0, 1);
  let rCursor = top;
  const save = doc.cursor;
  doc.cursor = rCursor;
  let fig = 1;
  for (const pid of photos) {
    const img = await ctx.img(pid);
    if (!img) continue;
    doc.cursor = rCursor;
    doc.image(img, { boxW: imgW, boxH: 132, x: rightX, caption: `Fig. ${fig} — ${item.code}, product view`, border: true });
    rCursor = doc.cursor;
    fig++;
  }
  for (const pid of installs) {
    const img = await ctx.img(pid);
    if (!img) continue;
    doc.cursor = rCursor;
    doc.image(img, { boxW: imgW, boxH: 118, x: rightX, caption: `Fig. ${fig} — installation position${item.station ? `, ${item.station}` : ''}`, border: true });
    rCursor = doc.cursor;
    fig++;
  }
  if (fig === 1) {
    // no image: print a quiet frame so the page still reads as a data sheet
    doc.cursor = rCursor;
    doc.rect(rightX, rCursor - 96, imgW, 96, PALETTE.wash, { borderColor: PALETTE.hair, borderWidth: 0.5 });
    doc.text('No image on record', { x: rightX, y: rCursor - 52, size: 7.4, font: 'reg', color: PALETTE.gray, boxW: imgW, align: 'center' });
    rCursor -= 104;
  }
  doc.cursor = save;

  // ---- left column: identity + identification
  doc.text(item.code, { x: doc.left, y: doc.cursor, size: 9, font: 'semi', color: PALETTE.steel });
  doc.cursor -= 20;
  const nameLines = doc.wrap(item.name || item.altName || '(no name)', leftW, 'semi', 16);
  nameLines.slice(0, 3).forEach((ln) => {
    doc.text(ln, { x: doc.left, y: doc.cursor, size: 16, font: 'semi', color: PALETTE.navy });
    doc.cursor -= 18;
  });
  if (item.altName && item.altName !== item.name) {
    doc.text(item.altName, { x: doc.left, y: doc.cursor, size: 9, font: 'reg', color: PALETTE.gray });
    doc.cursor -= 14;
  }
  doc.cursor -= 4;
  if (item.description) {
    doc.para(item.description, { size: 8.8, width: leftW, gap: 6 });
  }
  doc.defs([
    { label: 'Manufacturer', value: item.manufacturer },
    { label: 'Brand', value: item.brand },
    { label: 'OEM number', value: item.partNo },
    { label: 'Model number', value: item.modelNo },
    { label: 'Category', value: [item.category, item.subcategory].filter(Boolean).join(' / ') },
    { label: 'Unit of measure', value: item.uom },
    { label: 'Item type', value: item.type },
    { label: 'Status', value: item.status }
  ], { labelW: 82, size: 8.4, rowGap: 5 });

  doc.cursor = Math.min(doc.cursor, rCursor) - 6;

  // ---- technical specifications
  doc.ensure(90);
  doc.h3('Technical specifications');
  doc.defs([
    { label: 'Specification', value: item.specs, wide: true },
    { label: 'Material', value: item.material },
    { label: 'Dimensions', value: item.dimensions },
    { label: 'Weight', value: item.weight },
    { label: 'Country of origin', value: item.countryOfOrigin },
    { label: 'Department', value: item.department },
    { label: 'Fitting station', value: item.station },
    { label: 'Machine', value: item.machine },
    { label: 'Storage location', value: item.storageLocation },
    ...(o.includeCommercial ? [{ label: 'Supplier', value: item.supplier }, { label: 'Unit cost', value: item.cost }] : []),
    ...(item.attrs || []).slice(0, 8).map(([k, v]) => ({ label: k, value: v }))
  ], { labelW: 96, size: 8.4, rowGap: 5 });

  // ---- compatibility
  const scoped = o.mode === 'model' || o.mode === 'system';
  doc.ensure(80);
  doc.h3(scoped ? 'Where it fits in this tree' : 'Compatible bus models');
  const usesAll = cat.compat.get(item.id) || [];
  const uses = scoped ? usesAll.filter((u) => u.modelId === o.modelId) : usesAll;
  if (uses.length) {
    doc.table({
      cols: [{ label: 'Model', width: 74 }, { label: 'Model name', flex: 2 }, { label: 'System', flex: 1.5 }, { label: 'Qty / unit', width: 62, align: 'right' }, { label: 'UOM', width: 38 }, { label: 'Station', flex: 1.2 }],
      rows: uses.map((u) => [u.modelCode, u.modelName, u.system, u.qty, u.uom, u.station]),
      size: 7.6, rowPad: 4, headerH: 18, gapAfter: 10
    });
  } else {
    doc.para('Not linked to a model in this edition.', { size: 8.4, color: PALETTE.gray, gap: 8 });
  }

  // ---- related components (only ones this edition prints)
  const rel = (cat.related.get(item.id) || []).filter((r) => !ctx.scopeItemIds || ctx.scopeItemIds.has(r.id));
  if (rel.length) {
    doc.ensure(80);
    doc.h3('Related components');
    doc.table({
      cols: [{ label: 'Item code', width: 84 }, { label: 'Description', flex: 3 }, { label: 'UOM', width: 40 }, { label: 'Station', flex: 1.2 }],
      rows: rel.map((r) => [r.code, r.name || r.altName, r.uom, r.station]),
      size: 7.6, rowPad: 4, headerH: 18, gapAfter: 10
    });
  }

  if (item.remarks) {
    doc.ensure(50);
    doc.h3('Remarks');
    doc.para(item.remarks, { size: 8.4, gap: 8 });
  }

  // ---- revision strip
  doc.ensure(46);
  doc.cursor -= 2;
  doc.line(doc.left, doc.cursor, doc.right, doc.cursor, PALETTE.hair, 0.6);
  doc.cursor -= 11;
  const stamp = [
    ['Record created', item.createdAt ? fmtStamp(item.createdAt) : '—'],
    ['Last updated', item.updatedAt ? fmtStamp(item.updatedAt) : '—'],
    ['Catalog revision', `${T(o.revision)} · ${T(o.date)}`]
  ];
  stamp.forEach(([k, v], i) => {
    const x = doc.left + i * (doc.contentW / 3);
    doc.text(k.toUpperCase(), { x, y: doc.cursor, size: 6.4, font: 'semi', color: PALETTE.gray });
    doc.text(v, { x, y: doc.cursor - 9, size: 7.6, font: 'reg', color: PALETTE.graphite });
  });
  doc.cursor -= 20;
}

function fmtStamp(iso) {
  try {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso).slice(0, 10);
    return fmtDate(d);
  } catch (e) { return String(iso).slice(0, 10); }
}

/* ---------------- spare parts ---------------- */
export function sparesPages(doc, cat, o, items, ctx) {
  doc.sectionOpener(ctxNo(ctx), 'Spare parts', 'Service and replacement items');
  doc.bookmark('Spare parts', 1);
  if (!items.length) {
    doc.para('No item in this catalog is classified as a spare part.', { size: 9.2, color: PALETTE.gray });
    return;
  }
  const groups = new Map();
  items.forEach((i) => {
    const k = i.subcategory || i.category || 'Spare parts';
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(i);
  });
  Array.from(groups.entries()).forEach(([name, list]) => {
    doc.ensure(80);
    doc.text(name, { x: doc.left, y: doc.cursor, size: 10.5, font: 'semi', color: PALETTE.navy });
    doc.text(`${list.length} items`, { x: doc.left, y: doc.cursor, size: 8, font: 'med', color: PALETTE.steel, align: 'right', boxW: doc.contentW });
    doc.cursor -= 6;
    doc.line(doc.left, doc.cursor, doc.right, doc.cursor, PALETTE.hair, 0.6);
    doc.cursor -= 6;
    doc.table({
      cols: [
        { label: 'Part code', width: 84 },
        { label: 'Part name', flex: 2.6 },
        { label: 'OEM / model no.', flex: 1.6 },
        { label: 'Manufacturer', flex: 1.4 },
        { label: 'UOM', width: 40 },
        { label: 'Fits', flex: 1.2 }
      ],
      rows: list.map((i) => [i.code, i.name || i.altName, [i.partNo, i.modelNo].filter(Boolean).join(' / '), i.manufacturer, i.uom, (cat.compat.get(i.id) || []).map((u) => u.modelCode).slice(0, 3).join(', ')]),
      zebra: true, size: 7.8, rowPad: 4, gapAfter: 12
    });
  });
}

/* ---------------- technical drawings / photographs ---------------- */
export async function drawingPages(doc, cat, o, items, ctx) {
  doc.addPage({ orientation: 'landscape', kind: 'section' });
  doc.sectionOpenerOnPage(ctxNo(ctx), 'Technical drawings & photographs', 'Recorded views, printed at full proportion');
  doc.bookmark('Technical drawings & photographs', 1);
  if (!items.length) {
    doc.para('No item in this catalog has an image on record.', { size: 9.2, color: PALETTE.gray });
    return;
  }
  const cells = [];
  for (const item of items) {
    for (const pid of item.photoIds.slice(0, 2)) cells.push({ item, pid, label: 'Product view' });
    for (const pid of item.installPhotoIds.slice(0, 1)) cells.push({ item, pid, label: `Installation position${item.station ? ` — ${item.station}` : ''}` });
  }
  const perPage = 4;
  for (let i = 0; i < cells.length; i += perPage) {
    const chunk = cells.slice(i, i + perPage);
    if (i > 0) doc.addPage({ orientation: 'landscape', section: 'Technical drawings' });
    if (i === 0) doc.bookmark('Drawing plates', 2);
    const W = doc.pageW;
    const gapX = 18;
    const gapY = 26;
    const cellW = (doc.contentW - gapX) / 2;
    const cellH = (doc.pageH - doc.m.top - doc.m.bottom - gapY) / 2;
    for (let k = 0; k < chunk.length; k++) {
      const c = chunk[k];
      const img = await ctx.img(c.pid);
      if (!img) continue;
      const col = k % 2;
      const row = Math.floor(k / 2);
      const x = doc.left + col * (cellW + gapX);
      const yTop = doc.contentTop - row * (cellH + gapY);
      const ratio = img.width && img.height ? img.width / img.height : 4 / 3;
      let w = cellW;
      let h = w / ratio;
      const boxH = cellH - 22;
      if (h > boxH) { h = boxH; w = h * ratio; }
      if (!doc.dry) {
        try {
          doc.page.page.drawImage(img.ref, { x: x + (cellW - w) / 2, y: yTop - h, width: w, height: h });
          doc.page.page.drawRectangle({ x: x, y: yTop - boxH, width: cellW, height: boxH, borderColor: doc.color(PALETTE.hair), borderWidth: 0.5 });
        } catch (e) { /* ignore */ }
      }
      doc.text(`PLATE ${String(i + k + 1).padStart(2, '0')}  ·  ${c.item.code}`, { x, y: yTop - boxH - 10, size: 7.4, font: 'semi', color: PALETTE.navy });
      doc.text(`${c.item.name || c.item.altName} — ${c.label}`, { x, y: yTop - boxH - 19, size: 7, font: 'reg', color: PALETTE.gray });
    }
  }
}

/* ---------------- maintenance information ---------------- */
export function maintenancePages(doc, cat, o, items, ctx) {
  doc.sectionOpener(ctxNo(ctx), 'Maintenance information', 'Fitting station, machine, storage and notes');
  doc.bookmark('Maintenance information', 1);
  if (!items.length) {
    doc.para('No item carries a station, machine, storage location or note.', { size: 9.2, color: PALETTE.gray });
    return;
  }
  const byStation = new Map();
  items.forEach((i) => {
    const k = i.station || 'No station recorded';
    if (!byStation.has(k)) byStation.set(k, []);
    byStation.get(k).push(i);
  });
  doc.para(`${items.length} items carry maintenance or fitting data, grouped by station.`, { size: 9, gap: 10 });
  Array.from(byStation.entries()).forEach(([station, list]) => {
    doc.ensure(80);
    doc.text(station, { x: doc.left, y: doc.cursor, size: 10.5, font: 'semi', color: PALETTE.navy });
    doc.text(`${list.length} items`, { x: doc.left, y: doc.cursor, size: 8, font: 'med', color: PALETTE.steel, align: 'right', boxW: doc.contentW });
    doc.cursor -= 6;
    doc.line(doc.left, doc.cursor, doc.right, doc.cursor, PALETTE.hair, 0.6);
    doc.cursor -= 6;
    doc.table({
      cols: [
        { label: 'Item code', width: 80 },
        { label: 'Description', flex: 2.6 },
        { label: 'Machine', flex: 1.2 },
        { label: 'Storage', flex: 1.2 },
        { label: 'Notes', flex: 1.8 }
      ],
      rows: list.map((i) => [i.code, i.name || i.altName, i.machine, i.storageLocation, i.remarks]),
      size: 7.6, rowPad: 4, headerH: 18, gapAfter: 12
    });
  });
}

/* ---------------- single item datasheet ---------------- */
export async function itemDatasheet(doc, cat, o, item, ctx) {
  doc.addPage({ section: 'Item data sheet' });
  const top = doc.contentTop;
  const imgW = 210;
  const leftW = doc.contentW - imgW - 22;
  const rightX = doc.left + leftW + 22;

  doc.text('ITEM DATA SHEET', { x: doc.left, y: top, size: 7.4, font: 'semi', color: PALETTE.steel });
  doc.text(T(o.revision) + ' · ' + T(o.date), { x: doc.left, y: top, size: 7.4, font: 'reg', color: PALETTE.gray, align: 'right', boxW: doc.contentW });
  doc.cursor = top - 22;
  doc.text(item.code, { x: doc.left, y: doc.cursor, size: 10, font: 'semi', color: PALETTE.steel });
  doc.cursor -= 26;
  doc.wrap(item.name || item.altName || '(no name)', leftW, 'semi', 22).slice(0, 3).forEach((ln) => {
    doc.text(ln, { x: doc.left, y: doc.cursor, size: 22, font: 'semi', color: PALETTE.navy });
    doc.cursor -= 24;
  });
  if (item.altName && item.altName !== item.name) {
    doc.text(item.altName, { x: doc.left, y: doc.cursor, size: 10, font: 'reg', color: PALETTE.gray });
    doc.cursor -= 14;
  }
  doc.cursor -= 6;
  doc.line(doc.left, doc.cursor, doc.left + leftW, doc.cursor, PALETTE.hair, 0.6);
  doc.cursor -= 14;
  if (item.description) doc.para(item.description, { size: 9.4, width: leftW, gap: 8 });
  doc.defs([
    { label: 'Manufacturer', value: item.manufacturer },
    { label: 'Brand', value: item.brand },
    { label: 'OEM number', value: item.partNo },
    { label: 'Model number', value: item.modelNo },
    { label: 'Category', value: [item.category, item.subcategory].filter(Boolean).join(' / ') },
    { label: 'Unit of measure', value: item.uom },
    { label: 'Status', value: item.status }
  ], { labelW: 96, size: 9, rowGap: 6 });

  // right: images
  let rCursor = top - 22;
  const save = doc.cursor;
  let fig = 1;
  for (const pid of item.photoIds.slice(0, 2)) {
    const img = await ctx.img(pid);
    if (!img) continue;
    doc.cursor = rCursor;
    doc.image(img, { boxW: imgW, boxH: 160, x: rightX, caption: `Fig. ${fig} — ${item.code}, product view`, border: true });
    rCursor = doc.cursor;
    fig++;
  }
  for (const pid of item.installPhotoIds.slice(0, 2)) {
    const img = await ctx.img(pid);
    if (!img) continue;
    doc.cursor = rCursor;
    doc.image(img, { boxW: imgW, boxH: 140, x: rightX, caption: `Fig. ${fig} — installation position${item.station ? ` (${item.station})` : ''}`, border: true });
    rCursor = doc.cursor;
    fig++;
  }
  doc.cursor = Math.min(save, rCursor);

  doc.ensure(110);
  doc.h3('Technical specifications');
  doc.defs([
    { label: 'Specification', value: item.specs, wide: true },
    { label: 'Material', value: item.material },
    { label: 'Dimensions', value: item.dimensions },
    { label: 'Weight', value: item.weight },
    { label: 'Country of origin', value: item.countryOfOrigin },
    { label: 'Department', value: item.department },
    { label: 'Fitting station', value: item.station },
    { label: 'Machine', value: item.machine },
    { label: 'Storage location', value: item.storageLocation },
    ...(o.includeCommercial ? [{ label: 'Supplier', value: item.supplier }, { label: 'Unit cost', value: item.cost }] : []),
    ...(item.attrs || []).map(([k, v]) => ({ label: k, value: v }))
  ], { labelW: 104, size: 9, rowGap: 6 });

  doc.ensure(80);
  doc.h3('Compatible bus models');
  const uses = cat.compat.get(item.id) || [];
  if (uses.length) {
    doc.table({
      cols: [{ label: 'Model', width: 80 }, { label: 'Model name', flex: 2 }, { label: 'System', flex: 1.6 }, { label: 'Qty / unit', width: 66, align: 'right' }, { label: 'UOM', width: 40 }, { label: 'Station', flex: 1.2 }],
      rows: uses.map((u) => [u.modelCode, u.modelName, u.system, u.qty, u.uom, u.station]),
      size: 8, rowPad: 4, headerH: 18, gapAfter: 12
    });
  } else {
    doc.para('Not linked to a bus model in this edition.', { size: 8.6, color: PALETTE.gray, gap: 10 });
  }

  const rel = cat.related.get(item.id) || [];
  if (rel.length) {
    doc.ensure(80);
    doc.h3('Related components');
    doc.table({
      cols: [{ label: 'Item code', width: 88 }, { label: 'Description', flex: 3 }, { label: 'UOM', width: 42 }, { label: 'Station', flex: 1.2 }],
      rows: rel.map((r) => [r.code, r.name || r.altName, r.uom, r.station]),
      size: 8, rowPad: 4, headerH: 18, gapAfter: 12
    });
  }
  if (item.remarks) {
    doc.ensure(50);
    doc.h3('Remarks');
    doc.para(item.remarks, { size: 8.6, gap: 8 });
  }
  doc.ensure(40);
  doc.line(doc.left, doc.cursor, doc.right, doc.cursor, PALETTE.hair, 0.6);
  doc.cursor -= 12;
  doc.text(`RECORD CREATED ${item.createdAt ? fmtStamp(item.createdAt) : '—'}   ·   LAST UPDATED ${item.updatedAt ? fmtStamp(item.updatedAt) : '—'}   ·   CATALOG ${T(o.revision)} · ${T(o.date)}`, {
    x: doc.left, y: doc.cursor, size: 6.8, font: 'reg', color: PALETTE.gray
  });
}
