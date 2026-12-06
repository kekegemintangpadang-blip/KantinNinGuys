// Mengunduh FOTO MAKANAN ASLI (Wikimedia Commons, tanpa API key) untuk tiap menu, menimpa gambar sementara di public/img/menu/.
// Pemakaian (butuh internet): npm run ambil-foto
// Nama file tetap, jadi database tidak perlu diubah. Periksa hasilnya; bila ada foto kurang pas, timpa manual dengan foto sendiri.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'img', 'menu');
const KATA = {   // kata kunci pencarian per nomor file (nama menu tanpa embel-embel fakultas)
  1: 'ayam geprek sambal ijo', 2: 'roti bakar cokelat keju', 3: 'french fries', 4: 'iced lemon tea', 5: 'ramen chashu',
  6: 'takoyaki', 7: 'dimsum mentai', 8: 'thai tea boba', 9: 'soto ayam lamongan', 10: 'pisang goreng madu',
  11: 'risoles mayo', 12: 'es jeruk peras', 13: 'kebab daging keju', 14: 'nasi goreng', 15: 'cireng',
  16: 'es kopi susu gula aren', 17: 'iced matcha latte', 18: 'chicken katsu curry', 19: 'onigiri tuna mayo', 20: 'dorayaki',
  21: 'salad buah', 22: 'gado-gado lontong', 23: 'mango smoothie', 24: 'tahu crispy goreng', 25: 'mie ayam pangsit',
  26: 'siomay bandung', 27: 'churros chocolate', 28: 'cold brew latte', 29: 'nasi ayam bakar', 30: 'bolu kukus pandan',
  31: 'sosis bakar', 32: 'jus alpukat', 33: 'nasi rendang', 34: 'martabak mini', 35: 'pempek kapal selam', 36: 'es kopi susu'
};

async function cari(kata) {
  const u = new URL('https://commons.wikimedia.org/w/api.php');
  Object.entries({ action: 'query', format: 'json', generator: 'search', gsrsearch: `${kata} filetype:bitmap`, gsrnamespace: 6, gsrlimit: 8,
    prop: 'imageinfo', iiprop: 'url|mime', iiurlwidth: 600 }).forEach(([k, v]) => u.searchParams.set(k, v));
  const r = await fetch(u, { headers: { 'User-Agent': 'KantinNinGuys-tugas/1.0' } });
  const pages = Object.values((await r.json()).query?.pages || {}).sort((a, b) => a.index - b.index);
  return pages.map(p => p.imageinfo?.[0]).find(i => i && /jpeg|png/.test(i.mime) && i.thumburl);
}

for (const f of fs.readdirSync(dir).filter(n => /\.jpg$/.test(n)).sort()) {
  const no = Number(f.slice(0, 2));
  try {
    const info = await cari(KATA[no]);
    if (!info) { console.log(`${f}: foto tidak ditemukan, dilewati`); continue; }
    const img = await fetch(info.thumburl, { headers: { 'User-Agent': 'KantinNinGuys-tugas/1.0' } });
    fs.writeFileSync(path.join(dir, f), Buffer.from(await img.arrayBuffer()));
    console.log(`${f}: OK (${KATA[no]})`);
  } catch (e) { console.log(`${f}: gagal (${e.message})`); }
}
