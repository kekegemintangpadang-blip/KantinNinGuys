-- Skema database KantinNinGuys (PostgreSQL 13+).
-- Idempoten: aman dijalankan berulang kali (dipakai otomatis saat server start).
-- Uang = BIGINT rupiah. Waktu = BIGINT epoch milidetik (sama dengan format yang dipakai front-end).

CREATE TABLE IF NOT EXISTS tenants (
  id         TEXT PRIMARY KEY CHECK (id ~ '^[a-z0-9-]+$'),      -- 'feb', 'pacil', ...
  name       TEXT NOT NULL CHECK (length(btrim(name)) > 0),
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS admins (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email         TEXT NOT NULL CHECK (email = lower(email) AND position('@' IN email) > 1),
  tenant_id     TEXT NOT NULL REFERENCES tenants(id) ON UPDATE CASCADE,
  password_hash TEXT NOT NULL,                                  -- scrypt$N$salt$hash
  created_at    BIGINT NOT NULL,
  last_login_at BIGINT
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_admins_email ON admins (lower(email));
CREATE INDEX IF NOT EXISTS idx_admins_tenant ON admins (tenant_id);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,                                  -- SHA-256 dari token cookie
  admin_id   BIGINT NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
  created_at BIGINT NOT NULL,
  expires_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_admin   ON sessions (admin_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions (expires_at);

-- Pembatas percobaan login: key = 'ip:<alamat>' atau 'em:<email>'
CREATE TABLE IF NOT EXISTS login_attempts (
  key        TEXT PRIMARY KEY,
  fails      INTEGER NOT NULL DEFAULT 0 CHECK (fails >= 0),
  lock_until BIGINT NOT NULL DEFAULT 0,
  updated_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_login_attempts_updated ON login_attempts (updated_at);

CREATE TABLE IF NOT EXISTS menu_items (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id   TEXT NOT NULL REFERENCES tenants(id) ON UPDATE CASCADE,
  name        TEXT NOT NULL CHECK (length(btrim(name)) > 0),
  category    TEXT NOT NULL CHECK (category IN ('makanan-berat','camilan','minuman')),
  price       BIGINT NOT NULL CHECK (price > 0),
  image       TEXT NOT NULL DEFAULT '',                         -- URL luar atau /uploads/menu/xxx.jpg
  description TEXT NOT NULL DEFAULT '',
  created_at  BIGINT NOT NULL,
  updated_at  BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_menu_tenant   ON menu_items (tenant_id, id DESC);
CREATE INDEX IF NOT EXISTS idx_menu_category ON menu_items (category);

CREATE TABLE IF NOT EXISTS tenant_payment (
  tenant_id  TEXT PRIMARY KEY REFERENCES tenants(id) ON UPDATE CASCADE,
  bank       TEXT NOT NULL,
  number     TEXT NOT NULL CHECK (number ~ '^[0-9]{5,25}$'),
  holder     TEXT NOT NULL,
  updated_at BIGINT NOT NULL
);

-- Satu kali checkout pelanggan (bisa berisi beberapa kantin)
CREATE TABLE IF NOT EXISTS checkouts (
  id             TEXT PRIMARY KEY,                              -- CO-261130-1234
  public_token   TEXT NOT NULL UNIQUE,                          -- rahasia pelanggan untuk melihat riwayat
  buyer_name     TEXT NOT NULL,
  buyer_phone    TEXT NOT NULL,
  payment_method TEXT NOT NULL CHECK (payment_method IN ('Cash','Transfer')),
  note           TEXT NOT NULL DEFAULT '',
  total          BIGINT NOT NULL CHECK (total >= 0),
  created_at     BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_checkouts_created ON checkouts (created_at DESC);

-- Satu pesanan per kantin (hasil pemecahan checkout)
CREATE TABLE IF NOT EXISTS orders (
  id                TEXT PRIMARY KEY,                           -- KNG-261130-1234
  seq               BIGINT GENERATED ALWAYS AS IDENTITY,        -- urutan pasti untuk pesanan di milidetik yang sama
  checkout_id       TEXT NOT NULL REFERENCES checkouts(id),
  tenant_id         TEXT NOT NULL REFERENCES tenants(id) ON UPDATE CASCADE,
  status            TEXT NOT NULL DEFAULT 'menunggu' CHECK (status IN ('menunggu','berhasil','ditolak')),
  subtotal          BIGINT NOT NULL CHECK (subtotal >= 0),
  discount          BIGINT NOT NULL DEFAULT 0 CHECK (discount >= 0),
  total             BIGINT NOT NULL CHECK (total >= 0),
  proof_file        TEXT,                                       -- nama file bukti transfer (folder privat)
  created_at        BIGINT NOT NULL,
  status_updated_at BIGINT
);
CREATE INDEX IF NOT EXISTS idx_orders_tenant   ON orders (tenant_id, created_at DESC, seq DESC);
CREATE INDEX IF NOT EXISTS idx_orders_tstatus  ON orders (tenant_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_checkout ON orders (checkout_id);

-- Snapshot nama & harga saat dipesan (tidak berubah walau menu diedit/dihapus)
CREATE TABLE IF NOT EXISTS order_items (
  id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id     TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  menu_item_id BIGINT REFERENCES menu_items(id) ON DELETE SET NULL,
  name         TEXT NOT NULL,
  price        BIGINT NOT NULL CHECK (price >= 0),
  qty          INTEGER NOT NULL CHECK (qty > 0)
);
CREATE INDEX IF NOT EXISTS idx_items_order ON order_items (order_id);
CREATE INDEX IF NOT EXISTS idx_items_menu  ON order_items (menu_item_id);

-- Laporan penjualan harian per kantin (hanya pesanan berhasil, tanggal WIB). Tidak dipakai API, untuk analisis/BI.
CREATE OR REPLACE VIEW v_penjualan_harian AS
SELECT o.tenant_id,
       t.name AS tenant_name,
       (to_timestamp(o.created_at / 1000.0) AT TIME ZONE 'Asia/Jakarta')::date AS tanggal,
       count(*)        AS jumlah_pesanan,
       sum(o.subtotal) AS subtotal,
       sum(o.discount) AS diskon,
       sum(o.total)    AS pendapatan
FROM orders o JOIN tenants t ON t.id = o.tenant_id
WHERE o.status = 'berhasil'
GROUP BY o.tenant_id, t.name, 3;

COMMENT ON TABLE checkouts IS 'Satu kali checkout pelanggan; dipecah menjadi satu pesanan per kantin.';
COMMENT ON TABLE orders IS 'Pesanan per kantin. Dipantau & diproses oleh admin tenant terkait.';
COMMENT ON TABLE order_items IS 'Snapshot nama/harga; menu_item_id jadi NULL bila menu dihapus.';
COMMENT ON COLUMN checkouts.public_token IS 'Rahasia pelanggan (tanpa akun) untuk melihat riwayat.';
