# Kontrak Integrasi Frontend React – Backend Laravel Zaki

Dokumen ini mengikuti endpoint dan payload pada `Backend-IstanaJaya-main` yang diterima untuk pengujian lokal.

## Konfigurasi frontend

Buat file `.env` pada folder frontend:

```env
VITE_USE_MOCK_DATA=false
VITE_API_BASE_URL=/api/v1
VITE_BACKEND_PROXY_TARGET=http://127.0.0.1:8000
```

Pada development, Vite meneruskan request `/api/*` ke Laravel melalui proxy.
Dengan demikian browser tidak perlu melakukan request lintas-origin langsung
ke port 8000. Jika backend berada di host lain, ubah `VITE_BACKEND_PROXY_TARGET`.
Untuk deployment production, atur `VITE_API_BASE_URL` ke URL API backend dan
konfigurasikan CORS di Laravel sesuai domain frontend.

Jika `VITE_USE_MOCK_DATA=true`, aplikasi memakai data demo browser dan tidak mengakses Laravel.

## Autentikasi

### POST `/auth/login`

Request backend menggunakan `login` (username atau email), bukan `username`:

```json
{
  "login": "owner",
  "password": "owner123"
}
```

Respons login backend berisi `data.user`, `data.token`, dan `data.token_type`. Frontend menyimpan token dan mengirimkannya sebagai `Authorization: Bearer <token>`.

### GET `/auth/me` dan POST `/auth/logout`

Keduanya membutuhkan token Sanctum.

## Kategori

### GET `/categories`

Mengembalikan `data` berupa daftar kategori dengan `id`, `code`, dan `name`.

## Produk

### GET `/products?per_page=100&page=1`

Backend memakai Laravel pagination. Frontend mengambil seluruh halaman agar semua produk hasil seeder dapat ditampilkan.

Field response backend dipetakan ke model UI:

| Backend | Frontend |
|---|---|
| `kode_barang` | `code` |
| `nama_barang` | `name` |
| `category.name` | `category` |
| `qty` | `stock` |
| `satuan` | `unit` |
| `lokasi_rak` | `location` |
| `deskripsi` | `description` |
| `qty_asli` | `original_stock` |

### POST `/products`

Backend mewajibkan `harga`. Karena form frontend saat ini belum memiliki input harga, frontend mengirim `harga: 0` untuk produk baru. Nilai ini dapat disesuaikan jika field harga ditambahkan ke UI.

### PUT `/products/{id}`

Mengubah metadata produk. Frontend tidak mengirim `qty` pada proses edit agar perubahan stok tetap tercatat melalui endpoint transaksi stok.

## Stok dan aktivitas

### POST `/products/{id}/stock`

```json
{
  "change_type": "IN",
  "amount": 10,
  "note": "Stok masuk"
}
```

`change_type` yang didukung backend: `IN`, `OUT`, dan `OPNAME`. UI saat ini menyediakan `IN` dan `OUT`.

Respons update stok memiliki bentuk `data.product` dan `data.stock_log`. Frontend mengambil objek `product` untuk memperbarui tampilan.

### GET `/stock-logs`

Frontend membaca `change_type`, `qty_change`, `note`, `created_at`, dan relasi `product` untuk menampilkan aktivitas terbaru.

## AI Assist

Backend tidak memiliki endpoint `/ai/suggest`. Frontend menggunakan dua endpoint yang tersedia:

1. `POST /ai/classify` dengan `{ "nama_barang": "..." }` untuk prediksi kategori.
2. `POST /ai/generate-description` dengan `nama_barang`, `kategori`, dan `satuan` untuk membuat deskripsi.

Kedua endpoint memerlukan layanan AI eksternal FastAPI yang dikonfigurasi pada backend melalui `AI_SERVICE_URL` (default `http://127.0.0.1:8001`). Fitur inventaris utama tetap dapat diuji tanpa layanan AI tersebut.

## Catatan keamanan

Pada backend yang diterima, route inventaris, kategori, stok, dashboard, dan AI belum dilindungi `auth:sanctum`. Login owner di frontend membatasi tampilan aplikasi, tetapi belum menjadi otorisasi server. Jangan mengekspos backend ini ke internet/production sebelum middleware autentikasi dan pemeriksaan role owner diterapkan di backend.
