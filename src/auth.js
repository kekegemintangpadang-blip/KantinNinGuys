import crypto from 'node:crypto';

const N = 16384, KEYLEN = 64;

const scrypt = (pw, salt, n) => new Promise((resolve, reject) =>
  crypto.scrypt(pw, salt, KEYLEN, { N: n, maxmem: 64 * 1024 * 1024 }, (e, k) => (e ? reject(e) : resolve(k))));

export async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(String(password), salt, N);
  return `scrypt$${N}$${salt.toString('base64')}$${key.toString('base64')}`;
}

// Hash palsu: dipakai agar waktu respons sama walau email tidak terdaftar
let DUMMY = null;
export async function verifyPassword(password, stored) {
  if (!stored) { DUMMY ||= await hashPassword('dummy'); stored = DUMMY; await verifyPassword(password, stored); return false; }
  const [alg, n, salt, hash] = String(stored).split('$');
  if (alg !== 'scrypt') return false;
  const expected = Buffer.from(hash, 'base64');
  const got = await scrypt(String(password), Buffer.from(salt, 'base64'), Number(n));
  return got.length === expected.length && crypto.timingSafeEqual(got, expected);
}

export function randomPassword() {
  // 16 karakter, tanpa karakter yang mudah tertukar (0/O, 1/l/I)
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  let s = '';
  for (const b of crypto.randomBytes(16)) s += abc[b % abc.length];
  return s;
}

export const newToken = () => crypto.randomBytes(32).toString('base64url');
export const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
