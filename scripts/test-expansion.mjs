#!/usr/bin/env node
/**
 * Teste de integração da EXPANSÃO — Vértice Barbearia.
 *
 * Cobre: área do cliente (cadastro/login/recuperação/perfil/senha/agendamentos),
 * fidelidade (crédito, idempotência, resgate, estorno, saldo, categorias, ajustes,
 * desativação), avaliações (criação, duplicidade, moderação, denúncias, privacidade,
 * imutabilidade) e área do barbeiro (agenda, status, solicitações de folga, perfil,
 * senha, desativação/reativação de acesso, comissões, desempenho) + RBAC.
 *
 * Pré-requisitos: banco migrado/populado e servidor de produção em execução.
 * Uso: npm run test:expansion
 * O teste roda contra TEST_BASE_URL (padrão http://localhost:3000) e remove os
 * registros de QA ao final via DIRECT_DATABASE_URL (quando definido).
 */
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const BASE = (process.env.TEST_BASE_URL || 'http://localhost:3000').replace(/\/$/, '');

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

// ---------------------------------------------------------------------------
// Utilidades
// ---------------------------------------------------------------------------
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
  return Boolean(condition);
}

function ensure(label, condition, detail = '') {
  if (!check(label, Boolean(condition), detail)) {
    throw new Error(`Pré-requisito falhou: ${label}${detail ? ` — ${detail}` : ''}`);
  }
}

function section(title) {
  console.log(`\n== ${title}`);
}

function fmtError(res) {
  if (!res) return 'sem resposta';
  if (res.error) {
    const fields = res.error.details?.fieldErrors ? ` campos=${Object.keys(res.error.details.fieldErrors).join(',')}` : '';
    return `${res.error.code}: ${res.error.message}${fields}`;
  }
  return `HTTP ${res.status}`;
}

function sha256(value) {
  return createHash('sha256').update(value).digest('hex');
}

function addDaysStr(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

function todayStrInTz(tz) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

class Session {
  constructor(name) {
    this.name = name;
    this.cookies = new Map();
  }

  cookieHeader() {
    return [...this.cookies.entries()].map(([key, value]) => `${key}=${value}`).join('; ');
  }

  storeCookies(res) {
    const list = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
    for (const raw of list) {
      const [pair] = raw.split(';');
      const eq = pair.indexOf('=');
      if (eq === -1) continue;
      const key = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      if (!value || /max-age=0|expires=thu, 01 jan 1970/i.test(raw)) this.cookies.delete(key);
      else this.cookies.set(key, value);
    }
  }

  async request(method, urlPath, { body, headers = {}, csrf = true } = {}) {
    const finalHeaders = { Accept: 'application/json', ...headers };
    const cookie = this.cookieHeader();
    if (cookie) finalHeaders.Cookie = cookie;
    if (method !== 'GET' && csrf && finalHeaders['X-Requested-With'] === undefined) {
      finalHeaders['X-Requested-With'] = 'vertice-web';
      finalHeaders.Origin = BASE;
      finalHeaders.Referer = `${BASE}/`;
    }
    let payload;
    if (body !== undefined) {
      finalHeaders['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    const res = await fetch(`${BASE}${urlPath}`, { method, headers: finalHeaders, body: payload, redirect: 'manual' });
    this.storeCookies(res);
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    return { status: res.status, body: json, data: json?.data, error: json?.error, raw: text };
  }

  async page(urlPath) {
    const headers = { Accept: 'text/html' };
    const cookie = this.cookieHeader();
    if (cookie) headers.Cookie = cookie;
    const res = await fetch(`${BASE}${urlPath}`, { headers, redirect: 'manual' });
    this.storeCookies(res);
    const text = await res.text();
    return { status: res.status, location: res.headers.get('location'), text };
  }
}

// ---------------------------------------------------------------------------
// Limpeza dos dados de QA da expansão (conexão direta de administração)
// ---------------------------------------------------------------------------
async function runCleanup(state) {
  const direct = state.direct;
  if (!direct) return;
  const tracked = state.cleanupIds;
  try {
    const usersRes = await direct.query("select id from users where email like 'qa.exp.%@vertice.test'");
    const userIds = [...new Set([...usersRes.rows.map((r) => r.id), ...tracked.users])];
    const clientsRes = await direct.query(
      `select id from clients
        where email like 'qa.exp.%@vertice.test' or user_id = any($1::uuid[]) or phone = any($2::text[]) or id = any($3::uuid[])`,
      [userIds, state.phones, tracked.clients],
    );
    const clientIds = clientsRes.rows.map((r) => r.id);
    const barbersRes = await direct.query('select id from barbers where user_id = any($1::uuid[]) or id = any($2::uuid[])', [userIds, tracked.barbers]);
    const barberIds = barbersRes.rows.map((r) => r.id);
    const servicesRes = await direct.query("select id from services where id = any($1::uuid[]) or name like 'Serviço QA Expansão%'", [tracked.services]);
    const serviceIds = servicesRes.rows.map((r) => r.id);
    const rewardsRes = await direct.query("select id from rewards where id = any($1::uuid[]) or name like 'Recompensa QA %'", [tracked.rewards]);
    const rewardIds = rewardsRes.rows.map((r) => r.id);

    const apptRes = await direct.query(
      `select id from appointments
        where id = any($1::uuid[]) or client_id = any($2::uuid[]) or barber_id = any($3::uuid[]) or service_id = any($4::uuid[])`,
      [tracked.appointments, clientIds, barberIds, serviceIds],
    );
    const appointmentIds = apptRes.rows.map((r) => r.id);
    const paymentIds = (await direct.query('select id from payments where appointment_id = any($1::uuid[])', [appointmentIds])).rows.map((r) => r.id);
    const reviewIds = (await direct.query(
      'select id from appointment_reviews where appointment_id = any($1::uuid[]) or client_id = any($2::uuid[]) or barber_id = any($3::uuid[])',
      [appointmentIds, clientIds, barberIds],
    )).rows.map((r) => r.id);
    const reportIds = (await direct.query(
      'select id from review_reports where review_id = any($1::uuid[]) or reporter_client_id = any($2::uuid[]) or reporter_user_id = any($3::uuid[])',
      [reviewIds, clientIds, userIds],
    )).rows.map((r) => r.id);
    const requestIds = barberIds.length
      ? (await direct.query('select id from availability_requests where barber_id = any($1::uuid[])', [barberIds])).rows.map((r) => r.id)
      : [];
    const blockIds = barberIds.length
      ? (await direct.query('select id from schedule_blocks where barber_id = any($1::uuid[])', [barberIds])).rows.map((r) => r.id)
      : [];
    const redemptionIds = (await direct.query(
      'select id from reward_redemptions where client_id = any($1::uuid[]) or reward_id = any($2::uuid[])',
      [clientIds, rewardIds],
    )).rows.map((r) => r.id);

    if (reportIds.length) await direct.query('delete from review_reports where id = any($1::uuid[])', [reportIds]);
    if (reviewIds.length) await direct.query('delete from appointment_reviews where id = any($1::uuid[])', [reviewIds]);
    if (barberIds.length) await direct.query('delete from availability_requests where barber_id = any($1::uuid[])', [barberIds]);
    if (barberIds.length) await direct.query('delete from schedule_blocks where barber_id = any($1::uuid[])', [barberIds]);
    if (clientIds.length) await direct.query('delete from loyalty_transactions where client_id = any($1::uuid[])', [clientIds]);
    if (clientIds.length || rewardIds.length) {
      await direct.query('delete from reward_redemptions where client_id = any($1::uuid[]) or reward_id = any($2::uuid[])', [clientIds, rewardIds]);
    }
    if (appointmentIds.length) await direct.query('delete from payments where appointment_id = any($1::uuid[])', [appointmentIds]);
    if (appointmentIds.length) await direct.query('delete from appointments where id = any($1::uuid[])', [appointmentIds]);
    if (rewardIds.length) await direct.query('delete from rewards where id = any($1::uuid[])', [rewardIds]);
    if (barberIds.length) await direct.query('delete from barbers where id = any($1::uuid[])', [barberIds]);
    if (serviceIds.length) await direct.query('delete from services where id = any($1::uuid[])', [serviceIds]);
    if (clientIds.length) await direct.query('delete from clients where id = any($1::uuid[])', [clientIds]);

    const entityIds = [
      ...userIds, ...clientIds, ...barberIds, ...serviceIds, ...rewardIds, ...appointmentIds,
      ...paymentIds, ...reviewIds, ...reportIds, ...requestIds, ...blockIds, ...redemptionIds,
      ...(tracked.requests ?? []),
    ].filter(Boolean).map(String);
    if (entityIds.length || userIds.length) {
      await direct.query(
        'delete from audit_logs where entity_id = any($1::text[]) or user_id = any($2::uuid[])',
        [entityIds, userIds],
      );
    }
    if (userIds.length) await direct.query('delete from password_reset_tokens where user_id = any($1::uuid[])', [userIds]);
    if (userIds.length) await direct.query('delete from sessions where user_id = any($1::uuid[])', [userIds]);
    if (userIds.length) await direct.query('delete from users where id = any($1::uuid[])', [userIds]);
    await direct.query('delete from sessions where user_id not in (select id from users)');
    await direct.query('delete from rate_limits');

    if (state.origConfig) {
      const c = state.origConfig;
      await direct.query(
        `update settings set
           loyalty_enabled = $1, loyalty_points_per_real = $2, loyalty_expiry_days = $3,
           tier_silver_min_cents = $4, tier_gold_min_cents = $5,
           tier_bronze_benefits = $6, tier_silver_benefits = $7, tier_gold_benefits = $8,
           default_commission_percent = $9, updated_at = now()
         where id = 1`,
        [
          c.loyaltyEnabled, c.pointsPerReal, c.expiryDays, c.tierSilverMinCents, c.tierGoldMinCents,
          c.tierBronzeBenefits ?? '', c.tierSilverBenefits ?? '', c.tierGoldBenefits ?? '', c.defaultCommissionPercent,
        ],
      );
    }
    console.log('\nLimpeza: dados de QA da expansão removidos e configurações restauradas.');
  } catch (error) {
    console.error('\nFalha na limpeza dos dados de QA:', error?.message || error);
  }
}

// ---------------------------------------------------------------------------
// Fluxo principal
// ---------------------------------------------------------------------------
async function main() {
  const stamp = Date.now().toString(36);
  const tail = (n) => String(Date.now() + n).slice(-8);

  const emailA = `qa.exp.cli.a.${stamp}@vertice.test`;
  const phoneA = `119${tail(1)}`;
  const emailB = `qa.exp.cli.b.${stamp}@vertice.test`;
  const phoneB = `119${tail(2)}`;
  const emailBarberA = `qa.exp.barber.a.${stamp}@vertice.test`;
  const phoneBarberA = `119${tail(3)}`;
  const emailBarberB = `qa.exp.barber.b.${stamp}@vertice.test`;
  const phoneBarberB = `119${tail(4)}`;

  const state = {
    direct: null,
    origConfig: null,
    phones: [phoneA, phoneB, phoneBarberA, phoneBarberB],
    cleanupIds: { users: [], clients: [], barbers: [], services: [], rewards: [], appointments: [], requests: [] },
  };

  const admin = new Session('admin');
  const anon = new Session('anon');
  const clientA = new Session('clientA');
  const clientB = new Session('clientB');
  const barberA = new Session('barberA');
  const barberB = new Session('barberB');

  let direct = null;

  try {
    // Ping do servidor
    const ping = await anon.request('GET', '/api/auth/me');
    if (ping.status !== 200) {
      console.error(`Servidor indisponível em ${BASE} (HTTP ${ping.status}). Inicie com "npm run start" ou "npm run dev".`);
      process.exitCode = 1;
      return;
    }

    if (process.env.DIRECT_DATABASE_URL) {
      direct = new pg.Client({ connectionString: process.env.DIRECT_DATABASE_URL });
      await direct.connect();
      state.direct = direct;
    } else {
      console.log('(aviso: DIRECT_DATABASE_URL não definido; verificações diretas no banco serão ignoradas)');
    }
    const dbRows = async (sql, params = []) => (direct ? (await direct.query(sql, params)).rows : []);
    const dbOne = async (sql, params = []) => (await dbRows(sql, params))[0] ?? null;

    // =======================================================================
    section('0. Preparação: sessão administrativa, configurações, serviço e profissionais de QA');
    // =======================================================================
    const meAnon = await anon.request('GET', '/api/auth/me');
    check('Visitante sem sessão não tem usuário autenticado', meAnon.status === 200 && meAnon.data?.user === null, JSON.stringify(meAnon.body));

    const adminLogin = await admin.request('POST', '/api/auth/login', { body: { email: 'admin@vertice.demo', password: 'Vertice@2026' } });
    ensure('Login administrativo demo funciona', adminLogin.status === 200 && adminLogin.data?.user?.role === 'admin', fmtError(adminLogin));

    const settingsRes = await admin.request('GET', '/api/admin/settings');
    ensure('Administrador carrega configurações', settingsRes.status === 200 && Boolean(settingsRes.data?.settings), fmtError(settingsRes));
    const settings = settingsRes.data.settings;
    const tz = settings.timezone;
    const today = todayStrInTz(tz);
    check('Fuso horário da barbearia é America/Sao_Paulo', tz === 'America/Sao_Paulo', `tz=${tz}`);

    const configRes = await admin.request('GET', '/api/admin/loyalty/config');
    ensure('Administrador carrega configuração de fidelidade', configRes.status === 200 && Boolean(configRes.data?.config), fmtError(configRes));
    state.origConfig = configRes.data.config;
    const origConfig = state.origConfig;
    const configPayload = (overrides = {}) => ({
      loyaltyEnabled: origConfig.loyaltyEnabled,
      loyaltyPointsPerReal: origConfig.pointsPerReal,
      loyaltyExpiryDays: origConfig.expiryDays,
      tierSilverMinCents: origConfig.tierSilverMinCents,
      tierGoldMinCents: origConfig.tierGoldMinCents,
      tierBronzeBenefits: origConfig.tierBronzeBenefits ?? '',
      tierSilverBenefits: origConfig.tierSilverBenefits ?? '',
      tierGoldBenefits: origConfig.tierGoldBenefits ?? '',
      defaultCommissionPercent: origConfig.defaultCommissionPercent,
      ...overrides,
    });

    const svcRes = await admin.request('POST', '/api/admin/services', {
      body: {
        name: `Serviço QA Expansão ${stamp}`,
        description: 'Serviço criado pelo teste de QA da expansão.',
        priceCents: 8000,
        durationMin: 30,
        imageUrl: '',
        active: true,
        sortOrder: 98,
      },
    });
    ensure('Administrador cria serviço de QA', svcRes.status === 201 && Boolean(svcRes.data?.service?.id), fmtError(svcRes));
    const serviceId = svcRes.data.service.id;
    const serviceName = svcRes.data.service.name;
    state.cleanupIds.services.push(serviceId);

    const schedule = Array.from({ length: 7 }, (_, weekday) => (weekday === 0
      ? { weekday, isDayOff: true, startTime: null, endTime: null, breakStart: null, breakEnd: null }
      : { weekday, isDayOff: false, startTime: '09:00', endTime: '19:00', breakStart: '12:00', breakEnd: '13:00' }));

    const barberNameA = `Barbeiro QA A ${stamp}`;
    const barberNameB = `Barbeiro QA B ${stamp}`;
    const barberPayloadA = {
      name: barberNameA, bio: 'Profissional de QA da expansão.', photoUrl: '', specialties: ['Corte', 'Barba'],
      instagram: '', active: true, sortOrder: 98, serviceIds: [serviceId], email: emailBarberA, phone: phoneBarberA,
      password: 'Vertice@2026', schedule,
    };
    const barberPayloadB = {
      ...barberPayloadA, name: barberNameB, email: emailBarberB, phone: phoneBarberB, sortOrder: 97,
    };

    const createBarberA = await admin.request('POST', '/api/admin/barbers', { body: barberPayloadA });
    ensure('Administrador cria profissional A com acesso próprio', createBarberA.status === 201 && Boolean(createBarberA.data?.barber?.id), fmtError(createBarberA));
    const barberAId = createBarberA.data.barber.id;
    state.cleanupIds.barbers.push(barberAId);
    if (createBarberA.data.barber.userId) state.cleanupIds.users.push(createBarberA.data.barber.userId);
    check('Profissional A criado com login vinculado e ativo',
      createBarberA.data.barber.hasLogin === true && createBarberA.data.barber.userActive === true, JSON.stringify({ hasLogin: createBarberA.data.barber.hasLogin, userActive: createBarberA.data.barber.userActive }));
    check('Profissional A habilitado no serviço de QA', (createBarberA.data.barber.serviceIds ?? []).includes(serviceId));
    check('Profissional A com expediente semanal salvo (7 dias)', (createBarberA.data.barber.schedule ?? []).length === 7);

    const createBarberB = await admin.request('POST', '/api/admin/barbers', { body: barberPayloadB });
    ensure('Administrador cria profissional B com acesso próprio', createBarberB.status === 201 && Boolean(createBarberB.data?.barber?.id), fmtError(createBarberB));
    const barberAUserId = (await dbOne('select user_id from barbers where id = $1', [barberAId]))?.user_id ?? null;
    const barberBId = createBarberB.data.barber.id;
    state.cleanupIds.barbers.push(barberBId);
    const barberBUserId = (await dbOne('select user_id from barbers where id = $1', [barberBId]))?.user_id ?? null;
    if (barberBUserId) state.cleanupIds.users.push(barberBUserId);
    if (direct) {
      check('Banco vincula usuários de login aos profissionais de QA', Boolean(barberAUserId && barberBUserId));
    }

    // =======================================================================
    section('1. Área do cliente: cadastro, sessão, CSRF, recuperação de senha e perfil');
    // =======================================================================
    const clientAName = 'Cliente QA Expansão';
    const registerA = await clientA.request('POST', '/api/auth/register', {
      body: { name: clientAName, email: emailA, phone: phoneA, password: 'Vertice@2026' },
    });
    ensure('Cliente A cria conta própria', registerA.status === 201 && Boolean(registerA.data?.user?.id) && registerA.data.user.role === 'client', fmtError(registerA));
    state.cleanupIds.users.push(registerA.data.user.id);

    const userARow = await dbOne('select id, name, email, phone, role::text as role, active, password_hash, pref_email_reminders, pref_whatsapp_reminders, pref_promotions, pref_public_reviews from users where id = $1', [registerA.data.user.id]);
    if (direct) {
      check('Conta de cliente persistida com papel client e ativa', userARow?.role === 'client' && userARow?.active === true);
      check('Senha do cliente armazenada como hash bcrypt (nunca em texto puro)',
        typeof userARow?.password_hash === 'string' && userARow.password_hash.startsWith('$2') && userARow.password_hash !== 'Vertice@2026' && userARow.password_hash.length >= 55);
    }
    const clientARow = await dbOne('select id, name, email, phone from clients where user_id = $1', [registerA.data.user.id]);
    if (direct) {
      check('Cadastro de cliente (clients) criado e vinculado ao usuário', clientARow?.email === emailA && clientARow?.name === clientAName);
    }
    const clientAId = clientARow?.id ?? null;
    if (clientAId) state.cleanupIds.clients.push(clientAId);

    const meReg = await clientA.request('GET', '/api/auth/me');
    check('Sessão do cliente A ativa após cadastro', meReg.status === 200 && meReg.data?.user?.email === emailA && meReg.data.user.role === 'client', fmtError(meReg));

    const dupEmail = await anon.request('POST', '/api/auth/register', {
      body: { name: 'Outro Cliente QA', email: emailA, phone: `119${tail(5)}`, password: 'Vertice@2026' },
    });
    check('Cadastro com e-mail repetido é rejeitado', dupEmail.status === 409 && dupEmail.error?.code === 'EMAIL_TAKEN', fmtError(dupEmail));

    const invalidReg = await anon.request('POST', '/api/auth/register', {
      body: { name: 'X', email: 'nao-e-email', phone: '123', password: 'curta' },
    });
    check('Cadastro com dados inválidos retorna erros por campo',
      invalidReg.status === 422 && invalidReg.error?.code === 'VALIDATION_ERROR'
        && Boolean(invalidReg.error?.details?.fieldErrors?.email)
        && Boolean(invalidReg.error?.details?.fieldErrors?.phone)
        && Boolean(invalidReg.error?.details?.fieldErrors?.password)
        && Boolean(invalidReg.error?.details?.fieldErrors?.name),
      fmtError(invalidReg));

    const csrfMissing = await anon.request('POST', '/api/auth/login', { body: { email: 'admin@vertice.demo', password: 'Vertice@2026' }, csrf: false });
    check('POST sem cabeçalho de origem é bloqueado (CSRF)', csrfMissing.status === 403 && csrfMissing.error?.code === 'CSRF_HEADER_MISSING', fmtError(csrfMissing));
    const csrfOrigin = await anon.request('POST', '/api/auth/login', {
      body: { email: 'admin@vertice.demo', password: 'Vertice@2026' },
      headers: { 'X-Requested-With': 'vertice-web', Origin: 'https://invasor.example', Referer: 'https://invasor.example/' },
      csrf: false,
    });
    check('POST de origem estrangeira é bloqueado (CSRF)', csrfOrigin.status === 403 && csrfOrigin.error?.code === 'CSRF_ORIGIN_MISMATCH', fmtError(csrfOrigin));

    const probe = new Session('probe');
    const wrongPass = await probe.request('POST', '/api/auth/login', { body: { email: emailA, password: 'SenhaErrada@2026' } });
    check('Login com senha incorreta é recusado', wrongPass.status === 401 && wrongPass.error?.code === 'INVALID_CREDENTIALS', fmtError(wrongPass));
    check('Tentativa falha não cria sessão', probe.cookies.size === 0);

    const logoutA = await clientA.request('POST', '/api/auth/logout', { body: {} });
    check('Cliente A encerra a própria sessão', logoutA.status === 200 && logoutA.data?.success === true, fmtError(logoutA));
    const meAfterLogout = await clientA.request('GET', '/api/auth/me');
    check('Após logout a sessão deixa de autenticar', meAfterLogout.data?.user === null, JSON.stringify(meAfterLogout.body));
    const loyaltyAfterLogout = await clientA.request('GET', '/api/account/loyalty');
    check('Rota protegida responde 401 sem sessão', loyaltyAfterLogout.status === 401, `HTTP ${loyaltyAfterLogout.status}`);

    const loginA0 = await clientA.request('POST', '/api/auth/login', { body: { email: emailA, password: 'Vertice@2026' } });
    check('Cliente A faz login novamente', loginA0.status === 200 && loginA0.data?.user?.email === emailA, fmtError(loginA0));

    // --- Recuperação de senha (resposta genérica em produção) ---
    const forgotExisting = await anon.request('POST', '/api/auth/forgot-password', { body: { email: emailA } });
    check('Solicitação de recuperação para e-mail existente responde de forma genérica (200, sem link)',
      forgotExisting.status === 200 && forgotExisting.data?.requested === true && forgotExisting.data?.resetUrl === undefined, fmtError(forgotExisting));
    const forgotUnknown = await anon.request('POST', '/api/auth/forgot-password', { body: { email: `qa.exp.naoexiste.${stamp}@vertice.test` } });
    check('Solicitação de recuperação para e-mail inexistente responde igual (não revela cadastro)',
      forgotUnknown.status === 200 && forgotUnknown.data?.requested === true && forgotUnknown.data?.resetUrl === undefined, fmtError(forgotUnknown));

    let resetToken = null;
    if (direct) {
      resetToken = randomBytes(32).toString('base64url');
      const created = await dbOne('select * from auth_password_reset_create($1, $2, $3)', [emailA, sha256(resetToken), new Date(Date.now() + 30 * 60 * 1000)]);
      check('Token de recuperação é criado para a conta (armazenado apenas como hash)', created?.user_id === registerA.data.user.id, JSON.stringify(created));
      const stored = await dbOne('select token_hash, used_at from password_reset_tokens where token_hash = $1', [sha256(resetToken)]);
      check('Banco guarda o hash SHA-256 do token, não o token em claro', stored?.token_hash === sha256(resetToken) && stored.token_hash !== resetToken);
    }

    if (resetToken) {
      const resetShort = await anon.request('POST', '/api/auth/reset-password', { body: { token: resetToken, password: 'fraca' } });
      check('Redefinição com senha fraca é rejeitada', resetShort.status === 422 && Boolean(resetShort.error?.details?.fieldErrors?.password), fmtError(resetShort));
      const resetOk = await anon.request('POST', '/api/auth/reset-password', { body: { token: resetToken, password: 'NovaSenha@2026' } });
      check('Redefinição de senha com token válido funciona', resetOk.status === 200 && resetOk.data?.reset === true, fmtError(resetOk));

      const meOldSession = await clientA.request('GET', '/api/auth/me');
      check('Redefinição invalida as sessões antigas do usuário', meOldSession.data?.user === null, JSON.stringify(meOldSession.body));

      const oldPassLogin = await probe.request('POST', '/api/auth/login', { body: { email: emailA, password: 'Vertice@2026' } });
      check('Senha antiga deixa de funcionar após redefinição', oldPassLogin.status === 401, `HTTP ${oldPassLogin.status}`);
      const newPassLogin = await probe.request('POST', '/api/auth/login', { body: { email: emailA, password: 'NovaSenha@2026' } });
      check('Nova senha permite login', newPassLogin.status === 200 && newPassLogin.data?.user?.email === emailA, fmtError(newPassLogin));
      clientA.cookies = new Map(probe.cookies);

      const reuse = await anon.request('POST', '/api/auth/reset-password', { body: { token: resetToken, password: 'OutraSenha@2026' } });
      check('Token de recuperação não pode ser reutilizado', reuse.status === 422 && reuse.error?.code === 'INVALID_RESET_TOKEN' && Boolean(reuse.error?.details?.fieldErrors?.token), fmtError(reuse));
      const garbage = await anon.request('POST', '/api/auth/reset-password', { body: { token: randomBytes(32).toString('base64url'), password: 'OutraSenha@2026' } });
      check('Token inexistente é recusado', garbage.status === 422 && garbage.error?.code === 'INVALID_RESET_TOKEN', fmtError(garbage));

      const expiredToken = randomBytes(32).toString('base64url');
      await dbRows('select * from auth_password_reset_create($1, $2, $3)', [emailA, sha256(expiredToken), new Date(Date.now() - 60 * 1000)]);
      const expiredUse = await anon.request('POST', '/api/auth/reset-password', { body: { token: expiredToken, password: 'OutraSenha@2026' } });
      check('Token expirado é recusado', expiredUse.status === 422 && expiredUse.error?.code === 'INVALID_RESET_TOKEN', fmtError(expiredUse));
    }

    // --- Cliente B ---
    const clientBName = 'Segundo Cliente QA';
    const registerB = await clientB.request('POST', '/api/auth/register', {
      body: { name: clientBName, email: emailB, phone: phoneB, password: 'Vertice@2026' },
    });
    ensure('Cliente B cria conta própria', registerB.status === 201 && Boolean(registerB.data?.user?.id), fmtError(registerB));
    state.cleanupIds.users.push(registerB.data.user.id);
    const clientBRow = await dbOne('select id from clients where user_id = $1', [registerB.data.user.id]);
    const clientBId = clientBRow?.id ?? null;
    if (clientBId) state.cleanupIds.clients.push(clientBId);

    // --- Perfil ---
    let clientAPassword = 'NovaSenha@2026';
    const profileUpdate = await clientA.request('PATCH', '/api/account/profile', {
      body: {
        name: 'Cliente QA Expansão Editado', email: emailA, phone: phoneA,
        prefEmailReminders: false, prefWhatsappReminders: true, prefPromotions: false,
      },
    });
    check('Cliente A atualiza o próprio perfil e preferências',
      profileUpdate.status === 200 && profileUpdate.data?.user?.name === 'Cliente QA Expansão Editado'
        && profileUpdate.data?.user?.prefs?.emailReminders === false
        && profileUpdate.data?.user?.prefs?.whatsappReminders === true
        && profileUpdate.data?.user?.prefs?.promotions === false,
      fmtError(profileUpdate));
    if (direct) {
      const afterProfile = await dbOne('select name, pref_email_reminders, pref_promotions, pref_whatsapp_reminders from users where id = $1', [registerA.data.user.id]);
      const clientAfter = await dbOne('select name from clients where id = $1', [clientAId]);
      check('Preferências e nome persistidos no banco (users + clients)',
        afterProfile?.pref_email_reminders === false && afterProfile?.pref_promotions === false && afterProfile?.pref_whatsapp_reminders === true
          && clientAfter?.name === 'Cliente QA Expansão Editado');
    }
    const profileDupEmail = await clientA.request('PATCH', '/api/account/profile', { body: { name: 'Cliente QA Expansão Editado', email: emailB, phone: phoneA } });
    check('Cliente não pode assumir o e-mail de outra conta',
      profileDupEmail.status === 409 && profileDupEmail.error?.code === 'EMAIL_TAKEN' && Boolean(profileDupEmail.error?.details?.fieldErrors?.email), fmtError(profileDupEmail));
    const profileDupPhone = await clientA.request('PATCH', '/api/account/profile', { body: { name: 'Cliente QA Expansão Editado', email: emailA, phone: phoneB } });
    check('Cliente não pode assumir o telefone de outra conta',
      profileDupPhone.status === 409 && profileDupPhone.error?.code === 'PHONE_TAKEN' && Boolean(profileDupPhone.error?.details?.fieldErrors?.phone), fmtError(profileDupPhone));
    const profileInvalid = await clientA.request('PATCH', '/api/account/profile', { body: { name: 'A', email: 'x', phone: '1' } });
    check('Perfil com dados inválidos é rejeitado', profileInvalid.status === 422 && Boolean(profileInvalid.error?.details?.fieldErrors?.name), fmtError(profileInvalid));

    const wrongCurrent = await clientA.request('POST', '/api/account/password', { body: { currentPassword: 'Errada@2026', newPassword: 'FinalSenha@2026' } });
    check('Troca de senha exige a senha atual correta',
      wrongCurrent.status === 422 && wrongCurrent.error?.code === 'INVALID_PASSWORD' && Boolean(wrongCurrent.error?.details?.fieldErrors?.currentPassword), fmtError(wrongCurrent));
    const changePass = await clientA.request('POST', '/api/account/password', { body: { currentPassword: clientAPassword, newPassword: 'FinalSenha@2026' } });
    check('Cliente A altera a própria senha', changePass.status === 200 && changePass.data?.changed === true, fmtError(changePass));
    clientAPassword = 'FinalSenha@2026';
    const loginOldAfterChange = await probe.request('POST', '/api/auth/login', { body: { email: emailA, password: 'NovaSenha@2026' } });
    check('Senha anterior não funciona após a troca', loginOldAfterChange.status === 401, `HTTP ${loginOldAfterChange.status}`);
    const loginNewAfterChange = await probe.request('POST', '/api/auth/login', { body: { email: emailA, password: clientAPassword } });
    check('Nova senha do cliente funciona no login', loginNewAfterChange.status === 200, fmtError(loginNewAfterChange));
    clientA.cookies = new Map(probe.cookies);
    probe.cookies.clear();

    // =======================================================================
    section('2. Agendamentos do cliente: criação vinculada, isolamento, reagendamento e cancelamento');
    // =======================================================================
    async function getSlots(session, svcId, barberId, dateStr) {
      const res = await session.request('GET', `/api/availability?serviceId=${svcId}&barberId=${barberId}&date=${dateStr}`);
      return res.status === 200 && !res.data?.closed ? (res.data?.slots ?? []) : [];
    }
    const usedDates = new Set();
    async function findOpenDate(svcId, barberId, minSlots, minOffset = 2, maxOffset = 50) {
      for (let offset = minOffset; offset <= maxOffset; offset += 1) {
        const dateStr = addDaysStr(today, offset);
        if (usedDates.has(dateStr)) continue;
        const slots = await getSlots(anon, svcId, barberId, dateStr);
        if (slots.length >= minSlots) return { date: dateStr, slots };
      }
      return null;
    }

    const chosen = await findOpenDate(serviceId, barberAId, 6);
    ensure('Disponibilidade aberta encontrada para o profissional A', Boolean(chosen), 'nenhuma data com horários livres');
    const chosenDate = chosen.date;
    usedDates.add(chosenDate);
    const t1 = chosen.slots[1].time;
    const tB = chosen.slots[3].time;
    const t2 = chosen.slots[5].time;

    const bookA1 = await clientA.request('POST', '/api/bookings', {
      body: { serviceId, barberId: barberAId, date: chosenDate, time: t1, name: 'Cliente QA Expansão Editado', email: emailA, phone: phoneA },
    });
    ensure('Cliente A cria reserva A1 pelo fluxo público autenticado', bookA1.status === 201 && Boolean(bookA1.data?.booking?.id), fmtError(bookA1));
    const bookingA1 = bookA1.data.booking;
    state.cleanupIds.appointments.push(bookingA1.id);
    check('Reserva A1 vinculada ao cadastro do cliente logado', bookingA1.clientId === clientAId, `clientId=${bookingA1.clientId} esperado=${clientAId}`);
    check('Reserva A1 criada com status conforme configuração', bookingA1.status === (settings.autoConfirm ? 'confirmed' : 'scheduled'), `status=${bookingA1.status}`);
    const originalA1Start = bookingA1.startsAt;

    const bookB1 = await clientB.request('POST', '/api/bookings', {
      body: { serviceId, barberId: barberAId, date: chosenDate, time: tB, name: clientBName, email: emailB, phone: phoneB },
    });
    ensure('Cliente B cria reserva B1 no mesmo profissional', bookB1.status === 201 && Boolean(bookB1.data?.booking?.id), fmtError(bookB1));
    const bookingB1 = bookB1.data.booking;
    state.cleanupIds.appointments.push(bookingB1.id);
    check('Reserva B1 vinculada ao cadastro do cliente B', bookingB1.clientId === clientBId);

    const htmlA = await clientA.page('/minha-conta');
    check('Página /minha-conta autenticada renderiza somente os agendamentos do cliente A',
      htmlA.status === 200 && htmlA.text.includes(serviceName) && htmlA.text.includes(barberNameA)
        && htmlA.text.includes(bookingA1.code) && !htmlA.text.includes(bookingB1.code),
      `HTTP ${htmlA.status}`);
    const htmlAnon = await anon.page('/minha-conta');
    check('Página /minha-conta redireciona visitante para o login',
      htmlAnon.status >= 300 && htmlAnon.status < 400 && String(htmlAnon.location ?? '').includes('/entrar'), `HTTP ${htmlAnon.status} location=${htmlAnon.location}`);

    const crossCancel = await clientB.request('POST', `/api/account/appointments/${bookingA1.id}/cancel`, { body: {} });
    check('Cliente B não cancela agendamento do cliente A', crossCancel.status === 404 && crossCancel.error?.code === 'NOT_FOUND', fmtError(crossCancel));

    const reschedPast = await clientA.request('POST', `/api/account/appointments/${bookingA1.id}/reschedule`, { body: { date: addDaysStr(today, -1), time: t1 } });
    check('Reagendamento para data passada é recusado', reschedPast.status === 422 && reschedPast.error?.code === 'SLOT_UNAVAILABLE', fmtError(reschedPast));

    const reschedOccupied = await clientA.request('POST', `/api/account/appointments/${bookingA1.id}/reschedule`, { body: { date: chosenDate, time: tB } });
    check('Reagendamento para horário ocupado por outro cliente é recusado', reschedOccupied.status === 422 && reschedOccupied.error?.code === 'SLOT_UNAVAILABLE', fmtError(reschedOccupied));

    const crossResched = await clientB.request('POST', `/api/account/appointments/${bookingA1.id}/reschedule`, { body: { date: chosenDate, time: t2 } });
    check('Cliente B não reagenda agendamento do cliente A', crossResched.status === 404 && crossResched.error?.code === 'NOT_FOUND', fmtError(crossResched));

    const reschedOk = await clientA.request('POST', `/api/account/appointments/${bookingA1.id}/reschedule`, { body: { date: chosenDate, time: t2 } });
    check('Cliente A reagenda o próprio agendamento',
      reschedOk.status === 200 && Boolean(reschedOk.data?.booking?.id) && reschedOk.data.booking.startsAt !== originalA1Start && reschedOk.data.booking.rescheduleCount === 1,
      fmtError(reschedOk));

    const cancelA1 = await clientA.request('POST', `/api/account/appointments/${bookingA1.id}/cancel`, { body: {} });
    check('Cliente A cancela o próprio agendamento', cancelA1.status === 200 && cancelA1.data?.cancelled === true && cancelA1.data?.id === bookingA1.id, fmtError(cancelA1));
    if (direct) {
      const cancelRow = await dbOne('select status::text as status, cancelled_at from appointments where id = $1', [bookingA1.id]);
      check('Cancelamento persistido no banco', cancelRow?.status === 'cancelled' && Boolean(cancelRow?.cancelled_at));
    }
    const cancelAgain = await clientA.request('POST', `/api/account/appointments/${bookingA1.id}/cancel`, { body: {} });
    check('Cancelamento repetido é recusado', cancelAgain.status === 409 && cancelAgain.error?.code === 'NOT_CANCELLABLE', fmtError(cancelAgain));
    const reschedCancelled = await clientA.request('POST', `/api/account/appointments/${bookingA1.id}/reschedule`, { body: { date: chosenDate, time: t1 } });
    check('Reagendamento de agendamento cancelado é recusado', reschedCancelled.status === 409 && reschedCancelled.error?.code === 'NOT_RESCHEDULABLE', fmtError(reschedCancelled));

    // =======================================================================
    section('3. Fidelidade: recompensas, crédito, estorno, resgate idempotente, ajustes e categorias');
    // =======================================================================
    async function createReward(label, overrides = {}) {
      const body = {
        name: `Recompensa QA Expansão ${label} ${stamp}`,
        description: 'Recompensa criada pelo teste de QA.',
        imageUrl: '',
        pointsCost: 60,
        discountType: 'fixed',
        discountValue: 1500,
        serviceId: null,
        rules: 'Válido para um atendimento.',
        validityDays: 30,
        availableFrom: null,
        availableUntil: null,
        active: true,
        sortOrder: 50,
        ...overrides,
      };
      const res = await admin.request('POST', '/api/admin/loyalty/rewards', { body });
      if (res.status === 201 && res.data?.reward?.id) state.cleanupIds.rewards.push(res.data.reward.id);
      return { res, body, reward: res.data?.reward };
    }

    const rewardMain = await createReward('Principal');
    ensure('Administrador cria recompensa principal', rewardMain.res.status === 201 && Boolean(rewardMain.reward?.id), fmtError(rewardMain.res));
    check('Recompensa criada com os atributos informados',
      rewardMain.reward.name === rewardMain.body.name && rewardMain.reward.pointsCost === 60 && rewardMain.reward.discountType === 'fixed'
        && rewardMain.reward.discountValue === 1500 && rewardMain.reward.validityDays === 30 && rewardMain.reward.isDemo === false,
      JSON.stringify(rewardMain.reward));

    const rewardInactive = await createReward('Inativa', { pointsCost: 10, active: false });
    ensure('Administrador cria recompensa inativa', rewardInactive.res.status === 201 && Boolean(rewardInactive.reward?.id), fmtError(rewardInactive.res));
    const rewardExpensive = await createReward('Cara', { pointsCost: 9999, name: `Recompensa QA Expansão Cara ${stamp}` });
    ensure('Administrador cria recompensa de alto custo', rewardExpensive.res.status === 201 && Boolean(rewardExpensive.reward?.id), fmtError(rewardExpensive.res));
    const rewardTemp = await createReward('Temporária', { pointsCost: 5, discountValue: 100, name: `Recompensa QA Temporária ${stamp}` });
    ensure('Administrador cria recompensa temporária', rewardTemp.res.status === 201 && Boolean(rewardTemp.reward?.id), fmtError(rewardTemp.res));

    const badFixed = await admin.request('POST', '/api/admin/loyalty/rewards', {
      body: { ...rewardMain.body, name: `Recompensa QA Inválida ${stamp}`, discountType: 'fixed', discountValue: 50 },
    });
    check('Recompensa com desconto fixo abaixo de R$ 1,00 é rejeitada', badFixed.status === 422 && Boolean(badFixed.error?.details?.fieldErrors?.discountValue), fmtError(badFixed));
    const badFree = await admin.request('POST', '/api/admin/loyalty/rewards', {
      body: { ...rewardMain.body, name: `Recompensa QA Inválida ${stamp}`, discountType: 'free_service', serviceId: null },
    });
    check('Recompensa de serviço grátis sem serviço vinculado é rejeitada', badFree.status === 422 && Boolean(badFree.error?.details?.fieldErrors?.serviceId), fmtError(badFree));

    const updateReward = await admin.request('PUT', `/api/admin/loyalty/rewards/${rewardMain.reward.id}`, {
      body: { ...rewardMain.body, description: 'Descrição atualizada QA.', rules: 'Regras atualizadas QA.' },
    });
    check('Administrador atualiza a recompensa', updateReward.status === 200 && updateReward.data?.reward?.rules === 'Regras atualizadas QA.' && updateReward.data.reward.description === 'Descrição atualizada QA.', fmtError(updateReward));

    const loyalty0 = await clientA.request('GET', '/api/account/loyalty');
    ensure('Cliente A consulta a própria fidelidade', loyalty0.status === 200 && Boolean(loyalty0.data?.loyalty), fmtError(loyalty0));
    const l0 = loyalty0.data.loyalty;
    check('Cliente novo começa com saldo e acúmulos zerados na categoria Bronze',
      l0.enabled === true && l0.balance === 0 && l0.totalEarned === 0 && l0.totalRedeemed === 0 && l0.netSpentCents === 0 && l0.tier === 'bronze',
      JSON.stringify({ balance: l0.balance, tier: l0.tier, spent: l0.netSpentCents }));
    const l0Main = l0.rewards.find((r) => r.id === rewardMain.reward.id);
    check('Recompensa principal listada como indisponível por saldo insuficiente', l0Main && l0Main.canRedeem === false && l0Main.missingPoints === 60, JSON.stringify(l0Main && { can: l0Main.canRedeem, missing: l0Main.missingPoints }));
    check('Recompensa inativa não aparece para o cliente', !l0.rewards.some((r) => r.id === rewardInactive.reward.id));
    check('Categorias retornadas com faixas configuradas', Array.isArray(l0.tiers) && l0.tiers.length === 3 && l0.tiers[0].key === 'bronze' && l0.tiers[0].reached === true);

    const redeemZero = await clientA.request('POST', '/api/account/loyalty/redeem', { body: { rewardId: rewardMain.reward.id } });
    check('Resgate sem saldo é recusado (saldo nunca fica negativo)', redeemZero.status === 422 && redeemZero.error?.code === 'INSUFFICIENT_POINTS', fmtError(redeemZero));

    // --- Consultas manuais (admin) para gerar atendimentos concluídos e pagos ---
    const freshSlots = new Map();
    async function adminCreateAppointment(label, opts = {}) {
      const bId = opts.barberId ?? barberAId;
      const cId = opts.clientId ?? clientAId;
      const fresh = await findOpenDate(serviceId, bId, 1);
      ensure(`${label}: data livre encontrada`, Boolean(fresh), 'sem horários livres');
      usedDates.add(fresh.date);
      const time = fresh.slots[0].time;
      const res = await admin.request('POST', '/api/admin/appointments', {
        body: { serviceId, barberId: bId, date: fresh.date, time, clientId: cId, confirm: opts.confirm ?? true },
      });
      ensure(`${label}: agendamento criado pelo admin`, res.status === 201 && Boolean(res.data?.appointment?.id), fmtError(res));
      state.cleanupIds.appointments.push(res.data.appointment.id);
      freshSlots.set(res.data.appointment.id, { date: fresh.date, time });
      return res.data.appointment;
    }
    async function completeAppointment(label, apptId) {
      const p1 = await admin.request('PATCH', `/api/admin/appointments/${apptId}`, { body: { status: 'in_progress' } });
      ensure(`${label}: status em andamento`, p1.status === 200, fmtError(p1));
      const p2 = await admin.request('PATCH', `/api/admin/appointments/${apptId}`, { body: { status: 'completed' } });
      ensure(`${label}: status concluído`, p2.status === 200 && p2.data?.appointment?.status === 'completed', fmtError(p2));
    }
    async function payAppointment(label, apptId, amountCents = 8000, method = 'pix') {
      const res = await admin.request('POST', '/api/payments', { body: { appointmentId: apptId, amountCents, method } });
      ensure(`${label}: pagamento registrado`, res.status === 201 && Boolean(res.data?.payment?.id), fmtError(res));
      return res.data.payment;
    }
    const balanceOf = async () => (await clientA.request('GET', '/api/account/loyalty')).data?.loyalty;

    // --- A3: pagar, creditar, tentar duplicar, estornar ---
    const apptA3 = await adminCreateAppointment('A3');
    await completeAppointment('A3', apptA3.id);
    const pay3 = await payAppointment('A3', apptA3.id, 8000, 'pix');
    check('Pagamento de R$ 80,00 credita 80 pontos (R$ 1,00 = 1 ponto)', pay3.loyaltyPointsEarned === 80 && pay3.status === 'paid', JSON.stringify({ earned: pay3.loyaltyPointsEarned, status: pay3.status }));

    if (direct) {
      const earnTx = await dbOne("select type::text as type, points, expires_at, payment_id from loyalty_transactions where payment_id = $1 and type = 'earn'", [pay3.id]);
      check('Crédito de pontos persistido com chave do pagamento e validade', earnTx?.points === 80 && earnTx?.type === 'earn' && Boolean(earnTx?.expires_at));
    }
    const lAfterPay3 = await balanceOf();
    check('Saldo do cliente reflete o crédito', lAfterPay3?.balance === 80 && lAfterPay3?.totalEarned === 80 && lAfterPay3?.netSpentCents === 8000, JSON.stringify({ balance: lAfterPay3?.balance, earned: lAfterPay3?.totalEarned, spent: lAfterPay3?.netSpentCents }));
    check('Recompensa principal passa a ficar disponível para resgate', lAfterPay3?.rewards?.find((r) => r.id === rewardMain.reward.id)?.canRedeem === true);

    const pay3Dup = await admin.request('POST', '/api/payments', { body: { appointmentId: apptA3.id, amountCents: 8000, method: 'pix' } });
    check('Pagamento duplicado do mesmo atendimento é recusado', pay3Dup.status === 409 && pay3Dup.error?.code === 'ALREADY_PAID', fmtError(pay3Dup));
    if (direct) {
      const dupEarn = await dbOne('select loyalty_earn_for_payment($1) as pts', [pay3.id]);
      const earnCount = await dbOne("select count(*)::int as total, coalesce(sum(points), 0)::int as pts from loyalty_transactions where payment_id = $1 and type = 'earn'", [pay3.id]);
      const bal = await dbOne('select coalesce(sum(points), 0)::int as balance from loyalty_transactions where client_id = $1', [clientAId]);
      check('Função de crédito é idempotente (não credita duas vezes)', Number(dupEarn?.pts) === 0 && earnCount?.total === 1 && earnCount?.pts === 80 && bal?.balance === 80,
        JSON.stringify({ dup: dupEarn?.pts, count: earnCount?.total, balance: bal?.balance }));
    }

    const refund3 = await admin.request('POST', `/api/payments/${pay3.id}/refund`, { body: { reason: 'Estorno QA' } });
    check('Estorno do pagamento reverte os pontos creditados',
      refund3.status === 200 && refund3.data?.payment?.status === 'refunded' && refund3.data?.payment?.loyaltyPointsReversed === 80, fmtError(refund3));
    const lAfterRefund = await balanceOf();
    check('Saldo e gasto líquido são revertidos após o estorno',
      lAfterRefund?.balance === 0 && lAfterRefund?.netSpentCents === 0 && lAfterRefund?.totalEarned === 80,
      JSON.stringify({ balance: lAfterRefund?.balance, spent: lAfterRefund?.netSpentCents, earned: lAfterRefund?.totalEarned }));
    check('Extrato registra o estorno dos pontos', (lAfterRefund?.transactions ?? []).some((t) => t.type === 'reversal' && t.points === -80));
    if (direct) {
      const revDup = await dbOne('select loyalty_reverse_for_payment($1) as pts', [pay3.id]);
      const dupRefund = await admin.request('POST', `/api/payments/${pay3.id}/refund`, { body: {} });
      const bal = await dbOne('select coalesce(sum(points), 0)::int as balance from loyalty_transactions where client_id = $1', [clientAId]);
      check('Estorno é idempotente (não reverte duas vezes)', Number(revDup?.pts) === 0 && bal?.balance === 0, JSON.stringify({ rev: revDup?.pts, balance: bal?.balance }));
      check('Pagamento já estornado não pode ser estornado de novo', dupRefund.status === 409 && dupRefund.error?.code === 'ALREADY_REFUNDED', fmtError(dupRefund));
    }

    // --- A4: pagar e resgatar recompensa ---
    const apptA4 = await adminCreateAppointment('A4');
    await completeAppointment('A4', apptA4.id);
    const pay4 = await payAppointment('A4', apptA4.id);
    check('Segundo pagamento concluído credita 80 pontos', pay4.loyaltyPointsEarned === 80);
    const lBeforeRedeem = await balanceOf();
    ensure('Saldo de 80 pontos após A4', lBeforeRedeem?.balance === 80, `balance=${lBeforeRedeem?.balance}`);

    const key1 = `qa-redeem-${stamp}-1`;
    const redeem1 = await clientA.request('POST', '/api/account/loyalty/redeem', { body: { rewardId: rewardMain.reward.id, idempotencyKey: key1 } });
    check('Cliente resgata recompensa com saldo suficiente',
      redeem1.status === 201 && Boolean(redeem1.data?.redemption?.id) && redeem1.data.redemption.pointsSpent === 60 && redeem1.data.redemption.status === 'active'
        && Boolean(redeem1.data.redemption.code) && Boolean(redeem1.data.redemption.expiresAt) && redeem1.data.redemption.rewardName === rewardMain.body.name,
      fmtError(redeem1));
    const redemption1Id = redeem1.data?.redemption?.id;
    const redemption1Code = redeem1.data?.redemption?.code;
    const lAfterRedeem1 = await balanceOf();
    check('Resgate debita os pontos do saldo', lAfterRedeem1?.balance === 20 && lAfterRedeem1?.totalRedeemed === 60, JSON.stringify({ balance: lAfterRedeem1?.balance, redeemed: lAfterRedeem1?.totalRedeemed }));
    check('Resgate aparece no histórico do cliente', (lAfterRedeem1?.redemptions ?? []).some((r) => r.id === redemption1Id && r.status === 'active' && r.code === redemption1Code));

    const redeem1Replay = await clientA.request('POST', '/api/account/loyalty/redeem', { body: { rewardId: rewardMain.reward.id, idempotencyKey: key1 } });
    check('Requisição repetida com a mesma chave devolve o mesmo resgate (idempotência)',
      (redeem1Replay.status === 201 || redeem1Replay.status === 200) && redeem1Replay.data?.redemption?.id === redemption1Id && redeem1Replay.data?.redemption?.code === redemption1Code,
      fmtError(redeem1Replay));
    const lAfterReplay = await balanceOf();
    check('Idempotência não debita pontos novamente', lAfterReplay?.balance === 20, `balance=${lAfterReplay?.balance}`);
    if (direct) {
      const keyCount = await dbOne('select count(*)::int as total from reward_redemptions where idempotency_key = $1', [key1]);
      const debitCount = await dbOne("select count(*)::int as total from loyalty_transactions where client_id = $1 and type = 'redeem'", [clientAId]);
      check('Banco mantém um único resgate e um único débito para a chave', keyCount?.total === 1 && debitCount?.total === 1, JSON.stringify({ keys: keyCount?.total, debits: debitCount?.total }));
    }

    const redeemNoBalance = await clientA.request('POST', '/api/account/loyalty/redeem', { body: { rewardId: rewardMain.reward.id } });
    check('Novo resgate sem saldo é recusado (proteção contra saldo negativo)', redeemNoBalance.status === 422 && redeemNoBalance.error?.code === 'INSUFFICIENT_POINTS', fmtError(redeemNoBalance));
    const lAfterDenied = await balanceOf();
    check('Saldo permanece inalterado após resgate recusado', lAfterDenied?.balance === 20);

    const redeemInactive = await clientA.request('POST', '/api/account/loyalty/redeem', { body: { rewardId: rewardInactive.reward.id } });
    check('Resgate de recompensa inativa é recusado', redeemInactive.status === 409 && redeemInactive.error?.code === 'REWARD_UNAVAILABLE', fmtError(redeemInactive));
    const redeemMissing = await clientA.request('POST', '/api/account/loyalty/redeem', { body: { rewardId: '00000000-0000-4000-8000-000000000000' } });
    check('Resgate de recompensa inexistente é recusado', redeemMissing.status === 409 && redeemMissing.error?.code === 'REWARD_UNAVAILABLE', fmtError(redeemMissing));

    const adminRedemptions = await admin.request('GET', `/api/admin/loyalty/redemptions?status=active&q=${encodeURIComponent(redemption1Code)}`);
    check('Administrador localiza o resgate ativo pelo código',
      adminRedemptions.status === 200 && (adminRedemptions.data?.items ?? []).some((r) => r.id === redemption1Id && r.status === 'active'), fmtError(adminRedemptions));

    const cancelRedemption = await admin.request('PATCH', `/api/admin/loyalty/redemptions/${redemption1Id}`, { body: { action: 'cancel', reason: 'Cancelamento QA' } });
    check('Administrador cancela o resgate e devolve os pontos',
      cancelRedemption.status === 200 && cancelRedemption.data?.redemption?.status === 'cancelled' && cancelRedemption.data?.refundedPoints === 60, fmtError(cancelRedemption));
    const lAfterCancel = await balanceOf();
    check('Pontos do resgate cancelado voltam ao saldo', lAfterCancel?.balance === 80, `balance=${lAfterCancel?.balance}`);
    const cancelRedemptionAgain = await admin.request('PATCH', `/api/admin/loyalty/redemptions/${redemption1Id}`, { body: { action: 'cancel' } });
    check('Resgate já cancelado não pode ser cancelado novamente', cancelRedemptionAgain.status === 409 && cancelRedemptionAgain.error?.code === 'REDEMPTION_NOT_ACTIVE', fmtError(cancelRedemptionAgain));
    const useCancelled = await admin.request('PATCH', `/api/admin/loyalty/redemptions/${redemption1Id}`, { body: { action: 'use' } });
    check('Resgate cancelado não pode ser marcado como utilizado', useCancelled.status === 409 && useCancelled.error?.code === 'REDEMPTION_NOT_ACTIVE', fmtError(useCancelled));

    const key2 = `qa-redeem-${stamp}-2`;
    const redeem2 = await clientA.request('POST', '/api/account/loyalty/redeem', { body: { rewardId: rewardMain.reward.id, idempotencyKey: key2 } });
    check('Novo resgate gera um código diferente', redeem2.status === 201 && Boolean(redeem2.data?.redemption?.id) && redeem2.data.redemption.id !== redemption1Id, fmtError(redeem2));
    const redemption2Id = redeem2.data?.redemption?.id;
    const useRedemption = await admin.request('PATCH', `/api/admin/loyalty/redemptions/${redemption2Id}`, { body: { action: 'use' } });
    check('Administrador marca o resgate como utilizado', useRedemption.status === 200 && useRedemption.data?.redemption?.status === 'used' && useRedemption.data?.refundedPoints === 0, fmtError(useRedemption));
    const useAgain = await admin.request('PATCH', `/api/admin/loyalty/redemptions/${redemption2Id}`, { body: { action: 'use' } });
    check('Resgate já utilizado não pode ser reutilizado', useAgain.status === 409 && useAgain.error?.code === 'REDEMPTION_NOT_ACTIVE', fmtError(useAgain));
    const lAfterUse = await balanceOf();
    check('Uso do resgate não altera o saldo', lAfterUse?.balance === 20);

    const deleteUsedReward = await admin.request('DELETE', `/api/admin/loyalty/rewards/${rewardMain.reward.id}`, {});
    check('Recompensa com resgates vinculados não pode ser excluída', deleteUsedReward.status === 409 && deleteUsedReward.error?.code === 'IN_USE', fmtError(deleteUsedReward));
    const deleteTemp = await admin.request('DELETE', `/api/admin/loyalty/rewards/${rewardTemp.reward.id}`, {});
    check('Recompensa sem vínculos pode ser excluída', deleteTemp.status === 200 && deleteTemp.data?.deleted === true, fmtError(deleteTemp));
    if (direct) {
      const gone = await dbOne('select id from rewards where id = $1', [rewardTemp.reward.id]);
      check('Exclusão da recompensa persistida no banco', !gone);
    }

    // --- Ajustes administrativos justificados ---
    const adjustPlus = await admin.request('POST', '/api/admin/loyalty/adjust', { body: { clientId: clientAId, points: 15, reason: 'Bônus QA de cortesia' } });
    check('Ajuste positivo de pontos funciona', adjustPlus.status === 200 && adjustPlus.data?.adjustment?.balance === 35 && adjustPlus.data.adjustment.points === 15, fmtError(adjustPlus));
    const adjustTooNegative = await admin.request('POST', '/api/admin/loyalty/adjust', { body: { clientId: clientAId, points: -1000, reason: 'Ajuste negativo QA' } });
    check('Ajuste negativo além do saldo é recusado', adjustTooNegative.status === 422 && adjustTooNegative.error?.code === 'INSUFFICIENT_POINTS', fmtError(adjustTooNegative));
    const adjustZero = await admin.request('POST', '/api/admin/loyalty/adjust', { body: { clientId: clientAId, points: 0, reason: 'Ajuste zerado QA' } });
    check('Ajuste com zero pontos é rejeitado pela validação', adjustZero.status === 422 && Boolean(adjustZero.error?.details?.fieldErrors?.points), fmtError(adjustZero));
    const adjustShortReason = await admin.request('POST', '/api/admin/loyalty/adjust', { body: { clientId: clientAId, points: 5, reason: 'ab' } });
    check('Ajuste sem justificativa mínima é rejeitado', adjustShortReason.status === 422 && Boolean(adjustShortReason.error?.details?.fieldErrors?.reason), fmtError(adjustShortReason));
    const adjustMinus = await admin.request('POST', '/api/admin/loyalty/adjust', { body: { clientId: clientAId, points: -5, reason: 'Correção QA de saldo' } });
    check('Ajuste negativo dentro do saldo funciona', adjustMinus.status === 200 && adjustMinus.data?.adjustment?.balance === 30, fmtError(adjustMinus));
    const lAfterAdjust = await balanceOf();
    check('Saldo consolidado após ajustes', lAfterAdjust?.balance === 30, `balance=${lAfterAdjust?.balance}`);

    const adminAdjustTx = await admin.request('GET', `/api/admin/loyalty/transactions?clientId=${clientAId}&type=adjustment`);
    check('Histórico administrativo lista os ajustes do cliente',
      adminAdjustTx.status === 200 && (adminAdjustTx.data?.items ?? []).length === 2
        && adminAdjustTx.data.items.every((t) => t.type === 'adjustment' && t.clientId === clientAId)
        && adminAdjustTx.data.items.some((t) => t.points === 15) && adminAdjustTx.data.items.some((t) => t.points === -5),
      fmtError(adminAdjustTx));

    // --- Categorias configuráveis por gasto confirmado ---
    const tierConfig = configPayload({ tierSilverMinCents: 5000, tierGoldMinCents: 20000, tierSilverBenefits: 'Benefícios Prata QA', tierGoldBenefits: 'Benefícios Ouro QA' });
    const putTiers = await admin.request('PUT', '/api/admin/loyalty/config', { body: tierConfig });
    check('Administrador configura faixas das categorias', putTiers.status === 200 && putTiers.data?.config?.tierSilverMinCents === 5000 && putTiers.data.config.tierGoldMinCents === 20000, fmtError(putTiers));
    const badTiers = await admin.request('PUT', '/api/admin/loyalty/config', { body: { ...tierConfig, tierGoldMinCents: 1000 } });
    check('Faixa Ouro menor que a Prata é rejeitada', badTiers.status === 422 && Boolean(badTiers.error?.details?.fieldErrors?.tierGoldMinCents), fmtError(badTiers));

    const lSilver1 = await balanceOf();
    check('Cliente com R$ 80,00 pagos sobe para a categoria Prata',
      lSilver1?.tier === 'silver' && lSilver1?.netSpentCents === 8000 && lSilver1?.tiers?.find((t) => t.key === 'silver')?.reached === true
        && lSilver1?.tiers?.find((t) => t.key === 'gold')?.reached === false,
      JSON.stringify({ tier: lSilver1?.tier, spent: lSilver1?.netSpentCents }));
    check('Progresso até a categoria Ouro é calculado pelo backend',
      lSilver1?.nextTier?.key === 'gold' && lSilver1?.nextTier?.remainingCents === 12000 && lSilver1?.nextTier?.progressPercent === 20,
      JSON.stringify(lSilver1?.nextTier));

    const apptA5 = await adminCreateAppointment('A5');
    await completeAppointment('A5', apptA5.id);
    const pay5 = await payAppointment('A5', apptA5.id);
    check('Pagamento A5 credita 80 pontos', pay5.loyaltyPointsEarned === 80);
    const lSilver2 = await balanceOf();
    check('Progresso atualizado após novo pagamento confirmado',
      lSilver2?.tier === 'silver' && lSilver2?.netSpentCents === 16000 && lSilver2?.nextTier?.key === 'gold' && lSilver2?.nextTier?.remainingCents === 4000 && lSilver2?.nextTier?.progressPercent === 73,
      JSON.stringify({ tier: lSilver2?.tier, spent: lSilver2?.netSpentCents, next: lSilver2?.nextTier }));

    const apptA6 = await adminCreateAppointment('A6');
    await completeAppointment('A6', apptA6.id);
    const pay6 = await payAppointment('A6', apptA6.id);
    check('Pagamento A6 credita 80 pontos', pay6.loyaltyPointsEarned === 80);
    const lGold = await balanceOf();
    check('Cliente atinge a categoria Ouro ao passar de R$ 200,00 pagos',
      lGold?.tier === 'gold' && lGold?.netSpentCents === 24000 && lGold?.nextTier === null && lGold?.tiers?.every((t) => t.reached === true),
      JSON.stringify({ tier: lGold?.tier, spent: lGold?.netSpentCents, next: lGold?.nextTier }));
    check('Saldo final de pontos confere (créditos - resgates + ajustes)', lGold?.balance === 190 && lGold?.totalEarned === 320 && lGold?.totalRedeemed === 120,
      JSON.stringify({ balance: lGold?.balance, earned: lGold?.totalEarned, redeemed: lGold?.totalRedeemed }));

    const adminClientsList = await admin.request('GET', `/api/admin/loyalty/clients?q=${encodeURIComponent(emailA)}`);
    const listedClient = (adminClientsList.data?.items ?? []).find((c) => c.clientId === clientAId);
    check('Painel administrativo exibe pontuação, gasto e categoria do cliente',
      adminClientsList.status === 200 && listedClient?.points === 190 && listedClient?.totalSpentCents === 24000 && listedClient?.tier === 'gold' && listedClient?.totalEarned === 320,
      JSON.stringify(listedClient));

    // --- Programa desativado pelo administrador ---
    const disableLoyalty = await admin.request('PUT', '/api/admin/loyalty/config', { body: { ...tierConfig, loyaltyEnabled: false } });
    check('Administrador desativa o programa de fidelidade', disableLoyalty.status === 200 && disableLoyalty.data?.config?.loyaltyEnabled === false, fmtError(disableLoyalty));
    const lDisabled = await balanceOf();
    check('Cliente vê o programa como desativado e sem resgates disponíveis',
      lDisabled?.enabled === false && (lDisabled?.rewards ?? []).every((r) => r.canRedeem === false));
    const redeemDisabled = await clientA.request('POST', '/api/account/loyalty/redeem', { body: { rewardId: rewardExpensive.reward.id } });
    check('Resgate bloqueado enquanto o programa está desativado', redeemDisabled.status === 422 && redeemDisabled.error?.code === 'LOYALTY_DISABLED', fmtError(redeemDisabled));
    const restoreLoyalty = await admin.request('PUT', '/api/admin/loyalty/config', { body: { ...tierConfig, loyaltyEnabled: true } });
    check('Administrador reativa o programa de fidelidade', restoreLoyalty.status === 200 && restoreLoyalty.data?.config?.loyaltyEnabled === true, fmtError(restoreLoyalty));

    // =======================================================================
    section('4. Avaliações: criação, unicidade, moderação, denúncias, privacidade e imutabilidade');
    // =======================================================================
    const reviewComment = `Comentário QA de avaliação ${stamp} — atendimento excelente.`;
    const reviewCreate = await clientA.request('POST', '/api/account/reviews', {
      body: { appointmentId: apptA6.id, rating: 4, barberRating: 5, comment: reviewComment },
    });
    check('Cliente avalia atendimento concluído (geral + profissional)',
      reviewCreate.status === 201 && Boolean(reviewCreate.data?.review?.id) && reviewCreate.data.review.rating === 4 && reviewCreate.data.review.barberRating === 5 && reviewCreate.data.review.comment === reviewComment,
      fmtError(reviewCreate));
    const reviewId = reviewCreate.data?.review?.id;
    check('Atendimento avaliado sai da lista de pendentes', !(reviewCreate.data?.reviewable ?? []).some((r) => r.id === apptA6.id));
    check('Avaliação aparece em "minhas avaliações"', (reviewCreate.data?.reviews ?? []).some((r) => r.id === reviewId));
    if (direct) {
      const reviewRow = await dbOne('select appointment_id, client_id, barber_id, rating, barber_rating, comment, visible, is_demo from appointment_reviews where id = $1', [reviewId]);
      check('Avaliação persistida no banco vinculada ao atendimento', reviewRow?.appointment_id === apptA6.id && reviewRow?.client_id === clientAId && reviewRow?.barber_id === barberAId && reviewRow?.visible === true && reviewRow?.is_demo === false);
      const auditRow = await dbOne("select id from audit_logs where action = 'review.created' and entity_id = $1", [reviewId]);
      check('Criação da avaliação registrada em auditoria', Boolean(auditRow));
    }

    const reviewDup = await clientA.request('POST', '/api/account/reviews', { body: { appointmentId: apptA6.id, rating: 5, barberRating: 5, comment: 'Tentativa duplicada QA.' } });
    check('Segunda avaliação para o mesmo atendimento é bloqueada', reviewDup.status === 409 && reviewDup.error?.code === 'ALREADY_REVIEWED', fmtError(reviewDup));

    const reviewNotCompleted = await clientB.request('POST', '/api/account/reviews', { body: { appointmentId: bookingB1.id, rating: 5, barberRating: 5, comment: 'Avaliação indevida QA.' } });
    check('Avaliação de atendimento não concluído é bloqueada', reviewNotCompleted.status === 422 && reviewNotCompleted.error?.code === 'APPOINTMENT_NOT_COMPLETED', fmtError(reviewNotCompleted));
    const reviewCancelled = await clientA.request('POST', '/api/account/reviews', { body: { appointmentId: bookingA1.id, rating: 5, barberRating: 5, comment: 'Avaliação de cancelado QA.' } });
    check('Avaliação de atendimento cancelado é bloqueada', reviewCancelled.status === 422 && reviewCancelled.error?.code === 'APPOINTMENT_NOT_COMPLETED', fmtError(reviewCancelled));
    const reviewForeign = await clientB.request('POST', '/api/account/reviews', { body: { appointmentId: apptA6.id, rating: 5, barberRating: 5, comment: 'Avaliação de atendimento alheio QA.' } });
    check('Cliente não avalia atendimento de outro cliente', reviewForeign.status === 404 && reviewForeign.error?.code === 'NOT_FOUND', fmtError(reviewForeign));

    const reviewBadRating = await clientA.request('POST', '/api/account/reviews', { body: { appointmentId: apptA5.id, rating: 6, barberRating: 5 } });
    check('Nota fora de 1–5 é rejeitada', reviewBadRating.status === 422 && Boolean(reviewBadRating.error?.details?.fieldErrors?.rating), fmtError(reviewBadRating));
    const reviewBadComment = await clientA.request('POST', '/api/account/reviews', { body: { appointmentId: apptA5.id, rating: 5, barberRating: 5, comment: 'ab' } });
    check('Comentário muito curto é rejeitado', reviewBadComment.status === 422 && Boolean(reviewBadComment.error?.details?.fieldErrors?.comment), fmtError(reviewBadComment));
    const reviewNoBarber = await clientA.request('POST', '/api/account/reviews', { body: { appointmentId: apptA5.id, rating: 5 } });
    check('Avaliação do profissional é obrigatória', reviewNoBarber.status === 422 && Boolean(reviewNoBarber.error?.details?.fieldErrors?.barberRating), fmtError(reviewNoBarber));

    const clientBReviews = await clientB.request('GET', '/api/account/reviews');
    check('Cliente B não enxerga avaliações do cliente A', clientBReviews.status === 200 && !(clientBReviews.data?.reviews ?? []).some((r) => r.id === reviewId), fmtError(clientBReviews));

    let shopBefore = null;
    if (direct) {
      shopBefore = await dbOne('select * from public_shop_rating()');
      const barberRatingRow = await dbOne('select * from public_barber_ratings() where barber_id = $1', [barberAId]);
      const pubComments = await dbRows('select * from public_review_comments(50, null) where id = $1', [reviewId]);
      check('Avaliação de QA entra nas médias públicas (loja e profissional)',
        pubComments.length === 1 && pubComments[0].display_name === 'Cliente Q.' && pubComments[0].barber_name === barberNameA && pubComments[0].service_name === serviceName,
        JSON.stringify(pubComments[0] && { name: pubComments[0].display_name, barber: pubComments[0].barber_name }));
      check('Médias públicas individuais do profissional A refletem a avaliação', Number(barberRatingRow?.total) === 1 && Number(barberRatingRow?.avg_rating) === 4 && Number(barberRatingRow?.avg_barber_rating) === 5, JSON.stringify(barberRatingRow));
    }
    const homePublic = await anon.page('/');
    check('Página pública exibe a avaliação verificada com identificação abreviada',
      homePublic.status === 200 && homePublic.text.includes(reviewComment) && homePublic.text.includes('Cliente Q.'), `HTTP ${homePublic.status}`);

    const adminReviewList = await admin.request('GET', `/api/admin/appointment-reviews?barberId=${barberAId}`);
    const adminReviewItem = (adminReviewList.data?.items ?? []).find((r) => r.id === reviewId);
    check('Painel administrativo lista a avaliação com dados de cliente, profissional e serviço',
      adminReviewList.status === 200 && adminReviewItem && adminReviewItem.rating === 4 && adminReviewItem.barberRating === 5 && adminReviewItem.barberName === barberNameA && adminReviewItem.serviceName === serviceName && adminReviewItem.visible === true,
      fmtError(adminReviewList));
    check('Resumo administrativo calcula médias e totais', adminReviewList.data?.summary?.total === 1 && adminReviewList.data?.summary?.avgRating === 4 && adminReviewList.data?.summary?.avgBarberRating === 5, JSON.stringify(adminReviewList.data?.summary));
    const adminFilterRating = await admin.request('GET', `/api/admin/appointment-reviews?barberId=${barberAId}&rating=4`);
    const adminFilterOther = await admin.request('GET', `/api/admin/appointment-reviews?barberId=${barberAId}&rating=1`);
    check('Filtro por nota funciona no painel administrativo', (adminFilterRating.data?.items ?? []).length === 1 && (adminFilterOther.data?.items ?? []).length === 0);

    const hideBad = await admin.request('PATCH', `/api/admin/appointment-reviews/${reviewId}`, { body: { action: 'hide', reason: 'ab' } });
    check('Ocultação exige motivo válido', hideBad.status === 422 && Boolean(hideBad.error?.details?.fieldErrors?.reason), fmtError(hideBad));
    const hideReview = await admin.request('PATCH', `/api/admin/appointment-reviews/${reviewId}`, { body: { action: 'hide', reason: 'Comentário impróprio QA' } });
    check('Administrador oculta o comentário mantendo as notas intactas',
      hideReview.status === 200 && hideReview.data?.review?.visible === false && hideReview.data.review.hiddenReason === 'Comentário impróprio QA'
        && hideReview.data.review.rating === 4 && hideReview.data.review.barberRating === 5 && hideReview.data.review.comment === reviewComment,
      fmtError(hideReview));
    if (direct) {
      const shopHidden = await dbOne('select * from public_shop_rating()');
      const pubHidden = await dbRows('select id from public_review_comments(50, null) where id = $1', [reviewId]);
      check('Moderação não altera as médias públicas', Number(shopHidden?.total) === Number(shopBefore?.total) && Number(shopHidden?.avg_rating) === Number(shopBefore?.avg_rating) && Number(shopHidden?.avg_barber_rating) === Number(shopBefore?.avg_barber_rating));
      check('Comentário oculto deixa de ser exibido publicamente', pubHidden.length === 0);
    }
    const homeHidden = await anon.page('/');
    check('Página pública não exibe o comentário oculto', !homeHidden.text.includes(reviewComment));

    const unhideReview = await admin.request('PATCH', `/api/admin/appointment-reviews/${reviewId}`, { body: { action: 'unhide' } });
    check('Administrador reexibe o comentário', unhideReview.status === 200 && unhideReview.data?.review?.visible === true && unhideReview.data.review.hiddenReason === null, fmtError(unhideReview));

    const replyReview = await admin.request('PATCH', `/api/admin/appointment-reviews/${reviewId}`, { body: { action: 'reply', reply: 'Obrigado pela avaliação, QA!' } });
    check('Administrador responde à avaliação', replyReview.status === 200 && replyReview.data?.review?.reply === 'Obrigado pela avaliação, QA!' && Boolean(replyReview.data.review.repliedAt), fmtError(replyReview));
    const clientAReviews = await clientA.request('GET', '/api/account/reviews');
    check('Cliente visualiza a resposta pública do estabelecimento', (clientAReviews.data?.reviews ?? []).some((r) => r.id === reviewId && r.reply === 'Obrigado pela avaliação, QA!'));

    const reportBad = await clientB.request('POST', '/api/account/reviews/report', { body: { reviewId, reason: 'ab' } });
    check('Denúncia com motivo curto é rejeitada', reportBad.status === 422 && Boolean(reportBad.error?.details?.fieldErrors?.reason), fmtError(reportBad));
    const reportOk = await clientB.request('POST', '/api/account/reviews/report', { body: { reviewId, reason: 'Comentário suspeito QA', details: 'Detalhes QA da denúncia.' } });
    check('Cliente B denuncia avaliação para moderação', reportOk.status === 201 && Boolean(reportOk.data?.report?.id), fmtError(reportOk));
    const reportId = reportOk.data?.report?.id;
    if (direct) {
      const reportRow = await dbOne('select status::text as status, reporter_client_id, reporter_user_id from review_reports where id = $1', [reportId]);
      const reviewRow = await dbOne('select reported_count from appointment_reviews where id = $1', [reviewId]);
      check('Denúncia persistida como aberta e vinculada ao denunciante', reportRow?.status === 'open' && reportRow?.reporter_client_id === clientBId && reviewRow?.reported_count === 1, JSON.stringify({ report: reportRow?.status, count: reviewRow?.reported_count }));
    }
    const adminReported = await admin.request('GET', `/api/admin/appointment-reviews?reported=1&barberId=${barberAId}`);
    const reportedItem = (adminReported.data?.items ?? []).find((r) => r.id === reviewId);
    check('Painel identifica avaliações denunciadas', adminReported.status === 200 && reportedItem?.openReports === 1 && reportedItem.reports[0]?.reason === 'Comentário suspeito QA' && reportedItem.reports[0]?.status === 'open', fmtError(adminReported));
    const resolveReport = await admin.request('PATCH', `/api/admin/appointment-reviews/${reviewId}`, { body: { action: 'resolve_report', reportId, status: 'dismissed', note: 'Sem violação QA' } });
    const resolvedItem = resolveReport.data?.review?.reports?.find((r) => r.id === reportId);
    check('Administrador conclui a denúncia com histórico de moderação', resolveReport.status === 200 && resolvedItem?.status === 'dismissed' && resolvedItem?.resolutionNote === 'Sem violação QA' && resolveReport.data.review.openReports === 0, fmtError(resolveReport));
    const resolveAgain = await admin.request('PATCH', `/api/admin/appointment-reviews/${reviewId}`, { body: { action: 'resolve_report', reportId, status: 'upheld' } });
    check('Denúncia já analisada não pode ser reanalisada', resolveAgain.status === 404, fmtError(resolveAgain));
    const adminReportedAfter = await admin.request('GET', `/api/admin/appointment-reviews?reported=1&barberId=${barberAId}`);
    check('Denúncia resolvida sai do filtro de pendências', (adminReportedAfter.data?.items ?? []).length === 0);

    if (direct) {
      let immutableRating = null;
      try {
        await direct.query('update appointment_reviews set rating = 1 where id = $1', [reviewId]);
      } catch (error) {
        immutableRating = error;
      }
      check('Banco impede alteração da nota da avaliação (trigger review_immutable)', Boolean(immutableRating) && String(immutableRating.message).includes('review_immutable'), immutableRating ? immutableRating.message : 'atualização permitida!');
      let immutableComment = null;
      try {
        await direct.query("update appointment_reviews set comment = 'Texto adulterado QA' where id = $1", [reviewId]);
      } catch (error) {
        immutableComment = error;
      }
      check('Banco impede alteração do comentário da avaliação', Boolean(immutableComment) && String(immutableComment.message).includes('review_immutable'), immutableComment ? immutableComment.message : 'atualização permitida!');
      const intact = await dbOne('select rating, comment from appointment_reviews where id = $1', [reviewId]);
      check('Avaliação permanece intacta após tentativas de adulteração', intact?.rating === 4 && intact?.comment === reviewComment);
    }

    // --- Privacidade na identificação pública ---
    const hideName = await clientA.request('PATCH', '/api/account/profile', { body: { name: 'Cliente QA Expansão Editado', email: emailA, phone: phoneA, prefPublicReviews: false } });
    check('Cliente opta por não exibir o nome em avaliações públicas', hideName.status === 200 && hideName.data?.user?.prefs?.publicReviews === false, fmtError(hideName));
    if (direct) {
      const anonComment = await dbOne('select display_name from public_review_comments(50, null) where id = $1', [reviewId]);
      check('Nome do cliente é anonimizado publicamente quando a preferência está desativada', anonComment?.display_name === 'Cliente Vértice', `display_name=${anonComment?.display_name}`);
    }
    const homeAnonName = await anon.page('/');
    check('Página pública respeita a preferência de privacidade', homeAnonName.text.includes('Cliente Vértice') && !homeAnonName.text.includes('Cliente Q.'), 'identificação pública');
    const showName = await clientA.request('PATCH', '/api/account/profile', { body: { name: 'Cliente QA Expansão Editado', email: emailA, phone: phoneA, prefPublicReviews: true } });
    check('Cliente reativa a exibição do nome abreviado', showName.status === 200 && showName.data?.user?.prefs?.publicReviews === true, fmtError(showName));
    if (direct) {
      const namedComment = await dbOne('select display_name from public_review_comments(50, null) where id = $1', [reviewId]);
      check('Identificação abreviada volta a ser exibida', namedComment?.display_name === 'Cliente Q.', `display_name=${namedComment?.display_name}`);
    }

    // =======================================================================
    section('5. Área do barbeiro: isolamento, agenda, status, solicitações, perfil, acesso e desempenho');
    // =======================================================================
    let barberAPassword = 'Vertice@2026';
    const barberALogin = await barberA.request('POST', '/api/auth/login', { body: { email: emailBarberA, password: barberAPassword } });
    ensure('Profissional A faz login individual', barberALogin.status === 200 && barberALogin.data?.user?.role === 'barber', fmtError(barberALogin));
    const barberBLogin = await barberB.request('POST', '/api/auth/login', { body: { email: emailBarberB, password: 'Vertice@2026' } });
    ensure('Profissional B faz login individual', barberBLogin.status === 200 && barberBLogin.data?.user?.role === 'barber', fmtError(barberBLogin));

    const dashA = await barberA.request('GET', '/api/barber/dashboard');
    ensure('Profissional A carrega o painel próprio', dashA.status === 200 && dashA.data?.linked === true, fmtError(dashA));
    check('Painel do profissional A identificado com o próprio cadastro', dashA.data.barber.id === barberAId && dashA.data.barber.name === barberNameA);
    const dashItemsA = dashA.data.items ?? [];
    check('Painel do profissional A contém apenas atendimentos próprios', dashItemsA.length >= 6 && dashItemsA.every((i) => i.barberId === barberAId), `itens=${dashItemsA.length}`);
    check('Painel do profissional A não expõe atendimentos do profissional B', !dashItemsA.some((i) => i.barberId === barberBId));

    // Agendamento B2 (profissional B) — isolamento entre profissionais
    const apptB2 = await adminCreateAppointment('B2', { barberId: barberBId, clientId: clientBId, confirm: false });
    check('Agendamento B2 criado para o profissional B', apptB2.barberId === barberBId && apptB2.status === 'scheduled', JSON.stringify({ barberId: apptB2.barberId, status: apptB2.status }));
    const dateB2 = freshSlots.get(apptB2.id).date;

    const calAOnB = await barberA.request('GET', `/api/barber/calendar?from=${dateB2}&to=${dateB2}`);
    check('Agenda do profissional A não mostra atendimento do profissional B', calAOnB.status === 200 && !(calAOnB.data?.items ?? []).some((i) => i.id === apptB2.id), fmtError(calAOnB));
    const calB = await barberB.request('GET', `/api/barber/calendar?from=${dateB2}&to=${dateB2}`);
    check('Agenda do profissional B mostra o próprio atendimento', calB.status === 200 && (calB.data?.items ?? []).some((i) => i.id === apptB2.id), fmtError(calB));
    const patchForeign = await barberA.request('PATCH', `/api/barber/appointments/${apptB2.id}`, { body: { status: 'completed' } });
    check('Profissional A não altera atendimento do profissional B', patchForeign.status === 404, fmtError(patchForeign));
    const confirmB2 = await barberB.request('PATCH', `/api/barber/appointments/${apptB2.id}`, { body: { status: 'confirmed' } });
    check('Profissional B confirma o próprio atendimento', confirmB2.status === 200 && confirmB2.data?.appointment?.status === 'confirmed', fmtError(confirmB2));

    // Relatório do profissional B não contém nada do A (a não ser o próprio B2)
    const dashB = await barberB.request('GET', '/api/barber/dashboard');
    check('Painel do profissional B contém apenas os próprios atendimentos', dashB.status === 200 && dashB.data?.barber?.id === barberBId && (dashB.data.items ?? []).every((i) => i.barberId === barberBId) && (dashB.data.items ?? []).some((i) => i.id === apptB2.id), fmtError(dashB));

    // --- Transições de status pelo profissional A ---
    const apptA7 = await adminCreateAppointment('A7', { confirm: true });
    const doneA7 = await barberA.request('PATCH', `/api/barber/appointments/${apptA7.id}`, { body: { status: 'completed' } });
    check('Profissional A conclui atendimento confirmado', doneA7.status === 200 && doneA7.data?.appointment?.status === 'completed', fmtError(doneA7));
    const doneAgain = await barberA.request('PATCH', `/api/barber/appointments/${apptA7.id}`, { body: { status: 'completed' } });
    check('Repetir o mesmo status é rejeitado', doneAgain.status === 400, fmtError(doneAgain));
    const revertDone = await barberA.request('PATCH', `/api/barber/appointments/${apptA7.id}`, { body: { status: 'in_progress' } });
    check('Atendimento concluído não volta para status anterior', revertDone.status === 422, fmtError(revertDone));

    const apptA8 = await adminCreateAppointment('A8', { confirm: false });
    check('Agendamento A8 nasce como agendado (não confirmado)', apptA8.status === 'scheduled');
    const noShowA8 = await barberA.request('PATCH', `/api/barber/appointments/${apptA8.id}`, { body: { status: 'no_show', reason: 'Cliente não compareceu QA' } });
    check('Profissional A registra falta do cliente', noShowA8.status === 200 && noShowA8.data?.appointment?.status === 'no_show', fmtError(noShowA8));

    const apptA9 = await adminCreateAppointment('A9', { confirm: false });
    const cancelA9 = await barberA.request('PATCH', `/api/barber/appointments/${apptA9.id}`, { body: { status: 'cancelled', reason: 'Imprevisto QA' } });
    check('Profissional A cancela atendimento com justificativa', cancelA9.status === 200 && cancelA9.data?.appointment?.status === 'cancelled' && cancelA9.data.appointment.cancellationReason === 'Imprevisto QA', fmtError(cancelA9));
    if (direct) {
      const row = await dbOne('select status::text as status, cancellation_reason from appointments where id = $1', [apptA9.id]);
      check('Cancelamento pelo profissional persistido no banco', row?.status === 'cancelled' && row?.cancellation_reason === 'Imprevisto QA');
    }
    if (direct) {
      const balAfterNoShow = await balanceOf();
      check('Faltas e cancelamentos não geram pontos de fidelidade', balAfterNoShow?.balance === 190, `balance=${balAfterNoShow?.balance}`);
    }

    // --- Solicitações de disponibilidade ---
    const chosenBase = new Date(`${chosenDate}T00:00:00-03:00`);
    const dayOffStart = new Date(chosenBase.getTime()).toISOString();
    const dayOffEnd = new Date(chosenBase.getTime() + 24 * 60 * 60 * 1000).toISOString();

    const reqPastStart = await barberA.request('POST', '/api/barber/requests', { body: { type: 'day_off', startAt: '2020-01-01T03:00:00.000Z', endAt: '2020-01-02T03:00:00.000Z', reason: 'Data passada QA' } });
    check('Solicitação com início no passado é rejeitada', reqPastStart.status === 422 && Boolean(reqPastStart.error?.details?.fieldErrors?.startAt), fmtError(reqPastStart));
    const reqBadEnd = await barberA.request('POST', '/api/barber/requests', { body: { type: 'day_off', startAt: dayOffStart, endAt: dayOffStart, reason: 'Término inválido QA' } });
    check('Solicitação com término anterior ao início é rejeitada', reqBadEnd.status === 422 && Boolean(reqBadEnd.error?.details?.fieldErrors?.endAt), fmtError(reqBadEnd));
    const reqShortReason = await barberA.request('POST', '/api/barber/requests', { body: { type: 'day_off', startAt: dayOffStart, endAt: dayOffEnd, reason: 'ab' } });
    check('Solicitação sem justificativa mínima é rejeitada', reqShortReason.status === 422 && Boolean(reqShortReason.error?.details?.fieldErrors?.reason), fmtError(reqShortReason));

    const req1 = await barberA.request('POST', '/api/barber/requests', { body: { type: 'day_off', startAt: dayOffStart, endAt: dayOffEnd, reason: 'Folga de QA no dia reservado' } });
    check('Profissional A solicita folga (pendente de aprovação)', req1.status === 201 && req1.data?.request?.status === 'pending' && req1.data.request.barberId === barberAId, fmtError(req1));
    const req1Id = req1.data?.request?.id;
    if (req1Id) state.cleanupIds.requests.push(req1Id);

    const req2 = await barberA.request('POST', '/api/barber/requests', { body: { type: 'vacation', startAt: `${addDaysStr(today, 12)}T03:00:00.000Z`, endAt: `${addDaysStr(today, 14)}T03:00:00.000Z`, reason: 'Férias curtas de QA' } });
    check('Profissional A solicita férias', req2.status === 201 && req2.data?.request?.type === 'vacation' && req2.data.request.status === 'pending', fmtError(req2));
    const req2Id = req2.data?.request?.id;
    if (req2Id) state.cleanupIds.requests.push(req2Id);

    const req3 = await barberA.request('POST', '/api/barber/requests', { body: { type: 'block', startAt: `${addDaysStr(today, 15)}T15:00:00.000Z`, endAt: `${addDaysStr(today, 15)}T17:00:00.000Z`, reason: 'Compromisso pessoal QA' } });
    check('Profissional A solicita bloqueio pontual', req3.status === 201 && req3.data?.request?.type === 'block', fmtError(req3));
    const req3Id = req3.data?.request?.id;
    if (req3Id) state.cleanupIds.requests.push(req3Id);

    const listA = await barberA.request('GET', '/api/barber/requests');
    check('Profissional A acompanha as próprias solicitações', listA.status === 200 && (listA.data?.requests ?? []).some((r) => r.id === req1Id) && (listA.data.requests ?? []).every((r) => r.barberId === barberAId), fmtError(listA));
    const listB = await barberB.request('GET', '/api/barber/requests');
    check('Profissional B não enxerga solicitações do profissional A', listB.status === 200 && !(listB.data?.requests ?? []).some((r) => r.id === req1Id || r.id === req2Id || r.id === req3Id), fmtError(listB));
    const cancelForeignReq = await barberB.request('PATCH', `/api/barber/requests/${req3Id}`, { body: {} });
    check('Profissional B não cancela solicitação do profissional A', cancelForeignReq.status === 404, fmtError(cancelForeignReq));

    const cancelReq3 = await barberA.request('PATCH', `/api/barber/requests/${req3Id}`, { body: {} });
    check('Profissional A cancela a própria solicitação pendente', cancelReq3.status === 200 && cancelReq3.data?.request?.status === 'cancelled', fmtError(cancelReq3));
    const cancelReq3Again = await barberA.request('PATCH', `/api/barber/requests/${req3Id}`, { body: {} });
    check('Solicitação já cancelada não pode ser cancelada novamente', cancelReq3Again.status === 409 && cancelReq3Again.error?.code === 'ALREADY_REVIEWED', fmtError(cancelReq3Again));

    const adminReqList = await admin.request('GET', '/api/admin/availability-requests?status=pending&pageSize=100');
    check('Administrador vê a solicitação pendente com o nome do profissional',
      adminReqList.status === 200 && (adminReqList.data?.items ?? []).some((r) => r.id === req1Id && r.barberName === barberNameA), fmtError(adminReqList));

    const approveReq1 = await admin.request('PATCH', `/api/admin/availability-requests/${req1Id}`, { body: { action: 'approve', note: 'Aprovado QA' } });
    check('Administrador aprova a folga gerando bloqueio na agenda',
      approveReq1.status === 200 && approveReq1.data?.request?.status === 'approved' && Boolean(approveReq1.data.request.scheduleBlockId) && approveReq1.data.request.reviewNote === 'Aprovado QA',
      fmtError(approveReq1));
    check('Aprovação informa os agendamentos afetados no período', approveReq1.data?.affectedAppointments === 1, `afetados=${approveReq1.data?.affectedAppointments}`);
    if (direct) {
      const block = await dbOne('select barber_id, type::text as type, reason, created_by, start_at, end_at from schedule_blocks where id = $1', [approveReq1.data.request.scheduleBlockId]);
      check('Bloqueio persistido no banco e vinculado ao administrador',
        block?.barber_id === barberAId && block?.type === 'day_off' && String(block?.reason ?? '').startsWith('Solicitação aprovada:') && Boolean(block?.created_by)
          && new Date(block.start_at).toISOString() === dayOffStart && new Date(block.end_at).toISOString() === dayOffEnd,
        JSON.stringify(block));
    }
    const slotsAfterBlock = await getSlots(anon, serviceId, barberAId, chosenDate);
    check('Disponibilidade do profissional A fica bloqueada no período aprovado', slotsAfterBlock.length === 0, `slots=${slotsAfterBlock.length}`);
    const approveReq1Again = await admin.request('PATCH', `/api/admin/availability-requests/${req1Id}`, { body: { action: 'approve' } });
    check('Solicitação já aprovada não pode ser aprovada novamente', approveReq1Again.status === 409 && approveReq1Again.error?.code === 'ALREADY_REVIEWED', fmtError(approveReq1Again));
    const rejectApproved = await admin.request('PATCH', `/api/admin/availability-requests/${req1Id}`, { body: { action: 'reject', note: 'Tentativa QA' } });
    check('Solicitação já aprovada não pode ser recusada', rejectApproved.status === 409 && rejectApproved.error?.code === 'ALREADY_REVIEWED', fmtError(rejectApproved));

    const rejectNoNote = await admin.request('PATCH', `/api/admin/availability-requests/${req2Id}`, { body: { action: 'reject' } });
    check('Recusa de solicitação exige justificativa', rejectNoNote.status === 422 && Boolean(rejectNoNote.error?.details?.fieldErrors?.note), fmtError(rejectNoNote));
    const rejectReq2 = await admin.request('PATCH', `/api/admin/availability-requests/${req2Id}`, { body: { action: 'reject', note: 'Período com alta demanda QA' } });
    check('Administrador recusa a solicitação com justificativa', rejectReq2.status === 200 && rejectReq2.data?.request?.status === 'rejected' && rejectReq2.data.request.reviewNote === 'Período com alta demanda QA' && !rejectReq2.data.request.scheduleBlockId, fmtError(rejectReq2));
    const approveRejected = await admin.request('PATCH', `/api/admin/availability-requests/${req2Id}`, { body: { action: 'approve' } });
    check('Solicitação recusada não pode ser aprovada depois', approveRejected.status === 409 && approveRejected.error?.code === 'ALREADY_REVIEWED', fmtError(approveRejected));
    const approveCancelled = await admin.request('PATCH', `/api/admin/availability-requests/${req3Id}`, { body: { action: 'approve' } });
    check('Solicitação cancelada pelo profissional não pode ser aprovada', approveCancelled.status === 409 && approveCancelled.error?.code === 'ALREADY_REVIEWED', fmtError(approveCancelled));

    const listBAfter = await barberB.request('GET', '/api/barber/requests');
    const bReq = (listBAfter.data?.requests ?? []).find((r) => r.id === req1Id);
    check('Profissional B não vê o resultado da solicitação do profissional A', !bReq);

    if (direct && barberAId) {
      const pastReq = await dbOne(
        `insert into availability_requests (barber_id, type, start_at, end_at, reason, status)
         values ($1, 'block', now() - interval '3 hours', now() - interval '2 hours', 'Período já encerrado QA', 'pending') returning id`,
        [barberAId],
      );
      if (pastReq?.id) {
        state.cleanupIds.requests = [pastReq.id];
        const approvePast = await admin.request('PATCH', `/api/admin/availability-requests/${pastReq.id}`, { body: { action: 'approve' } });
        check('Aprovação de período já encerrado é recusada', approvePast.status === 409 && approvePast.error?.code === 'PERIOD_ENDED', fmtError(approvePast));
      } else {
        check('Solicitação vencida de QA criada para o teste', false, 'insert direto falhou');
      }
    }

    // --- Perfil do profissional ---
    const photoUpdate = await barberA.request('PATCH', '/api/barber/profile', { body: { photoUrl: 'https://example.com/qa-barber-a.jpg' } });
    check('Profissional A atualiza a própria foto', photoUpdate.status === 200 && photoUpdate.data?.profile?.photoUrl === 'https://example.com/qa-barber-a.jpg', fmtError(photoUpdate));
    if (direct) {
      const photoRow = await dbOne('select photo_url from barbers where id = $1', [barberAId]);
      check('Foto do profissional persistida no banco', photoRow?.photo_url === 'https://example.com/qa-barber-a.jpg');
    }
    const photoInvalid = await barberA.request('PATCH', '/api/barber/profile', { body: { photoUrl: 'javascript:alert(1)' } });
    check('URL de foto inválida é rejeitada', photoInvalid.status === 422 && Boolean(photoInvalid.error?.details?.fieldErrors?.photoUrl), fmtError(photoInvalid));

    const wrongBarberCurrent = await barberA.request('POST', '/api/barber/password', { body: { currentPassword: 'Errada@2026', newPassword: 'BarbeiroNovo@2026' } });
    check('Troca de senha do profissional exige senha atual correta', wrongBarberCurrent.status === 422 && wrongBarberCurrent.error?.code === 'INVALID_PASSWORD', fmtError(wrongBarberCurrent));
    const barberPassChange = await barberA.request('POST', '/api/barber/password', { body: { currentPassword: barberAPassword, newPassword: 'BarbeiroNovo@2026' } });
    check('Profissional A altera a própria senha', barberPassChange.status === 200 && barberPassChange.data?.changed === true, fmtError(barberPassChange));
    barberAPassword = 'BarbeiroNovo@2026';
    const probe2 = new Session('probeBarber');
    const barberOldLogin = await probe2.request('POST', '/api/auth/login', { body: { email: emailBarberA, password: 'Vertice@2026' } });
    check('Senha antiga do profissional deixa de funcionar', barberOldLogin.status === 401, `HTTP ${barberOldLogin.status}`);
    const barberNewLogin = await probe2.request('POST', '/api/auth/login', { body: { email: emailBarberA, password: barberAPassword } });
    check('Nova senha do profissional funciona no login', barberNewLogin.status === 200 && barberNewLogin.data?.user?.role === 'barber', fmtError(barberNewLogin));

    // --- Controle de acesso pelo administrador (desativar / reativar / redefinir senha) ---
    const deactivateB = await admin.request('PATCH', `/api/admin/barbers/${barberBId}`, { body: { ...barberPayloadB, active: false } });
    check('Administrador desativa o profissional B', deactivateB.status === 200 && deactivateB.data?.barber?.active === false && deactivateB.data.barber.userActive === false, fmtError(deactivateB));
    const meBDeactivated = await barberB.request('GET', '/api/auth/me');
    check('Sessão do profissional desativado perde o acesso', meBDeactivated.status === 200 && meBDeactivated.data?.user === null, JSON.stringify(meBDeactivated.body));
    const dashBDeactivated = await barberB.request('GET', '/api/barber/dashboard');
    check('Rotas da área do barbeiro recusam profissional desativado', dashBDeactivated.status === 401, `HTTP ${dashBDeactivated.status}`);
    const probeB = new Session('probeBarberB');
    const loginBDeactivated = await probeB.request('POST', '/api/auth/login', { body: { email: emailBarberB, password: 'Vertice@2026' } });
    check('Login do profissional desativado é recusado', loginBDeactivated.status === 401 && loginBDeactivated.error?.code === 'INVALID_CREDENTIALS', fmtError(loginBDeactivated));

    const reactivateB = await admin.request('PATCH', `/api/admin/barbers/${barberBId}`, { body: { ...barberPayloadB, active: true, password: 'ResetBarbeiro@2026' } });
    check('Administrador reativa o profissional B e redefine a senha de acesso', reactivateB.status === 200 && reactivateB.data?.barber?.active === true && reactivateB.data.barber.userActive === true, fmtError(reactivateB));
    const loginBOldPass = await probeB.request('POST', '/api/auth/login', { body: { email: emailBarberB, password: 'Vertice@2026' } });
    check('Senha antiga é invalidada após redefinição pelo administrador', loginBOldPass.status === 401, `HTTP ${loginBOldPass.status}`);
    const loginBNewPass = await probeB.request('POST', '/api/auth/login', { body: { email: emailBarberB, password: 'ResetBarbeiro@2026' } });
    check('Nova senha definida pelo administrador permite login', loginBNewPass.status === 200 && loginBNewPass.data?.user?.role === 'barber', fmtError(loginBNewPass));

    // --- Separação de permissões (RBAC) ---
    const rbacChecks = [
      ['Profissional não acessa rotas administrativas de clientes', await barberA.request('GET', '/api/admin/clients'), 403],
      ['Profissional não ajusta pontos (admin)', await barberA.request('POST', '/api/admin/loyalty/adjust', { body: { clientId: clientAId, points: 10, reason: 'Tentativa QA' } }), 403],
      ['Profissional não acessa a área do cliente', await barberA.request('GET', '/api/account/loyalty'), 403],
      ['Profissional não altera comissões', await barberA.request('PUT', '/api/admin/commissions', { body: { barberId: barberAId, commissionPercent: 100 } }), 403],
      ['Profissional não aprova as próprias solicitações', await barberA.request('PATCH', `/api/admin/availability-requests/${req1Id}`, { body: { action: 'approve' } }), 403],
      ['Administrador não acessa a área do barbeiro', await admin.request('GET', '/api/barber/dashboard'), 403],
      ['Cliente não acessa a área do barbeiro', await clientA.request('GET', '/api/barber/dashboard'), 403],
      ['Cliente não acessa rotas administrativas', await clientA.request('GET', '/api/admin/loyalty/config'), 403],
      ['Cliente não registra pagamentos', await clientA.request('POST', '/api/payments', { body: { appointmentId: apptA4.id, amountCents: 8000, method: 'pix' } }), 403],
      ['Visitante sem sessão não acessa área do barbeiro', await anon.request('GET', '/api/barber/calendar'), 401],
      ['Visitante sem sessão não acessa configuração de fidelidade', await anon.request('GET', '/api/admin/loyalty/config'), 401],
      ['Visitante sem sessão não acessa a área do cliente', await anon.request('GET', '/api/account/loyalty'), 401],
    ];
    for (const [label, res, expected] of rbacChecks) {
      check(label, res.status === expected, `HTTP ${res.status} ${res.error?.code ?? ''}`);
    }

    // --- Comissões e desempenho ---
    const setCommission = await admin.request('PUT', '/api/admin/commissions', { body: { barberId: barberAId, commissionPercent: 35 } });
    check('Administrador define a comissão do profissional A (35%)', setCommission.status === 200 && setCommission.data?.barber?.commissionPercent === 35 && setCommission.data.barber.effectivePercent === 35, fmtError(setCommission));
    const perf = await barberA.request('GET', '/api/barber/performance');
    ensure('Profissional A consulta o próprio desempenho', perf.status === 200 && Boolean(perf.data?.performance), fmtError(perf));
    const p = perf.data.performance;
    check('Desempenho do profissional A considera somente os próprios dados', p.barber.id === barberAId && p.barber.commissionPercent === 35);
    check('Faturamento pago do mês e comissão são calculados pelo backend',
      p.stats.monthRevenueCents === 24000 && p.stats.monthCommissionCents === 8400 && p.stats.monthPaidCount === 3 && p.stats.monthTicketCents === 8000,
      JSON.stringify(p.stats));
    check('Histórico de comissões lista os pagamentos confirmados com a comissão calculada',
      Array.isArray(p.commissions) && p.commissions.length === 3 && p.commissions.every((c) => c.amountCents === 8000 && c.commissionPercent === 35 && c.commissionCents === 2800),
      JSON.stringify((p.commissions ?? []).length));
    check('Serviços mais realizados derivados dos atendimentos concluídos',
      p.topServices?.[0]?.name === serviceName && p.topServices[0].count === 5 && p.topServices[0].revenueCents === 24000, JSON.stringify(p.topServices?.[0]));
    const currentMonthKey = today.slice(0, 7);
    const monthRow = (p.monthly ?? []).find((m) => m.month === currentMonthKey);
    check('Evolução mensal (6 meses) inclui o mês atual com faturamento e comissão',
      (p.monthly ?? []).length === 6 && monthRow?.revenueCents === 24000 && monthRow?.commissionCents === 8400, JSON.stringify(monthRow));
    check('Avaliação média do profissional A calculada pelo backend',
      p.rating?.total === 1 && p.rating?.avgRating === 4 && p.rating?.avgBarberRating === 5, JSON.stringify(p.rating));
    check('Avaliações recebidas listadas com identificação abreviada do cliente',
      (p.reviews ?? []).length === 1 && p.reviews[0].id === reviewId && p.reviews[0].clientDisplay === 'Cliente Q.' && p.reviews[0].reply === 'Obrigado pela avaliação, QA!',
      JSON.stringify(p.reviews?.[0] && { display: p.reviews[0].clientDisplay, reply: p.reviews[0].reply }));

    const clearCommission = await admin.request('PUT', '/api/admin/commissions', { body: { barberId: barberAId, commissionPercent: null } });
    check('Administrador volta a comissão do profissional A para o padrão', clearCommission.status === 200 && clearCommission.data?.barber?.commissionPercent === null && clearCommission.data.barber.effectivePercent === origConfig.defaultCommissionPercent, fmtError(clearCommission));
    const perfDefault = await barberA.request('GET', '/api/barber/performance');
    const expectedPct = origConfig.defaultCommissionPercent;
    check('Comissão efetiva padrão aplicada no desempenho',
      perfDefault.status === 200 && perfDefault.data.performance.barber.commissionPercent === expectedPct
        && perfDefault.data.performance.stats.monthCommissionCents === Math.round((24000 * expectedPct) / 100),
      JSON.stringify({ pct: perfDefault.data?.performance?.barber?.commissionPercent, commission: perfDefault.data?.performance?.stats?.monthCommissionCents }));
  } finally {
    if (direct) {
      await runCleanup(state);
      await direct.end().catch(() => {});
    }
  }

  console.log(`\nResultado: ${passed} verificações aprovadas, ${failures.length} falha(s).`);
  if (failures.length) {
    console.log('Falhas:');
    for (const failure of failures) console.log(` - ${failure}`);
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error('\nTeste interrompido:', error?.message || error);
  process.exitCode = 1;
});
