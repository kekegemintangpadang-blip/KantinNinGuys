/* Klien API KantinNinGuys: pembungkus fetch dengan pesan error berbahasa Indonesia. */
(function (g) {
  'use strict';
  async function req(method, path, body) {
    const opt = { method: method, credentials: 'same-origin', headers: {} };
    if (body !== undefined) { opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(body); }
    let res;
    try { res = await fetch(path, opt); }
    catch (e) { const err = new Error('Tidak dapat terhubung ke server. Periksa koneksi internet lalu coba lagi.'); err.network = true; throw err; }
    let data = null;
    try { data = await res.json(); } catch (e) { /* bukan JSON */ }
    if (!res.ok) {
      const err = new Error((data && data.message) || ('Terjadi kesalahan (' + res.status + ').'));
      err.status = res.status; err.data = data || {};
      throw err;
    }
    return data;
  }
  g.KNG_API = {
    get: function (p) { return req('GET', p); },
    post: function (p, b) { return req('POST', p, b === undefined ? {} : b); },
    put: function (p, b) { return req('PUT', p, b); },
    patch: function (p, b) { return req('PATCH', p, b); },
    del: function (p) { return req('DELETE', p); }
  };
})(window);
