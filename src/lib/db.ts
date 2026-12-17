import { Pool, type PoolClient, type QueryResultRow } from 'pg';
import type { AuthContext } from '@/types';

const globalForDb = globalThis as unknown as { __verticePool?: Pool };

export function getPool(): Pool {
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL não configurada.');
  }
  if (!globalForDb.__verticePool) {
    const url = new URL(process.env.DATABASE_URL);
    const isLocal = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
    // Os campos são desmontados de propósito: com `connectionString`, o pg deixa o sslmode da URL
    // vencer, e `sslmode=require` desliga a verificação do certificado do servidor.
    globalForDb.__verticePool = new Pool({
      host: url.hostname,
      port: Number(url.port) || 5432,
      user: decodeURIComponent(url.username),
      password: decodeURIComponent(url.password),
      database: url.pathname.replace(/^\//, ''),
      ssl: isLocal ? undefined : { rejectUnauthorized: true },
      max: Number(process.env.DB_POOL_MAX || 10),
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
      application_name: 'vertice-web',
    });
    globalForDb.__verticePool.on('error', (error) => {
      console.error('[db] idle client error', error.message);
    });
  }
  return globalForDb.__verticePool;
}

/** Executa a função dentro de uma transação com o contexto de RLS aplicado localmente. */
export async function withContext<T>(ctx: AuthContext, fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query('begin');
    await client.query("select set_config('app.user_id', $1, true), set_config('app.user_role', $2, true)", [
      ctx.userId ?? '',
      ctx.role,
    ]);
    const result = await fn(client);
    await client.query('commit');
    return result;
  } catch (error) {
    try {
      await client.query('rollback');
    } catch {
      // conexão já pode estar encerrada
    }
    throw error;
  } finally {
    client.release();
  }
}

export async function rowsAs<T extends QueryResultRow>(
  ctx: AuthContext,
  sql: string,
  params: unknown[] = [],
): Promise<T[]> {
  return withContext(ctx, async (client) => (await client.query<T>(sql, params)).rows);
}

export async function rowAs<T extends QueryResultRow>(
  ctx: AuthContext,
  sql: string,
  params: unknown[] = [],
): Promise<T | null> {
  const rows = await rowsAs<T>(ctx, sql, params);
  return rows[0] ?? null;
}
