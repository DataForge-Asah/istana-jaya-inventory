# Istana_Jaya_Inventory_Frontend_React — Web Dashboard Inventaris

## 1. Deskripsi Singkat Proyek

**Istana_Jaya_Inventory_Frontend_React** adalah antarmuka web (*Frontend*) berbasis **React 18 + Vite 6** untuk proyek Capstone **Asah 2026 (Tim A26-CS182 — DataForge)**: *Digitalisasi Pencatatan dan Pemantauan Stok Barang pada Toko Istana Jaya Elektronik*.

Aplikasi ini dirancang khusus untuk **Pemilik Toko (`owner`)** dan terhubung dengan Backend REST API Laravel (`Backend-IstanaJaya`) serta layanan AI (`IstanaJaya_AI_Integration`), mencakup fitur:
- **Autentikasi & Keamanan Sesi:** Login `owner` dengan Sanctum Bearer Token, modal edit profil & ganti password (otomatis minta login ulang setelah ganti password), konfirmasi logout, dan penanganan `401 / 403 / 429`.
- **Dashboard & Notifikasi Stok:** Ringkasan stok tersedia/rendah/habis, aktivitas terbaru, dan dropdown lonceng notifikasi yang tersinkronisasi dengan daftar barang yang perlu dicek.
- **Manajemen Inventaris & Live Search:** Pencarian instan (*client-side fuzzy search*), filter kategori/status, pagination fleksibel (`10 / 25 / 50 / 100 / 200 / Semua`), tambah/edit produk dengan tombol **Bantu dengan AI**, serta mutasi stok (`IN` / `OUT`).
- **Scan Struk & Faktur (AI Vision):** Upload atau foto struk/faktur untuk kalkulasi stok otomatis (**dari luar toko → `+IN`**, **dari dalam toko → `−OUT`**) dengan deteksi faktur ganda.
- **Sinkronisasi Excel:** Import & export data inventaris Excel langsung dari browser.

---

## 2. Petunjuk Setup Environment

### Prasyarat
- **Node.js 18+** & **npm**
- Backend Laravel (`Backend-IstanaJaya`) berjalan di `http://127.0.0.1:8000` *(opsional jika memakai mode demo)*

### Langkah Setup
```bash
# 1. Masuk ke folder frontend
cd Istana_Jaya_Inventory_Frontend_React

# 2. Install dependensi Node
npm install

# 3. Salin file konfigurasi environment
cp .env.example .env
```

### Konfigurasi `.env`
```env
# false = terhubung ke Backend Laravel (disarankan)
# true  = mode demo mandiri di localStorage browser
VITE_USE_MOCK_DATA=false

# Prefix endpoint API (saat dev lokal diteruskan melalui Vite proxy)
VITE_API_BASE_URL=/api/v1

# Alamat server Laravel tujuan Vite proxy
VITE_BACKEND_PROXY_TARGET=http://127.0.0.1:8000
```

---

## 3. Tautan Model ML

Frontend ini tidak memuat file model secara langsung di browser demi menjaga keamanan API Key dan performa. Seluruh fitur AI (*Klasifikasi 7 Kategori ML*, *Generative Deskripsi Gemini*, dan *Scan Faktur Gemini Vision*) dipanggil melalui Backend Laravel ke layanan AI (`IstanaJaya_AI_Integration`):

- **Repositori Layanan AI & Model ML:**  
  [`DataForge-Asah/IstanaJaya-AI-Integration`](https://github.com/DataForge-Asah/IstanaJaya-AI-Integration)
- **Tautan Unduh Model ML 7 Kategori (`joblib`):**  
  `https://github.com/DataForge-Asah/IstanaJaya-AI-Integration/raw/main/model_kategori_barang.joblib`

---

## 4. Cara Menjalankan Aplikasi

### Mode Development Lokal (`http://localhost:5173`)
1. Pastikan **Backend Laravel** aktif di `http://127.0.0.1:8000` dan **AI Service FastAPI** aktif di `http://127.0.0.1:8001` (lihat README masing-masing repo).
2. Jalankan server Vite:
   ```bash
   cd Istana_Jaya_Inventory_Frontend_React
   npm run dev
   ```
3. Buka `http://localhost:5173` di browser, lalu login menggunakan akun `owner` dari `UserSeeder` (default: `owner` / `owner123`).

### Build Production & Preview
```bash
# Build bundle production ke folder dist/
npm run build

# Preview hasil build secara lokal
npm run preview
```


---

## Deployment Produksi (Vercel)

Frontend di-deploy ke **Vercel** (`https://istana-jaya-inventory.vercel.app/`) dengan konfigurasi SPA rewrite di `vercel.json`.

### Environment Variables di Vercel
- `VITE_API_BASE_URL` = `https://13.211.207.186.sslip.io/api/v1`
- `VITE_USE_MOCK_DATA` = `false`
