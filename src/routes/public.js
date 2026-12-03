import { HttpError, json } from '../http.js';
import { tx } from '../db.js';
import { newToken } from '../auth.js';
import { clean, normPhone, PHONE_RE, uniqueId, formatDate, decodeImageDataUrl, writeImage, removeFile } from '../util.js';
import { loadOrders, menuRow } from '../orders.js';

const MAX_PROOF_BYTES = 3 * 1024 * 1024;

export function registerPublic(router) {
  router.get('/api/health', ({ res }) => json(res, 200, { ok: true }));

  router.get('/api/tenants', async ({ res, db }) =>
    json(res, 200, await db.all('SELECT id, name FROM tenants ORDER BY sort_order')));

  router.get('/api/menu', async ({ res, db, query }) => {
    const tenant = query.get('tenant');
    const rows = tenant && tenant !== 'all'
      ? await db.all('SELECT * FROM menu_items WHERE tenant_id = $1 ORDER BY id DESC', [tenant])
      : await db.all('SELECT * FROM menu_items ORDER BY id DESC');
    json(res, 200, rows.map(menuRow));
  });

  // Hanya rekening yang sudah lengkap yang dipublikasikan
  router.get('/api/payments', async ({ res, db }) => {
    const out = {};
    for (const r of await db.all('SELECT * FROM tenant_payment')) {
      if (r.bank && r.number && r.holder) out[r.tenant_id] = { bank: r.bank, number: r.number, holder: r.holder };
    }
    json(res, 200, out);
  });

  /* ---------------- CHECKOUT ----------------
     Server TIDAK memercayai harga/tenant dari browser: hanya id menu + qty yang dipakai.
     Harga, tenant, promo, dan total dihitung ulang dari database. */
  router.post('/api/orders', async (ctx) => {
    const { res, db, config } = ctx;
    ctx.rate(`order:${ctx.ip}`, 15, 10 * 60 * 1000);
    const body = await ctx.body(14 * 1024 * 1024);

    const name = clean(body.name, 40);
    if (name.length < 2) throw new HttpError(400, 'Nama pemesan minimal 2 huruf.');
    const phone = normPhone(body.phone);
    if (!PHONE_RE.test(phone)) throw new HttpError(400, 'Nomor WhatsApp tidak valid. Gunakan format 08xxxxxxxxxx.');
    const note = clean(body.note, 120);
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
    const menu = await db.all('SELECT * FROM menu_items WHERE id = ANY($1::bigint[])', [ids]);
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
    const tenantRows = new Map((await db.all('SELECT id, name, sort_order FROM tenants')).map(t => [t.id, t]));
    const list = [...groups.values()].sort((a, b) => tenantRows.get(a.tenant).sort_order - tenantRows.get(b.tenant).sort_order);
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
        const raw = body.proofs && body.proofs[g.tenant];
        if (!raw) throw new HttpError(422, `Unggah bukti transfer untuk ${tName}.`);
        proofs.set(g.tenant, decodeImageDataUrl(raw, MAX_PROOF_BYTES, `Bukti transfer ${tName}`));
      }
    }

    // Tulis file bukti dulu; bila transaksi DB gagal, file dibersihkan lagi
    const proofFiles = new Map();
    try {
      for (const [t, img] of proofs) proofFiles.set(t, writeImage(config.proofDir, img));
      const now = Date.now();
      const token = newToken();
      let result;
      for (let attempt = 1; ; attempt++) {
        try {
          result = await tx(db, async (t) => {
            const checkoutId = await uniqueId(t, 'CO', 'checkouts');
            await t.run('INSERT INTO checkouts (id, public_token, buyer_name, buyer_phone, payment_method, note, total, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
              [checkoutId, token, name, phone, payment, note, grand, now]);
            const orderIds = [];
            for (const g of list) {
              const oid = await uniqueId(t, 'KNG', 'orders');
              await t.run('INSERT INTO orders (id, checkout_id, tenant_id, subtotal, discount, total, proof_file, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
                [oid, checkoutId, g.tenant, g.subtotal, g.discount, g.total, proofFiles.get(g.tenant) || null, now]);
              for (const l of g.lines)
                await t.run('INSERT INTO order_items (order_id, menu_item_id, name, price, qty) VALUES ($1,$2,$3,$4,$5)',
                  [oid, l.menu.id, l.menu.name, l.menu.price, l.qty]);
              orderIds.push(oid);
            }
            return { checkoutId, orderIds };
          });
          break;
        } catch (e) {
          // Tabrakan kode acak (balapan dua checkout bersamaan): ulangi dengan kode baru
          if (e.code === '23505' && String(e.constraint || '').endsWith('_pkey') && attempt < 3) continue;
          // Menu dihapus admin tepat saat checkout berjalan
          if (e.code === '23503') throw new HttpError(409, 'Sebagian menu sudah tidak tersedia. Muat ulang keranjang.', { code: 'MENU_UNAVAILABLE', unavailable: [] });
          throw e;
        }
      }
      const orders = (await loadOrders(db, 'o.checkout_id = $1', [result.checkoutId])).reverse();
      json(res, 201, {
        checkoutId: result.checkoutId, token, ts: now, date: formatDate(now),
        name, phone, payment, note, total: grand, orders
      });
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
    if (!tokens.length) return json(res, 200, []);
    const checkouts = (await db.all('SELECT id FROM checkouts WHERE public_token = ANY($1)', [tokens])).map(r => r.id);
    if (!checkouts.length) return json(res, 200, []);
    json(res, 200, await loadOrders(db, 'o.checkout_id = ANY($1)', [checkouts], { limit: 100 }));
  });
}
