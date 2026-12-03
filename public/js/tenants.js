/* ==========================================================
   DAFTAR TENANT KANTIN (satu sumber data untuk semua halaman)
   id   : kode tenant, dipakai di menu, pesanan, dan akun admin
   name : nama yang tampil ke pelanggan
   Rekening transfer default ada di sini; admin tiap tenant bisa
   mengubahnya sendiri lewat dashboard (tab "Rekening").
   ========================================================== */
const TENANTS = [
  { id: 'feb',     name: 'Kantin FEB' },
  { id: 'pacil',   name: 'Kantin Pacil' },
  { id: 'fkg',     name: 'Kantin FKG' },
  { id: 'fisip',   name: 'Kantin FISIP' },
  { id: 'fib',     name: 'Kantin FIB' },
  { id: 'fkm',     name: 'Kantin FKM' },
  { id: 'psi',     name: 'Kantin Psikologi' },
  { id: 'farmasi', name: 'Kantin Farmasi' },
  { id: 'hukum',   name: 'Kantin Hukum' }
];

function tenantName(id) {
  const t = TENANTS.find(x => x.id === id);
  return t ? t.name : null;
}
function isValidTenant(id) { return TENANTS.some(x => x.id === id); }

// Rekening transfer per tenant: diambil dari server (diubah admin tenant lewat dashboard)
let PAY_CACHE = {};
async function loadPayments() {
  try { PAY_CACHE = await KNG_API.get('/api/payments'); } catch (e) { console.warn('Gagal memuat rekening', e); }
  return PAY_CACHE;
}
function getTenantPay(id) {
  const p = PAY_CACHE[id] || {};
  return { bank: p.bank || '', number: p.number || '', holder: p.holder || '' };
}
