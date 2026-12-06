-- ====================================================================================
-- SETUP DATASET (PART 0)
-- ====================================================================================
-- KantinNinGuys | PostgreSQL 16 | Periode data: 2026-10-02 s/d 2026-12-05
-- Isi: 9 kantin, 36 menu, 54 checkout, 61 pesanan (51 berhasil, 4 menunggu, 6 ditolak), 121 rincian item.

BEGIN;
DROP TABLE IF EXISTS order_items, orders, checkouts, tenant_payment, menu_items, sessions, admins, tenants CASCADE;

-- ====================================================================================
-- SETUP DATASET (PART 1)
-- ====================================================================================

-- MASTER: kantin
CREATE TABLE tenants (
  id    SERIAL PRIMARY KEY,
  kode  VARCHAR(20) NOT NULL UNIQUE,
  name  VARCHAR(50) NOT NULL
);

-- Akun admin (satu per kantin) dan sesi login
CREATE TABLE admins (
  id            SERIAL PRIMARY KEY,
  email         VARCHAR(100) NOT NULL UNIQUE,
  tenant_id     INTEGER NOT NULL REFERENCES tenants(id),
  password_hash VARCHAR(150) NOT NULL,
  created_at    TIMESTAMP NOT NULL DEFAULT (now() AT TIME ZONE 'Asia/Jakarta')
);

CREATE TABLE sessions (
  token_hash CHAR(64) PRIMARY KEY,
  admin_id   INTEGER NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
  expires_at TIMESTAMP NOT NULL
);

-- MASTER: menu per kantin
CREATE TABLE menu_items (
  id          SERIAL PRIMARY KEY,
  tenant_id   INTEGER NOT NULL REFERENCES tenants(id),
  name        VARCHAR(60) NOT NULL,
  category    VARCHAR(20) NOT NULL CHECK (category IN ('makanan-berat','camilan','minuman')),
  price       INTEGER NOT NULL CHECK (price > 0),
  image       VARCHAR(100),
  description VARCHAR(300),
  created_at  TIMESTAMP NOT NULL DEFAULT (now() AT TIME ZONE 'Asia/Jakarta'),
  updated_at  TIMESTAMP NOT NULL DEFAULT (now() AT TIME ZONE 'Asia/Jakarta')
);
CREATE INDEX idx_menu_tenant ON menu_items (tenant_id);

-- Rekening transfer tiap kantin
CREATE TABLE tenant_payment (
  tenant_id  INTEGER PRIMARY KEY REFERENCES tenants(id),
  bank       VARCHAR(30) NOT NULL,
  number     VARCHAR(25) NOT NULL,
  holder     VARCHAR(50) NOT NULL
);

-- TRANSAKSI: satu kali checkout pelanggan (bisa berisi beberapa kantin)
CREATE TABLE checkouts (
  id             SERIAL PRIMARY KEY,
  kode           VARCHAR(20) NOT NULL UNIQUE,
  public_token   VARCHAR(64) NOT NULL UNIQUE,
  buyer_name     VARCHAR(100) NOT NULL,
  buyer_phone    VARCHAR(20) NOT NULL,
  payment_method VARCHAR(10) NOT NULL CHECK (payment_method IN ('Cash','Transfer')),
  note           VARCHAR(200),
  total          INTEGER NOT NULL,
  created_at     TIMESTAMP NOT NULL DEFAULT (now() AT TIME ZONE 'Asia/Jakarta')
);

-- TRANSAKSI: satu pesanan per kantin (hasil pemecahan checkout)
CREATE TABLE orders (
  id                SERIAL PRIMARY KEY,
  kode              VARCHAR(20) NOT NULL UNIQUE,
  checkout_id       INTEGER NOT NULL REFERENCES checkouts(id),
  tenant_id         INTEGER NOT NULL REFERENCES tenants(id),
  status            VARCHAR(10) NOT NULL DEFAULT 'menunggu' CHECK (status IN ('menunggu','berhasil','ditolak')),
  subtotal          INTEGER NOT NULL,
  discount          INTEGER NOT NULL DEFAULT 0,
  total             INTEGER NOT NULL,
  proof_file        VARCHAR(60),
  created_at        TIMESTAMP NOT NULL DEFAULT (now() AT TIME ZONE 'Asia/Jakarta'),
  status_updated_at TIMESTAMP
);
CREATE INDEX idx_orders_tenant   ON orders (tenant_id, created_at DESC);
CREATE INDEX idx_orders_checkout ON orders (checkout_id);

-- TRANSAKSI: rincian item. Nama & harga disalin saat dipesan (tidak berubah walau menu diedit/dihapus)
CREATE TABLE order_items (
  id           SERIAL PRIMARY KEY,
  order_id     INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  menu_item_id INTEGER REFERENCES menu_items(id) ON DELETE SET NULL,
  name         VARCHAR(60) NOT NULL,
  price        INTEGER NOT NULL,
  qty          INTEGER NOT NULL CHECK (qty > 0),
  category     VARCHAR(20) CHECK (category IN ('makanan-berat','camilan','minuman'))
);
CREATE INDEX idx_items_order ON order_items (order_id);

-- ====================================================================================
-- SETUP DATASET (PART 2)
-- ====================================================================================

INSERT INTO tenants (id, kode, name) VALUES
  (1, 'feb', 'Kantin FEB'),
  (2, 'pacil', 'Kantin Pacil'),
  (3, 'fkg', 'Kantin FKG'),
  (4, 'fisip', 'Kantin FISIP'),
  (5, 'fib', 'Kantin FIB'),
  (6, 'fkm', 'Kantin FKM'),
  (7, 'psi', 'Kantin Psikologi'),
  (8, 'farmasi', 'Kantin Farmasi'),
  (9, 'hukum', 'Kantin Hukum');

INSERT INTO menu_items (id, tenant_id, name, category, price, image, description, created_at, updated_at) VALUES
  (1, 1, 'Nasi Ayam Geprek Sambal Ijo', 'makanan-berat', 18000, '/img/menu/01-nasi-ayam-geprek-sambal-ijo.jpg', 'Nasi Ayam Geprek Sambal Ijo - menu andalan kantin.', '2026-09-30 08:20:00', '2026-09-30 08:20:00'),
  (2, 1, 'Roti Bakar Coklat Keju', 'camilan', 12000, '/img/menu/02-roti-bakar-coklat-keju.jpg', 'Roti Bakar Coklat Keju - menu andalan kantin.', '2026-09-30 08:20:00', '2026-11-15 09:05:00'),
  (3, 1, 'Kentang Goreng Crispy', 'camilan', 11000, '/img/menu/03-kentang-goreng-crispy.jpg', 'Kentang Goreng Crispy - menu andalan kantin.', '2026-09-30 08:20:00', '2026-09-30 08:20:00'),
  (4, 1, 'Es Teh Lemon', 'minuman', 8000, '/img/menu/04-es-teh-lemon.jpg', 'Es Teh Lemon - menu andalan kantin.', '2026-09-30 08:20:00', '2026-09-30 08:20:00'),
  (5, 2, 'Ramen Chashu Spicy Pacil', 'makanan-berat', 25000, '/img/menu/05-ramen-chashu-spicy-pacil.jpg', 'Ramen Chashu Spicy Pacil - menu andalan kantin.', '2026-09-30 08:20:00', '2026-09-30 08:20:00'),
  (6, 2, 'Takoyaki Original', 'camilan', 13000, '/img/menu/06-takoyaki-original.jpg', 'Takoyaki Original - menu andalan kantin.', '2026-09-30 08:20:00', '2026-09-30 08:20:00'),
  (7, 2, 'Dimsum Mentai', 'camilan', 15000, '/img/menu/07-dimsum-mentai.jpg', 'Dimsum Mentai - menu andalan kantin.', '2026-09-30 08:20:00', '2026-09-30 08:20:00'),
  (8, 2, 'Thai Tea Boba', 'minuman', 12000, '/img/menu/08-thai-tea-boba.jpg', 'Thai Tea Boba - menu andalan kantin.', '2026-09-30 08:20:00', '2026-11-15 09:05:00'),
  (9, 3, 'Soto Ayam Lamongan FKG', 'makanan-berat', 16000, '/img/menu/09-soto-ayam-lamongan-fkg.jpg', 'Soto Ayam Lamongan FKG - menu andalan kantin.', '2026-09-30 08:20:00', '2026-09-30 08:20:00'),
  (10, 3, 'Pisang Goreng Madu', 'camilan', 9000, '/img/menu/10-pisang-goreng-madu.jpg', 'Pisang Goreng Madu - menu andalan kantin.', '2026-09-30 08:20:00', '2026-09-30 08:20:00'),
  (11, 3, 'Risol Mayo', 'camilan', 8000, '/img/menu/11-risol-mayo.jpg', 'Risol Mayo - menu andalan kantin.', '2026-09-30 08:20:00', '2026-09-30 08:20:00'),
  (12, 3, 'Es Jeruk Peras', 'minuman', 7000, '/img/menu/12-es-jeruk-peras.jpg', 'Es Jeruk Peras - menu andalan kantin.', '2026-09-30 08:20:00', '2026-09-30 08:20:00'),
  (13, 4, 'Kebab Beef Cheese FISIP', 'camilan', 15000, '/img/menu/13-kebab-beef-cheese-fisip.jpg', 'Kebab Beef Cheese FISIP - menu andalan kantin.', '2026-09-30 08:20:00', '2026-09-30 08:20:00'),
  (14, 4, 'Nasi Goreng Spesial FISIP', 'makanan-berat', 17000, '/img/menu/14-nasi-goreng-spesial-fisip.jpg', 'Nasi Goreng Spesial FISIP - menu andalan kantin.', '2026-09-30 08:20:00', '2026-09-30 08:20:00'),
  (15, 4, 'Cireng Isi Ayam', 'camilan', 9000, '/img/menu/15-cireng-isi-ayam.jpg', 'Cireng Isi Ayam - menu andalan kantin.', '2026-09-30 08:20:00', '2026-09-30 08:20:00'),
  (16, 4, 'Kopi Susu Gula Aren', 'minuman', 13000, '/img/menu/16-kopi-susu-gula-aren.jpg', 'Kopi Susu Gula Aren - menu andalan kantin.', '2026-09-30 08:20:00', '2026-09-30 08:20:00'),
  (17, 5, 'Matcha Latte Ice FIB', 'minuman', 12000, '/img/menu/17-matcha-latte-ice-fib.jpg', 'Matcha Latte Ice FIB - menu andalan kantin.', '2026-09-30 08:20:00', '2026-09-30 08:20:00'),
  (18, 5, 'Chicken Katsu Curry FIB', 'makanan-berat', 22000, '/img/menu/18-chicken-katsu-curry-fib.jpg', 'Chicken Katsu Curry FIB - menu andalan kantin.', '2026-09-30 08:20:00', '2026-11-15 09:05:00'),
  (19, 5, 'Onigiri Tuna Mayo', 'camilan', 10000, '/img/menu/19-onigiri-tuna-mayo.jpg', 'Onigiri Tuna Mayo - menu andalan kantin.', '2026-09-30 08:20:00', '2026-09-30 08:20:00'),
  (20, 5, 'Dorayaki Coklat', 'camilan', 8000, '/img/menu/20-dorayaki-coklat.jpg', 'Dorayaki Coklat - menu andalan kantin.', '2026-09-30 08:20:00', '2026-09-30 08:20:00'),
  (21, 6, 'Salad Buah Healthy FKM', 'camilan', 14000, '/img/menu/21-salad-buah-healthy-fkm.jpg', 'Salad Buah Healthy FKM - menu andalan kantin.', '2026-09-30 08:20:00', '2026-09-30 08:20:00'),
  (22, 6, 'Gado-Gado Lontong FKM', 'makanan-berat', 15000, '/img/menu/22-gado-gado-lontong-fkm.jpg', 'Gado-Gado Lontong FKM - menu andalan kantin.', '2026-09-30 08:20:00', '2026-09-30 08:20:00'),
  (23, 6, 'Smoothie Mangga', 'minuman', 12000, '/img/menu/23-smoothie-mangga.jpg', 'Smoothie Mangga - menu andalan kantin.', '2026-09-30 08:20:00', '2026-09-30 08:20:00'),
  (24, 6, 'Tahu Crispy', 'camilan', 8000, '/img/menu/24-tahu-crispy.jpg', 'Tahu Crispy - menu andalan kantin.', '2026-09-30 08:20:00', '2026-09-30 08:20:00'),
  (25, 7, 'Mie Ayam Pangsit Psikologi', 'makanan-berat', 16000, '/img/menu/25-mie-ayam-pangsit-psikologi.jpg', 'Mie Ayam Pangsit Psikologi - menu andalan kantin.', '2026-09-30 08:20:00', '2026-09-30 08:20:00'),
  (26, 7, 'Siomay Bandung', 'camilan', 12000, '/img/menu/26-siomay-bandung.jpg', 'Siomay Bandung - menu andalan kantin.', '2026-09-30 08:20:00', '2026-09-30 08:20:00'),
  (27, 7, 'Churros Cokelat', 'camilan', 11000, '/img/menu/27-churros-cokelat.jpg', 'Churros Cokelat - menu andalan kantin.', '2026-09-30 08:20:00', '2026-11-15 09:05:00'),
  (28, 7, 'Cold Brew Latte', 'minuman', 14000, '/img/menu/28-cold-brew-latte.jpg', 'Cold Brew Latte - menu andalan kantin.', '2026-09-30 08:20:00', '2026-09-30 08:20:00'),
  (29, 8, 'Nasi Ayam Bakar Farmasi', 'makanan-berat', 19000, '/img/menu/29-nasi-ayam-bakar-farmasi.jpg', 'Nasi Ayam Bakar Farmasi - menu andalan kantin.', '2026-09-30 08:20:00', '2026-09-30 08:20:00'),
  (30, 8, 'Bolu Kukus Pandan', 'camilan', 7000, '/img/menu/30-bolu-kukus-pandan.jpg', 'Bolu Kukus Pandan - menu andalan kantin.', '2026-09-30 08:20:00', '2026-09-30 08:20:00'),
  (31, 8, 'Sosis Bakar Jumbo', 'camilan', 9000, '/img/menu/31-sosis-bakar-jumbo.jpg', 'Sosis Bakar Jumbo - menu andalan kantin.', '2026-09-30 08:20:00', '2026-09-30 08:20:00'),
  (32, 8, 'Jus Alpukat', 'minuman', 12000, '/img/menu/32-jus-alpukat.jpg', 'Jus Alpukat - menu andalan kantin.', '2026-09-30 08:20:00', '2026-09-30 08:20:00'),
  (33, 9, 'Nasi Rendang Hukum', 'makanan-berat', 24000, '/img/menu/33-nasi-rendang-hukum.jpg', 'Nasi Rendang Hukum - menu andalan kantin.', '2026-09-30 08:20:00', '2026-11-15 09:05:00'),
  (34, 9, 'Martabak Mini', 'camilan', 11000, '/img/menu/34-martabak-mini.jpg', 'Martabak Mini - menu andalan kantin.', '2026-09-30 08:20:00', '2026-09-30 08:20:00'),
  (35, 9, 'Pempek Kapal Selam', 'camilan', 14000, '/img/menu/35-pempek-kapal-selam.jpg', 'Pempek Kapal Selam - menu andalan kantin.', '2026-09-30 08:20:00', '2026-09-30 08:20:00'),
  (36, 9, 'Es Kopi Susu Hukum', 'minuman', 11000, '/img/menu/36-es-kopi-susu-hukum.jpg', 'Es Kopi Susu Hukum - menu andalan kantin.', '2026-09-30 08:20:00', '2026-09-30 08:20:00');

INSERT INTO checkouts (id, kode, public_token, buyer_name, buyer_phone, payment_method, note, total, created_at) VALUES
  (1, 'CO-261002-6851', '41e8cd6069c9321500712fcd5f78c9b2328a320c', 'Nadia Lestari', '08873941491', 'Cash', NULL, 36000, '2026-10-02 14:11:18'),
  (2, 'CO-261005-1381', '37e3bb02b06c52615eb19afe9d162b48086d2f6b', 'Dinda Siahaan', '+628882827124', 'Transfer', NULL, 11000, '2026-10-05 13:22:06'),
  (3, 'CO-261006-1341', 'bdfada4f41a183f728333ddae8c7f34bcfaac126', 'Bella Pratama', '088852636763', 'Transfer', 'Sambal dipisah', 28000, '2026-10-06 12:17:27'),
  (4, 'CO-261006-8523', '8801f3aa37f90dde31c9d824790c6c97f58e58e7', 'Nabila Saputra', '08871320278', 'Transfer', NULL, 24000, '2026-10-06 14:19:52'),
  (5, 'CO-261007-2852', '5bf1a9f69d90d589adf55f6292d338fb3a627bd9', 'Tiara Siregar', '085711149299', 'Cash', NULL, 118000, '2026-10-07 12:33:58'),
  (6, 'CO-261008-8249', '24e12d2b86fd7a4c8076f2fd95500a1e87dcce7e', 'Hendra Panjaitan', '08538057511', 'Transfer', 'Sambal dipisah', 30000, '2026-10-08 07:30:23'),
  (7, 'CO-261008-1449', '8be4c53430a91da2a5c51fb357feae038957d3d4', 'Vina Siahaan', '08534231359', 'Transfer', 'Tidak pedas ya', 11000, '2026-10-08 14:07:51'),
  (8, 'CO-261013-2628', 'bb759a296a8e98dfc90e99c6cff71a77c90ad793', 'Rafi Sinaga', '08568011376', 'Transfer', 'Es dipisah', 67000, '2026-10-13 07:44:42'),
  (9, 'CO-261013-7383', 'cba06f5e75d64abb4ed457e9a6b13a27b490607f', 'Putra Rizky', '08525357228', 'Transfer', NULL, 48000, '2026-10-13 11:07:06'),
  (10, 'CO-261013-3070', '00257e7befe566541be1bfea6956508d35efe40b', 'Syahrul Simanjuntak', '088707530808', 'Transfer', NULL, 28000, '2026-10-13 14:02:36'),
  (11, 'CO-261014-5791', '2079454ff0123f1e62dc84602b0d20ac9e30044b', 'Bella Nasution', '088862550330', 'Transfer', NULL, 8000, '2026-10-14 11:54:10'),
  (12, 'CO-261026-3283', 'c5df80f667b877416a49f575d36e8e49177ccac9', 'Joko Ginting', '08825515467', 'Transfer', NULL, 9000, '2026-10-26 11:12:11'),
  (13, 'CO-261027-1835', '9a948eca407a8340ce757f607bf911d9dc16b913', 'Rafi Sinaga', '08568011376', 'Cash', NULL, 52000, '2026-10-27 12:47:38'),
  (14, 'CO-261028-9892', '18049dd84b77d75ac2f965cb2b8af1d10c13d399', 'Nabila Saputra', '6283187976470', 'Transfer', 'Tidak pedas ya', 33000, '2026-10-28 10:03:16'),
  (15, 'CO-261028-7623', 'ce2d9879c6ea34e2220aecc44b8b05657ee4d35d', 'Hendra Tarigan', '088541553605', 'Transfer', NULL, 11000, '2026-10-28 14:10:16'),
  (16, 'CO-261029-5686', 'e4fae1d6205221861381b2a49b696afb920b0155', 'Hendra Tarigan', '088541553605', 'Cash', NULL, 57000, '2026-10-29 11:27:38'),
  (17, 'CO-261029-4892', 'c24ee720a7c8c13e26f522d728cdfc580498be40', 'Wahyu Nugroho', '6288281337559', 'Transfer', NULL, 46000, '2026-10-29 13:25:51'),
  (18, 'CO-261029-9931', 'f57622654402f2c58bef849660c19a9db9ff042a', 'Tiara Harahap', '085348124487', 'Cash', 'Tanpa sayur', 96000, '2026-10-29 15:08:27'),
  (19, 'CO-261031-8542', '68ae37681eceb224bfe51ac381310bd710babae6', 'Reza Purba', '082142130530', 'Cash', 'Ambil di meja depan', 68000, '2026-10-31 07:47:23'),
  (20, 'CO-261103-3757', 'df9058dfa9b0ff31a25ff73199af7fb550b5aab6', 'Galih Wibowo', '08827723136', 'Transfer', NULL, 7000, '2026-11-03 14:32:59'),
  (21, 'CO-261104-2645', '33c84117e5e2868da6c7c1f0d572648b11f23244', 'Budi Damanik', '08881105987', 'Transfer', 'Sambal dipisah', 78000, '2026-11-04 11:13:34'),
  (22, 'CO-261105-7063', 'f43f9e1f9d483380297bef12c74ce85d4813c9a6', 'Muhammad Panjaitan', '081243395580', 'Cash', NULL, 40000, '2026-11-05 08:10:08'),
  (23, 'CO-261107-4179', 'd36622a19ca2ef2fe59ff90ac5741effa04823a1', 'Eko Hasibuan', '085753599287', 'Cash', NULL, 24000, '2026-11-07 07:14:17'),
  (24, 'CO-261110-7611', '57191a06ac27d9f2e656026100925e5f8ba711ff', 'Eko Sinaga', '085739693610', 'Cash', NULL, 12000, '2026-11-10 09:13:23'),
  (25, 'CO-261110-8013', '2bf49aa555ae9ad345aaac322d737f4cfee37587', 'Putra Rizky', '08525357228', 'Cash', NULL, 33000, '2026-11-10 14:45:37'),
  (26, 'CO-261110-3161', '40dfbdc9a9f8f7bc8dbd118b2bf6dd13a15125c0', 'Indah Nugroho', '085656695450', 'Transfer', NULL, 24000, '2026-11-10 14:51:32'),
  (27, 'CO-261111-2853', 'ee7fb88a248eb80e3e1aa6b3c8ee7c7fa488ee75', 'Qonita Saputra', '08872911534', 'Transfer', NULL, 39000, '2026-11-11 12:23:11'),
  (28, 'CO-261112-5211', 'f082d4800d1a29d03376bd5aab1f17a78bf6aa37', 'Zahra Saputra', '08537812679', 'Transfer', NULL, 14000, '2026-11-12 11:28:22'),
  (29, 'CO-261116-7550', '46b1caace258edd333143d09cef97e47312bf67d', 'Fajar Ginting', '628874159390', 'Cash', 'Tolong cepat ya, ada kelas jam 10', 28000, '2026-11-16 08:21:26'),
  (30, 'CO-261118-2374', 'd28308cf5536e572ff46a4f46dd1e08c3f2fbc38', 'Budi Wulandari', '08828510496', 'Cash', 'Tolong cepat ya, ada kelas jam 10', 64000, '2026-11-18 12:49:01'),
  (31, 'CO-261120-2210', '9688fe41ad4a7f7e4a66c906c0f1efbc77783e34', 'Citra Sinaga', '08561891722', 'Cash', 'Tolong cepat ya, ada kelas jam 10', 28000, '2026-11-20 11:34:34'),
  (32, 'CO-261121-7951', '116e9c2581775608cfdd1b50c99d5cca637d842a', 'Olivia Manurung', '088917602670', 'Cash', 'Es dipisah', 12000, '2026-11-21 11:28:34'),
  (33, 'CO-261121-9115', '04a5f39d885a8d739873c6e3fb64bb6d83bcac5b', 'Farhan Harahap', '08573737896', 'Cash', 'Tanpa sayur', 32000, '2026-11-21 16:08:32'),
  (34, 'CO-261124-6023', 'c594817b56762e5beaf543535e22e16384962f8f', 'Eko Hasibuan', '085753599287', 'Cash', 'Tanpa sayur', 16000, '2026-11-24 12:37:44'),
  (35, 'CO-261126-5548', '9c8adcfc79af28b3a171ecf76abd72fae8b1b0b8', 'Salsa Pratama', '088222845100', 'Transfer', 'Es dipisah', 14000, '2026-11-26 07:08:21'),
  (36, 'CO-261127-1044', '614b2b49f37052472d36384c79b8c9175f121f36', 'Aulia Simanjuntak', '6281356310984', 'Transfer', 'Tanpa bawang', 37000, '2026-11-27 07:27:16'),
  (37, 'CO-261127-9770', '637e504ff9de5b62b50863de8569c27052884734', 'Rina Batubara', '08877296015', 'Cash', NULL, 8000, '2026-11-27 12:31:57'),
  (38, 'CO-261129-7662', '7daa714395ff7e7c793c24b8ff161a7bc97811fc', 'Olivia Hutapea', '08895331130', 'Cash', NULL, 55000, '2026-11-29 12:13:19'),
  (39, 'CO-261201-8328', '19fae23f582395f61690b4ea4bd08bfb1068c2ab', 'Qonita Saputra', '08872911534', 'Transfer', NULL, 69000, '2026-12-01 11:24:49'),
  (40, 'CO-261201-6612', '342af603a8b62fd590d8c7f39d030cf1e3fd9b68', 'Budi Wulandari', '08828510496', 'Cash', NULL, 85000, '2026-12-01 11:42:20'),
  (41, 'CO-261201-6056', 'f33876f8b5492417db1f719b9a6f94aeeca635c2', 'Citra Sinaga', '08561891722', 'Transfer', NULL, 95000, '2026-12-01 11:42:47'),
  (42, 'CO-261201-6590', '40f14813068f0405d1250ec649f039dde93bebc5', 'Olivia Susilo', '083147787526', 'Cash', NULL, 22000, '2026-12-01 12:12:15'),
  (43, 'CO-261201-3083', '96f714ed234af5ec15b1154a891103da0bf7a049', 'Dinda Daulay', '088820412533', 'Cash', NULL, 51000, '2026-12-01 12:29:39'),
  (44, 'CO-261202-3174', '7c22c7bfa318f819b64307813b6c5166ae3c44ac', 'Putra Lubis', '081217254330', 'Transfer', NULL, 71000, '2026-12-02 13:47:34'),
  (45, 'CO-261203-1405', 'ea3767e254f2b50d97b99da8c931cf6d5e06d92b', 'Reza Siahaan', '628312229420', 'Transfer', 'Extra saus', 7000, '2026-12-03 10:30:13'),
  (46, 'CO-261203-7072', '67894fddc153150a3f5c6a268a04eb1a1168b45a', 'Eko Sinaga', '08853020981', 'Cash', 'Extra saus', 28000, '2026-12-03 12:11:06'),
  (47, 'CO-261203-7042', '8a1ec4ad70ff9bfc02ee52e30a3f27480e64e68a', 'Budi Wulandari', '08828510496', 'Transfer', NULL, 40000, '2026-12-03 12:24:34'),
  (48, 'CO-261203-2180', 'f52be002c3042e5815d86f28d1d18a0e09e6abcd', 'Nadia Lestari', '08873941491', 'Transfer', 'Es dipisah', 37000, '2026-12-03 12:53:40'),
  (49, 'CO-261203-1952', 'b2030337e3e6c7bcbd0105dd462b7cf0fb26daa5', 'Hendra Tarigan', '088541553605', 'Transfer', NULL, 70000, '2026-12-03 13:51:11'),
  (50, 'CO-261204-5884', 'b92a9090d1417a847180a4e2456aab52005f90ac', 'Wahyu Lestari', '08887689355', 'Transfer', 'Es dipisah', 30000, '2026-12-04 08:40:45'),
  (51, 'CO-261204-7367', '5de28b2fb6567cc1757aeed61c49c20a333476a5', 'Aulia Batubara', '08822222714', 'Transfer', 'Sambal dipisah', 45000, '2026-12-04 11:32:24'),
  (52, 'CO-261204-6440', '5f7cd0e0cd883620b232231d7c4a35554f028f56', 'Putra Rizky', '+628525357228', 'Cash', NULL, 31000, '2026-12-04 12:22:25'),
  (53, 'CO-261205-5236', '07ecf04eb8001ed97ad561e8da3f98a32ce4a181', 'Galih Damanik', '081270561392', 'Cash', 'Tidak pedas ya', 45000, '2026-12-05 11:23:56'),
  (54, 'CO-261205-5905', 'cc836c116d92e8367c80d01ae7d66b8b33848a71', 'Aulia Sihombing', '08137544177', 'Transfer', 'Tanpa sayur', 44000, '2026-12-05 11:54:01');

INSERT INTO orders (id, kode, checkout_id, tenant_id, status, subtotal, discount, total, proof_file, created_at, status_updated_at) VALUES
  (1, 'KNG-261002-5890', 1, 7, 'berhasil', 36000, 0, 36000, NULL, '2026-10-02 14:11:18', '2026-10-02 14:44:43'),
  (2, 'KNG-261005-6030', 2, 1, 'berhasil', 11000, 0, 11000, NULL, '2026-10-05 13:22:06', '2026-10-05 13:50:45'),
  (3, 'KNG-261006-8845', 3, 4, 'berhasil', 28000, 0, 28000, NULL, '2026-10-06 12:17:27', '2026-10-06 12:47:33'),
  (4, 'KNG-261006-3212', 4, 3, 'berhasil', 24000, 0, 24000, NULL, '2026-10-06 14:19:52', '2026-10-06 14:57:47'),
  (5, 'KNG-261007-7824', 5, 8, 'berhasil', 78000, 5000, 73000, NULL, '2026-10-07 12:33:58', '2026-10-07 13:01:56'),
  (6, 'KNG-261007-6633', 5, 9, 'ditolak', 45000, 0, 45000, NULL, '2026-10-07 12:33:58', '2026-10-07 12:43:13'),
  (7, 'KNG-261008-1152', 6, 7, 'berhasil', 30000, 0, 30000, NULL, '2026-10-08 07:30:23', '2026-10-08 08:01:31'),
  (8, 'KNG-261008-3968', 7, 1, 'berhasil', 11000, 0, 11000, NULL, '2026-10-08 14:07:51', '2026-10-08 14:14:30'),
  (9, 'KNG-261013-2671', 8, 4, 'berhasil', 72000, 5000, 67000, NULL, '2026-10-13 07:44:42', '2026-10-13 08:27:52'),
  (10, 'KNG-261013-1069', 9, 2, 'berhasil', 53000, 5000, 48000, NULL, '2026-10-13 11:07:06', '2026-10-13 11:41:45'),
  (11, 'KNG-261013-4208', 10, 6, 'menunggu', 28000, 0, 28000, NULL, '2026-10-13 14:02:36', NULL),
  (12, 'KNG-261014-5707', 11, 6, 'berhasil', 8000, 0, 8000, NULL, '2026-10-14 11:54:10', '2026-10-14 12:30:51'),
  (13, 'KNG-261026-1193', 12, 8, 'berhasil', 9000, 0, 9000, NULL, '2026-10-26 11:12:11', '2026-10-26 11:23:55'),
  (14, 'KNG-261027-1165', 13, 1, 'berhasil', 57000, 5000, 52000, NULL, '2026-10-27 12:47:38', '2026-10-27 12:54:36'),
  (15, 'KNG-261028-2774', 14, 1, 'berhasil', 33000, 0, 33000, NULL, '2026-10-28 10:03:16', '2026-10-28 10:23:48'),
  (16, 'KNG-261028-7809', 15, 9, 'berhasil', 11000, 0, 11000, NULL, '2026-10-28 14:10:16', '2026-10-28 14:50:30'),
  (17, 'KNG-261029-7611', 16, 4, 'ditolak', 62000, 5000, 57000, NULL, '2026-10-29 11:27:38', '2026-10-29 11:52:29'),
  (18, 'KNG-261029-1198', 17, 2, 'berhasil', 51000, 5000, 46000, NULL, '2026-10-29 13:25:51', '2026-10-29 13:37:26'),
  (19, 'KNG-261029-1547', 18, 4, 'berhasil', 71000, 5000, 66000, NULL, '2026-10-29 15:08:27', '2026-10-29 15:21:11'),
  (20, 'KNG-261029-5164', 18, 2, 'berhasil', 30000, 0, 30000, NULL, '2026-10-29 15:08:27', '2026-10-29 15:41:51'),
  (21, 'KNG-261031-6596', 19, 2, 'berhasil', 73000, 5000, 68000, NULL, '2026-10-31 07:47:23', '2026-10-31 07:54:19'),
  (22, 'KNG-261103-5093', 20, 8, 'ditolak', 7000, 0, 7000, NULL, '2026-11-03 14:32:59', '2026-11-03 14:39:00'),
  (23, 'KNG-261104-8143', 21, 5, 'ditolak', 83000, 5000, 78000, NULL, '2026-11-04 11:13:34', '2026-11-04 11:38:51'),
  (24, 'KNG-261105-7025', 22, 8, 'berhasil', 40000, 0, 40000, NULL, '2026-11-05 08:10:08', '2026-11-05 08:23:39'),
  (25, 'KNG-261107-7382', 23, 7, 'berhasil', 24000, 0, 24000, NULL, '2026-11-07 07:14:17', '2026-11-07 07:31:57'),
  (26, 'KNG-261110-8362', 24, 7, 'berhasil', 12000, 0, 12000, NULL, '2026-11-10 09:13:23', '2026-11-10 09:50:39'),
  (27, 'KNG-261110-4124', 25, 5, 'berhasil', 33000, 0, 33000, NULL, '2026-11-10 14:45:37', '2026-11-10 15:06:07'),
  (28, 'KNG-261110-7461', 26, 7, 'berhasil', 24000, 0, 24000, NULL, '2026-11-10 14:51:32', '2026-11-10 15:28:05'),
  (29, 'KNG-261111-9994', 27, 2, 'berhasil', 39000, 0, 39000, NULL, '2026-11-11 12:23:11', '2026-11-11 12:54:29'),
  (30, 'KNG-261112-9444', 28, 6, 'berhasil', 14000, 0, 14000, NULL, '2026-11-12 11:28:22', '2026-11-12 12:10:15'),
  (31, 'KNG-261116-3524', 29, 4, 'berhasil', 28000, 0, 28000, NULL, '2026-11-16 08:21:26', '2026-11-16 08:25:59'),
  (32, 'KNG-261118-8281', 30, 7, 'berhasil', 69000, 5000, 64000, NULL, '2026-11-18 12:49:01', '2026-11-18 13:01:05'),
  (33, 'KNG-261120-3454', 31, 7, 'berhasil', 28000, 0, 28000, NULL, '2026-11-20 11:34:34', '2026-11-20 11:49:38'),
  (34, 'KNG-261121-7518', 32, 1, 'berhasil', 12000, 0, 12000, NULL, '2026-11-21 11:28:34', '2026-11-21 11:36:49'),
  (35, 'KNG-261121-1698', 33, 5, 'berhasil', 32000, 0, 32000, NULL, '2026-11-21 16:08:32', '2026-11-21 16:35:56'),
  (36, 'KNG-261124-2784', 34, 7, 'berhasil', 16000, 0, 16000, NULL, '2026-11-24 12:37:44', '2026-11-24 13:18:31'),
  (37, 'KNG-261126-2406', 35, 7, 'berhasil', 14000, 0, 14000, NULL, '2026-11-26 07:08:21', '2026-11-26 07:13:01'),
  (38, 'KNG-261127-8026', 36, 2, 'berhasil', 37000, 0, 37000, NULL, '2026-11-27 07:27:16', '2026-11-27 08:08:29'),
  (39, 'KNG-261127-2253', 37, 5, 'berhasil', 8000, 0, 8000, NULL, '2026-11-27 12:31:57', '2026-11-27 13:06:34'),
  (40, 'KNG-261129-8411', 38, 3, 'berhasil', 32000, 0, 32000, NULL, '2026-11-29 12:13:19', '2026-11-29 12:52:34'),
  (41, 'KNG-261129-3942', 38, 7, 'menunggu', 23000, 0, 23000, NULL, '2026-11-29 12:13:19', NULL),
  (42, 'KNG-261201-1740', 39, 6, 'berhasil', 74000, 5000, 69000, NULL, '2026-12-01 11:24:49', '2026-12-01 11:57:46'),
  (43, 'KNG-261201-5752', 40, 4, 'berhasil', 90000, 5000, 85000, NULL, '2026-12-01 11:42:20', '2026-12-01 12:03:02'),
  (44, 'KNG-261201-4167', 41, 1, 'ditolak', 26000, 0, 26000, NULL, '2026-12-01 11:42:47', '2026-12-01 12:01:40'),
  (45, 'KNG-261201-3094', 41, 2, 'berhasil', 74000, 5000, 69000, NULL, '2026-12-01 11:42:47', '2026-12-01 12:07:44'),
  (46, 'KNG-261201-1875', 42, 5, 'berhasil', 22000, 0, 22000, NULL, '2026-12-01 12:12:15', '2026-12-01 12:56:30'),
  (47, 'KNG-261201-7400', 43, 7, 'berhasil', 56000, 5000, 51000, NULL, '2026-12-01 12:29:39', '2026-12-01 12:37:14'),
  (48, 'KNG-261202-3707', 44, 5, 'berhasil', 64000, 5000, 59000, NULL, '2026-12-02 13:47:34', '2026-12-02 13:50:23'),
  (49, 'KNG-261202-4691', 44, 7, 'berhasil', 12000, 0, 12000, NULL, '2026-12-02 13:47:34', '2026-12-02 14:09:36'),
  (50, 'KNG-261203-3252', 45, 8, 'berhasil', 7000, 0, 7000, NULL, '2026-12-03 10:30:13', '2026-12-03 10:33:40'),
  (51, 'KNG-261203-1014', 46, 7, 'berhasil', 28000, 0, 28000, NULL, '2026-12-03 12:11:06', '2026-12-03 12:44:41'),
  (52, 'KNG-261203-7940', 47, 7, 'berhasil', 40000, 0, 40000, NULL, '2026-12-03 12:24:34', '2026-12-03 12:27:27'),
  (53, 'KNG-261203-8654', 48, 2, 'berhasil', 37000, 0, 37000, NULL, '2026-12-03 12:53:40', '2026-12-03 13:12:29'),
  (54, 'KNG-261203-5126', 49, 3, 'berhasil', 32000, 0, 32000, NULL, '2026-12-03 13:51:11', '2026-12-03 14:27:46'),
  (55, 'KNG-261203-7170', 49, 6, 'berhasil', 38000, 0, 38000, NULL, '2026-12-03 13:51:11', '2026-12-03 14:25:14'),
  (56, 'KNG-261204-6091', 50, 5, 'ditolak', 30000, 0, 30000, NULL, '2026-12-04 08:40:45', '2026-12-04 08:50:42'),
  (57, 'KNG-261204-3514', 51, 1, 'berhasil', 50000, 5000, 45000, NULL, '2026-12-04 11:32:24', '2026-12-04 11:52:27'),
  (58, 'KNG-261204-9647', 52, 7, 'menunggu', 14000, 0, 14000, NULL, '2026-12-04 12:22:25', NULL),
  (59, 'KNG-261204-3631', 52, 4, 'berhasil', 17000, 0, 17000, NULL, '2026-12-04 12:22:25', '2026-12-04 13:04:45'),
  (60, 'KNG-261205-9964', 53, 6, 'menunggu', 50000, 5000, 45000, NULL, '2026-12-05 11:23:56', NULL),
  (61, 'KNG-261205-7444', 54, 7, 'berhasil', 44000, 0, 44000, NULL, '2026-12-05 11:54:01', '2026-12-05 12:25:37');

INSERT INTO order_items (id, order_id, menu_item_id, name, price, qty) VALUES
  (1, 1, 26, 'Siomay Bandung', 12000, 1),
  (2, 1, 28, 'Cold Brew Latte', 14000, 1),
  (3, 1, 27, 'Churros Cokelat', 10000, 1),
  (4, 2, 3, 'Kentang Goreng Crispy', 11000, 1),
  (5, 3, 16, 'Kopi Susu Gula Aren', 13000, 1),
  (6, 3, 13, 'Kebab Beef Cheese FISIP', 15000, 1),
  (7, 4, 11, 'Risol Mayo', 8000, 3),
  (8, 5, 32, 'Jus Alpukat', 12000, 2),
  (9, 5, 30, 'Bolu Kukus Pandan', 7000, 1),
  (10, 5, 31, 'Sosis Bakar Jumbo', 9000, 1),
  (11, 5, 29, 'Nasi Ayam Bakar Farmasi', 19000, 2),
  (12, 6, 36, 'Es Kopi Susu Hukum', 11000, 1),
  (13, 6, 33, 'Nasi Rendang Hukum', 23000, 1),
  (14, 6, 34, 'Martabak Mini', 11000, 1),
  (15, 7, 25, 'Mie Ayam Pangsit Psikologi', 16000, 1),
  (16, 7, 28, 'Cold Brew Latte', 14000, 1),
  (17, 8, 3, 'Kentang Goreng Crispy', 11000, 1),
  (18, 9, 15, 'Cireng Isi Ayam', 9000, 2),
  (19, 9, 13, 'Kebab Beef Cheese FISIP', 15000, 1),
  (20, 9, 16, 'Kopi Susu Gula Aren', 13000, 3),
  (21, 10, 7, 'Dimsum Mentai', 15000, 1),
  (22, 10, 5, 'Ramen Chashu Spicy Pacil', 25000, 1),
  (23, 10, 6, 'Takoyaki Original', 13000, 1),
  (24, 11, 23, 'Smoothie Mangga', 12000, 1),
  (25, 11, 24, 'Tahu Crispy', 8000, 2),
  (26, 12, 24, 'Tahu Crispy', 8000, 1),
  (27, 13, 31, 'Sosis Bakar Jumbo', 9000, 1),
  (28, 14, 4, 'Es Teh Lemon', 8000, 3),
  (29, 14, 3, 'Kentang Goreng Crispy', 11000, 1),
  (30, 14, 2, 'Roti Bakar Coklat Keju', 11000, 2),
  (31, 15, 3, 'Kentang Goreng Crispy', 11000, 2),
  (32, 15, 2, 'Roti Bakar Coklat Keju', 11000, 1),
  (33, 16, 36, 'Es Kopi Susu Hukum', 11000, 1),
  (34, 17, 14, 'Nasi Goreng Spesial FISIP', 17000, 2),
  (35, 17, 16, 'Kopi Susu Gula Aren', 13000, 1),
  (36, 17, 13, 'Kebab Beef Cheese FISIP', 15000, 1),
  (37, 18, 7, 'Dimsum Mentai', 15000, 1),
  (38, 18, 8, 'Thai Tea Boba', 11000, 1),
  (39, 18, 5, 'Ramen Chashu Spicy Pacil', 25000, 1),
  (40, 19, 15, 'Cireng Isi Ayam', 9000, 1),
  (41, 19, 14, 'Nasi Goreng Spesial FISIP', 17000, 1),
  (42, 19, 13, 'Kebab Beef Cheese FISIP', 15000, 3),
  (43, 20, 7, 'Dimsum Mentai', 15000, 2),
  (44, 21, 5, 'Ramen Chashu Spicy Pacil', 25000, 1),
  (45, 21, 6, 'Takoyaki Original', 13000, 2),
  (46, 21, 8, 'Thai Tea Boba', 11000, 2),
  (47, 22, 30, 'Bolu Kukus Pandan', 7000, 1),
  (48, 23, 19, 'Onigiri Tuna Mayo', 10000, 2),
  (49, 23, 18, 'Chicken Katsu Curry FIB', 21000, 3),
  (50, 24, 31, 'Sosis Bakar Jumbo', 9000, 1),
  (51, 24, 32, 'Jus Alpukat', 12000, 2),
  (52, 24, 30, 'Bolu Kukus Pandan', 7000, 1),
  (53, 25, 26, 'Siomay Bandung', 12000, 2),
  (54, 26, 26, 'Siomay Bandung', 12000, 1),
  (55, 27, 17, 'Matcha Latte Ice FIB', 12000, 1),
  (56, 27, 18, 'Chicken Katsu Curry FIB', 21000, 1),
  (57, 28, 26, 'Siomay Bandung', 12000, 2),
  (58, 29, 6, 'Takoyaki Original', 13000, 1),
  (59, 29, 7, 'Dimsum Mentai', 15000, 1),
  (60, 29, 8, 'Thai Tea Boba', 11000, 1),
  (61, 30, 21, 'Salad Buah Healthy FKM', 14000, 1),
  (62, 31, 13, 'Kebab Beef Cheese FISIP', 15000, 1),
  (63, 31, 16, 'Kopi Susu Gula Aren', 13000, 1),
  (64, 32, NULL, 'Cold Brew Latte', 14000, 3),
  (65, 32, 25, 'Mie Ayam Pangsit Psikologi', 16000, 1),
  (66, 32, 27, 'Churros Cokelat', 11000, 1),
  (67, 33, 25, 'Mie Ayam Pangsit Psikologi', 16000, 1),
  (68, 33, 26, 'Siomay Bandung', 12000, 1),
  (69, 34, NULL, 'Roti Bakar Coklat Keju', 12000, 1),
  (70, 35, 18, 'Chicken Katsu Curry FIB', 22000, 1),
  (71, 35, 19, 'Onigiri Tuna Mayo', 10000, 1),
  (72, 36, 25, 'Mie Ayam Pangsit Psikologi', 16000, 1),
  (73, 37, 28, 'Cold Brew Latte', 14000, 1),
  (74, 38, 5, 'Ramen Chashu Spicy Pacil', 25000, 1),
  (75, 38, 8, 'Thai Tea Boba', 12000, 1),
  (76, 39, 20, 'Dorayaki Coklat', 8000, 1),
  (77, 40, 9, 'Soto Ayam Lamongan FKG', 16000, 1),
  (78, 40, 11, 'Risol Mayo', 8000, 2),
  (79, 41, 26, 'Siomay Bandung', 12000, 1),
  (80, 41, 27, 'Churros Cokelat', 11000, 1),
  (81, 42, 24, 'Tahu Crispy', 8000, 2),
  (82, 42, 22, 'Gado-Gado Lontong FKM', 15000, 2),
  (83, 42, 21, 'Salad Buah Healthy FKM', 14000, 2),
  (84, 43, 13, 'Kebab Beef Cheese FISIP', 15000, 2),
  (85, 43, 14, 'Nasi Goreng Spesial FISIP', 17000, 3),
  (86, 43, 15, 'Cireng Isi Ayam', 9000, 1),
  (87, 44, 1, 'Nasi Ayam Geprek Sambal Ijo', 18000, 1),
  (88, 44, 4, 'Es Teh Lemon', 8000, 1),
  (89, 45, 8, 'Thai Tea Boba', 12000, 2),
  (90, 45, 5, 'Ramen Chashu Spicy Pacil', 25000, 2),
  (91, 46, 18, 'Chicken Katsu Curry FIB', 22000, 1),
  (92, 47, 28, 'Cold Brew Latte', 14000, 2),
  (93, 47, 25, 'Mie Ayam Pangsit Psikologi', 16000, 1),
  (94, 47, 26, 'Siomay Bandung', 12000, 1),
  (95, 48, 19, 'Onigiri Tuna Mayo', 10000, 3),
  (96, 48, 17, 'Matcha Latte Ice FIB', 12000, 1),
  (97, 48, 18, 'Chicken Katsu Curry FIB', 22000, 1),
  (98, 49, 26, 'Siomay Bandung', 12000, 1),
  (99, 50, 30, 'Bolu Kukus Pandan', 7000, 1),
  (100, 51, 26, 'Siomay Bandung', 12000, 1),
  (101, 51, 25, 'Mie Ayam Pangsit Psikologi', 16000, 1),
  (102, 52, 25, 'Mie Ayam Pangsit Psikologi', 16000, 1),
  (103, 52, 26, 'Siomay Bandung', 12000, 2),
  (104, 53, 8, 'Thai Tea Boba', 12000, 1),
  (105, 53, 5, 'Ramen Chashu Spicy Pacil', 25000, 1),
  (106, 54, 12, 'Es Jeruk Peras', 7000, 1),
  (107, 54, 10, 'Pisang Goreng Madu', 9000, 1),
  (108, 54, 9, 'Soto Ayam Lamongan FKG', 16000, 1),
  (109, 55, 21, 'Salad Buah Healthy FKM', 14000, 1),
  (110, 55, 23, 'Smoothie Mangga', 12000, 2),
  (111, 56, 18, 'Chicken Katsu Curry FIB', 22000, 1),
  (112, 56, 20, 'Dorayaki Coklat', 8000, 1),
  (113, 57, 4, 'Es Teh Lemon', 8000, 1),
  (114, 57, 2, 'Roti Bakar Coklat Keju', 12000, 2),
  (115, 57, 1, 'Nasi Ayam Geprek Sambal Ijo', 18000, 1),
  (116, 58, 28, 'Cold Brew Latte', 14000, 1),
  (117, 59, 14, 'Nasi Goreng Spesial FISIP', 17000, 1),
  (118, 60, 21, 'Salad Buah Healthy FKM', 14000, 3),
  (119, 60, 24, 'Tahu Crispy', 8000, 1),
  (120, 61, 25, 'Mie Ayam Pangsit Psikologi', 16000, 2),
  (121, 61, 26, 'Siomay Bandung', 12000, 1);

UPDATE order_items oi SET category = m.category FROM menu_items m WHERE oi.menu_item_id = m.id;

-- ====================================================================================
-- SETUP DATASET (PART 3) : samakan counter ID otomatis dengan data di atas
-- ====================================================================================

SELECT setval(pg_get_serial_sequence('tenants', 'id'), (SELECT MAX(id) FROM tenants));
SELECT setval(pg_get_serial_sequence('menu_items', 'id'), (SELECT MAX(id) FROM menu_items));
SELECT setval(pg_get_serial_sequence('checkouts', 'id'), (SELECT MAX(id) FROM checkouts));
SELECT setval(pg_get_serial_sequence('orders', 'id'), (SELECT MAX(id) FROM orders));
SELECT setval(pg_get_serial_sequence('order_items', 'id'), (SELECT MAX(id) FROM order_items));

COMMIT;
