export const categories = [
  { id: 1, code: 'BL', name: 'Bola Lampu' },
  { id: 2, code: 'CA', name: 'Cat' },
  { id: 3, code: 'KS', name: 'Kuas' },
  { id: 4, code: 'KA', name: 'Kran Air' },
  { id: 5, code: 'MT', name: 'Meteran' },
  { id: 6, code: 'PP', name: 'Pipa' },
  { id: 7, code: 'LM', name: 'Lem' },
];

// Contoh produk mengikuti format inventaris_clean.csv dan tabel products Laravel.
// Nilai ini hanya data demo, bukan stok aktual yang harus dipakai untuk operasional toko.
export const initialItems = [
  {
    id: '1', code: '00001415', name: 'BOLA LAMPU STARLUX EXO 5 W',
    category: 'Bola Lampu', category_id: 1, dept: 'LP', barcode: '8990100658053', price: 15000,
    stock: 203, original_stock: 203, needs_stock_check: false,
    unit: 'pcs', min_stock: 5, location: '', description: '',
    updated_at: new Date().toISOString(),
  },
  {
    id: '2', code: '00000441', name: 'CAT EVALUX 23 KG',
    category: 'Cat', category_id: 2, dept: 'BB', barcode: '441', price: 260000,
    stock: 3, original_stock: -3, needs_stock_check: true,
    unit: 'pcs', min_stock: 5, location: '', description: '',
    updated_at: new Date().toISOString(),
  },
  {
    id: '3', code: '00000208', name: 'KUAS BAGUS 2 1/2',
    category: 'Kuas', category_id: 3, dept: 'BB', barcode: '208', price: 8000,
    stock: 12, original_stock: -12, needs_stock_check: true,
    unit: 'pcs', min_stock: 5, location: '', description: '',
    updated_at: new Date().toISOString(),
  },
  {
    id: '4', code: '00000136', name: 'KRAN BOLA SOLIGEN D-03 1/2',
    category: 'Kran Air', category_id: 4, dept: 'BB', barcode: '136', price: 35000,
    stock: 1, original_stock: -1, needs_stock_check: true,
    unit: 'pcs', min_stock: 5, location: '', description: '',
    updated_at: new Date().toISOString(),
  },
  {
    id: '5', code: '00000204', name: 'METERAN CLASIO 7,5M',
    category: 'Meteran', category_id: 5, dept: 'BB', barcode: '204', price: 25000,
    stock: 3, original_stock: -3, needs_stock_check: true,
    unit: 'pcs', min_stock: 5, location: '', description: '',
    updated_at: new Date().toISOString(),
  },
  {
    id: '6', code: '00000400', name: 'PIPA INDRASARI 1/2',
    category: 'Pipa', category_id: 6, dept: 'BB', barcode: '400', price: 70000,
    stock: 0, original_stock: 0, needs_stock_check: false,
    unit: 'pcs', min_stock: 5, location: '', description: '',
    updated_at: new Date().toISOString(),
  },
  {
    id: '7', code: '00001072', name: 'LEM PIPA TETES RUGLUE 60 GR',
    category: 'Lem', category_id: 7, dept: 'BB', barcode: '', price: 15000,
    stock: 8, original_stock: -8, needs_stock_check: true,
    unit: 'pcs', min_stock: 5, location: '', description: '',
    updated_at: new Date().toISOString(),
  },
];

export const initialActivities = [
  { id: 'a1', type: 'in', item: 'BOLA LAMPU STARLUX EXO 5 W', quantity: 12, unit: 'pcs', time: 'Hari ini, 09.20', note: 'Stok masuk' },
  { id: 'a2', type: 'out', item: 'CAT EVALUX 23 KG', quantity: 2, unit: 'pcs', time: 'Hari ini, 08.45', note: 'Stok keluar' },
  { id: 'a3', type: 'in', item: 'KUAS BAGUS 2 1/2', quantity: 6, unit: 'pcs', time: 'Kemarin, 15.10', note: 'Stok masuk' },
];
