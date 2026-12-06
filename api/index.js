import fs from 'node:fs';
import { makeConfig } from '../src/config.js';
import { openDb, seed } from '../src/db.js';
import { createApp } from '../src/app.js';

let handlerPromise;

async function getHandler() {
  if (!handlerPromise) {
    handlerPromise = (async () => {
      const config = makeConfig({
        dataDir: process.env.DATA_DIR || '/tmp/kantin-data'
      });
      fs.mkdirSync(config.menuDir, { recursive: true });
      fs.mkdirSync(config.proofDir, { recursive: true, mode: 0o700 });

      const db = await openDb({
        url: config.databaseUrl,
        ssl: config.databaseSsl,
        max: 3
      });
      await seed(db);
      return createApp({ config, db });
    })().catch((err) => {
      handlerPromise = null;
      throw err;
    });
  }
  return handlerPromise;
}

export default async function handler(req, res) {
  const u = new URL(req.url, 'http://localhost');
  const apiPath = u.searchParams.get('__path');
  const uploadPath = u.searchParams.get('__upload');

  if (apiPath !== null) {
    u.searchParams.delete('__path');
    const qs = u.searchParams.toString();
    req.url = '/api/' + apiPath + (qs ? '?' + qs : '');
  } else if (uploadPath !== null) {
    u.searchParams.delete('__upload');
    const qs = u.searchParams.toString();
    req.url = '/uploads/' + uploadPath + (qs ? '?' + qs : '');
  }

  const app = await getHandler();
  return app(req, res);
}
