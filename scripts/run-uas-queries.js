// Menjalankan semua query di database/02_query_uas.sql dan mencetak hasilnya.
// Dipakai untuk memastikan TIDAK ADA query yang error sebelum dikumpulkan (query error = nilai 0).
// Pemakaian: npm run uas-queries
import fs from 'node:fs';
import path from 'node:path';
import { makeConfig } from '../src/config.js';
import { openDb } from '../src/db.js';

/** Pecah file query menjadi [{ no, komponen, judul, sql }]. */
export function parseQueries(text) {
  const parts = text.split(/^-- \[QUERY (\d+)\] (.+)$/m);   // [pembuka, no, komponen, isi, no, komponen, isi, ...]
  const out = [];
  for (let i = 1; i < parts.length; i += 3) {
    const body = parts[i + 2];
    const judul = (body.match(/^-- JUDUL\s*:\s*(.+)$/m) || [, ''])[1].trim();
    const afterMasalah = body.split(/^-- MASALAH.*$/m)[1] || '';
    const sql = afterMasalah.split(/^-- HASIL/m)[0].split('\n').filter(l => !l.trim().startsWith('--')).join('\n').trim();
    out.push({ no: Number(parts[i]), komponen: parts[i + 1].trim(), judul, sql });
  }
  return out;
}

if (process.argv[1] && process.argv[1].endsWith('run-uas-queries.js')) {   // hanya jalan bila dipanggil langsung
  const cfg = makeConfig();
  const queries = parseQueries(fs.readFileSync(path.join(cfg.root, 'database', '02_query_uas.sql'), 'utf8'));
  const db = await openDb({ url: cfg.databaseUrl, ssl: cfg.databaseSsl });
  let gagal = 0;
  try {
    for (const q of queries) {
      console.log(`\n[QUERY ${q.no}] ${q.komponen} - ${q.judul}`);
      try {
        const rows = await db.all(q.sql);
        if (rows.length) console.table(rows); else { console.log('(0 baris) -> query ini tidak menghasilkan output!'); gagal++; }
      } catch (e) { console.log('ERROR:', e.message); gagal++; }
    }
  } finally { await db.close(); }
  console.log(`\nSelesai: ${queries.length} query, ${gagal} bermasalah.`);
  process.exitCode = gagal ? 1 : 0;
}
