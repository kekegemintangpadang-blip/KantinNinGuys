-- Skema database KantinNinGuys (PostgreSQL). Dipakai otomatis saat server start; aman dijalankan berulang kali.
-- Uang = INTEGER (rupiah). Waktu = TIMESTAMP dalam WIB.

-- MASTER: kantin
CREATE TABLE IF NOT EXISTS tenants (
  id    SERIAL PRIMARY KEY,
  kode  VARCHAR(20) NOT NULL UNIQUE,            -- 'feb', 'pacil', ... (dipakai front-end)
  name  VARCHAR(50) NOT NULL
);

-- Akun admin (satu per kantin) dan sesi login
CREATE TABLE IF NOT EXISTS admins (
  id            SERIAL PRIMARY KEY,
  email         VARCHAR(100) NOT NULL UNIQUE,   -- selalu huruf kecil
  tenant_id     INTEGER NOT NULL REFERENCES tenants(id),
  password_hash VARCHAR(150) NOT NULL,          -- scrypt$N$salt$hash
  created_at    TIMESTAMP NOT NULL DEFAULT (now() AT TIME ZONE 'Asia/Jakarta')
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash CHAR(64) PRIMARY KEY,              -- SHA-256 dari token cookie
  admin_id   INTEGER NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
  expires_at TIMESTAMP NOT NULL
);

-- MASTER: menu per kantin
CREATE TABLE IF NOT EXISTS menu_items (
  id          SERIAL PRIMARY KEY,
  tenant_id   INTEGER NOT NULL REFERENCES tenants(id),
  name        VARCHAR(60) NOT NULL,
  category    VARCHAR(20) NOT NULL CHECK (category IN ('makanan-berat','camilan','minuman')),
  price       INTEGER NOT NULL CHECK (price > 0),
  image       VARCHAR(100),                     -- URL luar atau /uploads/menu/xxx.jpg
  description VARCHAR(300),
  created_at  TIMESTAMP NOT NULL DEFAULT (now() AT TIME ZONE 'Asia/Jakarta'),
  updated_at  TIMESTAMP NOT NULL DEFAULT (now() AT TIME ZONE 'Asia/Jakarta')
);
CREATE INDEX IF NOT EXISTS idx_menu_tenant ON menu_items (tenant_id);

-- Rekening transfer tiap kantin
CREATE TABLE IF NOT EXISTS tenant_payment (
  tenant_id  INTEGER PRIMARY KEY REFERENCES tenants(id),
  bank       VARCHAR(30) NOT NULL,
  number     VARCHAR(25) NOT NULL,
  holder     VARCHAR(50) NOT NULL
);

-- TRANSAKSI: satu kali checkout pelanggan (bisa berisi beberapa kantin)
CREATE TABLE IF NOT EXISTS checkouts (
  id             SERIAL PRIMARY KEY,
  kode           VARCHAR(20) NOT NULL UNIQUE,   -- CO-261130-1234
  public_token   VARCHAR(64) NOT NULL UNIQUE,   -- rahasia pelanggan untuk melihat riwayat
  buyer_name     VARCHAR(100) NOT NULL,
  buyer_phone    VARCHAR(20) NOT NULL,
  payment_method VARCHAR(10) NOT NULL CHECK (payment_method IN ('Cash','Transfer')),
  note           VARCHAR(200),
  total          INTEGER NOT NULL,
  created_at     TIMESTAMP NOT NULL DEFAULT (now() AT TIME ZONE 'Asia/Jakarta')
);

-- TRANSAKSI: satu pesanan per kantin (hasil pemecahan checkout)
CREATE TABLE IF NOT EXISTS orders (
  id                SERIAL PRIMARY KEY,
  kode              VARCHAR(20) NOT NULL UNIQUE,  -- KNG-261130-1234
  checkout_id       INTEGER NOT NULL REFERENCES checkouts(id),
  tenant_id         INTEGER NOT NULL REFERENCES tenants(id),
  status            VARCHAR(10) NOT NULL DEFAULT 'menunggu' CHECK (status IN ('menunggu','berhasil','ditolak')),
  subtotal          INTEGER NOT NULL,
  discount          INTEGER NOT NULL DEFAULT 0,
  total             INTEGER NOT NULL,
  proof_file        VARCHAR(60),                  -- nama file bukti transfer; NULL bila Cash
  created_at        TIMESTAMP NOT NULL DEFAULT (now() AT TIME ZONE 'Asia/Jakarta'),
  status_updated_at TIMESTAMP                     -- NULL selama masih menunggu
);
CREATE INDEX IF NOT EXISTS idx_orders_tenant   ON orders (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_checkout ON orders (checkout_id);

-- TRANSAKSI: rincian item. Nama, harga & kategori disalin saat dipesan (tidak berubah walau menu diedit/dihapus)
CREATE TABLE IF NOT EXISTS order_items (
  id           SERIAL PRIMARY KEY,
  order_id     INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  menu_item_id INTEGER REFERENCES menu_items(id) ON DELETE SET NULL,   -- NULL bila menu sudah dihapus
  name         VARCHAR(60) NOT NULL,
  price        INTEGER NOT NULL,
  qty          INTEGER NOT NULL CHECK (qty > 0),
  category     VARCHAR(20) CHECK (category IN ('makanan-berat','camilan','minuman'))   -- snapshot kategori saat dipesan; NULL = menu sudah dihapus sebelum snapshot ada
);
CREATE INDEX IF NOT EXISTS idx_items_order ON order_items (order_id);

-- Migrasi database lama (dibuat sebelum kolom category ada): tambah kolom, lalu isi dari menu yang masih ada.
-- Item dari menu yang sudah dihapus (menu_item_id NULL) tidak bisa diisi dan tetap NULL.
ALTER TABLE order_items ADD COLUMN IF NOT EXISTS category VARCHAR(20) CHECK (category IN ('makanan-berat','camilan','minuman'));
UPDATE order_items oi SET category = m.category FROM menu_items m WHERE oi.menu_item_id = m.id AND oi.category IS NULL;

-- STATE PELANGGAN ANONIM (menggantikan localStorage browser): keranjang + struk terakhir.
-- Pelanggan dikenali lewat cookie acak 'kng_cid' (yang disimpan hanya hash SHA-256-nya).
CREATE TABLE IF NOT EXISTS customer_state (
  cid_hash   CHAR(64) PRIMARY KEY,
  cart       JSONB NOT NULL DEFAULT '[]',
  last_order JSONB,
  updated_at TIMESTAMP NOT NULL DEFAULT (now() AT TIME ZONE 'Asia/Jakarta')
);
-- Riwayat pesanan terikat ke pelanggan (cookie) yang sama
ALTER TABLE checkouts ADD COLUMN IF NOT EXISTS customer_hash CHAR(64);
CREATE INDEX IF NOT EXISTS idx_checkouts_customer ON checkouts (customer_hash);
-- Bersihkan keranjang yang tidak disentuh > 60 hari
DELETE FROM customer_state WHERE updated_at < (now() AT TIME ZONE 'Asia/Jakarta') - INTERVAL '60 days';
