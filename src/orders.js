/** Serialisasi pesanan ke bentuk yang dipakai front-end (sama dengan format lama di localStorage). */
import { formatDate } from './util.js';

export async function loadOrders(db, whereSql, params = [], { admin = false, limit = 200 } = {}) {
  const rows = await db.all(`
    SELECT o.*, c.buyer_name, c.buyer_phone, c.payment_method, c.note, t.name AS tenant_name
    FROM orders o
    JOIN checkouts c ON c.id = o.checkout_id
    JOIN tenants t ON t.id = o.tenant_id
    WHERE ${whereSql}
    ORDER BY o.created_at DESC, o.seq DESC
    LIMIT ${Number(limit)}`, params);
  if (!rows.length) return [];

  const items = await db.all('SELECT * FROM order_items WHERE order_id = ANY($1) ORDER BY id', [rows.map(r => r.id)]);
  const byOrder = new Map();
  for (const it of items) {
    if (!byOrder.has(it.order_id)) byOrder.set(it.order_id, []);
    byOrder.get(it.order_id).push(it);
  }

  return rows.map(r => {
    const o = {
      id: r.id,
      checkoutId: r.checkout_id,
      tenant: r.tenant_id,
      tenantName: r.tenant_name,
      ts: r.created_at,
      date: formatDate(r.created_at),
      name: r.buyer_name,
      payment: r.payment_method,
      status: r.status,
      note: r.note,
      items: (byOrder.get(r.id) || []).map(i => ({ id: String(i.menu_item_id ?? ''), name: i.name, price: i.price, qty: i.qty, tenant: r.tenant_id })),
      summary: { subtotal: r.subtotal, discount: r.discount, total: r.total }
    };
    if (admin) {
      o.phone = r.buyer_phone;
      o.paymentProof = r.proof_file ? `/api/admin/orders/${encodeURIComponent(r.id)}/proof` : null;
      o.statusUpdatedAt = r.status_updated_at ? formatDate(r.status_updated_at) : null;
    }
    return o;
  });
}

export const menuRow = (r) => ({
  id: String(r.id), tenant: r.tenant_id, name: r.name, price: r.price,
  category: r.category, img: r.image, desc: r.description
});
