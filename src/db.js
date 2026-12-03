import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { hashPassword, randomPassword } from './auth.js';

const here = path.dirname(fileURLToPath(import.meta.url));

// Kolom BIGINT (int8) dibaca sebagai Number: uang & epoch ms jauh di bawah 2^53.
pg.types.setTypeParser(20, (v) => Number(v));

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
    ssl: ssl ? { rejectUnauthorized: false } : undefined,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000
  });
  pool.on('error', (e) => console.error('[pg] koneksi idle error:', e.message));
  // Kunci advisory: bila beberapa instance start bersamaan, skema dibuat satu per satu
  const c = await pool.connect();
  try {
    await c.query('SELECT pg_advisory_lock(727001)');
    await c.query(fs.readFileSync(path.join(here, 'schema.sql'), 'utf8'));
  } finally {
    try { await c.query('SELECT pg_advisory_unlock(727001)'); } catch {}
    c.release();
  }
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

/**
 * Isi data awal HANYA jika tabel masih kosong:
 * tenant, akun admin tiap tenant (sandi acak), dan menu contoh.
 * Mengembalikan daftar kredensial yang baru dibuat (untuk dicetak sekali).
 */
export async function seed(db) {
  const now = Date.now();
  const created = [];
  for (const [i, [id, name]] of TENANTS.entries())
    await db.run('INSERT INTO tenants (id, name, sort_order) VALUES ($1,$2,$3) ON CONFLICT (id) DO NOTHING', [id, name, i]);

  for (const [id] of TENANTS) {
    if (await db.get('SELECT 1 FROM admins WHERE tenant_id = $1', [id])) continue;
    const email = `admin.${id}@kantinninguys.com`;
    const pw = randomPassword();
    const r = await db.run('INSERT INTO admins (email, tenant_id, password_hash, created_at) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING',
      [email, id, await hashPassword(pw), now]);
    if (r.changes) created.push({ email, password: pw, tenant: id });
  }

  const { n } = await db.get('SELECT COUNT(*) AS n FROM menu_items');
  if (n === 0) {
    for (const [t, name, price, cat, img, desc] of SAMPLE_MENU)
      await db.run('INSERT INTO menu_items (tenant_id, name, price, category, image, description, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$7)',
        [t, name, price, cat, img, desc, now]);
  }
  return created;
}
