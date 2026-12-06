/* ==========================================================
   KANTIN NINGUYS - FRONT-END APP LOGIC
   ========================================================== */

// Inisialisasi State
let currentTenant = 'all';
let currentCategory = 'all';

// --- DATA MENU ---
// Menu diambil dari server (database) dan disimpan di memori selama halaman terbuka
let MENU_CACHE = [];
function getStoredMenu() { return MENU_CACHE; }
async function loadMenu() {
    MENU_CACHE = await KNG_API.get('/api/menu');   // melempar error bila gagal, supaya keranjang tidak terhapus keliru
    return MENU_CACHE;
}

// Cegah HTML/skrip nyasar dari teks yang diketik admin
function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, ch => (
        { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]
    ));
}

// Keranjang disimpan di server lewat KNG_STORE (js/store.js), bukan localStorage
function getCart() {
    return window.KNG_STORE ? KNG_STORE.getCart() : [];
}

function saveCart(cart) {
    if (window.KNG_STORE) KNG_STORE.setCart(cart);
    updateCartBadge();
}

function updateCartBadge() {
    const cart = getCart();
    const totalQty = cart.reduce((sum, item) => sum + item.qty, 0);
    const badge = document.getElementById('cart-count');
    if (badge) badge.innerText = totalQty;
}

// --- FUNGSI UTAMA INDEX.HTML (KATALOG MENU) ---
function renderMenu() {
    const grid = document.getElementById('menu-grid');
    const emptyState = document.getElementById('empty-state');
    const searchInput = document.getElementById('search-input');
    
    if (!grid) return; // Jika tidak di halaman index.html, lewati

    const query = searchInput ? searchInput.value.toLowerCase() : '';
    const menuList = getStoredMenu();

    const filtered = menuList.filter(item => {
        const matchTenant = (currentTenant === 'all' || item.tenant === currentTenant);
        const matchCategory = (currentCategory === 'all' || item.category === currentCategory);
        const matchSearch = item.name.toLowerCase().includes(query) || item.desc.toLowerCase().includes(query);
        return matchTenant && matchCategory && matchSearch;
    });

    grid.innerHTML = '';

    if (filtered.length === 0) {
        if (emptyState) emptyState.classList.remove('hidden');
    } else {
        if (emptyState) emptyState.classList.add('hidden');
        
        filtered.forEach(item => {
            const card = document.createElement('div');
            card.className = "bg-white dark:bg-slate-800 rounded-3xl overflow-hidden shadow-sm hover:shadow-md transition-all border border-pink-100 dark:border-slate-700 flex flex-col justify-between menu-card";
            card.innerHTML = `
                <div>
                    <div class="relative h-44 overflow-hidden">
                        <img src="${escapeHtml(item.img)}" alt="${escapeHtml(item.name)}" class="w-full h-full object-cover">
                        <span class="absolute top-3 left-3 badge-tenant text-xs font-bold px-3 py-1 rounded-full shadow-sm uppercase">
                            Kantin ${escapeHtml(String(item.tenant).toUpperCase())}
                        </span>
                    </div>
                    <div class="p-4">
                        <h3 class="font-bold text-base text-gray-800 dark:text-gray-100 line-clamp-1 mb-1">${escapeHtml(item.name)}</h3>
                        <p class="text-xs text-gray-500 dark:text-gray-400 line-clamp-2 leading-relaxed mb-3">${escapeHtml(item.desc)}</p>
                    </div>
                </div>
                <div class="p-4 pt-0 flex items-center justify-between border-t border-gray-50 dark:border-slate-700 mt-2">
                    <span class="font-bold text-[#ff758f] text-base">Rp ${item.price.toLocaleString('id-ID')}</span>
                    <button onclick="addToCart('${escapeHtml(item.id)}')" class="bg-[#fff0f3] dark:bg-slate-700 text-[#ff758f] hover:bg-[#ff758f] hover:text-white px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center space-x-1.5 shadow-sm">
                        <i class="fa-solid fa-plus"></i>
                        <span>Tambah</span>
                    </button>
                </div>
            `;
            grid.appendChild(card);
        });
    }
}

// Tambah Item ke Keranjang
async function addToCart(menuId) {
    if (window.KNG_STORE) await KNG_STORE.ready();
    const menuList = getStoredMenu();
    const item = menuList.find(m => m.id === menuId);
    if (!item) return;

    let cart = getCart();
    const existingIndex = cart.findIndex(c => c.id === menuId);

    if (existingIndex > -1) {
        cart[existingIndex].qty += 1;
    } else {
        cart.push({ ...item, qty: 1 });
    }

    saveCart(cart);
    alert(`${item.name} berhasil ditambahkan ke keranjang!`);
}

// Filter Berdasarkan Kantin Fakultas
function filterTenant(tenant, btnElement) {
    currentTenant = tenant;
    document.querySelectorAll('.tenant-btn').forEach(btn => btn.classList.remove('active'));
    if (btnElement) btnElement.classList.add('active');
    renderMenu();
}

// Filter Berdasarkan Kategori Menu
function filterCategory(cat, btnElement) {
    currentCategory = cat;
    document.querySelectorAll('.category-btn').forEach(btn => btn.classList.remove('active'));
    if (btnElement) btnElement.classList.add('active');
    renderMenu();
}

// Run On Load
document.addEventListener('DOMContentLoaded', () => {
    if (window.KNG_STORE) KNG_STORE.ready().then(updateCartBadge);
    loadMenu().then(renderMenu).catch(err => {
        const grid = document.getElementById('menu-grid');
        if (grid) grid.innerHTML = '<p class="col-span-full text-center text-sm text-rose-600 py-10">' + escapeHtml(err.message || 'Gagal memuat menu.') + '</p>';
    });
});
