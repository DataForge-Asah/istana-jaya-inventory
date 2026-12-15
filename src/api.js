import { categories as mockCategories, initialItems, initialActivities } from './mockData';
import { clearAuthToken, getAuthToken } from './session';

// Backend mode is the default so inventory changes are persisted in Laravel, not only in this browser.
const USE_MOCK = import.meta.env.VITE_USE_MOCK_DATA === 'true';
const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || '/api/v1').replace(/\/$/, '');
const ITEMS_KEY = 'istana-jaya-items-v2';
const ACTIVITIES_KEY = 'istana-jaya-activities-v2';
const PUBLIC_PATHS = new Set(['/health', '/auth/login']);

let unauthorizedHandler = null;

export function setUnauthorizedHandler(handler) {
  unauthorizedHandler = typeof handler === 'function' ? handler : null;
}

function isPublicPath(path) {
  const cleanPath = String(path || '').split('?')[0].replace(/\/$/, '') || '/';
  return PUBLIC_PATHS.has(cleanPath);
}

function readStore(key, fallback) {
  try {
    const saved = localStorage.getItem(key);
    return saved ? JSON.parse(saved) : fallback;
  } catch {
    return fallback;
  }
}

function writeStore(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

function seedMockData() {
  if (!localStorage.getItem(ITEMS_KEY)) writeStore(ITEMS_KEY, initialItems);
  if (!localStorage.getItem(ACTIVITIES_KEY)) writeStore(ACTIVITIES_KEY, initialActivities);
}

export async function request(path, options = {}) {
  const { skipAuth = false, headers: suppliedHeaders = {}, ...fetchOptions } = options;
  const publicEndpoint = skipAuth || isPublicPath(path);
  const headers = {
    Accept: 'application/json',
    ...(fetchOptions.body ? { 'Content-Type': 'application/json' } : {}),
    ...suppliedHeaders,
  };

  if (!publicEndpoint) {
    const token = getAuthToken();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...fetchOptions,
    headers,
  });

  const raw = await response.text();
  let payload = null;
  try { payload = raw ? JSON.parse(raw) : null; } catch { payload = raw; }

  if (!response.ok) {
    const validationMessages = payload?.errors
      ? Object.entries(payload.errors).map(([field, messages]) => `${field}: ${[].concat(messages).join(', ')}`).join(' ')
      : '';

    let message = validationMessages || payload?.message || `Permintaan API gagal (${response.status})`;

    if (response.status === 401) {
      if (publicEndpoint) {
        message = payload?.message || 'Kredensial tidak valid.';
      } else {
        message = 'Sesi login sudah berakhir atau tidak valid. Silakan masuk kembali.';
        clearAuthToken();
        if (unauthorizedHandler) unauthorizedHandler(message);
      }
    } else if (response.status === 403) {
      message = payload?.message || 'Anda tidak memiliki izin untuk mengakses fitur ini.';
      if (!publicEndpoint && /dinonaktifkan/i.test(message)) {
        clearAuthToken();
        if (unauthorizedHandler) unauthorizedHandler(message);
      }
    } else if (response.status === 429) {
      const retryAfter = Number(response.headers.get('Retry-After'));
      message = Number.isFinite(retryAfter) && retryAfter > 0
        ? `Terlalu banyak permintaan. Silakan coba lagi dalam ${retryAfter} detik.`
        : (payload?.message || 'Terlalu banyak permintaan. Mohon tunggu sebentar lalu coba lagi.');
    }

    const error = new Error(message);
    error.status = response.status;
    error.code = payload?.code || null;
    throw error;
  }
  return payload;
}

function unwrapCollection(payload) {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.data)) return payload.data;
  if (Array.isArray(payload?.data?.data)) return payload.data.data;
  return [];
}

// Laravel ResourceCollection memakai pagination. Ambil semua halaman agar
// daftar inventaris frontend tidak berhenti pada 15 produk pertama.
async function getAllPaginated(path, perPage = 100) {
  const firstPage = await request(`${path}?per_page=${perPage}&page=1`);
  const allItems = unwrapCollection(firstPage);
  const lastPage = Number(firstPage?.meta?.last_page || firstPage?.last_page || 1);

  if (lastPage <= 1) return allItems;

  const remainingPages = await Promise.all(
    Array.from({ length: lastPage - 1 }, (_, index) =>
      request(`${path}?per_page=${perPage}&page=${index + 2}`)
    )
  );

  return [
    ...allItems,
    ...remainingPages.flatMap(unwrapCollection),
  ];
}

function unwrapOne(payload) {
  return payload?.data?.data || payload?.data || payload?.product || payload;
}

function normalizeCategory(raw) {
  return {
    id: Number(raw.id),
    code: raw.code || raw.kode || '',
    name: raw.name || raw.nama || '',
  };
}

function normalizeProduct(raw) {
  const categoryObject = raw.category && typeof raw.category === 'object' ? raw.category : null;
  return {
    id: String(raw.id),
    code: raw.code ?? raw.kode_barang ?? '',
    name: raw.name ?? raw.nama_barang ?? '',
    category: categoryObject?.name || raw.category_name || (typeof raw.category === 'string' ? raw.category : '') || '',
    category_id: Number(raw.category_id ?? categoryObject?.id ?? 0) || '',
    dept: raw.dept || '',
    barcode: raw.barcode || '',
    stock: Number(raw.stock ?? raw.qty ?? 0),
    price: Number(raw.price ?? raw.harga ?? 0),
    original_stock: raw.qty_asli === null || raw.qty_asli === undefined ? null : Number(raw.qty_asli),
    needs_stock_check: Boolean(raw.needs_stock_check),
    unit: raw.unit ?? raw.satuan ?? 'pcs',
    min_stock: Number(raw.min_stock ?? 5),
    location: raw.location ?? raw.lokasi_rak ?? '',
    description: raw.description ?? raw.deskripsi ?? '',
    updated_at: raw.updated_at || null,
    is_active: raw.is_active !== false,
  };
}

function toBackendProduct(data, { includeStock = true } = {}) {
  const payload = {
    kode_barang: String(data.code || '').trim(),
    nama_barang: String(data.name || '').trim(),
    category_id: Number(data.category_id),
    dept: data.dept || null,
    barcode: data.barcode || null,
    satuan: data.unit || 'pcs',
    min_stock: Number(data.min_stock ?? 5),
    lokasi_rak: data.location || null,
    deskripsi: data.description || null,
    harga: Number(data.price ?? data.harga ?? 0),
  };
  if (includeStock) {
    payload.qty = Number(data.stock || 0);
  }
  return payload;
}

function normalizeActivity(raw) {
  const product = raw.product || {};
  const changeType = String(raw.type || raw.change_type || 'IN').toLowerCase();
  const signedChange = Number(raw.qty_change ?? raw.quantity ?? 0);
  const quantity = Math.abs(signedChange);
  const createdAt = raw.created_at || raw.time;
  let time = raw.time || 'Waktu tidak tersedia';
  if (raw.created_at) {
    const date = new Date(raw.created_at);
    if (!Number.isNaN(date.getTime())) {
      time = new Intl.DateTimeFormat('id-ID', {
        day: '2-digit', month: 'short', year: 'numeric',
        hour: '2-digit', minute: '2-digit',
      }).format(date);
    }
  }
  const activityType = changeType === 'opname'
    ? (signedChange < 0 ? 'out' : 'in')
    : (changeType === 'out' ? 'out' : 'in');
  return {
    id: String(raw.id),
    type: activityType,
    item: raw.item || product.nama_barang || product.name || raw.product_name || 'Barang',
    quantity,
    unit: raw.unit || product.satuan || product.unit || 'pcs',
    time,
    note: raw.note || (changeType === 'opname' ? 'Penyesuaian stok fisik' : changeType === 'out' ? 'Stok keluar' : 'Stok masuk'),
  };
}

function addActivity(activity) {
  const activities = readStore(ACTIVITIES_KEY, initialActivities);
  writeStore(ACTIVITIES_KEY, [{ id: String(Date.now()), ...activity }, ...activities].slice(0, 30));
}

export function isMockMode() {
  return USE_MOCK;
}

export async function getCategories() {
  if (USE_MOCK) return mockCategories;
  return unwrapCollection(await request('/categories')).map(normalizeCategory);
}

export async function getItems() {
  if (!USE_MOCK) return (await getAllPaginated('/products')).map(normalizeProduct);
  seedMockData();
  return readStore(ITEMS_KEY, initialItems);
}

export async function createItem(data) {
  if (!USE_MOCK) return normalizeProduct(unwrapOne(await request('/products', {
    method: 'POST',
    body: JSON.stringify(toBackendProduct(data)),
  })));

  seedMockData();
  const items = readStore(ITEMS_KEY, initialItems);
  if (items.some((item) => item.code.toLowerCase() === data.code.toLowerCase())) {
    throw new Error('Kode barang sudah digunakan. Gunakan kode yang berbeda.');
  }
  const category = mockCategories.find((entry) => entry.id === Number(data.category_id));
  const item = {
    ...data,
    category: category?.name || data.category || '',
    id: String(Date.now()),
    updated_at: new Date().toISOString(),
  };
  writeStore(ITEMS_KEY, [item, ...items]);
  addActivity({ type: 'in', item: item.name, quantity: item.stock, unit: item.unit, time: 'Baru saja', note: 'Barang baru ditambahkan' });
  return item;
}

export async function updateItem(id, data) {
  if (!USE_MOCK) return normalizeProduct(unwrapOne(await request(`/products/${id}`, {
    method: 'PUT',
    body: JSON.stringify(toBackendProduct(data, { includeStock: false })),
  })));

  seedMockData();
  const items = readStore(ITEMS_KEY, initialItems);
  if (items.some((item) => item.id !== String(id) && item.code.toLowerCase() === data.code.toLowerCase())) {
    throw new Error('Kode barang sudah digunakan oleh barang lain.');
  }
  const category = mockCategories.find((entry) => entry.id === Number(data.category_id));
  const updated = {
    ...data,
    category: category?.name || data.category || '',
    id: String(id),
    updated_at: new Date().toISOString(),
  };
  writeStore(ITEMS_KEY, items.map((item) => item.id === String(id) ? updated : item));
  return updated;
}


export async function importItems(rows) {
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new Error('Tidak ada data produk untuk diimpor.');
  }

  if (!USE_MOCK) {
    const payload = await request('/products/import', {
      method: 'POST',
      body: JSON.stringify({ rows }),
    });
    return payload?.data || payload;
  }

  seedMockData();
  const items = readStore(ITEMS_KEY, initialItems);
  let created = 0;
  let updated = 0;
  let unchanged = 0;
  const nextItems = [...items];

  for (const row of rows) {
    const code = String(row.kode_barang || '').padStart(8, '0');
    const category = mockCategories.find((entry) =>
      entry.name.toLowerCase() === String(row.kategori || '').trim().toLowerCase()
    );
    if (!category) {
      throw new Error(`Kategori "${row.kategori}" belum tersedia di daftar kategori demo.`);
    }

    const index = nextItems.findIndex((item) => item.code === code);
    const existing = index >= 0 ? nextItems[index] : null;
    const item = {
      id: existing?.id || String(Date.now() + created + updated),
      code,
      name: row.nama_barang,
      category: category.name,
      category_id: category.id,
      dept: row.dept || '',
      barcode: row.barcode || '',
      price: Number(row.harga || 0),
      stock: Number(row.qty || 0),
      original_stock: row.qty_asli ?? null,
      needs_stock_check: Boolean(row.needs_stock_check),
      unit: row.satuan || existing?.unit || 'pcs',
      min_stock: Number(row.min_stock ?? existing?.min_stock ?? 5),
      location: row.lokasi_rak ?? existing?.location ?? '',
      description: row.deskripsi ?? existing?.description ?? '',
      is_active: row.is_active ?? existing?.is_active ?? true,
      updated_at: new Date().toISOString(),
    };

    if (index >= 0) {
      const previous = nextItems[index];
      const hasChanges = [
        previous.name !== item.name,
        previous.category !== item.category,
        Number(previous.price) !== Number(item.price),
        Number(previous.stock) !== Number(item.stock),
        (previous.dept || '') !== (item.dept || ''),
        (previous.barcode || '') !== (item.barcode || ''),
        (previous.unit || 'pcs') !== (item.unit || 'pcs'),
        Number(previous.min_stock ?? 5) !== Number(item.min_stock ?? 5),
        (previous.location || '') !== (item.location || ''),
        (previous.description || '') !== (item.description || ''),
        Boolean(previous.needs_stock_check) !== Boolean(item.needs_stock_check),
        Boolean(previous.is_active ?? true) !== Boolean(item.is_active ?? true),
        (previous.original_stock ?? null) !== (item.original_stock ?? null),
      ].some(Boolean);

      if (hasChanges) {
        nextItems[index] = item;
        updated += 1;
      } else {
        unchanged += 1;
      }
    } else {
      nextItems.unshift(item);
      created += 1;
    }
  }

  writeStore(ITEMS_KEY, nextItems);
  addActivity({
    type: 'in',
    item: 'Sinkronisasi Excel',
    quantity: rows.length,
    unit: 'barang',
    time: 'Baru saja',
    note: `${created} barang baru, ${updated} barang berubah, ${unchanged} barang tetap sama`,
  });

  return { created, updated, unchanged, total: rows.length };
}

export async function updateStock(id, type, quantity, note = '') {
  if (!USE_MOCK) {
    const payload = await request(`/products/${id}/stock`, {
      method: 'POST',
      body: JSON.stringify({
        change_type: type === 'in' ? 'IN' : 'OUT',
        amount: Number(quantity),
        note,
      }),
    });
    // Backend mengembalikan { data: { product, stock_log } }, bukan
    // langsung resource produk seperti endpoint create/update.
    const product = payload?.data?.product?.data
      || payload?.data?.product
      || payload?.product?.data
      || payload?.product
      || payload?.data
      || payload;
    return normalizeProduct(product);
  }

  seedMockData();
  const items = readStore(ITEMS_KEY, initialItems);
  const current = items.find((item) => item.id === String(id));
  if (!current) throw new Error('Barang tidak ditemukan.');
  const nextStock = type === 'in' ? current.stock + Number(quantity) : current.stock - Number(quantity);
  if (nextStock < 0) throw new Error('Stok tidak boleh kurang dari nol.');
  const updated = { ...current, stock: nextStock, updated_at: new Date().toISOString() };
  writeStore(ITEMS_KEY, items.map((item) => item.id === String(id) ? updated : item));
  addActivity({ type, item: current.name, quantity: Number(quantity), unit: current.unit, time: 'Baru saja', note: note || (type === 'in' ? 'Stok masuk' : 'Stok keluar') });
  return updated;
}

export async function getActivities() {
  if (!USE_MOCK) {
    const payload = await request('/stock-logs');
    return unwrapCollection(payload).map(normalizeActivity);
  }
  seedMockData();
  return readStore(ACTIVITIES_KEY, initialActivities);
}

export async function suggestItem(data) {
  if (!USE_MOCK) {
    // Endpoint klasifikasi pada backend Zaki memakai nama_barang.
    const classifyPayload = await request('/ai/classify', {
      method: 'POST',
      body: JSON.stringify({ nama_barang: data.name }),
    });
    const classification = classifyPayload?.data || classifyPayload;
    const matchedCategory = classification?.matched_category?.data
      || classification?.matched_category
      || null;
    const category = matchedCategory?.name || classification?.predicted_category || '';
    const categoryId = matchedCategory?.id || '';

    // Generate description adalah endpoint terpisah. Jika service Gen AI
    // belum aktif, hasil klasifikasi kategori tetap dapat digunakan.
    let description = data.description || '';
    let warning = '';
    try {
      const descriptionPayload = await request('/ai/generate-description', {
        method: 'POST',
        body: JSON.stringify({
          nama_barang: data.name,
          kategori: category,
          satuan: data.unit || 'pcs',
        }),
      });
      const generated = descriptionPayload?.data || descriptionPayload;
      description = generated?.deskripsi || generated?.description || description;
    } catch (error) {
      warning = `Kategori berhasil diprediksi, tetapi deskripsi AI belum tersedia: ${error.message}`;
    }

    return {
      category,
      category_id: categoryId,
      description,
      warning,
      confidence_score: classification?.confidence_score ?? null,
      model_name: classification?.model_name || null,
    };
  }

  const name = (data.name || '').toLowerCase();
  let category = 'Bola Lampu';
  if (/cat|paint/.test(name)) category = 'Cat';
  else if (/kuas|brush/.test(name)) category = 'Kuas';
  else if (/kran|keran|tap/.test(name)) category = 'Kran Air';
  else if (/meteran|meter/.test(name)) category = 'Meteran';
  else if (/pipa|pipe/.test(name)) category = 'Pipa';
  else if (/lem|glue/.test(name)) category = 'Lem';
  const matchedCategory = mockCategories.find((entry) => entry.name === category) || mockCategories[0];
  return {
    category: matchedCategory.name,
    category_id: matchedCategory.id,
    description: data.description || `${data.name || 'Produk ini'} merupakan barang inventaris toko. Periksa kembali saran sebelum disimpan.`,
    source: 'demo',
  };
}

const DEMO_RECEIPTS_KEY = 'istana-jaya-receipts-v1';

function receiptHashKey(supplier, invoiceNumber) {
  const normInv = String(invoiceNumber || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!normInv) return '';
  const normSup = String(supplier || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return `${normSup}|${normInv}`;
}

export async function extractReceipt({ image_base64 = null, mime = null, text = '' }) {
  if (!USE_MOCK) {
    const payload = await request('/ai/extract-receipt', {
      method: 'POST',
      body: JSON.stringify({
        image_base64: image_base64 || null,
        mime: mime || null,
        text: text || '',
      }),
    });
    const raw = payload?.data || payload;
    const rawItems = Array.isArray(raw?.items) ? raw.items : [];
    const docType = ['pembelian_supplier', 'penjualan', 'tidak_jelas'].includes(raw?.doc_type)
      ? raw.doc_type
      : 'tidak_jelas';
    const receiptOrigin = raw?.receipt_origin || (
      docType === 'penjualan'
        ? 'dalam_toko'
        : docType === 'pembelian_supplier'
          ? 'luar_toko'
          : 'tidak_jelas'
    );
    const stockDirection = raw?.stock_direction || (
      docType === 'penjualan'
        ? 'OUT'
        : docType === 'pembelian_supplier'
          ? 'IN'
          : 'UNKNOWN'
    );
    const normalizedItems = rawItems.map((it) => ({
      name: String(it?.name || '').trim(),
      model_code: String(it?.model_code || '').trim(),
      category: String(it?.category || '').trim(),
      qty: Number(it?.qty || 0),
      unit: String(it?.unit || '').trim() || 'PCS',
      unit_price: Number(it?.unit_price || 0),
      discount_percent: Number(it?.discount_percent || 0),
      line_total: Number(it?.line_total || 0),
      handwritten_note: String(it?.handwritten_note || '').trim(),
      uncertain: Boolean(it?.uncertain),
    }));
    const totalQty = raw?.total_qty !== undefined
      ? Number(raw.total_qty)
      : normalizedItems.reduce((sum, it) => sum + Number(it.qty || 0), 0);

    return {
      doc_type: docType,
      receipt_origin: receiptOrigin,
      stock_direction: stockDirection,
      supplier: String(raw?.supplier || '').trim(),
      invoice_number: String(raw?.invoice_number || '').trim(),
      date: String(raw?.date || '').trim(),
      printed_total: Number(raw?.printed_total || 0),
      total_qty: totalQty,
      model_name: raw?.model_name || null,
      items: normalizedItems,
    };
  }

  // Mock fallback for local demo without backend
  const lines = String(text || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const items = lines.length
    ? lines.map((line) => ({
      name: line,
      model_code: '',
      category: '',
      qty: 1,
      unit: 'PCS',
      unit_price: 0,
      discount_percent: 0,
      line_total: 0,
      handwritten_note: '',
      uncertain: false,
    }))
    : [{
      name: 'BOLA LAMPU STARLUX EXO 5 W',
      model_code: '5W',
      category: 'Bola Lampu',
      qty: 5,
      unit: 'PCS',
      unit_price: 15000,
      discount_percent: 0,
      line_total: 75000,
      handwritten_note: '',
      uncertain: false,
    }];

  return {
    doc_type: 'pembelian_supplier',
    receipt_origin: 'luar_toko',
    stock_direction: 'IN',
    supplier: 'Supplier Demo',
    invoice_number: 'DEMO-001',
    date: new Date().toISOString().slice(0, 10),
    printed_total: 0,
    total_qty: items.reduce((sum, it) => sum + Number(it.qty || 0), 0),
    items,
  };
}

export async function checkDuplicateReceipt(supplier, invoiceNumber) {
  const key = receiptHashKey(supplier, invoiceNumber);
  if (!key) return false;

  if (!USE_MOCK) {
    try {
      const q = new URLSearchParams({
        supplier: String(supplier || ''),
        invoice_number: String(invoiceNumber || ''),
      });
      const payload = await request(`/receipts/exists?${q.toString()}`);
      return Boolean(payload?.data?.exists ?? payload?.exists);
    } catch {
      return false;
    }
  }

  const saved = readStore(DEMO_RECEIPTS_KEY, []);
  return saved.includes(key);
}

export async function receiveReceiptStock(payload) {
  if (!USE_MOCK) {
    const res = await request('/stock/receive', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return res?.data || res;
  }

  seedMockData();
  const savedReceipts = readStore(DEMO_RECEIPTS_KEY, []);
  const key = receiptHashKey(payload.supplier, payload.invoice_number);
  if (key && savedReceipts.includes(key) && !payload.force) {
    const err = new Error('Faktur ini sudah pernah disimpan.');
    err.status = 409;
    err.code = 'DUPLICATE_RECEIPT';
    throw err;
  }

  const direction = String(payload.direction || '').toUpperCase() === 'OUT' || payload.doc_type === 'penjualan'
    ? 'OUT'
    : 'IN';
  const items = readStore(ITEMS_KEY, initialItems);
  let updated = 0;
  let created = 0;
  let totalQty = 0;

  for (const line of payload.lines || []) {
    const qty = Number(line.qty || 0);
    totalQty += qty;

    if (line.action === 'match') {
      const idx = items.findIndex((it) => it.code === line.kode);
      if (idx >= 0) {
        const currentStock = Number(items[idx].stock || 0);
        if (direction === 'OUT' && qty > currentStock) {
          throw new Error(`Stok ${items[idx].name} tidak mencukupi (tersedia ${currentStock}, diminta ${qty}).`);
        }
        items[idx] = {
          ...items[idx],
          stock: direction === 'OUT' ? currentStock - qty : currentStock + qty,
          updated_at: new Date().toISOString(),
        };
        updated += 1;
      }
    } else if (direction === 'IN') {
      const nextCode = String(9001 + items.length + created).padStart(8, '0');
      items.unshift({
        id: String(Date.now() + created),
        code: nextCode,
        name: line.name,
        category: line.category,
        category_id: line.category_id || '',
        dept: '',
        barcode: '',
        stock: qty,
        price: Number(line.selling_price || 0),
        original_stock: null,
        needs_stock_check: false,
        unit: String(line.unit || 'pcs').toLowerCase(),
        min_stock: 5,
        location: '',
        description: '',
        updated_at: new Date().toISOString(),
        is_active: true,
      });
      created += 1;
    }
  }

  writeStore(ITEMS_KEY, items);
  if (key && !savedReceipts.includes(key)) {
    writeStore(DEMO_RECEIPTS_KEY, [...savedReceipts, key]);
  }
  addActivity({
    type: direction === 'OUT' ? 'out' : 'in',
    item: direction === 'OUT' ? 'Struk Keluar Toko' : 'Faktur Masuk Toko',
    quantity: totalQty,
    unit: 'unit',
    time: 'Baru saja',
    note: direction === 'OUT'
      ? `${updated} barang dikurangi stoknya`
      : `${updated} stok ditambah, ${created} barang baru`,
  });

  return {
    direction,
    doc_type: direction === 'OUT' ? 'penjualan' : 'pembelian_supplier',
    updated,
    created,
    total: (payload.lines || []).length,
    total_qty: totalQty,
  };
}
