import fs from 'node:fs';
import path from 'node:path';
import { HttpError, json, cookieHeader, sendFile } from '../http.js';
import { hashPassword, verifyPassword, newToken, sha256 } from '../auth.js';
import { clean, decodeImageDataUrl, writeImage, removeFile, intIn } from '../util.js';
import { loadOrders, menuRow } from '../orders.js';

export const COOKIE = 'kng_sid';
const CATEGORIES = ['makanan-berat', 'camilan', 'minuman'];
const STATUSES = ['menunggu', 'berhasil', 'ditolak'];

/* ---------- pembatas login ---------- */
async function lockLeft(db, keys, now) {
  const rows = await db.all('SELECT lock_until FROM login_attempts WHERE key = ANY($1)', [keys]);
  return Math.max(0, ...rows.map(r => r.lock_until - now));
}
async function registerFail(db, keys, cfg, now) {
  let ipFails = 0;
  for (const key of keys) {
    // Upsert atomik: tambah hitungan gagal; bila mencapai batas, kunci & reset hitungan
    const { rows: [r] } = await db.run(`
      INSERT INTO login_attempts (key, fails, lock_until, updated_at)
      VALUES ($1, CASE WHEN 1 >= $2 THEN 0 ELSE 1 END, CASE WHEN 1 >= $2 THEN $3::bigint ELSE 0 END, $4)
      ON CONFLICT (key) DO UPDATE SET
        fails      = CASE WHEN login_attempts.fails + 1 >= $2 THEN 0 ELSE login_attempts.fails + 1 END,
        lock_until = CASE WHEN login_attempts.fails + 1 >= $2 THEN $3::bigint ELSE login_attempts.lock_until END,
        updated_at = $4
      RETURNING fails`, [key, cfg.maxFail, now + cfg.lockMs, now]);
    if (key.startsWith('ip:')) ipFails = r.fails;
  }
  return ipFails;
}
const clearFails = (db, keys) => db.run('DELETE FROM login_attempts WHERE key = ANY($1)', [keys]);

/** Bungkus handler: wajib login admin. */
const guard = (fn) => (ctx) => {
  if (!ctx.admin) throw new HttpError(401, 'Sesi admin tidak ada atau sudah berakhir. Silakan login.');
  return fn(ctx);
};

function saveMenuImage(config, dataUrl) {
  const img = decodeImageDataUrl(dataUrl, 4 * 1024 * 1024, 'Foto menu');
  return '/uploads/menu/' + writeImage(config.menuDir, img);
}
const localMenuFile = (image) => (String(image).startsWith('/uploads/menu/') ? path.basename(image) : null);

function readMenuFields(body, partial) {
  const name = clean(body.name, 60);
  if (!name) throw new HttpError(400, 'Nama menu wajib diisi.');
  if (!CATEGORIES.includes(body.category)) throw new HttpError(400, 'Kategori tidak valid.');
  const price = intIn(body.price, 100, 10_000_000, 'Harga');
  return { name, category: body.category, price, description: clean(body.desc, 300) };
}

/** id menu dari URL: bila bukan angka, anggap tidak ditemukan (bukan error 500). */
const findMenu = (db, rawId, tenantId) =>
  /^\d{1,15}$/.test(String(rawId)) ? db.get('SELECT * FROM menu_items WHERE id = $1 AND tenant_id = $2', [Number(rawId), tenantId]) : null;

export function registerAdmin(router) {
  router.get('/api/admin/lock', async ({ res, db, ip }) =>
    json(res, 200, { remainingMs: await lockLeft(db, [`ip:${ip}`], Date.now()) }));

  router.post('/api/admin/login', async (ctx) => {
    const { res, db, config, ip } = ctx;
    const body = await ctx.body(8 * 1024);
    const email = String(body.email || '').trim().toLowerCase().slice(0, 120);
    const password = String(body.password || '').slice(0, 200);
    const keys = [`ip:${ip}`, `em:${email}`];
    const now = Date.now();

    const left = await lockLeft(db, keys, now);
    if (left > 0) throw new HttpError(429, 'Login dikunci sementara. Coba lagi setelah hitung mundur selesai.', { locked: true, remainingMs: left });

    const admin = await db.get('SELECT * FROM admins WHERE lower(email) = $1', [email]);
    const ok = await verifyPassword(password, admin && admin.password_hash);   // selalu menghitung hash
    if (!admin || !ok) {
      const fails = await registerFail(db, keys, config, now);
      if ((await lockLeft(db, keys, now)) > 0) throw new HttpError(429, 'Salah 5 kali. Login dikunci 3 menit.', { locked: true, remainingMs: config.lockMs });
      throw new HttpError(401, `Email atau kata sandi salah. Sisa percobaan: ${Math.max(0, config.maxFail - fails)}.`);
    }

    await clearFails(db, keys);
    await db.run('DELETE FROM sessions WHERE expires_at < $1', [now]);
    await db.run('DELETE FROM login_attempts WHERE updated_at < $1 AND lock_until < $2', [now - 86400000, now]);
    const token = newToken();
    await db.run('INSERT INTO sessions (token_hash, admin_id, created_at, expires_at) VALUES ($1,$2,$3,$4)', [sha256(token), admin.id, now, now + config.sessionMs]);
    await db.run('UPDATE admins SET last_login_at = $1 WHERE id = $2', [now, admin.id]);
    json(res, 200, { ok: true, email: admin.email, tenant: admin.tenant_id },
      { 'Set-Cookie': cookieHeader(COOKIE, token, { maxAgeMs: config.sessionMs, secure: ctx.secure }) });
  });

  router.post('/api/admin/logout', async ({ res, db, config, sessionToken, secure }) => {
    if (sessionToken) await db.run('DELETE FROM sessions WHERE token_hash = $1', [sha256(sessionToken)]);
    json(res, 200, { ok: true }, { 'Set-Cookie': cookieHeader(COOKIE, '', { maxAgeMs: 0, secure }) });
  });

  router.get('/api/admin/me', async ({ res, admin, db }) => {
    if (!admin) return json(res, 401, { message: 'Belum login.' });
    const t = await db.get('SELECT name FROM tenants WHERE id = $1', [admin.tenant_id]);
    json(res, 200, { email: admin.email, tenant: admin.tenant_id, tenantName: t && t.name });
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
    const r = await db.run('UPDATE orders SET status = $1, status_updated_at = $2 WHERE id = $3 AND tenant_id = $4',
      [body.status, Date.now(), params.id, admin.tenant_id]);
    if (!r.changes) throw new HttpError(404, 'Pesanan ini bukan milik kantinmu atau tidak ditemukan.');
    json(res, 200, (await loadOrders(db, 'o.id = $1', [params.id], { admin: true }))[0]);
  }));

  router.get('/api/admin/orders/:id/proof', guard(async ({ res, db, admin, params, config }) => {
    const r = await db.get('SELECT proof_file FROM orders WHERE id = $1 AND tenant_id = $2', [params.id, admin.tenant_id]);
    if (!r || !r.proof_file) throw new HttpError(404, 'Bukti transfer tidak ditemukan.');
    if (!sendFile(res, config.proofDir, r.proof_file, { cache: 'private, max-age=300' })) throw new HttpError(404, 'File tidak ditemukan.');
  }));

  /* ---------- menu ---------- */
  router.get('/api/admin/menu', guard(async ({ res, db, admin }) =>
    json(res, 200, (await db.all('SELECT * FROM menu_items WHERE tenant_id = $1 ORDER BY id DESC', [admin.tenant_id])).map(menuRow))));

  router.post('/api/admin/menu', guard(async (ctx) => {
    const { res, db, admin, config } = ctx;
    const body = await ctx.body(8 * 1024 * 1024);
    const f = readMenuFields(body);
    if (!body.img) throw new HttpError(400, 'Foto menu wajib diunggah.');
    const image = saveMenuImage(config, body.img);
    const now = Date.now();
    try {
      const { rows: [row] } = await db.run('INSERT INTO menu_items (tenant_id, name, category, price, image, description, created_at, updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$7) RETURNING *',
        [admin.tenant_id, f.name, f.category, f.price, image, f.description, now]);
      json(res, 201, menuRow(row));
    } catch (e) { removeFile(config.menuDir, localMenuFile(image)); throw e; }
  }));

  router.put('/api/admin/menu/:id', guard(async (ctx) => {
    const { res, db, admin, config, params } = ctx;
    const body = await ctx.body(8 * 1024 * 1024);
    const old = await findMenu(db, params.id, admin.tenant_id);
    if (!old) throw new HttpError(404, 'Menu tidak ditemukan.');
    const f = readMenuFields(body);
    const newImage = body.img && String(body.img).startsWith('data:') ? saveMenuImage(config, body.img) : null;
    try {
      await db.run('UPDATE menu_items SET name=$1, category=$2, price=$3, image=$4, description=$5, updated_at=$6 WHERE id=$7 AND tenant_id=$8',
        [f.name, f.category, f.price, newImage || old.image, f.description, Date.now(), old.id, admin.tenant_id]);
    } catch (e) { if (newImage) removeFile(config.menuDir, localMenuFile(newImage)); throw e; }
    if (newImage) removeFile(config.menuDir, localMenuFile(old.image));
    json(res, 200, menuRow(await db.get('SELECT * FROM menu_items WHERE id = $1', [old.id])));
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
    await db.run('INSERT INTO tenant_payment (tenant_id, bank, number, holder, updated_at) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (tenant_id) DO UPDATE SET bank=EXCLUDED.bank, number=EXCLUDED.number, holder=EXCLUDED.holder, updated_at=EXCLUDED.updated_at',
      [admin.tenant_id, bank, number, holder, Date.now()]);
    json(res, 200, { bank, number, holder });
  }));
}
