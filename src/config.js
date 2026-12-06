import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Muat .env sederhana (tanpa dependensi) bila ada
const envFile = path.join(root, '.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

// Di Railway: pakai Volume (bila dipasang) untuk file upload, dan otomatis aktifkan mode di belakang proxy HTTPS.
const onRailway = Boolean(process.env.RAILWAY_ENVIRONMENT || process.env.RAILWAY_PROJECT_ID);

export function makeConfig(overrides = {}) {
  const dataDir = path.resolve(overrides.dataDir || process.env.DATA_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH || path.join(root, 'data'));
  return {
    root,
    port: Number(process.env.PORT) || 3000,
    host: process.env.HOST || '0.0.0.0',
    dataDir,
    databaseUrl: process.env.DATABASE_URL || 'postgres://kantin:kantin@localhost:5432/kantin',
    databaseSsl: process.env.DATABASE_SSL === '1',
    menuDir: path.join(dataDir, 'uploads', 'menu'),      // publik
    proofDir: path.join(dataDir, 'private', 'proofs'),   // privat (hanya admin tenant terkait)
    publicDir: path.join(root, 'public'),
    trustProxy: process.env.TRUST_PROXY ? process.env.TRUST_PROXY === '1' : onRailway,
    cookieSecure: process.env.COOKIE_SECURE ? process.env.COOKIE_SECURE === '1' : onRailway,
    sessionMs: 8 * 60 * 60 * 1000,
    promoMin: 50000,
    promoDiscount: 5000,
    ...overrides
  };
}
