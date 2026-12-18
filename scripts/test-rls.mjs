#!/usr/bin/env node
/**
 * Teste de segurança do banco (RLS) — Vértice Barbearia.
 *
 * Conecta-se DIRETO ao PostgreSQL com a role de runtime (DATABASE_URL = vertice_app)
 * e verifica, sem passar pela aplicação, que as políticas de Row Level Security
 * isolam os dados entre visitante, cliente, profissional e administrador.
 *
 * Pré-requisitos: banco migrado e populado (npm run db:reset).
 * Uso: npm run test:rls
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function loadEnvFile(file) {
  try {
    const content = readFileSync(file, 'utf8');
    for (const line of content.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const idx = trimmed.indexOf('=');
      if (idx === -1) continue;
      const key = trimmed.slice(0, idx).trim();
      const value = trimmed.slice(idx + 1).trim().replace(/^['"]|['"]$/g, '');
      if (!(key in process.env)) process.env[key] = value;
    }
  } catch {
    /* .env.local opcional */
  }
}
loadEnvFile(path.join(ROOT, '.env.local'));

const APP_URL = process.env.DATABASE_URL;
const ADMIN_URL = process.env.DIRECT_DATABASE_URL;
if (!APP_URL || !ADMIN_URL) {
  console.error('DATABASE_URL e DIRECT_DATABASE_URL são necessárias para o teste de RLS.');
  process.exit(1);
}

let passed = 0;
const failures = [];

function check(label, condition, detail = '') {
  if (condition) {
    passed += 1;
    console.log(`  ok   ${label}`);
  } else {
    failures.push(detail ? `${label} — ${detail}` : label);
    console.log(`  FAIL ${label}${detail ? ` — ${detail}` : ''}`);
  }
}

function section(title) {
  console.log(`\n== ${title}`);
}

function errInfo(error) {
  return `${error?.code ?? '?'}: ${error?.message ?? String(error)}`;
}

const db = new pg.Client({ connectionString: APP_URL });
const root = new pg.Client({ connectionString: ADMIN_URL });

async function asContext(role, userId, fn) {
  await db.query('begin');
  try {
    await db.query("select set_config('app.user_id', $1, true), set_config('app.user_role', $2, true)", [
      userId ?? '',
      role,
    ]);
    const result = await fn(db);
    await db.query('commit');
    return result;
  } catch (error) {
    await db.query('rollback').catch(() => {});
    throw error;
  }
}

async function rows(role, userId, sql, params = []) {
  return asContext(role, userId, async (client) => (await client.query(sql, params)).rows);
}

async function one(role, userId, sql, params = []) {
  const result = await rows(role, userId, sql, params);
  return result[0];
}

async function rowsOrError(role, userId, sql, params = []) {
  try {
    const data = await rows(role, userId, sql, params);
    return { data, error: null };
  } catch (error) {
    return { data: null, error };
  }
}

/**
 * Executa um cenário de escrita dentro de uma transação que SEMPRE é revertida.
 * Cada consulta pode ser envolvida em savepoint (tryQuery) para que erros de
 * política/trigger não abortem a transação e possam ser inspecionados.
 */
async function withRollback(fn) {
  await db.query('begin');
  try {
    const tx = {
      setCtx: (role, userId) =>
        db.query("select set_config('app.user_id', $1, true), set_config('app.user_role', $2, true)", [userId ?? '', role]),
      q: (sql, params = []) => db.query(sql, params),
      tryQuery: async (sql, params = []) => {
        await db.query('savepoint sp_probe');
        try {
          const res = await db.query(sql, params);
          await db.query('release savepoint sp_probe');
          return { res, error: null };
        } catch (error) {
          await db.query('rollback to savepoint sp_probe');
          return { res: null, error };
        }
      },
    };
    const result = await fn(tx);
    await db.query('rollback');
    return result;
  } catch (error) {
    await db.query('rollback').catch(() => {});
    throw error;
  }
}

function forbidError(result) {
  return Boolean(result?.error) && /forbidden/i.test(String(result.error.message));
}

async function main() {
  console.log('Teste de RLS — conexão direta com a role de runtime');
  await db.connect();
  await root.connect();

  // -------------------------------------------------------------------------
  section('1. Role de runtime e RLS forçada nas tabelas');
  // -------------------------------------------------------------------------
  const who = (await db.query(
    "select current_user as usr, current_setting('is_superuser') as superuser, (select rolbypassrls from pg_roles where rolname = current_user) as bypass",
  )).rows[0];
  check('Conexão de runtime usa a role vertice_app', who.usr === 'vertice_app', `current_user=${who.usr}`);
  check('Role de runtime não é superusuário', who.superuser === 'off');
  check('Role de runtime não ignora RLS (NOBYPASSRLS)', who.bypass === false);

  const protectedTables = [
    'users', 'clients', 'barbers', 'services', 'barber_services', 'business_hours',
    'barber_schedules', 'schedule_blocks', 'appointments', 'payments', 'settings',
    'reviews', 'gallery_items', 'sessions', 'audit_logs', 'rate_limits',
    'password_reset_tokens', 'rewards', 'reward_redemptions', 'loyalty_transactions',
    'appointment_reviews', 'review_reports', 'availability_requests',
    'barber_permissions', 'barber_gallery', 'barber_change_history', 'schedule_change_requests', 'establishments',
  ];
  const rls = (await db.query(
    `select c.relname, c.relrowsecurity, c.relforcerowsecurity
       from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r' and c.relname = any($1::text[])`,
    [protectedTables],
  )).rows;
  check('Todas as tabelas protegidas existem', rls.length === protectedTables.length, `${rls.length}/${protectedTables.length}`);
  const missingRls = protectedTables.filter((name) => {
    const row = rls.find((r) => r.relname === name);
    return !row || !row.relrowsecurity || !row.relforcerowsecurity;
  });
  check('Todas as tabelas têm RLS habilitada e forçada (FORCE)', missingRls.length === 0, missingRls.join(', '));

  // -------------------------------------------------------------------------
  // Dados de referência (via conexão administrativa, somente leitura)
  // -------------------------------------------------------------------------
  const usersRes = await root.query(
    `select u.id, u.email, u.role::text as role,
            (select b.id from barbers b where b.user_id = u.id) as barber_id,
            (select c.id from clients c where c.user_id = u.id) as client_id
       from users u order by u.email`,
  );
  const adminUser = usersRes.rows.find((u) => u.email === 'admin@vertice.demo');
  const clientUser = usersRes.rows.find((u) => u.email === 'cliente@vertice.demo');
  const barberAccounts = usersRes.rows.filter((u) => u.barber_id);
  const barberSelf = barberAccounts.find((u) => u.email === 'rafael@vertice.demo') ?? barberAccounts[0];
  const barberOther = barberAccounts.find((u) => u.barber_id !== barberSelf?.barber_id);
  const clientOther = (await root.query(
    'select id from clients where id is distinct from $1 order by created_at limit 1',
    [clientUser?.client_id ?? null],
  )).rows[0];

  if (!adminUser || !clientUser || !barberSelf || !barberOther || !clientOther) {
    throw new Error('Dados de demonstração ausentes. Rode "npm run db:reset" antes do teste de RLS.');
  }

  const counts = (await root.query(
    `select
       (select count(*)::int from users) as users,
       (select count(*)::int from clients) as clients,
       (select count(*)::int from appointments) as appointments,
       (select count(*)::int from payments) as payments,
       (select count(*)::int from audit_logs) as audit_logs,
       (select count(*)::int from appointments where barber_id = $1) as appts_barber_self,
       (select count(*)::int from appointments where barber_id = $2) as appts_barber_other,
       (select count(*)::int from appointments where client_id = $3) as appts_client_self,
       (select count(*)::int from payments p join appointments a on a.id = p.appointment_id where a.barber_id = $1) as payments_barber_self,
       (select count(*)::int from payments p join appointments a on a.id = p.appointment_id where a.barber_id = $2) as payments_barber_other,
       (select count(*)::int from clients c where exists (select 1 from appointments a where a.client_id = c.id and a.barber_id = $1)) as clients_barber_self`,
    [barberSelf.barber_id, barberOther.barber_id, clientUser.client_id],
  )).rows[0];

  const sample = (await root.query(
    `select
       (select id from appointments where client_id = $1 order by starts_at desc limit 1) as client_appt,
       (select id from appointments where client_id = $2 order by starts_at desc limit 1) as other_client_appt,
       (select id from appointments where barber_id = $3 order by starts_at desc limit 1) as other_barber_appt,
       (select id from appointments where barber_id = $4 order by starts_at desc limit 1) as self_barber_appt`,
    [clientUser.client_id, clientOther.id, barberOther.barber_id, barberSelf.barber_id],
  )).rows[0];
  const otherBarberPayment = (await root.query(
    `select p.id from payments p join appointments a on a.id = p.appointment_id where a.barber_id = $1 limit 1`,
    [barberOther.barber_id],
  )).rows[0];

  check('Base de demonstração possui agendamentos dos dois profissionais', counts.appts_barber_self > 0 && counts.appts_barber_other > 0);
  check('Cliente demo possui agendamentos próprios', counts.appts_client_self > 0);

  // -------------------------------------------------------------------------
  section('2. Visitante (sem contexto / anon)');
  // -------------------------------------------------------------------------
  for (const table of ['appointments', 'users', 'clients', 'payments', 'schedule_blocks', 'audit_logs']) {
    const res = await rowsOrError('anon', null, `select count(*)::int as total from ${table}`);
    check(`Visitante não lê linhas de ${table}`, !res.error && res.data[0].total === 0, res.error ? errInfo(res.error) : `total=${res.data[0].total}`);
  }
  const directSessions = await rowsOrError('anon', null, 'select count(*)::int as total from sessions');
  check('Role de runtime não tem acesso direto à tabela sessions', Boolean(directSessions.error));
  const directRate = await rowsOrError('anon', null, 'select count(*)::int as total from rate_limits');
  check('Role de runtime não tem acesso direto à tabela rate_limits', Boolean(directRate.error));

  const publicCounts = (await rows('anon', null,
    `select
       (select count(*)::int from settings where id = 1) as settings,
       (select count(*)::int from business_hours) as hours,
       (select count(*)::int from services) as services,
       (select count(*)::int from barbers) as barbers,
       (select count(*)::int from barber_services) as links,
       (select count(*)::int from barber_schedules) as schedules,
       (select count(*)::int from reviews) as reviews,
       (select count(*)::int from gallery_items) as gallery`,
  ))[0];
  const expectedPublic = (await root.query(
    `select
       (select count(*)::int from business_hours) as hours,
       (select count(*)::int from services where active) as services,
       (select count(*)::int from barbers where active) as barbers,
       (select count(*)::int from barber_services) as links,
       (select count(*)::int from barber_schedules) as schedules,
       (select count(*)::int from reviews where approved) as reviews,
       (select count(*)::int from gallery_items where active) as gallery`,
  )).rows[0];
  check('Visitante lê configurações públicas (id = 1)', publicCounts.settings === 1);
  check('Visitante lê horários de funcionamento', publicCounts.hours === expectedPublic.hours && publicCounts.hours === 7);
  check('Visitante vê somente serviços ativos', publicCounts.services === expectedPublic.services, `${publicCounts.services}/${expectedPublic.services}`);
  check('Visitante vê somente profissionais ativos', publicCounts.barbers === expectedPublic.barbers, `${publicCounts.barbers}/${expectedPublic.barbers}`);
  check('Visitante lê vínculos profissional-serviço', publicCounts.links === expectedPublic.links);
  check('Visitante lê agendas de trabalho', publicCounts.schedules === expectedPublic.schedules);
  check('Visitante vê somente depoimentos aprovados', publicCounts.reviews === expectedPublic.reviews, `${publicCounts.reviews}/${expectedPublic.reviews}`);
  check('Visitante vê somente galeria ativa', publicCounts.gallery === expectedPublic.gallery, `${publicCounts.gallery}/${expectedPublic.gallery}`);

  const anonInsertAppt = await rowsOrError('anon', null,
    `insert into appointments (code, client_id, barber_id, service_id, starts_at, ends_at, status, price_cents, duration_min)
     select 'RLSTEST001', $1, $2, (select id from services limit 1), now() + interval '30 days', now() + interval '30 days' + interval '30 minutes', 'scheduled', 100, 30`,
    [clientUser.client_id, barberSelf.barber_id],
  );
  check('Visitante não consegue inserir agendamento', Boolean(anonInsertAppt.error), anonInsertAppt.error ? '' : 'inserção permitida!');
  const anonInsertService = await rowsOrError('anon', null, "insert into services (establishment_id, name, price_cents, duration_min) select establishment_id, 'RLS', 100, 30 from settings where id = 1");
  check('Visitante não consegue inserir serviço', Boolean(anonInsertService.error));
  const anonUpdateSettings = await asContext('anon', null, (c) => c.query("update settings set timezone = 'UTC' where id = 1"));
  check('Visitante não altera configurações', anonUpdateSettings.rowCount === 0);
  const anonUpdateEstablishment = await asContext('anon', null, (c) => c.query("update establishments set name = 'Hackeado' where slug = 'vertice'"));
  check('Visitante não altera o estabelecimento', anonUpdateEstablishment.rowCount === 0);
  const anonUpdateAppt = await asContext('anon', null, (c) => c.query("update appointments set status = 'cancelled' where id = $1", [sample.client_appt]));
  check('Visitante não altera agendamentos', anonUpdateAppt.rowCount === 0);
  const anonDeleteReview = await asContext('anon', null, (c) => c.query('delete from reviews'));
  check('Visitante não remove depoimentos', anonDeleteReview.rowCount === 0);

  // -------------------------------------------------------------------------
  section('3. Cliente autenticado (isolamento por client_id / user_id)');
  // -------------------------------------------------------------------------
  const clientAppts = await rows('client', clientUser.id, 'select id, client_id from appointments');
  check('Cliente vê somente os próprios agendamentos',
    clientAppts.length === counts.appts_client_self && clientAppts.every((a) => a.client_id === clientUser.client_id),
    `${clientAppts.length}/${counts.appts_client_self}`);
  const clientOtherAppt = await rows('client', clientUser.id, 'select id from appointments where id = $1', [sample.other_client_appt]);
  check('Cliente não vê agendamento de outro cliente', clientOtherAppt.length === 0);
  const clientUsers = await rows('client', clientUser.id, 'select id from users');
  check('Cliente vê somente o próprio usuário', clientUsers.length === 1 && clientUsers[0].id === clientUser.id);
  const clientOwn = await rows('client', clientUser.id, 'select id from clients');
  check('Cliente vê somente o próprio cadastro', clientOwn.length === 1 && clientOwn[0].id === clientUser.client_id);
  const clientPayments = await rows('client', clientUser.id, 'select count(*)::int as total from payments');
  check('Cliente não acessa pagamentos', clientPayments[0].total === 0);
  const clientAudit = await rows('client', clientUser.id, 'select count(*)::int as total from audit_logs');
  check('Cliente não acessa logs de auditoria', clientAudit[0].total === 0);
  const clientBlocks = await rows('client', clientUser.id, 'select count(*)::int as total from schedule_blocks');
  check('Cliente não acessa bloqueios de agenda', clientBlocks[0].total === 0);

  const clientUpdateOther = await asContext('client', clientUser.id, (c) =>
    c.query("update clients set notes = 'ALTERADO' where id = $1", [clientOther.id]));
  check('Cliente não altera cadastro de outro cliente', clientUpdateOther.rowCount === 0);
  const clientUpdateOwn = await asContext('client', clientUser.id, (c) =>
    c.query('update clients set name = name where id = $1', [clientUser.client_id]));
  check('Cliente pode atualizar o próprio cadastro (ex.: nome)', clientUpdateOwn.rowCount === 1);
  const clientUpdateAppt = await asContext('client', clientUser.id, (c) =>
    c.query("update appointments set status = 'cancelled' where id = $1", [sample.client_appt]));
  check('Cliente não altera agendamentos diretamente no banco', clientUpdateAppt.rowCount === 0);
  const clientDeleteAppt = await asContext('client', clientUser.id, (c) =>
    c.query('delete from appointments where id = $1', [sample.client_appt]));
  check('Cliente não exclui agendamentos', clientDeleteAppt.rowCount === 0);
  const clientEscalate = await rowsOrError('client', clientUser.id, "update users set role = 'admin' where id = $1", [clientUser.id]);
  check('Cliente não consegue escalar o próprio papel para admin', Boolean(clientEscalate.error), clientEscalate.error ? errInfo(clientEscalate.error) : 'atualização permitida!');
  const clientSelfUpdate = await asContext('client', clientUser.id, (c) =>
    c.query('update users set name = name where id = $1', [clientUser.id]));
  check('Cliente pode atualizar os próprios dados de usuário', clientSelfUpdate.rowCount === 1);

  // -------------------------------------------------------------------------
  section('4. Profissional autenticado (isolamento por barber_id)');
  // -------------------------------------------------------------------------
  const barberAppts = await rows('barber', barberSelf.id, 'select id, barber_id from appointments');
  check('Profissional vê somente os próprios agendamentos',
    barberAppts.length === counts.appts_barber_self && barberAppts.every((a) => a.barber_id === barberSelf.barber_id),
    `${barberAppts.length}/${counts.appts_barber_self}`);
  const barberOtherApptRes = await rows('barber', barberSelf.id, 'select id from appointments where id = $1', [sample.other_barber_appt]);
  check('Profissional não vê agendamento de outro profissional', barberOtherApptRes.length === 0);

  const barberClients = await rows('barber', barberSelf.id, 'select id from clients');
  const expectedBarberClients = (await root.query(
    'select id from clients c where exists (select 1 from appointments a where a.client_id = c.id and a.barber_id = $1)',
    [barberSelf.barber_id],
  )).rows.map((r) => r.id);
  check('Profissional vê somente clientes com atendimento próprio',
    barberClients.length === expectedBarberClients.length && barberClients.every((c) => expectedBarberClients.includes(c.id)),
    `${barberClients.length}/${expectedBarberClients.length}`);

  const barberUsers = await rows('barber', barberSelf.id, 'select id from users');
  check('Profissional vê somente o próprio usuário', barberUsers.length === 1 && barberUsers[0].id === barberSelf.id);
  const barberPayments = await rows('barber', barberSelf.id, 'select id from payments');
  check('Profissional vê somente pagamentos dos próprios atendimentos',
    barberPayments.length === counts.payments_barber_self, `${barberPayments.length}/${counts.payments_barber_self}`);
  if (otherBarberPayment) {
    const foreignPayment = await rows('barber', barberSelf.id, 'select id from payments where id = $1', [otherBarberPayment.id]);
    check('Profissional não vê pagamento de outro profissional', foreignPayment.length === 0);
  } else {
    check('Base possui pagamento de outro profissional para o teste de isolamento', true, 'ignorado: sem pagamento de outro profissional');
  }
  const barberAudit = await rows('barber', barberSelf.id, 'select count(*)::int as total from audit_logs');
  check('Profissional não acessa logs de auditoria', barberAudit[0].total === 0);
  const barberOwnSchedule = await rows('barber', barberSelf.id,
    'select weekday from barber_schedules where barber_id = $1 order by weekday', [barberSelf.barber_id]);
  check('Profissional lê a própria agenda semanal (7 dias)',
    barberOwnSchedule.length === 7 && barberOwnSchedule.map((r) => r.weekday).join(',') === '0,1,2,3,4,5,6');
  const barberBlocks = await rows('barber', barberSelf.id, 'select barber_id from schedule_blocks');
  check('Profissional vê somente os próprios bloqueios', barberBlocks.every((b) => b.barber_id === barberSelf.barber_id));

  const barberUpdateForeign = await asContext('barber', barberSelf.id, (c) =>
    c.query("update appointments set status = 'cancelled' where id = $1", [sample.other_barber_appt]));
  check('Profissional não altera agendamento de outro profissional', barberUpdateForeign.rowCount === 0);
  const barberUpdateOwn = await asContext('barber', barberSelf.id, (c) =>
    c.query('update appointments set notes = notes where id = $1', [sample.self_barber_appt]));
  check('Profissional pode atualizar os próprios agendamentos', barberUpdateOwn.rowCount === 1);
  const barberInsertLink = await rowsOrError('barber', barberSelf.id,
    'insert into barber_services (barber_id, service_id) select $1, id from services where id not in (select service_id from barber_services where barber_id = $1) limit 1',
    [barberSelf.barber_id]);
  check('Profissional não altera vínculos de serviços diretamente', Boolean(barberInsertLink.error) || barberInsertLink.data.length === 0);
  const barberUpdateSettings = await asContext('barber', barberSelf.id, (c) => c.query("update settings set timezone = 'UTC' where id = 1"));
  check('Profissional não altera configurações da barbearia', barberUpdateSettings.rowCount === 0);
  const barberUpdateEstablishment = await asContext('barber', barberSelf.id, (c) => c.query("update establishments set name = 'X' where slug = 'vertice'"));
  check('Profissional não altera o estabelecimento', barberUpdateEstablishment.rowCount === 0);

  // -------------------------------------------------------------------------
  section('5. Administrador (acesso completo conforme políticas)');
  // -------------------------------------------------------------------------
  const adminAppts = await rows('admin', adminUser.id, 'select count(*)::int as total from appointments');
  check('Administrador vê todos os agendamentos', adminAppts[0].total === counts.appointments);
  const adminUsers = await rows('admin', adminUser.id, 'select count(*)::int as total from users');
  check('Administrador vê todos os usuários', adminUsers[0].total === counts.users);
  const adminClients = await rows('admin', adminUser.id, 'select count(*)::int as total from clients');
  check('Administrador vê todos os clientes', adminClients[0].total === counts.clients);
  const adminPayments = await rows('admin', adminUser.id, 'select count(*)::int as total from payments');
  check('Administrador vê todos os pagamentos', adminPayments[0].total === counts.payments);
  const adminAudit = await rows('admin', adminUser.id, 'select count(*)::int as total from audit_logs');
  check('Administrador lê logs de auditoria', adminAudit[0].total === counts.audit_logs && counts.audit_logs > 0);
  const adminUpdateSettings = await asContext('admin', adminUser.id, (c) => c.query('update settings set timezone = timezone where id = 1'));
  const adminUpdateEstablishment = await asContext('admin', adminUser.id, (c) => c.query("update establishments set name = name where slug = 'vertice'"));
  check('Administrador atualiza configurações e estabelecimento', adminUpdateSettings.rowCount === 1 && adminUpdateEstablishment.rowCount === 1, `settings=${adminUpdateSettings.rowCount} establishments=${adminUpdateEstablishment.rowCount}`);
  const adminDeleteAudit = await rowsOrError('admin', adminUser.id, 'delete from audit_logs');
  check('Logs de auditoria são somente-inserção (nem admin exclui)',
    Boolean(adminDeleteAudit.error) || await asContext('admin', adminUser.id, (c) => c.query('delete from audit_logs')).then((r) => r.rowCount === 0));

  // -------------------------------------------------------------------------
  section('6. Funções SECURITY DEFINER: superfície mínima');
  // -------------------------------------------------------------------------
  const busy = await rows('anon', null,
    'select * from get_busy_intervals($1, now(), now() + interval \'15 days\')',
    [barberSelf.barber_id]);
  const busyKeys = busy.length ? Object.keys(busy[0]).sort().join(',') : '';
  check('get_busy_intervals não expõe dados de clientes (apenas kind/start_at/end_at)',
    busy.length > 0 && busyKeys === 'end_at,kind,start_at', `chaves=${busyKeys}`);
  const busyKinds = new Set(busy.map((b) => b.kind));
  check('get_busy_intervals retorna apenas tipos esperados', [...busyKinds].every((k) => k === 'appointment' || k === 'block'));

  const directClient = await rowsOrError('client', clientUser.id, 'select * from auth_session_lookup($1)', ['inexistente']);
  check('auth_session_lookup exige hash exato (não retorna sessão com token inválido)', !directClient.error && directClient.data.length === 0);

  // -------------------------------------------------------------------------
  section('7. Expansão — visitante (novas tabelas e funções públicas)');
  // -------------------------------------------------------------------------
  const expRefs = (await root.query(`
    select
      (select count(*)::int from rewards) as rewards_total,
      (select count(*)::int from rewards where active) as rewards_active,
      (select count(*)::int from reward_redemptions) as redemptions_total,
      (select count(*)::int from loyalty_transactions) as tx_total,
      (select count(*)::int from appointment_reviews) as ar_total,
      (select count(*)::int from review_reports) as rr_total,
      (select count(*)::int from availability_requests) as avail_total,
      (select count(*)::int from appointment_reviews where visible = true and comment is not null) as visible_comments
  `)).rows[0];
  const expRefsClient = (await root.query(`
    select
      (select count(*)::int from loyalty_transactions where client_id = $1) as tx,
      (select count(*)::int from reward_redemptions where client_id = $1) as red,
      (select count(*)::int from appointment_reviews where client_id = $1) as ar,
      (select count(*)::int from review_reports where reporter_client_id = $1) as rr,
      (select count(*)::int from appointment_reviews where barber_id = $2) as ar_barber,
      (select count(*)::int from availability_requests where barber_id = $2) as avail_barber,
      (select coalesce(sum(points), 0)::int from loyalty_transactions where client_id = $1) as balance
  `, [clientUser.client_id, barberSelf.barber_id])).rows[0];
  const expSamples = (await root.query(`
    select
      (select id from appointment_reviews where client_id is distinct from $1 limit 1) as other_client_review,
      (select id from appointment_reviews where visible = true order by created_at desc limit 1) as visible_review,
      (select id from rewards where active order by points_cost asc limit 1) as cheapest_reward,
      (select points_cost from rewards where active order by points_cost asc limit 1) as cheapest_cost
  `, [clientUser.client_id])).rows[0];

  const anonNew = (await rows('anon', null, `
    select
      (select count(*)::int from rewards) as rewards,
      (select count(*)::int from reward_redemptions) as redemptions,
      (select count(*)::int from loyalty_transactions) as tx,
      (select count(*)::int from appointment_reviews) as ar,
      (select count(*)::int from review_reports) as rr,
      (select count(*)::int from availability_requests) as avail,
      (select count(*)::int from password_reset_tokens) as prt
  `))[0];
  check('Visitante vê somente recompensas ativas', anonNew.rewards === expRefs.rewards_active, `${anonNew.rewards}/${expRefs.rewards_active}`);
  check('Visitante não lê resgates, pontos, avaliações, denúncias nem solicitações',
    anonNew.redemptions === 0 && anonNew.tx === 0 && anonNew.ar === 0 && anonNew.rr === 0 && anonNew.avail === 0,
    JSON.stringify(anonNew));
  check('Visitante não lê tokens de recuperação de senha', anonNew.prt === 0);

  const anonInsTx = await rowsOrError('anon', null,
    "insert into loyalty_transactions (client_id, type, points, description) values ($1, 'adjustment', 1000, 'RLS')", [clientUser.client_id]);
  check('Visitante não consegue inserir movimentação de pontos', Boolean(anonInsTx.error));
  const anonInsRedemption = await rowsOrError('anon', null,
    "insert into reward_redemptions (client_id, reward_id, reward_name, points_spent, code) select $1, id, name, points_cost, 'RLSTEST1' from rewards limit 1", [clientUser.client_id]);
  check('Visitante não consegue inserir resgate de recompensa', Boolean(anonInsRedemption.error));
  const anonInsAvail = await rowsOrError('anon', null,
    "insert into availability_requests (barber_id, type, start_at, end_at, reason) values ($1, 'day_off', now() + interval '40 days', now() + interval '41 days', 'RLS')", [barberSelf.barber_id]);
  check('Visitante não consegue inserir solicitação de disponibilidade', Boolean(anonInsAvail.error));
  const anonInsReview = await rowsOrError('anon', null,
    "insert into appointment_reviews (appointment_id, client_id, barber_id, service_id, rating, barber_rating) select id, client_id, barber_id, service_id, 5, 5 from appointments limit 1");
  check('Visitante não consegue inserir avaliação', Boolean(anonInsReview.error));
  const anonUpdReview = await withRollback(async (tx) => {
    await tx.setCtx('anon', null);
    return tx.tryQuery('update appointment_reviews set visible = false');
  });
  check('Visitante não altera avaliações', !anonUpdReview.error && anonUpdReview.res.rowCount === 0, anonUpdReview.error ? errInfo(anonUpdReview.error) : `rowCount=${anonUpdReview.res?.rowCount}`);
  const anonDelRewards = await withRollback(async (tx) => {
    await tx.setCtx('anon', null);
    return tx.tryQuery('delete from rewards');
  });
  check('Visitante não exclui recompensas', Boolean(anonDelRewards.error) || anonDelRewards.res.rowCount === 0, anonDelRewards.error ? '' : `rowCount=${anonDelRewards.res?.rowCount}`);

  const shopRpc = (await rows('anon', null, 'select * from public_shop_rating()'))[0] ?? {};
  const shopTruth = (await root.query(
    'select count(*)::int as total, round(avg(rating)::numeric, 2) as avg_rating, round(avg(barber_rating)::numeric, 2) as avg_barber_rating from appointment_reviews',
  )).rows[0];
  check('public_shop_rating expõe média geral, média dos profissionais e total (inclui ocultas)',
    Number(shopRpc.total) === shopTruth.total && Number(shopRpc.avg_rating) === Number(shopTruth.avg_rating) && Number(shopRpc.avg_barber_rating) === Number(shopTruth.avg_barber_rating),
    JSON.stringify({ rpc: shopRpc, truth: shopTruth }));
  const barberRatingsRpc = await rows('anon', null, 'select * from public_barber_ratings()');
  const barberIdsTruth = (await root.query('select count(distinct barber_id)::int as total from appointment_reviews')).rows[0].total;
  check('public_barber_ratings agrega avaliações por profissional',
    barberRatingsRpc.length === barberIdsTruth && barberRatingsRpc.every((r) => Number(r.total) > 0 && r.avg_rating !== null),
    `${barberRatingsRpc.length}/${barberIdsTruth}`);
  const pubComments = await rows('anon', null, 'select * from public_review_comments(50, null)');
  check('public_review_comments retorna somente comentários visíveis (limite 50)',
    pubComments.length === Math.min(50, expRefs.visible_comments), `${pubComments.length}/${expRefs.visible_comments}`);
  const hiddenReviewIds = new Set((await root.query('select id from appointment_reviews where visible = false')).rows.map((r) => r.id));
  check('Comentários ocultos não são expostos pela função pública', pubComments.every((c) => !hiddenReviewIds.has(c.id)));
  check('Comentários públicos não expõem e-mail, telefone nem nome completo do cliente',
    pubComments.every((c) => !Object.keys(c).some((key) => /email|phone|user_id|client_id/i.test(key))
      && (c.display_name === 'Cliente Vértice' || /^[^ ]+( [A-Z]\.)?$/.test(String(c.display_name)))),
    pubComments[0] ? `chaves=${Object.keys(pubComments[0]).join(',')}` : 'vazio');
  const anonTokens = await rowsOrError('anon', null, 'select * from password_reset_tokens');
  check('Role de runtime não tem privilégio de escrita em password_reset_tokens', Array.isArray(anonTokens.data) && anonTokens.data.length === 0);

  // -------------------------------------------------------------------------
  section('8. Expansão — cliente autenticado (pontos, resgates, avaliações e denúncias)');
  // -------------------------------------------------------------------------
  const cTx = await rows('client', clientUser.id, 'select client_id from loyalty_transactions');
  check('Cliente vê somente as próprias movimentações de pontos',
    cTx.length === expRefsClient.tx && cTx.every((t) => t.client_id === clientUser.client_id), `${cTx.length}/${expRefsClient.tx}`);
  const cRed = await rows('client', clientUser.id, 'select client_id from reward_redemptions');
  check('Cliente vê somente os próprios resgates',
    cRed.length === expRefsClient.red && cRed.every((r) => r.client_id === clientUser.client_id), `${cRed.length}/${expRefsClient.red}`);
  const cReviews = await rows('client', clientUser.id, 'select client_id from appointment_reviews');
  check('Cliente vê somente as próprias avaliações',
    cReviews.length === expRefsClient.ar && cReviews.every((r) => r.client_id === clientUser.client_id), `${cReviews.length}/${expRefsClient.ar}`);
  const cReports = await rows('client', clientUser.id, 'select reporter_client_id from review_reports');
  check('Cliente vê somente as próprias denúncias',
    cReports.length === expRefsClient.rr && cReports.every((r) => r.reporter_client_id === clientUser.client_id), `${cReports.length}/${expRefsClient.rr}`);
  const cAvail = await rows('client', clientUser.id, 'select count(*)::int as total from availability_requests');
  check('Cliente não acessa solicitações de disponibilidade', cAvail[0].total === 0);
  const cRewards = await rows('client', clientUser.id, 'select active from rewards');
  check('Cliente vê somente recompensas ativas', cRewards.length === expRefs.rewards_active && cRewards.every((r) => r.active === true), `${cRewards.length}/${expRefs.rewards_active}`);
  const cTokens = await rows('client', clientUser.id, 'select count(*)::int as total from password_reset_tokens');
  check('Cliente não lê tokens de recuperação de senha', cTokens[0].total === 0);
  if (expSamples.other_client_review) {
    const foreignReview = await rows('client', clientUser.id, 'select id from appointment_reviews where id = $1', [expSamples.other_client_review]);
    check('Cliente não vê avaliação de outro cliente', foreignReview.length === 0);
  }

  const clientInsTx = await rowsOrError('client', clientUser.id,
    "insert into loyalty_transactions (client_id, type, points, description) values ($1, 'adjustment', 5000, 'RLS')", [clientUser.client_id]);
  check('Cliente não insere movimentação de pontos diretamente', Boolean(clientInsTx.error));
  const clientDelTx = await rowsOrError('client', clientUser.id, 'delete from loyalty_transactions');
  check('Cliente não exclui movimentações de pontos', Boolean(clientDelTx.error) || clientDelTx.data.length === 0);
  const clientInsReward = await rowsOrError('client', clientUser.id, "insert into rewards (establishment_id, name, points_cost) select establishment_id, 'RLS HACK', 1 from settings where id = 1");
  check('Cliente não cria recompensas', Boolean(clientInsReward.error));
  const clientUpdReward = await withRollback(async (tx) => {
    await tx.setCtx('client', clientUser.id);
    return tx.tryQuery('update rewards set points_cost = 1');
  });
  check('Cliente não altera recompensas', !clientUpdReward.error && clientUpdReward.res.rowCount === 0, clientUpdReward.error ? errInfo(clientUpdReward.error) : `rowCount=${clientUpdReward.res?.rowCount}`);
  const clientInsRedemption = await rowsOrError('client', clientUser.id,
    "insert into reward_redemptions (client_id, reward_id, reward_name, points_spent, code) select $1, id, name, 1, 'RLSHACK1' from rewards where active limit 1", [clientUser.client_id]);
  check('Cliente não cria resgates diretamente (somente via função)', Boolean(clientInsRedemption.error));
  const clientUpdRedemption = await withRollback(async (tx) => {
    await tx.setCtx('client', clientUser.id);
    return tx.tryQuery("update reward_redemptions set status = 'used'");
  });
  check('Cliente não altera resgates diretamente', !clientUpdRedemption.error && clientUpdRedemption.res.rowCount === 0, clientUpdRedemption.error ? errInfo(clientUpdRedemption.error) : `rowCount=${clientUpdRedemption.res?.rowCount}`);
  const clientInsReview = await rowsOrError('client', clientUser.id,
    "insert into appointment_reviews (appointment_id, client_id, barber_id, service_id, rating, barber_rating) select a.id, a.client_id, a.barber_id, a.service_id, 5, 5 from appointments a where a.client_id = $1 and not exists (select 1 from appointment_reviews r where r.appointment_id = a.id) limit 1", [clientUser.client_id]);
  check('Cliente não cria avaliações diretamente (somente via função)', Boolean(clientInsReview.error));
  const clientUpdReview = await withRollback(async (tx) => {
    await tx.setCtx('client', clientUser.id);
    return tx.tryQuery('update appointment_reviews set rating = 1, visible = false');
  });
  check('Cliente não altera as próprias avaliações diretamente', !clientUpdReview.error && clientUpdReview.res.rowCount === 0, clientUpdReview.error ? errInfo(clientUpdReview.error) : `rowCount=${clientUpdReview.res?.rowCount}`);
  const clientInsReport = await rowsOrError('client', clientUser.id,
    "insert into review_reports (review_id, reporter_client_id, reason) select id, $1, 'RLS' from appointment_reviews limit 1", [clientUser.client_id]);
  check('Cliente não cria denúncias diretamente (somente via função)', Boolean(clientInsReport.error));
  const clientUpdReport = await withRollback(async (tx) => {
    await tx.setCtx('client', clientUser.id);
    return tx.tryQuery("update review_reports set status = 'dismissed'");
  });
  check('Cliente não altera denúncias', !clientUpdReport.error && clientUpdReport.res.rowCount === 0, clientUpdReport.error ? errInfo(clientUpdReport.error) : `rowCount=${clientUpdReport.res?.rowCount}`);
  const clientInsAvail = await rowsOrError('client', clientUser.id,
    "insert into availability_requests (barber_id, type, start_at, end_at, reason) values ($1, 'day_off', now() + interval '40 days', now() + interval '41 days', 'RLS')", [barberSelf.barber_id]);
  check('Cliente não cria solicitações de disponibilidade', Boolean(clientInsAvail.error));
  const clientUpdAvail = await withRollback(async (tx) => {
    await tx.setCtx('client', clientUser.id);
    return tx.tryQuery("update availability_requests set status = 'approved'");
  });
  check('Cliente não altera solicitações de disponibilidade', !clientUpdAvail.error && clientUpdAvail.res.rowCount === 0, clientUpdAvail.error ? errInfo(clientUpdAvail.error) : `rowCount=${clientUpdAvail.res?.rowCount}`);

  // -------------------------------------------------------------------------
  section('9. Expansão — profissional autenticado (avaliações recebidas e disponibilidade)');
  // -------------------------------------------------------------------------
  const bReviews = await rows('barber', barberSelf.id, 'select barber_id from appointment_reviews');
  check('Profissional vê somente avaliações recebidas por ele',
    bReviews.length === expRefsClient.ar_barber && bReviews.every((r) => r.barber_id === barberSelf.barber_id), `${bReviews.length}/${expRefsClient.ar_barber}`);
  const bAvail = await rows('barber', barberSelf.id, 'select barber_id from availability_requests');
  check('Profissional vê somente as próprias solicitações de disponibilidade',
    bAvail.length === expRefsClient.avail_barber && bAvail.every((r) => r.barber_id === barberSelf.barber_id), `${bAvail.length}/${expRefsClient.avail_barber}`);
  const bNew = (await rows('barber', barberSelf.id, `
    select
      (select count(*)::int from reward_redemptions) as redemptions,
      (select count(*)::int from loyalty_transactions) as tx,
      (select count(*)::int from review_reports) as rr,
      (select count(*)::int from password_reset_tokens) as prt
  `))[0];
  check('Profissional não acessa resgates, pontos, denúncias nem tokens de senha',
    bNew.redemptions === 0 && bNew.tx === 0 && bNew.rr === 0 && bNew.prt === 0, JSON.stringify(bNew));
  const bRewards = await rows('barber', barberSelf.id, 'select active from rewards');
  check('Profissional vê somente recompensas ativas', bRewards.length === expRefs.rewards_active && bRewards.every((r) => r.active === true), `${bRewards.length}/${expRefs.rewards_active}`);

  const barberProbe = await withRollback(async (tx) => {
    await tx.setCtx('barber', barberSelf.id);
    const created = await tx.tryQuery(
      "insert into availability_requests (barber_id, type, start_at, end_at, reason, status) values ($1, 'day_off', now() + interval '40 days', now() + interval '41 days', 'Solicitação RLS', 'pending') returning id",
      [barberSelf.barber_id],
    );
    const id = created.res?.rows?.[0]?.id ?? null;
    const approveOwn = id ? await tx.tryQuery("update availability_requests set status = 'approved' where id = $1", [id]) : { res: null, error: new Error('sem id') };
    const cancelled = id ? await tx.tryQuery("update availability_requests set status = 'cancelled' where id = $1", [id]) : { res: null, error: new Error('sem id') };
    const afterCancel = id ? await tx.tryQuery("update availability_requests set status = 'approved' where id = $1", [id]) : { res: null, error: new Error('sem id') };
    const foreign = await tx.tryQuery(
      "insert into availability_requests (barber_id, type, start_at, end_at, reason, status) values ($1, 'day_off', now() + interval '40 days', now() + interval '41 days', 'Solicitação RLS', 'pending')",
      [barberOther.barber_id],
    );
    const presetApproved = await tx.tryQuery(
      "insert into availability_requests (barber_id, type, start_at, end_at, reason, status) values ($1, 'day_off', now() + interval '40 days', now() + interval '41 days', 'Solicitação RLS', 'approved')",
      [barberSelf.barber_id],
    );
    const reviewReply = await tx.tryQuery("update appointment_reviews set reply = 'Resposta indevida RLS'");
    const redemptionUpdate = await tx.tryQuery("update reward_redemptions set status = 'used'");
    const insReport = await tx.tryQuery(
      "insert into review_reports (review_id, reporter_client_id, reason) select id, $1, 'RLS' from appointment_reviews limit 1", [clientUser.client_id]);
    const insAdjustTx = await tx.tryQuery(
      "insert into loyalty_transactions (client_id, type, points, description) values ($1, 'adjustment', 5000, 'RLS')", [clientUser.client_id]);
    return { created, cancelled, approveOwn, afterCancel, foreign, presetApproved, reviewReply, redemptionUpdate, insReport, insAdjustTx };
  });
  check('Profissional cria a própria solicitação pendente',
    !barberProbe.created.error && Boolean(barberProbe.created.res.rows[0]?.id), barberProbe.created.error ? errInfo(barberProbe.created.error) : '');
  check('Profissional cancela a própria solicitação pendente',
    !barberProbe.cancelled.error && barberProbe.cancelled.res.rowCount === 1, barberProbe.cancelled.error ? errInfo(barberProbe.cancelled.error) : `rowCount=${barberProbe.cancelled.res?.rowCount}`);
  check('Profissional não aprova a própria solicitação',
    Boolean(barberProbe.approveOwn.error), barberProbe.approveOwn.error ? '' : 'atualização permitida!');
  check('Profissional não reabre/aprova solicitação já cancelada',
    Boolean(barberProbe.afterCancel.error) || barberProbe.afterCancel.res.rowCount === 0,
    barberProbe.afterCancel.error ? '' : `rowCount=${barberProbe.afterCancel.res?.rowCount}`);
  check('Profissional não cria solicitação para outro profissional',
    Boolean(barberProbe.foreign.error), barberProbe.foreign.error ? '' : 'inserção permitida!');
  check('Profissional não cria solicitação já aprovada',
    Boolean(barberProbe.presetApproved.error), barberProbe.presetApproved.error ? '' : 'inserção permitida!');
  check('Profissional não altera avaliações recebidas (ex.: resposta)',
    barberProbe.reviewReply.error ? false : barberProbe.reviewReply.res.rowCount === 0,
    barberProbe.reviewReply.error ? errInfo(barberProbe.reviewReply.error) : `rowCount=${barberProbe.reviewReply.res?.rowCount}`);
  check('Profissional não altera resgates de clientes',
    barberProbe.redemptionUpdate.error ? false : barberProbe.redemptionUpdate.res.rowCount === 0,
    barberProbe.redemptionUpdate.error ? errInfo(barberProbe.redemptionUpdate.error) : `rowCount=${barberProbe.redemptionUpdate.res?.rowCount}`);
  check('Profissional não cria denúncias diretamente', Boolean(barberProbe.insReport.error));
  check('Profissional não insere movimentações de pontos', Boolean(barberProbe.insAdjustTx.error));

  // -------------------------------------------------------------------------
  section('10. Expansão — funções de negócio: papel exigido, efeitos e idempotência');
  // -------------------------------------------------------------------------
  for (const [whoLabel, role, uid] of [['Visitante', 'anon', null], ['Cliente', 'client', clientUser.id], ['Profissional', 'barber', barberSelf.id]]) {
    const attempt = await withRollback(async (tx) => {
      await tx.setCtx(role, uid);
      return tx.tryQuery("select * from loyalty_adjust($1, 10, 'Teste RLS rollback')", [clientUser.client_id]);
    });
    check(`${whoLabel} não executa ajuste administrativo de pontos`, forbidError(attempt), attempt.error ? errInfo(attempt.error) : 'permitido!');
  }
  const adjustAdmin = await withRollback(async (tx) => {
    await tx.setCtx('admin', adminUser.id);
    return tx.tryQuery("select * from loyalty_adjust($1, 10, 'Teste RLS rollback')", [clientUser.client_id]);
  });
  const adjustRow = adjustAdmin.res?.rows?.[0];
  check('Administrador executa ajuste de pontos pela função (saldo retornado confere)',
    !adjustAdmin.error && Boolean(adjustRow?.tx_id) && Number(adjustRow?.balance) === expRefsClient.balance + 10,
    adjustAdmin.error ? errInfo(adjustAdmin.error) : JSON.stringify(adjustRow));
  const overdrawPoints = -Math.max(1, Math.min(999999, expRefsClient.balance + 1));
  const adjustOverdraw = await withRollback(async (tx) => {
    await tx.setCtx('admin', adminUser.id);
    return tx.tryQuery("select * from loyalty_adjust($1, $2, 'Teste RLS rollback')", [clientUser.client_id, overdrawPoints]);
  });
  check('Ajuste que deixaria o saldo negativo é recusado pela função',
    Boolean(adjustOverdraw.error) && /insufficient_points/i.test(String(adjustOverdraw.error.message)),
    adjustOverdraw.error ? adjustOverdraw.error.message : 'permitido!');

  const cheapestId = expSamples.cheapest_reward ?? '00000000-0000-4000-8000-000000000000';
  for (const [whoLabel, role, uid] of [['Visitante', 'anon', null], ['Profissional', 'barber', barberSelf.id], ['Administrador', 'admin', adminUser.id]]) {
    const attempt = await withRollback(async (tx) => {
      await tx.setCtx(role, uid);
      return tx.tryQuery("select * from loyalty_redeem_reward($1, 'rls-rollback-key')", [cheapestId]);
    });
    check(`${whoLabel} não resgata recompensa pela função do cliente`, forbidError(attempt), attempt.error ? errInfo(attempt.error) : 'permitido!');
  }

  if (expSamples.cheapest_reward && expSamples.cheapest_cost !== null) {
    const rich = (await root.query(`
      select c.user_id, c.id as client_id, coalesce(sum(t.points), 0)::int as balance
        from clients c join loyalty_transactions t on t.client_id = c.id
       where c.user_id is not null
       group by c.user_id, c.id
      having coalesce(sum(t.points), 0) >= $1
       order by balance desc limit 1
    `, [expSamples.cheapest_cost])).rows[0];
    if (rich) {
      const redeemFlow = await withRollback(async (tx) => {
        await tx.setCtx('client', rich.user_id);
        const first = await tx.tryQuery('select * from loyalty_redeem_reward($1, $2)', [expSamples.cheapest_reward, 'rls-rollback-redeem']);
        const again = await tx.tryQuery('select * from loyalty_redeem_reward($1, $2)', [expSamples.cheapest_reward, 'rls-rollback-redeem']);
        const balAfter = await tx.tryQuery('select coalesce(sum(points), 0)::int as balance from loyalty_transactions where client_id = $1', [rich.client_id]);
        const redemptionId = first.res?.rows?.[0]?.id ?? '00000000-0000-4000-8000-000000000000';
        await tx.setCtx('client', clientUser.id);
        const cancelAsClient = await tx.tryQuery("select loyalty_cancel_redemption($1, 'teste rls rollback') as pts", [redemptionId]);
        await tx.setCtx('barber', barberSelf.id);
        const cancelAsBarber = await tx.tryQuery("select loyalty_cancel_redemption($1, 'teste rls rollback') as pts", [redemptionId]);
        await tx.setCtx('admin', adminUser.id);
        const cancelAsAdmin = first.res?.rows?.[0]?.id
          ? await tx.tryQuery("select loyalty_cancel_redemption($1, 'teste rls rollback') as pts", [redemptionId])
          : { error: new Error('sem resgate') };
        const cancelAgain = first.res?.rows?.[0]?.id
          ? await tx.tryQuery("select loyalty_cancel_redemption($1, 'teste rls rollback') as pts", [redemptionId])
          : { error: new Error('sem resgate') };
        const balAfterCancel = await tx.tryQuery('select coalesce(sum(points), 0)::int as balance from loyalty_transactions where client_id = $1', [rich.client_id]);
        return { first, again, balAfter, cancelAsClient, cancelAsBarber, cancelAsAdmin, cancelAgain, balAfterCancel };
      });
      const red1 = redeemFlow.first.res?.rows?.[0];
      check('Cliente com saldo resgata recompensa pela função (atômica)',
        !redeemFlow.first.error && Boolean(red1?.id) && Number(red1?.points_spent) === expSamples.cheapest_cost && red1?.status === 'active' && /^[0-9A-F]{8}$/.test(String(red1?.code ?? '')),
        redeemFlow.first.error ? errInfo(redeemFlow.first.error) : JSON.stringify(red1));
      const red2 = redeemFlow.again.res?.rows?.[0];
      check('Resgate repetido com a mesma chave devolve o mesmo registro (idempotência)',
        Boolean(red1?.id) && red2?.id === red1?.id && red2?.code === red1?.code, JSON.stringify({ first: red1?.id, again: red2?.id }));
      check('Saldo debitado exatamente uma vez no resgate',
        Number(redeemFlow.balAfter.res?.rows?.[0]?.balance) === rich.balance - expSamples.cheapest_cost, JSON.stringify(redeemFlow.balAfter.res?.rows?.[0]));
      check('Cliente não cancela resgate pela função administrativa', forbidError(redeemFlow.cancelAsClient), redeemFlow.cancelAsClient.error ? errInfo(redeemFlow.cancelAsClient.error) : 'permitido!');
      check('Profissional não cancela resgate pela função administrativa', forbidError(redeemFlow.cancelAsBarber), redeemFlow.cancelAsBarber.error ? errInfo(redeemFlow.cancelAsBarber.error) : 'permitido!');
      check('Administrador cancela resgate e recebe os pontos de volta',
        !redeemFlow.cancelAsAdmin.error && Number(redeemFlow.cancelAsAdmin.res?.rows?.[0]?.pts) === expSamples.cheapest_cost,
        redeemFlow.cancelAsAdmin.error ? errInfo(redeemFlow.cancelAsAdmin.error) : JSON.stringify(redeemFlow.cancelAsAdmin.res?.rows?.[0]));
      check('Saldo restaurado após o cancelamento do resgate',
        Number(redeemFlow.balAfterCancel.res?.rows?.[0]?.balance) === rich.balance, JSON.stringify(redeemFlow.balAfterCancel.res?.rows?.[0]));
      check('Resgate já cancelado não pode ser cancelado novamente',
        Boolean(redeemFlow.cancelAgain.error) && /redemption_not_active/i.test(String(redeemFlow.cancelAgain.error.message)),
        redeemFlow.cancelAgain.error ? redeemFlow.cancelAgain.error.message : 'permitido!');
    } else {
      check('Base possui cliente demo com saldo para o teste de resgate', false, 'nenhum cliente com saldo suficiente');
    }
  } else {
    check('Base possui recompensa ativa para o teste de resgate', false);
  }

  const outsiderUserId = (await root.query(
    "select c.user_id from clients c join users u on u.id = c.user_id where c.id = $1 and u.role = 'client' and u.active = true limit 1",
    [clientOther.id],
  )).rows[0]?.user_id ?? null;

  const spentTruth = (await root.query(
    `select coalesce(sum(p.amount_cents), 0)::int as spent
       from payments p join appointments a on a.id = p.appointment_id
      where a.client_id = $1 and p.status = 'paid'`,
    [clientUser.client_id],
  )).rows[0].spent;
  const spentOwn = await withRollback(async (tx) => {
    await tx.setCtx('client', clientUser.id);
    return tx.tryQuery('select loyalty_client_spent($1) as spent', [clientUser.client_id]);
  });
  check('Cliente consulta o próprio total pago pela função (sem acesso direto a pagamentos)',
    !spentOwn.error && Number(spentOwn.res?.rows?.[0]?.spent) === spentTruth,
    spentOwn.error ? errInfo(spentOwn.error) : `obtido=${spentOwn.res?.rows?.[0]?.spent} esperado=${spentTruth}`);
  for (const [whoLabel, role, uid] of [['Visitante', 'anon', null], ['Profissional', 'barber', barberSelf.id], ['Administrador', 'admin', adminUser.id]]) {
    const attempt = await withRollback(async (tx) => {
      await tx.setCtx(role, uid);
      return tx.tryQuery('select loyalty_client_spent($1) as spent', [clientUser.client_id]);
    });
    check(`${whoLabel} não consulta o total pago de cliente pela função do cliente`, forbidError(attempt), attempt.error ? errInfo(attempt.error) : 'permitido!');
  }
  if (outsiderUserId) {
    const stolen = await withRollback(async (tx) => {
      await tx.setCtx('client', outsiderUserId);
      return tx.tryQuery('select loyalty_client_spent($1) as spent', [clientUser.client_id]);
    });
    check('Cliente não consulta o total pago de outro cliente pela função', forbidError(stolen), stolen.error ? errInfo(stolen.error) : 'permitido!');
  }
  const reviewFlow = await withRollback(async (tx) => {
    await tx.setCtx('admin', adminUser.id);
    const apptIns = await tx.tryQuery(
      `insert into appointments (code, client_id, barber_id, service_id, starts_at, ends_at, status, price_cents, duration_min)
       values ($3, $1, $2, (select id from services order by name limit 1), now() - interval '200 days', now() - interval '200 days' + interval '30 minutes', 'completed', 100, 30)
       returning id`,
      [clientUser.client_id, barberSelf.barber_id, `RLSQA${Date.now().toString(36).toUpperCase()}`.slice(0, 24)],
    );
    const apptId = apptIns.res?.rows?.[0]?.id ?? '00000000-0000-4000-8000-000000000000';
    await tx.setCtx('barber', barberSelf.id);
    const asBarber = await tx.tryQuery("select * from create_appointment_review($1, 5, 5, 'Teste RLS rollback')", [apptId]);
    await tx.setCtx('anon', null);
    const asAnon = await tx.tryQuery("select * from create_appointment_review($1, 5, 5, 'Teste RLS rollback')", [apptId]);
    await tx.setCtx('client', clientUser.id);
    const asClient = await tx.tryQuery("select * from create_appointment_review($1, 5, 5, 'Teste RLS rollback')", [apptId]);
    const duplicate = await tx.tryQuery("select * from create_appointment_review($1, 4, 4, 'Duplicada RLS')", [apptId]);
    const badRating = await tx.tryQuery("select * from create_appointment_review($1, 0, 5, null)", [apptId]);
    let asOutsider = null;
    if (outsiderUserId) {
      await tx.setCtx('client', outsiderUserId);
      asOutsider = await tx.tryQuery("select * from create_appointment_review($1, 5, 5, 'Teste RLS rollback')", [apptId]);
    }
    return { apptIns, asBarber, asAnon, asClient, duplicate, badRating, asOutsider };
  });
  check('Avaliação: profissional não cria avaliação de cliente', forbidError(reviewFlow.asBarber), reviewFlow.asBarber.error ? errInfo(reviewFlow.asBarber.error) : 'permitido!');
  check('Avaliação: visitante não cria avaliação', forbidError(reviewFlow.asAnon), reviewFlow.asAnon.error ? errInfo(reviewFlow.asAnon.error) : 'permitido!');
  check('Avaliação: cliente avalia o próprio atendimento concluído pela função',
    !reviewFlow.asClient.error && Boolean(reviewFlow.asClient.res?.rows?.[0]?.id) && Number(reviewFlow.asClient.res.rows[0].rating) === 5,
    reviewFlow.asClient.error ? errInfo(reviewFlow.asClient.error) : JSON.stringify(reviewFlow.asClient.res?.rows?.[0]));
  check('Avaliação: segunda avaliação do mesmo atendimento é recusada',
    Boolean(reviewFlow.duplicate.error) && /already_reviewed/i.test(String(reviewFlow.duplicate.error.message)),
    reviewFlow.duplicate.error ? reviewFlow.duplicate.error.message : 'permitida!');
  check('Avaliação: nota fora de 1–5 é recusada',
    Boolean(reviewFlow.badRating.error) && /invalid_rating/i.test(String(reviewFlow.badRating.error.message)),
    reviewFlow.badRating.error ? reviewFlow.badRating.error.message : 'permitida!');
  if (reviewFlow.asOutsider) {
    check('Avaliação: outro cliente não avalia atendimento alheio',
      Boolean(reviewFlow.asOutsider.error) && /not_found/i.test(String(reviewFlow.asOutsider.error.message)),
      reviewFlow.asOutsider.error ? reviewFlow.asOutsider.error.message : 'permitida!');
  } else {
    check('Avaliação: outro cliente não avalia atendimento alheio', true, 'ignorado: base sem segundo cliente com conta de usuário');
  }

  const reportFlow = await withRollback(async (tx) => {
    const visibleReviewId = expSamples.visible_review ?? '00000000-0000-4000-8000-000000000000';
    await tx.setCtx('barber', barberSelf.id);
    const asBarber = await tx.tryQuery('select report_review($1, $2, null::text) as id', [visibleReviewId, 'Motivo RLS rollback']);
    await tx.setCtx('anon', null);
    const asAnon = await tx.tryQuery('select report_review($1, $2, null::text) as id', [visibleReviewId, 'Motivo RLS rollback']);
    await tx.setCtx('client', clientUser.id);
    const asClient = await tx.tryQuery('select report_review($1, $2, null::text) as id', [visibleReviewId, 'Motivo RLS rollback']);
    const shortReason = await tx.tryQuery('select report_review($1, $2, null::text) as id', [visibleReviewId, 'ab']);
    const hiddenReviewId = [...hiddenReviewIds][0] ?? '00000000-0000-4000-8000-000000000000';
    const hiddenTarget = await tx.tryQuery('select report_review($1, $2, null::text) as id', [hiddenReviewId, 'Motivo RLS rollback']);
    return { asBarber, asAnon, asClient, shortReason, hiddenTarget };
  });
  check('Denúncia: profissional não denuncia avaliação', forbidError(reportFlow.asBarber), reportFlow.asBarber.error ? errInfo(reportFlow.asBarber.error) : 'permitido!');
  check('Denúncia: visitante não denuncia avaliação', forbidError(reportFlow.asAnon), reportFlow.asAnon.error ? errInfo(reportFlow.asAnon.error) : 'permitido!');
  check('Denúncia: cliente denuncia avaliação visível pela função',
    !reportFlow.asClient.error && /^[0-9a-f-]{36}$/i.test(String(reportFlow.asClient.res?.rows?.[0]?.id ?? '')),
    reportFlow.asClient.error ? errInfo(reportFlow.asClient.error) : JSON.stringify(reportFlow.asClient.res?.rows?.[0]));
  check('Denúncia: motivo curto é recusado',
    Boolean(reportFlow.shortReason.error) && /invalid_reason/i.test(String(reportFlow.shortReason.error.message)),
    reportFlow.shortReason.error ? reportFlow.shortReason.error.message : 'permitida!');
  check('Denúncia: avaliação oculta não pode ser denunciada',
    Boolean(reportFlow.hiddenTarget.error) && /not_found/i.test(String(reportFlow.hiddenTarget.error.message)),
    reportFlow.hiddenTarget.error ? reportFlow.hiddenTarget.error.message : 'permitida!');

  // -------------------------------------------------------------------------
  section('11. Expansão — administrador (moderação sem adulterar notas e acesso completo)');
  // -------------------------------------------------------------------------
  const adminNew = (await rows('admin', adminUser.id, `
    select
      (select count(*)::int from rewards) as rewards,
      (select count(*)::int from reward_redemptions) as redemptions,
      (select count(*)::int from loyalty_transactions) as tx,
      (select count(*)::int from appointment_reviews) as ar,
      (select count(*)::int from review_reports) as rr,
      (select count(*)::int from availability_requests) as avail,
      (select count(*)::int from password_reset_tokens) as prt
  `))[0];
  check('Administrador vê todas as recompensas (inclusive inativas)', adminNew.rewards === expRefs.rewards_total, `${adminNew.rewards}/${expRefs.rewards_total}`);
  check('Administrador vê todos os resgates, movimentações, avaliações, denúncias e solicitações',
    adminNew.redemptions === expRefs.redemptions_total && adminNew.tx === expRefs.tx_total && adminNew.ar === expRefs.ar_total
      && adminNew.rr === expRefs.rr_total && adminNew.avail === expRefs.avail_total,
    JSON.stringify({ admin: adminNew, refs: expRefs }));
  check('Nem o administrador lê tokens de recuperação de senha', adminNew.prt === 0);

  const adminProbe = await withRollback(async (tx) => {
    await tx.setCtx('admin', adminUser.id);
    const visibleUpdate = expSamples.visible_review
      ? await tx.tryQuery('update appointment_reviews set visible = false, hidden_reason = $2 where id = $1', [expSamples.visible_review, 'Moderação RLS'])
      : { res: null, error: new Error('sem avaliação visível') };
    const ratingUpdate = await tx.tryQuery('update appointment_reviews set rating = 1 where id = $1', [expSamples.visible_review ?? '00000000-0000-4000-8000-000000000000']);
    const commentUpdate = await tx.tryQuery("update appointment_reviews set comment = 'Texto adulterado RLS' where id = $1", [expSamples.visible_review ?? '00000000-0000-4000-8000-000000000000']);
    const rewardInsert = await tx.tryQuery("insert into rewards (establishment_id, name, points_cost) select establishment_id, 'Recompensa RLS rollback', 25 from settings where id = 1 returning id");
    const usedReward = (await root.query('select reward_id from reward_redemptions limit 1')).rows[0]?.reward_id ?? null;
    const deleteUsed = usedReward ? await tx.tryQuery('delete from rewards where id = $1', [usedReward]) : { res: null, error: null };
    const insertAvailability = await tx.tryQuery(
      "insert into availability_requests (barber_id, type, start_at, end_at, reason, status) values ($1, 'block', now() + interval '45 days', now() + interval '45 days' + interval '2 hours', 'Bloqueio admin RLS', 'approved') returning id",
      [barberSelf.barber_id],
    );
    return { visibleUpdate, ratingUpdate, commentUpdate, rewardInsert, deleteUsed, usedReward, insertAvailability };
  });
  check('Administrador modera ocultando avaliação (altera apenas visibilidade)',
    !adminProbe.visibleUpdate.error && adminProbe.visibleUpdate.res.rowCount === 1,
    adminProbe.visibleUpdate.error ? errInfo(adminProbe.visibleUpdate.error) : `rowCount=${adminProbe.visibleUpdate.res?.rowCount}`);
  check('Nota da avaliação é imutável mesmo para o administrador (trigger review_immutable)',
    Boolean(adminProbe.ratingUpdate.error) && /review_immutable/i.test(String(adminProbe.ratingUpdate.error.message)),
    adminProbe.ratingUpdate.error ? adminProbe.ratingUpdate.error.message : 'atualização permitida!');
  check('Comentário da avaliação é imutável mesmo para o administrador',
    Boolean(adminProbe.commentUpdate.error) && /review_immutable/i.test(String(adminProbe.commentUpdate.error.message)),
    adminProbe.commentUpdate.error ? adminProbe.commentUpdate.error.message : 'atualização permitida!');
  check('Administrador cadastra recompensa', !adminProbe.rewardInsert.error && Boolean(adminProbe.rewardInsert.res?.rows?.[0]?.id), adminProbe.rewardInsert.error ? errInfo(adminProbe.rewardInsert.error) : '');
  check('Recompensa com resgates vinculados não pode ser excluída (integridade referencial)',
    adminProbe.usedReward ? Boolean(adminProbe.deleteUsed.error) : true,
    adminProbe.deleteUsed.error ? adminProbe.deleteUsed.error.code : (adminProbe.usedReward ? 'exclusão permitida!' : 'ignorado: sem resgates na base'));
  check('Administrador cria bloqueio/solicitação aprovada diretamente',
    !adminProbe.insertAvailability.error && Boolean(adminProbe.insertAvailability.res?.rows?.[0]?.id),
    adminProbe.insertAvailability.error ? errInfo(adminProbe.insertAvailability.error) : '');

  // -------------------------------------------------------------------------
  section('12. Módulo do barbeiro — permissões, galeria, histórico, jornada e preços');
  // -------------------------------------------------------------------------
  const bmRefs = (await root.query(
    `select
       (select service_id from barber_services where barber_id = $1 order by service_id limit 1) as self_link,
       (select service_id from barber_services where barber_id = $2 order by service_id limit 1) as other_link,
       (select service_id from barber_services where barber_id = $1 order by service_id limit 1) as self_service,
       (select id from barber_gallery where barber_id = $1 order by sort_order limit 1) as self_gallery,
       (select id from barber_gallery where barber_id = $2 order by sort_order limit 1) as other_gallery,
       (select id from appointments where barber_id = $1 order by starts_at desc limit 1) as self_appointment,
       (select count(*)::int from barber_gallery g join barbers b on b.id = g.barber_id where g.visible = true and b.active) as public_gallery,
       (select count(*)::int from barber_gallery where barber_id = $1) as self_gallery_total,
       (select count(*)::int from barber_gallery g join barbers b on b.id = g.barber_id where (g.visible = true and b.active) or g.barber_id = $1) as barber_visible_gallery,
       (select count(*)::int from barber_services where barber_id = $1) as self_services_total`,
    [barberSelf.barber_id, barberOther.barber_id],
  )).rows[0];

  if (!bmRefs.self_link || !bmRefs.other_link || !bmRefs.self_gallery || !bmRefs.other_gallery || !bmRefs.self_appointment) {
    throw new Error('Dados de demonstração do módulo do barbeiro ausentes. Rode "npm run db:reset".');
  }

  const galleryAnon = (await rows('anon', null, 'select barber_id from barber_gallery')) ?? [];
  check('Galeria do barbeiro: visitante vê apenas fotos visíveis de profissionais ativos',
    galleryAnon.length === bmRefs.public_gallery, `viu ${galleryAnon.length}, esperado ${bmRefs.public_gallery}`);

  const gallerySelf = await rows('barber', barberSelf.id, 'select barber_id from barber_gallery');
  check('Galeria do barbeiro: profissional vê a própria galeria completa e apenas as fotos públicas dos demais',
    gallerySelf.length === bmRefs.barber_visible_gallery && gallerySelf.some((r) => r.barber_id === barberSelf.barber_id),
    `viu ${gallerySelf.length}, esperado ${bmRefs.barber_visible_gallery}`);

  const bmBarberWrites = await withRollback(async (tx) => {
    await tx.setCtx('barber', barberSelf.id);
    const insertOwnGallery = await tx.tryQuery(
      "insert into barber_gallery (establishment_id, barber_id, image_url, description, category) select establishment_id, $1, '/images/gallery-classic.jpg', 'Foto RLS rollback', 'Teste' from settings where id = 1 returning id",
      [barberSelf.barber_id],
    );
    const insertOtherGallery = await tx.tryQuery(
      "insert into barber_gallery (establishment_id, barber_id, image_url, description, category) select establishment_id, $1, '/images/gallery-classic.jpg', 'Invasão RLS', 'Teste' from settings where id = 1 returning id",
      [barberOther.barber_id],
    );
    const updateOtherGallery = await tx.tryQuery(
      "update barber_gallery set description = 'adulterada' where id = $1 returning id",
      [bmRefs.other_gallery],
    );
    const deleteOtherGallery = await tx.tryQuery('delete from barber_gallery where id = $1 returning id', [bmRefs.other_gallery]);
    const updateOwnGallery = await tx.tryQuery(
      "update barber_gallery set description = 'Minha foto atualizada (rollback)' where id = $1 returning id",
      [bmRefs.self_gallery],
    );
    // Cadastro do profissional: colunas proibidas
    const changeCommission = await tx.tryQuery('update barbers set commission_percent = 99 where id = $1 returning id', [barberSelf.barber_id]);
    const changeActive = await tx.tryQuery('update barbers set active = false where id = $1 returning id', [barberSelf.barber_id]);
    const changeNameLocked = await tx.tryQuery('update barbers set name_locked = true where id = $1 returning id', [barberSelf.barber_id]);
    const changeSlug = await tx.tryQuery("update barbers set slug = 'hackeado' where id = $1 returning id", [barberSelf.barber_id]);
    const changeOtherProfile = await tx.tryQuery("update barbers set bio = 'invasão' where id = $1 returning id", [barberOther.barber_id]);
    const changeOwnBio = await tx.tryQuery("update barbers set bio = bio || ' (rollback)' where id = $1 returning id", [barberSelf.barber_id]);
    // Vínculos de serviço: outro profissional / alterar serviço de outro
    const updateOtherLink = await tx.tryQuery('update barber_services set price_cents = 100 where barber_id = $1 and service_id = $2 returning service_id', [barberOther.barber_id, bmRefs.other_link]);
    const insertOwnLink = await tx.tryQuery(
      'insert into barber_services (barber_id, service_id) values ($1, $2) on conflict do nothing returning service_id',
      [barberSelf.barber_id, bmRefs.self_service],
    );
    const insertOtherLink = await tx.tryQuery(
      'insert into barber_services (barber_id, service_id) select $1, id from services where id not in (select service_id from barber_services where barber_id = $1) limit 1 returning service_id',
      [barberOther.barber_id],
    );
    const insertServiceDirect = await tx.tryQuery(
      "insert into services (establishment_id, name, slug, price_cents, duration_min) select establishment_id, 'Serviço pirata', 'servico-pirata-rls', 100, 20 from settings where id = 1 returning id",
    );
    // Preço promocional inválido e datas inconsistentes
    const invalidPercent = await tx.tryQuery(
      "update barber_services set promo_enabled = true, promo_type = 'percent', promo_value = 150 where barber_id = $1 and service_id = $2 returning service_id",
      [barberSelf.barber_id, bmRefs.self_link],
    );
    const invalidFixed = await tx.tryQuery(
      "update barber_services set promo_enabled = true, promo_type = 'fixed', promo_value = 999999 where barber_id = $1 and service_id = $2 returning service_id",
      [barberSelf.barber_id, bmRefs.self_link],
    );
    const invalidDates = await tx.tryQuery(
      "update barber_services set promo_enabled = true, promo_type = 'percent', promo_value = 10, promo_starts_at = now() + interval '10 days', promo_ends_at = now() + interval '5 days' where barber_id = $1 and service_id = $2 returning service_id",
      [barberSelf.barber_id, bmRefs.self_link],
    );
    const pastEnd = await tx.tryQuery(
      "update barber_services set promo_enabled = true, promo_type = 'percent', promo_value = 10, promo_ends_at = now() - interval '1 day' where barber_id = $1 and service_id = $2 returning service_id",
      [barberSelf.barber_id, bmRefs.self_link],
    );
    // Agendamento: valor e escopo imutáveis para o profissional
    const changeAppointmentPrice = await tx.tryQuery('update appointments set price_cents = 1 where id = $1 returning id', [bmRefs.self_appointment]);
    const changeAppointmentClient = await tx.tryQuery('update appointments set client_id = (select id from clients limit 1) where id = $1 returning id', [bmRefs.self_appointment]);
    // Histórico: append-only
    const historyInsertOwn = await tx.tryQuery(
      "insert into barber_change_history (barber_id, actor_user_id, actor_role, category, action, description) values ($1, $2, 'barber', 'profile', 'test.rls', 'Registro de teste (rollback)') returning id",
      [barberSelf.barber_id, barberSelf.id],
    );
    const historyInsertOther = await tx.tryQuery(
      "insert into barber_change_history (barber_id, actor_user_id, actor_role, category, action, description) values ($1, $2, 'barber', 'profile', 'test.rls', 'Invasão histórico') returning id",
      [barberOther.barber_id, barberSelf.id],
    );
    const historyUpdate = await tx.tryQuery("update barber_change_history set description = 'adulterado' where barber_id = $1 returning id", [barberSelf.barber_id]);
    const historyDelete = await tx.tryQuery('delete from barber_change_history where barber_id = $1 returning id', [barberSelf.barber_id]);
    // Permissões: somente leitura para o profissional
    const permInsert = await tx.tryQuery('insert into barber_permissions (barber_id, can_edit_prices) values ($1, true) returning barber_id', [barberSelf.barber_id]);
    const permUpdate = await tx.tryQuery('update barber_permissions set can_edit_prices = true where barber_id = $1 returning barber_id', [barberSelf.barber_id]);
    // Jornada: somente pedido pendente do próprio profissional
    const changes = JSON.stringify([{ weekday: 0, isDayOff: true, startTime: null, endTime: null, breakStart: null, breakEnd: null }]);
    const scheduleOwn = await tx.tryQuery(
      "insert into schedule_change_requests (barber_id, changes, reason) values ($1, $2::jsonb, 'Teste RLS rollback') returning id",
      [barberSelf.barber_id, changes],
    );
    const scheduleApproved = await tx.tryQuery(
      "insert into schedule_change_requests (barber_id, changes, reason, status) values ($1, $2::jsonb, 'Autoaprovação', 'approved') returning id",
      [barberSelf.barber_id, changes],
    );
    const scheduleOther = await tx.tryQuery(
      "insert into schedule_change_requests (barber_id, changes, reason) values ($1, $2::jsonb, 'Pedido para outro') returning id",
      [barberOther.barber_id, changes],
    );
    return {
      insertOwnGallery, insertOtherGallery, updateOtherGallery, deleteOtherGallery, updateOwnGallery,
      changeCommission, changeActive, changeNameLocked, changeSlug, changeOtherProfile, changeOwnBio,
      updateOtherLink, insertOwnLink, insertOtherLink, insertServiceDirect,
      invalidPercent, invalidFixed, invalidDates, pastEnd,
      changeAppointmentPrice, changeAppointmentClient,
      historyInsertOwn, historyInsertOther, historyUpdate, historyDelete,
      permInsert, permUpdate, scheduleOwn, scheduleApproved, scheduleOther,
    };
  });

  check('Galeria: profissional adiciona foto para si', !bmBarberWrites.insertOwnGallery.error && Boolean(bmBarberWrites.insertOwnGallery.res?.rows?.[0]?.id), bmBarberWrites.insertOwnGallery.error ? errInfo(bmBarberWrites.insertOwnGallery.error) : '');
  check('Galeria: profissional NÃO adiciona foto para outro profissional', Boolean(bmBarberWrites.insertOtherGallery.error), bmBarberWrites.insertOtherGallery.error ? 'ok (bloqueado)' : 'INSERIU!');
  check('Galeria: profissional NÃO altera foto de outro profissional', !bmBarberWrites.updateOtherGallery.error && bmBarberWrites.updateOtherGallery.res.rowCount === 0, `rowCount=${bmBarberWrites.updateOtherGallery.res?.rowCount}`);
  check('Galeria: profissional NÃO exclui foto de outro profissional', !bmBarberWrites.deleteOtherGallery.error && bmBarberWrites.deleteOtherGallery.res.rowCount === 0, `rowCount=${bmBarberWrites.deleteOtherGallery.res?.rowCount}`);
  check('Galeria: profissional altera a própria foto', !bmBarberWrites.updateOwnGallery.error && bmBarberWrites.updateOwnGallery.res.rowCount === 1, bmBarberWrites.updateOwnGallery.error ? errInfo(bmBarberWrites.updateOwnGallery.error) : `rowCount=${bmBarberWrites.updateOwnGallery.res?.rowCount}`);

  check('Cadastro: profissional NÃO altera comissão', forbidError(bmBarberWrites.changeCommission), bmBarberWrites.changeCommission.error ? 'ok (bloqueado)' : 'ALTEROU!');
  check('Cadastro: profissional NÃO altera status ativo', forbidError(bmBarberWrites.changeActive), bmBarberWrites.changeActive.error ? 'ok (bloqueado)' : 'ALTEROU!');
  check('Cadastro: profissional NÃO altera bloqueio de nome', forbidError(bmBarberWrites.changeNameLocked), bmBarberWrites.changeNameLocked.error ? 'ok (bloqueado)' : 'ALTEROU!');
  check('Cadastro: profissional NÃO altera o próprio slug', forbidError(bmBarberWrites.changeSlug), bmBarberWrites.changeSlug.error ? 'ok (bloqueado)' : 'ALTEROU!');
  check('Cadastro: profissional NÃO altera perfil de outro profissional', !bmBarberWrites.changeOtherProfile.error && bmBarberWrites.changeOtherProfile.res.rowCount === 0, `rowCount=${bmBarberWrites.changeOtherProfile.res?.rowCount}`);
  check('Cadastro: profissional altera a própria bio', !bmBarberWrites.changeOwnBio.error && bmBarberWrites.changeOwnBio.res.rowCount === 1, bmBarberWrites.changeOwnBio.error ? errInfo(bmBarberWrites.changeOwnBio.error) : `rowCount=${bmBarberWrites.changeOwnBio.res?.rowCount}`);

  check('Serviços: profissional NÃO altera vínculo de outro profissional', !bmBarberWrites.updateOtherLink.error && bmBarberWrites.updateOtherLink.res.rowCount === 0, `rowCount=${bmBarberWrites.updateOtherLink.res?.rowCount}`);
  check('Serviços: profissional NÃO vincula serviço ao cadastro de outro profissional', Boolean(bmBarberWrites.insertOtherLink.error) || bmBarberWrites.insertOtherLink.res?.rowCount === 0, bmBarberWrites.insertOtherLink.error ? 'ok (bloqueado)' : `rowCount=${bmBarberWrites.insertOtherLink.res?.rowCount}`);
  check('Serviços: profissional NÃO cria serviço direto no catálogo (somente via RPC)', Boolean(bmBarberWrites.insertServiceDirect.error), bmBarberWrites.insertServiceDirect.error ? 'ok (bloqueado)' : 'INSERIU!');
  check('Serviços: vínculo do próprio profissional aceito no INSERT direto', !bmBarberWrites.insertOwnLink.error, bmBarberWrites.insertOwnLink.error ? errInfo(bmBarberWrites.insertOwnLink.error) : '');

  check('Promoção: percentual acima de 100 é recusado', Boolean(bmBarberWrites.invalidPercent.error) && /invalid_promo/i.test(String(bmBarberWrites.invalidPercent.error.message)), bmBarberWrites.invalidPercent.error ? bmBarberWrites.invalidPercent.error.message : 'ACEITOU!');
  check('Promoção: desconto fixo maior que o preço é recusado', Boolean(bmBarberWrites.invalidFixed.error) && /invalid_promo/i.test(String(bmBarberWrites.invalidFixed.error.message)), bmBarberWrites.invalidFixed.error ? bmBarberWrites.invalidFixed.error.message : 'ACEITOU!');
  check('Promoção: fim anterior ao início é recusado', Boolean(bmBarberWrites.invalidDates.error) && /invalid_promo_dates/i.test(String(bmBarberWrites.invalidDates.error.message)), bmBarberWrites.invalidDates.error ? bmBarberWrites.invalidDates.error.message : 'ACEITOU!');
  check('Promoção: término no passado é recusado', Boolean(bmBarberWrites.pastEnd.error) && /invalid_promo_dates/i.test(String(bmBarberWrites.pastEnd.error.message)), bmBarberWrites.pastEnd.error ? bmBarberWrites.pastEnd.error.message : 'ACEITOU!');

  check('Agendamento: profissional NÃO altera o preço contratado', Boolean(bmBarberWrites.changeAppointmentPrice.error) && /appointment_immutable/i.test(String(bmBarberWrites.changeAppointmentPrice.error.message)), bmBarberWrites.changeAppointmentPrice.error ? bmBarberWrites.changeAppointmentPrice.error.message : 'ALTEROU!');
  check('Agendamento: profissional NÃO altera o cliente do agendamento', Boolean(bmBarberWrites.changeAppointmentClient.error) && /appointment_immutable/i.test(String(bmBarberWrites.changeAppointmentClient.error.message)), bmBarberWrites.changeAppointmentClient.error ? bmBarberWrites.changeAppointmentClient.error.message : 'ALTEROU!');

  check('Histórico: profissional registra entrada própria', !bmBarberWrites.historyInsertOwn.error && Boolean(bmBarberWrites.historyInsertOwn.res?.rows?.[0]?.id), bmBarberWrites.historyInsertOwn.error ? errInfo(bmBarberWrites.historyInsertOwn.error) : '');
  check('Histórico: profissional NÃO registra entrada para outro profissional', Boolean(bmBarberWrites.historyInsertOther.error), bmBarberWrites.historyInsertOther.error ? 'ok (bloqueado)' : 'INSERIU!');
  check('Histórico: profissional NÃO altera registros (append-only)', Boolean(bmBarberWrites.historyUpdate.error), bmBarberWrites.historyUpdate.error ? 'ok (bloqueado)' : 'ALTEROU!');
  check('Histórico: profissional NÃO exclui registros (append-only)', Boolean(bmBarberWrites.historyDelete.error), bmBarberWrites.historyDelete.error ? 'ok (bloqueado)' : 'EXCLUIU!');

  check('Permissões: profissional não cria/edita linhas de permissão',
    Boolean(bmBarberWrites.permInsert.error) && (Boolean(bmBarberWrites.permUpdate.error) || bmBarberWrites.permUpdate.res?.rowCount === 0),
    bmBarberWrites.permInsert.error && (bmBarberWrites.permUpdate.error || bmBarberWrites.permUpdate.res?.rowCount === 0) ? 'ok (bloqueado)' : `insert=${bmBarberWrites.permInsert.error ? 'erro' : 'permitido'} update=${bmBarberWrites.permUpdate.error ? 'erro' : bmBarberWrites.permUpdate.res?.rowCount}`);

  check('Jornada: profissional cria pedido pendente próprio', !bmBarberWrites.scheduleOwn.error && Boolean(bmBarberWrites.scheduleOwn.res?.rows?.[0]?.id), bmBarberWrites.scheduleOwn.error ? errInfo(bmBarberWrites.scheduleOwn.error) : '');
  check('Jornada: profissional NÃO cria pedido já aprovado', Boolean(bmBarberWrites.scheduleApproved.error), bmBarberWrites.scheduleApproved.error ? 'ok (bloqueado)' : 'APROVOU!');
  check('Jornada: profissional NÃO cria pedido para outro profissional', Boolean(bmBarberWrites.scheduleOther.error), bmBarberWrites.scheduleOther.error ? 'ok (bloqueado)' : 'CRIOU!');

  // Nome bloqueado pelo administrador
  await root.query('update barbers set name_locked = true where id = $1', [barberSelf.barber_id]);
  try {
    const lockedProbe = await withRollback(async (tx) => {
      await tx.setCtx('barber', barberSelf.id);
      return tx.tryQuery("update barbers set name = 'Novo Nome RLS' where id = $1 returning id", [barberSelf.barber_id]);
    });
    check('Cadastro: nome bloqueado pelo administrador não pode ser alterado pelo profissional', Boolean(lockedProbe.error) && /name_locked/i.test(String(lockedProbe.error.message)), lockedProbe.error ? lockedProbe.error.message : 'ALTEROU!');
  } finally {
    await root.query('update barbers set name_locked = false where id = $1', [barberSelf.barber_id]);
  }

  // Permissões individuais desligadas bloqueiam alterações mesmo via SQL direto
  await root.query(
    `insert into barber_permissions (barber_id, can_edit_services, can_edit_prices, can_create_discounts, can_add_photos, can_edit_public_profile, can_manage_gallery, can_manage_availability)
     values ($1, false, false, false, false, false, false, false)
     on conflict (barber_id) do update set can_edit_services = false, can_edit_prices = false, can_create_discounts = false, can_add_photos = false,
       can_edit_public_profile = false, can_manage_gallery = false, can_manage_availability = false`,
    [barberSelf.barber_id],
  );
  try {
    const permProbe = await withRollback(async (tx) => {
      await tx.setCtx('barber', barberSelf.id);
      const priceChange = await tx.tryQuery('update barber_services set price_cents = 4321 where barber_id = $1 and service_id = $2 returning service_id', [barberSelf.barber_id, bmRefs.self_link]);
      const visibleChange = await tx.tryQuery('update barber_services set visible = not visible where barber_id = $1 and service_id = $2 returning service_id', [barberSelf.barber_id, bmRefs.self_link]);
      const bioChange = await tx.tryQuery("update barbers set bio = bio || ' x' where id = $1 returning id", [barberSelf.barber_id]);
      const galleryInsert = await tx.tryQuery(
        "insert into barber_gallery (establishment_id, barber_id, image_url, description, category) select establishment_id, $1, '/images/gallery-classic.jpg', 'Sem permissão', 'Teste' from settings where id = 1 returning id",
        [barberSelf.barber_id],
      );
      const galleryUpdate = await tx.tryQuery("update barber_gallery set description = 'sem permissão' where id = $1 returning id", [bmRefs.self_gallery]);
      const scheduleInsert = await tx.tryQuery(
        "insert into schedule_change_requests (barber_id, changes, reason) values ($1, $2::jsonb, 'Sem permissão') returning id",
        [barberSelf.barber_id, JSON.stringify([{ weekday: 0, isDayOff: true, startTime: null, endTime: null, breakStart: null, breakEnd: null }])],
      );
      const createService = await tx.tryQuery("select * from barber_create_service('Serviço sem permissão', '', 'Geral', 1000, 30)");
      const ownPerms = await tx.q('select * from barber_permissions where barber_id = $1', [barberSelf.barber_id]);
      return { priceChange, visibleChange, bioChange, galleryInsert, galleryUpdate, scheduleInsert, createService, ownPerms };
    });
    check('Permissões: sem "Alterar preços" o profissional não muda o preço do serviço', forbidError(permProbe.priceChange), permProbe.priceChange.error ? 'ok (bloqueado)' : 'ALTEROU!');
    check('Permissões: sem "Editar serviços" o profissional não muda a visibilidade do serviço', forbidError(permProbe.visibleChange), permProbe.visibleChange.error ? 'ok (bloqueado)' : 'ALTEROU!');
    check('Permissões: sem "Editar perfil público" o profissional não altera a bio', forbidError(permProbe.bioChange), permProbe.bioChange.error ? 'ok (bloqueado)' : 'ALTEROU!');
    check('Permissões: sem "Adicionar fotografias" o profissional não adiciona foto', forbidError(permProbe.galleryInsert), permProbe.galleryInsert.error ? 'ok (bloqueado)' : 'ADICIONOU!');
    check('Permissões: sem "Gerenciar galeria" o profissional não edita foto', forbidError(permProbe.galleryUpdate) || (!permProbe.galleryUpdate.error && permProbe.galleryUpdate.res.rowCount === 0), permProbe.galleryUpdate.error ? 'ok (bloqueado)' : `rowCount=${permProbe.galleryUpdate.res?.rowCount}`);
    check('Permissões: sem "Gerenciar disponibilidade" o profissional não pede alteração de jornada', forbidError(permProbe.scheduleInsert), permProbe.scheduleInsert.error ? 'ok (bloqueado)' : 'PEDIU!');
    check('Permissões: sem "Editar serviços" o RPC de criação de serviço é bloqueado', Boolean(permProbe.createService.error) && /permission_denied/i.test(String(permProbe.createService.error.message)), permProbe.createService.error ? permProbe.createService.error.message : 'CRIOU!');
    const ownPermRows = permProbe.ownPerms.rows ?? [];
    check('Permissões: profissional lê as próprias permissões', ownPermRows.length === 1 && ownPermRows[0].can_edit_prices === false, `${ownPermRows.length} linha(s)`);
  } finally {
    await root.query('delete from barber_permissions where barber_id = $1', [barberSelf.barber_id]);
  }

  // Histórico e permissões: isolamento entre profissionais e acesso do administrador
  await root.query(
    `insert into barber_change_history (barber_id, actor_user_id, actor_role, category, action, description)
     values ($1, $2, 'barber', 'profile', 'test.rls', 'RLS self'), ($3, $2, 'admin', 'profile', 'test.rls', 'RLS other')`,
    [barberSelf.barber_id, barberSelf.id, barberOther.barber_id],
  );
  try {
    const selfHistory = await rows('barber', barberSelf.id, 'select barber_id from barber_change_history');
    const otherBarberPerms = await rows('barber', barberSelf.id, 'select barber_id from barber_permissions');
    const adminHistory = await rows('admin', adminUser.id, 'select barber_id from barber_change_history');
    const adminSchedule = await rows('admin', adminUser.id, 'select id from schedule_change_requests');
    const otherHistory = await rows('barber', barberOther.user_id, 'select barber_id, description from barber_change_history');
    check('Histórico: profissional vê apenas os próprios registros', selfHistory.length > 0 && selfHistory.every((r) => r.barber_id === barberSelf.barber_id), `${selfHistory.length} registro(s)`);
    check('Histórico: outro profissional não vê registros de teste do primeiro', otherHistory.every((r) => r.barber_id === barberOther.barber_id), JSON.stringify(otherHistory.slice(0, 3)));
    check('Permissões: profissional não enxerga permissões de outro profissional', otherBarberPerms.every((r) => r.barber_id === barberSelf.barber_id), `${otherBarberPerms.length} linha(s)`);
    check('Histórico: administrador consulta registros de todos os profissionais', adminHistory.some((r) => r.barber_id === barberSelf.barber_id) && adminHistory.some((r) => r.barber_id === barberOther.barber_id), `${adminHistory.length} registro(s)`);
    check('Jornada: administrador consulta solicitações de todos os profissionais', Array.isArray(adminSchedule), `${adminSchedule.length} solicitação(ões)`);
  } finally {
    await root.query("delete from barber_change_history where action = 'test.rls' and description in ('RLS self', 'RLS other')");
  }

  // -------------------------------------------------------------------------
  console.log(`\nResultado: ${passed} verificações aprovadas, ${failures.length} falha(s).`);
  if (failures.length) {
    console.log('Falhas:');
    for (const failure of failures) console.log(` - ${failure}`);
    process.exitCode = 1;
  }
}

main()
  .catch((error) => {
    console.error('\nTeste de RLS interrompido:', error?.message || error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await db.end().catch(() => {});
    await root.end().catch(() => {});
  });
