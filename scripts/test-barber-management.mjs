#!/usr/bin/env node
/**
 * Teste de integração do MÓDULO DO BARBEIRO — Vértice Barbearia.
 *
 * Cobre: RBAC, serviços do profissional (criar/editar/exibir/desativar/excluir),
 * preços e promoções (percentual, fixo, preço promocional, datas), preservação do
 * preço contratado no agendamento, galeria (limite, foto principal, visibilidade,
 * isolamento entre profissionais), perfil profissional (nome bloqueado, redes),
 * permissões individuais definidas pelo administrador, disponibilidade/jornada
 * (conflitos, aprovação/recusa), histórico de alterações e páginas públicas.
 *
 * Pré-requisitos: banco migrado/populado e servidor de produção em execução.
 * Uso: npm run test:barber
 */
import { readFileSync, existsSync } from 'node:fs';
import { unlink } from 'node:fs/promises';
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

  async uploadPng(buffer, filename = 'qa.png') {
    const headers = { Accept: 'application/json', 'X-Requested-With': 'vertice-web', Origin: BASE, Referer: `${BASE}/` };
    const cookie = this.cookieHeader();
    if (cookie) headers.Cookie = cookie;
    const form = new FormData();
    form.append('folder', 'geral');
    form.append('file', new Blob([buffer], { type: 'image/png' }), filename);
    const res = await fetch(`${BASE}/api/uploads`, { method: 'POST', headers, body: form, redirect: 'manual' });
    this.storeCookies(res);
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    return { status: res.status, data: json?.data, error: json?.error };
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

const ALL_PERMS = {
  editServices: true, editPrices: true, createDiscounts: true, addPhotos: true,
  editPublicProfile: true, manageGallery: true, manageAvailability: true,
};
const NO_PERMS = {
  editServices: false, editPrices: false, createDiscounts: false, addPhotos: false,
  editPublicProfile: false, manageGallery: false, manageAvailability: false,
};

// ---------------------------------------------------------------------------
// Limpeza dos dados de QA
// ---------------------------------------------------------------------------
async function runCleanup(state) {
  const direct = state.direct;
  if (!direct) return;
  try {
    const tracked = state.cleanupIds;
    if (tracked.appointments.length) {
      await direct.query('delete from payments where appointment_id = any($1::uuid[])', [tracked.appointments]);
      await direct.query('delete from appointments where id = any($1::uuid[])', [tracked.appointments]);
    }
    const qaClients = "select id from clients where email like 'qa.bm.%@vertice.test' or phone = any($1::text[])";
    const clientIds = (await direct.query(qaClients, [state.phones])).rows.map((r) => r.id);
    if (clientIds.length) {
      await direct.query('delete from appointments where client_id = any($1::uuid[])', [clientIds]);
      await direct.query('delete from loyalty_transactions where client_id = any($1::uuid[])', [clientIds]);
      await direct.query('delete from clients where id = any($1::uuid[])', [clientIds]);
    }
    await direct.query("delete from schedule_change_requests where reason like 'QA Barbeiro%' or id = any($1::uuid[])", [tracked.requests]);
    await direct.query("delete from barber_gallery where description like 'QA Barbeiro%' or id = any($1::uuid[])", [tracked.gallery]);
    if (state.maxHistoryId !== undefined) {
      await direct.query('delete from barber_change_history where id > $1', [state.maxHistoryId]);
    }
    await direct.query("delete from audit_logs where created_at >= $1 and (action like 'barber.%' or action like 'schedule.%')", [state.startedAt]);
    if (tracked.services.length) {
      await direct.query('delete from appointments where service_id = any($1::uuid[])', [tracked.services]);
      await direct.query('delete from barber_services where service_id = any($1::uuid[])', [tracked.services]);
      await direct.query('delete from services where id = any($1::uuid[])', [tracked.services]);
    }
    await direct.query("delete from appointments where service_id in (select id from services where name like 'Serviço QA Barbeiro%')");
    await direct.query("delete from barber_services where service_id in (select id from services where name like 'Serviço QA Barbeiro%')");
    await direct.query("delete from services where name like 'Serviço QA Barbeiro%' or created_by_barber_id = $1", [state.rafaelId]);
    if (state.rafaelId) {
      await direct.query('delete from barber_permissions where barber_id = $1', [state.rafaelId]);
    }
    if (state.origBarberRow) {
      const b = state.origBarberRow;
      await direct.query(
        `update barbers set name = $2, bio = $3, experience = $4, photo_url = $5, specialties = $6,
                            instagram = $7, facebook = $8, tiktok = $9, website = $10, name_locked = $11
          where id = $1`,
        [state.rafaelId, b.name, b.bio, b.experience, b.photo_url, b.specialties, b.instagram, b.facebook, b.tiktok, b.website, b.name_locked],
      );
    }
    if (state.origUserName && state.rafaelUserId) {
      await direct.query('update users set name = $2 where id = $1', [state.rafaelUserId, state.origUserName]);
    }
    for (const url of tracked.uploads) {
      if (typeof url === 'string' && url.startsWith('/uploads/')) {
        const file = path.join(ROOT, 'public', url.replace(/^\/+/, ''));
        if (existsSync(file)) await unlink(file).catch(() => {});
      }
    }
    await direct.query('delete from rate_limits');
    console.log('\nLimpeza: dados de QA do módulo do barbeiro removidos e perfil profissional restaurado.');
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

  const qaEmail = `qa.bm.cli.${stamp}@vertice.test`;
  const qaPhone = `119${tail(7)}`;

  const svcAName = `Serviço QA Barbeiro Corte ${stamp}`;
  const svcBName = `Serviço QA Barbeiro Secundário ${stamp}`;
  const svcCName = `Serviço QA Barbeiro Zero ${stamp}`;

  const state = {
    direct: null,
    startedAt: new Date().toISOString(),
    phones: [qaPhone],
    rafaelId: null,
    caioId: null,
    maxHistoryId: undefined,
    origBarberRow: null,
    cleanupIds: { appointments: [], requests: [], gallery: [], services: [], uploads: [] },
  };

  const admin = new Session('admin');
  const anon = new Session('anon');
  const rafael = new Session('rafael');
  const caio = new Session('caio');

  let direct = null;

  try {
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
    section('0. Preparação: sessões, dados demo e estado original');
    // =======================================================================
    ensure('Login administrativo demo funciona',
      (await admin.request('POST', '/api/auth/login', { body: { email: 'admin@vertice.demo', password: 'Vertice@2026' } })).status === 200);
    ensure('Login do profissional Rafael funciona',
      (await rafael.request('POST', '/api/auth/login', { body: { email: 'rafael@vertice.demo', password: 'Vertice@2026' } })).status === 200);
    ensure('Login do profissional Caio funciona',
      (await caio.request('POST', '/api/auth/login', { body: { email: 'caio@vertice.demo', password: 'Vertice@2026' } })).status === 200);

    if (direct) {
      await direct.query('delete from rate_limits');
      const maxRow = await dbOne('select coalesce(max(id), 0)::int as max from barber_change_history');
      state.maxHistoryId = maxRow.max;
    }

    const adminList = await admin.request('GET', '/api/admin/barbers');
    ensure('Administrador lista profissionais', adminList.status === 200 && Array.isArray(adminList.data?.items), fmtError(adminList));
    const rafaelRec = adminList.data.items.find((b) => b.slug === 'rafael-moreira');
    const caioRec = adminList.data.items.find((b) => b.slug === 'caio-bastos');
    ensure('Profissionais demo localizados', Boolean(rafaelRec && caioRec));
    state.rafaelId = rafaelRec.id;
    state.caioId = caioRec.id;

    const settingsRes = await admin.request('GET', '/api/admin/settings');
    ensure('Configurações carregadas', settingsRes.status === 200 && Boolean(settingsRes.data?.settings), fmtError(settingsRes));
    const tz = settingsRes.data.settings.timezone;
    const today = todayStrInTz(tz);

    if (direct) {
      state.origBarberRow = await dbOne(
        'select name, bio, experience, photo_url, specialties, instagram, facebook, tiktok, website, name_locked from barbers where id = $1',
        [state.rafaelId],
      );
      const userRow = await dbOne(
        "select u.id, u.name from users u join barbers b on b.user_id = u.id where b.id = $1",
        [state.rafaelId],
      );
      state.rafaelUserId = userRow?.id ?? null;
      state.origUserName = userRow?.name ?? null;
    }
    const profRes = await rafael.request('GET', '/api/barber/profile');
    ensure('Profissional carrega o próprio perfil', profRes.status === 200 && profRes.data?.profile?.slug === 'rafael-moreira', fmtError(profRes));
    const origProfile = profRes.data.profile;
    const origSchedule = (rafaelRec.schedule ?? []).map((d) => ({
      weekday: d.weekday, isDayOff: Boolean(d.isDayOff), startTime: d.startTime ?? null, endTime: d.endTime ?? null,
      breakStart: d.breakStart ?? null, breakEnd: d.breakEnd ?? null,
    }));
    ensure('Jornada original do profissional tem 7 dias', origSchedule.length === 7, `dias=${origSchedule.length}`);

    let caioGalleryId = null;
    if (direct) {
      const row = await dbOne('select id from barber_gallery where barber_id = $1 order by sort_order asc limit 1', [state.caioId]);
      caioGalleryId = row?.id ?? null;
    }

    const setPerms = (partial) => admin.request('PATCH', `/api/admin/barbers/${state.rafaelId}/permissions`, {
      body: { ...NO_PERMS, ...partial },
    });

    async function getSlots(session, svcId, barberId, dateStr) {
      const res = await session.request('GET', `/api/availability?serviceId=${svcId}&barberId=${barberId}&date=${dateStr}`);
      return res.status === 200 && !res.data?.closed ? (res.data?.slots ?? []) : [];
    }
    const usedDates = new Set();
    async function findOpenDate(svcId, barberId, minSlots, minOffset = 2, maxOffset = 45) {
      for (let offset = minOffset; offset <= maxOffset; offset += 1) {
        const dateStr = addDaysStr(today, offset);
        if (usedDates.has(dateStr)) continue;
        const slots = await getSlots(anon, svcId, barberId, dateStr);
        if (slots.length >= minSlots) return { date: dateStr, slots };
      }
      return null;
    }

    // =======================================================================
    section('1. RBAC: visitante, cliente e outros profissionais não acessam o módulo alheio');
    // =======================================================================
    const noAuthChecks = [
      ['GET', '/api/barber/services'], ['GET', '/api/barber/gallery'], ['GET', '/api/barber/profile'],
      ['GET', '/api/barber/history'], ['GET', '/api/barber/schedule-requests'], ['GET', '/api/admin/schedule-requests'],
      ['GET', `/api/admin/barbers/${state.rafaelId}/history`],
    ];
    for (const [method, route] of noAuthChecks) {
      const res = await anon.request(method, route);
      check(`Visitante recebe 401 em ${method} ${route}`, res.status === 401, `HTTP ${res.status}`);
    }
    const adminOnBarber = await admin.request('GET', '/api/barber/services');
    check('Administrador não usa rotas exclusivas do profissional (403)', adminOnBarber.status === 403, `HTTP ${adminOnBarber.status}`);
    const barberOnAdmin = await rafael.request('GET', '/api/admin/schedule-requests');
    check('Profissional não acessa rotas administrativas (403)', barberOnAdmin.status === 403, `HTTP ${barberOnAdmin.status}`);
    const caioHistoryRafael = await caio.request('GET', `/api/admin/barbers/${state.rafaelId}/history`);
    check('Profissional não consulta histórico administrativo de outro profissional (403)', caioHistoryRafael.status === 403, `HTTP ${caioHistoryRafael.status}`);
    const caioPermRafael = await caio.request('PATCH', `/api/admin/barbers/${state.rafaelId}/permissions`, { body: ALL_PERMS });
    check('Profissional não altera permissões de outro profissional (403)', caioPermRafael.status === 403, `HTTP ${caioPermRafael.status}`);
    const caioOwnHistory = await caio.request('GET', '/api/barber/history');
    check('Profissional Caio vê apenas o próprio histórico',
      caioOwnHistory.status === 200 && Array.isArray(caioOwnHistory.data?.items)
        && !caioOwnHistory.data.items.some((i) => String(i.description ?? '').includes('QA Barbeiro') || String(i.serviceName ?? '').includes('Serviço QA Barbeiro')),
      fmtError(caioOwnHistory));

    // =======================================================================
    section('2. Meus serviços: criar, editar, exibir/ocultar, validações e exclusão protegida');
    // =======================================================================
    const svcList0 = await rafael.request('GET', '/api/barber/services');
    ensure('Profissional carrega seus serviços, permissões e catálogo', svcList0.status === 200 && Array.isArray(svcList0.data?.services) && svcList0.data?.permissions && Array.isArray(svcList0.data?.catalog), fmtError(svcList0));
    check('Permissões iniciais do profissional estão todas liberadas',
      Object.keys(ALL_PERMS).every((k) => svcList0.data.permissions[k] === true), JSON.stringify(svcList0.data.permissions));

    const createA = await rafael.request('POST', '/api/barber/services', {
      body: { name: svcAName, description: '', category: 'QA', priceCents: 5000, durationMin: 40, imageUrl: null },
    });
    ensure('Serviço próprio criado com descrição vazia (sem erro de banco)', createA.status === 201 && Boolean(createA.data?.service?.serviceId), fmtError(createA));
    const svcA = createA.data.service;
    state.cleanupIds.services.push(svcA.serviceId);
    check('Serviço criado é marcado como criado pelo próprio profissional', svcA.createdByBarber === true && svcA.ownedByBarber === true && svcA.active === true && svcA.visible === true, JSON.stringify(svcA));
    check('Serviço criado começa sem promoção e com preço informado', svcA.priceCents === 5000 && svcA.effectivePriceCents === 5000 && svcA.promo?.enabled === false, JSON.stringify(svcA.promo));

    const createB = await rafael.request('POST', '/api/barber/services', {
      body: { name: svcBName, description: 'Serviço secundário de QA', category: 'QA', priceCents: 3000, durationMin: 20, imageUrl: null },
    });
    ensure('Segundo serviço próprio criado', createB.status === 201 && Boolean(createB.data?.service?.serviceId), fmtError(createB));
    const svcB = createB.data.service;
    state.cleanupIds.services.push(svcB.serviceId);

    const createNeg = await rafael.request('POST', '/api/barber/services', {
      body: { name: 'Serviço QA Barbeiro Inválido', description: '', category: 'QA', priceCents: -100, durationMin: 30, imageUrl: null },
    });
    check('Preço negativo é rejeitado na criação', createNeg.status === 422 && Boolean(createNeg.error?.details?.fieldErrors?.priceCents), fmtError(createNeg));
    const createShort = await rafael.request('POST', '/api/barber/services', {
      body: { name: 'A', description: '', category: 'QA', priceCents: 1000, durationMin: 30, imageUrl: null },
    });
    check('Nome muito curto é rejeitado na criação', createShort.status === 422 && Boolean(createShort.error?.details?.fieldErrors?.name), fmtError(createShort));
    const createDur = await rafael.request('POST', '/api/barber/services', {
      body: { name: 'Serviço QA Barbeiro Duração', description: '', category: 'QA', priceCents: 1000, durationMin: 5, imageUrl: null },
    });
    check('Duração fora do limite é rejeitada na criação', createDur.status === 422 && Boolean(createDur.error?.details?.fieldErrors?.durationMin), fmtError(createDur));

    const svcAUpdatedName = `Serviço QA Barbeiro Corte Atualizado ${stamp}`;
    const patchA = await rafael.request('PATCH', `/api/barber/services/${svcA.serviceId}`, {
      body: { name: svcAUpdatedName, description: 'Descrição QA atualizada', category: 'QA Atualizada', imageUrl: null, priceCents: 4500, durationMin: 45, visible: true, active: true },
    });
    ensure('Profissional edita nome, descrição, categoria, preço e duração do próprio serviço', patchA.status === 200 && Boolean(patchA.data?.service), fmtError(patchA));
    const svcA1 = patchA.data.service;
    check('Alterações persistidas no serviço',
      svcA1.name === svcAUpdatedName && svcA1.description === 'Descrição QA atualizada' && svcA1.category === 'QA Atualizada'
        && svcA1.priceCents === 4500 && svcA1.durationMin === 45 && svcA1.effectivePriceCents === 4500,
      JSON.stringify({ name: svcA1.name, description: svcA1.description, category: svcA1.category, priceCents: svcA1.priceCents, durationMin: svcA1.durationMin }));

    const patchInvalid = await rafael.request('PATCH', `/api/barber/services/${svcA.serviceId}`, {
      body: { name: svcAUpdatedName, description: '', category: 'QA', imageUrl: null, priceCents: 4500, durationMin: 1, visible: true, active: true },
    });
    check('Edição com duração inválida é rejeitada', patchInvalid.status === 422 && Boolean(patchInvalid.error?.details?.fieldErrors?.durationMin), fmtError(patchInvalid));

    const patchNotFound = await rafael.request('PATCH', '/api/barber/services/00000000-0000-4000-8000-000000000000', {
      body: { name: 'Qualquer', description: '', category: 'QA', imageUrl: null, priceCents: 1000, durationMin: 30, visible: true, active: true },
    });
    check('Serviço inexistente retorna 404', patchNotFound.status === 404, fmtError(patchNotFound));

    const addDup = await rafael.request('POST', '/api/barber/services/add-existing', { body: { serviceId: svcA.serviceId } });
    check('Adicionar serviço já vinculado retorna 409 ALREADY_LINKED', addDup.status === 409 && addDup.error?.code === 'ALREADY_LINKED', fmtError(addDup));
    const addMissing = await rafael.request('POST', '/api/barber/services/add-existing', { body: { serviceId: '00000000-0000-4000-8000-000000000000' } });
    check('Adicionar serviço inexistente do catálogo retorna 404', addMissing.status === 404, fmtError(addMissing));

    const hideB = await rafael.request('PATCH', `/api/barber/services/${svcB.serviceId}`, {
      body: { name: svcB.name, description: svcB.description, category: svcB.category, imageUrl: svcB.imageUrl ?? null, priceCents: svcB.priceCents, durationMin: svcB.durationMin, visible: false, active: true },
    });
    check('Serviço pode ser ocultado do perfil público', hideB.status === 200 && hideB.data?.service?.visible === false, fmtError(hideB));
    const offB = await rafael.request('PATCH', `/api/barber/services/${svcB.serviceId}`, {
      body: { name: svcB.name, description: svcB.description, category: svcB.category, imageUrl: svcB.imageUrl ?? null, priceCents: svcB.priceCents, durationMin: svcB.durationMin, visible: false, active: false },
    });
    check('Serviço pode ser desativado temporariamente', offB.status === 200 && offB.data?.service?.active === false, fmtError(offB));
    const onB = await rafael.request('PATCH', `/api/barber/services/${svcB.serviceId}`, {
      body: { name: svcB.name, description: svcB.description, category: svcB.category, imageUrl: svcB.imageUrl ?? null, priceCents: svcB.priceCents, durationMin: svcB.durationMin, visible: true, active: true },
    });
    check('Serviço pode ser reativado e exibido novamente', onB.status === 200 && onB.data?.service?.active === true && onB.data?.service?.visible === true, fmtError(onB));

    // =======================================================================
    section('3. Preços e descontos: cálculo automático e validações');
    // =======================================================================
    const promoUrl = `/api/barber/services/${svcA.serviceId}/promotion`;
    const putPercent = await rafael.request('PUT', promoUrl, { body: { enabled: true, type: 'percent', value: 20 } });
    ensure('Promoção percentual de 20% criada', putPercent.status === 200 && Boolean(putPercent.data?.service), fmtError(putPercent));
    check('Corte de R$ 45,00 com 20% resulta em R$ 36,00 (3600 centavos)',
      putPercent.data.service.effectivePriceCents === 3600 && putPercent.data.service.priceCents === 4500
        && putPercent.data.service.promo.activeNow === true && putPercent.data.service.discountPercent === 20,
      JSON.stringify({ eff: putPercent.data.service.effectivePriceCents, base: putPercent.data.service.priceCents, pct: putPercent.data.service.discountPercent }));

    const putFixed = await rafael.request('PUT', promoUrl, { body: { enabled: true, type: 'fixed', value: 500 } });
    check('Desconto fixo de R$ 5,00 resulta em R$ 40,00 (4000 centavos)',
      putFixed.status === 200 && putFixed.data.service.effectivePriceCents === 4000, fmtError(putFixed));

    const putPrice = await rafael.request('PUT', promoUrl, { body: { enabled: true, type: 'price', value: 3200 } });
    check('Preço promocional de R$ 32,00 é aplicado como valor final',
      putPrice.status === 200 && putPrice.data.service.effectivePriceCents === 3200 && putPrice.data.service.promo.type === 'price', fmtError(putPrice));

    const badPercentHigh = await rafael.request('PUT', promoUrl, { body: { enabled: true, type: 'percent', value: 150 } });
    check('Percentual acima de 100% é rejeitado', badPercentHigh.status === 422 && Boolean(badPercentHigh.error?.details?.fieldErrors?.value), fmtError(badPercentHigh));
    const badPercentZero = await rafael.request('PUT', promoUrl, { body: { enabled: true, type: 'percent', value: 0 } });
    check('Percentual zero é rejeitado', badPercentZero.status === 422 && Boolean(badPercentZero.error?.details?.fieldErrors?.value), fmtError(badPercentZero));
    const badFixedHigh = await rafael.request('PUT', promoUrl, { body: { enabled: true, type: 'fixed', value: 4500 } });
    check('Desconto fixo igual ao preço é rejeitado com INVALID_PROMO', badFixedHigh.status === 422 && badFixedHigh.error?.code === 'INVALID_PROMO' && Boolean(badFixedHigh.error?.details?.fieldErrors?.value), fmtError(badFixedHigh));
    const badPriceHigh = await rafael.request('PUT', promoUrl, { body: { enabled: true, type: 'price', value: 4500 } });
    check('Preço promocional igual ao original é rejeitado com INVALID_PROMO', badPriceHigh.status === 422 && badPriceHigh.error?.code === 'INVALID_PROMO' && Boolean(badPriceHigh.error?.details?.fieldErrors?.value), fmtError(badPriceHigh));
    const badType = await rafael.request('PUT', promoUrl, { body: { enabled: true, type: 'outro', value: 10 } });
    check('Tipo de desconto desconhecido é rejeitado', badType.status === 422 && Boolean(badType.error?.details?.fieldErrors?.type), fmtError(badType));
    const badMissingValue = await rafael.request('PUT', promoUrl, { body: { enabled: true, type: 'percent' } });
    check('Promoção ativa sem valor é rejeitada', badMissingValue.status === 422 && Boolean(badMissingValue.error?.details?.fieldErrors?.value), fmtError(badMissingValue));

    const pastIso = new Date(Date.now() - 2 * 86400000).toISOString();
    const future1 = new Date(Date.now() + 86400000).toISOString();
    const future3 = new Date(Date.now() + 3 * 86400000).toISOString();
    const future5 = new Date(Date.now() + 5 * 86400000).toISOString();
    const badEndPast = await rafael.request('PUT', promoUrl, { body: { enabled: true, type: 'percent', value: 10, endsAt: pastIso } });
    check('Término da promoção no passado é rejeitado', badEndPast.status === 422 && Boolean(badEndPast.error?.details?.fieldErrors?.endsAt), fmtError(badEndPast));
    const badDates = await rafael.request('PUT', promoUrl, { body: { enabled: true, type: 'percent', value: 10, startsAt: future3, endsAt: future1 } });
    check('Término anterior ao início é rejeitado', badDates.status === 422 && Boolean(badDates.error?.details?.fieldErrors?.endsAt), fmtError(badDates));
    const scheduled = await rafael.request('PUT', promoUrl, { body: { enabled: true, type: 'percent', value: 10, startsAt: future1, endsAt: future3 } });
    check('Promoção futura agendada não altera o preço atual',
      scheduled.status === 200 && scheduled.data.service.promo.enabled === true && scheduled.data.service.promo.activeNow === false && scheduled.data.service.effectivePriceCents === 4500,
      fmtError(scheduled));

    const disablePromo = await rafael.request('PUT', promoUrl, { body: { enabled: false } });
    check('Promoção desativada devolve o preço original',
      disablePromo.status === 200 && disablePromo.data.service.promo.enabled === false && disablePromo.data.service.effectivePriceCents === 4500 && disablePromo.data.service.discountPercent === 0,
      fmtError(disablePromo));

    const putFixed2 = await rafael.request('PUT', promoUrl, { body: { enabled: true, type: 'fixed', value: 900 } });
    ensure('Desconto fixo de R$ 9,00 ativado para teste de coerência', putFixed2.status === 200 && putFixed2.data.service.effectivePriceCents === 3600, fmtError(putFixed2));
    const patchLower = await rafael.request('PATCH', `/api/barber/services/${svcA.serviceId}`, {
      body: { name: svcA1.name, description: svcA1.description, category: svcA1.category, imageUrl: null, priceCents: 800, durationMin: 45, visible: true, active: true },
    });
    check('Reduzir preço abaixo do desconto fixo ativo é bloqueado (INVALID_PROMO)',
      patchLower.status === 422 && patchLower.error?.code === 'INVALID_PROMO' && Boolean(patchLower.error?.details?.fieldErrors?.priceCents), fmtError(patchLower));
    const putPrice2 = await rafael.request('PUT', promoUrl, { body: { enabled: true, type: 'price', value: 4000 } });
    ensure('Preço promocional de R$ 40,00 ativado', putPrice2.status === 200 && putPrice2.data.service.effectivePriceCents === 4000, fmtError(putPrice2));
    const patchLowerPrice = await rafael.request('PATCH', `/api/barber/services/${svcA.serviceId}`, {
      body: { name: svcA1.name, description: svcA1.description, category: svcA1.category, imageUrl: null, priceCents: 3500, durationMin: 45, visible: true, active: true },
    });
    check('Reduzir preço abaixo do preço promocional ativo é bloqueado (INVALID_PROMO)',
      patchLowerPrice.status === 422 && patchLowerPrice.error?.code === 'INVALID_PROMO' && Boolean(patchLowerPrice.error?.details?.fieldErrors?.priceCents), fmtError(patchLowerPrice));

    // =======================================================================
    section('4. Preço contratado preservado no agendamento e reflexo no site público');
    // =======================================================================
    const chosen = await findOpenDate(svcA.serviceId, state.rafaelId, 3, 2, 45);
    ensure('Disponibilidade aberta encontrada para o serviço de QA', Boolean(chosen), 'nenhuma data com horários livres');
    const bookDate = chosen.date;
    usedDates.add(bookDate);
    const bookTime = chosen.slots[0].time;

    const book1 = await anon.request('POST', '/api/bookings', {
      body: { serviceId: svcA.serviceId, barberId: state.rafaelId, date: bookDate, time: bookTime, name: 'Cliente QA Barbeiro', email: qaEmail, phone: qaPhone },
    });
    ensure('Cliente agenda o serviço de QA com o preço promocional vigente', book1.status === 201 && Boolean(book1.data?.booking?.id), fmtError(book1));
    const booking = book1.data.booking;
    state.cleanupIds.appointments.push(booking.id);
    check('Agendamento registra o preço promocional contratado (R$ 40,00)', booking.priceCents === 4000, `priceCents=${booking.priceCents}`);
    check('Serviço e profissional corretos no agendamento', booking.serviceName === svcAName && booking.barberId === state.rafaelId, `${booking.serviceName} / ${booking.barberId}`);
    if (direct) {
      const snap = await dbOne('select price_cents, duration_min, extract(epoch from (ends_at - starts_at)) / 60 as span from appointments where id = $1', [booking.id]);
      check('Agendamento grava snapshot da duração vigente (45 min) e do preço (4000)', snap && snap.price_cents === 4000 && snap.duration_min === 45 && Number(snap.span) === 45, JSON.stringify(snap));
    }

    const patchPriceUp = await rafael.request('PATCH', `/api/barber/services/${svcA.serviceId}`, {
      body: { name: svcA1.name, description: svcA1.description, category: svcA1.category, imageUrl: null, priceCents: 9000, durationMin: 60, visible: true, active: true },
    });
    ensure('Profissional altera o preço do serviço para R$ 90,00', patchPriceUp.status === 200 && patchPriceUp.data.service.priceCents === 9000, fmtError(patchPriceUp));
    const disablePromo2 = await rafael.request('PUT', promoUrl, { body: { enabled: false } });
    ensure('Promoção desativada após a contratação', disablePromo2.status === 200 && disablePromo2.data.service.effectivePriceCents === 9000, fmtError(disablePromo2));

    const lookup = await anon.request('POST', '/api/bookings/lookup', { body: { code: booking.code, contact: qaEmail } });
    check('Consulta do agendamento mantém o preço contratado (R$ 40,00) após a mudança',
      lookup.status === 200 && lookup.data?.booking?.priceCents === 4000, fmtError(lookup));
    if (direct) {
      const row = await dbOne('select price_cents, duration_min, status from appointments where id = $1', [booking.id]);
      check('Banco preserva preço e duração originais do agendamento',
        row && row.price_cents === 4000 && row.duration_min === 45 && ['scheduled', 'confirmed'].includes(row.status), JSON.stringify(row));
    }
    const svcAfter = await rafael.request('GET', '/api/barber/services');
    const itemA = (svcAfter.data?.services ?? []).find((s) => s.serviceId === svcA.serviceId);
    check('Serviço com agendamento futuro é sinalizado como não excluível', Boolean(itemA) && itemA.upcomingCount >= 1 && itemA.canDelete === false, JSON.stringify({ upcoming: itemA?.upcomingCount, canDelete: itemA?.canDelete }));

    const delWithAppt = await rafael.request('DELETE', `/api/barber/services/${svcA.serviceId}`);
    check('Excluir serviço com agendamento futuro ativo é bloqueado (409 SERVICE_HAS_APPOINTMENTS)',
      delWithAppt.status === 409 && delWithAppt.error?.code === 'SERVICE_HAS_APPOINTMENTS', fmtError(delWithAppt));

    const pageBeforeHide = await anon.page('/barbeiros/rafael-moreira');
    check('Perfil público exibe os serviços do profissional',
      pageBeforeHide.status === 200 && pageBeforeHide.text.includes(svcAUpdatedName) && pageBeforeHide.text.includes(svcBName), `HTTP ${pageBeforeHide.status}`);

    const hideA = await rafael.request('PATCH', `/api/barber/services/${svcA.serviceId}`, {
      body: { name: svcA1.name, description: svcA1.description, category: svcA1.category, imageUrl: null, priceCents: 9000, durationMin: 60, visible: false, active: true },
    });
    ensure('Serviço ocultado do perfil público', hideA.status === 200 && hideA.data.service.visible === false, fmtError(hideA));
    const pageHidden = await anon.page('/barbeiros/rafael-moreira');
    check('Serviço oculto não aparece na página pública', pageHidden.status === 200 && !pageHidden.text.includes(svcAUpdatedName), `HTTP ${pageHidden.status}`);
    const hiddenSlots = await anon.request('GET', `/api/availability?serviceId=${svcA.serviceId}&barberId=${state.rafaelId}&date=${addDaysStr(today, 20)}`);
    check('Serviço oculto não tem disponibilidade para agendamento', hiddenSlots.status === 200 && (hiddenSlots.data?.closed === true || (hiddenSlots.data?.slots ?? []).length === 0), JSON.stringify(hiddenSlots.data));
    const hiddenBook = await anon.request('POST', '/api/bookings', {
      body: { serviceId: svcA.serviceId, barberId: state.rafaelId, date: addDaysStr(today, 20), time: '10:00', name: 'Cliente QA Barbeiro', email: qaEmail, phone: qaPhone },
    });
    check('Agendamento de serviço oculto é recusado', hiddenBook.status === 422 && hiddenBook.error?.code === 'SLOT_UNAVAILABLE', fmtError(hiddenBook));
    const showA = await rafael.request('PATCH', `/api/barber/services/${svcA.serviceId}`, {
      body: { name: svcA1.name, description: svcA1.description, category: svcA1.category, imageUrl: null, priceCents: 9000, durationMin: 60, visible: true, active: true },
    });
    ensure('Serviço exibido novamente no perfil público', showA.status === 200 && showA.data.service.visible === true, fmtError(showA));
    if (direct) {
      await direct.query('update barber_services set price_cents = 5000, duration_min = 45, updated_at = now() where barber_id = $1 and service_id = $2', [state.rafaelId, svcA.serviceId]);
    }

    // =======================================================================
    section('5. Minha galeria: fotos, destaque, visibilidade, foto principal, limite e isolamento');
    // =======================================================================
    const gal0 = await rafael.request('GET', '/api/barber/gallery');
    ensure('Profissional carrega a própria galeria', gal0.status === 200 && Array.isArray(gal0.data?.items) && gal0.data?.limit === 24, fmtError(gal0));

    const addG1 = await rafael.request('POST', '/api/barber/gallery', {
      body: { imageUrl: '/images/qa-barbeiro-1.jpg', description: 'QA Barbeiro Foto 1', category: 'QA', featured: true, visible: true },
    });
    ensure('Fotografia adicionada à galeria', addG1.status === 201 && Boolean(addG1.data?.item?.id), fmtError(addG1));
    const g1 = addG1.data.item;
    state.cleanupIds.gallery.push(g1.id);
    check('Fotografia criada com destaque, visibilidade e ordem', g1.featured === true && g1.visible === true && g1.category === 'QA' && g1.barberId === state.rafaelId, JSON.stringify(g1));

    const addGInvalid = await rafael.request('POST', '/api/barber/gallery', { body: { imageUrl: 'foto-invalida', description: 'QA Barbeiro Inválida' } });
    check('URL de imagem inválida é rejeitada', addGInvalid.status === 422 && Boolean(addGInvalid.error?.details?.fieldErrors?.imageUrl), fmtError(addGInvalid));
    const addGEmpty = await rafael.request('POST', '/api/barber/gallery', { body: { imageUrl: '', description: 'QA Barbeiro Vazia' } });
    check('Imagem vazia é rejeitada', addGEmpty.status === 422 && Boolean(addGEmpty.error?.details?.fieldErrors?.imageUrl), fmtError(addGEmpty));

    const patchG1 = await rafael.request('PATCH', `/api/barber/gallery/${g1.id}`, {
      body: { description: 'QA Barbeiro Foto 1 editada', category: 'QA Atualizada', featured: false, visible: true, sortOrder: 5 },
    });
    ensure('Fotografia editada (descrição, categoria, destaque, ordem)', patchG1.status === 200 && Boolean(patchG1.data?.item), fmtError(patchG1));
    check('Edição da fotografia persistida',
      patchG1.data.item.description === 'QA Barbeiro Foto 1 editada' && patchG1.data.item.category === 'QA Atualizada'
        && patchG1.data.item.featured === false && patchG1.data.item.sortOrder === 5,
      JSON.stringify(patchG1.data.item));

    const patchG1Null = await rafael.request('PATCH', `/api/barber/gallery/${g1.id}`, { body: { imageUrl: null } });
    check('Remover a imagem de uma fotografia existente é rejeitado', patchG1Null.status === 422 && Boolean(patchG1Null.error?.details?.fieldErrors?.imageUrl), fmtError(patchG1Null));

    const patchG1Image = await rafael.request('PATCH', `/api/barber/gallery/${g1.id}`, { body: { imageUrl: '/images/qa-barbeiro-1b.jpg' } });
    check('Fotografia pode ser substituída por outra imagem', patchG1Image.status === 200 && patchG1Image.data.item.imageUrl === '/images/qa-barbeiro-1b.jpg', fmtError(patchG1Image));

    const setProfileG1 = await rafael.request('PATCH', `/api/barber/gallery/${g1.id}`, { body: { isProfilePhoto: true } });
    check('Fotografia definida como foto principal do perfil', setProfileG1.status === 200 && setProfileG1.data.item.isProfilePhoto === true, fmtError(setProfileG1));
    const profAfterPhoto = await rafael.request('GET', '/api/barber/profile');
    check('Foto principal sincronizada com o perfil do profissional', profAfterPhoto.data?.profile?.photoUrl === '/images/qa-barbeiro-1b.jpg', `photoUrl=${profAfterPhoto.data?.profile?.photoUrl}`);

    const addG2 = await rafael.request('POST', '/api/barber/gallery', {
      body: { imageUrl: '/images/qa-barbeiro-2.jpg', description: 'QA Barbeiro Oculta', category: 'QA', featured: false, visible: false },
    });
    ensure('Segunda fotografia adicionada como oculta', addG2.status === 201 && addG2.data.item.visible === false, fmtError(addG2));
    const g2 = addG2.data.item;
    state.cleanupIds.gallery.push(g2.id);

    const pageHiddenPhoto = await anon.page('/barbeiros/rafael-moreira');
    check('Fotografia oculta não aparece na galeria pública', pageHiddenPhoto.status === 200 && !pageHiddenPhoto.text.includes('QA Barbeiro Oculta'), `HTTP ${pageHiddenPhoto.status}`);
    check('Fotografia visível aparece na galeria pública', pageHiddenPhoto.text.includes('QA Barbeiro Foto 1 editada'));

    const setProfileG2 = await rafael.request('PATCH', `/api/barber/gallery/${g2.id}`, { body: { isProfilePhoto: true } });
    ensure('Segunda fotografia definida como foto principal', setProfileG2.status === 200 && setProfileG2.data.item.isProfilePhoto === true, fmtError(setProfileG2));
    const galAfterProfile = await rafael.request('GET', '/api/barber/gallery');
    const g1After = (galAfterProfile.data?.items ?? []).find((i) => i.id === g1.id);
    check('Apenas uma fotografia permanece como foto principal', Boolean(g1After) && g1After.isProfilePhoto === false, JSON.stringify({ g1Profile: g1After?.isProfilePhoto }));
    const profAfterProfile2 = await rafael.request('GET', '/api/barber/profile');
    check('Foto principal atualizada para a nova fotografia', profAfterProfile2.data?.profile?.photoUrl === '/images/qa-barbeiro-2.jpg', `photoUrl=${profAfterProfile2.data?.profile?.photoUrl}`);

    const showG2 = await rafael.request('PATCH', `/api/barber/gallery/${g2.id}`, { body: { visible: true } });
    ensure('Segunda fotografia tornada visível', showG2.status === 200 && showG2.data.item.visible === true, fmtError(showG2));
    const pageVisiblePhoto = await anon.page('/barbeiros/rafael-moreira');
    check('Fotografia tornada visível aparece na galeria pública', pageVisiblePhoto.status === 200 && pageVisiblePhoto.text.includes('QA Barbeiro Oculta'), `HTTP ${pageVisiblePhoto.status}`);

    const caioPatchG1 = await caio.request('PATCH', `/api/barber/gallery/${g1.id}`, { body: { description: 'Tentativa de alteração indevida' } });
    check('Outro profissional não altera fotografia alheia (404)', caioPatchG1.status === 404, fmtError(caioPatchG1));
    const caioDeleteG1 = await caio.request('DELETE', `/api/barber/gallery/${g1.id}`);
    check('Outro profissional não exclui fotografia alheia (404)', caioDeleteG1.status === 404, fmtError(caioDeleteG1));
    if (caioGalleryId) {
      const patchCaioPhoto = await rafael.request('PATCH', `/api/barber/gallery/${caioGalleryId}`, { body: { description: 'Tentativa de alteração indevida' } });
      check('Profissional não altera fotografia pertencente a outro profissional (404)', patchCaioPhoto.status === 404, fmtError(patchCaioPhoto));
      const deleteCaioPhoto = await rafael.request('DELETE', `/api/barber/gallery/${caioGalleryId}`);
      check('Profissional não exclui fotografia pertencente a outro profissional (404)', deleteCaioPhoto.status === 404, fmtError(deleteCaioPhoto));
      if (direct) {
        const row = await dbOne('select description, is_profile_photo from barber_gallery where id = $1', [caioGalleryId]);
        check('Fotografia do outro profissional permanece intacta no banco', Boolean(row) && row.description !== 'Tentativa de alteração indevida', JSON.stringify(row));
      }
    }

    if (direct) {
      const countRow = await dbOne('select count(*)::int as count from barber_gallery where barber_id = $1', [state.rafaelId]);
      const need = Math.max(0, 24 - countRow.count);
      for (let i = 0; i < need; i += 1) {
        await direct.query(
          "insert into barber_gallery (establishment_id, barber_id, image_url, description, category, sort_order) select b.establishment_id, $1, '/images/qa-limite.jpg', 'QA Barbeiro Limite', 'QA', $2 from barbers b where b.id = $1",
          [state.rafaelId, 100 + i],
        );
      }
      if (need > 0) {
        const fullAdd = await rafael.request('POST', '/api/barber/gallery', {
          body: { imageUrl: '/images/qa-barbeiro-extra.jpg', description: 'QA Barbeiro Excedente', category: 'QA' },
        });
        check('Limite de 24 fotografias é respeitado (409 GALLERY_LIMIT_REACHED)',
          fullAdd.status === 409 && fullAdd.error?.code === 'GALLERY_LIMIT_REACHED', fmtError(fullAdd));
        await direct.query("delete from barber_gallery where barber_id = $1 and description = 'QA Barbeiro Limite'", [state.rafaelId]);
      }
    }

    const delG2 = await rafael.request('DELETE', `/api/barber/gallery/${g2.id}`);
    check('Profissional exclui a própria fotografia', delG2.status === 200 && delG2.data?.deleted === true, fmtError(delG2));
    const profAfterDel = await rafael.request('GET', '/api/barber/profile');
    check('Excluir a foto principal limpa a foto do perfil', profAfterDel.data?.profile?.photoUrl === null, `photoUrl=${profAfterDel.data?.profile?.photoUrl}`);
    const delG1 = await rafael.request('DELETE', `/api/barber/gallery/${g1.id}`);
    check('Segunda fotografia de QA excluída', delG1.status === 200, fmtError(delG1));

    // =======================================================================
    section('6. Perfil profissional: edição, nome bloqueado, redes autorizadas e página pública');
    // =======================================================================
    const bioQa = 'QA Barbeiro Bio pública atualizada';
    const patchProfile = await rafael.request('PATCH', '/api/barber/profile', {
      body: {
        name: `Rafael QA Perfil ${stamp}`, bio: bioQa, experience: 'QA Barbeiro Experiência: 10 anos de prática',
        specialties: ['QA Corte', 'QA Barba'], instagram: 'qa.barbeiro.insta', facebook: null, tiktok: 'qa.barbeiro.tk',
        website: 'https://qa-barbeiro.example.com', photoUrl: origProfile.photoUrl ?? null,
      },
    });
    ensure('Profissional atualiza o próprio perfil profissional', patchProfile.status === 200 && Boolean(patchProfile.data?.profile), fmtError(patchProfile));
    const profQa = patchProfile.data.profile;
    check('Campos do perfil persistidos',
      profQa.name === `Rafael QA Perfil ${stamp}` && profQa.bio === bioQa && profQa.experience === 'QA Barbeiro Experiência: 10 anos de prática'
        && Array.isArray(profQa.specialties) && profQa.specialties.includes('QA Corte') && profQa.instagram === 'qa.barbeiro.insta'
        && profQa.facebook === null && profQa.tiktok === 'qa.barbeiro.tk' && profQa.website === 'https://qa-barbeiro.example.com',
      JSON.stringify({ name: profQa.name, bio: profQa.bio, specialties: profQa.specialties, website: profQa.website }));

    const badSite = await rafael.request('PATCH', '/api/barber/profile', { body: { website: 'javascript:alert(1)' } });
    check('Site com endereço inválido é rejeitado', badSite.status === 422 && Boolean(badSite.error?.details?.fieldErrors?.website), fmtError(badSite));
    const badSite2 = await rafael.request('PATCH', '/api/barber/profile', { body: { website: 'ftp://qa-barbeiro.example.com' } });
    check('Site fora de http/https é rejeitado', badSite2.status === 422 && Boolean(badSite2.error?.details?.fieldErrors?.website), fmtError(badSite2));
    const badBio = await rafael.request('PATCH', '/api/barber/profile', { body: { bio: 'x'.repeat(1300) } });
    check('Bio acima do limite é rejeitada', badBio.status === 422 && Boolean(badBio.error?.details?.fieldErrors?.bio), fmtError(badBio));
    const badPhoto = await rafael.request('PATCH', '/api/barber/profile', { body: { photoUrl: 'foto-invalida' } });
    check('Foto de perfil com URL inválida é rejeitada', badPhoto.status === 422 && Boolean(badPhoto.error?.details?.fieldErrors?.photoUrl), fmtError(badPhoto));

    const promoForPage = await rafael.request('PUT', promoUrl, { body: { enabled: true, type: 'percent', value: 20 } });
    ensure('Promoção de 20% ativada para a página pública', promoForPage.status === 200 && promoForPage.data.service.effectivePriceCents === 4000, fmtError(promoForPage));
    if (direct) {
      await direct.query('update barber_services set price_cents = 4500, duration_min = 45, updated_at = now() where barber_id = $1 and service_id = $2', [state.rafaelId, svcA.serviceId]);
    }
    const pagePublic = await anon.page('/barbeiros/rafael-moreira');
    check('Página pública renderiza o perfil personalizado (nome, bio, experiência, especialidades)',
      pagePublic.status === 200 && pagePublic.text.includes(`Rafael QA Perfil ${stamp}`) && pagePublic.text.includes(bioQa)
        && pagePublic.text.includes('QA Barbeiro Experiência') && pagePublic.text.includes('QA Corte'),
      `HTTP ${pagePublic.status}`);
    check('Página pública exibe redes autorizadas', pagePublic.text.includes('https://qa-barbeiro.example.com') && pagePublic.text.includes('https://instagram.com/qa.barbeiro.insta') && pagePublic.text.includes('https://tiktok.com/@qa.barbeiro.tk'));
    check('Página pública exibe serviço com promoção ativa (20% OFF)', pagePublic.text.includes(svcAUpdatedName) && pagePublic.text.includes('20% OFF'), 'promoção não encontrada');
    check('Página pública exibe botão de agendamento', pagePublic.text.includes('Agendar horário'));
    const missingBarber = await anon.page('/barbeiros/inexistente-qa-barbeiro');
    check('Perfil público inexistente retorna 404', missingBarber.status === 404, `HTTP ${missingBarber.status}`);
    const homePage = await anon.page('/');
    check('Página inicial aponta para o perfil público do profissional', homePage.status === 200 && homePage.text.includes('/barbeiros/rafael-moreira'), `HTTP ${homePage.status}`);

    const recForLock = await admin.request('GET', '/api/admin/barbers');
    const rafaelNow = recForLock.data?.items?.find((b) => b.id === state.rafaelId);
    const svcIdsNow = (await rafael.request('GET', '/api/barber/services')).data.services.map((s) => s.serviceId);
    const adminPayload = (rec, overrides = {}) => ({
      name: rec.name, bio: rec.bio ?? '', experience: rec.experience ?? '', photoUrl: rec.photoUrl ?? null,
      specialties: rec.specialties ?? [], instagram: rec.instagram ?? null, facebook: rec.facebook ?? null,
      tiktok: rec.tiktok ?? null, website: rec.website ?? null, nameLocked: Boolean(rec.nameLocked),
      active: rec.active !== false, sortOrder: rec.sortOrder ?? 0, serviceIds: svcIdsNow, schedule: origSchedule, ...overrides,
    });
    const lockRes = await admin.request('PATCH', `/api/admin/barbers/${state.rafaelId}`, { body: adminPayload(rafaelNow, { nameLocked: true }) });
    ensure('Administrador bloqueia a alteração do nome profissional', lockRes.status === 200, fmtError(lockRes));
    const renameLocked = await rafael.request('PATCH', '/api/barber/profile', { body: { name: 'Nome QA Bloqueado' } });
    check('Profissional não altera o nome enquanto bloqueado (422 NAME_LOCKED)',
      renameLocked.status === 422 && renameLocked.error?.code === 'NAME_LOCKED' && Boolean(renameLocked.error?.details?.fieldErrors?.name), fmtError(renameLocked));
    const bioWhileLocked = await rafael.request('PATCH', '/api/barber/profile', { body: { bio: 'QA Barbeiro Bio com nome bloqueado' } });
    check('Demais campos do perfil continuam editáveis com o nome bloqueado', bioWhileLocked.status === 200 && bioWhileLocked.data?.profile?.bio === 'QA Barbeiro Bio com nome bloqueado', fmtError(bioWhileLocked));
    const recAfterLock = await admin.request('GET', '/api/admin/barbers');
    const rafaelLocked = recAfterLock.data.items.find((b) => b.id === state.rafaelId);
    const unlockRes = await admin.request('PATCH', `/api/admin/barbers/${state.rafaelId}`, { body: adminPayload(rafaelLocked, { nameLocked: false }) });
    ensure('Administrador desbloqueia o nome profissional', unlockRes.status === 200, fmtError(unlockRes));
    const renameUnlocked = await rafael.request('PATCH', '/api/barber/profile', { body: { name: `Rafael QA Perfil 2 ${stamp}` } });
    check('Profissional altera o nome após o desbloqueio', renameUnlocked.status === 200 && renameUnlocked.data?.profile?.name === `Rafael QA Perfil 2 ${stamp}`, fmtError(renameUnlocked));

    const restoreProfile = await rafael.request('PATCH', '/api/barber/profile', {
      body: {
        name: origProfile.name, bio: origProfile.bio ?? '', experience: origProfile.experience ?? '',
        specialties: origProfile.specialties ?? [], instagram: origProfile.instagram ?? null,
        facebook: origProfile.facebook ?? null, tiktok: origProfile.tiktok ?? null, website: origProfile.website ?? null,
        photoUrl: origProfile.photoUrl ?? null,
      },
    });
    ensure('Perfil original restaurado após os testes', restoreProfile.status === 200 && restoreProfile.data.profile.name === origProfile.name, fmtError(restoreProfile));
    const promoOffPage = await rafael.request('PUT', promoUrl, { body: { enabled: false } });
    ensure('Promoção desativada após os testes de página', promoOffPage.status === 200, fmtError(promoOffPage));

    // =======================================================================
    section('7. Permissões individuais: administrador libera/bloqueia cada função');
    // =======================================================================
    const invalidPerm = await admin.request('PATCH', `/api/admin/barbers/${state.rafaelId}/permissions`, { body: { editServices: true } });
    check('Payload de permissões incompleto é rejeitado', invalidPerm.status === 422, fmtError(invalidPerm));

    const allOff = await setPerms({});
    ensure('Administrador bloqueia todas as permissões do profissional', allOff.status === 200 && Object.values(allOff.data.permissions).every((v) => v === false), fmtError(allOff));
    const svcState = await rafael.request('GET', '/api/barber/services');
    ensure('Profissional consulta a própria lista mesmo sem permissões', svcState.status === 200, fmtError(svcState));
    const itemA0 = (svcState.data.services ?? []).find((s) => s.serviceId === svcA.serviceId);
    ensure('Serviço de QA presente na lista do profissional', Boolean(itemA0), 'serviço não encontrado');
    let curDesc = itemA0.description;
    let curPrice = itemA0.priceCents;
    const bodyA = (overrides = {}) => ({
      name: svcA1.name, description: curDesc, category: svcA1.category, imageUrl: null,
      priceCents: curPrice, durationMin: 45, visible: true, active: true, ...overrides,
    });
    const denyDesc = await rafael.request('PATCH', `/api/barber/services/${svcA.serviceId}`, { body: bodyA({ description: 'QA Barbeiro sem permissão' }) });
    check('Sem "Editar serviços": edição de descrição retorna 403 PERMISSION_DENIED', denyDesc.status === 403 && denyDesc.error?.code === 'PERMISSION_DENIED', fmtError(denyDesc));
    const denyPrice = await rafael.request('PATCH', `/api/barber/services/${svcA.serviceId}`, { body: bodyA({ priceCents: 5100 }) });
    check('Sem "Alterar preços": alteração de preço retorna 403', denyPrice.status === 403 && denyPrice.error?.code === 'PERMISSION_DENIED', fmtError(denyPrice));
    const denyPromo = await rafael.request('PUT', promoUrl, { body: { enabled: true, type: 'percent', value: 10 } });
    check('Sem "Criar descontos": promoção retorna 403', denyPromo.status === 403 && denyPromo.error?.code === 'PERMISSION_DENIED', fmtError(denyPromo));
    const denyCreate = await rafael.request('POST', '/api/barber/services', {
      body: { name: 'Serviço QA Barbeiro Negado', description: '', category: 'QA', priceCents: 1000, durationMin: 30, imageUrl: null },
    });
    check('Sem "Editar serviços": criação de serviço retorna 403', denyCreate.status === 403 && denyCreate.error?.code === 'PERMISSION_DENIED', fmtError(denyCreate));
    const denyAdd = await rafael.request('POST', '/api/barber/services/add-existing', { body: { serviceId: svcA.serviceId } });
    check('Sem "Editar serviços": adicionar serviço do catálogo retorna 403', denyAdd.status === 403 && denyAdd.error?.code === 'PERMISSION_DENIED', fmtError(denyAdd));
    const denyDelete = await rafael.request('DELETE', `/api/barber/services/${svcB.serviceId}`);
    check('Sem "Editar serviços": exclusão de serviço retorna 403', denyDelete.status === 403 && denyDelete.error?.code === 'PERMISSION_DENIED', fmtError(denyDelete));
    const denyGalAdd = await rafael.request('POST', '/api/barber/gallery', { body: { imageUrl: '/images/qa-negada.jpg', description: 'QA Barbeiro Negada' } });
    check('Sem "Adicionar fotografias": envio à galeria retorna 403', denyGalAdd.status === 403 && denyGalAdd.error?.code === 'PERMISSION_DENIED', fmtError(denyGalAdd));
    const denyGalPatch = await rafael.request('PATCH', `/api/barber/gallery/${caioGalleryId ?? '00000000-0000-4000-8000-000000000000'}`, { body: { description: 'QA negada' } });
    check('Sem "Gerenciar galeria": edição de fotografia retorna 403', denyGalPatch.status === 403 && denyGalPatch.error?.code === 'PERMISSION_DENIED', fmtError(denyGalPatch));
    const denyProfile = await rafael.request('PATCH', '/api/barber/profile', { body: { bio: 'QA Barbeiro bio negada' } });
    check('Sem "Editar perfil público": edição do perfil retorna 403', denyProfile.status === 403 && denyProfile.error?.code === 'PERMISSION_DENIED', fmtError(denyProfile));
    const denySchedule = await rafael.request('POST', '/api/barber/schedule-requests', { body: { schedule: origSchedule, reason: 'QA Barbeiro sem permissão' } });
    check('Sem "Gerenciar disponibilidade": solicitação de jornada retorna 403', denySchedule.status === 403 && denySchedule.error?.code === 'PERMISSION_DENIED', fmtError(denySchedule));
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
    const denyUpload = await rafael.uploadPng(png, 'qa-negada.png');
    check('Sem permissões de foto: upload de imagem retorna 403', denyUpload.status === 403 && denyUpload.error?.code === 'PERMISSION_DENIED', fmtError(denyUpload));

    ensure('Administrador libera somente "Editar serviços"', (await setPerms({ editServices: true })).status === 200);
    const allowDesc = await rafael.request('PATCH', `/api/barber/services/${svcA.serviceId}`, { body: bodyA({ description: 'QA Barbeiro descrição com permissão' }) });
    check('Com "Editar serviços": descrição pode ser editada', allowDesc.status === 200 && allowDesc.data.service.description === 'QA Barbeiro descrição com permissão', fmtError(allowDesc));
    curDesc = 'QA Barbeiro descrição com permissão';
    const stillDenyPrice = await rafael.request('PATCH', `/api/barber/services/${svcA.serviceId}`, { body: bodyA({ priceCents: 5100 }) });
    check('Com apenas "Editar serviços": preço continua bloqueado (403)', stillDenyPrice.status === 403 && stillDenyPrice.error?.code === 'PERMISSION_DENIED', fmtError(stillDenyPrice));
    const stillDenyPromo = await rafael.request('PUT', promoUrl, { body: { enabled: true, type: 'percent', value: 10 } });
    check('Com apenas "Editar serviços": desconto continua bloqueado (403)', stillDenyPromo.status === 403, fmtError(stillDenyPromo));
    const allowCreateZero = await rafael.request('POST', '/api/barber/services', {
      body: { name: svcCName, description: '', category: 'QA', priceCents: 0, durationMin: 20, imageUrl: null },
    });
    ensure('Com "Editar serviços": criar serviço sem preço próprio é permitido', allowCreateZero.status === 201 && Boolean(allowCreateZero.data?.service?.serviceId), fmtError(allowCreateZero));
    const svcC = allowCreateZero.data.service;
    state.cleanupIds.services.push(svcC.serviceId);
    const delC = await rafael.request('DELETE', `/api/barber/services/${svcC.serviceId}`);
    check('Excluir serviço próprio sem agendamentos remove também do catálogo', delC.status === 200 && delC.data?.deleted === true, fmtError(delC));
    if (direct) {
      const gone = await dbOne('select id from services where id = $1', [svcC.serviceId]);
      check('Serviço criado pelo profissional foi removido do catálogo', !gone);
    }
    const stillDenyGallery = await rafael.request('POST', '/api/barber/gallery', { body: { imageUrl: '/images/qa-negada2.jpg', description: 'QA Barbeiro Negada 2' } });
    check('Com apenas "Editar serviços": galeria continua bloqueada (403)', stillDenyGallery.status === 403, fmtError(stillDenyGallery));

    ensure('Administrador libera somente "Alterar preços"', (await setPerms({ editPrices: true })).status === 200);
    const allowPrice = await rafael.request('PATCH', `/api/barber/services/${svcA.serviceId}`, { body: bodyA({ priceCents: 5100 }) });
    check('Com "Alterar preços": preço pode ser alterado', allowPrice.status === 200 && allowPrice.data.service.priceCents === 5100, fmtError(allowPrice));
    curPrice = 5100;
    const stillDenyDesc = await rafael.request('PATCH', `/api/barber/services/${svcA.serviceId}`, { body: bodyA({ description: 'QA Barbeiro sem editar serviços' }) });
    check('Com apenas "Alterar preços": descrição continua bloqueada (403)', stillDenyDesc.status === 403, fmtError(stillDenyDesc));

    ensure('Administrador libera somente "Criar descontos"', (await setPerms({ createDiscounts: true })).status === 200);
    const allowPromo = await rafael.request('PUT', promoUrl, { body: { enabled: true, type: 'percent', value: 10 } });
    check('Com "Criar descontos": promoção pode ser criada (R$ 51,00 → R$ 45,90)',
      allowPromo.status === 200 && allowPromo.data.service.effectivePriceCents === 4590, fmtError(allowPromo));
    const promoOff = await rafael.request('PUT', promoUrl, { body: { enabled: false } });
    check('Com "Criar descontos": promoção pode ser desativada e o preço volta ao original',
      promoOff.status === 200 && promoOff.data.service.promo.enabled === false && promoOff.data.service.effectivePriceCents === 5100, fmtError(promoOff));
    ensure('Administrador libera "Alterar preços" para restaurar o preço base', (await setPerms({ editPrices: true })).status === 200);
    const backPrice = await rafael.request('PATCH', `/api/barber/services/${svcA.serviceId}`, { body: bodyA({ priceCents: 5000 }) });
    ensure('Preço base restaurado em R$ 50,00', backPrice.status === 200 && backPrice.data.service.priceCents === 5000, fmtError(backPrice));
    curPrice = 5000;

    ensure('Administrador libera somente "Editar perfil público"', (await setPerms({ editPublicProfile: true })).status === 200);
    const allowBio = await rafael.request('PATCH', '/api/barber/profile', { body: { bio: 'QA Barbeiro Bio com permissão de perfil' } });
    check('Com "Editar perfil público": bio editável', allowBio.status === 200 && allowBio.data.profile.bio === 'QA Barbeiro Bio com permissão de perfil', fmtError(allowBio));
    const denyGalAdd2 = await rafael.request('POST', '/api/barber/gallery', { body: { imageUrl: '/images/qa-negada3.jpg', description: 'QA Barbeiro Negada 3' } });
    check('Com apenas "Editar perfil público": galeria continua bloqueada (403)', denyGalAdd2.status === 403, fmtError(denyGalAdd2));
    const denyGalProfilePhoto = await rafael.request('PATCH', `/api/barber/gallery/${caioGalleryId ?? '00000000-0000-4000-8000-000000000000'}`, { body: { isProfilePhoto: true } });
    check('Com apenas "Editar perfil público": sem "Gerenciar galeria" a foto principal não muda pela galeria (403)', denyGalProfilePhoto.status === 403, fmtError(denyGalProfilePhoto));

    ensure('Administrador libera somente "Adicionar fotografias"', (await setPerms({ addPhotos: true })).status === 200);
    const g3Res = await rafael.request('POST', '/api/barber/gallery', { body: { imageUrl: '/images/qa-barbeiro-3.jpg', description: 'QA Barbeiro Foto 3', category: 'QA' } });
    ensure('Com "Adicionar fotografias": envio à galeria permitido', g3Res.status === 201 && Boolean(g3Res.data?.item?.id), fmtError(g3Res));
    const g3 = g3Res.data.item;
    state.cleanupIds.gallery.push(g3.id);
    const denyG3Patch = await rafael.request('PATCH', `/api/barber/gallery/${g3.id}`, { body: { description: 'QA Barbeiro Foto 3 editada' } });
    check('Com apenas "Adicionar fotografias": editar fotografia é bloqueado (403)', denyG3Patch.status === 403, fmtError(denyG3Patch));
    const denyG3Delete = await rafael.request('DELETE', `/api/barber/gallery/${g3.id}`);
    check('Com apenas "Adicionar fotografias": excluir fotografia é bloqueado (403)', denyG3Delete.status === 403, fmtError(denyG3Delete));
    const denyProfileNoPerm = await rafael.request('PATCH', '/api/barber/profile', { body: { bio: 'QA Barbeiro bio sem perfil' } });
    check('Com apenas "Adicionar fotografias": bio continua bloqueada (403)', denyProfileNoPerm.status === 403, fmtError(denyProfileNoPerm));

    ensure('Administrador libera somente "Gerenciar galeria"', (await setPerms({ manageGallery: true })).status === 200);
    const allowG3Patch = await rafael.request('PATCH', `/api/barber/gallery/${g3.id}`, { body: { description: 'QA Barbeiro Foto 3 editada', isProfilePhoto: true } });
    check('Com "Gerenciar galeria": fotografia editada e definida como principal', allowG3Patch.status === 200 && allowG3Patch.data.item.description === 'QA Barbeiro Foto 3 editada' && allowG3Patch.data.item.isProfilePhoto === true, fmtError(allowG3Patch));
    const denyProfileGalleryOnly = await rafael.request('PATCH', '/api/barber/profile', { body: { bio: 'QA Barbeiro bio bloqueada' } });
    check('Com apenas "Gerenciar galeria": bio continua bloqueada (403)', denyProfileGalleryOnly.status === 403, fmtError(denyProfileGalleryOnly));
    const allowG3Delete = await rafael.request('DELETE', `/api/barber/gallery/${g3.id}`);
    check('Com "Gerenciar galeria": fotografia excluída', allowG3Delete.status === 200 && allowG3Delete.data.deleted === true, fmtError(allowG3Delete));
    const profAfterG3 = await rafael.request('GET', '/api/barber/profile');
    check('Foto do perfil limpa ao excluir a foto principal', profAfterG3.data?.profile?.photoUrl === null, `photoUrl=${profAfterG3.data?.profile?.photoUrl}`);

    ensure('Administrador libera somente "Gerenciar disponibilidade"', (await setPerms({ manageAvailability: true })).status === 200);
    const allowReq = await rafael.request('POST', '/api/barber/schedule-requests', { body: { schedule: origSchedule, reason: 'QA Barbeiro solicitação com permissão' } });
    ensure('Com "Gerenciar disponibilidade": solicitação de jornada criada', allowReq.status === 201 && Boolean(allowReq.data?.request?.id), fmtError(allowReq));
    state.cleanupIds.requests.push(allowReq.data.request.id);
    const cancelReq = await rafael.request('PATCH', `/api/barber/schedule-requests/${allowReq.data.request.id}`, { body: {} });
    check('Profissional cancela a própria solicitação pendente', cancelReq.status === 200 && cancelReq.data.request.status === 'cancelled', fmtError(cancelReq));
    const denySvcAvailOnly = await rafael.request('PATCH', `/api/barber/services/${svcA.serviceId}`, { body: bodyA({ description: 'QA Barbeiro bloqueada' }) });
    check('Com apenas "Gerenciar disponibilidade": edição de serviço bloqueada (403)', denySvcAvailOnly.status === 403, fmtError(denySvcAvailOnly));

    const allBack = await setPerms(ALL_PERMS);
    ensure('Administrador libera todas as permissões novamente', allBack.status === 200 && Object.values(allBack.data.permissions).every((v) => v === true), fmtError(allBack));
    const permHistory = await rafael.request('GET', '/api/barber/history?category=permissions');
    check('Alterações de permissões registradas no histórico',
      permHistory.status === 200 && (permHistory.data?.items ?? []).some((i) => i.category === 'permissions' && i.actorRole === 'admin'), fmtError(permHistory));

    const uploadOk = await rafael.uploadPng(png, 'qa-barbeiro.png');
    check('Upload de imagem pelo profissional funciona com permissão', uploadOk.status === 201 && typeof uploadOk.data?.url === 'string' && uploadOk.data.url.includes('/uploads/barbeiros/'), fmtError(uploadOk));
    if (uploadOk.status === 201 && uploadOk.data?.url) {
      state.cleanupIds.uploads.push(uploadOk.data.url);
      const g4Res = await rafael.request('POST', '/api/barber/gallery', {
        body: { imageUrl: uploadOk.data.url, description: 'QA Barbeiro Foto enviada', category: 'QA' },
      });
      check('Fotografia enviada pelo profissional pode ser usada na galeria', g4Res.status === 201, fmtError(g4Res));
      if (g4Res.status === 201) {
        state.cleanupIds.gallery.push(g4Res.data.item.id);
        await rafael.request('DELETE', `/api/barber/gallery/${g4Res.data.item.id}`);
      }
    }
    const restoredProfileFinal = await rafael.request('PATCH', '/api/barber/profile', {
      body: { bio: origProfile.bio ?? '', photoUrl: origProfile.photoUrl ?? null },
    });
    ensure('Bio e foto originais restauradas', restoredProfileFinal.status === 200 && restoredProfileFinal.data.profile.bio === (origProfile.bio ?? ''), fmtError(restoredProfileFinal));

    // =======================================================================
    section('8. Disponibilidade e jornada: conflitos, solicitações, aprovação e recusa');
    // =======================================================================
    const allOffSchedule = Array.from({ length: 7 }, (_, weekday) => ({ weekday, isDayOff: true, startTime: null, endTime: null }));
    const conflictReq = await rafael.request('POST', '/api/barber/schedule-requests', { body: { schedule: allOffSchedule, reason: 'QA Barbeiro folga total' } });
    const conflicts = conflictReq.error?.details?.conflicts ?? [];
    check('Jornada que conflita com agendamentos futuros é recusada (409 SCHEDULE_CONFLICT)',
      conflictReq.status === 409 && conflictReq.error?.code === 'SCHEDULE_CONFLICT' && conflicts.length >= 1, fmtError(conflictReq));
    check('Conflito retornado inclui o agendamento de QA criado', conflicts.some((c) => c.code === booking.code), JSON.stringify(conflicts.map((c) => c.code)));

    const sameReq = await rafael.request('POST', '/api/barber/schedule-requests', { body: { schedule: origSchedule, reason: 'QA Barbeiro mesma jornada' } });
    ensure('Solicitação sem conflito é criada como pendente', sameReq.status === 201 && sameReq.data?.request?.status === 'pending', fmtError(sameReq));
    const reqSameId = sameReq.data.request.id;
    state.cleanupIds.requests.push(reqSameId);
    const listReq = await rafael.request('GET', '/api/barber/schedule-requests');
    check('Profissional lista as próprias solicitações', listReq.status === 200 && (listReq.data?.requests ?? []).some((r) => r.id === reqSameId), fmtError(listReq));
    const caioCancel = await caio.request('PATCH', `/api/barber/schedule-requests/${reqSameId}`, { body: {} });
    check('Outro profissional não cancela solicitação alheia (404)', caioCancel.status === 404, fmtError(caioCancel));
    const cancelSame = await rafael.request('PATCH', `/api/barber/schedule-requests/${reqSameId}`, { body: {} });
    check('Solicitação pendente pode ser cancelada pelo próprio profissional', cancelSame.status === 200 && cancelSame.data.request.status === 'cancelled', fmtError(cancelSame));
    const cancelAgain = await rafael.request('PATCH', `/api/barber/schedule-requests/${reqSameId}`, { body: {} });
    check('Solicitação já analisada não pode ser cancelada novamente (409 ALREADY_REVIEWED)', cancelAgain.status === 409 && cancelAgain.error?.code === 'ALREADY_REVIEWED', fmtError(cancelAgain));

    const rejectReq = await rafael.request('POST', '/api/barber/schedule-requests', { body: { schedule: origSchedule, reason: 'QA Barbeiro para recusa' } });
    ensure('Nova solicitação pendente criada para recusa', rejectReq.status === 201, fmtError(rejectReq));
    const reqRejectId = rejectReq.data.request.id;
    state.cleanupIds.requests.push(reqRejectId);
    const adminListReq = await admin.request('GET', '/api/admin/schedule-requests?status=pending');
    check('Administrador lista solicitações pendentes com contadores',
      adminListReq.status === 200 && (adminListReq.data?.items ?? []).some((r) => r.id === reqRejectId && r.barberName === origProfile.name) && adminListReq.data?.counts?.pending >= 1,
      fmtError(adminListReq));
    const rejectNoNote = await admin.request('PATCH', `/api/admin/schedule-requests/${reqRejectId}`, { body: { action: 'reject' } });
    check('Recusa sem motivo é rejeitada', rejectNoNote.status === 422 && Boolean(rejectNoNote.error?.details?.fieldErrors?.note), fmtError(rejectNoNote));
    const rejectOk = await admin.request('PATCH', `/api/admin/schedule-requests/${reqRejectId}`, { body: { action: 'reject', note: 'QA Barbeiro recusado pelo administrador' } });
    check('Administrador recusa a solicitação com motivo', rejectOk.status === 200 && rejectOk.data.request.status === 'rejected' && rejectOk.data.request.reviewNote === 'QA Barbeiro recusado pelo administrador', fmtError(rejectOk));
    const rejectAgain = await admin.request('PATCH', `/api/admin/schedule-requests/${reqRejectId}`, { body: { action: 'approve' } });
    check('Solicitação já analisada não pode ser aprovada novamente (409 ALREADY_REVIEWED)', rejectAgain.status === 409 && rejectAgain.error?.code === 'ALREADY_REVIEWED', fmtError(rejectAgain));

    const approveReq = await rafael.request('POST', '/api/barber/schedule-requests', { body: { schedule: origSchedule, reason: 'QA Barbeiro para aprovação' } });
    ensure('Nova solicitação pendente criada para aprovação', approveReq.status === 201, fmtError(approveReq));
    const reqApproveId = approveReq.data.request.id;
    state.cleanupIds.requests.push(reqApproveId);
    const approveOk = await admin.request('PATCH', `/api/admin/schedule-requests/${reqApproveId}`, { body: { action: 'approve', note: 'QA aprovado' } });
    check('Administrador aprova a solicitação sem conflitos', approveOk.status === 200 && approveOk.data.request.status === 'approved' && Boolean(approveOk.data.request.reviewedAt), fmtError(approveOk));
    const adminListAfter = await admin.request('GET', '/api/admin/barbers');
    const rafaelAfterApprove = adminListAfter.data.items.find((b) => b.id === state.rafaelId);
    check('Agenda do profissional permanece coerente após aprovação',
      origSchedule.every((d) => {
        const cur = (rafaelAfterApprove.schedule ?? []).find((x) => x.weekday === d.weekday);
        return cur && Boolean(cur.isDayOff) === Boolean(d.isDayOff) && (cur.startTime ?? null) === (d.startTime ?? null) && (cur.endTime ?? null) === (d.endTime ?? null);
      }),
      JSON.stringify(rafaelAfterApprove.schedule));

    if (direct) {
      const inserted = await dbOne(
        "insert into schedule_change_requests (barber_id, changes, reason) values ($1, $2::jsonb, 'QA Barbeiro conflito direto') returning id",
        [state.rafaelId, JSON.stringify(allOffSchedule)],
      );
      state.cleanupIds.requests.push(inserted.id);
      const adminApproveConflict = await admin.request('PATCH', `/api/admin/schedule-requests/${inserted.id}`, { body: { action: 'approve' } });
      const adminConflicts = adminApproveConflict.error?.details?.conflicts ?? [];
      check('Administrador não aprova jornada em conflito (409 SCHEDULE_CONFLICT com detalhes)',
        adminApproveConflict.status === 409 && adminApproveConflict.error?.code === 'SCHEDULE_CONFLICT' && adminConflicts.length >= 1 && adminConflicts.some((c) => c.code === booking.code),
        fmtError(adminApproveConflict));
      const rejectDirect = await admin.request('PATCH', `/api/admin/schedule-requests/${inserted.id}`, { body: { action: 'reject', note: 'QA Barbeiro conflito recusado' } });
      check('Solicitação conflitante pode ser recusada pelo administrador', rejectDirect.status === 200 && rejectDirect.data.request.status === 'rejected', fmtError(rejectDirect));
    }

    // =======================================================================
    section('9. Histórico de alterações: preço, desconto, descrição, imagem, responsável');
    // =======================================================================
    const histPrice = await rafael.request('GET', '/api/barber/history?category=price');
    const firstPrice = (histPrice.data?.items ?? []).find((i) => i.field === 'priceCents' && i.serviceId === svcA.serviceId && Number(i.oldValue) === 5000 && Number(i.newValue) === 4500);
    check('Histórico registra alteração de preço com valor anterior e novo',
      histPrice.status === 200 && Boolean(firstPrice)
        && firstPrice.actorRole === 'barber' && firstPrice.actorEmail === 'rafael@vertice.demo'
        && typeof firstPrice.actorName === 'string' && firstPrice.actorName.length > 0 && Boolean(firstPrice.createdAt),
      JSON.stringify(firstPrice ?? {}));
    check('Histórico de preço é filtrado por categoria', (histPrice.data?.items ?? []).every((i) => i.category === 'price'));

    const histDiscount = await rafael.request('GET', '/api/barber/history?category=discount');
    const discItem = (histDiscount.data?.items ?? []).find((i) => i.serviceId === svcA.serviceId && i.oldValue?.enabled === false && i.newValue?.enabled === true && i.newValue?.type === 'percent' && Number(i.newValue?.value) === 20 && Number(i.newValue?.effectivePriceCents) === 3600);
    check('Histórico registra desconto anterior e novo (valores estruturados)',
      histDiscount.status === 200 && Boolean(discItem) && discItem.newValue?.type === 'percent' && Number(discItem.newValue?.value) === 20 && Number(discItem.oldValue?.effectivePriceCents) === 4500 && Boolean(discItem.description),
      fmtError(histDiscount));

    const histService = await rafael.request('GET', '/api/barber/history?category=service');
    check('Histórico registra alterações de descrição e de nome do serviço',
      histService.status === 200 && (histService.data?.items ?? []).some((i) => i.field === 'description' && i.serviceId === svcA.serviceId)
        && (histService.data?.items ?? []).some((i) => i.field === 'name' && i.serviceId === svcA.serviceId), fmtError(histService));

    const histGallery = await rafael.request('GET', '/api/barber/history?category=gallery');
    check('Histórico registra adição, edição e exclusão de fotografias',
      histGallery.status === 200 && (histGallery.data?.items ?? []).some((i) => i.action === 'gallery.added')
        && (histGallery.data?.items ?? []).some((i) => i.action === 'gallery.profile_photo')
        && (histGallery.data?.items ?? []).some((i) => i.action === 'gallery.deleted'), fmtError(histGallery));

    const histProfile = await rafael.request('GET', '/api/barber/history?category=profile');
    check('Histórico registra alterações do perfil (bio, nome, experiência, redes)',
      histProfile.status === 200 && (histProfile.data?.items ?? []).some((i) => i.field === 'bio')
        && (histProfile.data?.items ?? []).some((i) => i.field === 'name')
        && (histProfile.data?.items ?? []).some((i) => i.field === 'experience')
        && (histProfile.data?.items ?? []).some((i) => i.field === 'website'), fmtError(histProfile));

    const histSchedule = await rafael.request('GET', '/api/barber/history?category=schedule');
    check('Histórico registra solicitações, aprovação e recusa de jornada',
      histSchedule.status === 200 && (histSchedule.data?.items ?? []).some((i) => i.action === 'schedule.requested')
        && (histSchedule.data?.items ?? []).some((i) => i.action === 'schedule.approved' && i.actorRole === 'admin')
        && (histSchedule.data?.items ?? []).some((i) => i.action === 'schedule.rejected' && i.actorRole === 'admin'), fmtError(histSchedule));

    const adminHist = await admin.request('GET', `/api/admin/barbers/${state.rafaelId}/history?category=price`);
    check('Administrador consulta o histórico do profissional por categoria',
      adminHist.status === 200 && adminHist.data?.barber?.id === state.rafaelId && (adminHist.data?.items ?? []).length >= 1
        && adminHist.data.items.every((i) => i.category === 'price'), fmtError(adminHist));
    const adminHistAll = await admin.request('GET', `/api/admin/barbers/${state.rafaelId}/history`);
    check('Administrador consulta o histórico completo do profissional',
      adminHistAll.status === 200 && (adminHistAll.data?.items ?? []).some((i) => i.category === 'gallery') && (adminHistAll.data?.items ?? []).some((i) => i.category === 'permissions'), fmtError(adminHistAll));
    const adminHistMissing = await admin.request('GET', '/api/admin/barbers/00000000-0000-4000-8000-000000000000/history');
    check('Histórico de profissional inexistente retorna 404', adminHistMissing.status === 404, fmtError(adminHistMissing));

    // =======================================================================
    section('10. Páginas: área do profissional, administração e site público');
    // =======================================================================
    for (const route of ['/barber/servicos', '/barber/promocoes', '/barber/galeria', '/barber/perfil', '/barber/disponibilidade', '/barber/historico']) {
      const res = await rafael.page(route);
      check(`Página ${route} renderiza para o profissional autenticado`, res.status === 200, `HTTP ${res.status} location=${res.location}`);
    }
    for (const route of ['/admin/barbeiros', '/admin/servicos', '/admin/solicitacoes']) {
      const res = await admin.page(route);
      check(`Página ${route} renderiza para o administrador`, res.status === 200, `HTTP ${res.status} location=${res.location}`);
    }
    const adminPageByBarber = await rafael.page('/admin/barbeiros');
    check('Profissional não acessa página administrativa', adminPageByBarber.status !== 200 && (adminPageByBarber.status >= 300 && adminPageByBarber.status < 500), `HTTP ${adminPageByBarber.status}`);
    const agendarPage = await anon.page(`/agendar?servico=${svcA.serviceId}&barbeiro=rafael-moreira`);
    check('Página /agendar renderiza para o serviço do profissional', agendarPage.status === 200, `HTTP ${agendarPage.status}`);
    const servicosPage = await anon.page('/servicos');
    check('Página /servicos renderiza', servicosPage.status === 200, `HTTP ${servicosPage.status}`);

    // =======================================================================
    // Resultado
    // =======================================================================
    console.log(`\n==============================================================`);
    console.log(`Módulo do barbeiro: ${passed} verificações aprovadas, ${failures.length} falha(s).`);
    if (failures.length) {
      console.log('\nFalhas:');
      for (const failure of failures) console.log(` - ${failure}`);
      process.exitCode = 1;
    }
  } catch (error) {
    console.error('\nERRO NO TESTE:', error?.stack || error);
    process.exitCode = 1;
  } finally {
    await runCleanup(state);
    if (direct) await direct.end().catch(() => {});
  }
}

main();
