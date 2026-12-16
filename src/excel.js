const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8');

function xmlEscape(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function xmlUnescape(value) {
  return String(value ?? '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function getAttribute(source, name) {
  const match = source.match(new RegExp(`(?:^|\\s)${name.replace(':', '\\:')}="([^"]*)"`));
  return match ? xmlUnescape(match[1]) : '';
}

function columnIndex(cellReference) {
  const letters = String(cellReference || '').replace(/[0-9]/g, '').toUpperCase();
  let value = 0;
  for (const letter of letters) value = value * 26 + letter.charCodeAt(0) - 64;
  return Math.max(0, value - 1);
}

function findZipEntries(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const minOffset = Math.max(0, bytes.length - 65557);
  let endOffset = -1;

  for (let offset = bytes.length - 22; offset >= minOffset; offset -= 1) {
    if (view.getUint32(offset, true) === 0x06054b50) {
      endOffset = offset;
      break;
    }
  }

  if (endOffset < 0) throw new Error('File Excel tidak memiliki struktur ZIP yang valid.');

  const totalEntries = view.getUint16(endOffset + 10, true);
  let cursor = view.getUint32(endOffset + 16, true);
  const entries = new Map();

  for (let index = 0; index < totalEntries; index += 1) {
    if (view.getUint32(cursor, true) !== 0x02014b50) {
      throw new Error('Struktur file Excel tidak dapat dibaca.');
    }

    const method = view.getUint16(cursor + 10, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const nameLength = view.getUint16(cursor + 28, true);
    const extraLength = view.getUint16(cursor + 30, true);
    const commentLength = view.getUint16(cursor + 32, true);
    const localOffset = view.getUint32(cursor + 42, true);
    const name = decoder.decode(bytes.slice(cursor + 46, cursor + 46 + nameLength));

    entries.set(name, { method, compressedSize, localOffset, name });
    cursor += 46 + nameLength + extraLength + commentLength;
  }

  return entries;
}

async function readZipEntry(bytes, entry) {
  if (!entry) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const offset = entry.localOffset;

  if (view.getUint32(offset, true) !== 0x04034b50) {
    throw new Error('Bagian file Excel tidak dapat dibaca.');
  }

  const nameLength = view.getUint16(offset + 26, true);
  const extraLength = view.getUint16(offset + 28, true);
  const start = offset + 30 + nameLength + extraLength;
  const compressed = bytes.slice(start, start + entry.compressedSize);

  if (entry.method === 0) return compressed;
  if (entry.method !== 8) {
    throw new Error('Jenis kompresi Excel ini belum didukung. Simpan ulang sebagai .xlsx standar.');
  }

  if (typeof DecompressionStream === 'undefined') {
    throw new Error('Browser tidak mendukung pembacaan Excel. Gunakan Chrome atau Edge versi terbaru.');
  }

  const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function normalizeZipPath(path) {
  const parts = [];
  for (const part of String(path).replace(/^\/+/, '').split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') parts.pop();
    else parts.push(part);
  }
  return parts.join('/');
}

function parseSharedStrings(xml) {
  if (!xml) return [];
  return [...xml.matchAll(/<si(?:\s[^>]*)?>([\s\S]*?)<\/si>/g)].map((match) => {
    return [...match[1].matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)]
      .map((part) => xmlUnescape(part[1].replace(/<[^>]+>/g, '')))
      .join('');
  });
}

function parseWorksheet(xml, sharedStrings) {
  const rows = [];
  const rowMatches = [...xml.matchAll(/<row(?:\s[^>]*)?>([\s\S]*?)<\/row>/g)];

  for (const rowMatch of rowMatches) {
    const row = [];
    const cellMatches = [...rowMatch[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)];

    for (const cellMatch of cellMatches) {
      const attrs = cellMatch[1] || '';
      const body = cellMatch[2] || '';
      const reference = getAttribute(attrs, 'r');
      const type = getAttribute(attrs, 't');
      const index = columnIndex(reference);
      const valueMatch = body.match(/<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/);
      const inlineMatch = body.match(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/);
      let value = valueMatch ? xmlUnescape(valueMatch[1]) : '';

      if (type === 's') value = sharedStrings[Number(value)] ?? '';
      else if (type === 'inlineStr') value = inlineMatch ? xmlUnescape(inlineMatch[1]) : '';
      else if (type === 'b') value = value === '1' ? 'TRUE' : 'FALSE';

      row[index] = value;
    }

    rows.push(row.map((value) => value ?? ''));
  }

  return rows;
}

async function readXlsxSheets(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const entries = findZipEntries(bytes);
  const readText = async (path) => {
    const data = await readZipEntry(bytes, entries.get(path));
    return data ? decoder.decode(data) : '';
  };

  const workbookXml = await readText('xl/workbook.xml');
  const relationshipsXml = await readText('xl/_rels/workbook.xml.rels');
  if (!workbookXml || !relationshipsXml) {
    throw new Error('Workbook Excel tidak memiliki struktur yang dikenali.');
  }

  const relationships = new Map();
  for (const match of relationshipsXml.matchAll(/<Relationship\b([^>]*?)\/?>/g)) {
    relationships.set(getAttribute(match[1], 'Id'), getAttribute(match[1], 'Target'));
  }

  const sharedStrings = parseSharedStrings(await readText('xl/sharedStrings.xml'));
  const sheets = [];

  for (const match of workbookXml.matchAll(/<sheet\b([^>]*?)\/?>/g)) {
    const attrs = match[1];
    const name = getAttribute(attrs, 'name');
    const relationId = getAttribute(attrs, 'r:id');
    const target = relationships.get(relationId);
    if (!target) continue;

    const path = target.startsWith('/')
      ? normalizeZipPath(target)
      : normalizeZipPath(`xl/${target}`);
    const xml = await readText(path);
    if (xml) sheets.push({ name, rows: parseWorksheet(xml, sharedStrings) });
  }

  return sheets;
}

function parseCsv(text) {
  const clean = String(text || '').replace(/^\uFEFF/, '');
  const firstLine = clean.split(/\r?\n/, 1)[0] || '';
  const delimiter = (firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length ? ';' : ',';
  const rows = [];
  let row = [];
  let value = '';
  let quoted = false;

  for (let index = 0; index < clean.length; index += 1) {
    const char = clean[index];
    if (char === '"') {
      if (quoted && clean[index + 1] === '"') {
        value += '"';
        index += 1;
      } else {
        quoted = !quoted;
      }
    } else if (char === delimiter && !quoted) {
      row.push(value);
      value = '';
    } else if ((char === '\n' || char === '\r') && !quoted) {
      if (char === '\r' && clean[index + 1] === '\n') index += 1;
      row.push(value);
      if (row.some((cell) => String(cell).trim() !== '')) rows.push(row);
      row = [];
      value = '';
    } else {
      value += char;
    }
  }

  row.push(value);
  if (row.some((cell) => String(cell).trim() !== '')) rows.push(row);
  return rows;
}

function normalizeHeader(value) {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
}

function findHeaderIndex(headers, aliases) {
  const normalized = headers.map(normalizeHeader);
  return normalized.findIndex((header) => aliases.includes(header));
}

function parseInteger(value, label, { allowNegative = false, optional = false } = {}) {
  if (value === null || value === undefined || String(value).trim() === '') {
    return optional ? null : 0;
  }

  if (typeof value === 'number' && Number.isFinite(value)) return Math.round(value);

  let raw = String(value).trim().replace(/^rp\s*/i, '').replace(/\s/g, '');
  raw = raw.replace(/[^\d-]/g, '');
  if (!raw || raw === '-') {
    if (optional) return null;
    throw new Error(`${label} harus berupa angka.`);
  }

  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || (!allowNegative && parsed < 0)) {
    throw new Error(`${label} tidak boleh bernilai negatif.`);
  }
  return parsed;
}

function parseBoolean(value, fallback = false) {
  if (value === null || value === undefined || String(value).trim() === '') return fallback;
  return ['true', '1', 'ya', 'yes', 'aktif'].includes(String(value).trim().toLowerCase());
}

function normalizeInventoryRows(rawRows) {
  if (!rawRows.length) throw new Error('Sheet Excel yang dipilih tidak berisi data.');

  const headers = rawRows[0].map(normalizeHeader);
  const indexes = {
    code: findHeaderIndex(headers, ['kode', 'kode_barang', 'code', 'product_code']),
    name: findHeaderIndex(headers, ['nama_barang', 'nama', 'name', 'product_name']),
    category: findHeaderIndex(headers, ['kategori', 'category', 'category_name']),
    dept: findHeaderIndex(headers, ['dept', 'departemen']),
    barcode: findHeaderIndex(headers, ['barcode', 'kode_barcode']),
    price: findHeaderIndex(headers, ['harga', 'price']),
    stock: findHeaderIndex(headers, ['qty_bersih', 'qty', 'stok', 'stock', 'jumlah_stok']),
    originalStock: findHeaderIndex(headers, ['qty_asli', 'original_stock', 'stok_asli']),
    unit: findHeaderIndex(headers, ['satuan', 'unit']),
    minStock: findHeaderIndex(headers, ['min_stock', 'stok_minimum', 'batas_stok_minimum']),
    location: findHeaderIndex(headers, ['lokasi_rak', 'lokasi', 'location']),
    description: findHeaderIndex(headers, ['deskripsi', 'description']),
    needsCheck: findHeaderIndex(headers, ['needs_stock_check', 'perlu_cek', 'perlu_dicek']),
    active: findHeaderIndex(headers, ['is_active', 'aktif', 'active']),
  };

  const required = [
    ['kode barang', indexes.code],
    ['nama barang', indexes.name],
    ['kategori', indexes.category],
    ['harga', indexes.price],
    ['stok / qty_bersih', indexes.stock],
  ];
  const missing = required.filter(([, index]) => index < 0).map(([label]) => label);
  if (missing.length) {
    throw new Error(`Kolom wajib tidak ditemukan: ${missing.join(', ')}. Gunakan sheet inventaris_clean atau template ekspor website.`);
  }

  const get = (row, index) => index < 0 ? '' : row[index] ?? '';
  const result = [];

  rawRows.slice(1).forEach((row, rowIndex) => {
    if (!row.some((cell) => String(cell ?? '').trim() !== '')) return;

    const rawCode = String(get(row, indexes.code)).trim().replace(/\.0$/, '');
    if (!rawCode) return;
    const code = rawCode.padStart(8, '0');
    if (code.length !== 8) throw new Error(`Kode barang pada baris ${rowIndex + 2} harus maksimal 8 digit.`);

    const name = String(get(row, indexes.name)).trim();
    const category = String(get(row, indexes.category)).trim();
    if (!name || !category) throw new Error(`Nama barang atau kategori kosong pada baris ${rowIndex + 2}.`);
    if (String(get(row, indexes.price)).trim() === '') throw new Error(`Harga kosong pada baris ${rowIndex + 2}.`);
    if (String(get(row, indexes.stock)).trim() === '') throw new Error(`Stok kosong pada baris ${rowIndex + 2}.`);

    const originalStock = parseInteger(get(row, indexes.originalStock), 'Stok asli', { allowNegative: true, optional: true });
    const explicitNeedsCheck = get(row, indexes.needsCheck);
    const needsStockCheck = explicitNeedsCheck === ''
      ? originalStock !== null && originalStock < 0
      : parseBoolean(explicitNeedsCheck);

    result.push({
      kode_barang: code,
      nama_barang: name,
      kategori: category,
      dept: String(get(row, indexes.dept)).trim(),
      barcode: String(get(row, indexes.barcode)).trim(),
      harga: parseInteger(get(row, indexes.price), 'Harga'),
      qty: parseInteger(get(row, indexes.stock), 'Stok'),
      qty_asli: originalStock,
      satuan: indexes.unit < 0 ? null : (String(get(row, indexes.unit)).trim() || null),
      min_stock: indexes.minStock < 0 ? null : parseInteger(get(row, indexes.minStock), 'Stok minimum'),
      lokasi_rak: indexes.location < 0 ? null : String(get(row, indexes.location)).trim(),
      deskripsi: indexes.description < 0 ? null : String(get(row, indexes.description)).trim(),
      needs_stock_check: needsStockCheck,
      is_active: indexes.active < 0 ? null : parseBoolean(get(row, indexes.active), true),
    });
  });

  if (!result.length) throw new Error('Tidak ada baris produk yang bisa diimpor.');
  const codes = new Set();
  for (const row of result) {
    if (codes.has(row.kode_barang)) throw new Error(`Kode barang ${row.kode_barang} muncul lebih dari satu kali di file.`);
    codes.add(row.kode_barang);
  }

  return result;
}

export async function readExcelInventory(file) {
  const extension = file.name.split('.').pop().toLowerCase();
  let rows;
  let sheetName = 'CSV';

  if (extension === 'csv') {
    rows = parseCsv(await file.text());
  } else if (extension === 'xlsx') {
    const sheets = await readXlsxSheets(file);
    const preferred = sheets.find((sheet) => sheet.name.toLowerCase() === 'inventaris_clean');
    const candidate = preferred || sheets.find((sheet) => {
      try {
        normalizeInventoryRows(sheet.rows);
        return true;
      } catch {
        return false;
      }
    });
    if (!candidate) throw new Error('Tidak ditemukan sheet dengan kolom inventaris yang sesuai.');
    rows = candidate.rows;
    sheetName = candidate.name;
  } else {
    throw new Error('Format file belum didukung. Pilih file .xlsx atau .csv.');
  }

  return { rows: normalizeInventoryRows(rows), sheetName };
}

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function writeUint16(view, offset, value) {
  view.setUint16(offset, value, true);
}

function writeUint32(view, offset, value) {
  view.setUint32(offset, value >>> 0, true);
}

function zipStore(files) {
  const localParts = [];
  const centralParts = [];
  let localOffset = 0;

  for (const [path, content] of Object.entries(files)) {
    const name = encoder.encode(path);
    const data = encoder.encode(content);
    const checksum = crc32(data);
    const local = new Uint8Array(30 + name.length);
    const localView = new DataView(local.buffer);

    writeUint32(localView, 0, 0x04034b50);
    writeUint16(localView, 4, 20);
    writeUint16(localView, 6, 0x0800);
    writeUint16(localView, 8, 0);
    writeUint16(localView, 10, 0);
    writeUint16(localView, 12, 33);
    writeUint32(localView, 14, checksum);
    writeUint32(localView, 18, data.length);
    writeUint32(localView, 22, data.length);
    writeUint16(localView, 26, name.length);
    writeUint16(localView, 28, 0);
    local.set(name, 30);

    const central = new Uint8Array(46 + name.length);
    const centralView = new DataView(central.buffer);
    writeUint32(centralView, 0, 0x02014b50);
    writeUint16(centralView, 4, 20);
    writeUint16(centralView, 6, 20);
    writeUint16(centralView, 8, 0x0800);
    writeUint16(centralView, 10, 0);
    writeUint16(centralView, 12, 0);
    writeUint16(centralView, 14, 33);
    writeUint32(centralView, 16, checksum);
    writeUint32(centralView, 20, data.length);
    writeUint32(centralView, 24, data.length);
    writeUint16(centralView, 28, name.length);
    writeUint16(centralView, 30, 0);
    writeUint16(centralView, 32, 0);
    writeUint16(centralView, 34, 0);
    writeUint16(centralView, 36, 0);
    writeUint32(centralView, 38, 0);
    writeUint32(centralView, 42, localOffset);
    central.set(name, 46);

    localParts.push(local, data);
    centralParts.push(central);
    localOffset += local.length + data.length;
  }

  const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0);
  const totalEntries = centralParts.length;
  const end = new Uint8Array(22);
  const endView = new DataView(end.buffer);
  writeUint32(endView, 0, 0x06054b50);
  writeUint16(endView, 4, 0);
  writeUint16(endView, 6, 0);
  writeUint16(endView, 8, totalEntries);
  writeUint16(endView, 10, totalEntries);
  writeUint32(endView, 12, centralSize);
  writeUint32(endView, 16, localOffset);
  writeUint16(endView, 20, 0);

  return new Blob([...localParts, ...centralParts, end], { type: XLSX_MIME });
}

function cellXml(value, rowNumber, columnNumber, type = 'string') {
  const cellRef = (() => {
    let n = columnNumber;
    let letters = '';
    while (n > 0) {
      const remainder = (n - 1) % 26;
      letters = String.fromCharCode(65 + remainder) + letters;
      n = Math.floor((n - 1) / 26);
    }
    return `${letters}${rowNumber}`;
  })();

  if (value === null || value === undefined || value === '') return '';
  if (type === 'number' && Number.isFinite(Number(value))) {
    const style = columnNumber === 6 ? ' s="2"' : ' s="3"';
    return `<c r="${cellRef}"${style}><v>${Number(value)}</v></c>`;
  }
  const style = rowNumber === 1 ? ' s="1"' : '';
  return `<c r="${cellRef}" t="inlineStr"${style}><is><t xml:space="preserve">${xmlEscape(value)}</t></is></c>`;
}

export function buildInventoryWorkbook(items) {
  const headers = [
    'kode', 'nama_barang', 'kategori', 'dept', 'barcode', 'harga',
    'qty_bersih', 'qty_asli', 'satuan', 'min_stock', 'lokasi_rak',
    'deskripsi', 'needs_stock_check', 'is_active',
  ];

  const rows = [
    headers,
    ...items.map((item) => [
      String(item.code || '').padStart(8, '0'),
      item.name || '',
      item.category || '',
      item.dept || '',
      item.barcode || '',
      Number(item.price ?? 0),
      Number(item.stock ?? 0),
      item.original_stock ?? '',
      item.unit || 'pcs',
      Number(item.min_stock ?? 5),
      item.location || '',
      item.description || '',
      item.needs_stock_check ? 'TRUE' : 'FALSE',
      item.is_active === false ? 'FALSE' : 'TRUE',
    ]),
  ];

  const widths = [15, 38, 18, 12, 20, 16, 14, 14, 12, 14, 20, 42, 20, 14];
  const colXml = widths.map((width, index) => `<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1"/>`).join('');
  const sheetRows = rows.map((row, rowIndex) => {
    const cells = row.map((value, colIndex) => {
      const numeric = rowIndex > 0 && [5, 6, 7, 9].includes(colIndex);
      return cellXml(value, rowIndex + 1, colIndex + 1, numeric ? 'number' : 'string');
    }).join('');
    return `<row r="${rowIndex + 1}">${cells}</row>`;
  }).join('');

  const files = {
    '[Content_Types].xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
    '_rels/.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Inventaris" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="&quot;Rp&quot; #,##0"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/><color rgb="FF1F2937"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF1E293B"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"><color rgb="FFE2E8F0"/></left><right style="thin"><color rgb="FFE2E8F0"/></right><top style="thin"><color rgb="FFE2E8F0"/></top><bottom style="thin"><color rgb="FFE2E8F0"/></bottom><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf><xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/><xf numFmtId="3" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`,
    'xl/worksheets/sheet1.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="A1:N${rows.length}"/><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="20"/><cols>${colXml}</cols><sheetData>${rows.map((row, rowIndex) => { const cells = row.map((value, colIndex) => { const numeric = rowIndex > 0 && [5, 6, 7, 9].includes(colIndex); return cellXml(value, rowIndex + 1, colIndex + 1, numeric ? 'number' : 'string'); }).join(''); return `<row r="${rowIndex + 1}"${rowIndex === 0 ? ' ht="30" customHeight="1"' : ''}>${cells}</row>`; }).join('')}</sheetData><autoFilter ref="A1:N${rows.length}"/></worksheet>`, 
  };

  return zipStore(files);
}

export function exportInventoryExcel(items) {
  const blob = buildInventoryWorkbook(items);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `Istana-Jaya-Inventaris-${new Date().toISOString().slice(0, 10)}.xlsx`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportInventoryTemplateExcel() {
  const sampleRows = [
    {
      code: '00001001',
      name: 'Contoh Lampu LED 12W Putih',
      category: 'Bola Lampu',
      dept: 'LP',
      barcode: '8990100658053',
      price: 25000,
      stock: 20,
      original_stock: 20,
      unit: 'pcs',
      min_stock: 5,
      location: 'Rak A-01',
      description: 'Contoh baris — silakan hapus atau ganti dengan data barang Anda.',
      needs_stock_check: false,
      is_active: true,
    },
    {
      code: '00001002',
      name: 'Contoh Cat Tembok 5kg Putih',
      category: 'Cat',
      dept: 'BB',
      barcode: '8990100658099',
      price: 125000,
      stock: 10,
      original_stock: 10,
      unit: 'pcs',
      min_stock: 3,
      location: 'Rak B-02',
      description: 'Contoh baris kedua — pastikan kode terdiri dari 8 digit angka.',
      needs_stock_check: false,
      is_active: true,
    },
  ];
  const blob = buildInventoryWorkbook(sampleRows);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'Template-Import-Istana-Jaya.xlsx';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportRestockExcel(rows) {
  const headers = [
    'kode_barang',
    'nama_barang',
    'kategori',
    'status',
    'stok_saat_ini',
    'batas_minimum',
    'saran_beli',
    'satuan',
    'harga_satuan',
    'estimasi_biaya',
  ];

  const sheetRows = [
    headers,
    ...rows.map((entry) => [
      String(entry.code || '').padStart(8, '0'),
      entry.name || '',
      entry.category || '',
      entry.status || '',
      Number(entry.stock ?? 0),
      Number(entry.min_stock ?? 5),
      Number(entry.orderQty ?? 0),
      entry.unit || 'pcs',
      Number(entry.price ?? 0),
      Number(entry.estimatedCost ?? 0),
    ]),
  ];

  const widths = [15, 36, 18, 14, 14, 15, 14, 10, 16, 18];
  const colXml = widths.map((width, index) => `<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1"/>`).join('');

  const files = {
    '[Content_Types].xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
    '_rels/.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Rekomendasi Restok" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="&quot;Rp&quot; #,##0"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/><color rgb="FF1F2937"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF1E293B"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"><color rgb="FFE2E8F0"/></left><right style="thin"><color rgb="FFE2E8F0"/></right><top style="thin"><color rgb="FFE2E8F0"/></top><bottom style="thin"><color rgb="FFE2E8F0"/></bottom><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf><xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/><xf numFmtId="3" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`,
    'xl/worksheets/sheet1.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="A1:J${sheetRows.length}"/><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="20"/><cols>${colXml}</cols><sheetData>${sheetRows.map((row, rowIndex) => {
      const cells = row.map((value, colIndex) => {
        const numeric = rowIndex > 0 && [4, 5, 6, 8, 9].includes(colIndex);
        if (value === null || value === undefined || value === '') return '';
        const colLetter = String.fromCharCode(65 + colIndex);
        const ref = `${colLetter}${rowIndex + 1}`;
        if (numeric && Number.isFinite(Number(value))) {
          const style = [8, 9].includes(colIndex) ? ' s="2"' : ' s="3"';
          return `<c r="${ref}"${style}><v>${Number(value)}</v></c>`;
        }
        const style = rowIndex === 0 ? ' s="1"' : '';
        return `<c r="${ref}" t="inlineStr"${style}><is><t xml:space="preserve">${xmlEscape(value)}</t></is></c>`;
      }).join('');
      return `<row r="${rowIndex + 1}"${rowIndex === 0 ? ' ht="30" customHeight="1"' : ''}>${cells}</row>`;
    }).join('')}</sheetData><autoFilter ref="A1:J${sheetRows.length}"/></worksheet>`,
  };

  const blob = zipStore(files);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `Istana-Jaya-Rekomendasi-Restok-${new Date().toISOString().slice(0, 10)}.xlsx`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportStockLogsExcel(logs) {
  const headers = [
    'waktu',
    'kode_barang',
    'nama_barang',
    'jenis',
    'perubahan',
    'stok_sebelum',
    'stok_sesudah',
    'satuan',
    'catatan',
    'oleh',
  ];

  const sheetRows = [
    headers,
    ...logs.map((log) => [
      log.time || '',
      log.product_code || '',
      log.item || '',
      log.change_type || (log.type === 'out' ? 'OUT' : 'IN'),
      Number(log.qty_change ?? (log.type === 'out' ? -Number(log.quantity || 0) : Number(log.quantity || 0))),
      log.qty_before !== null && log.qty_before !== undefined ? Number(log.qty_before) : '',
      log.qty_after !== null && log.qty_after !== undefined ? Number(log.qty_after) : '',
      log.unit || 'pcs',
      log.note || '',
      log.user_name || 'Sistem',
    ]),
  ];

  const widths = [20, 15, 34, 12, 13, 14, 14, 10, 34, 18];
  const colXml = widths.map((width, index) => `<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1"/>`).join('');

  const files = {
    '[Content_Types].xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
    '_rels/.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Riwayat Stok" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/><color rgb="FF1F2937"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF1E293B"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"><color rgb="FFE2E8F0"/></left><right style="thin"><color rgb="FFE2E8F0"/></right><top style="thin"><color rgb="FFE2E8F0"/></top><bottom style="thin"><color rgb="FFE2E8F0"/></bottom><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf><xf numFmtId="3" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/><xf numFmtId="3" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`,
    'xl/worksheets/sheet1.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="A1:J${sheetRows.length}"/><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="20"/><cols>${colXml}</cols><sheetData>${sheetRows.map((row, rowIndex) => {
      const cells = row.map((value, colIndex) => {
        const numeric = rowIndex > 0 && [4, 5, 6].includes(colIndex);
        if (value === null || value === undefined || value === '') return '';
        const colLetter = String.fromCharCode(65 + colIndex);
        const ref = `${colLetter}${rowIndex + 1}`;
        if (numeric && Number.isFinite(Number(value))) {
          return `<c r="${ref}" s="3"><v>${Number(value)}</v></c>`;
        }
        const style = rowIndex === 0 ? ' s="1"' : '';
        return `<c r="${ref}" t="inlineStr"${style}><is><t xml:space="preserve">${xmlEscape(value)}</t></is></c>`;
      }).join('');
      return `<row r="${rowIndex + 1}"${rowIndex === 0 ? ' ht="30" customHeight="1"' : ''}>${cells}</row>`;
    }).join('')}</sheetData><autoFilter ref="A1:J${sheetRows.length}"/></worksheet>`,
  };

  const blob = zipStore(files);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `Istana-Jaya-Riwayat-Stok-${new Date().toISOString().slice(0, 10)}.xlsx`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function exportStockLogsPdf(logs, { dateFrom = '', dateTo = '', changeType = 'ALL' } = {}) {
  const totalIn = logs
    .filter((l) => Number(l.qty_change ?? 0) > 0)
    .reduce((sum, l) => sum + Math.abs(Number(l.qty_change ?? 0)), 0);
  const totalOut = logs
    .filter((l) => Number(l.qty_change ?? 0) < 0)
    .reduce((sum, l) => sum + Math.abs(Number(l.qty_change ?? 0)), 0);
  const periodLabel = dateFrom || dateTo
    ? `${dateFrom || 'Awal'} s/d ${dateTo || 'Sekarang'}`
    : 'Semua periode';
  const typeLabel = changeType === 'IN' ? 'Stok Masuk (IN)' : changeType === 'OUT' ? 'Stok Keluar (OUT)' : 'Semua jenis mutasi';
  const printedAt = new Intl.DateTimeFormat('id-ID', {
    day: '2-digit', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit',
  }).format(new Date());

  const rowsHtml = logs.map((log, index) => {
    const signed = Number(log.qty_change ?? 0);
    const signPrefix = signed > 0 ? '+' : signed < 0 ? '−' : '';
    const flow = log.qty_before !== null && log.qty_after !== null
      ? `${log.qty_before} → ${log.qty_after} ${log.unit}`
      : '—';
    return `<tr>
      <td style="text-align:center">${index + 1}</td>
      <td>${escapeHtml(log.time)}</td>
      <td><strong>${escapeHtml(log.item)}</strong>${log.product_code ? `<br/><small style="color:#64748b">${escapeHtml(log.product_code)}</small>` : ''}</td>
      <td>${escapeHtml(log.change_type || (signed < 0 ? 'OUT' : 'IN'))}</td>
      <td style="text-align:right;font-weight:600;color:${signed < 0 ? '#b91c1c' : '#15803d'}">${signPrefix}${Math.abs(signed)} ${escapeHtml(log.unit)}</td>
      <td style="text-align:right">${escapeHtml(flow)}</td>
      <td>${escapeHtml(log.note || '—')}</td>
      <td>${escapeHtml(log.user_name || 'Sistem')}</td>
    </tr>`;
  }).join('');

  const html = `<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <title>Rekap Riwayat Stok — Toko Istana Jaya</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #0f172a; margin: 24px; }
    h1 { margin: 0 0 4px; font-size: 20px; }
    .meta { color: #475569; font-size: 12px; margin-bottom: 16px; }
    .summary { display: flex; gap: 12px; margin-bottom: 16px; }
    .card { flex: 1; border: 1px solid #cbd5e1; border-radius: 8px; padding: 10px 12px; }
    .card span { display: block; font-size: 11px; color: #64748b; }
    .card strong { font-size: 16px; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th, td { border: 1px solid #cbd5e1; padding: 7px 8px; vertical-align: top; text-align: left; }
    th { background: #1e293b; color: #fff; font-weight: 600; }
    tr:nth-child(even) td { background: #f8fafc; }
    @media print { body { margin: 10mm; } }
  </style>
</head>
<body>
  <h1>Rekap Riwayat Stok — Toko Istana Jaya</h1>
  <div class="meta">Periode: <strong>${escapeHtml(periodLabel)}</strong> · Filter: <strong>${escapeHtml(typeLabel)}</strong> · Dicetak: ${escapeHtml(printedAt)}</div>
  <div class="summary">
    <div class="card"><span>Total Transaksi</span><strong>${logs.length} catatan</strong></div>
    <div class="card"><span>Total Stok Masuk</span><strong style="color:#15803d">+${totalIn.toLocaleString('id-ID')} unit</strong></div>
    <div class="card"><span>Total Stok Keluar</span><strong style="color:#b91c1c">−${totalOut.toLocaleString('id-ID')} unit</strong></div>
  </div>
  <table>
    <thead>
      <tr>
        <th style="width:32px;text-align:center">#</th>
        <th>Waktu</th>
        <th>Barang</th>
        <th>Jenis</th>
        <th style="text-align:right">Perubahan</th>
        <th style="text-align:right">Stok</th>
        <th>Catatan</th>
        <th>Oleh</th>
      </tr>
    </thead>
    <tbody>${rowsHtml}</tbody>
  </table>
  <script>window.onload = function() { window.print(); };</script>
</body>
</html>`;

  const win = window.open('', '_blank', 'width=1024,height=768');
  if (!win) {
    throw new Error('Popup diblokir browser. Izinkan popup untuk mencetak / menyimpan PDF.');
  }
  win.document.open();
  win.document.write(html);
  win.document.close();
}
