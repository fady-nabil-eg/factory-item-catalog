/* Catalog PDF engine.
   Pure layout + drawing: no DOM, no fetch, no storage. Everything it needs
   (the pdf-lib namespace, the PDFDocument, embedded fonts, image bytes) is
   handed in, so the same code runs in the browser and in a test harness.

   Design notes
   - A4 portrait by default; any page can be landscape (wide tables/drawings).
   - Pages are numbered and headed at finish(), when the total is known.
   - Sections are paginated by a measuring pass, so the table of contents can
     print real page numbers, and the PDF gets a real outline (bookmarks).
*/

export const A4 = { w: 595.276, h: 841.89 };

export const PALETTE = {
  navy: [0.039, 0.145, 0.251],      // #0A2540  headings, cover
  navyDeep: [0.024, 0.098, 0.176],  // #06192D  cover gradient base
  steel: [0.106, 0.373, 0.659],     // #1B5FA8  accent
  graphite: [0.153, 0.196, 0.243],  // #273240  body text
  gray: [0.396, 0.447, 0.502],      // #65727F  secondary text
  hair: [0.827, 0.863, 0.906],      // #D3DCE7  rules
  wash: [0.953, 0.965, 0.976],      // #F3F6F9  table wash
  washDeep: [0.906, 0.929, 0.953],  // #E7EDF3
  signal: [0.784, 0.063, 0.180],    // #C8102E  revision mark only
  white: [1, 1, 1]
};

const FONTS = ['reg', 'med', 'semi', 'bold'];

export class Doc {
  /**
   * @param {object} o
   * @param {object} o.lib      pdf-lib namespace (PDFDocument, rgb, ...)
   * @param {object} o.pdf      PDFDocument instance
   * @param {object} o.fonts    { reg, med, semi, bold } -> embedded PDFFont
   * @param {object} o.meta     { title, subject, author, keywords, creator }
   * @param {object} o.texts    UI strings for header/footer labels
   * @param {boolean} o.dry     measuring pass: paginate but draw nothing
   */
  constructor({ lib, pdf, fonts, meta = {}, texts = {}, dry = false }) {
    this.lib = lib;
    this.pdf = pdf;
    this.fonts = fonts;
    this.meta = meta;
    this.texts = texts;
    this.dry = dry;
    this.pages = [];        // { page, orientation, section, numbered, kind }
    this.page = null;
    this.cursor = 0;
    this.toc = [];          // { title, level, pageIndex, y, id }
    this.section = '';
    this.sectionNumber = '';
    this.margins = { top: 76, bottom: 62, left: 46, right: 46 };
    this.landscapeMargins = { top: 70, bottom: 58, left: 44, right: 44 };
    this._colCache = new Map();
    this.stats = { pages: 0, images: 0, tables: 0, overflow: [] };
  }

  /* ---------- primitives ---------- */
  color(rgb) { return this.lib.rgb(rgb[0], rgb[1], rgb[2]); }

  get pageW() { return this.pages.length ? this.pages[this.pages.length - 1].w : A4.w; }
  get pageH() { return this.pages.length ? this.pages[this.pages.length - 1].h : A4.h; }
  get m() { return this.page && this.page.orientation === 'landscape' ? this.landscapeMargins : this.margins; }
  get left() { return this.m.left; }
  get right() { return this.pageW - this.m.right; }
  get contentW() { return this.right - this.left; }
  get contentTop() { return this.pageH - this.m.top; }
  get contentBottom() { return this.m.bottom; }

  /** Start a page. orientation: 'portrait' | 'landscape'. */
  addPage({ orientation = 'portrait', section = null, numbered = true, kind = 'body' } = {}) {
    const size = orientation === 'landscape' ? { w: A4.h, h: A4.w } : { w: A4.w, h: A4.h };
    const page = this.pdf.addPage([size.w, size.h]);
    const rec = { page, orientation, w: size.w, h: size.h, section: section == null ? this.section : section, numbered, kind };
    this.pages.push(rec);
    this.page = rec;
    this.cursor = this.contentTop;
    return rec;
  }

  /** Page break if the next block would not fit. */
  ensure(h, opts = {}) {
    if (this.cursor - h >= this.contentBottom) return false;
    const orientation = (this.page && this.page.orientation) || 'portrait';
    this.addPage({ orientation: opts.orientation || orientation, section: opts.section, kind: opts.kind || 'body' });
    return true;
  }

  /** Guard against a caller forgetting a page: always safe to call before drawing. */
  need() { if (!this.page) this.addPage({}); }

  rect(x, y, w, h, color, opts = {}) {
    if (this.dry) return;
    this.page.page.drawRectangle({
      x, y, width: w, height: h,
      color: color ? this.color(color) : undefined,
      borderColor: opts.borderColor ? this.color(opts.borderColor) : undefined,
      borderWidth: opts.borderWidth == null ? 0 : opts.borderWidth,
      opacity: opts.opacity == null ? 1 : opts.opacity,
      borderOpacity: opts.borderOpacity == null ? 1 : opts.borderOpacity
    });
  }

  line(x1, y1, x2, y2, color = PALETTE.hair, thickness = 0.6) {
    if (this.dry) return;
    this.page.page.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness, color: this.color(color) });
  }

  /** Width of a string at a size. */
  width(str, font = 'reg', size = 9) {
    const f = this.fonts[font] || this.fonts.reg;
    try { return f.widthOfTextAtSize(String(str == null ? '' : str), size); } catch (e) { return 0; }
  }

  /**
   * Draw one line of text. y is the BASELINE. Returns the drawn width.
   * align: 'left' | 'right' | 'center' relative to the given box.
   */
  text(str, { x = this.left, y = this.cursor, size = 9, font = 'reg', color = PALETTE.graphite, align = 'left', boxW = null, opacity = 1 } = {}) {
    const s = str == null ? '' : String(str);
    if (!s) return 0;
    const w = this.width(s, font, size);
    let px = x;
    if (align === 'right') px = (boxW == null ? this.contentW : boxW) + x - w;
    else if (align === 'center') px = x + ((boxW == null ? this.contentW : boxW) - w) / 2;
    if (!this.dry) {
      this.page.page.drawText(s, {
        x: px, y, size, font: this.fonts[font] || this.fonts.reg,
        color: this.color(color), opacity
      });
    }
    return w;
  }

  /** Wrap text into lines that fit width. Keeps long tokens (codes) unbroken unless they cannot fit. */
  wrap(str, width, font = 'reg', size = 9) {
    const s = String(str == null ? '' : str).replace(/\s+/g, ' ').trim();
    if (!s) return [];
    const words = s.split(' ');
    const lines = [];
    let cur = '';
    for (let i = 0; i < words.length; i++) {
      const word = words[i];
      const test = cur ? cur + ' ' + word : word;
      if (this.width(test, font, size) <= width) { cur = test; continue; }
      if (cur) { lines.push(cur); cur = ''; }
      // a single word wider than the column: hard-split it
      if (this.width(word, font, size) > width) {
        let chunk = '';
        for (const ch of word) {
          if (this.width(chunk + ch, font, size) > width && chunk) { lines.push(chunk); chunk = ch; }
          else chunk += ch;
        }
        cur = chunk;
      } else cur = word;
    }
    if (cur) lines.push(cur);
    return lines;
  }

  /**
   * A paragraph. Advances the cursor. Returns the height used.
   */
  para(str, opts = {}) {
    this.need();
    const size = opts.size || 9.5;
    const font = opts.font || 'reg';
    const lh = opts.lineHeight || size * 1.5;
    const x = opts.x == null ? this.left : opts.x;
    const boxW = opts.width == null ? (this.right - x) : opts.width;
    const color = opts.color || PALETTE.graphite;
    const align = opts.align || 'left';
    const lines = Array.isArray(str) ? str : this.wrap(str, boxW, font, size);
    const gap = opts.gap == null ? 0 : opts.gap;
    for (let i = 0; i < lines.length; i++) {
      if (this.cursor - lh < this.contentBottom) this.addPage({ section: opts.section });
      this.text(lines[i], { x, y: this.cursor - size * 0.78, size, font, color, align, boxW });
      this.cursor -= lh;
    }
    this.cursor -= gap;
    return lines.length * lh + gap;
  }

  spacer(h) { this.cursor -= h; }

  hr({ color = PALETTE.hair, thickness = 0.6, gap = 0 } = {}) {
    this.need();
    this.cursor -= gap;
    this.line(this.left, this.cursor, this.right, this.cursor, color, thickness);
    this.cursor -= gap;
  }

  /** A bookmark entry (also used for the printed TOC when level <= 2). */
  bookmark(title, level = 1, opts = {}) {
    this.need();
    const entry = {
      title: String(title),
      number: level === 1 ? (opts.number != null ? opts.number : this.currentSectionNo) : null,
      level,
      pageIndex: this.pages.length - 1,
      y: opts.y == null ? this.cursor : opts.y,
      toc: opts.toc !== false
    };
    this.toc.push(entry);
    return entry;
  }

  /* ---------- composite blocks ---------- */

  /** Section opener: big ghost number, title, optional kicker, rule. */
  sectionOpener(number, title, kicker = '') {
    this.addPage({ section: title, kind: 'section' });
    return this.sectionOpenerOnPage(number, title, kicker);
  }

  /** Section opener drawn on the page already open (for landscape dividers). */
  sectionOpenerOnPage(number, title, kicker = '') {
    this.currentSectionNo = number;
    if (this.page) this.page.section = title;
    const top = this.contentTop;
    if (number) {
      this.text(String(number).padStart(2, '0'), {
        x: this.left - 2, y: top - 44, size: 50, font: 'bold', color: PALETTE.washDeep
      });
      this.cursor = top - 58;
    } else {
      this.cursor = top - 6;
    }
    this.cursor -= 2;
    this.text(title.toUpperCase(), { x: this.left, y: this.cursor, size: 20, font: 'semi', color: PALETTE.navy });
    this.cursor -= 12;
    if (kicker) {
      this.text(kicker, { x: this.left, y: this.cursor, size: 8.5, font: 'med', color: PALETTE.steel });
      this.cursor -= 10;
    }
    this.line(this.left, this.cursor, this.left + 64, this.cursor, PALETTE.steel, 2);
    this.cursor -= 20;
    return this;
  }

  h2(title, opts = {}) {
    const size = opts.size || 13;
    this.ensure(size + 26);
    this.cursor -= opts.gapTop == null ? 6 : opts.gapTop;
    this.text(title, { x: this.left, y: this.cursor, size, font: 'semi', color: PALETTE.navy });
    this.cursor -= 6;
    this.line(this.left, this.cursor, this.right, this.cursor, PALETTE.hair, 0.6);
    this.cursor -= 12;
    return this;
  }

  h3(title, opts = {}) {
    this.ensure(20);
    this.cursor -= opts.gapTop == null ? 4 : opts.gapTop;
    this.text(String(title).toUpperCase(), { x: this.left, y: this.cursor, size: 8.2, font: 'semi', color: PALETTE.steel });
    this.cursor -= 13;
    return this;
  }

  /** Page title block for pages inside a section. */
  pageTitle(kicker, title, sub = '') {
    this.need();
    if (kicker) {
      this.text(String(kicker).toUpperCase(), { x: this.left, y: this.cursor, size: 7.2, font: 'semi', color: PALETTE.steel });
      this.cursor -= 15;
    }
    const lines = this.wrap(title, this.contentW, 'semi', 16);
    lines.slice(0, 3).forEach((ln) => {
      this.text(ln, { x: this.left, y: this.cursor, size: 16, font: 'semi', color: PALETTE.navy });
      this.cursor -= 18;
    });
    if (sub) {
      this.text(sub, { x: this.left, y: this.cursor, size: 8.6, font: 'reg', color: PALETTE.gray });
      this.cursor -= 10;
    }
    this.cursor -= 2;
    this.line(this.left, this.cursor, this.right, this.cursor, PALETTE.hair, 0.6);
    this.cursor -= 14;
    return this;
  }

  /**
   * Key/value definition rows, two per line when narrow values.
   * items: [{ label, value, wide }]
   */
  defs(items, opts = {}) {
    const labelW = opts.labelW || 96;
    const size = opts.size || 9;
    const valueFont = opts.valueFont || 'reg';
    const rowGap = opts.rowGap == null ? 7 : opts.rowGap;
    const x = this.left;
    for (const it of items) {
      const value = it.value == null || it.value === '' ? (opts.empty || '—') : String(it.value);
      const valueW = (it.wide ? this.contentW : this.contentW) - labelW;
      const lines = this.wrap(value, valueW, valueFont, size);
      const lhD = size * 1.45;
      const h = Math.max(1, lines.length) * lhD + rowGap;
      this.ensure(h);
      const top = this.cursor;
      this.text(it.label, { x, y: top - size * 0.82, size: size - 0.6, font: 'med', color: PALETTE.gray });
      let ly = top - size * 0.82;
      for (let i = 0; i < lines.length; i++) {
        this.text(lines[i], { x: x + labelW, y: ly, size, font: valueFont, color: it.strong ? PALETTE.navy : PALETTE.graphite });
        ly -= lhD;
      }
      this.cursor = top - Math.max(1, lines.length) * lhD - rowGap;
    }
    return this;
  }

  /**
   * Table with a repeating header row.
   * spec = { cols: [{ label, width, align, font }], rows: [ [..] | {cells, type} ],
   *          size, rowPad, headerFill, zebra, minRowH, groupFill }
   */
  table(spec) {
    this.need();
    this.stats.tables++;
    const size = spec.size || 8;
    const pad = spec.rowPad == null ? 5 : spec.rowPad;
    const lh = size * 1.32;
    const cols = this.resolveCols(spec.cols);
    const x0 = this.left;
    const headerH = spec.header === false ? 0 : (spec.headerH || size + pad * 2 + 2);
    const totalW = cols.reduce((a, c) => a + c.w, 0);

    const drawHeader = () => {
      if (spec.header === false) return;
      const y = this.cursor;
      this.rect(x0, y - headerH, totalW, headerH, spec.headerFill || PALETTE.navy);
      cols.forEach((c) => {
        const lines = this.wrap(c.label, c.w - pad * 2, 'semi', size);
        const line = lines[0] || '';
        this.text(line, {
          x: x0 + c.x + pad, y: y - headerH + pad + 1.5, size, font: 'semi',
          color: PALETTE.white, align: c.align, boxW: c.w - pad * 2
        });
      });
      this.cursor -= headerH;
    };

    drawHeader();
    let rowsOnPage = 0;
    for (let r = 0; r < spec.rows.length; r++) {
      const raw = spec.rows[r];
      const row = Array.isArray(raw) ? { cells: raw } : raw;
      const isGroup = row.type === 'group';
      const isTotal = row.type === 'total';

      let h;
      let cellLines = [];
      if (isGroup) {
        h = size * 1.35 + pad * 1.4;
      } else {
        cellLines = cols.map((c, i) => {
          const v = row.cells[i] == null ? '' : String(row.cells[i]);
          return this.wrap(v, c.w - pad * 2, c.font || (isTotal ? 'semi' : 'reg'), size);
        });
        const maxLines = cellLines.reduce((a, l) => Math.max(a, l.length), 1);
        h = Math.max(spec.minRowH || 0, maxLines * lh + pad * 1.5);
      }

      // page break: repeat header, keep group rows with at least one child row
      if (this.cursor - h < this.contentBottom) {
        this.addPage({ orientation: this.page.orientation, section: this.page.section });
        drawHeader();
        rowsOnPage = 0;
      }
      const y = this.cursor;
      if (isGroup) {
        this.rect(x0, y - h, totalW, h, spec.groupFill || PALETTE.washDeep);
        this.text(String(row.cells[0] || ''), {
          x: x0 + pad, y: y - h + pad * 0.8 + 1.5, size: size + 0.4, font: 'semi', color: PALETTE.navy
        });
        if (row.cells[1] != null && row.cells[1] !== '') {
          this.text(String(row.cells[1]), {
            x: x0, y: y - h + pad * 0.8 + 1.5, size, font: 'med', color: PALETTE.steel,
            align: 'right', boxW: totalW - pad
          });
        }
      } else {
        if (spec.zebra && rowsOnPage % 2 === 1) this.rect(x0, y - h, totalW, h, spec.zebraFill || PALETTE.wash);
        cols.forEach((c, i) => {
          const lines = cellLines[i] || [];
          let ty = y - pad * 0.75 - size * 0.95;
          for (const ln of lines) {
            this.text(ln, {
              x: x0 + c.x + pad, y: ty, size, font: c.font || (isTotal ? 'semi' : 'reg'),
              color: isTotal ? PALETTE.navy : PALETTE.graphite, align: c.align, boxW: c.w - pad * 2
            });
            ty -= lh;
          }
        });
      }
      // hairline under the row
      if (!isGroup) this.line(x0, y - h, x0 + totalW, y - h, PALETTE.hair, 0.45);
      this.cursor = y - h;
      rowsOnPage++;
    }
    if (spec.footerRule !== false) this.line(x0, this.cursor, x0 + totalW, this.cursor, PALETTE.navy, 0.9);
    this.cursor -= spec.gapAfter == null ? 14 : spec.gapAfter;
    return this;
  }

  /** Column widths: fixed `width`, or share of `flex` on whatever is left. */
  resolveCols(cols) {
    const avail = this.contentW;
    let fixed = 0;
    let flex = 0;
    cols.forEach((c) => { if (c.width) fixed += c.width; else flex += (c.flex || 1); });
    const rest = Math.max(0, avail - fixed);
    let x = 0;
    return cols.map((c) => {
      const w = c.width ? c.width : rest * ((c.flex || 1) / (flex || 1));
      const col = { ...c, w, x };
      x += w;
      return col;
    });
  }

  /** Image: fit inside a box, never stretch. bytes = Uint8Array. */
  image(img, { boxW, boxH, x = null, y = null, caption = '', border = false } = {}) {
    this.need();
    if (!img) return 0;
    const maxW = boxW == null ? this.contentW : boxW;
    const maxH = boxH == null ? 240 : boxH;
    const ratio = img.width && img.height ? img.width / img.height : 4 / 3;
    let w = maxW;
    let h = w / ratio;
    if (h > maxH) { h = maxH; w = h * ratio; }
    const bx = x == null ? this.left : x;
    const by = y == null ? this.cursor - h : y - h;
    if (!this.dry) {
      try {
        this.page.page.drawImage(img.ref, { x: bx, y: by, width: w, height: h });
        this.stats.images++;
      } catch (e) { /* an unreadable image must never break the catalog */ }
    }
    if (border) this.rect(bx, by, w, h, null, { borderColor: PALETTE.hair, borderWidth: 0.6 });
    if (y == null) this.cursor = by;
    if (caption) {
      this.cursor -= 4;
      this.text(caption, { x: bx, y: this.cursor - 6.5, size: 7.2, font: 'reg', color: PALETTE.gray, boxW: w });
      this.cursor -= 12;
    }
    return h;
  }

  /* ---------- finish: headers, footers, outline, links ---------- */
  finish() {
    const { lib, pdf } = this;
    const total = this.pages.length;
    this.stats.pages = total;
    const bodyPages = this.pages.filter((p) => p.numbered);
    let n = 0;
    for (const rec of this.pages) {
      if (!rec.numbered) continue;
      n++;
      const page = rec.page;
      const W = rec.w;
      const H = rec.h;
      const m = rec.orientation === 'landscape' ? this.landscapeMargins : this.margins;
      const left = m.left;
      const right = W - m.right;
      // header
      if (rec.kind !== 'cover') {
        const hy = H - m.top + 26;
        this.page = rec;
        this.text(this.meta.headerTitle || '', { x: left, y: hy, size: 7.2, font: 'semi', color: PALETTE.navy });
        const sect = rec.kind === 'section' ? '' : (rec.section || '');
        if (sect) this.text(sect.toUpperCase(), { x: left, y: hy, size: 7.2, font: 'reg', color: PALETTE.gray, align: 'right', boxW: right - left });
        page.drawLine({ start: { x: left, y: hy - 6 }, end: { x: right, y: hy - 6 }, thickness: 0.5, color: this.color(PALETTE.hair) });
        // footer
        const fy = m.bottom - 26;
        const rev = [this.meta.revision, this.meta.date].filter(Boolean).join('  ·  ');
        this.text(this.meta.footerLeft || '', { x: left, y: fy, size: 7, font: 'reg', color: PALETTE.gray });
        this.text(rev, { x: left, y: fy, size: 7, font: 'reg', color: PALETTE.gray, align: 'center', boxW: right - left });
        this.text(`Page ${n} of ${bodyPages.length}`, { x: left, y: fy, size: 7, font: 'med', color: PALETTE.navy, align: 'right', boxW: right - left });
        page.drawLine({ start: { x: left, y: fy + 10 }, end: { x: right, y: fy + 10 }, thickness: 0.5, color: this.color(PALETTE.hair) });
      }
    }
    this.page = this.pages[this.pages.length - 1] || null;
    this.buildOutline();
    this.setMeta();
  }

  /** Real PDF outline (bookmarks panel) + clickable TOC handled by the caller. */
  buildOutline() {
    const { lib, pdf } = this;
    const ctx = pdf.context;
    const entries = this.toc.filter((e) => e.title);
    if (!entries.length) return;
    const P = lib.PDFName;
    const refs = entries.map(() => ctx.nextRef());
    // build a tree by level
    const root = { children: [], parent: null };
    const stack = [{ level: 0, node: root }];
    entries.forEach((e, i) => {
      const node = { entry: e, ref: refs[i], children: [], parent: null };
      while (stack.length > 1 && stack[stack.length - 1].level >= e.level) stack.pop();
      const parent = stack[stack.length - 1].node;
      node.parent = parent;
      parent.children.push(node);
      stack.push({ level: e.level, node });
    });

    const destOf = (e) => {
      const rec = this.pages[e.pageIndex];
      if (!rec) return ctx.obj([pdf.getPage(0).ref, P.of('XYZ'), 0, A4.h, null]);
      return ctx.obj([rec.page.ref, P.of('XYZ'), 0, Math.max(0, Math.min(rec.h, e.y + 20)), null]);
    };

    const writeNode = (node, parentRef) => {
      const kids = node.children;
      const dict = ctx.obj({
        Title: lib.PDFString.of(node.entry.title),
        Parent: parentRef,
        Dest: destOf(node.entry)
      });
      if (kids.length) {
        dict.set(P.of('First'), kids[0].ref);
        dict.set(P.of('Last'), kids[kids.length - 1].ref);
        dict.set(P.of('Count'), lib.PDFNumber.of(kids.length));
      }
      ctx.assign(node.ref, dict);
      kids.forEach((k, i) => {
        writeNode(k, node.ref);
        const kd = ctx.lookup(k.ref);
        if (i > 0) kd.set(P.of('Prev'), kids[i - 1].ref);
        if (i < kids.length - 1) kd.set(P.of('Next'), kids[i + 1].ref);
      });
    };

    const outlineRef = ctx.nextRef();
    // Top-level entries need the same Prev/Next chain as nested ones: without it
    // a viewer walks /First once and stops, so every other bookmark is invisible.
    root.children.forEach((k, i) => {
      writeNode(k, outlineRef);
      const kd = ctx.lookup(k.ref);
      if (i > 0) kd.set(P.of('Prev'), root.children[i - 1].ref);
      if (i < root.children.length - 1) kd.set(P.of('Next'), root.children[i + 1].ref);
    });
    const outlineDict = ctx.obj({
      Type: P.of('Outlines'),
      First: root.children[0].ref,
      Last: root.children[root.children.length - 1].ref,
      Count: lib.PDFNumber.of(entries.length)
    });
    ctx.assign(outlineRef, outlineDict);
    pdf.catalog.set(P.of('Outlines'), outlineRef);
    pdf.catalog.set(P.of('PageMode'), P.of('UseOutlines'));
  }

  setMeta() {
    const { pdf, meta } = this;
    try {
      pdf.setTitle(meta.title || 'Catalog');
      pdf.setSubject(meta.subject || '');
      pdf.setAuthor(meta.author || '');
      pdf.setKeywords((meta.keywords || '').split(',').map((s) => s.trim()).filter(Boolean));
      pdf.setCreator(meta.creator || 'Factory Item Catalog');
      pdf.setProducer('Factory Item Catalog PDF export');
      pdf.setCreationDate(new Date());
    } catch (e) { /* metadata is not worth failing an export */ }
  }

  /** Internal link annotation for a TOC line (rect in PDF user space). */
  linkTo(rect, target) {
    if (this.dry || !target) return;
    const { lib } = this;
    const ctx = this.pdf.context;
    const rec = this.pages[target.pageIndex];
    if (!rec) return;
    const P = lib.PDFName;
    const annot = ctx.obj({
      Type: P.of('Annot'),
      Subtype: P.of('Link'),
      Rect: ctx.obj([rect.x1, rect.y1, rect.x2, rect.y2]),
      Border: ctx.obj([0, 0, 0]),
      F: lib.PDFNumber.of(4),
      Dest: ctx.obj([rec.page.ref, P.of('XYZ'), 0, Math.max(0, Math.min(rec.h, target.y + 20)), null])
    });
    const annotRef = ctx.register(annot);
    const page = this.page.page;
    const existing = page.node.get(P.of('Annots'));
    if (existing) existing.push(annotRef);
    else page.node.set(P.of('Annots'), ctx.obj([annotRef]));
  }

  /** Draw a clickable TOC row: title, dot leader, page number. */
  tocRow(entry, { size = 9.5, indent = 0, showPage = true } = {}) {
    this.ensure(size + 10);
    let x = this.left + indent;
    const pageLabel = showPage ? String(entry.pageNo == null ? '' : entry.pageNo) : '';
    const pageW = pageLabel ? this.width(pageLabel, 'semi', size) + 6 : 0;
    const y = this.cursor - size;
    if (entry.level === 1 && entry.number != null) {
      this.text(String(entry.number).padStart(2, '0'), { x, y, size: size - 1.6, font: 'semi', color: PALETTE.steel });
      x += 26;
    }
    this.text(entry.title, { x, y, size, font: entry.level === 1 ? 'semi' : 'reg', color: entry.level === 1 ? PALETTE.navy : PALETTE.graphite, boxW: this.right - x - pageW });
    if (pageLabel) this.text(pageLabel, { x, y, size: size - 0.5, font: 'med', color: PALETTE.steel, align: 'right', boxW: this.right - x });
    // leader dots
    const titleW = Math.min(this.width(entry.title, entry.level === 1 ? 'semi' : 'reg', size), this.right - x - pageW - 8);
    const dotsFrom = x + titleW + 6;
    const dotsTo = this.right - pageW - 4;
    if (dotsTo - dotsFrom > 10 && !this.dry) {
      this.page.page.drawLine({
        start: { x: dotsFrom, y: y + 1.2 }, end: { x: dotsTo, y: y + 1.2 },
        thickness: 0.4, color: this.color(PALETTE.hair), dashArray: [0.8, 2.2]
      });
    }
    this.linkTo({ x1: x, y1: y - 3, x2: this.right, y2: y + size + 2 }, entry.target);
    this.cursor -= size + 7;
    return this;
  }
}

/* ---------- helpers used by section builders ---------- */

export function fmtDate(d = new Date()) {
  const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  return `${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}`;
}

export function clean(v, fallback = '') {
  if (v == null) return fallback;
  const s = String(v).replace(/\s+/g, ' ').trim();
  return s || fallback;
}

export function num(v) {
  if (v == null || v === '') return null;
  const m = String(v).replace(/[^\d.\-]/g, '');
  const n = parseFloat(m);
  return Number.isFinite(n) ? n : null;
}
