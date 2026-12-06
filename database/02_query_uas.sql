-- ====================================================================================
-- UAS BASIS DATA
-- ====================================================================================
-- Judul Proyek : KantinNinGuys (Sistem Pemesanan Kantin Fakultas)
-- Lab          : Lab 5 | Lab 6
-- Anggota      : (NIM | Nama Lengkap)
--   1. 251401027 | Alia Fitri Azkia (Ketua)
--   2. 251401021 | Ika Safira Nst
--   3. 251401009 | Keke Gemintang Padang 
--   4. 251401147 | Anggun Lizza Anggraini
--   5. 251401150 | Indah Khairani Pasaribu
-- ====================================================================================

-- ------------------------------------------------------------------------------------
-- [QUERY 1] OVERVIEW
-- ------------------------------------------------------------------------------------
-- JUDUL   : Total pendapatan Oktober - Desember 2026
-- MASALAH : Pemilik ingin tahu total pemasukan dari pesanan yang sudah berhasil tanpa menghitung manual

SELECT SUM(total) AS total_pendapatan_rp
FROM orders
WHERE status = 'berhasil'
  AND created_at >= TIMESTAMP '2026-10-01 00:00:00'
  AND created_at <  TIMESTAMP '2027-01-01 00:00:00';

-- HASIL   :
--  total_pendapatan_rp
-- ---------------------
--              1763000
-- (1 row)


-- ------------------------------------------------------------------------------------
-- [QUERY 2] OVERVIEW
-- ------------------------------------------------------------------------------------
-- JUDUL   : Jumlah pesanan per status
-- MASALAH : Pemilik ingin tahu seberapa ramai kantin dan berapa persen pesanan yang berhasil, masih menunggu, atau ditolak

SELECT status,
       COUNT(*) AS jumlah_pesanan,
       ROUND(100.0 * COUNT(*) / SUM(COUNT(*)) OVER (), 1) AS persen
FROM orders
GROUP BY status
ORDER BY jumlah_pesanan DESC;

-- HASIL   :
--   status  | jumlah_pesanan | persen
-- ----------+----------------+--------
--  berhasil |             51 |   83.6
--  ditolak  |              6 |    9.8
--  menunggu |              4 |    6.6
-- (3 rows)


-- ------------------------------------------------------------------------------------
-- [QUERY 3] OVERVIEW
-- ------------------------------------------------------------------------------------
-- JUDUL   : Rata-rata nilai pesanan yang berhasil
-- MASALAH : Pemilik ingin tahu rata-rata nilai satu pesanan kantin yang berhasil (pesanan menunggu dan ditolak tidak dihitung). Satu checkout pelanggan ke beberapa kantin menjadi beberapa pesanan, jadi angka ini rata-rata per pesanan kantin, bukan per checkout

SELECT ROUND(AVG(total)) AS rata_rata_nilai_pesanan_rp
FROM orders
WHERE status = 'berhasil';

-- HASIL   :
--  rata_rata_nilai_pesanan_rp
-- ----------------------------
--                       34569
-- (1 row)


-- ------------------------------------------------------------------------------------
-- [QUERY 4] TREND
-- ------------------------------------------------------------------------------------
-- JUDUL   : Pendapatan dan jumlah pesanan berhasil per bulan
-- MASALAH : Pemilik ingin tahu apakah pendapatan naik atau turun dari bulan ke bulan

SELECT TO_CHAR(created_at, 'YYYY-MM') AS bulan,
       COUNT(*)    AS pesanan_berhasil,
       SUM(total)  AS pendapatan_rp
FROM orders
WHERE status = 'berhasil'
GROUP BY 1
ORDER BY 1;

-- HASIL   :
--   bulan  | pesanan_berhasil | pendapatan_rp
-- ---------+------------------+---------------
--  2026-10 |               18 |        651000
--  2026-11 |               17 |        457000
--  2026-12 |               16 |        655000
-- (3 rows)


-- ------------------------------------------------------------------------------------
-- [QUERY 5] CATEGORY
-- ------------------------------------------------------------------------------------
-- JUDUL   : Kategori menu paling banyak dipesan
-- MASALAH : Pengelola ingin tahu kategori menu (camilan, makanan berat, minuman) yang paling diminati pelanggan (semua pesanan yang masuk) agar stok bisa disesuaikan. Kategori memakai snapshot yang disimpan di order_items saat pesanan dibuat, jadi hasilnya tidak berubah bila menu dihapus; item tanpa snapshot (menu sudah dihapus sebelum snapshot ada) dikelompokkan sendiri sebagai menu-dihapus

SELECT COALESCE(oi.category, 'menu-dihapus') AS kategori_menu,
       SUM(oi.qty) AS total_porsi
FROM order_items oi
GROUP BY COALESCE(oi.category, 'menu-dihapus')
ORDER BY total_porsi DESC;

-- HASIL   :
--  kategori_menu | total_porsi
-- ---------------+-------------
--  camilan       |          84
--  makanan-berat |          40
--  minuman       |          37
--  menu-dihapus  |           4
-- (4 rows)


-- ------------------------------------------------------------------------------------
-- [QUERY 6] PERFORMANCE
-- ------------------------------------------------------------------------------------
-- JUDUL   : 5 kantin dengan pendapatan tertinggi
-- MASALAH : Pengelola ingin tahu kantin fakultas yang paling laris untuk dijadikan contoh atau diberi dukungan promosi

SELECT t.name AS kantin,
       COUNT(*)     AS pesanan_berhasil,
       SUM(o.total) AS pendapatan_rp
FROM orders o
JOIN tenants t ON t.id = o.tenant_id
WHERE o.status = 'berhasil'
GROUP BY t.name
ORDER BY pendapatan_rp DESC
LIMIT 5;

-- HASIL   :
--       kantin      | pesanan_berhasil | pendapatan_rp
-- ------------------+------------------+---------------
--  Kantin Psikologi |               14 |        423000
--  Kantin Pacil     |                8 |        374000
--  Kantin FISIP     |                6 |        291000
--  Kantin FEB       |                6 |        164000
--  Kantin FIB       |                5 |        154000
-- (5 rows)


-- ------------------------------------------------------------------------------------
-- [QUERY 7] STATUS OPERASIONAL
-- ------------------------------------------------------------------------------------
-- JUDUL   : Pesanan berstatus menunggu yang perlu segera diproses
-- MASALAH : Admin ingin tahu pesanan yang belum diproses (masih menunggu), dari yang paling lama, agar segera dikonfirmasi atau ditolak

SELECT o.kode AS kode_pesanan,
       t.name AS kantin,
       c.buyer_name AS pembeli,
       c.payment_method AS metode_bayar,
       TO_CHAR(o.created_at, 'YYYY-MM-DD HH24:MI') AS waktu_pesan,
       o.total AS total_rp
FROM orders o
JOIN tenants t   ON t.id = o.tenant_id
JOIN checkouts c ON c.id = o.checkout_id
WHERE o.status = 'menunggu'
ORDER BY o.created_at
LIMIT 10;

-- HASIL   :
--   kode_pesanan   |      kantin      |       pembeli       | metode_bayar |   waktu_pesan    | total_rp
-- -----------------+------------------+---------------------+--------------+------------------+----------
--  KNG-261013-4208 | Kantin FKM       | Syahrul Simanjuntak | Transfer     | 2026-10-13 14:02 |    28000
--  KNG-261129-3942 | Kantin Psikologi | Olivia Hutapea      | Cash         | 2026-11-29 12:13 |    23000
--  KNG-261204-9647 | Kantin Psikologi | Putra Rizky         | Cash         | 2026-12-04 12:22 |    14000
--  KNG-261205-9964 | Kantin FKM       | Galih Damanik       | Cash         | 2026-12-05 11:23 |    45000
-- (4 rows)


-- ------------------------------------------------------------------------------------
-- [QUERY 8] CATEGORY
-- ------------------------------------------------------------------------------------
-- JUDUL   : Jumlah pesanan berdasarkan metode pembayaran (Transfer vs Cash)
-- MASALAH : Pengelola ingin tahu apakah pesanan kantin lebih banyak dibayar Transfer atau Cash untuk menyiapkan kebutuhan verifikasi pembayaran (yang dihitung adalah pesanan per kantin, bukan jumlah checkout)

SELECT c.payment_method AS metode_bayar,
       COUNT(*) AS jumlah_pesanan,
       ROUND(100.0 * COUNT(*) / SUM(COUNT(*)) OVER (), 1) AS persen
FROM orders o
JOIN checkouts c ON c.id = o.checkout_id
GROUP BY c.payment_method
ORDER BY jumlah_pesanan DESC;

-- HASIL   :
--  metode_bayar | jumlah_pesanan | persen
-- --------------+----------------+--------
--  Transfer     |             33 |   54.1
--  Cash         |             28 |   45.9
-- (2 rows)


-- ------------------------------------------------------------------------------------
-- [QUERY 9] PERFORMANCE
-- ------------------------------------------------------------------------------------
-- JUDUL   : 10 menu paling laris
-- MASALAH : Pengelola ingin tahu menu terlaris (dari pesanan berhasil) untuk menentukan menu andalan dan stok bahan

SELECT oi.name AS menu,
       t.name  AS kantin,
       SUM(oi.qty)            AS porsi_terjual,
       SUM(oi.qty * oi.price) AS omzet_rp
FROM order_items oi
JOIN orders o  ON o.id = oi.order_id
JOIN tenants t ON t.id = o.tenant_id
WHERE o.status = 'berhasil'
GROUP BY oi.name, t.name
ORDER BY porsi_terjual DESC, omzet_rp DESC, menu
LIMIT 10;

-- HASIL   :
--             menu            |      kantin      | porsi_terjual | omzet_rp
-- ----------------------------+------------------+---------------+----------
--  Siomay Bandung             | Kantin Psikologi |            13 |   156000
--  Mie Ayam Pangsit Psikologi | Kantin Psikologi |             9 |   144000
--  Kebab Beef Cheese FISIP    | Kantin FISIP     |             8 |   120000
--  Cold Brew Latte            | Kantin Psikologi |             8 |   112000
--  Thai Tea Boba              | Kantin Pacil     |             8 |    92000
--  Ramen Chashu Spicy Pacil   | Kantin Pacil     |             7 |   175000
--  Roti Bakar Coklat Keju     | Kantin FEB       |             6 |    69000
--  Nasi Goreng Spesial FISIP  | Kantin FISIP     |             5 |    85000
--  Dimsum Mentai              | Kantin Pacil     |             5 |    75000
--  Kopi Susu Gula Aren        | Kantin FISIP     |             5 |    65000
-- (10 rows)


-- ------------------------------------------------------------------------------------
-- [QUERY 10] PERFORMANCE
-- ------------------------------------------------------------------------------------
-- JUDUL   : Kantin dengan pesanan ditolak terbanyak
-- MASALAH : Pengelola ingin tahu kantin yang sering menolak pesanan (misalnya bukti transfer tidak valid) agar bisa diberi pendampingan

SELECT t.name AS kantin,
       COUNT(*) AS total_pesanan,
       COUNT(*) FILTER (WHERE o.status = 'ditolak') AS ditolak,
       ROUND(100.0 * COUNT(*) FILTER (WHERE o.status = 'ditolak') / COUNT(*), 1) AS persen_ditolak
FROM orders o
JOIN tenants t ON t.id = o.tenant_id
GROUP BY t.name
HAVING COUNT(*) FILTER (WHERE o.status = 'ditolak') > 0
ORDER BY ditolak DESC, persen_ditolak DESC, kantin
LIMIT 10;

-- HASIL   :
--      kantin     | total_pesanan | ditolak | persen_ditolak
-- ----------------+---------------+---------+----------------
--  Kantin FIB     |             7 |       2 |           28.6
--  Kantin Hukum   |             2 |       1 |           50.0
--  Kantin Farmasi |             5 |       1 |           20.0
--  Kantin FEB     |             7 |       1 |           14.3
--  Kantin FISIP   |             7 |       1 |           14.3
-- (5 rows)


-- ------------------------------------------------------------------------------------
-- [QUERY 11] TREND
-- ------------------------------------------------------------------------------------
-- JUDUL   : Jam pemesanan tersibuk (WIB)
-- MASALAH : Pengelola ingin tahu jam-jam sibuk pelanggan memesan agar staf kantin siap di jam tersebut

SELECT EXTRACT(HOUR FROM o.created_at)::int AS jam_wib,
       COUNT(*) AS jumlah_pesanan
FROM orders o
GROUP BY 1
ORDER BY jumlah_pesanan DESC, jam_wib
LIMIT 10;

-- HASIL   :
--  jam_wib | jumlah_pesanan
-- ---------+----------------
--       12 |             17
--       11 |             15
--       14 |              8
--        7 |              6
--       13 |              6
--        8 |              3
--       10 |              2
--       15 |              2
--        9 |              1
--       16 |              1
-- (10 rows)
