import { HttpError, json, cookieHeader, parseCookies } from '../http.js';
import { newToken, sha256 } from '../auth.js';

export const CID_COOKIE = 'kng_cid';
const CID_MAX_MS = 365 * 24 * 60 * 60 * 1000;

/** Ambil id pelanggan anonim dari cookie; buat baru bila belum ada. Mengembalikan { hash, setCookie }. */
export function customer(ctx) {
  const cur = parseCookies(ctx.req.headers.cookie)[CID_COOKIE];
  if (cur && /^[A-Za-z0-9_-]{20,100}$/.test(cur)) return { hash: sha256(cur), setCookie: null };
  const token = newToken();
  return { hash: sha256(token), setCookie: { 'Set-Cookie': cookieHeader(CID_COOKIE, token, { maxAgeMs: CID_MAX_MS, secure: ctx.secure }) } };
}

const str = (v, n) => String(v == null ? '' : v).slice(0, n);

/** Keranjang dari browser dibersihkan: hanya field yang dipakai front-end, jumlah dibatasi. */
function sanitizeCart(raw) {
  if (!Array.isArray(raw) || raw.length > 60) throw new HttpError(400, 'Data keranjang tidak valid.');
  return raw.map(it => {
    const qty = Number(it && it.qty);
    if (!it || !Number.isInteger(qty) || qty < 1 || qty > 99) throw new HttpError(400, 'Data keranjang tidak valid.');
    return {
      id: str(it.id, 12), name: str(it.name, 60), price: Number(it.price) || 0, qty,
      img: str(it.img, 300), tenant: str(it.tenant, 20), category: str(it.category, 20), desc: str(it.desc, 300)
    };
  });
}

export function registerCustomer(router) {
  router.get('/api/me/state', async (ctx) => {
    const { res, db } = ctx;
    const c = customer(ctx);
    const row = await db.get('SELECT cart, last_order FROM customer_state WHERE cid_hash = $1', [c.hash]);
    json(res, 200, { cart: row ? row.cart : [], lastOrder: row ? row.last_order : null }, c.setCookie || {});
  });

  router.put('/api/me/cart', async (ctx) => {
    const { res, db } = ctx;
    ctx.rate(`cart:${ctx.ip}`, 300, 60 * 1000);
    const body = await ctx.body(64 * 1024);
    const cart = sanitizeCart(body.cart);
    const c = customer(ctx);
    await db.run(`INSERT INTO customer_state (cid_hash, cart) VALUES ($1, $2::jsonb)
                  ON CONFLICT (cid_hash) DO UPDATE SET cart = EXCLUDED.cart, updated_at = (now() AT TIME ZONE 'Asia/Jakarta')`,
      [c.hash, JSON.stringify(cart)]);
    json(res, 200, { ok: true }, c.setCookie || {});
  });

  // Hapus riwayat dari perangkat ini (pesanan di kantin tidak terhapus)
  router.delete('/api/history', async (ctx) => {
    const c = customer(ctx);
    await ctx.db.run('UPDATE checkouts SET customer_hash = NULL WHERE customer_hash = $1', [c.hash]);
    json(ctx.res, 200, { ok: true }, c.setCookie || {});
  });
}
