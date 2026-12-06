import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { makeConfig } from './src/config.js';
import { openDb, seed, announceAdmins } from './src/db.js';
import { createApp } from './src/app.js';

const config = makeConfig();
fs.mkdirSync(config.menuDir, { recursive: true });
fs.mkdirSync(config.proofDir, { recursive: true, mode: 0o700 });

// Penyimpanan permanen: foto menu & bukti transfer ada di config.dataDir. Pastikan bisa ditulis.
try {
  const probe = path.join(config.dataDir, '.write-test');
  fs.writeFileSync(probe, 'ok'); fs.unlinkSync(probe);
} catch (e) {
  console.error(`[FATAL] Folder data tidak bisa ditulis: ${config.dataDir} (${e.message}). Periksa Volume / DATA_DIR.`);
  process.exit(1);
}
if ((process.env.RAILWAY_ENVIRONMENT || process.env.RAILWAY_PROJECT_ID) && !process.env.DATA_DIR && !process.env.RAILWAY_VOLUME_MOUNT_PATH) {
  console.warn('[PERINGATAN] Berjalan di Railway TANPA Volume: foto menu & bukti transfer akan HILANG saat restart/redeploy. ' +
    'Tambahkan Volume (mount path /data) di Settings > Volumes.');
} else {
  console.log(`Penyimpanan file permanen: ${config.dataDir}`);
}

const db = await openDb({ url: config.databaseUrl, ssl: config.databaseSsl });
const created = await seed(db);

announceAdmins(created, config.dataDir);

const server = http.createServer(createApp({ config, db }));
server.requestTimeout = 30000;
server.listen(config.port, config.host, () =>
  console.log(`KantinNinGuys berjalan di http://localhost:${config.port}  (file upload: ${config.dataDir})`));

const stop = () => { server.close(async () => { await db.close().catch(() => {}); process.exit(0); }); setTimeout(() => process.exit(0), 3000).unref(); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
