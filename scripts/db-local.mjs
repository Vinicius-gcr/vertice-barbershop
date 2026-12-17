import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const action = process.argv[2] || 'status';
const pgBin = process.env.PG_BIN || 'C:\\Users\\Administrator\\.tools\\pgsql\\bin';
const dataDir = path.resolve('.pgdata');
const port = process.env.PG_PORT || '54329';
const exe = (name) => path.join(pgBin, process.platform === 'win32' ? `${name}.exe` : name);

if (!fs.existsSync(dataDir)) {
  console.error('Cluster local não encontrado em .pgdata. Consulte o README (Seção Banco local).');
  process.exit(1);
}

if (action === 'start') {
  const result = spawnSync(exe('pg_ctl'), ['start', '-D', dataDir, '-l', path.join(dataDir, 'server.log'), '-o', `-p ${port}`, '-w'], {
    stdio: 'inherit',
  });
  process.exit(result.status ?? 1);
}

if (action === 'stop') {
  const result = spawnSync(exe('pg_ctl'), ['stop', '-D', dataDir, '-m', 'fast', '-w'], { stdio: 'inherit' });
  process.exit(result.status ?? 1);
}

const result = spawnSync(exe('pg_ctl'), ['status', '-D', dataDir], { stdio: 'inherit' });
process.exit(result.status ?? 0);
