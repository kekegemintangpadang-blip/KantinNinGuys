import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { hashPassword } from './auth.js';

const here = path.dirname(fileURLToPath(import.meta.url));

// Hasil COUNT()/SUM() (tipe bigint) dibaca sebagai angka biasa, bukan teks.
pg.types.setTypeParser(20, (v) => Number(v));
// Kolom TIMESTAMP disimpan dalam waktu WIB. Dibaca sebagai epoch ms agar API & front-end tidak berubah.
pg.types.setTypeParser(1114, (v) => Date.parse(v.replace(' ', 'T') + '+07:00'));

/** Waktu sekarang (WIB) untuk dipakai di SQL. */
export const NOW_WIB = "(now() AT TIME ZONE 'Asia/Jakarta')";

export const TENANTS = [
  ['feb', 'Kantin FEB'], ['pacil', 'Kantin Pacil'], ['fkg', 'Kantin FKG'],
  ['fisip', 'Kantin FISIP'], ['fib', 'Kantin FIB'], ['fkm', 'Kantin FKM'],
  ['psi', 'Kantin Psikologi'], ['farmasi', 'Kantin Farmasi'], ['hukum', 'Kantin Hukum']
];

const SAMPLE_MENU = [
  ['feb', 'Nasi Ayam Geprek Sambal Ijo', 18000, 'makanan-berat', 'https://images.unsplash.com/photo-1626082927389-6cd097cdc6ec?auto=format&fit=crop&w=600&q=80', 'Ayam krispi renyah digeprek dengan sambal cabai hijau pedas gurih khas FEB.'],
  ['pacil', 'Ramen Chashu Spicy Pacil', 25000, 'makanan-berat', 'https://images.unsplash.com/photo-1569718212165-3a8278d5f624?auto=format&fit=crop&w=600&q=80', 'Mie ramen kuah kental gurih khas Jepang lengkap dengan telur ajitsuke.'],
  ['fkg', 'Soto Ayam Lamongan FKG', 16000, 'makanan-berat', 'https://images.unsplash.com/photo-1547592166-23ac45744acd?auto=format&fit=crop&w=600&q=80', 'Soto kuah kuning koya gurih melimpah dengan suwiran ayam segar.'],
  ['fisip', 'Kebab Beef Cheese FISIP', 15000, 'camilan', 'https://images.unsplash.com/photo-1561651823-34feb02250e4?auto=format&fit=crop&w=600&q=80', 'Daging sapi olahan pilihan dipadu keju lumer dan saus spesial.'],
  ['fib', 'Matcha Latte Ice FIB', 12000, 'minuman', 'https://images.unsplash.com/photo-1536256263959-770b48d82b0a?auto=format&fit=crop&w=600&q=80', 'Minuman matcha asli khas Jepang dikocok segar dengan susu murni.'],
  ['fkm', 'Salad Buah Healthy FKM', 14000, 'camilan', 'https://images.unsplash.com/photo-1519996529931-28324d5a630e?auto=format&fit=crop&w=600&q=80', 'Potongan buah segar kaya vitamin disiram saus mayo keju creamy manis.']
];

const wrap = (q) => ({
  /** Semua baris. Placeholder gaya Postgres: $1, $2, ... */
  all: async (sql, params = []) => (await q.query(sql, params)).rows,
  /** Satu baris atau null. */
  get: async (sql, params = []) => (await q.query(sql, params)).rows[0] ?? null,
  /** Eksekusi; mengembalikan { changes, rows } (changes = jumlah baris terpengaruh). */
  run: async (sql, params = []) => { const r = await q.query(sql, params); return { changes: r.rowCount, rows: r.rows }; }
});

/** Buka pool koneksi Postgres dan pastikan skema ada. */
export async function openDb({ url, ssl = false, max = 10 } = {}) {
  const pool = new pg.Pool({
    connectionString: url,
    max,
    ssl: ssl ? { rejectUnauthorized: false } : undefined
  });
  await pool.query(fs.readFileSync(path.join(here, 'schema.sql'), 'utf8'));
  return { ...wrap(pool), pool, close: () => pool.end() };
}

/** Jalankan fn dalam transaksi; rollback otomatis bila error. fn menerima objek db khusus transaksi. */
export async function tx(db, fn) {
  const c = await db.pool.connect();
  try {
    await c.query('BEGIN');
    const r = await fn(wrap(c));
    await c.query('COMMIT');
    return r;
  } catch (e) {
    try { await c.query('ROLLBACK'); } catch {}
    throw e;
  } finally { c.release(); }
}

/** Cetak akun admin yang baru dibuat (sekali) dan simpan ke data/AKUN_ADMIN_AWAL.txt. */
export function announceAdmins(created, dataDir) {
  if (!created.length) return;
  fs.mkdirSync(dataDir, { recursive: true });
  const file = path.join(dataDir, 'AKUN_ADMIN_AWAL.txt');
  const text = 'AKUN ADMIN AWAL. Ganti sandi lewat /ganti-sandi.html bila website dipublikasikan, lalu HAPUS file ini.\n\n' +
    created.map(c => `${c.email}\t${c.password}`).join('\n') + '\n';
  fs.writeFileSync(file, text, { mode: 0o600 });
  console.log('\n=== Akun admin dibuat (hanya ditampilkan sekali) ===');
  created.forEach(c => console.log(`${c.email.padEnd(34)} ${c.password}`));
  console.log(`Disalin juga ke: ${file}\n`);
}

/**
 * Isi data awal HANYA jika tabel masih kosong:
 * tenant, akun admin tiap tenant (sandi awal kantin<kode>123), dan menu contoh.
 * Mengembalikan daftar kredensial yang baru dibuat (untuk dicetak sekali).
 */
export async function seed(db) {
  const created = [];
  for (const [kode, name] of TENANTS)
    await db.run('INSERT INTO tenants (kode, name) VALUES ($1,$2) ON CONFLICT (kode) DO NOTHING', [kode, name]);
  const idOf = new Map((await db.all('SELECT id, kode FROM tenants')).map(t => [t.kode, t.id]));

  for (const [kode] of TENANTS) {
    if (await db.get('SELECT 1 FROM admins WHERE tenant_id = $1', [idOf.get(kode)])) continue;
    const email = `admin.${kode}@kantinninguys.com`;
    const pw = `kantin${kode}123`;   // sandi awal: kantin<kode>123 (mis. kantinfeb123)
    const r = await db.run('INSERT INTO admins (email, tenant_id, password_hash) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING',
      [email, idOf.get(kode), await hashPassword(pw)]);
    if (r.changes) created.push({ email, password: pw, tenant: kode });
  }

  const { n } = await db.get('SELECT COUNT(*) AS n FROM menu_items');
  if (n === 0) {
    for (const [t, name, price, cat, img, desc] of SAMPLE_MENU)
      await db.run('INSERT INTO menu_items (tenant_id, name, price, category, image, description) VALUES ($1,$2,$3,$4,$5,$6)',
        [idOf.get(t), name, price, cat, img, desc]);
  }
  return created;
}
