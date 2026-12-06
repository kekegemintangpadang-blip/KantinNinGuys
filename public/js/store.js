/* State pelanggan (keranjang + struk terakhir) disimpan di SERVER (database), bukan localStorage.
   Pelanggan dikenali lewat cookie anonim 'kng_cid'. Data dimuat sekali (KNG_STORE.ready()),
   lalu dibaca/ditulis sinkron dari memori dan disimpan ke server di latar belakang. */
(function (g) {
  'use strict';
  const S = { cart: [], lastOrder: null };
  let loading = null, queue = Promise.resolve();

  function ready() {
    if (!loading) {
      loading = KNG_API.get('/api/me/state').then(d => {
        S.cart = Array.isArray(d.cart) ? d.cart : [];
        S.lastOrder = d.lastOrder || null;
      }).catch(() => { loading = null; });   // gagal: coba lagi pada pemanggilan berikutnya
    }
    return loading;
  }
  function persist() {
    const snapshot = JSON.parse(JSON.stringify(S.cart));
    queue = queue.then(() => KNG_API.put('/api/me/cart', { cart: snapshot })).catch(() => {});
    return queue;
  }
  g.KNG_STORE = {
    ready: ready,
    flush: () => queue,   // tunggu penyimpanan keranjang ke server selesai
    getCart: () => JSON.parse(JSON.stringify(S.cart)),
    setCart: (cart) => { S.cart = JSON.parse(JSON.stringify(cart)); return persist(); },
    getLastOrder: () => S.lastOrder,
    // Setelah checkout berhasil, server sudah menyimpan struk & mengosongkan keranjang; cukup samakan memori.
    afterCheckout: (receipt) => { S.cart = []; S.lastOrder = receipt; }
  };
})(window);
