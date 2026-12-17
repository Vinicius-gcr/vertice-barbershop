import { spawnSync } from 'node:child_process';
import pg from 'pg';

try { process.loadEnvFile('.env.local'); } catch { /* ok */ }

const connectionString = process.env.DIRECT_DATABASE_URL || process.env.DATABASE_URL;
if (!connectionString) {
  console.error('DIRECT_DATABASE_URL não configurada.');
  process.exit(1);
}

const client = new pg.Client({ connectionString });
await client.connect();
try {
  console.log('Recriando schema public...');
  await client.query('drop schema public cascade');
  await client.query('create schema public');
  await client.query('grant usage on schema public to vertice_app');
} finally {
  await client.end();
}

for (const script of ['scripts/migrate.mjs', 'scripts/seed.mjs']) {
  const result = spawnSync(process.execPath, [script], { stdio: 'inherit', env: process.env });
  if (result.status !== 0) process.exit(result.status ?? 1);
}
