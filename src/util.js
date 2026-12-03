import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { HttpError } from './http.js';

export const clean = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

export function intIn(v, min, max, label) {
  const n = typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : v;
  if (!Number.isInteger(n) || n < min || n > max) throw new HttpError(400, `${label} tidak valid.`);
  return n;
}

export const normPhone = (v) => String(v ?? '').replace(/[\s-]/g, '');
export const PHONE_RE = /^(\+62|62|0)8\d{8,12}$/;

const pad = (n) => String(n).padStart(2, '0');
export function idStamp(ts = Date.now()) {
  // tanggal dalam WIB (UTC+7) agar kode pesanan sesuai hari di kampus
  const d = new Date(ts + 7 * 3600 * 1000);
  return String(d.getUTCFullYear()).slice(2) + pad(d.getUTCMonth() + 1) + pad(d.getUTCDate());
}
export const randomDigits = () => String(crypto.randomInt(1000, 10000));
export const formatDate = (ts) => new Date(ts).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' });

/** Buat ID unik "PREFIX-yymmdd-NNNN" yang belum dipakai di tabel. */
export async function uniqueId(db, prefix, table) {
  const sql = `SELECT 1 FROM ${table} WHERE id = $1`;   // table hanya dari kode, bukan input pengguna
  for (let i = 0; i < 50; i++) {
    const id = `${prefix}-${idStamp()}-${randomDigits()}`;
    if (!(await db.get(sql, [id]))) return id;
  }
  return `${prefix}-${idStamp()}-${crypto.randomBytes(3).toString('hex')}`;
}

const SIGS = [
  { type: 'image/jpeg', ext: '.jpg', test: b => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { type: 'image/png', ext: '.png', test: b => b[0] === 0x89 && b.toString('latin1', 1, 4) === 'PNG' },
  { type: 'image/webp', ext: '.webp', test: b => b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP' }
];

/** Validasi data URL gambar (jpeg/png/webp; SVG sengaja ditolak). Mengembalikan {buffer, ext}. */
export function decodeImageDataUrl(dataUrl, maxBytes, label) {
  const m = /^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=\s]+)$/.exec(String(dataUrl || ''));
  if (!m) throw new HttpError(400, `${label} harus berupa gambar JPG, PNG, atau WEBP.`);
  const buffer = Buffer.from(m[2], 'base64');
  if (buffer.length < 32) throw new HttpError(400, `${label} tidak valid.`);
  if (buffer.length > maxBytes) throw new HttpError(413, `${label} terlalu besar (maks. ${Math.round(maxBytes / 1048576)} MB).`);
  const sig = SIGS.find(s => s.test(buffer));
  if (!sig) throw new HttpError(400, `${label} bukan file gambar yang sah.`);
  return { buffer, ext: sig.ext };
}

export function writeImage(dir, { buffer, ext }) {
  fs.mkdirSync(dir, { recursive: true });
  const name = crypto.randomBytes(16).toString('hex') + ext;
  fs.writeFileSync(path.join(dir, name), buffer, { mode: 0o600 });
  return name;
}

export function removeFile(dir, name) {
  if (!name || name.includes('/') || name.includes('\\') || name.startsWith('.')) return;
  try { fs.unlinkSync(path.join(dir, name)); } catch {}
}
