import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeConfig } from '../src/config.js';
import { openDb, seed } from '../src/db.js';
import { createApp } from '../src/app.js';
import { hashPassword } from '../src/auth.js';

// PNG 1x1 valid
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const BIGPNG = PNG; // cukup untuk validasi magic bytes

const TEST_DB = process.env.TEST_DATABASE_URL || 'postgres://kantin:kantin@localhost:5432/kantin_test';
let server, base, db, cfg, tmp;
const cookies = {};

async function call(method, url, body, who) {
  const headers = { 'Content-Type': 'application/json' };
  if (who && cookies[who]) headers.Cookie = cookies[who];
  const r = await fetch(base + url, { method, headers, body: body && method !== 'GET' ? JSON.stringify(body) : undefined });
  const sc = r.headers.get('set-cookie');
  if (sc && who) cookies[who] = sc.split(';')[0];
  const ct = r.headers.get('content-type') || '';
  return { status: r.status, data: ct.includes('json') ? await r.json() : await r.arrayBuffer() };
}
const login = async (who, tenant, pw = 'Passw0rdTest!') => call('POST', '/api/admin/login', { email: `admin.${tenant}@kantinninguys.com`, password: pw }, who);

before(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kng-'));
  cfg = makeConfig({ dataDir: tmp });
  fs.mkdirSync(cfg.proofDir, { recursive: true });
  // Database uji dikosongkan total setiap kali tes dijalankan (JANGAN arahkan ke database produksi)
  db = await openDb({ url: TEST_DB });
  await db.run('DROP SCHEMA public CASCADE; CREATE SCHEMA public');
  await db.close();
  db = await openDb({ url: TEST_DB });
  await seed(db);
  const h = await hashPassword('Passw0rdTest!');
  await db.run('UPDATE admins SET password_hash = $1', [h]);
  server = http.createServer(createApp({ config: cfg, db }));
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { server.close(); await db.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

test('katalog publik: tenant & menu awal', async () => {
  const t = await call('GET', '/api/tenants');
  assert.equal(t.data.length, 9);
  const m = await call('GET', '/api/menu');
  assert.equal(m.data.length, 6);
  assert.equal(typeof m.data[0].id, 'string');
  const f = await call('GET', '/api/menu?tenant=feb');
  assert.ok(f.data.every(x => x.tenant === 'feb'));
});

test('endpoint admin menolak tanpa login', async () => {
  for (const [m, u] of [['GET', '/api/admin/orders'], ['GET', '/api/admin/menu'], ['PUT', '/api/admin/payment'], ['POST', '/api/admin/menu']]) {
    assert.equal((await call(m, u, {})).status, 401, u);
  }
});

test('login salah 5x => terkunci, walau sandi benar', async () => {
  for (let i = 0; i < 4; i++) {
    const r = await login('x', 'hukum', 'salah-salah');
    assert.equal(r.status, 401);
  }
  const r5 = await login('x', 'hukum', 'salah-salah');
  assert.equal(r5.status, 429);
  assert.equal(r5.data.locked, true);
  const ok = await login('x', 'hukum');           // sandi benar tapi sedang dikunci
  assert.equal(ok.status, 429);
  const lock = await call('GET', '/api/admin/lock');
  assert.ok(lock.data.remainingMs > 0);
  await db.run('DELETE FROM login_attempts');  // reset untuk tes lain
});

test('admin: rekening, menu CRUD, isolasi tenant', async () => {
  assert.equal((await login('feb', 'feb')).status, 200);
  assert.equal((await login('pacil', 'pacil')).status, 200);

  const bad = await call('PUT', '/api/admin/payment', { bank: 'BCA', number: 'abc', holder: 'X' }, 'feb');
  assert.equal(bad.status, 400);
  assert.equal((await call('PUT', '/api/admin/payment', { bank: 'BCA', number: '1234567890', holder: 'Kantin FEB' }, 'feb')).status, 200);
  const pub = await call('GET', '/api/payments');
  assert.deepEqual(pub.data.feb, { bank: 'BCA', number: '1234567890', holder: 'Kantin FEB' });
  assert.equal(pub.data.pacil, undefined);

  const noImg = await call('POST', '/api/admin/menu', { name: 'Es Teh', category: 'minuman', price: 5000, desc: '' }, 'feb');
  assert.equal(noImg.status, 400);
  const svg = await call('POST', '/api/admin/menu', { name: 'Es Teh', category: 'minuman', price: 5000, img: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=' }, 'feb');
  assert.equal(svg.status, 400);

  const c = await call('POST', '/api/admin/menu', { name: 'Es Teh', category: 'minuman', price: 5000, desc: 'segar', img: PNG }, 'feb');
  assert.equal(c.status, 201);
  assert.match(c.data.img, /^\/uploads\/menu\/[a-f0-9]{32}\.png$/);
  const file = await fetch(base + c.data.img);
  assert.equal(file.status, 200);
  assert.equal(file.headers.get('content-type'), 'image/png');

  // admin tenant lain tidak boleh ubah/hapus
  assert.equal((await call('PUT', `/api/admin/menu/${c.data.id}`, { name: 'Hack', category: 'minuman', price: 1000 }, 'pacil')).status, 404);
  assert.equal((await call('DELETE', `/api/admin/menu/${c.data.id}`, null, 'pacil')).status, 404);

  const u = await call('PUT', `/api/admin/menu/${c.data.id}`, { name: 'Es Teh Manis', category: 'minuman', price: 6000, desc: 'x' }, 'feb');
  assert.equal(u.status, 200);
  assert.equal(u.data.name, 'Es Teh Manis');
  assert.equal(u.data.img, c.data.img);   // foto lama dipertahankan
  const mine = await call('GET', '/api/admin/menu', null, 'pacil');
  assert.ok(mine.data.every(m => m.tenant === 'pacil'));
  assert.equal((await call('DELETE', `/api/admin/menu/${c.data.id}`, null, 'feb')).status, 200);
  assert.equal((await fetch(base + c.data.img)).status, 404);   // file ikut terhapus
});

test('checkout: dipecah per kantin, harga dihitung server, promo per kantin', async () => {
  const menu = (await call('GET', '/api/menu')).data;
  const feb = menu.find(m => m.tenant === 'feb');       // 18000
  const pacil = menu.find(m => m.tenant === 'pacil');   // 25000
  // client mencoba memalsukan harga & tenant: harus diabaikan
  const r = await call('POST', '/api/orders', {
    name: 'Budi', phone: '081234567890', payment: 'Cash', note: 'tanpa sambal',
    items: [{ id: feb.id, qty: 3, price: 1, tenant: 'pacil' }, { id: pacil.id, qty: 1, price: 1 }]
  });
  assert.equal(r.status, 201);
  assert.equal(r.data.orders.length, 2);
  const oFeb = r.data.orders.find(o => o.tenant === 'feb');
  const oPac = r.data.orders.find(o => o.tenant === 'pacil');
  assert.equal(oFeb.summary.subtotal, 54000);
  assert.equal(oFeb.summary.discount, 5000);      // >= 50.000
  assert.equal(oFeb.summary.total, 49000);
  assert.equal(oPac.summary.discount, 0);          // promo per kantin
  assert.equal(oPac.summary.total, 25000);
  assert.equal(r.data.total, 74000);
  assert.ok(oFeb.items.every(i => i.tenant === 'feb'));
  assert.match(oFeb.id, /^KNG-\d{6}-\d{4}$/);
  assert.ok(r.data.token.length >= 20);
});

test('checkout: validasi input & transfer', async () => {
  const feb = (await call('GET', '/api/menu?tenant=feb')).data[0];
  const pacil = (await call('GET', '/api/menu?tenant=pacil')).data[0];
  const base_ = { name: 'Sari', phone: '081234567890', payment: 'Cash', items: [{ id: feb.id, qty: 1 }] };
  assert.equal((await call('POST', '/api/orders', { ...base_, phone: '123' })).status, 400);
  assert.equal((await call('POST', '/api/orders', { ...base_, name: 'a' })).status, 400);
  assert.equal((await call('POST', '/api/orders', { ...base_, items: [] })).status, 400);
  assert.equal((await call('POST', '/api/orders', { ...base_, items: [{ id: feb.id, qty: 0 }] })).status, 400);
  const gone = await call('POST', '/api/orders', { ...base_, items: [{ id: '99999', qty: 1 }] });
  assert.equal(gone.status, 409);
  assert.equal(gone.data.code, 'MENU_UNAVAILABLE');

  // Transfer tanpa bukti -> ditolak
  const noProof = await call('POST', '/api/orders', { ...base_, payment: 'Transfer' });
  assert.equal(noProof.status, 422);
  // Transfer ke tenant tanpa rekening -> ditolak
  const noAcc = await call('POST', '/api/orders', { ...base_, payment: 'Transfer', items: [{ id: pacil.id, qty: 1 }], proofs: { pacil: BIGPNG } });
  assert.equal(noAcc.status, 422);
  // Bukti bukan gambar -> ditolak
  const fake = await call('POST', '/api/orders', { ...base_, payment: 'Transfer', proofs: { feb: 'data:image/png;base64,' + Buffer.from('bukan gambar sama sekali, hanya teks biasa').toString('base64') } });
  assert.equal(fake.status, 400);
  // Transfer sah (feb sudah isi rekening di tes sebelumnya)
  const ok = await call('POST', '/api/orders', { ...base_, payment: 'Transfer', proofs: { feb: BIGPNG } });
  assert.equal(ok.status, 201);
  assert.equal(ok.data.orders[0].paymentProof, undefined);   // publik tidak melihat bukti
});

test('admin hanya melihat pesanan tenantnya; bukti transfer privat', async () => {
  const feb = await call('GET', '/api/admin/orders', null, 'feb');
  const pac = await call('GET', '/api/admin/orders', null, 'pacil');
  assert.ok(feb.data.length >= 2 && feb.data.every(o => o.tenant === 'feb'));
  assert.ok(pac.data.every(o => o.tenant === 'pacil'));
  assert.ok(feb.data[0].phone);

  const withProof = feb.data.find(o => o.paymentProof);
  assert.ok(withProof);
  const okProof = await fetch(base + withProof.paymentProof, { headers: { Cookie: cookies.feb } });
  assert.equal(okProof.status, 200);
  const otherTenant = await fetch(base + withProof.paymentProof, { headers: { Cookie: cookies.pacil } });
  assert.equal(otherTenant.status, 404);
  const anon = await fetch(base + withProof.paymentProof);
  assert.equal(anon.status, 401);
  // folder privat tidak bisa diakses lewat static
  assert.equal((await fetch(base + '/private/proofs/' + withProof.paymentProof.split('/')[4])).status, 404);

  // ubah status: tenant lain ditolak
  const id = feb.data[0].id;
  assert.equal((await call('PATCH', `/api/admin/orders/${id}/status`, { status: 'berhasil' }, 'pacil')).status, 404);
  const up = await call('PATCH', `/api/admin/orders/${id}/status`, { status: 'berhasil' }, 'feb');
  assert.equal(up.status, 200);
  assert.equal(up.data.status, 'berhasil');
  assert.equal((await call('PATCH', `/api/admin/orders/${id}/status`, { status: 'selesai' }, 'feb')).status, 400);
});

test('riwayat pelanggan lewat token rahasia', async () => {
  const feb = (await call('GET', '/api/menu?tenant=feb')).data[0];
  const r = await call('POST', '/api/orders', { name: 'Dina', phone: '081200000000', payment: 'Cash', items: [{ id: feb.id, qty: 1 }] });
  const h = await call('POST', '/api/history', { tokens: [r.data.token] });
  assert.equal(h.data.length, 1);
  assert.equal(h.data[0].name, 'Dina');
  assert.equal(h.data[0].phone, undefined);
  assert.equal((await call('POST', '/api/history', { tokens: ['x'.repeat(30)] })).data.length, 0);
  assert.equal((await call('POST', '/api/history', { tokens: [] })).data.length, 0);
});

test('riwayat order tetap utuh walau menu dihapus', async () => {
  assert.equal((await login('psi', 'psi')).status, 200);
  const c = await call('POST', '/api/admin/menu', { name: 'Menu Sementara', category: 'camilan', price: 7000, img: PNG }, 'psi');
  const o = await call('POST', '/api/orders', { name: 'Eko', phone: '081200000001', payment: 'Cash', items: [{ id: c.data.id, qty: 2 }] });
  assert.equal(o.status, 201);
  await call('DELETE', `/api/admin/menu/${c.data.id}`, null, 'psi');
  const h = await call('POST', '/api/history', { tokens: [o.data.token] });
  assert.equal(h.data[0].items[0].name, 'Menu Sementara');
  assert.equal(h.data[0].items[0].qty, 2);
});

test('ganti sandi: validasi, sesi lain dicabut, sandi lama tak berlaku', async () => {
  assert.equal((await login('hukum', 'hukum')).status, 200);
  assert.equal((await login('hukum2', 'hukum')).status, 200);
  assert.equal((await call('POST', '/api/admin/password', { current: 'salah', next: 'BaruAman12345' }, 'hukum')).status, 403);
  assert.equal((await call('POST', '/api/admin/password', { current: 'Passw0rdTest!', next: 'pendek' }, 'hukum')).status, 400);
  assert.equal((await call('POST', '/api/admin/password', { current: 'Passw0rdTest!', next: 'semuahurufkecil123' }, 'hukum')).status, 400);
  assert.equal((await call('POST', '/api/admin/password', { current: 'Passw0rdTest!', next: 'BaruAman12345' }, 'hukum')).status, 200);
  assert.equal((await call('GET', '/api/admin/me', null, 'hukum')).status, 200);
  assert.equal((await call('GET', '/api/admin/me', null, 'hukum2')).status, 401);   // perangkat lain keluar
  assert.equal((await login('h3', 'hukum')).status, 401);                          // sandi lama mati
  assert.equal((await login('h4', 'hukum', 'BaruAman12345')).status, 200);
});

test('logout mencabut sesi; CSRF lintas-situs ditolak; static aman', async () => {
  assert.equal((await call('POST', '/api/admin/logout', {}, 'feb')).status, 200);
  assert.equal((await call('GET', '/api/admin/me', null, 'feb')).status, 401);

  const evil = await fetch(base + '/api/admin/logout', { method: 'POST', headers: { Origin: 'https://evil.example', 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(evil.status, 403);

  assert.equal((await fetch(base + '/')).status, 200);
  assert.equal((await fetch(base + '/admin.html')).status, 200);
  const raw = (p) => new Promise((resolve) => {
    const req = http.request({ host: '127.0.0.1', port: server.address().port, path: p, method: 'GET' }, (res) => { res.resume(); resolve(res.statusCode); });
    req.end();
  });
  assert.equal(await raw('/../server.js'), 404);
  assert.equal(await raw('/%2e%2e/server.js'), 404);
  assert.equal(await raw('/..%2fserver.js'), 404);
  assert.equal(await raw('/uploads/menu/../../kantin.db'), 404);
  assert.equal(await raw('/%2e%2e/%2e%2e/etc/passwd'), 404);
});

/* ---------- tes khusus PostgreSQL ---------- */
test('pg: id menu non-angka => 404 (bukan 500)', async () => {
  assert.equal((await login('feb', 'feb')).status, 200);
  assert.equal((await call('PUT', '/api/admin/menu/abc', { name: 'x', category: 'minuman', price: 1000 }, 'feb')).status, 404);
  assert.equal((await call('DELETE', '/api/admin/menu/1;DROP', null, 'feb')).status, 404);
});

test('pg: 12 checkout bersamaan semuanya sukses & kode unik', async () => {
  // instance server baru = pembatas laju baru, database sama
  const s2 = http.createServer(createApp({ config: cfg, db }));
  await new Promise(r => s2.listen(0, '127.0.0.1', r));
  const url2 = `http://127.0.0.1:${s2.address().port}`;
  try {
    const feb = (await call('GET', '/api/menu?tenant=feb')).data[0];
    const rs = await Promise.all(Array.from({ length: 12 }, async (_, i) => {
      const r = await fetch(url2 + '/api/orders', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: `Tes ${i}`, phone: '081234567890', payment: 'Cash', items: [{ id: feb.id, qty: 1 }] }) });
      return { status: r.status, data: await r.json() };
    }));
    assert.deepEqual(rs.map(r => r.status), Array(12).fill(201));
    assert.equal(new Set(rs.map(r => r.data.orders[0].id)).size, 12);
  } finally { s2.close(); }
});

test('pg: view laporan penjualan hanya menghitung pesanan berhasil', async () => {
  const mine = (await call('GET', '/api/admin/orders', null, 'feb')).data;
  const target = mine[0];
  await call('PATCH', `/api/admin/orders/${target.id}/status`, { status: 'berhasil' }, 'feb');
  const rows = await db.all("SELECT * FROM v_penjualan_harian WHERE tenant_id = 'feb'");
  assert.ok(rows.length >= 1);
  assert.ok(rows.reduce((a, r) => a + r.pendapatan, 0) >= target.summary.total);
});
