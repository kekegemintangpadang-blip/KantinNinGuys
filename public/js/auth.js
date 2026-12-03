/* ==========================================================
   AUTENTIKASI ADMIN - KantinNinGuys (versi server)
   - Login diperiksa di SERVER; sandi tidak pernah disimpan di browser.
   - Sesi berupa cookie HttpOnly (8 jam) yang tidak bisa dibaca/dipalsukan lewat JavaScript.
   - Batas percobaan (5x salah => kunci 3 menit) dihitung di server, jadi tidak bisa
     dilewati dengan menghapus data browser.
   - Tenant admin ditentukan server dari akunnya; semua data dibatasi per tenant di server.
   - Ganti sandi: buka /ganti-sandi.html setelah login.
   ========================================================== */
(function (global) {
  'use strict';
  var session = null;
  var lockUntil = 0;

  function post(path, body) {
    return fetch(path, {
      method: 'POST', credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {})
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) { return { status: r.status, data: d }; });
    });
  }

  // Dipanggil halaman: KNG_AUTH.ready.then(...) sebelum memakai isAdmin()/getTenant()
  var ready = Promise.all([
    fetch('/api/admin/me', { credentials: 'same-origin' }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }),
    fetch('/api/admin/lock', { credentials: 'same-origin' }).then(function (r) { return r.ok ? r.json() : {}; }).catch(function () { return {}; })
  ]).then(function (a) {
    session = a[0];
    if (a[1] && a[1].remainingMs) lockUntil = Date.now() + a[1].remainingMs;
  });

  function login(email, password) {
    return post('/api/admin/login', { email: email, password: password }).then(function (res) {
      if (res.status === 200 && res.data.ok) {
        session = { email: res.data.email, tenant: res.data.tenant };
        return { ok: true, tenant: res.data.tenant };
      }
      if (res.data.locked) lockUntil = Date.now() + (res.data.remainingMs || 0);
      return { ok: false, locked: !!res.data.locked, remainingMs: res.data.remainingMs, message: res.data.message || 'Gagal masuk. Coba lagi.' };
    }).catch(function () { return { ok: false, message: 'Tidak dapat terhubung ke server.' }; });
  }

  function logout() { session = null; return post('/api/admin/logout').catch(function () {}); }
  function isAdmin() { return !!session; }
  function getSession() { return session; }
  function getTenant() { return session ? session.tenant : null; }
  function lockRemaining() { var left = lockUntil - Date.now(); return left > 0 ? left : 0; }

  global.KNG_AUTH = { ready: ready, login: login, logout: logout, isAdmin: isAdmin, getSession: getSession, getTenant: getTenant, lockRemaining: lockRemaining };
})(typeof window !== 'undefined' ? window : globalThis);
