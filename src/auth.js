import crypto from 'node:crypto';

const N = 16384, KEYLEN = 64;

const scrypt = (pw, salt, n) => new Promise((resolve, reject) =>
  crypto.scrypt(pw, salt, KEYLEN, { N: n }, (e, k) => (e ? reject(e) : resolve(k))));

export async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(String(password), salt, N);
  return `scrypt$${N}$${salt.toString('base64')}$${key.toString('base64')}`;
}

// Hash palsu: dipakai agar waktu respons sama walau email tidak terdaftar
let DUMMY = null;
export async function verifyPassword(password, stored) {
  const hash = stored || (DUMMY ||= await hashPassword('dummy'));
  const [alg, n, salt, key] = String(hash).split('$');
  if (alg !== 'scrypt') return false;
  const expected = Buffer.from(key, 'base64');
  const got = await scrypt(String(password), Buffer.from(salt, 'base64'), Number(n));
  return Boolean(stored) && got.length === expected.length && crypto.timingSafeEqual(got, expected);
}

export const newToken = () => crypto.randomBytes(32).toString('base64url');
export const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
