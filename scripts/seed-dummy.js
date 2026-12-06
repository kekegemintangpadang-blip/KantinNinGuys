// Mengisi database KantinNinGuys dengan dataset UAS (database/01_dataset_uas.sql) tanpa perlu psql.
// Pemakaian: npm run seed-dummy
// PERHATIAN: semua tabel dihapus & dibuat ulang, lalu akun admin dibuat lagi dengan sandi awal kantin<kode>123.
import fs from 'node:fs';
import path from 'node:path';
import { makeConfig } from '../src/config.js';
import { openDb, seed, announceAdmins } from '../src/db.js';

const cfg = makeConfig();
const file = path.join(cfg.root, 'database', '01_dataset_uas.sql');
const db = await openDb({ url: cfg.databaseUrl, ssl: cfg.databaseSsl });
try {
  await db.pool.query(fs.readFileSync(file, 'utf8'));          // file ini memuat BEGIN ... COMMIT
  announceAdmins(await seed(db), cfg.dataDir);                 // akun admin (tabel admins dibuat ulang kosong oleh dataset)
  const [t] = await db.all(`SELECT (SELECT count(*) FROM tenants)     AS tenants,
                                   (SELECT count(*) FROM menu_items)  AS menu,
                                   (SELECT count(*) FROM checkouts)   AS checkouts,
                                   (SELECT count(*) FROM orders)      AS orders,
                                   (SELECT count(*) FROM order_items) AS order_items`);
  console.log('Dataset terisi. Jumlah baris:', t);
} catch (e) {
  console.error('Gagal mengisi dataset:', e.message);
  process.exitCode = 1;
} finally {
  await db.close();
}
