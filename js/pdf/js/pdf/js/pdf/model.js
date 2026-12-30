/* Turns the app's stored rows into the shape the catalog pages need.
   Pure data: no DOM, no storage. `bom` rows are flat with parentId links. */

const AR = /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/;

export const hasArabic = (s) => AR.test(String(s == null ? '' : s));

/** Latin-safe value: Arabic-only text cannot be set in the English edition. */
export function latin(v, fallback = '') {
  const s = String(v == null ? '' : v).trim();
  if (!s) return fallback;
  if (!AR.test(s)) return s;
  // A mixed value keeps its latin part only when that part still says something:
  // "Stainless steel sheet 304" survives, "صاج 304" does not become "304".
  const stripped = s.replace(/[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]+/g, ' ').replace(/\s+/g, ' ').trim();
  const letters = (stripped.match(/[A-Za-z]/g) || []).length;
  return letters >= 3 ? stripped : fallback;
}

function txt(v) { return String(v == null ? '' : v).replace(/\s+/g, ' ').trim(); }

export function buildCatalog({ items = [], categories = [], models = [], bom = [], options = {}, now = new Date() }) {
  const dropped = { values: 0 };
  const val = (v, fallback = '') => {
    const s = txt(v);
    if (!s) return fallback;
    const out = latin(s, '');
    if (!out) dropped.values++;
    return out || fallback;
  };

  const catNameEn = new Map();
  categories.forEach((c) => { if (c && c.name) catNameEn.set(txt(c.name), txt(c.nameEn) || ''); });

  const live = items.filter((i) => i && !i.deleted);
  const norm = live.map((i) => {
    const o = Object.assign({}, i);
    o.code = val(i.code, '—');
    const n1 = val(i.name, '');
    const n2 = val(i.altName, '');
    o.name = n1 || n2;
    o.altName = n1 && n2 && n1 !== n2 ? n2 : '';
    o.description = val(i.description, '');
    o.categoryRaw = txt(i.category);
    o.categoryEn = catNameEn.get(o.categoryRaw) ? latin(catNameEn.get(o.categoryRaw), '') : '';
    o.category = latin(txt(i.category), '') || o.categoryEn || 'Uncategorised';
    o.subcategory = val(i.subcategory, '');
    o.type = val(i.type, '');
    o.uom = val(i.uom, '');
    o.status = txt(i.status) === 'inactive' ? 'Inactive' : 'Active';
    o.specs = val(i.specs, '');
    o.material = val(i.material, '');
    o.dimensions = val(i.dimensions, '');
    o.weight = val(i.weight, '');
    o.modelNo = val(i.modelNo, '');
    o.partNo = val(i.partNo, '');
    o.manufacturer = val(i.manufacturer, '');
    o.brand = val(i.brand, '');
    o.supplier = val(i.supplier, '');
    o.cost = txt(i.cost);
    o.countryOfOrigin = val(i.countryOfOrigin, '');
    o.department = val(i.department, '');
    o.machine = val(i.machine, '');
    o.station = val(i.station, '');
    o.storageLocation = val(i.storageLocation, '');
    o.remarks = val(i.remarks, '');
    o.attrs = i.attrs && typeof i.attrs === 'object' ? Object.entries(i.attrs).map(([k, v]) => [val(k, ''), val(v, '')]).filter(([k]) => k) : [];
    o.photoIds = Array.isArray(i.photoIds) ? i.photoIds.slice() : [];
    o.installPhotoIds = Array.isArray(i.installPhotoIds) ? i.installPhotoIds.slice() : [];
    o.updatedAt = txt(i.updatedAt);
    o.createdAt = txt(i.createdAt);
    return o;
  });
  norm.sort((a, b) => String(a.code).localeCompare(String(b.code), 'en', { numeric: true }));
  const byId = new Map(norm.map((i) => [i.id, i]));

  /* ---- categories ---- */
  const catMap = new Map();
  norm.forEach((it) => {
    const key = it.categoryRaw || 'Uncategorised';
    if (!catMap.has(key)) {
      catMap.set(key, { key, name: it.category, nameEn: it.categoryEn, items: [] });
    }
    catMap.get(key).items.push(it);
  });
  const cats = Array.from(catMap.values()).sort((a, b) => b.items.length - a.items.length || String(a.name).localeCompare(String(b.name)));

  /* ---- models and their BOM trees ---- */
  const liveModels = models.filter((m) => m && !m.deleted);
  const bomByModel = new Map();
  bom.forEach((l) => {
    if (!l) return;
    if (!bomByModel.has(l.modelId)) bomByModel.set(l.modelId, []);
    bomByModel.get(l.modelId).push(l);
  });

  const modelList = liveModels.map((m) => {
    const lines = (bomByModel.get(m.id) || []).slice().sort((a, b) => (a.sort || 0) - (b.sort || 0));
    const byParent = new Map();
    lines.forEach((l) => {
      const k = l.parentId || null;
      if (!byParent.has(k)) byParent.set(k, []);
      byParent.get(k).push(l);
    });
    const kids = (pid) => byParent.get(pid) || [];
    let itemCount = 0;
    let maxDepth = 0;
    const walk = (pid, depth, out) => {
      maxDepth = Math.max(maxDepth, depth);
      kids(pid).forEach((l) => {
        const it = l.itemId ? byId.get(l.itemId) : null;
        const node = {
          id: l.id,
          kind: l.kind === 'group' ? 'group' : 'item',
          label: val(l.label, '') || (it ? it.name : '') || 'Group',
          qty: txt(l.qty),
          uom: val(l.uom, it ? it.uom : ''),
          station: val(l.station, ''),
          item: it || null,
          depth,
          children: []
        };
        if (node.kind === 'item') itemCount++;
        out.push(node);
        walk(l.id, depth + 1, node.children);
      });
      return out;
    };
    const tree = walk(null, 1, []);
    const flat = [];
    const flatten = (nodes) => nodes.forEach((n) => { flat.push(n); flatten(n.children); });
    flatten(tree);
    // top-level groups are the vehicle systems; loose top-level items form one section
    const systems = [];
    tree.forEach((n) => {
      if (n.kind === 'group') {
        const own = [];
        const collect = (node) => node.children.forEach((c) => { own.push(c); collect(c); });
        collect(n);
        systems.push({ id: n.id, label: n.label || `Group ${systems.length + 1}`, lines: own, node: n });
      }
    });
    const loose = tree.filter((n) => n.kind === 'item');
    if (loose.length) systems.push({ id: 'loose', label: 'Loose items', lines: loose, node: null });

    return {
      id: m.id,
      code: val(m.code, '—'),
      name: val(m.name, ''),
      notes: val(m.notes, ''),
      customer: val(m.customer, ''),
      photoIds: Array.isArray(m.photoIds) ? m.photoIds.slice() : [],
      attrs: m.attrs && typeof m.attrs === 'object'
        ? Object.entries(m.attrs).map(([k, v]) => [val(k, ''), val(v, '')]).filter(([k]) => k)
        : [],
      tree,
      flat,
      systems,
      stats: {
        lines: flat.length,
        items: itemCount,
        groups: flat.filter((n) => n.kind === 'group').length,
        depth: maxDepth,
        systems: systems.length
      }
    };
  }).sort((a, b) => String(a.code).localeCompare(String(b.code), 'en', { numeric: true }));

  /* ---- where each item is used ---- */
  const compat = new Map();
  modelList.forEach((m) => {
    m.flat.forEach((n) => {
      if (!n.item) return;
      const arr = compat.get(n.item.id) || [];
      arr.push({ modelId: m.id, modelCode: m.code, modelName: m.name, qty: n.qty, uom: n.uom, station: n.station, system: systemOf(m, n) });
      compat.set(n.item.id, arr);
    });
  });
  function systemOf(m, node) {
    for (const s of m.systems) if (s.lines.indexOf(node) >= 0) return s.label;
    return '';
  }

  /* ---- sibling / related items ---- */
  const related = new Map();
  norm.forEach((it) => {
    const sibs = norm.filter((o) => o.id !== it.id && (
      (it.subcategory && o.subcategory === it.subcategory && o.categoryRaw === it.categoryRaw) ||
      (!it.subcategory && o.categoryRaw === it.categoryRaw)
    ));
    related.set(it.id, sibs.slice(0, 6));
  });

  const spares = norm.filter((i) => /spare|قطع غيار/i.test(i.categoryRaw) || /spare/i.test(i.type));
  const drawings = norm.filter((i) => i.photoIds.length || i.installPhotoIds.length);
  const maintenance = norm.filter((i) => i.station || i.machine || i.storageLocation || i.remarks);
  const withSpecs = norm.filter((i) => i.specs || i.material || i.dimensions || i.weight);

  return {
    items: norm,
    byId,
    categories: cats,
    models: modelList,
    compat,
    related,
    spares,
    drawings,
    maintenance,
    withSpecs,
    dropped,
    now,
    counts: {
      items: norm.length,
      categories: cats.length,
      models: modelList.length,
      bomLines: bom.filter((l) => l && !l.deleted).length,
      spares: spares.length,
      drawings: drawings.length,
      photos: norm.reduce((a, i) => a + i.photoIds.length + i.installPhotoIds.length, 0)
    }
  };
}

/** Items of a model, de-duplicated, in BOM order. */
export function modelItems(model) {
  const seen = new Set();
  const out = [];
  model.flat.forEach((n) => {
    if (!n.item || seen.has(n.item.id)) return;
    seen.add(n.item.id);
    out.push(n.item);
  });
  return out;
}
