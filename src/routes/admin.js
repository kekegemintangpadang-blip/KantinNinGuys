import fs from 'node:fs';
import path from 'node:path';
import { HttpError, json, cookieHeader, sendFile } from '../http.js';
import { hashPassword, verifyPassword, newToken, sha256 } from '../auth.js';
import { clean, decodeImageDataUrl, writeImage, removeFile, intIn } from '../util.js';
import { NOW_WIB } from '../db.js';
import { loadOrders, menuRow, MENU_SELECT } from '../orders.js';

export const COOKIE = 'kng_sid';
const CATEGORIES = ['makanan-berat', 'camilan', 'minuman'];
const STATUSES = ['menunggu', 'berhasil', 'ditolak'];

/** Bungkus handler: wajib login admin. */
const guard = (fn) => (ctx) => {
  if (!ctx.admin) throw new HttpError(401, 'Sesi admin tidak ada atau sudah berakhir. Silakan login.');
  return fn(ctx);
};

function saveMenuImage(config, dataUrl) {
  const img = decodeImageDataUrl(dataUrl, 1024 * 1024, 'Foto menu');   // front-end sudah memperkecil foto
  return '/uploads/menu/' + writeImage(config.menuDir, img);
}
const localMenuFile = (image) => (String(image).startsWith('/uploads/menu/') ? path.basename(image) : null);

function readMenuFields(body) {
  const name = clean(body.name, 60);
  if (!name) throw new HttpError(400, 'Nama menu wajib diisi.');
  if (!CATEGORIES.includes(body.category)) throw new HttpError(400, 'Kategori tidak valid.');
  const price = intIn(body.price, 100, 10_000_000, 'Harga');
  return { name, category: body.category, price, description: clean(body.desc, 300) };
}

/** id menu dari URL: bila bukan angka, anggap tidak ditemukan (bukan error 500). */
const findMenu = (db, rawId, tenantId) =>
  /^\d{1,9}$/.test(String(rawId)) ? db.get('SELECT * FROM menu_items WHERE id = $1 AND tenant_id = $2', [Number(rawId), tenantId]) : null;

export function registerAdmin(router) {
  router.post('/api/admin/login', async (ctx) => {
    const { res, db, config, ip } = ctx;
    const body = await ctx.body(8 * 1024);
    const email = String(body.email || '').trim().toLowerCase().slice(0, 100);
    const password = String(body.password || '').slice(0, 200);
    // Batasi percobaan login (per IP dan per email) agar sandi tidak bisa ditebak berulang-ulang
    ctx.rate(`login-ip:${ip}`, 30, 5 * 60 * 1000);
    ctx.rate(`login-em:${email}`, 10, 5 * 60 * 1000);

    const admin = await db.get('SELECT a.*, t.kode AS tenant_kode FROM admins a JOIN tenants t ON t.id = a.tenant_id WHERE a.email = $1', [email]);
    const ok = await verifyPassword(password, admin && admin.password_hash);   // selalu menghitung hash
    if (!admin || !ok) throw new HttpError(401, 'Email atau kata sandi salah.');

    await db.run(`DELETE FROM sessions WHERE expires_at < ${NOW_WIB}`);
    const token = newToken();
    await db.run(`INSERT INTO sessions (token_hash, admin_id, expires_at) VALUES ($1,$2,${NOW_WIB} + $3 * INTERVAL '1 second')`,
      [sha256(token), admin.id, config.sessionMs / 1000]);
    json(res, 200, { ok: true, email: admin.email, tenant: admin.tenant_kode },
      { 'Set-Cookie': cookieHeader(COOKIE, token, { maxAgeMs: config.sessionMs, secure: ctx.secure }) });
  });

  router.post('/api/admin/logout', async ({ res, db, config, sessionToken, secure }) => {
    if (sessionToken) await db.run('DELETE FROM sessions WHERE token_hash = $1', [sha256(sessionToken)]);
    json(res, 200, { ok: true }, { 'Set-Cookie': cookieHeader(COOKIE, '', { maxAgeMs: 0, secure }) });
  });

  router.get('/api/admin/me', async ({ res, admin, db }) => {
    if (!admin) return json(res, 401, { message: 'Belum login.' });
    const t = await db.get('SELECT name FROM tenants WHERE id = $1', [admin.tenant_id]);
    json(res, 200, { email: admin.email, tenant: admin.tenant_kode, tenantName: t && t.name });
  });

  router.post('/api/admin/password', guard(async (ctx) => {
    const { res, db, admin, sessionToken } = ctx;
    ctx.rate(`pw:${admin.id}`, 10, 10 * 60 * 1000);
    const body = await ctx.body(8 * 1024);
    const cur = String(body.current || ''), next = String(body.next || '');
    const row = await db.get('SELECT password_hash FROM admins WHERE id = $1', [admin.id]);
    if (!(await verifyPassword(cur, row.password_hash))) throw new HttpError(403, 'Sandi saat ini salah.');
    if (next.length < 10 || next.length > 200) throw new HttpError(400, 'Sandi baru minimal 10 karakter.');
    if (!/[a-z]/.test(next) || !/[A-Z]/.test(next) || !/\d/.test(next)) throw new HttpError(400, 'Sandi baru harus mengandung huruf besar, huruf kecil, dan angka.');
    if (next === cur) throw new HttpError(400, 'Sandi baru tidak boleh sama dengan sandi lama.');
    await db.run('UPDATE admins SET password_hash = $1 WHERE id = $2', [await hashPassword(next), admin.id]);
    await db.run('DELETE FROM sessions WHERE admin_id = $1 AND token_hash != $2', [admin.id, sha256(sessionToken)]);  // keluarkan perangkat lain
    json(res, 200, { ok: true });
  }));

  /* ---------- pesanan (hanya milik tenant admin) ---------- */
  router.get('/api/admin/orders', guard(async ({ res, db, admin, query }) => {
    const status = query.get('status');
    const where = STATUSES.includes(status) ? 'o.tenant_id = $1 AND o.status = $2' : 'o.tenant_id = $1';
    const params = STATUSES.includes(status) ? [admin.tenant_id, status] : [admin.tenant_id];
    json(res, 200, await loadOrders(db, where, params, { admin: true, limit: 500 }));
  }));

  router.patch('/api/admin/orders/:id/status', guard(async (ctx) => {
    const { res, db, admin, params } = ctx;
    const body = await ctx.body(4 * 1024);
    if (!STATUSES.includes(body.status)) throw new HttpError(400, 'Status tidak valid.');
    const r = await db.run(`UPDATE orders SET status = $1, status_updated_at = ${NOW_WIB} WHERE kode = $2 AND tenant_id = $3`,
      [body.status, params.id, admin.tenant_id]);
    if (!r.changes) throw new HttpError(404, 'Pesanan ini bukan milik kantinmu atau tidak ditemukan.');
    json(res, 200, (await loadOrders(db, 'o.kode = $1', [params.id], { admin: true }))[0]);
  }));

  router.get('/api/admin/orders/:id/proof', guard(async ({ res, db, admin, params, config }) => {
    const r = await db.get('SELECT proof_file FROM orders WHERE kode = $1 AND tenant_id = $2', [params.id, admin.tenant_id]);
    if (!r || !r.proof_file) throw new HttpError(404, 'Bukti transfer tidak ditemukan.');
    if (!sendFile(res, config.proofDir, r.proof_file, { cache: 'private, max-age=300' })) throw new HttpError(404, 'File tidak ditemukan.');
  }));

  /* ---------- statistik (dashboard analitik) ---------- */
  // Menjalankan 11 query yang SAMA PERSIS dengan database/02_query_uas.sql (UAS Basis Data); hasilnya tampil di analitik.html.
  // Angka agregat seluruh kantin; hanya untuk admin yang sudah login. Waktu dikonversi ke WIB.
  const STATS_SQL = {
    q1: `SELECT COALESCE(SUM(total), 0) AS total_pendapatan_rp FROM orders
         WHERE status = 'berhasil' AND created_at >= TIMESTAMP '2026-10-01 00:00:00' AND created_at < TIMESTAMP '2027-01-01 00:00:00'`,
    q2: `SELECT status, COUNT(*) AS jumlah_pesanan, ROUND(100.0 * COUNT(*) / SUM(COUNT(*)) OVER (), 1) AS persen
         FROM orders GROUP BY status ORDER BY jumlah_pesanan DESC`,
    q3: `SELECT COALESCE(ROUND(AVG(total)), 0) AS rata_rata_nilai_pesanan_rp FROM orders WHERE status = 'berhasil'`,
    q4: `SELECT TO_CHAR(created_at, 'YYYY-MM') AS bulan, COUNT(*) AS pesanan_berhasil, SUM(total) AS pendapatan_rp
         FROM orders WHERE status = 'berhasil' GROUP BY 1 ORDER BY 1`,
    q5: `SELECT COALESCE(oi.category, 'menu-dihapus') AS kategori_menu, SUM(oi.qty) AS total_porsi
         FROM order_items oi GROUP BY COALESCE(oi.category, 'menu-dihapus') ORDER BY total_porsi DESC`,
    q6: `SELECT t.name AS kantin, COUNT(*) AS pesanan_berhasil, SUM(o.total) AS pendapatan_rp
         FROM orders o JOIN tenants t ON t.id = o.tenant_id WHERE o.status = 'berhasil'
         GROUP BY t.name ORDER BY pendapatan_rp DESC LIMIT 5`,
    q7: `SELECT o.kode AS kode_pesanan, t.name AS kantin, c.buyer_name AS pembeli, c.payment_method AS metode_bayar,
                TO_CHAR(o.created_at, 'YYYY-MM-DD HH24:MI') AS waktu_pesan, o.total AS total_rp
         FROM orders o JOIN tenants t ON t.id = o.tenant_id JOIN checkouts c ON c.id = o.checkout_id
         WHERE o.status = 'menunggu' ORDER BY o.created_at LIMIT 10`,
    q8: `SELECT c.payment_method AS metode_bayar, COUNT(*) AS jumlah_pesanan, ROUND(100.0 * COUNT(*) / SUM(COUNT(*)) OVER (), 1) AS persen
         FROM orders o JOIN checkouts c ON c.id = o.checkout_id GROUP BY c.payment_method ORDER BY jumlah_pesanan DESC`,
    q9: `SELECT oi.name AS menu, t.name AS kantin, SUM(oi.qty) AS porsi_terjual, SUM(oi.qty * oi.price) AS omzet_rp
         FROM order_items oi JOIN orders o ON o.id = oi.order_id JOIN tenants t ON t.id = o.tenant_id
         WHERE o.status = 'berhasil' GROUP BY oi.name, t.name ORDER BY porsi_terjual DESC, omzet_rp DESC, menu LIMIT 10`,
    q10: `SELECT t.name AS kantin, COUNT(*) AS total_pesanan, COUNT(*) FILTER (WHERE o.status = 'ditolak') AS ditolak,
                 ROUND(100.0 * COUNT(*) FILTER (WHERE o.status = 'ditolak') / COUNT(*), 1) AS persen_ditolak
          FROM orders o JOIN tenants t ON t.id = o.tenant_id GROUP BY t.name
          HAVING COUNT(*) FILTER (WHERE o.status = 'ditolak') > 0 ORDER BY ditolak DESC, persen_ditolak DESC, kantin LIMIT 10`,
    q11: `SELECT EXTRACT(HOUR FROM o.created_at)::int AS jam_wib, COUNT(*) AS jumlah_pesanan
          FROM orders o GROUP BY 1 ORDER BY jumlah_pesanan DESC, jam_wib LIMIT 10`
  };
  router.get('/api/admin/stats', guard(async ({ res, db }) => {
    const out = {};
    for (const [k, sql] of Object.entries(STATS_SQL)) out[k] = await db.all(sql);
    const [r] = await db.all('SELECT MIN(created_at) AS awal, MAX(created_at) AS akhir, COUNT(*) AS total FROM orders');
    out.info = r;
    json(res, 200, out);
  }));

  /* ---------- menu ---------- */
  router.get('/api/admin/menu', guard(async ({ res, db, admin }) =>
    json(res, 200, (await db.all(`${MENU_SELECT} WHERE m.tenant_id = $1 ORDER BY m.id DESC`, [admin.tenant_id])).map(menuRow))));

  router.post('/api/admin/menu', guard(async (ctx) => {
    const { res, db, admin, config } = ctx;
    const body = await ctx.body(2 * 1024 * 1024);
    const f = readMenuFields(body);
    if (!body.img) throw new HttpError(400, 'Foto menu wajib diunggah.');
    const image = saveMenuImage(config, body.img);
    try {
      const { rows: [row] } = await db.run(`INSERT INTO menu_items (tenant_id, name, category, price, image, description)
        VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
        [admin.tenant_id, f.name, f.category, f.price, image, f.description]);
      json(res, 201, menuRow(await db.get(`${MENU_SELECT} WHERE m.id = $1`, [row.id])));
    } catch (e) { removeFile(config.menuDir, localMenuFile(image)); throw e; }
  }));

  router.put('/api/admin/menu/:id', guard(async (ctx) => {
    const { res, db, admin, config, params } = ctx;
    const body = await ctx.body(2 * 1024 * 1024);
    const old = await findMenu(db, params.id, admin.tenant_id);
    if (!old) throw new HttpError(404, 'Menu tidak ditemukan.');
    const f = readMenuFields(body);
    const newImage = body.img && String(body.img).startsWith('data:') ? saveMenuImage(config, body.img) : null;
    try {
      await db.run(`UPDATE menu_items SET name=$1, category=$2, price=$3, image=$4, description=$5, updated_at=${NOW_WIB} WHERE id=$6 AND tenant_id=$7`,
        [f.name, f.category, f.price, newImage || old.image, f.description, old.id, admin.tenant_id]);
    } catch (e) { if (newImage) removeFile(config.menuDir, localMenuFile(newImage)); throw e; }
    if (newImage) removeFile(config.menuDir, localMenuFile(old.image));
    json(res, 200, menuRow(await db.get(`${MENU_SELECT} WHERE m.id = $1`, [old.id])));
  }));

  router.delete('/api/admin/menu/:id', guard(async ({ res, db, admin, config, params }) => {
    const old = await findMenu(db, params.id, admin.tenant_id);
    if (!old) throw new HttpError(404, 'Menu tidak ditemukan.');
    await db.run('DELETE FROM menu_items WHERE id = $1 AND tenant_id = $2', [old.id, admin.tenant_id]);  // riwayat pesanan tetap utuh (snapshot)
    removeFile(config.menuDir, localMenuFile(old.image));
    json(res, 200, { ok: true });
  }));

  /* ---------- rekening transfer ---------- */
  router.get('/api/admin/payment', guard(async ({ res, db, admin }) => {
    const p = await db.get('SELECT bank, number, holder FROM tenant_payment WHERE tenant_id = $1', [admin.tenant_id]);
    json(res, 200, p || { bank: '', number: '', holder: '' });
  }));

  router.put('/api/admin/payment', guard(async (ctx) => {
    const { res, db, admin } = ctx;
    const body = await ctx.body(4 * 1024);
    const bank = clean(body.bank, 30), holder = clean(body.holder, 50);
    const number = String(body.number || '').replace(/\s+/g, '');
    if (!bank || !holder) throw new HttpError(400, 'Nama bank dan nama pemilik rekening wajib diisi.');
    if (!/^[0-9]{5,25}$/.test(number)) throw new HttpError(400, 'Nomor rekening harus berupa angka (5-25 digit).');
    await db.run('INSERT INTO tenant_payment (tenant_id, bank, number, holder) VALUES ($1,$2,$3,$4) ON CONFLICT (tenant_id) DO UPDATE SET bank=EXCLUDED.bank, number=EXCLUDED.number, holder=EXCLUDED.holder',
      [admin.tenant_id, bank, number, holder]);
    json(res, 200, { bank, number, holder });
  }));
}
