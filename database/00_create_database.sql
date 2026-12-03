-- Jalankan SEKALI sebagai superuser Postgres (mis. `sudo -u postgres psql -f database/00_create_database.sql`).
-- GANTI sandi di bawah sebelum dipakai di produksi.
CREATE ROLE kantin WITH LOGIN PASSWORD 'ganti-sandi-ini';
CREATE DATABASE kantin OWNER kantin ENCODING 'UTF8';
-- Database terpisah untuk `npm test` (isinya dihapus setiap tes dijalankan!)
CREATE DATABASE kantin_test OWNER kantin ENCODING 'UTF8';
