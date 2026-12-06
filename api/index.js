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
  const app = await getHandler();
  return app(req, res);
}