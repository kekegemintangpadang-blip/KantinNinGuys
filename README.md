# KantinNinGuys

Website pemesanan makanan multi-kantin fakultas (fullstack): pelanggan memesan dari beberapa kantin sekaligus,
admin tiap kantin memproses pesanan, mengelola menu, dan melihat dashboard analitik.

**Stack:** HTML + Tailwind CSS + JavaScript (front-end) · Node.js (backend REST API, tanpa framework) · PostgreSQL.

## Fitur

**Pelanggan (tanpa akun)**
- Menjelajah menu semua kantin, filter per kantin dan kategori (makanan berat, camilan, minuman)
- Keranjang dan checkout lintas kantin; satu checkout otomatis dipecah menjadi satu pesanan per kantin
- Promo otomatis (diskon Rp 5.000 per kantin untuk subtotal ≥ Rp 50.000), dihitung ulang oleh server
- Pembayaran Cash atau Transfer (wajib unggah bukti transfer per kantin; foto otomatis diperkecil di browser)
- Keranjang, struk terakhir, dan riwayat pesanan disimpan di **database server** (tabel `customer_state` + kolom `checkouts.customer_hash`), dikenali lewat cookie anonim `kng_cid`. Tidak memakai localStorage; tema gelap/terang disimpan di cookie `kng_theme`.

**Admin kantin** (login, tiap admin hanya melihat kantinnya sendiri)
- Pesanan masuk: ubah status `menunggu` / `berhasil` / `ditolak`, lihat bukti transfer
- Kelola menu (tambah, ubah, hapus, unggah foto) dan rekening transfer
- **Dashboard Analitik** (`/analitik.html`): menampilkan 11 query UAS Basis Data (Query 1-11, sama persis dengan `database/02_query_uas.sql`):
  overview (pendapatan, pesanan per status, rata-rata), tren bulanan, kategori, metode pembayaran, jam tersibuk, 5 kantin teratas,
  kantin dengan penolakan terbanyak, 10 menu terlaris, dan daftar pesanan menunggu. Tiap kotak menuliskan dasar hitungnya (status mana yang dihitung).
- Ganti sandi, pembatasan percobaan login (per IP dan per email), sesi dengan masa berlaku

## Menjalankan di komputer sendiri

Kebutuhan: **Node.js ≥ 22.13** dan **PostgreSQL 13+** (dengan pgAdmin).

```bash
npm install
cp .env.example .env          # Windows: copy .env.example .env   lalu isi sandi

# Buat database kosong di pgAdmin (mis. kantin_uas), lalu isi DATABASE_URL di .env:
#   DATABASE_URL=postgres://postgres:SANDI@localhost:5432/kantin_uas

npm start                     # tabel dibuat otomatis; akun admin awal dibuat otomatis (sandi kantin<kode>123)
npm run seed-dummy            # isi dataset UAS minimum: 36 menu, 61 pesanan Okt-Des 2026 (membuat ulang SEMUA tabel,
                              # lalu membuat ulang akun admin)
```

Buka <http://localhost:3000>. Login admin di `/admin_login.html` dengan email `admin.<kantin>@kantinninguys.com`
(`feb`, `pacil`, `fkg`, `fisip`, `fib`, `fkm`, `psi`, `farmasi`, `hukum`) dan sandi `kantin<kode>123` (mis. `admin.feb@kantinninguys.com` / `kantinfeb123`).
Lupa sandi: `npm run set-password -- admin.feb@kantinninguys.com "SandiBaru123"`.

## Folder data

`data/` (lokasi default `DATA_DIR`) berisi `private/proofs/` dan `uploads/menu/` yang sengaja KOSONG (terisi otomatis hanya saat ada bukti transfer / foto menu yang diunggah lewat website)
dan `AKUN_ADMIN_AWAL.txt` (email + sandi awal admin). Folder ini tidak ikut di-commit (lihat `.gitignore`); hapus file akun sebelum dipublikasikan.

## Struktur folder

```
server.js            titik masuk server
src/                 backend: app.js (router), routes/public.js, routes/admin.js, db.js, schema.sql, ...
public/              front-end (HTML, css/, js/)
database/            01_dataset_uas.sql (skema + data) · 02_query_uas.sql · KantinNinGuys_UAS_BD.txt
scripts/             seed-dummy.js · run-uas-queries.js · set-password.js
test/api.test.js     tes otomatis (npm test; memakai database kantin_test yang DIKOSONGKAN tiap tes)
```

## Basis data

| Peran | Tabel |
|---|---|
| Master data | `tenants` (kantin), `menu_items` (menu + kategori + harga) |
| Transaksi | `checkouts` → `orders` (per kantin) → `order_items` (rincian, snapshot nama, harga & kategori) |
| Pendukung aplikasi | `admins`, `tenant_payment`, `sessions` |

- **Kunci:** semua tabel memakai `id SERIAL` (INTEGER auto-increment). `tenants.kode` ('feb', 'pacil', ...) serta `checkouts.kode` / `orders.kode`
  ('CO-261130-1234', 'KNG-261130-1234') adalah kode yang tampil di website; API tetap memakai kode itu.
- **Waktu:** semua kolom waktu (`created_at`, `updated_at`, `status_updated_at`, `expires_at`) bertipe `TIMESTAMP` dalam zona WIB,
  diisi otomatis oleh database (`DEFAULT`). Server mengubahnya ke epoch ms untuk front-end.
- **Kategori:** `menu_items.category` ∈ `makanan-berat`, `camilan`, `minuman`.
- **Status:** `orders.status` ∈ `menunggu`, `berhasil`, `ditolak`; `checkouts.payment_method` ∈ `Cash`, `Transfer` (dijaga CHECK).
- **Numerik:** `price`, `qty`, `subtotal`, `discount`, `total` (rupiah, `INTEGER`; tidak ada BIGINT).
- **Relasi (FOREIGN KEY):** `menu_items.tenant_id → tenants`, `orders.checkout_id → checkouts`, `orders.tenant_id → tenants`,
  `order_items.order_id → orders` (CASCADE), `order_items.menu_item_id → menu_items` (SET NULL bila menu dihapus).
  Tiap checkout ditulis dalam **satu transaksi database**.
- **NULL yang disengaja:** `checkouts.note`, `orders.proof_file` (Cash / tanpa bukti), `orders.status_updated_at` (masih menunggu), `order_items.category` (item dari menu yang dihapus sebelum snapshot ada),
  `order_items.menu_item_id` (menu sudah dihapus).
- `src/schema.sql` (dipakai otomatis saat server start) dan PART 1 di `database/01_dataset_uas.sql` berisi tabel yang sama.

## UAS Basis Data

- Dataset: `npm run seed-dummy` atau `psql "$DATABASE_URL" -f database/01_dataset_uas.sql`
  (9 kantin, 36 menu, 54 checkout, 61 pesanan dari 2 Okt sampai 5 Des 2026: 51 berhasil, 4 menunggu, 6 ditolak; 121 rincian item).
- Syarat dataset terpenuhi: master ≥ 10 baris (36 menu), transaksi ≥ 50 baris (61 pesanan), tersebar di 3 bulan termasuk Desember 2026,
  kategori 3 baris, status 3 baris.
- Foto menu data dummy: 36 file di `public/img/menu/` (satu per menu, dipakai lewat kolom `menu_items.image`). Isinya masih kotak abu-abu kosongan:
  timpa dengan foto asli memakai nama file yang sama (daftar lengkap di `DAFTAR_FOTO_MENU.txt`), atau jalankan `npm run ambil-foto` (butuh internet).
- 11 query dashboard beserta hasilnya: `database/KantinNinGuys_UAS_BD.txt` (isi sama dengan `database/02_query_uas.sql`).
- Cek semua query berjalan tanpa error: `npm run uas-queries`, atau `psql "$DATABASE_URL" -f database/02_query_uas.sql`.
- Nama lab dan daftar 5 anggota sudah terisi di bagian atas file query.

## Tes

```bash
npm test      # butuh database kosong terpisah (mis. kantin_uas_test) di TEST_DATABASE_URL; isinya DIKOSONGKAN tiap tes
```

## Deploy

Isi environment variable di hosting: `DATABASE_URL`, `DATABASE_SSL=1` (database cloud), `TRUST_PROXY=1`, `COOKIE_SECURE=1` (HTTPS).
**Penting:** foto menu dan bukti transfer disimpan sebagai file di `DATA_DIR`, jadi folder itu harus berupa disk permanen
(bukan disk sementara), atau semua foto hilang saat layanan restart.

### Railway

1. Push folder ini ke GitHub, lalu di Railway: **New Project → Deploy from GitHub repo**.
2. Di project yang sama: **+ New → Database → PostgreSQL**.
3. Di service aplikasi → **Variables**: tambah `DATABASE_URL` = `${{Postgres.DATABASE_URL}}` (reference ke service Postgres; jaringan internal, tanpa SSL).
4. Service aplikasi → klik kanan di canvas / tekan `Ctrl+K` → **Add Volume**, pilih service aplikasi, mount path `/data`. Foto menu yang diunggah (`/data/uploads/menu`) dan bukti transfer (`/data/private/proofs`) tersimpan di sini dan bertahan saat restart/redeploy. `DATA_DIR` otomatis memakai `RAILWAY_VOLUME_MOUNT_PATH`; log startup menampilkan `Penyimpanan file permanen: /data`, atau peringatan bila Volume belum ada. Catatan: Volume hanya bisa dipasang ke satu service, dan redeploy punya downtime singkat.
5. **Settings → Networking → Generate Domain**.
6. Login admin lalu **segera ganti sandi** di `/ganti-sandi.html` (sandi awal `kantin<kode>123` mudah ditebak).

`TRUST_PROXY` dan `COOKIE_SECURE` otomatis aktif di Railway. Konfigurasi build/start ada di `railway.json`.
