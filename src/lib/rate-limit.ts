import { createHash } from 'node:crypto';
import { withContext } from './db';
import { ApiError } from './errors';

type RateRow = { allowed: boolean; remaining: number; reset_at: Date };

/**
 * Fixed-window rate limiter persistido no PostgreSQL (funciona entre instâncias).
 * Chaves devem evitar PII em texto puro — e-mails são resumidos com SHA-256.
 */
export async function enforceRateLimit(key: string, limit: number, windowSeconds: number) {
  const windowMs = windowSeconds * 1000;
  const windowStart = new Date(Math.floor(Date.now() / windowMs) * windowMs);
  const row = await withContext({ userId: null, role: 'anon' }, async (client) => {
    const result = await client.query<RateRow>('select * from rate_limit_hit($1, $2, $3, $4)', [
      key.slice(0, 200),
      windowStart,
      windowSeconds,
      limit,
    ]);
    return result.rows[0];
  });
  if (!row?.allowed) {
    const retryAfter = Math.max(1, Math.ceil((new Date(row?.reset_at ?? Date.now() + windowMs).getTime() - Date.now()) / 1000));
    throw new ApiError(
      429,
      'RATE_LIMITED',
      'Muitas tentativas em pouco tempo. Aguarde alguns minutos e tente novamente.',
      { retryAfter },
      { 'Retry-After': String(retryAfter) },
    );
  }
  return row;
}

export function hashedKey(value: string) {
  return createHash('sha256').update(value.trim().toLowerCase()).digest('hex').slice(0, 20);
}
