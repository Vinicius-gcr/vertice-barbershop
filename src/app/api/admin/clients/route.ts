import { route, ok, created, parseBody, getSearchParams, paginationFrom } from '@/lib/api';
import { requireAuth } from '@/lib/auth';
import { withContext } from '@/lib/db';
import { writeAudit } from '@/lib/audit';
import { clientSchema } from '@/lib/validation';
import { CLIENT_LIST_SELECT, mapClient, clientConflict, type ClientRow } from '@/lib/admin-clients';
import type { AdminClient, AdminListResponse } from '@/types/admin';

export const GET = route(async (req) => {
  const auth = await requireAuth(['admin']);
  const params = getSearchParams(req);
  const q = (params.get('q') || '').trim().slice(0, 80);
  const { page, pageSize, offset } = paginationFrom(req, 20, 100);

  const data = await withContext(auth, async (client) => {
    const conditions: string[] = [];
    const values: unknown[] = [];
    if (q) {
      const like = `%${q.replace(/[%_\\]/g, '\\$&')}%`;
      values.push(like);
      conditions.push(`(c.name ilike $1 or c.email ilike $1 or c.phone ilike $1)`);
    }
    const where = conditions.length ? `where ${conditions.join(' and ')}` : '';
    const countRes = await client.query<{ count: number }>(`select count(*)::int as count from clients c ${where}`, values);
    const total = countRes.rows[0]?.count ?? 0;
    const listRes = await client.query<ClientRow>(
      `${CLIENT_LIST_SELECT} ${where} order by c.name asc limit ${pageSize} offset ${offset}`,
      values,
    );
    const response: AdminListResponse<AdminClient> = {
      items: listRes.rows.map(mapClient),
      pagination: { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) },
    };
    return response;
  });

  return ok(data);
});

export const POST = route(async (req) => {
  const auth = await requireAuth(['admin']);
  const input = await parseBody(req, clientSchema);

  try {
    const client = await withContext(auth, async (db) => {
      const inserted = await db.query<{ id: string }>(
        `insert into clients (name, email, phone, notes) values ($1, $2, $3, $4) returning id`,
        [input.name, input.email ?? null, input.phone ?? null, input.notes ?? null],
      );
      const id = inserted.rows[0].id;
      await writeAudit(db, auth, {
        action: 'client.created',
        entityType: 'client',
        entityId: id,
        metadata: { name: input.name },
      });
      const row = await db.query<ClientRow>(`${CLIENT_LIST_SELECT} where c.id = $1`, [id]);
      return mapClient(row.rows[0]);
    });
    return created({ client });
  } catch (error) {
    const mapped = clientConflict(error);
    if (mapped) throw mapped;
    throw error;
  }
});
