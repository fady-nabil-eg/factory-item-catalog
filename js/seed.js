import * as DB from './db.js';

const CATEGORIES = [
  { ar: 'مواد خام', en: 'Raw materials' },
  { ar: 'مكونات', en: 'Components' },
  { ar: 'قطع غيار', en: 'Spare parts' },
  { ar: 'ميكانيكا', en: 'Mechanical' },
  { ar: 'كهرباء', en: 'Electrical' },
  { ar: 'مستهلكات', en: 'Consumables' },
  { ar: 'عدد وأدوات', en: 'Tools & equipment' },
  { ar: 'تغليف', en: 'Packaging' },
  { ar: 'منتجات تامة', en: 'Finished products' }
];

const SAMPLE = [
  { code: 'RM-0001', name: 'صاج ستانلس 304', nameEn: 'Stainless steel sheet 304', category: 'مواد خام', subcategory: 'صاج', uom: 'م²', specs: 'سُمك 1.5 مم · سطح مصنفر 2B', material: 'ستانلس ستيل 304', dimensions: '2000 × 1000 × 1.5 مم', weight: '24 كجم', manufacturer: 'Posco', countryOfOrigin: 'كوريا الجنوبية', supplier: 'الشرق للأستيل', department: 'التقطيع', station: 'محطة القص', storageLocation: 'رف A-01', photo: ['#0A2540', '#1B5FA8', 'RM-0001'] },
  { code: 'RM-0002', name: 'راتنج بوليستر', nameEn: 'Polyester resin', category: 'مواد خام', subcategory: 'كيماويات', uom: 'كجم', specs: 'راتنج غير مشبع · مدة الجيل 18 دقيقة', material: 'بوليستر', weight: '25 كجم للجركن', manufacturer: 'Sika', countryOfOrigin: 'مصر', department: 'التشطيب', station: 'محطة الدهان', storageLocation: 'مخزن الكيماويات' },
  { code: 'RM-0003', name: 'دهان إيبوكسي أسود', nameEn: 'Black epoxy paint', category: 'مواد خام', subcategory: 'دهانات', uom: 'لتر', specs: 'إيبوكسي ثنائي المكوّن · مقاوم للصدأ', material: 'إيبوكسي', manufacturer: 'Jotun', countryOfOrigin: 'الإمارات', department: 'التشطيب', station: 'محطة الدهان', storageLocation: 'غرفة الدهانات', photo: ['#12233A', '#2A4A6B', 'RM-0003'] },
  { code: 'CP-0011', name: 'شاسيه أتوبيس مجمّع', nameEn: 'Bus chassis assembly', category: 'مكونات', subcategory: 'هيكل', uom: 'قطعة', specs: 'شاسيه ملحوم 12 متر · معالج ضد الصدأ', material: 'حديد ST37', dimensions: '12000 × 2500 مم', weight: '1850 كجم', department: 'التجميع', station: 'محطة التجميع', storageLocation: 'ساحة التجميع' },
  { code: 'CP-0012', name: 'باب أتوبيس أوتوماتيك', nameEn: 'Automatic bus door', category: 'مكونات', subcategory: 'أبواب', uom: 'قطعة', specs: 'باب مفصلي · محرك 24 فولت · تحكم أوتوماتيك', manufacturer: 'Ventura', countryOfOrigin: 'تركيا', supplier: 'النيل للتوريدات', department: 'التجميع', station: 'محطة التجميع', photo: ['#0F3D5C', '#17608C', 'CP-0012'] },
  { code: 'SP-0101', name: 'فلتر زيت محرك', nameEn: 'Engine oil filter', category: 'قطع غيار', subcategory: 'فلاتر', uom: 'قطعة', partNo: 'LF-3345', modelNo: 'LF3345', manufacturer: 'Fleetguard', brand: 'Fleetguard', countryOfOrigin: 'الولايات المتحدة', machine: 'محرك أتوبيس', station: 'محطة الصيانة', storageLocation: 'رف B-04' },
  { code: 'SP-0102', name: 'سير مروحة', nameEn: 'Fan belt', category: 'قطع غيار', subcategory: 'سيور', uom: 'قطعة', partNo: 'AVX-13X1200', dimensions: '13 × 1200 مم', manufacturer: 'Gates', countryOfOrigin: 'ألمانيا', machine: 'محرك أتوبيس', station: 'محطة الصيانة' },
  { code: 'MC-0201', name: 'رولمان بلي 6205', nameEn: 'Ball bearing 6205', category: 'ميكانيكا', subcategory: 'رولمان بلي', uom: 'قطعة', specs: 'رولمان بلي أخدودي · 25×52×15 مم', material: 'صلب الكروم', dimensions: '25 × 52 × 15 مم', weight: '0.13 كجم', partNo: '6205-2RS', brand: 'SKF', manufacturer: 'SKF', countryOfOrigin: 'السويد', station: 'محطة التجميع', storageLocation: 'درج C-12' },
  { code: 'EL-0301', name: 'كابل نحاس 2×1.5', nameEn: 'Copper cable 2x1.5', category: 'كهرباء', subcategory: 'كابلات', uom: 'متر', specs: 'موصل نحاس 2×1.5 مم² · عزل PVC', material: 'نحاس', dimensions: '2 × 1.5 مم²', manufacturer: 'Elsewedy', countryOfOrigin: 'مصر', department: 'الكهرباء', station: 'محطة الكهرباء', storageLocation: 'بكرة D-02' },
  { code: 'EL-0302', name: 'كشاف LED 24V', nameEn: 'LED lamp 24V', category: 'كهرباء', subcategory: 'إضاءة', uom: 'قطعة', specs: '9 وات · 24 فولت DC · إضاءة داخلية', weight: '0.2 كجم', manufacturer: 'Philips', brand: 'Philips', countryOfOrigin: 'هولندا', department: 'الكهرباء', station: 'محطة الكهرباء', photo: ['#1A3A5A', '#3C6E9E', 'EL-0302'] },
  { code: 'CN-0401', name: 'قفاز حماية جلد', nameEn: 'Leather safety glove', category: 'مستهلكات', subcategory: 'سلامة', uom: 'زوج', specs: 'جلد بقري · مقاوم للحرارة حتى 200°م', material: 'جلد', department: 'السلامة والصحة المهنية', station: 'محطة اللحام', storageLocation: 'مخزن PPE', status: 'active' },
  { code: 'TL-0501', name: 'مفتاح عزم 1/2 بوصة', nameEn: 'Torque wrench 1/2"', category: 'عدد وأدوات', subcategory: 'عدد يدوية', uom: 'قطعة', specs: 'مدى 40–200 نيوتن.متر · دقة ±3%', material: 'صلب مطلي', dimensions: '460 مم', weight: '1.4 كجم', brand: 'Stanley', manufacturer: 'Stanley', countryOfOrigin: 'تايوان', department: 'الصيانة', station: 'محطة الصيانة', storageLocation: 'خزانة الأدوات' },
  { code: 'PK-0601', name: 'كرتونة تغليف كبيرة', nameEn: 'Large carton box', category: 'تغليف', subcategory: 'كراتين', uom: 'قطعة', specs: '5 طبقات · تحمل 40 كجم', material: 'كرتون مضلع', dimensions: '1200 × 800 × 900 مم', supplier: 'مصنع النصر للتغليف', countryOfOrigin: 'مصر', department: 'التخزين', station: 'المخزن', storageLocation: 'منطقة التغليف' },
  { code: 'FG-0701', name: 'أتوبيس GB 1200', nameEn: 'GB 1200 bus', category: 'منتجات تامة', subcategory: 'أتوبيسات', uom: 'وحدة', specs: '12 متر · 49 راكب · محرك ديزل', dimensions: '12000 × 2550 × 3300 مم', department: 'الإنتاج', station: 'محطة الفحص النهائي', photo: ['#0A2540', '#2E6BA8', 'FG-0701'] }
];

function placeholder(label, c1, c2) {
  const cv = document.createElement('canvas');
  cv.width = 800; cv.height = 600;
  const g = cv.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 800, 600);
  grad.addColorStop(0, c1); grad.addColorStop(1, c2);
  g.fillStyle = grad; g.fillRect(0, 0, 800, 600);
  g.strokeStyle = 'rgba(255,255,255,.10)'; g.lineWidth = 2;
  for (let x = 0; x <= 800; x += 64) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 600); g.stroke(); }
  for (let y = 0; y <= 600; y += 64) { g.beginPath(); g.moveTo(0, y); g.lineTo(800, y); g.stroke(); }
  g.fillStyle = 'rgba(255,255,255,.9)';
  g.font = '700 72px system-ui,Segoe UI,Tahoma,Arial';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(label, 400, 300);
  return new Promise((res) => cv.toBlob((b) => res(b), 'image/jpeg', 0.82));
}

export async function seedIfEmpty() {
  const seeded = await DB.getMeta('seeded', 0);
  if (seeded) return false;
  const cats = CATEGORIES.map((c, i) => ({
    id: 'cat-' + (i + 1), name: c.ar, nameEn: c.en, createdAt: new Date().toISOString()
  }));
  const now = Date.now();
  const items = [];
  const photos = [];
  for (let i = 0; i < SAMPLE.length; i++) {
    const s = SAMPLE[i];
    const id = 'seed-' + (i + 1);
    const created = new Date(now - (SAMPLE.length - i) * 36e5 * 9).toISOString();
    const updated = new Date(now - i * 36e5 * 4).toISOString();
    const it = {
      id, code: s.code, name: s.name, altName: s.nameEn || '', description: '',
      category: s.category, subcategory: s.subcategory || '', type: '', uom: s.uom || '',
      status: s.status || 'active',
      specs: s.specs || '', material: s.material || '', dimensions: s.dimensions || '',
      weight: s.weight || '', modelNo: s.modelNo || '', partNo: s.partNo || '',
      manufacturer: s.manufacturer || '', brand: s.brand || '', supplier: s.supplier || '',
      countryOfOrigin: s.countryOfOrigin || '',
      department: s.department || '', machine: s.machine || '', station: s.station || '',
      storageLocation: s.storageLocation || '', remarks: '',
      photoIds: [], installPhotoIds: [],
      createdAt: created, updatedAt: updated, deleted: 0, deletedAt: null
    };
    if (s.photo) {
      const blob = await placeholder(s.photo[2], s.photo[0], s.photo[1]);
      const pid = 'ph-' + id;
      photos.push({ id: pid, itemId: id, kind: 'item', mime: 'image/jpeg', blob, createdAt: created });
      it.photoIds.push(pid);
    }
    items.push(it);
  }
  await DB.putMany('categories', cats);
  await DB.putMany('items', items);
  if (photos.length) await DB.putMany('photos', photos);
  await DB.setMeta('seeded', 1);
  await DB.setMeta('schemaVersion', DB.DB_VERSION);
  return true;
}

export async function seedBuses() {
  if (await DB.getMeta('busesSeeded', 0)) return false;
  const models = await DB.getAll('models');
  const items = await DB.getAll('items');
  if (models.length || !items.length) { await DB.setMeta('busesSeeded', 1); return false; }
  const byCode = new Map(items.map((i) => [i.code, i.id]));
  if (!byCode.get('CP-0011') || !byCode.get('EL-0301')) { await DB.setMeta('busesSeeded', 1); return false; }
  const mid = 'mdl-gb1200';
  const now = new Date().toISOString();
  await DB.putRec('models', { id: mid, code: 'GB-1200', name: 'أتوبيس GB 1200', notes: 'موديل عيّنة — امسحه لما تضيف موديلاتك', createdAt: now, updatedAt: now, deleted: 0 });
  const L = (id, parentId, kind, code, label, qty, uom, station, sort) => ({
    id, modelId: mid, parentId, kind, itemId: code ? (byCode.get(code) || null) : null,
    label, qty, uom, station, sort, createdAt: now, updatedAt: now
  });
  const lines = [
    L('bom-1', null, 'group', null, 'مجموعة الشاسيه', 0, '', '', 1),
    L('bom-1-1', 'bom-1', 'item', 'CP-0011', '', 1, 'قطعة', 'محطة التجميع', 1),
    L('bom-1-2', 'bom-1', 'item', 'RM-0001', '', 12, 'م²', 'محطة القص', 2),
    L('bom-1-3', 'bom-1', 'item', 'MC-0201', '', 8, 'قطعة', 'محطة التجميع', 3),
    L('bom-1-4', 'bom-1', 'item', 'CP-0012', '', 2, 'قطعة', 'محطة التجميع', 4),
    L('bom-2', null, 'group', null, 'مجموعة الكهرباء', 0, '', '', 2),
    L('bom-2-1', 'bom-2', 'item', 'EL-0301', '', 60, 'متر', 'محطة الكهرباء', 1),
    L('bom-2-2', 'bom-2', 'group', null, 'لوحة الإضاءة', 0, '', '', 2),
    L('bom-2-2-1', 'bom-2-2', 'item', 'EL-0302', '', 14, 'قطعة', 'محطة الكهرباء', 1),
    L('bom-3', null, 'item', 'RM-0003', '', 18, 'لتر', 'محطة الدهان', 3),
    L('bom-4', null, 'item', 'CN-0401', '', 6, 'زوج', 'محطة اللحام', 4),
    L('bom-5', null, 'item', 'PK-0601', '', 1, 'قطعة', 'المخزن', 5)
  ];
  await DB.putMany('bom', lines);
  await DB.setMeta('busesSeeded', 1);
  return true;
}
