import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { makeConfig } from './src/config.js';
import { openDb, seed } from './src/db.js';
import { createApp } from './src/app.js';

const config = makeConfig();
fs.mkdirSync(config.menuDir, { recursive: true });
fs.mkdirSync(config.proofDir, { recursive: true, mode: 0o700 });

const db = await openDb({ url: config.databaseUrl, ssl: config.databaseSsl });
const created = await seed(db);

if (created.length) {
  const file = path.join(config.dataDir, 'AKUN_ADMIN_AWAL.txt');
  const text = 'AKUN ADMIN AWAL (sandi acak). Segera ganti lewat /ganti-sandi.html, lalu HAPUS file ini.\n\n' +
    created.map(c => `${c.email}\t${c.password}`).join('\n') + '\n';
  fs.writeFileSync(file, text, { mode: 0o600 });
  console.log('\n=== Akun admin dibuat (hanya ditampilkan sekali) ===');
  created.forEach(c => console.log(`${c.email.padEnd(34)} ${c.password}`));
  console.log(`Disalin juga ke: ${file}\n`);
}

const server = http.createServer(createApp({ config, db }));
server.requestTimeout = 30000;
server.listen(config.port, config.host, () =>
  console.log(`KantinNinGuys berjalan di http://localhost:${config.port}  (file upload: ${config.dataDir})`));

const stop = () => { server.close(async () => { await db.close().catch(() => {}); process.exit(0); }); setTimeout(() => process.exit(0), 3000).unref(); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
