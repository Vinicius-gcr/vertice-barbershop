import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';

try { process.loadEnvFile('.env.local'); } catch { /* usa variáveis do ambiente */ }

const connectionString = process.env.DIRECT_DATABASE_URL || process.env.DATABASE_URL;
if (!connectionString) {
  console.error('DIRECT_DATABASE_URL (ou DATABASE_URL) não configurada.');
  process.exit(1);
}

const migrationsDir = path.join(process.cwd(), 'db', 'migrations');
const client = new pg.Client({ connectionString });

await client.connect();
try {
  await client.query(`
    create table if not exists schema_migrations (
      name text primary key,
      applied_at timestamptz not null default now()
    )
  `);
  const applied = new Set((await client.query('select name from schema_migrations')).rows.map((r) => r.name));
  const files = fs.readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort();
  let count = 0;
  for (const file of files) {
    if (applied.has(file)) continue;
    const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
    console.log(`Aplicando migração ${file}...`);
    await client.query('begin');
    try {
      await client.query(sql);
      await client.query('insert into schema_migrations (name) values ($1)', [file]);
      await client.query('commit');
      count += 1;
    } catch (error) {
      await client.query('rollback');
      throw error;
    }
  }
  console.log(count === 0 ? 'Banco já está atualizado.' : `${count} migração(ões) aplicada(s).`);
} finally {
  await client.end();
}
