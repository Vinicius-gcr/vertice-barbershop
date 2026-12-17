#!/usr/bin/env node
/**
 * Teste de integração ponta a ponta da Vértice Barbearia.
 *
 * Uso:
 *   1) npm run dev            (ou npm run build && npm run start)
 *   2) npm run test           (ou: npm run test:rls para o teste de RLS)
 *
 * O teste roda contra o servidor em TEST_BASE_URL (padrão http://localhost:3000),
 * usando as APIs reais (sessão por cookie, CSRF, RBAC, validação e RLS) e
 * remove os registros de QA ao final via DIRECT_DATABASE_URL (quando definido).
 */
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
    failures.push(label);
    console.log(`  FAIL ${label}${detail ? ` — ${detail}` : ''}`);
  }
}

function section(title) {
  console.log(`\n== ${title}`);
}

function fmtError(res) {
  if (!res) return 'sem resposta';
  if (res.error) return `${res.error.code}: ${res.error.message}`;
  return `HTTP ${res.status}`;
}

function onlyDigits(value) {
  return String(value ?? '').replace(/\D+/g, '');
}

function addDaysStr(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

function weekdayOf(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

function todayStrInTz(tz) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

function toMinutes(time) {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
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
      if (body instanceof FormData) {
        payload = body;
      } else {
        finalHeaders['Content-Type'] = 'application/json';
        payload = JSON.stringify(body);
      }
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
}

// ---------------------------------------------------------------------------
// Limpeza dos dados de QA (via conexão direta de administração)
// ---------------------------------------------------------------------------
async function runCleanup(cleanupIds, qa) {
  const direct = process.env.DIRECT_DATABASE_URL;
  if (!direct) {
    console.log('\n(aviso: DIRECT_DATABASE_URL não definido; limpeza dos dados de QA foi ignorada)');
    return;
  }
  const db = new pg.Client({ connectionString: direct });
  await db.connect();
  try {
    const ZERO = '00000000-0000-0000-0000-000000000000';
    const trackedAppts = [...new Set(cleanupIds.appointments.filter(Boolean))];
    const trackedUsers = [...new Set(cleanupIds.users.filter(Boolean))];
    const trackedPayments = [...new Set(cleanupIds.payments.filter(Boolean))];
    const barberIds = [...new Set([qa.barberId, ...(qa.barberIds ?? [])].filter(Boolean))];
    const serviceId = qa.serviceId || ZERO;
    const phones = [qa.clientPhone, qa.crmPhone, qa.publicPhone, qa.otherPhone, qa.barberPhone].filter(Boolean).map(onlyDigits);

    const qaUsers = await db.query("select id from users where email like 'qa.%@vertice.test'");
    const allUserIds = [...new Set([...trackedUsers, ...qaUsers.rows.map((row) => row.id)])];
    const qaClients = await db.query(
      "select id from clients where email like 'qa.%@vertice.test' or phone = any($1::text[])",
      [phones],
    );
    const clientIds = qaClients.rows.map((row) => row.id);

    const apptRes = await db.query(
      `select id from appointments
        where id = any($1::uuid[]) or barber_id = any($2::uuid[]) or service_id = $3 or client_id = any($4::uuid[])`,
      [trackedAppts, barberIds, serviceId, clientIds],
    );
    const appointmentIds = apptRes.rows.map((row) => row.id);
    const payRes = await db.query(
      'select id from payments where appointment_id = any($1::uuid[]) or id = any($2::uuid[])',
      [appointmentIds, trackedPayments],
    );
    const paymentIds = payRes.rows.map((row) => row.id);

    if (appointmentIds.length) await db.query('delete from payments where appointment_id = any($1::uuid[])', [appointmentIds]);
    if (paymentIds.length) await db.query('delete from payments where id = any($1::uuid[])', [paymentIds]);
    if (appointmentIds.length) await db.query('delete from appointments where id = any($1::uuid[])', [appointmentIds]);
    if (barberIds.length) await db.query('delete from barbers where id = any($1::uuid[])', [barberIds]);
    if (qa.serviceId) await db.query('delete from services where id = $1', [qa.serviceId]);
    if (clientIds.length) await db.query('delete from clients where id = any($1::uuid[])', [clientIds]);
    const entityIds = [...appointmentIds, ...paymentIds, ...barberIds, qa.serviceId, ...clientIds].filter(Boolean).map(String);
    if (entityIds.length || allUserIds.length) {
      await db.query(
        `delete from audit_logs
          where (cardinality($1::text[]) > 0 and entity_id = any($1::text[]))
             or (cardinality($2::uuid[]) > 0 and user_id = any($2::uuid[]))`,
        [entityIds, allUserIds],
      );
    }
    if (allUserIds.length) await db.query('delete from users where id = any($1::uuid[])', [allUserIds]);
    await db.query("delete from reviews where client_name like 'QA %'");
    await db.query('delete from rate_limits');
    await db.query('delete from sessions where user_id not in (select id from users)');
    console.log('\nLimpeza: dados de QA removidos do banco local.');
  } finally {
    await db.end();
  }
}

// ---------------------------------------------------------------------------
// Teste principal
// ---------------------------------------------------------------------------
async function main() {
  console.log(`Teste de integração — alvo: ${BASE}`);

  let online = false;
  try {
    const ping = await fetch(`${BASE}/api/auth/me`);
    online = ping.ok;
  } catch {
    online = false;
  }
  if (!online) {
    throw new Error(`O servidor não respondeu em ${BASE}. Inicie-o com "npm run dev" antes de rodar o teste.`);
  }

  const stamp = Date.now().toString(36);
  const tail = (offset) => String(Date.now() + offset).slice(-8);
  const qa = {
    clientEmail: `qa.cliente.${stamp}@vertice.test`,
    clientPhone: `119${tail(1)}`,
    crmEmail: `qa.crm.${stamp}@vertice.test`,
    crmPhone: `119${tail(2)}`,
    barberEmail: `qa.barbeiro.${stamp}@vertice.test`,
    barberPhone: `119${tail(3)}`,
    publicEmail: `qa.publico.${stamp}@vertice.test`,
    publicPhone: `119${tail(4)}`,
    otherEmail: `qa.outro.${stamp}@vertice.test`,
    otherPhone: `119${tail(5)}`,
  };
  const cleanupIds = { appointments: [], users: [], payments: [] };
  try {
  const admin = new Session('admin');
  const anon = new Session('anon');
  const clientSess = new Session('client');
  const barberSess = new Session('barber');

  // -------------------------------------------------------------------------
  section('1. Autenticação, sessão, CSRF e permissões');
  // -------------------------------------------------------------------------
  const meAnon = await anon.request('GET', '/api/auth/me');
  check('Visitante não autenticado não possui sessão', meAnon.status === 200 && meAnon.data?.user === null);

  const reg = await clientSess.request('POST', '/api/auth/register', {
    body: { name: 'Cliente QA', email: qa.clientEmail, phone: qa.clientPhone, password: 'Vertice@2026' },
  });
  check('Cadastro de cliente retorna 201', reg.status === 201, fmtError(reg));
  check('Papel do novo usuário é client', reg.data?.user?.role === 'client');
  if (reg.data?.user?.id) cleanupIds.users.push(reg.data.user.id);

  const me = await clientSess.request('GET', '/api/auth/me');
  check('Sessão persiste após o cadastro (cookie)', me.data?.user?.email === qa.clientEmail);

  const dup = await new Session('dup').request('POST', '/api/auth/register', {
    body: { name: 'Cliente QA', email: qa.clientEmail, phone: `119${tail(6)}`, password: 'Vertice@2026' },
  });
  check('Cadastro com e-mail repetido é rejeitado (409 EMAIL_TAKEN)', dup.status === 409 && dup.error?.code === 'EMAIL_TAKEN', fmtError(dup));

  const badReg = await new Session('bad').request('POST', '/api/auth/register', {
    body: { name: 'X', email: 'invalido', phone: '123', password: '123' },
  });
  check(
    'Validação do servidor rejeita cadastro inválido (422 com fieldErrors)',
    badReg.status === 422 && badReg.error?.code === 'VALIDATION_ERROR' && Boolean(badReg.error?.details?.fieldErrors?.email),
    fmtError(badReg),
  );

  // Entrada com byte de controle faz o PostgreSQL abortar a transação (SQLSTATE 22021),
  // o que viraria um erro 500 genérico. A barreira de entrada responde 400 antes de qualquer consulta.
  const NUL = String.fromCharCode(0);
  const nulEmail = `a${NUL}b@vertice.test`;

  const nulLogin = await new Session('nul1').request('POST', '/api/auth/login', {
    body: { email: nulEmail, password: 'Vertice@2026' },
  });
  check(
    'Byte nulo no login retorna 400 em vez de 500',
    nulLogin.status === 400 && nulLogin.error?.code === 'BAD_REQUEST',
    fmtError(nulLogin),
  );

  const nulRegister = await new Session('nul2').request('POST', '/api/auth/register', {
    body: {
      name: `Cliente${NUL}QA`,
      email: `qa.nulo.${stamp}@vertice.test`,
      phone: `119${tail(7)}`,
      password: 'Vertice@2026',
    },
  });
  check(
    'Byte nulo no cadastro retorna 400 em vez de 500',
    nulRegister.status === 400 && nulRegister.error?.code === 'BAD_REQUEST',
    fmtError(nulRegister),
  );

  const nulForgot = await new Session('nul3').request('POST', '/api/auth/forgot-password', {
    body: { email: nulEmail },
  });
  check(
    'Byte nulo na recuperação de senha retorna 400 em vez de 500',
    nulForgot.status === 400 && nulForgot.error?.code === 'BAD_REQUEST',
    fmtError(nulForgot),
  );

  const nulQuery = await anon.request('GET', `/api/availability?serviceId=${NUL}abc&date=2026-12-20`);
  check(
    'Byte nulo em query string retorna 400 em vez de 500',
    nulQuery.status === 400 && nulQuery.error?.code === 'BAD_REQUEST',
    fmtError(nulQuery),
  );

  const noHeader = await admin.request('POST', '/api/auth/login', {
    body: { email: 'admin@vertice.demo', password: 'Vertice@2026' },
    csrf: false,
  });
  check('Mutação sem cabeçalho X-Requested-With é bloqueada (CSRF)', noHeader.status === 403 && noHeader.error?.code === 'CSRF_HEADER_MISSING', fmtError(noHeader));

  const wrongOrigin = await anon.request('POST', '/api/auth/login', {
    body: { email: 'admin@vertice.demo', password: 'Vertice@2026' },
    csrf: false,
    headers: { 'X-Requested-With': 'vertice-web', Origin: 'https://origem-maliciosa.example' },
  });
  check('Mutação com Origin de outro domínio é bloqueada (CSRF)', wrongOrigin.status === 403 && wrongOrigin.error?.code === 'CSRF_ORIGIN_MISMATCH', fmtError(wrongOrigin));

  const wrongPass = await new Session('wp').request('POST', '/api/auth/login', {
    body: { email: 'admin@vertice.demo', password: 'senha-incorreta-123' },
  });
  check('Login com senha incorreta retorna 401', wrongPass.status === 401 && wrongPass.error?.code === 'INVALID_CREDENTIALS', fmtError(wrongPass));

  const adminLogin = await admin.request('POST', '/api/auth/login', {
    body: { email: 'admin@vertice.demo', password: 'Vertice@2026' },
  });
  check('Login do administrador demo funciona', adminLogin.status === 200 && adminLogin.data?.user?.role === 'admin', fmtError(adminLogin));

  const clientAdmin = await clientSess.request('GET', '/api/admin/dashboard');
  check('Cliente não acessa endpoint administrativo (403)', clientAdmin.status === 403, fmtError(clientAdmin));
  const anonAdmin = await anon.request('GET', '/api/admin/dashboard');
  check('Visitante recebe 401 em endpoint administrativo', anonAdmin.status === 401, fmtError(anonAdmin));
  const clientBarber = await clientSess.request('GET', '/api/barber/dashboard');
  check('Cliente não acessa painel do profissional (403)', clientBarber.status === 403, fmtError(clientBarber));
  const anonFinance = await anon.request('GET', '/api/admin/finance');
  check('Visitante recebe 401 no financeiro', anonFinance.status === 401, fmtError(anonFinance));

  const adminDash = await admin.request('GET', '/api/admin/dashboard');
  check('Administrador acessa o dashboard', adminDash.status === 200 && Boolean(adminDash.data) && typeof adminDash.data === 'object', fmtError(adminDash));

  const settingsRes = await admin.request('GET', '/api/admin/settings');
  const bundle = settingsRes.data;
  check('Administrador carrega as configurações', settingsRes.status === 200 && Boolean(bundle?.settings?.timezone) && Array.isArray(bundle?.businessHours), fmtError(settingsRes));
  if (!bundle?.settings) throw new Error('Não foi possível carregar as configurações para continuar o teste.');

  const tz = bundle.settings.timezone;
  const today = todayStrInTz(tz);

  const badSettings = await admin.request('PUT', '/api/admin/settings', {
    body: { ...bundle.settings, timezone: 'Marte/Base', businessHours: bundle.businessHours },
  });
  check('Configuração com fuso inválido é rejeitada (422)', badSettings.status === 422 && Boolean(badSettings.error?.details?.fieldErrors?.timezone), fmtError(badSettings));

  const sameSettings = await admin.request('PUT', '/api/admin/settings', {
    body: { ...bundle.settings, businessHours: bundle.businessHours },
  });
  check('Configurações válidas são salvas pelo administrador', sameSettings.status === 200 && sameSettings.data?.settings?.timezone === tz, fmtError(sameSettings));

  // -------------------------------------------------------------------------
  section('2. Administrador cadastra cliente, serviço, barbeiro e bloqueio');
  // -------------------------------------------------------------------------
  const clientRes = await admin.request('POST', '/api/admin/clients', {
    body: { name: `Cliente CRM ${stamp}`, email: qa.crmEmail, phone: qa.crmPhone, notes: 'Criado pelo teste de integração' },
  });
  check('Admin cria cliente (201)', clientRes.status === 201 && Boolean(clientRes.data?.client?.id), fmtError(clientRes));
  qa.crmClientId = clientRes.data?.client?.id;

  const clientPatch = await admin.request('PATCH', `/api/admin/clients/${qa.crmClientId}`, {
    body: { name: `Cliente CRM ${stamp} Editado`, email: qa.crmEmail, phone: qa.crmPhone, notes: 'Observação atualizada pelo teste' },
  });
  check('Admin edita cliente (200)', clientPatch.status === 200 && clientPatch.data?.client?.name === `Cliente CRM ${stamp} Editado`, fmtError(clientPatch));

  const clientNoContact = await admin.request('POST', '/api/admin/clients', { body: { name: 'Sem Contato' } });
  check('Cliente sem e-mail e sem telefone é rejeitado (422)', clientNoContact.status === 422 && Boolean(clientNoContact.error?.details?.fieldErrors?.phone), fmtError(clientNoContact));

  const clientDup = await admin.request('POST', '/api/admin/clients', {
    body: { name: 'Cliente Duplicado', email: qa.crmEmail, phone: `119${tail(7)}` },
  });
  check('Cliente com e-mail repetido é rejeitado (409)', clientDup.status === 409, fmtError(clientDup));

  const svcRes = await admin.request('POST', '/api/admin/services', {
    body: {
      name: `Serviço QA ${stamp}`,
      description: 'Serviço criado pelo teste de integração.',
      priceCents: 8000,
      durationMin: 30,
      imageUrl: '',
      active: true,
      sortOrder: 99,
    },
  });
  check('Admin cria serviço (201)', svcRes.status === 201 && Boolean(svcRes.data?.service?.id), fmtError(svcRes));
  qa.serviceId = svcRes.data?.service?.id;

  const svcPatch = await admin.request('PATCH', `/api/admin/services/${qa.serviceId}`, {
    body: {
      name: `Serviço QA ${stamp}`,
      description: 'Serviço criado pelo teste de integração.',
      priceCents: 8500,
      durationMin: 30,
      imageUrl: '',
      active: true,
      sortOrder: 99,
    },
  });
  check('Admin edita o preço do serviço', svcPatch.status === 200 && svcPatch.data?.service?.priceCents === 8500, fmtError(svcPatch));

  const schedule = Array.from({ length: 7 }, (_, weekday) => (
    weekday === 0
      ? { weekday, isDayOff: true, startTime: null, endTime: null, breakStart: null, breakEnd: null }
      : { weekday, isDayOff: false, startTime: '09:00', endTime: '19:00', breakStart: '12:00', breakEnd: '13:00' }
  ));

  const barberRes = await admin.request('POST', '/api/admin/barbers', {
    body: {
      name: `Barbeiro QA ${stamp}`,
      bio: 'Profissional criado pelo teste de integração.',
      photoUrl: '',
      specialties: ['Corte', 'Barba'],
      instagram: '',
      active: true,
      sortOrder: 99,
      serviceIds: [qa.serviceId],
      email: qa.barberEmail,
      phone: qa.barberPhone,
      password: 'Vertice@2026',
      schedule,
    },
  });
  check('Admin cria barbeiro com login e agenda (201)', barberRes.status === 201 && Boolean(barberRes.data?.barber?.id), fmtError(barberRes));
  qa.barberId = barberRes.data?.barber?.id;
  check(
    'Barbeiro criado tem login, 7 dias de agenda e serviço vinculado',
    barberRes.data?.barber?.hasLogin === true
      && barberRes.data?.barber?.schedule?.length === 7
      && (barberRes.data?.barber?.serviceIds ?? []).includes(qa.serviceId),
  );

  const bLogin = await barberSess.request('POST', '/api/auth/login', {
    body: { email: qa.barberEmail, password: 'Vertice@2026' },
  });
  check('Login do barbeiro recém-criado funciona', bLogin.status === 200 && bLogin.data?.user?.role === 'barber', fmtError(bLogin));

  const bDash = await barberSess.request('GET', '/api/barber/dashboard');
  check(
    'Barbeiro acessa o próprio painel vinculado',
    bDash.status === 200 && bDash.data?.linked === true && bDash.data?.barber?.id === qa.barberId,
    fmtError(bDash),
  );

  const bAdmin = await barberSess.request('GET', '/api/admin/clients');
  check('Barbeiro não acessa endpoints administrativos (403)', bAdmin.status === 403, fmtError(bAdmin));

  const demoBarberLogin = await new Session('demo-barber').request('POST', '/api/auth/login', {
    body: { email: 'rafael@vertice.demo', password: 'Vertice@2026' },
  });
  check('Login do barbeiro demo funciona', demoBarberLogin.status === 200 && demoBarberLogin.data?.user?.role === 'barber', fmtError(demoBarberLogin));

  // -------------------------------------------------------------------------
  section('3. Agendamento online (disponibilidade em tempo real)');
  // -------------------------------------------------------------------------
  const openWeekdays = new Set(bundle.businessHours.filter((day) => !day.closed).map((day) => day.weekday));
  let chosen = null;
  for (let offset = 2; offset <= Math.min(bundle.settings.maxAdvanceDays - 1, 45) && !chosen; offset += 1) {
    const date = addDaysStr(today, offset);
    const weekday = weekdayOf(date);
    if (weekday === 0 || !openWeekdays.has(weekday)) continue;
    const av = await anon.request('GET', `/api/availability?serviceId=${qa.serviceId}&barberId=${qa.barberId}&date=${date}`);
    if (av.status === 200 && av.data && !av.data.closed && Array.isArray(av.data.slots) && av.data.slots.length >= 6) {
      chosen = { date, slots: av.data.slots };
    }
  }
  check('Disponibilidade pública retorna horários livres para uma data futura', Boolean(chosen), 'nenhuma data com 6+ horários livres');
  if (!chosen) throw new Error('Sem data disponível para o teste de agendamento.');

  const initialTimes = chosen.slots.map((slot) => slot.time);
  const t1 = initialTimes[1];
  const t2 = initialTimes.find((time) => toMinutes(time) >= toMinutes(t1) + 180);
  const overlapTime = initialTimes.find((time) => toMinutes(time) > toMinutes(t1) && toMinutes(time) < toMinutes(t1) + 30);
  if (!t1 || !t2) throw new Error('Não há horários suficientes na data escolhida para o teste.');

  const b1 = await anon.request('POST', '/api/bookings', {
    body: {
      serviceId: qa.serviceId,
      barberId: qa.barberId,
      date: chosen.date,
      time: t1,
      name: 'Cliente Público QA',
      email: qa.publicEmail,
      phone: qa.publicPhone,
      notes: 'Reserva criada pelo teste de integração',
    },
  });
  check('Agendamento online é criado (201)', b1.status === 201 && Boolean(b1.data?.booking?.code), fmtError(b1));
  const booking = b1.data?.booking;
  if (!booking) throw new Error('Não foi possível criar o agendamento público.');
  qa.bookingId = booking.id;
  qa.bookingCode = booking.code;
  cleanupIds.appointments.push(booking.id);
  check('Agendamento online nasce ativo (scheduled/confirmed)', ['scheduled', 'confirmed'].includes(booking.status), `status=${booking.status}`);

  const avAfterBook = await anon.request('GET', `/api/availability?serviceId=${qa.serviceId}&barberId=${qa.barberId}&date=${chosen.date}`);
  const timesAfterBook = (avAfterBook.data?.slots ?? []).map((slot) => slot.time);
  check('Horário reservado sai da disponibilidade em tempo real', avAfterBook.status === 200 && !timesAfterBook.includes(t1));
  if (overlapTime) {
    check('Horário que sobrepõe a duração do serviço também fica indisponível', !timesAfterBook.includes(overlapTime), `sobreposição testada: ${overlapTime}`);
  }

  const conflict = await anon.request('POST', '/api/bookings', {
    body: {
      serviceId: qa.serviceId,
      barberId: qa.barberId,
      date: chosen.date,
      time: t1,
      name: 'Outro Cliente QA',
      email: qa.otherEmail,
      phone: qa.otherPhone,
    },
  });
  check('Segundo agendamento no mesmo profissional/horário é rejeitado (409)', conflict.status === 409, fmtError(conflict));

  const past = await anon.request('POST', '/api/bookings', {
    body: {
      serviceId: qa.serviceId,
      barberId: qa.barberId,
      date: addDaysStr(today, -1),
      time: t1,
      name: 'Cliente Passado QA',
      email: qa.otherEmail,
      phone: qa.otherPhone,
    },
  });
  check('Agendamento em data passada é rejeitado (422)', past.status === 422, fmtError(past));

  const offHours = await anon.request('POST', '/api/bookings', {
    body: {
      serviceId: qa.serviceId,
      barberId: qa.barberId,
      date: chosen.date,
      time: '03:00',
      name: 'Cliente Madrugada QA',
      email: qa.otherEmail,
      phone: qa.otherPhone,
    },
  });
  check('Horário fora do expediente é rejeitado (422)', offHours.status === 422, fmtError(offHours));

  // Independência entre profissionais: o mesmo horário continua livre para outro barbeiro.
  const servicesRes = await admin.request('GET', '/api/admin/services');
  const barbersRes = await admin.request('GET', '/api/admin/barbers');
  let multiOk = null;
  for (const service of servicesRes.data?.items ?? []) {
    if (service.id === qa.serviceId || !service.active) continue;
    for (const barber of barbersRes.data?.items ?? []) {
      if (barber.id === qa.barberId || !barber.active || !(barber.serviceIds ?? []).includes(service.id)) continue;
      const avOther = await anon.request('GET', `/api/availability?serviceId=${service.id}&barberId=${barber.id}&date=${chosen.date}`);
      if (avOther.status === 200 && avOther.data && !avOther.data.closed && (avOther.data.slots ?? []).some((slot) => slot.time === t1)) {
        multiOk = `${service.name} / ${barber.name}`;
        break;
      }
    }
    if (multiOk) break;
  }
  if (multiOk) check(`Outro profissional segue livre no mesmo horário (multi-profissional: ${multiOk})`, true);
  else console.log('  (aviso: nenhum par serviço/barbeiro demo livre em ' + t1 + ' para o teste multi-profissional)');

  const lookup = await anon.request('POST', '/api/bookings/lookup', { body: { code: booking.code, contact: qa.publicEmail } });
  check('Consulta pública por código + e-mail retorna a reserva', lookup.status === 200 && lookup.data?.booking?.code === booking.code, fmtError(lookup));

  const lookupWrong = await anon.request('POST', '/api/bookings/lookup', { body: { code: booking.code, contact: 'contato-errado@vertice.test' } });
  check('Consulta com contato incorreto é rejeitada (404)', lookupWrong.status === 404, fmtError(lookupWrong));

  const resched = await anon.request('POST', '/api/bookings/reschedule', {
    body: { code: booking.code, contact: qa.publicEmail, date: chosen.date, time: t2 },
  });
  check(
    'Cliente reagenda a reserva (200)',
    resched.status === 200 && Boolean(resched.data?.booking?.startsAt) && resched.data.booking.startsAt !== booking.startsAt,
    fmtError(resched),
  );

  const avAfterResched = await anon.request('GET', `/api/availability?serviceId=${qa.serviceId}&barberId=${qa.barberId}&date=${chosen.date}`);
  const timesAfterResched = (avAfterResched.data?.slots ?? []).map((slot) => slot.time);
  check('Horário antigo volta a ficar disponível após reagendar', timesAfterResched.includes(t1));
  check('Novo horário fica indisponível após reagendar', !timesAfterResched.includes(t2));

  const cancelRes = await anon.request('POST', '/api/bookings/cancel', {
    body: { code: booking.code, contact: qa.publicEmail, reason: 'Cancelado pelo teste de integração' },
  });
  check('Cliente cancela a reserva (200)', cancelRes.status === 200 && cancelRes.data?.cancelled === true, fmtError(cancelRes));

  const afterCancel = await anon.request('POST', '/api/bookings/lookup', { body: { code: booking.code, contact: qa.publicEmail } });
  check('Reserva cancelada passa a exibir status cancelled', afterCancel.data?.booking?.status === 'cancelled');

  const avAfterCancel = await anon.request('GET', `/api/availability?serviceId=${qa.serviceId}&barberId=${qa.barberId}&date=${chosen.date}`);
  const timesAfterCancel = (avAfterCancel.data?.slots ?? []).map((slot) => slot.time);
  check('Horários são liberados novamente após o cancelamento', timesAfterCancel.includes(t1) && timesAfterCancel.includes(t2));

  const cancelAgain = await anon.request('POST', '/api/bookings/cancel', {
    body: { code: booking.code, contact: qa.publicEmail },
  });
  check('Cancelar uma reserva já cancelada é rejeitado (409)', cancelAgain.status === 409, fmtError(cancelAgain));

  // -------------------------------------------------------------------------
  section('4. Agenda administrativa manual, reagendamento e status');
  // -------------------------------------------------------------------------
  const adminAv = await admin.request('GET', `/api/admin/availability?serviceId=${qa.serviceId}&barberId=${qa.barberId}&date=${chosen.date}`);
  check('Disponibilidade administrativa lista os horários livres', adminAv.status === 200 && (adminAv.data?.slots ?? []).some((slot) => slot.time === t1), fmtError(adminAv));

  const manual = await admin.request('POST', '/api/admin/appointments', {
    body: {
      serviceId: qa.serviceId,
      barberId: qa.barberId,
      date: chosen.date,
      time: t1,
      clientId: qa.crmClientId,
      notes: 'Agendamento manual do teste',
      internalNotes: 'Nota interna do teste',
      confirm: true,
    },
  });
  check('Admin cria agendamento manual (201)', manual.status === 201 && Boolean(manual.data?.appointment?.id), fmtError(manual));
  const appt1 = manual.data?.appointment;
  if (!appt1) throw new Error('Não foi possível criar o agendamento manual.');
  qa.appt1Id = appt1.id;
  cleanupIds.appointments.push(appt1.id);
  check(
    'Agendamento manual fica confirmado, vinculado ao cliente e com o preço do serviço',
    appt1.status === 'confirmed' && appt1.clientId === qa.crmClientId && appt1.priceCents === 8500,
    `status=${appt1.status} preço=${appt1.priceCents}`,
  );

  const manualConflict = await admin.request('POST', '/api/admin/appointments', {
    body: { serviceId: qa.serviceId, barberId: qa.barberId, date: chosen.date, time: t1, clientId: qa.crmClientId },
  });
  check('Admin não cria agendamento em horário já ocupado (422)', manualConflict.status === 422, fmtError(manualConflict));

  const move = await admin.request('PATCH', `/api/admin/appointments/${appt1.id}`, {
    body: { date: chosen.date, time: t2, serviceId: qa.serviceId, barberId: qa.barberId },
  });
  check(
    'Admin reagenda o agendamento (200, contador de reagendamentos = 1)',
    move.status === 200 && move.data?.appointment?.rescheduleCount === 1 && new Date(move.data.appointment.startsAt).getTime() !== new Date(appt1.startsAt).getTime(),
    fmtError(move),
  );

  const moveConflict = await admin.request('PATCH', `/api/admin/appointments/${appt1.id}`, {
    body: { date: chosen.date, time: t2 },
  });
  check('Reagendar para o mesmo horário não gera alteração (400)', moveConflict.status === 400, fmtError(moveConflict));

  const startRes = await admin.request('PATCH', `/api/admin/appointments/${appt1.id}`, { body: { status: 'in_progress' } });
  check('Admin coloca o atendimento em andamento', startRes.status === 200 && startRes.data?.appointment?.status === 'in_progress', fmtError(startRes));

  const doneRes = await admin.request('PATCH', `/api/admin/appointments/${appt1.id}`, { body: { status: 'completed' } });
  check('Admin conclui o atendimento', doneRes.status === 200 && doneRes.data?.appointment?.status === 'completed', fmtError(doneRes));

  const manual2 = await admin.request('POST', '/api/admin/appointments', {
    body: { serviceId: qa.serviceId, barberId: qa.barberId, date: chosen.date, time: t1, clientId: qa.crmClientId, confirm: false },
  });
  check(
    'Admin cria segundo agendamento aguardando confirmação',
    manual2.status === 201 && manual2.data?.appointment?.status === 'scheduled',
    fmtError(manual2),
  );
  const appt2 = manual2.data?.appointment;
  if (appt2) {
    qa.appt2Id = appt2.id;
    cleanupIds.appointments.push(appt2.id);
  }

  // -------------------------------------------------------------------------
  section('5. Pagamentos, estornos e integridade do faturamento');
  // -------------------------------------------------------------------------
  const finBefore = await admin.request('GET', `/api/admin/finance?from=${today}&to=${today}&pageSize=100`);
  check('Financeiro carrega o resumo do dia', finBefore.status === 200 && Boolean(finBefore.data?.summary), fmtError(finBefore));
  const baseRevenue = finBefore.data?.summary?.paidRevenueCents ?? 0;
  const basePaid = finBefore.data?.summary?.paidCount ?? 0;
  const baseRefunded = finBefore.data?.summary?.refundedCents ?? 0;
  const basePix = (finBefore.data?.summary?.byMethod ?? []).find((row) => row.method === 'pix')?.revenueCents ?? 0;

  const finAfterComplete = await admin.request('GET', `/api/admin/finance?from=${today}&to=${today}&pageSize=100`);
  check(
    'Atendimento concluído sem pagamento NÃO aumenta a receita confirmada',
    finAfterComplete.data?.summary?.paidRevenueCents === baseRevenue && finAfterComplete.data?.summary?.paidCount === basePaid,
    `receita ${finAfterComplete.data?.summary?.paidRevenueCents} (base ${baseRevenue})`,
  );

  const finDay = await admin.request('GET', `/api/admin/finance?from=${chosen.date}&to=${chosen.date}&pageSize=100`);
  check(
    'Atendimento concluído sem pagamento aparece em "A receber"',
    finDay.status === 200 && (finDay.data?.unpaid ?? []).some((item) => item.appointmentId === appt1.id),
    fmtError(finDay),
  );

  if (appt2) {
    const payTooEarly = await admin.request('POST', '/api/payments', {
      body: { appointmentId: appt2.id, amountCents: 8500, method: 'pix' },
    });
    check('Pagamento é bloqueado antes de concluir o atendimento (422)', payTooEarly.status === 422, fmtError(payTooEarly));
  }

  const pay = await admin.request('POST', '/api/payments', {
    body: { appointmentId: appt1.id, amountCents: 8500, method: 'pix', notes: 'Pagamento do teste de integração' },
  });
  check('Pagamento é registrado (201)', pay.status === 201 && Boolean(pay.data?.payment?.id), fmtError(pay));
  const payment = pay.data?.payment;

  const finPaid = await admin.request('GET', `/api/admin/finance?from=${today}&to=${today}&pageSize=100`);
  check(
    'Receita confirmada aumenta somente após o registro do pagamento',
    finPaid.data?.summary?.paidRevenueCents === baseRevenue + 8500 && finPaid.data?.summary?.paidCount === basePaid + 1,
    `esperado ${baseRevenue + 8500}, obtido ${finPaid.data?.summary?.paidRevenueCents}`,
  );
  check(
    'Pagamento aparece no histórico de transações',
    (finPaid.data?.payments ?? []).some((row) => row.id === payment?.id && row.status === 'paid' && row.appointmentCode === appt1.code),
  );
  const pixAfter = (finPaid.data?.summary?.byMethod ?? []).find((row) => row.method === 'pix')?.revenueCents ?? 0;
  check('Receita por forma de pagamento (Pix) reflete o novo pagamento', pixAfter === basePix + 8500, `esperado ${basePix + 8500}, obtido ${pixAfter}`);

  const payDup = await admin.request('POST', '/api/payments', {
    body: { appointmentId: appt1.id, amountCents: 8500, method: 'cash' },
  });
  check('Pagamento duplicado para o mesmo agendamento é rejeitado (409)', payDup.status === 409, fmtError(payDup));

  if (payment?.id) {
    const refund = await admin.request('POST', `/api/payments/${payment.id}/refund`, {
      body: { reason: 'Estorno do teste de integração' },
    });
    check('Estorno do pagamento é registrado (200)', refund.status === 200 && refund.data?.payment?.status === 'refunded', fmtError(refund));

    const refundAgain = await admin.request('POST', `/api/payments/${payment.id}/refund`, { body: {} });
    check('Estornar o mesmo pagamento duas vezes é rejeitado (409)', refundAgain.status === 409, fmtError(refundAgain));

    const finRefund = await admin.request('GET', `/api/admin/finance?from=${today}&to=${today}&pageSize=100`);
    check(
      'Estorno remove o valor da receita confirmada e registra o estorno',
      finRefund.data?.summary?.paidRevenueCents === baseRevenue && finRefund.data?.summary?.refundedCents === baseRefunded + 8500,
      `receita ${finRefund.data?.summary?.paidRevenueCents} (base ${baseRevenue}), estornos ${finRefund.data?.summary?.refundedCents} (base ${baseRefunded})`,
    );

    const refundByBarber = await barberSess.request('POST', `/api/payments/${payment.id}/refund`, { body: {} });
    check('Barbeiro não pode estornar pagamentos (403)', refundByBarber.status === 403, fmtError(refundByBarber));
  }

  // -------------------------------------------------------------------------
  section('6. Painel do profissional: transições de status e isolamento');
  // -------------------------------------------------------------------------
  if (appt2) {
    const bConf = await barberSess.request('PATCH', `/api/barber/appointments/${appt2.id}`, { body: { status: 'confirmed' } });
    check('Barbeiro confirma o próprio agendamento', bConf.status === 200 && bConf.data?.appointment?.status === 'confirmed', fmtError(bConf));

    const bStart = await barberSess.request('PATCH', `/api/barber/appointments/${appt2.id}`, { body: { status: 'in_progress' } });
    check('Barbeiro inicia o atendimento', bStart.status === 200 && bStart.data?.appointment?.status === 'in_progress', fmtError(bStart));

    const bDone = await barberSess.request('PATCH', `/api/barber/appointments/${appt2.id}`, { body: { status: 'completed' } });
    check('Barbeiro conclui o atendimento', bDone.status === 200 && bDone.data?.appointment?.status === 'completed', fmtError(bDone));

    const bInvalid = await barberSess.request('PATCH', `/api/barber/appointments/${appt2.id}`, { body: { status: 'confirmed' } });
    check('Transição inválida (concluído → confirmado) é rejeitada', bInvalid.status === 422 || bInvalid.status === 400, fmtError(bInvalid));

    const bDash2 = await barberSess.request('GET', '/api/barber/dashboard');
    check(
      'Painel do barbeiro reflete os atendimentos e indicadores',
      bDash2.status === 200 && bDash2.data?.linked === true && bDash2.data.stats.monthCompletedCount >= 2 && (bDash2.data.items ?? []).some((item) => item.id === appt1.id),
      fmtError(bDash2),
    );

    const aCancel = await admin.request('PATCH', `/api/admin/appointments/${appt2.id}`, {
      body: { status: 'cancelled', cancellationReason: 'Cancelado pelo teste de integração' },
    });
    check(
      'Admin cancela agendamento com motivo registrado',
      aCancel.status === 200 && aCancel.data?.appointment?.status === 'cancelled' && aCancel.data?.appointment?.cancellationReason === 'Cancelado pelo teste de integração',
      fmtError(aCancel),
    );

    const reopen = await admin.request('PATCH', `/api/admin/appointments/${appt2.id}`, { body: { status: 'scheduled' } });
    check('Admin reabre agendamento cancelado', reopen.status === 200 && reopen.data?.appointment?.status === 'scheduled', fmtError(reopen));

    const noShow = await admin.request('PATCH', `/api/admin/appointments/${appt2.id}`, { body: { status: 'no_show' } });
    check('Admin identifica ausência (no_show)', noShow.status === 200 && noShow.data?.appointment?.status === 'no_show', fmtError(noShow));
  }

  const futureFrom = new Date().toISOString();
  const futureTo = new Date(Date.now() + 20 * 86_400_000).toISOString();
  const allFuture = await admin.request('GET', `/api/admin/appointments?from=${encodeURIComponent(futureFrom)}&to=${encodeURIComponent(futureTo)}&pageSize=500`);
  const foreign = (allFuture.data?.items ?? []).find(
    (item) => item.barberId !== qa.barberId && (item.status === 'scheduled' || item.status === 'confirmed'),
  );
  if (foreign) {
    const hack = await barberSess.request('PATCH', `/api/barber/appointments/${foreign.id}`, { body: { status: 'confirmed' } });
    check('Barbeiro não altera agendamento de outro profissional (RLS)', hack.status === 404 || hack.status === 403, fmtError(hack));
  } else {
    console.log('  (aviso: sem agendamento futuro de outro profissional para testar isolamento)');
  }

  const hackCancel = await clientSess.request('POST', `/api/account/appointments/${appt1.id}/cancel`);
  check('Cliente não cancela agendamento de terceiros (RLS)', hackCancel.status === 404 || hackCancel.status === 403, fmtError(hackCancel));

  const hackAdmin = await barberSess.request('PATCH', `/api/admin/appointments/${appt1.id}`, { body: { status: 'cancelled' } });
  check('Barbeiro não altera agendamento pela rota administrativa (403)', hackAdmin.status === 403, fmtError(hackAdmin));

  // -------------------------------------------------------------------------
  section('7. Bloqueios de agenda (folgas, férias e bloqueios)');
  // -------------------------------------------------------------------------
  const avBlockBefore = await admin.request('GET', `/api/admin/availability?serviceId=${qa.serviceId}&barberId=${qa.barberId}&date=${chosen.date}`);
  const slotsBefore = avBlockBefore.data?.slots ?? [];
  if (slotsBefore.length) {
    const blockStart = new Date(slotsBefore[0].startsAt).toISOString();
    const blockEnd = new Date(new Date(slotsBefore[slotsBefore.length - 1].startsAt).getTime() + 60 * 60 * 1000).toISOString();
    const blockRes = await admin.request('POST', '/api/admin/blocks', {
      body: { barberId: qa.barberId, startAt: blockStart, endAt: blockEnd, type: 'day_off', reason: 'Bloqueio do teste de integração' },
    });
    check('Admin cria bloqueio de agenda (201)', blockRes.status === 201 && Boolean(blockRes.data?.block?.id), fmtError(blockRes));
    qa.blockId = blockRes.data?.block?.id;

    const avBlocked = await admin.request('GET', `/api/admin/availability?serviceId=${qa.serviceId}&barberId=${qa.barberId}&date=${chosen.date}`);
    check('Bloqueio remove os horários da disponibilidade', avBlocked.status === 200 && (avBlocked.data?.slots ?? []).length === 0, `${avBlocked.data?.slots?.length} horários restantes`);

    const blockBook = await anon.request('GET', `/api/availability?serviceId=${qa.serviceId}&barberId=${qa.barberId}&date=${chosen.date}`);
    check('Bloqueio também é respeitado na disponibilidade pública', blockBook.status === 200 && (blockBook.data?.slots ?? []).length === 0);

    const delBlock = await admin.request('DELETE', `/api/admin/blocks/${qa.blockId}`);
    check('Admin remove o bloqueio (200)', delBlock.status === 200 && delBlock.data?.deleted === true, fmtError(delBlock));

    const avUnblocked = await admin.request('GET', `/api/admin/availability?serviceId=${qa.serviceId}&barberId=${qa.barberId}&date=${chosen.date}`);
    check('Disponibilidade é restaurada após remover o bloqueio', (avUnblocked.data?.slots ?? []).length === slotsBefore.length);
  } else {
    check('Disponibilidade antes do bloqueio possui horários', false, 'nenhum horário livre para testar bloqueio');
  }

  // -------------------------------------------------------------------------
  section('8. Sessão: logout');
  // -------------------------------------------------------------------------
  const logout = await clientSess.request('POST', '/api/auth/logout');
  check('Logout encerra a sessão', logout.status === 200 && logout.data?.success === true, fmtError(logout));
  const meAfterLogout = await clientSess.request('GET', '/api/auth/me');
  check('Sessão encerrada não autentica mais', meAfterLogout.data?.user === null);

  } finally {
    await runCleanup(cleanupIds, qa);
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
