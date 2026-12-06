import { HttpError, json } from '../http.js';
import { tx } from '../db.js';
import { newToken } from '../auth.js';
import { clean, normPhone, PHONE_RE, newCode, decodeImageDataUrl, writeImage, removeFile } from '../util.js';
import { loadOrders, menuRow, MENU_SELECT } from '../orders.js';
import { customer } from './customer.js';

const MAX_PROOF_BYTES = 1024 * 1024;   // front-end sudah memperkecil foto, jadi 1 MB lebih dari cukup

export function registerPublic(router) {
  router.get('/api/health', ({ res }) => json(res, 200, { ok: true }));

  router.get('/api/tenants', async ({ res, db }) =>
    json(res, 200, await db.all('SELECT kode AS id, name FROM tenants ORDER BY id')));

  router.get('/api/menu', async ({ res, db, query }) => {
    const tenant = query.get('tenant');
    const rows = tenant && tenant !== 'all'
      ? await db.all(`${MENU_SELECT} WHERE t.kode = $1 ORDER BY m.id DESC`, [tenant])
      : await db.all(`${MENU_SELECT} ORDER BY m.id DESC`);
    json(res, 200, rows.map(menuRow));
  });

  // Hanya rekening yang sudah lengkap yang dipublikasikan
  router.get('/api/payments', async ({ res, db }) => {
    const out = {};
    for (const r of await db.all('SELECT p.*, t.kode FROM tenant_payment p JOIN tenants t ON t.id = p.tenant_id')) {
      if (r.bank && r.number && r.holder) out[r.kode] = { bank: r.bank, number: r.number, holder: r.holder };
    }
    json(res, 200, out);
  });

  /* ---------------- CHECKOUT ----------------
     Server TIDAK memercayai harga/tenant dari browser: hanya id menu + qty yang dipakai.
     Harga, tenant, promo, dan total dihitung ulang dari database. */
  router.post('/api/orders', async (ctx) => {
    const { res, db, config } = ctx;
    ctx.rate(`order:${ctx.ip}`, 15, 10 * 60 * 1000);
    const cust = customer(ctx);
    const body = await ctx.body(4 * 1024 * 1024);

    const name = clean(body.name, 40);
    if (name.length < 2) throw new HttpError(400, 'Nama pemesan minimal 2 huruf.');
    const phone = normPhone(body.phone);
    if (!PHONE_RE.test(phone)) throw new HttpError(400, 'Nomor WhatsApp tidak valid. Gunakan format 08xxxxxxxxxx.');
    const note = clean(body.note, 120) || null;   // kosong = NULL
    const payment = body.payment === 'Transfer' ? 'Transfer' : body.payment === 'Cash' ? 'Cash' : null;
    if (!payment) throw new HttpError(400, 'Metode pembayaran tidak valid.');

    if (!Array.isArray(body.items) || !body.items.length || body.items.length > 60)
      throw new HttpError(400, 'Keranjang kosong atau terlalu besar.');
    const qtyById = new Map();
    for (const it of body.items) {
      const id = Number(it && it.id), qty = Number(it && it.qty);
      if (!Number.isInteger(id) || id <= 0 || !Number.isInteger(qty) || qty < 1 || qty > 99)
        throw new HttpError(400, 'Data item pesanan tidak valid.');
      qtyById.set(id, (qtyById.get(id) || 0) + qty);
    }
    const ids = [...qtyById.keys()];
    const menu = await db.all('SELECT * FROM menu_items WHERE id = ANY($1::int[])', [ids.filter(id => id <= 2147483647)]);
    const found = new Map(menu.map(m => [m.id, m]));
    const missing = ids.filter(id => !found.has(id));
    if (missing.length) throw new HttpError(409, 'Sebagian menu sudah tidak tersedia. Muat ulang keranjang.', { code: 'MENU_UNAVAILABLE', unavailable: missing.map(String) });

    // Pecah per tenant
    const groups = new Map();
    for (const [id, qty] of qtyById) {
      const m = found.get(id);
      if (!groups.has(m.tenant_id)) groups.set(m.tenant_id, { tenant: m.tenant_id, lines: [], subtotal: 0 });
      const g = groups.get(m.tenant_id);
      g.lines.push({ menu: m, qty });
      g.subtotal += m.price * qty;
    }
    const tenantRows = new Map((await db.all('SELECT id, kode, name FROM tenants')).map(t => [t.id, t]));
    const list = [...groups.values()].sort((a, b) => a.tenant - b.tenant);
    for (const g of list) {
      g.discount = g.subtotal >= config.promoMin ? config.promoDiscount : 0;
      g.total = Math.max(0, g.subtotal - g.discount);
    }
    const grand = list.reduce((a, g) => a + g.total, 0);
    if (!(grand > 0)) throw new HttpError(400, 'Total tagihan tidak valid.');

    // Transfer: rekening tenant harus lengkap + bukti transfer tiap tenant
    const proofs = new Map();
    if (payment === 'Transfer') {
      const pays = new Map((await db.all('SELECT * FROM tenant_payment')).map(p => [p.tenant_id, p]));
      for (const g of list) {
        const p = pays.get(g.tenant), tName = tenantRows.get(g.tenant).name;
        if (!(p && p.bank && p.number && p.holder)) throw new HttpError(422, `${tName} belum mengisi rekening transfer. Pilih Cash atau coba lagi nanti.`);
        const raw = body.proofs && body.proofs[tenantRows.get(g.tenant).kode];
        if (!raw) throw new HttpError(422, `Unggah bukti transfer untuk ${tName}.`);
        proofs.set(g.tenant, decodeImageDataUrl(raw, MAX_PROOF_BYTES, `Bukti transfer ${tName}`));
      }
    }

    // Tulis file bukti dulu; bila transaksi DB gagal, file dibersihkan lagi
    const proofFiles = new Map();
    try {
      for (const [t, img] of proofs) proofFiles.set(t, writeImage(config.proofDir, img));
      const token = newToken();
      let result;
      for (let attempt = 1; ; attempt++) {
        try {
          result = await tx(db, async (t) => {
            const checkoutKode = newCode('CO');
            const { rows: [co] } = await t.run(`INSERT INTO checkouts (kode, public_token, buyer_name, buyer_phone, payment_method, note, total, customer_hash)
              VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
              [checkoutKode, token, name, phone, payment, note, grand, cust.hash]);
            for (const g of list) {
              const { rows: [o] } = await t.run(`INSERT INTO orders (kode, checkout_id, tenant_id, subtotal, discount, total, proof_file)
                VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
                [newCode('KNG'), co.id, g.tenant, g.subtotal, g.discount, g.total, proofFiles.get(g.tenant) || null]);
              for (const l of g.lines)
                await t.run('INSERT INTO order_items (order_id, menu_item_id, name, price, qty, category) VALUES ($1,$2,$3,$4,$5,$6)',
                  [o.id, l.menu.id, l.menu.name, l.menu.price, l.qty, l.menu.category]);
            }
            return { checkoutKode };
          });
          break;
        } catch (e) {
          // Kode acak kebetulan kembar (kolom UNIQUE menolak): ulangi dengan kode baru
          if (e.code === '23505' && attempt < 3) continue;
          // Menu dihapus admin tepat saat checkout berjalan
          if (e.code === '23503') throw new HttpError(409, 'Sebagian menu sudah tidak tersedia. Muat ulang keranjang.', { code: 'MENU_UNAVAILABLE', unavailable: [] });
          throw e;
        }
      }
      const orders = (await loadOrders(db, 'c.kode = $1', [result.checkoutKode])).reverse();
      const receipt = {
        checkoutId: result.checkoutKode, ts: orders[0].ts, date: orders[0].date,
        name, phone, payment, note, total: grand, orders
      };
      // Struk terakhir disimpan di server (bukan localStorage) dan keranjang dikosongkan
      await db.run(`INSERT INTO customer_state (cid_hash, cart, last_order) VALUES ($1, '[]'::jsonb, $2::jsonb)
                    ON CONFLICT (cid_hash) DO UPDATE SET cart = '[]'::jsonb, last_order = EXCLUDED.last_order,
                    updated_at = (now() AT TIME ZONE 'Asia/Jakarta')`, [cust.hash, JSON.stringify(receipt)]);
      json(res, 201, { ...receipt, token }, cust.setCookie || {});
    } catch (e) {
      for (const f of proofFiles.values()) removeFile(config.proofDir, f);
      throw e;
    }
  });

  /* ---------------- RIWAYAT PELANGGAN ----------------
     Pelanggan tidak punya akun; browser menyimpan token rahasia tiap checkout. */
  router.post('/api/history', async (ctx) => {
    const { res, db } = ctx;
    ctx.rate(`hist:${ctx.ip}`, 120, 60 * 1000);
    const body = await ctx.body(64 * 1024);
    const tokens = (Array.isArray(body.tokens) ? body.tokens : []).filter(t => typeof t === 'string' && t.length >= 20 && t.length <= 64).slice(0, 60);
    // Riwayat dikenali dari cookie pelanggan (server-side); token lama tetap diterima untuk kompatibilitas
    const cust = customer(ctx);
    const checkouts = (await db.all('SELECT id FROM checkouts WHERE customer_hash = $1 OR public_token = ANY($2) ORDER BY id DESC LIMIT 60', [cust.hash, tokens])).map(r => r.id);
    if (!checkouts.length) return json(res, 200, [], cust.setCookie || {});
    json(res, 200, await loadOrders(db, 'o.checkout_id = ANY($1)', [checkouts], { limit: 100 }), cust.setCookie || {});
  });
}
