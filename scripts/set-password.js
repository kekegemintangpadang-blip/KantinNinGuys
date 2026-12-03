// Pemakaian: npm run set-password -- admin.feb@kantinninguys.com "SandiBaru123"
import { makeConfig } from '../src/config.js';
import { openDb } from '../src/db.js';
import { hashPassword } from '../src/auth.js';

const [email, pw] = process.argv.slice(2);
if (!email || !pw) { console.error('Pemakaian: npm run set-password -- <email> "<sandi baru>"'); process.exit(1); }
if (pw.length < 10) { console.error('Sandi minimal 10 karakter.'); process.exit(1); }
const cfg = makeConfig();
const db = await openDb({ url: cfg.databaseUrl, ssl: cfg.databaseSsl });
const a = await db.get('SELECT id FROM admins WHERE lower(email) = $1', [email.toLowerCase()]);
if (!a) { console.error('Email admin tidak ditemukan.'); await db.close(); process.exit(1); }
await db.run('UPDATE admins SET password_hash = $1 WHERE id = $2', [await hashPassword(pw), a.id]);
await db.run('DELETE FROM sessions WHERE admin_id = $1', [a.id]);
await db.run('DELETE FROM login_attempts');
await db.close();
console.log('Sandi diganti. Semua sesi login akun ini dicabut.');
