# KantinNinGuys — Backend + Database

Backend **Node.js + PostgreSQL** untuk situs KantinNinGuys. Satu-satunya dependensi: driver `pg`.
Frontend lama sudah disambungkan ke API ini, jadi tampilannya sama tapi data kini tersimpan di server,
bukan di `localStorage` browser.

## Menjalankan

Syarat: **Node.js 22.13+** dan **PostgreSQL 13+** (diuji di PostgreSQL 16).

### A. Dengan Docker (paling mudah)

```bash
cp .env.example .env        # isi POSTGRES_PASSWORD
docker compose up -d --build
# buka http://localhost:3000
```

### B. Postgres sendiri

```bash
sudo -u postgres psql -f database/00_create_database.sql   # ganti sandi di file itu dulu
cp .env.example .env                                       # isi DATABASE_URL
npm install
npm start                                                  # buka http://localhost:3000
```

Tabel dibuat otomatis saat server start (`src/schema.sql`, aman diulang). Pada **jalan pertama**, server mengisi
9 tenant, 6 menu contoh, dan **9 akun admin dengan sandi acak**. Sandi ditampilkan sekali di terminal dan disimpan di
`data/AKUN_ADMIN_AWAL.txt`. Segera ganti lewat `/ganti-sandi.html` lalu hapus file itu.

| Perintah | Fungsi |
|---|---|
| `npm test` | Tes otomatis API (14 skenario) ke `TEST_DATABASE_URL`. **Isi database uji dihapus tiap tes.** |
| `npm run set-password -- admin.feb@kantinninguys.com "SandiBaru123"` | Reset sandi admin (mis. lupa sandi) |
| `npm run migrate-from-sqlite -- ./data/kantin.db` | Pindahkan data dari versi SQLite lama (lihat bawah) |

Konfigurasi lewat environment variable / `.env` (lihat `.env.example`): `DATABASE_URL`, `DATABASE_SSL=1` (database cloud),
`PORT`, `DATA_DIR`, `TRUST_PROXY=1` (di belakang Nginx/Cloudflare), `COOKIE_SECURE=1` (wajib bila HTTPS).

### Pindah dari versi SQLite lama

```bash
npm run migrate-from-sqlite -- ./data/kantin.db        # tambahkan --force bila Postgres sudah berisi pesanan
```
Tenant, akun admin (**sandi lama tetap berlaku**), menu, rekening, checkout, pesanan, dan item ikut pindah, dengan id yang sama.
Sesi login tidak dipindah (semua admin cukup login ulang). Folder `uploads/` dan `private/proofs/` tetap di `DATA_DIR`.

## Struktur

```
server.js            titik masuk
src/schema.sql       skema PostgreSQL
src/db.js            pool koneksi, transaksi, data awal
database/            SQL pembuat database
docker-compose.yml   app + Postgres
scripts/             set-password, migrasi dari SQLite
src/app.js           router, sesi, CSRF, static file
src/routes/public.js menu, rekening, checkout, riwayat
src/routes/admin.js  login, pesanan, menu, rekening, ganti sandi
public/              frontend (HTML/JS/CSS)
data/                (dibuat otomatis) uploads/menu, private/proofs  (file, bukan database)
```

## Database

```mermaid
erDiagram
  tenants ||--o{ admins : "punya"
  tenants ||--o{ menu_items : "menjual"
  tenants ||--o| tenant_payment : "rekening"
  tenants ||--o{ orders : "menerima"
  admins ||--o{ sessions : "login"
  checkouts ||--|{ orders : "dipecah per kantin"
  orders ||--|{ order_items : "berisi"
  menu_items |o--o{ order_items : "snapshot"
```

`tenants` · `admins` · `sessions` · `login_attempts` · `menu_items` · `tenant_payment` ·
`checkouts` (1 kali checkout) → `orders` (1 pesanan per kantin) → `order_items` (snapshot nama & harga) ·
view `v_penjualan_harian` (pendapatan harian per kantin, pesanan berhasil saja, tanggal WIB, untuk laporan).

- Uang = `BIGINT` rupiah; waktu = `BIGINT` epoch milidetik (format yang sudah dipakai front-end).
- Aturan dijaga di level database: `CHECK` untuk kategori, status, harga > 0, qty > 0, nomor rekening; email admin unik tanpa peduli huruf besar/kecil; indeks untuk daftar pesanan per kantin.
- Menu yang dihapus **tidak** merusak riwayat pesanan lama (`order_items.menu_item_id` jadi `NULL`, nama & harga tetap).
- Login dihitung secara atomik (`INSERT ... ON CONFLICT`), aman walau banyak percobaan bersamaan.

## Backup

Ada dua bagian yang harus di-backup: database dan folder file.
```bash
pg_dump -Fc "$DATABASE_URL" > kantin-$(date +%F).dump     # database
tar czf files-$(date +%F).tgz "$DATA_DIR"                  # foto menu + bukti transfer
# pulihkan: pg_restore -d "$DATABASE_URL" --clean kantin-2026-11-30.dump
```

## API

Publik
- `GET /api/tenants` · `GET /api/menu?tenant=feb` · `GET /api/payments` (hanya rekening yang sudah lengkap)
- `POST /api/orders` — kirim `{name, phone, note, payment, items:[{id,qty}], proofs:{tenant:dataURL}}`.
  **Harga, tenant, promo (Rp 5.000 per kantin untuk ≥ Rp 50.000), dan total dihitung ulang oleh server.**
  Satu checkout otomatis dipecah per kantin. Balasan berisi `token` rahasia untuk riwayat.
- `POST /api/history` `{tokens:[...]}` — riwayat pelanggan (pelanggan tidak punya akun; browser menyimpan token).

Admin (cookie sesi `kng_sid`, hanya data tenant sendiri)
- `POST /api/admin/login` · `POST /api/admin/logout` · `GET /api/admin/me` · `POST /api/admin/password`
- `GET /api/admin/orders` · `PATCH /api/admin/orders/:id/status` · `GET /api/admin/orders/:id/proof`
- `GET|POST /api/admin/menu` · `PUT|DELETE /api/admin/menu/:id`
- `GET|PUT /api/admin/payment`

## Keamanan yang diterapkan

- Sandi di-hash **scrypt** (bergaram); sesi = token acak di cookie **HttpOnly + SameSite**, disimpan sebagai hash di DB, berlaku 8 jam.
- 5× salah login → dikunci 3 menit, dihitung **di server** per IP dan per email (tidak bisa dilewati dengan hapus data browser).
- Setiap query admin dibatasi `tenant_id` dari sesi: admin satu kantin tidak bisa melihat/ubah data kantin lain.
- Bukti transfer disimpan di folder **privat**, hanya bisa dibuka admin tenant terkait. Upload divalidasi (isi file, bukan hanya ekstensi; SVG ditolak).
- Perlindungan CSRF (cek `Origin`), pembatas laju untuk checkout/riwayat, anti path-traversal pada file statis.

## Yang perlu Anda ketahui

1. **Data lama di `localStorage` tidak ikut pindah** (ada di browser masing-masing). Menu contoh diisi ulang otomatis; menu asli sebaiknya diinput ulang lewat dashboard admin.
2. **Sandi admin lama tidak bisa dimigrasi** (hash lamanya tidak bisa dibalik), jadi akun dibuat ulang dengan sandi acak baru.
3. **Pakai HTTPS** di produksi dan set `COOKIE_SECURE=1`. Tanpa itu, sandi & cookie lewat jaringan tidak terenkripsi.
4. **Backup rutin** database (`pg_dump`) **dan** folder `DATA_DIR` (`uploads` + `private`): foto menu & bukti transfer masih berupa file, bukan di database. Hosting yang filesystem-nya tidak permanen (mis. Vercel/Netlify) **tidak cocok** untuk folder itu; pakai VPS, Railway/Fly/Render dengan volume, atau Docker Compose.
5. Dashboard admin dan riwayat pelanggan memperbarui diri tiap 15 detik (polling), belum real-time/WebSocket. Belum ada notifikasi WhatsApp otomatis.
6. Pembatas laju (rate limit) checkout masih di memori per proses; bila nanti menjalankan beberapa instance, pindahkan ke Redis/tabel database.
