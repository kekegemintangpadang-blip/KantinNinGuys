import { HttpError, Router, json, readJson, parseCookies, sendFile } from './http.js';
import { sha256 } from './auth.js';
import { NOW_WIB } from './db.js';
import { registerPublic } from './routes/public.js';
import { registerAdmin, COOKIE } from './routes/admin.js';
import { registerCustomer } from './routes/customer.js';

export function createApp({ config, db }) {
  const router = new Router();
  registerPublic(router);
  registerAdmin(router);
  registerCustomer(router);

  // Pembatas laju sederhana (in-memory) untuk endpoint publik
  const hits = new Map();
  const rate = (key, max, windowMs) => {
    const now = Date.now();
    const arr = (hits.get(key) || []).filter(t => now - t < windowMs);
    if (arr.length >= max) throw new HttpError(429, 'Terlalu banyak permintaan. Coba lagi sebentar lagi.');
    arr.push(now); hits.set(key, arr);
  };
  setInterval(() => { const now = Date.now(); for (const [k, v] of hits) if (!v.some(t => now - t < 600000)) hits.delete(k); }, 60000).unref();

  const clientIp = (req) => {
    if (config.trustProxy) {
      const xf = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
      if (xf) return xf;
    }
    return req.socket.remoteAddress || 'unknown';
  };

  return async function handle(req, res) {
    try {
      const url = new URL(req.url, 'http://localhost');
      const pathname = url.pathname;
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('X-Frame-Options', 'DENY');
      res.setHeader('Referrer-Policy', 'same-origin');

      if (pathname.startsWith('/api/')) {
        // Perlindungan CSRF: permintaan yang mengubah data harus berasal dari situs ini sendiri
        if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
          const origin = req.headers.origin;
          if (origin) {
            let ok = false;
            try { ok = new URL(origin).host === req.headers.host; } catch {}
            if (!ok) throw new HttpError(403, 'Asal permintaan tidak diizinkan.');
          }
        }
        const m = router.match(req.method === 'HEAD' ? 'GET' : req.method, pathname);
        if (!m.handler) throw new HttpError(m.pathMatched ? 405 : 404, m.pathMatched ? 'Metode tidak diizinkan.' : 'Endpoint tidak ditemukan.');

        const secure = config.cookieSecure || req.headers['x-forwarded-proto'] === 'https';
        const sessionToken = parseCookies(req.headers.cookie)[COOKIE] || null;
        let admin = null;
        if (sessionToken) {
          admin = await db.get(`SELECT a.id, a.email, a.tenant_id, t.kode AS tenant_kode
                                FROM sessions s JOIN admins a ON a.id = s.admin_id JOIN tenants t ON t.id = a.tenant_id
                                WHERE s.token_hash = $1 AND s.expires_at > ${NOW_WIB}`, [sha256(sessionToken)]);
        }
        return await m.handler({
          req, res, db, config, params: m.params, query: url.searchParams, ip: clientIp(req),
          admin, sessionToken, secure, rate, body: (limit = 1024 * 1024) => readJson(req, limit)
        });
      }

      if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Metode tidak diizinkan.');
      if (pathname.startsWith('/uploads/menu/')) {
        if (sendFile(res, config.menuDir, pathname.slice('/uploads/menu/'.length), { cache: 'public, max-age=604800, immutable' })) return;
        throw new HttpError(404, 'File tidak ditemukan.');
      }
      if (sendFile(res, config.publicDir, pathname === '/' ? 'index.html' : pathname)) return;
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Halaman tidak ditemukan.');
    } catch (e) {
      if (res.headersSent) return res.destroy();
      if (e instanceof HttpError) return json(res, e.status, { message: e.message, ...e.extra });
      console.error('[ERROR]', req.method, req.url, e);
      json(res, 500, { message: 'Terjadi kesalahan di server.' });
    }
  };
}
