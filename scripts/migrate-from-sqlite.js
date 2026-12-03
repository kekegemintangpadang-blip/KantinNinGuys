// Pindahkan data dari database SQLite lama (data/kantin.db) ke PostgreSQL.
// Pemakaian:
//   DATABASE_URL=postgres://... node scripts/migrate-from-sqlite.js ./data/kantin.db [--force]
// - Hash sandi admin ikut dipindah (format scrypt sama), jadi sandi admin tetap berlaku.
// - Sesi login & penghitung percobaan login tidak dipindah (data sementara).
// - Menolak berjalan bila Postgres sudah berisi pesanan, kecuali pakai --force.
// - Tabel tenants/admins/menu_items/... di Postgres DIKOSONGKAN dulu (data awal dari seed ditimpa).
import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { makeConfig } from '../src/config.js';
import { openDb, tx } from '../src/db.js';

const args = process.argv.slice(2);
const file = args.find(a => !a.startsWith('--'));
const force = args.includes('--force');
if (!file || !fs.existsSync(file)) { console.error('Pemakaian: node scripts/migrate-from-sqlite.js <path/kantin.db> [--force]'); process.exit(1); }

const lite = new DatabaseSync(file, { readOnly: true });
const cfg = makeConfig();
const db = await openDb({ url: cfg.databaseUrl, ssl: cfg.databaseSsl });

try {
  const { n } = await db.get('SELECT (SELECT COUNT(*) FROM orders) + (SELECT COUNT(*) FROM checkouts) AS n');
  if (n > 0 && !force) { console.error(`Postgres sudah berisi ${n} data pesanan/checkout. Batalkan, atau pakai --force untuk menimpa.`); process.exit(1); }

  const all = (t, order = 'rowid') => lite.prepare(`SELECT *, rowid AS _rowid FROM ${t} ORDER BY ${order}`).all();
  const counts = {};

  await tx(db, async (t) => {
    await t.run('TRUNCATE order_items, orders, checkouts, tenant_payment, menu_items, sessions, login_attempts, admins, tenants RESTART IDENTITY CASCADE');

    for (const r of all('tenants')) await t.run('INSERT INTO tenants (id, name, sort_order) VALUES ($1,$2,$3)', [r.id, r.name, r.sort_order]);
    counts.tenants = all('tenants').length;

    const admins = all('admins', 'id');
    for (const r of admins) await t.run('INSERT INTO admins (id, email, tenant_id, password_hash, created_at, last_login_at) OVERRIDING SYSTEM VALUE VALUES ($1,$2,$3,$4,$5,$6)',
      [r.id, String(r.email).toLowerCase(), r.tenant_id, r.password_hash, r.created_at, r.last_login_at]);
    counts.admins = admins.length;

    const menu = all('menu_items', 'id');
    for (const r of menu) await t.run('INSERT INTO menu_items (id, tenant_id, name, category, price, image, description, created_at, updated_at) OVERRIDING SYSTEM VALUE VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)',
      [r.id, r.tenant_id, r.name, r.category, r.price, r.image, r.description, r.created_at, r.updated_at]);
    counts.menu_items = menu.length;

    const pay = all('tenant_payment');
    for (const r of pay) await t.run('INSERT INTO tenant_payment (tenant_id, bank, number, holder, updated_at) VALUES ($1,$2,$3,$4,$5)', [r.tenant_id, r.bank, r.number, r.holder, r.updated_at]);
    counts.tenant_payment = pay.length;

    const co = all('checkouts', 'created_at, rowid');
    for (const r of co) await t.run('INSERT INTO checkouts (id, public_token, buyer_name, buyer_phone, payment_method, note, total, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
      [r.id, r.public_token, r.buyer_name, r.buyer_phone, r.payment_method, r.note, r.total, r.created_at]);
    counts.checkouts = co.length;

    const orders = all('orders', 'rowid');
    for (const r of orders) await t.run('INSERT INTO orders (id, seq, checkout_id, tenant_id, status, subtotal, discount, total, proof_file, created_at, status_updated_at) OVERRIDING SYSTEM VALUE VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
      [r.id, r._rowid, r.checkout_id, r.tenant_id, r.status, r.subtotal, r.discount, r.total, r.proof_file, r.created_at, r.status_updated_at]);
    counts.orders = orders.length;

    const items = all('order_items', 'id');
    for (const r of items) await t.run('INSERT INTO order_items (id, order_id, menu_item_id, name, price, qty) OVERRIDING SYSTEM VALUE VALUES ($1,$2,$3,$4,$5,$6)',
      [r.id, r.order_id, r.menu_item_id, r.name, r.price, r.qty]);
    counts.order_items = items.length;

    // Sinkronkan penghitung identity agar INSERT berikutnya tidak bentrok
    for (const [tbl, col] of [['admins', 'id'], ['menu_items', 'id'], ['orders', 'seq'], ['order_items', 'id']])
      await t.run(`SELECT setval(pg_get_serial_sequence('${tbl}', '${col}'), GREATEST(COALESCE((SELECT MAX(${col}) FROM ${tbl}), 0), 1), (SELECT COUNT(*) > 0 FROM ${tbl}))`);
  });

  console.log('Migrasi selesai:');
  for (const [k, v] of Object.entries(counts)) console.log(`  ${k.padEnd(16)} ${v} baris`);
  console.log('\nCatatan: folder uploads/ dan private/proofs/ di DATA_DIR tetap dipakai apa adanya (salin bila server pindah).');
} finally { await db.close(); lite.close(); }
