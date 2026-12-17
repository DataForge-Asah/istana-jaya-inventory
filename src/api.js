import { categories as mockCategories, initialItems, initialActivities } from './mockData';
import { clearAuthToken, getAuthToken } from './session';

// Backend mode is the default so inventory changes are persisted in Laravel, not only in this browser.
const USE_MOCK = import.meta.env.VITE_USE_MOCK_DATA === 'true';
const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || '/api/v1').replace(/\/$/, '');
const ITEMS_KEY = 'istana-jaya-items-v2';
const ACTIVITIES_KEY = 'istana-jaya-activities-v2';
const TRASH_ITEMS_KEY = 'istana-jaya-trash-items-v1';
const TRASH_LOGS_KEY = 'istana-jaya-trash-logs-v1';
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
  const rawChangeType = String(raw.change_type || raw.type || 'IN').toUpperCase();
  const changeType = rawChangeType.toLowerCase();
  const signedChange = Number(raw.qty_change ?? raw.quantity ?? 0);
  const quantity = Math.abs(signedChange);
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
    product_id: raw.product_id ? String(raw.product_id) : (product.id ? String(product.id) : null),
    product_code: raw.product_code || product.kode_barang || product.code || '',
    type: activityType,
    change_type: ['IN', 'OUT', 'OPNAME'].includes(rawChangeType) ? rawChangeType : (activityType === 'out' ? 'OUT' : 'IN'),
    qty_before: raw.qty_before !== undefined && raw.qty_before !== null ? Number(raw.qty_before) : null,
    qty_change: signedChange,
    qty_after: raw.qty_after !== undefined && raw.qty_after !== null ? Number(raw.qty_after) : null,
    item: raw.item || product.nama_barang || product.name || raw.product_name || 'Barang',
    quantity,
    unit: raw.unit || product.satuan || product.unit || 'pcs',
    user_name: raw.user_name || raw.user?.name || raw.user?.username || null,
    created_at: raw.created_at || null,
    time,
    note: raw.note || (changeType === 'opname' ? 'Penyesuaian stok fisik' : changeType === 'out' ? 'Stok keluar' : 'Stok masuk'),
  };
}

function addActivity(activity) {
  const activities = readStore(ACTIVITIES_KEY, initialActivities);
  writeStore(ACTIVITIES_KEY, [{ id: String(Date.now()), created_at: new Date().toISOString(), ...activity }, ...activities].slice(0, 60));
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
  addActivity({
    type: 'in',
    change_type: 'IN',
    product_id: item.id,
    product_code: item.code,
    qty_before: 0,
    qty_change: Number(item.stock),
    qty_after: Number(item.stock),
    item: item.name,
    quantity: item.stock,
    unit: item.unit,
    user_name: 'Owner (Demo)',
    time: 'Baru saja',
    note: 'Barang baru ditambahkan',
  });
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

export async function deleteItem(id) {
  if (!USE_MOCK) {
    return request(`/products/${id}`, { method: 'DELETE' });
  }

  seedMockData();
  const items = readStore(ITEMS_KEY, initialItems);
  const target = items.find((item) => item.id === String(id));
  if (target) {
    const trash = readStore(TRASH_ITEMS_KEY, []);
    writeStore(TRASH_ITEMS_KEY, [{ ...target, deleted_at: new Date().toISOString() }, ...trash]);
  }
  writeStore(ITEMS_KEY, items.filter((item) => item.id !== String(id)));
  return { deleted_id: id };
}

function formatDeletedAt(iso) {
  if (!iso) return 'Baru saja';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Baru saja';
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  }).format(date);
}

function remainingTrashDays(iso, retentionDays = 30) {
  if (!iso) return retentionDays;
  const deletedMs = new Date(iso).getTime();
  if (Number.isNaN(deletedMs)) return retentionDays;
  const elapsedDays = Math.floor((Date.now() - deletedMs) / (1000 * 60 * 60 * 24));
  return Math.max(0, retentionDays - elapsedDays);
}

export async function getBackupItems() {
  if (!USE_MOCK) {
    const payload = await request('/backup');
    const data = payload?.data || payload || {};
    const retention = Number(data.retention_days || 30);
    return {
      retention_days: retention,
      products: (data.products || []).map((raw) => ({
        ...normalizeProduct(raw),
        deleted_at: raw.deleted_at || null,
        deleted_label: formatDeletedAt(raw.deleted_at),
        remaining_days: remainingTrashDays(raw.deleted_at, retention),
      })),
      stock_logs: (data.stock_logs || []).map((raw) => ({
        ...normalizeActivity(raw),
        deleted_at: raw.deleted_at || null,
        deleted_label: formatDeletedAt(raw.deleted_at),
        remaining_days: remainingTrashDays(raw.deleted_at, retention),
      })),
    };
  }

  seedMockData();
  const retention = 30;
  const cutoffMs = Date.now() - retention * 24 * 60 * 60 * 1000;
  const keepFresh = (entry) => !entry.deleted_at || new Date(entry.deleted_at).getTime() > cutoffMs;

  const rawProducts = readStore(TRASH_ITEMS_KEY, []).filter(keepFresh);
  writeStore(TRASH_ITEMS_KEY, rawProducts);
  const trashedProducts = rawProducts.map((raw) => ({
    ...normalizeProduct(raw),
    deleted_at: raw.deleted_at || null,
    deleted_label: formatDeletedAt(raw.deleted_at),
    remaining_days: remainingTrashDays(raw.deleted_at, retention),
  }));

  const rawLogs = readStore(TRASH_LOGS_KEY, []).filter(keepFresh);
  writeStore(TRASH_LOGS_KEY, rawLogs);
  const trashedLogs = rawLogs.map((raw) => ({
    ...normalizeActivity(raw),
    deleted_at: raw.deleted_at || null,
    deleted_label: formatDeletedAt(raw.deleted_at),
    remaining_days: remainingTrashDays(raw.deleted_at, retention),
  }));
  return { retention_days: retention, products: trashedProducts, stock_logs: trashedLogs };
}

export async function restoreProduct(id) {
  if (!USE_MOCK) {
    const payload = await request(`/products/${id}/restore`, { method: 'POST' });
    return normalizeProduct(unwrapOne(payload));
  }

  seedMockData();
  const trash = readStore(TRASH_ITEMS_KEY, []);
  const target = trash.find((item) => String(item.id) === String(id));
  if (!target) throw new Error('Barang di backup tidak ditemukan.');
  const { deleted_at: _deletedAt, ...rest } = target;
  const items = readStore(ITEMS_KEY, initialItems);
  writeStore(ITEMS_KEY, [{ ...rest, is_active: true, updated_at: new Date().toISOString() }, ...items]);
  writeStore(TRASH_ITEMS_KEY, trash.filter((item) => String(item.id) !== String(id)));
  return rest;
}

export async function forceDeleteProduct(id) {
  if (!USE_MOCK) {
    return request(`/products/${id}/force`, { method: 'DELETE' });
  }

  const trash = readStore(TRASH_ITEMS_KEY, []);
  writeStore(TRASH_ITEMS_KEY, trash.filter((item) => String(item.id) !== String(id)));
  return { deleted_id: id };
}

export async function restoreStockLog(id) {
  if (!USE_MOCK) {
    return request(`/stock-logs/${id}/restore`, { method: 'POST' });
  }

  seedMockData();
  const trash = readStore(TRASH_LOGS_KEY, []);
  const target = trash.find((entry) => String(entry.id) === String(id));
  if (!target) throw new Error('Riwayat di backup tidak ditemukan.');
  if (target.product_id) {
    const signed = Number(target.qty_change ?? (target.type === 'out' ? -Number(target.quantity || 0) : Number(target.quantity || 0)));
    const items = readStore(ITEMS_KEY, initialItems).map((item) => {
      if (String(item.id) !== String(target.product_id)) return item;
      const nextStock = Number(item.stock || 0) + signed;
      if (nextStock < 0) throw new Error('Memulihkan riwayat ini akan membuat stok produk menjadi negatif.');
      return { ...item, stock: nextStock, updated_at: new Date().toISOString() };
    });
    writeStore(ITEMS_KEY, items);
  }
  const { deleted_at: _deletedAt, ...rest } = target;
  const logs = readStore(ACTIVITIES_KEY, initialActivities);
  writeStore(ACTIVITIES_KEY, [rest, ...logs]);
  writeStore(TRASH_LOGS_KEY, trash.filter((entry) => String(entry.id) !== String(id)));
  return normalizeActivity(rest);
}

export async function forceDeleteStockLog(id) {
  if (!USE_MOCK) {
    return request(`/stock-logs/${id}/force`, { method: 'DELETE' });
  }

  const trash = readStore(TRASH_LOGS_KEY, []);
  writeStore(TRASH_LOGS_KEY, trash.filter((entry) => String(entry.id) !== String(id)));
  return { deleted_id: id };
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
  const changeType = type === 'opname' ? 'OPNAME' : (type === 'in' ? 'IN' : 'OUT');

  if (!USE_MOCK) {
    const payload = await request(`/products/${id}/stock`, {
      method: 'POST',
      body: JSON.stringify({
        change_type: changeType,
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
  const amount = Number(quantity);
  const nextStock = type === 'opname'
    ? amount
    : (type === 'in' ? current.stock + amount : current.stock - amount);
  if (nextStock < 0) throw new Error('Stok tidak boleh kurang dari nol.');
  const updated = {
    ...current,
    stock: nextStock,
    needs_stock_check: type === 'opname' ? false : current.needs_stock_check,
    updated_at: new Date().toISOString(),
  };
  writeStore(ITEMS_KEY, items.map((item) => item.id === String(id) ? updated : item));

  const diff = nextStock - current.stock;
  const activityType = diff < 0 ? 'out' : 'in';
  const defaultNote = type === 'opname'
    ? 'Penyesuaian stok fisik (Opname)'
    : (type === 'in' ? 'Stok masuk' : 'Stok keluar');
  addActivity({
    type: activityType,
    change_type: changeType,
    product_id: current.id,
    product_code: current.code,
    qty_before: current.stock,
    qty_change: diff,
    qty_after: nextStock,
    item: current.name,
    quantity: type === 'opname' ? Math.abs(diff) : amount,
    unit: current.unit,
    user_name: 'Owner (Demo)',
    time: 'Baru saja',
    note: note || defaultNote,
  });
  return updated;
}

export async function getActivities() {
  if (!USE_MOCK) {
    const payload = await request('/stock-logs');
    return unwrapCollection(payload).map(normalizeActivity);
  }
  seedMockData();
  return readStore(ACTIVITIES_KEY, initialActivities).map(normalizeActivity);
}

export async function getStockLogs({ productId = '', changeType = '', dateFrom = '', dateTo = '', page = 1, perPage = 25 } = {}) {
  if (!USE_MOCK) {
    const params = new URLSearchParams();
    if (productId) params.set('product_id', String(productId));
    if (changeType && changeType !== 'ALL') params.set('change_type', String(changeType).toUpperCase());
    if (dateFrom) params.set('date_from', dateFrom);
    if (dateTo) params.set('date_to', dateTo);
    params.set('page', String(page));
    params.set('per_page', String(perPage));
    const payload = await request(`/stock-logs?${params.toString()}`);
    const items = unwrapCollection(payload).map(normalizeActivity);
    const meta = payload?.meta || {
      current_page: Number(page) || 1,
      last_page: 1,
      per_page: Number(perPage) || 25,
      total: items.length,
    };
    return { items, meta };
  }

  seedMockData();
  let logs = readStore(ACTIVITIES_KEY, initialActivities).map(normalizeActivity);
  if (productId) logs = logs.filter((entry) => String(entry.product_id) === String(productId));
  if (changeType && changeType !== 'ALL') {
    const upper = String(changeType).toUpperCase();
    logs = logs.filter((entry) => entry.change_type === upper);
  }
  if (dateFrom) {
    logs = logs.filter((entry) => !entry.created_at || entry.created_at.slice(0, 10) >= dateFrom);
  }
  if (dateTo) {
    logs = logs.filter((entry) => !entry.created_at || entry.created_at.slice(0, 10) <= dateTo);
  }
  const safePerPage = Math.max(1, Number(perPage) || 25);
  const total = logs.length;
  const lastPage = Math.max(1, Math.ceil(total / safePerPage));
  const currentPage = Math.min(Math.max(1, Number(page) || 1), lastPage);
  const start = (currentPage - 1) * safePerPage;
  return {
    items: logs.slice(start, start + safePerPage),
    meta: { current_page: currentPage, last_page: lastPage, per_page: safePerPage, total },
  };
}

export async function getProductStockLogs(productId, { page = 1, perPage = 10 } = {}) {
  if (!productId) return { items: [], meta: { current_page: 1, last_page: 1, per_page: perPage, total: 0 } };
  if (!USE_MOCK) {
    const params = new URLSearchParams({ page: String(page), per_page: String(perPage) });
    const payload = await request(`/products/${productId}/stock-logs?${params.toString()}`);
    const items = unwrapCollection(payload).map(normalizeActivity);
    const meta = payload?.meta || {
      current_page: Number(page) || 1,
      last_page: 1,
      per_page: Number(perPage) || 10,
      total: items.length,
    };
    return { items, meta };
  }

  seedMockData();
  const logs = readStore(ACTIVITIES_KEY, initialActivities)
    .map(normalizeActivity)
    .filter((entry) => String(entry.product_id) === String(productId));
  const safePerPage = Math.max(1, Number(perPage) || 10);
  const total = logs.length;
  const lastPage = Math.max(1, Math.ceil(total / safePerPage));
  const currentPage = Math.min(Math.max(1, Number(page) || 1), lastPage);
  const start = (currentPage - 1) * safePerPage;
  return {
    items: logs.slice(start, start + safePerPage),
    meta: { current_page: currentPage, last_page: lastPage, per_page: safePerPage, total },
  };
}

export async function updateStockLog(id, data) {
  if (!USE_MOCK) {
    const payload = await request(`/stock-logs/${id}`, {
      method: 'PUT',
      body: JSON.stringify({
        change_type: data.change_type,
        quantity: Number(data.quantity),
        note: data.note ?? '',
      }),
    });
    const log = payload?.data?.stock_log?.data || payload?.data?.stock_log || payload?.data || payload;
    return normalizeActivity(log);
  }

  seedMockData();
  const logs = readStore(ACTIVITIES_KEY, initialActivities);
  const target = logs.find((entry) => String(entry.id) === String(id));
  if (!target) throw new Error('Riwayat stok tidak ditemukan.');
  const newType = String(data.change_type || target.change_type || 'IN').toUpperCase();
  const newQty = Math.max(1, Number(data.quantity || target.quantity || 1));
  const oldSigned = Number(target.qty_change ?? (target.type === 'out' ? -Number(target.quantity || 0) : Number(target.quantity || 0)));
  const newSigned = newType === 'OUT' ? -newQty : newQty;
  const delta = newSigned - oldSigned;

  if (target.product_id && delta !== 0) {
    const items = readStore(ITEMS_KEY, initialItems);
    const updatedItems = items.map((item) => {
      if (String(item.id) !== String(target.product_id)) return item;
      const nextStock = Number(item.stock || 0) + delta;
      if (nextStock < 0) throw new Error('Perubahan ini membuat stok produk saat ini menjadi negatif.');
      return { ...item, stock: nextStock, updated_at: new Date().toISOString() };
    });
    writeStore(ITEMS_KEY, updatedItems);
  }

  const updatedLog = {
    ...target,
    type: newType === 'OUT' ? 'out' : 'in',
    change_type: newType,
    quantity: newQty,
    qty_change: newSigned,
    qty_after: target.qty_before !== undefined && target.qty_before !== null
      ? Math.max(0, Number(target.qty_before) + newSigned)
      : target.qty_after,
    note: data.note ?? target.note,
  };
  writeStore(ACTIVITIES_KEY, logs.map((entry) => (String(entry.id) === String(id) ? updatedLog : entry)));
  return normalizeActivity(updatedLog);
}

export async function deleteStockLog(id) {
  if (!USE_MOCK) {
    return request(`/stock-logs/${id}`, { method: 'DELETE' });
  }

  seedMockData();
  const logs = readStore(ACTIVITIES_KEY, initialActivities);
  const target = logs.find((entry) => String(entry.id) === String(id));
  if (target) {
    const trash = readStore(TRASH_LOGS_KEY, []);
    writeStore(TRASH_LOGS_KEY, [{ ...target, deleted_at: new Date().toISOString() }, ...trash]);
  }
  if (target?.product_id) {
    const oldSigned = Number(target.qty_change ?? (target.type === 'out' ? -Number(target.quantity || 0) : Number(target.quantity || 0)));
    const items = readStore(ITEMS_KEY, initialItems).map((item) => {
      if (String(item.id) !== String(target.product_id)) return item;
      return { ...item, stock: Math.max(0, Number(item.stock || 0) - oldSigned), updated_at: new Date().toISOString() };
    });
    writeStore(ITEMS_KEY, items);
  }
  writeStore(ACTIVITIES_KEY, logs.filter((entry) => String(entry.id) !== String(id)));
  return { deleted_id: id };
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
    const confidenceScore = classification?.confidence_score !== null && classification?.confidence_score !== undefined
      ? Number(classification.confidence_score)
      : null;
    const needsManualReview = classification?.needs_manual_review !== undefined
      ? Boolean(classification.needs_manual_review)
      : (confidenceScore !== null ? confidenceScore < 0.6 : false);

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
      confidence_score: confidenceScore,
      needs_manual_review: needsManualReview,
      model_name: classification?.model_name || null,
    };
  }

  const name = (data.name || '').toLowerCase();
  let category = 'Bola Lampu';
  let matchedByKeyword = true;
  if (/cat|paint/.test(name)) category = 'Cat';
  else if (/kuas|brush/.test(name)) category = 'Kuas';
  else if (/kran|keran|tap/.test(name)) category = 'Kran Air';
  else if (/meteran|meter/.test(name)) category = 'Meteran';
  else if (/pipa|pipe/.test(name)) category = 'Pipa';
  else if (/lem|glue/.test(name)) category = 'Lem';
  else if (!/lampu|bulb|led/.test(name)) matchedByKeyword = false;
  const matchedCategory = mockCategories.find((entry) => entry.name === category) || mockCategories[0];
  const confidenceScore = matchedByKeyword ? 0.89 : 0.48;
  return {
    category: matchedCategory.name,
    category_id: matchedCategory.id,
    description: data.description || `${data.name || 'Produk ini'} merupakan barang inventaris toko. Periksa kembali saran sebelum disimpan.`,
    confidence_score: confidenceScore,
    needs_manual_review: confidenceScore < 0.6,
    model_name: 'demo-classifier',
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
