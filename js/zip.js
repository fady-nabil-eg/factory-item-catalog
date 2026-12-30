/* Minimal ZIP writer: store method (no compression), UTF-8 names.
   Photos are already JPEG/PNG, so compressing again would only cost time on a
   phone. Everything runs in memory and nothing leaves the device. */

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(bytes) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

function dosDateTime(d) {
  const time = ((d.getHours() & 31) << 11) | ((d.getMinutes() & 63) << 5) | (Math.floor(d.getSeconds() / 2) & 31);
  const date = (((d.getFullYear() - 1980) & 127) << 9) | (((d.getMonth() + 1) & 15) << 5) | (d.getDate() & 31);
  return { time, date };
}

const utf8 = (s) => new TextEncoder().encode(s);

/**
 * Build a ZIP file from entries held in memory.
 * @param {Array<{name:string, data:Uint8Array, date?:Date}>} entries
 * @returns {Blob}
 */
export function zipStore(entries, { onProgress } = {}) {
  const files = entries.map((e) => {
    const name = utf8(e.name);
    const data = e.data instanceof Uint8Array ? e.data : new Uint8Array(e.data);
    const { time, date } = dosDateTime(e.date || new Date());
    return { name, data, time, date, crc: crc32(data), offset: 0 };
  });

  let total = 22;
  files.forEach((f) => { total += 30 + f.name.length + f.data.length + 46 + f.name.length; });

  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  let p = 0;

  files.forEach((f) => {
    f.offset = p;
    view.setUint32(p, 0x04034b50, true); p += 4;      // local file header
    view.setUint16(p, 20, true); p += 2;               // version needed
    view.setUint16(p, 0x0800, true); p += 2;           // UTF-8 names
    view.setUint16(p, 0, true); p += 2;                // store
    view.setUint16(p, f.time, true); p += 2;
    view.setUint16(p, f.date, true); p += 2;
    view.setUint32(p, f.crc, true); p += 4;
    view.setUint32(p, f.data.length, true); p += 4;
    view.setUint32(p, f.data.length, true); p += 4;
    view.setUint16(p, f.name.length, true); p += 2;
    view.setUint16(p, 0, true); p += 2;                // extra length
    out.set(f.name, p); p += f.name.length;
    out.set(f.data, p); p += f.data.length;
  });

  const cdStart = p;
  files.forEach((f) => {
    view.setUint32(p, 0x02014b50, true); p += 4;      // central directory
    view.setUint16(p, 20, true); p += 2;               // version made by
    view.setUint16(p, 20, true); p += 2;               // version needed
    view.setUint16(p, 0x0800, true); p += 2;
    view.setUint16(p, 0, true); p += 2;
    view.setUint16(p, f.time, true); p += 2;
    view.setUint16(p, f.date, true); p += 2;
    view.setUint32(p, f.crc, true); p += 4;
    view.setUint32(p, f.data.length, true); p += 4;
    view.setUint32(p, f.data.length, true); p += 4;
    view.setUint16(p, f.name.length, true); p += 2;
    view.setUint16(p, 0, true); p += 2;                // extra
    view.setUint16(p, 0, true); p += 2;                // comment
    view.setUint16(p, 0, true); p += 2;                // disk
    view.setUint16(p, 0, true); p += 2;                // internal attrs
    view.setUint32(p, 0, true); p += 4;                // external attrs
    view.setUint32(p, f.offset, true); p += 4;
    out.set(f.name, p); p += f.name.length;
  });

  const cdSize = p - cdStart;
  view.setUint32(p, 0x06054b50, true); p += 4;        // end of central directory
  view.setUint16(p, 0, true); p += 2;
  view.setUint16(p, 0, true); p += 2;
  view.setUint16(p, files.length, true); p += 2;
  view.setUint16(p, files.length, true); p += 2;
  view.setUint32(p, cdSize, true); p += 4;
  view.setUint32(p, cdStart, true); p += 4;
  view.setUint16(p, 0, true); p += 2;

  if (onProgress) onProgress({ done: files.length, total: files.length });
  return new Blob([out], { type: 'application/zip' });
}
