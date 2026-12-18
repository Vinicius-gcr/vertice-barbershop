import pg from 'pg';
import bcrypt from 'bcryptjs';
import { formatInTimeZone, fromZonedTime } from 'date-fns-tz';
import { addDays, subDays, parseISO } from 'date-fns';

'use strict';
// (marcador para --force truncar também as tabelas da expansão)
try { process.loadEnvFile('.env.local'); } catch { /* ok */ }

const connectionString = process.env.DIRECT_DATABASE_URL || process.env.DATABASE_URL;
if (!connectionString) {
  console.error('DIRECT_DATABASE_URL não configurada.');
  process.exit(1);
}

const TZ = 'America/Sao_Paulo';
const DEMO_PASSWORD = 'Vertice@2026';
const client = new pg.Client({ connectionString });
await client.connect();

function seededRandom(seed) {
  let a = seed;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rng = seededRandom(20261217);
const pick = (arr) => arr[Math.floor(rng() * arr.length)];
const chance = (p) => rng() < p;
const digits = (value) => value.replace(/\D/g, '');
const zoned = (dateStr, time) => fromZonedTime(`${dateStr} ${time}:00`, TZ);
const isoDate = (date) => formatInTimeZone(date, TZ, 'yyyy-MM-dd');

try {
  const existing = await client.query('select count(*)::int as total from users');
  if (existing.rows[0].total > 0 && !process.argv.includes('--force')) {
    console.log('Seed ignorado: o banco já possui usuários. Use "npm run db:reset" para recriar o ambiente.');
    process.exit(0);
  }

  await client.query('begin');
  if (process.argv.includes('--force')) {
    await client.query('truncate table audit_logs, review_reports, appointment_reviews, loyalty_transactions, reward_redemptions, rewards, availability_requests, schedule_change_requests, barber_change_history, barber_gallery, barber_permissions, password_reset_tokens, payments, appointments, schedule_blocks, barber_schedules, business_hours, barber_services, gallery_items, reviews, sessions, rate_limits, clients, barbers, services, users restart identity cascade');
  }

  const estRes = await client.query(
    `insert into establishments (slug, name, tagline) values ('vertice', 'Vértice Barbearia', 'Seu estilo, no ponto exato.')
     on conflict (slug) do update set slug = excluded.slug returning id`,
  );
  const establishmentId = estRes.rows[0].id;

  const passwordHash = bcrypt.hashSync(DEMO_PASSWORD, 12);
  const insertUser = async (name, email, phone, role) => {
    const res = await client.query(
      `insert into users (name, email, phone, password_hash, role) values ($1,$2,$3,$4,$5) returning id`,
      [name, email, digits(phone), passwordHash, role],
    );
    return res.rows[0].id;
  };

  const adminId = await insertUser('Helena Prado', 'admin@vertice.demo', '11987650000', 'admin');

  const barberDefs = [
    {
      name: 'Rafael Moreira', slug: 'rafael-moreira', email: 'rafael@vertice.demo', phone: '11987650011',
      photo_url: '/images/barber-rafael.jpg',
      bio: 'Rafael trabalha com tesoura e máquina há 14 anos. Faz corte social, clássico e barba desenhada, com linha natural e acabamento que segura até o próximo corte.',
      specialties: ['Cortes clássicos', 'Tesoura & navalha', 'Barba desenhada'],
      instagram: '@rafael.moreira.barber', facebook: 'rafael.moreira.barber', tiktok: null, website: null,
      experience: 'Formado em 2012 pela escola clássica de barbearia. Especialidade em cortes sociais, trabalho de tesoura e barba desenhada. São mais de 14 anos de cadeira e também forma novos profissionais.',
      sort_order: 1, commission: 45,
    },
    {
      name: 'Caio Bastos', slug: 'caio-bastos', email: 'caio@vertice.demo', phone: '11987650012',
      photo_url: '/images/barber-caio.jpg',
      bio: 'Caio é o cara do degradê e do desenho. Olha o formato do seu rosto antes de ligar a máquina, faz transição limpa e deixa o corte com caimento natural.',
      specialties: ['Degradê navalhado', 'Freestyle', 'Cortes afro'],
      instagram: '@caio.bastos.cortes', facebook: null, tiktok: '@caio.bastos.cortes', website: null,
      experience: 'Barbeiro há 9 anos, com foco em degradê navalhado, freestyle e cortes afro. Já disputou campeonatos regionais e dá workshops de máquina e navalha.',
      sort_order: 2, commission: 40,
    },
    {
      name: 'Marcos Vieira', slug: 'marcos-vieira', email: 'marcos@vertice.demo', phone: '11987650013',
      photo_url: '/images/barber-marcos.jpg',
      bio: 'São 22 anos de cadeira. Marcos cuida da barba e do corte clássico com calma, e gosta de entender a sua rotina antes de desenhar o contorno.',
      specialties: ['Barba completa', 'Toalha quente', 'Cortes sociais'],
      instagram: '@marcos.vieira.barbearia', facebook: 'marcos.vieira.barbearia', tiktok: null, website: null,
      experience: '22 anos de barbearia clássica, com especialização em barbas, toalha quente e navalha. É o mais antigo da casa e o mais procurado para corte social.',
      sort_order: 3, commission: 40,
    },
  ];

  const barbers = {};
  for (const b of barberDefs) {
    const userId = await insertUser(b.name, b.email, b.phone, 'barber');
    const res = await client.query(
      `insert into barbers (establishment_id, user_id, name, slug, bio, experience, photo_url, specialties, instagram, facebook, tiktok, website, sort_order, commission_percent, is_demo)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,true) returning id`,
      [establishmentId, userId, b.name, b.slug, b.bio, b.experience, b.photo_url, b.specialties, b.instagram, b.facebook, b.tiktok, b.website, b.sort_order, b.commission],
    );
    barbers[b.slug] = res.rows[0].id;
  }

  const serviceDefs = [
    ['Corte tradicional', 'corte-tradicional', 'Corte na tesoura e na máquina, com conversa sobre o estilo antes de começar. Inclui lavagem e finalização com produto de fixação leve.', 6500, 40, '/images/gallery-classic.jpg', 'Cabelo'],
    ['Degradê', 'degrade', 'Degradê na máquina, navalha e tesoura, de acordo com o formato do rosto e o volume do cabelo. Acabamento caprichado na nuca e nas laterais.', 7500, 45, '/images/gallery-fade.jpg', 'Cabelo'],
    ['Corte e barba', 'corte-e-barba', 'Corte e barba no mesmo atendimento: corte desenhado do seu jeito e barba com toalha quente, óleo e finalização. Tempo maior na cadeira, você sai pronto.', 12000, 75, '/images/gallery-combo.jpg', 'Combos'],
    ['Barba completa', 'barba-completa', 'Toalha quente, esfoliação leve, navalha, tesoura e hidratação. Contornos definidos, sem deixar a barba rígida.', 7000, 45, '/images/gallery-beard.jpg', 'Barba'],
    ['Pigmentação', 'pigmentacao', 'Corrige falhas e iguala o tom da barba ou do cabelo com pigmento próprio para uso masculino. Inclui teste de cor e dicas de manutenção.', 5500, 30, '/images/gallery-crop.jpg', 'Barba'],
    ['Sobrancelha', 'sobrancelha', 'Limpeza e alinhamento discretos, com navalha e pinça, corrigindo falhas sem mudar o formato natural da sobrancelha.', 3000, 15, '/images/gallery-grooming.jpg', 'Detalhes'],
    ['Acabamento', 'acabamento', 'Manutenção entre um corte e outro: pescoço, contorno, orelhas e linha da barba. Bom para quem quer estar apresentável a semana toda.', 3500, 20, '/images/gallery-classic.jpg', 'Detalhes'],
  ];
  const services = {};
  for (let i = 0; i < serviceDefs.length; i += 1) {
    const [name, slug, description, price, duration, image, category] = serviceDefs[i];
    const res = await client.query(
      `insert into services (establishment_id, name, slug, description, category, price_cents, duration_min, image_url, sort_order, is_demo)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,true) returning id, price_cents, duration_min`,
      [establishmentId, name, slug, description, category, price, duration, image, i + 1],
    );
    services[slug] = { id: res.rows[0].id, name, price: res.rows[0].price_cents, duration: res.rows[0].duration_min };
  }

  for (const barberId of Object.values(barbers)) {
    for (const service of Object.values(services)) {
      await client.query('insert into barber_services (barber_id, service_id) values ($1,$2)', [barberId, service.id]);
    }
  }

  // Promoções de demonstração definidas pelos próprios profissionais (is_demo no serviço base).
  const demoPromos = [
    ['rafael-moreira', 'corte-tradicional', 'percent', 20, null, null],
    ['rafael-moreira', 'corte-e-barba', 'price', 9900, null, null],
    ['caio-bastos', 'degrade', 'fixed', 1000, null, null],
    ['marcos-vieira', 'barba-completa', 'percent', 15, null, "now() + interval '30 days'"],
  ];
  for (const [slug, serviceSlug, type, value, startsExpr, endsExpr] of demoPromos) {
    await client.query(
      `update barber_services
          set promo_enabled = true, promo_type = $3, promo_value = $4,
              promo_starts_at = ${startsExpr ?? 'null'}, promo_ends_at = ${endsExpr ?? 'null'}, updated_at = now()
        where barber_id = $1 and service_id = $2`,
      [barbers[slug], services[serviceSlug].id, type, value],
    );
  }

  // Horários da casa: fechado domingo e segunda; ter–sex 09–20; sáb 08–18.
  const hours = [
    [0, true, null, null, null, null],
    [1, true, null, null, null, null],
    [2, false, '09:00', '20:00', null, null],
    [3, false, '09:00', '20:00', null, null],
    [4, false, '09:00', '20:00', null, null],
    [5, false, '09:00', '20:00', null, null],
    [6, false, '08:00', '18:00', null, null],
  ];
  for (const [weekday, closed, open, close, bStart, bEnd] of hours) {
    await client.query(
      `insert into business_hours (establishment_id, weekday, closed, open_time, close_time, break_start, break_end)
       values ($1,$2,$3,$4,$5,$6,$7)
       on conflict (establishment_id, weekday) do update set closed = excluded.closed, open_time = excluded.open_time,
         close_time = excluded.close_time, break_start = excluded.break_start, break_end = excluded.break_end`,
      [establishmentId, weekday, closed, open, close, bStart, bEnd],
    );
  }

  const scheduleDefs = {
    'rafael-moreira': {
      weekdays: { 2: ['09:00', '19:00', '13:00', '14:00'], 3: ['09:00', '19:00', '13:00', '14:00'], 4: ['09:00', '19:00', '13:00', '14:00'], 5: ['09:00', '19:00', '13:00', '14:00'], 6: ['08:00', '17:00', '12:30', '13:30'] },
    },
    'caio-bastos': {
      weekdays: { 2: ['10:00', '20:00', '13:30', '14:30'], 3: ['10:00', '20:00', '13:30', '14:30'], 4: ['10:00', '20:00', '13:30', '14:30'], 5: ['10:00', '20:00', '13:30', '14:30'], 6: ['08:30', '18:00', '13:00', '14:00'] },
    },
    'marcos-vieira': {
      weekdays: { 2: ['09:00', '18:00', '12:30', '13:30'], 3: ['09:00', '18:00', '12:30', '13:30'], 4: ['09:00', '18:00', '12:30', '13:30'], 5: ['09:00', '18:00', '12:30', '13:30'], 6: ['08:00', '14:00', null, null] },
    },
  };
  for (const [slug, def] of Object.entries(scheduleDefs)) {
    const barberId = barbers[slug];
    for (let wd = 0; wd <= 6; wd += 1) {
      const s = def.weekdays[wd];
      await client.query(
        `insert into barber_schedules (barber_id, weekday, is_day_off, start_time, end_time, break_start, break_end)
         values ($1,$2,$3,$4,$5,$6,$7)`,
        s ? [barberId, wd, false, s[0], s[1], s[2], s[3]] : [barberId, wd, true, null, null, null, null],
      );
    }
  }

  const clientUserRes = await client.query(
    `insert into users (name, email, phone, password_hash, role) values ($1,$2,$3,$4,'client') returning id`,
    ['Lucas Andrade', 'cliente@vertice.demo', '11987650020', passwordHash],
  );
  const clientUserId = clientUserRes.rows[0].id;

  const clientDefs = [
    ['Lucas Andrade', 'cliente@vertice.demo', '11987650020'],
    ['Bruno Carvalho', 'bruno.carvalho@cliente.vertice.demo', '11987650021'],
    ['Diego Santana', 'diego.santana@cliente.vertice.demo', '11987650022'],
    ['Felipe Azevedo', 'felipe.azevedo@cliente.vertice.demo', '11987650023'],
    ['Gustavo Lima', 'gustavo.lima@cliente.vertice.demo', '11987650024'],
    ['Henrique Moraes', 'henrique.moraes@cliente.vertice.demo', '11987650025'],
    ['Igor Nascimento', 'igor.nascimento@cliente.vertice.demo', '11987650026'],
    ['João Pedro Alves', 'joao.alves@cliente.vertice.demo', '11987650027'],
    ['Leandro Pires', 'leandro.pires@cliente.vertice.demo', '11987650028'],
    ['Marcelo Tavares', 'marcelo.tavares@cliente.vertice.demo', '11987650029'],
  ];
  const clients = [];
  for (let i = 0; i < clientDefs.length; i += 1) {
    const [name, email, phone] = clientDefs[i];
    const res = await client.query(
      `insert into clients (user_id, name, email, phone, notes, is_demo) values ($1,$2,$3,$4,$5,true) returning id, name, email, phone`,
      [i === 0 ? clientUserId : null, name, email, digits(phone), i === 2 ? 'Prefere horários no fim da tarde. Não usar produtos com fragrância forte.' : null],
    );
    clients.push(res.rows[0]);
  }

  await client.query(
    `update establishments set
      name = 'Vértice Barbearia', tagline = 'Corte e barba com hora marcada.',
      description = $1, cover_url = '/images/hero.jpg',
      color_primary = '#c47a4a', color_secondary = '#dda27b', color_deep = '#96552f',
      address_street = 'Rua Augusta', address_number = '1520', address_complement = 'Loja 4',
      address_neighborhood = 'Consolação', address_city = 'São Paulo', address_state = 'SP', address_postal_code = '01304-001',
      phone = '1132567890', whatsapp = '5511998765432', email = 'ola@verticebarbearia.com.br',
      instagram = 'https://instagram.com/verticebarbearia', facebook = 'https://facebook.com/verticebarbearia', tiktok = '',
      public_page_enabled = true, updated_at = now()
     where id = $2`,
    [
      'A Vértice é uma barbearia de bairro com agenda enxuta. Trabalhamos com hora marcada: você chega, senta e é atendido sem espera.\n\nDo corte social ao degradê, o combinado é sempre feito antes de começar. A gente pergunta o que você usa no dia a dia, olha o formato do seu rosto e faz do jeito que você pediu.',
      establishmentId,
    ],
  );

  await client.query(
    `update settings set
      timezone = 'America/Sao_Paulo', cancellation_hours = 4, reschedule_hours = 4, min_lead_minutes = 60,
      slot_interval_min = 30, max_advance_days = 60, auto_confirm = true, demo_mode = true,
      loyalty_enabled = true, loyalty_points_per_real = 1, loyalty_expiry_days = 365,
      tier_silver_min_cents = 100000, tier_gold_min_cents = 300000,
      tier_bronze_benefits = 'Pontos em todo atendimento pago e acesso às recompensas do clube.',
      tier_silver_benefits = 'Prioridade em horários especiais e recompensas da categoria Prata.',
      tier_gold_benefits = 'Atendimento prioritário na agenda e recompensas da categoria Ouro.',
      default_commission_percent = 40
     where id = 1`,
  );

  const reviews = [
    ['Bruno Carvalho', 5, 'Cheguei sem saber direito o que pedia e saí com o melhor corte que já tive. O Rafael entendeu meu cabelo antes de encostar a tesoura.', 'corte-tradicional'],
    ['Diego Santana', 5, 'Agendei pelo site em menos de um minuto e fui atendido na hora marcada. O degradê ficou muito bom, sem aquela pressa de sempre.', 'degrade'],
    ['Henrique Moraes', 5, 'A barba voltou a ter desenho. Gosto do cuidado com toalha quente e do fato de explicarem cada etapa.', 'barba-completa'],
    ['Felipe Azevedo', 5, 'Ambiente tranquilo, conversa boa e um café que vale a visita. Virei cliente fixo depois da segunda vez.', 'corte-e-barba'],
    ['Marcelo Tavares', 4, 'Pontualidade é o que mais me convenceu. Saio do trabalho, sou atendido e volto a tempo. Serviço muito bem feito.', 'degrade'],
  ];
  for (let i = 0; i < reviews.length; i += 1) {
    const [name, rating, comment, slug] = reviews[i];
    await client.query(
      `insert into reviews (establishment_id, client_name, rating, comment, service_id, approved, featured, is_demo, created_at)
       values ($1,$2,$3,$4,$5,true,true,true, now() - make_interval(days => $6))`,
      [establishmentId, name, rating, comment, services[slug].id, i * 9 + 3],
    );
  }

  const gallery = [
    ['/images/gallery-classic.jpg', 'Corte clássico', 'Corte na tesoura com acabamento natural.', 1],
    ['/images/gallery-fade.jpg', 'Degradê navalhado', 'Degradê com transição limpa nas laterais.', 2],
    ['/images/gallery-beard.jpg', 'Barba desenhada', 'Contorno definido e hidratação na medida.', 3],
    ['/images/gallery-combo.jpg', 'Corte + barba', 'Corte e barba na mesma visita.', 4],
    ['/images/gallery-crop.jpg', 'Textura & taper', 'Movimento no topo e laterais bem marcadas.', 5],
    ['/images/gallery-grooming.jpg', 'Acabamento na navalha', 'Sobrancelha e contornos feitos na navalha.', 6],
  ];
  for (const [image, title, caption, order] of gallery) {
    await client.query(
      `insert into gallery_items (establishment_id, image_url, title, caption, sort_order, active, is_demo) values ($1,$2,$3,$4,$5,true,true)`,
      [establishmentId, image, title, caption, order],
    );
  }

  // -------------------------------------------------------------------------
  // Agenda de demonstração: histórico de 30 dias + próximos 6 dias.
  // Todos os registros recebem is_demo = true.
  // -------------------------------------------------------------------------
  const serviceSlugs = Object.keys(services);
  const barberSlugs = ['rafael-moreira', 'caio-bastos', 'marcos-vieira'];
  const slotsByBarber = {
    'rafael-moreira': { week: ['09:00', '10:45', '14:00', '15:45', '17:30'], sat: ['08:30', '10:30', '14:00', '15:45'] },
    'caio-bastos': { week: ['10:00', '11:45', '15:00', '16:45', '18:30'], sat: ['09:00', '10:45', '14:30', '16:15'] },
    'marcos-vieira': { week: ['09:00', '10:30', '14:00', '15:30', '16:45'], sat: ['08:00', '09:45', '11:30'] },
  };
  const methods = ['pix', 'pix', 'pix', 'pix', 'credit_card', 'credit_card', 'credit_card', 'debit_card', 'debit_card', 'cash', 'cash'];
  const todayStr = isoDate(new Date());
  const now = new Date();
  let seq = 1000;
  let createdCount = 0;

  const insertAppointment = async ({ dateStr, weekday, time, barberSlug, client: clientRecord, serviceSlug, status, paid, source = 'online', createdBy = adminId, paidAtOverride = null }) => {
    const start = zoned(dateStr, time);
    const service = services[serviceSlug];
    const end = new Date(start.getTime() + service.duration * 60000);
    seq += 1;
    const code = `D${seq.toString(36).toUpperCase().padStart(5, '0')}${Math.floor(rng() * 1296).toString(36).toUpperCase().padStart(2, '0')}`;
    const res = await client.query(
      `insert into appointments (code, client_id, barber_id, service_id, starts_at, ends_at, status, price_cents, duration_min,
         source, created_by, is_demo, created_at, cancelled_at, cancellation_reason)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,true,$12,$13,$14) returning id`,
      [
        code, clientRecord.id, barbers[barberSlug], service.id, start, end, status, service.price, service.duration,
        source, createdBy, new Date(start.getTime() - 24 * 3600 * 1000),
        status === 'cancelled' ? new Date(start.getTime() - 5 * 3600 * 1000) : null,
        status === 'cancelled' ? 'Remarcado para outra data' : null,
      ],
    );
    const appointmentId = res.rows[0].id;
    if (paid) {
      const method = pick(methods);
      const paidAt = paidAtOverride ?? new Date(end.getTime() + 2 * 60000);
      await client.query(
        `insert into payments (appointment_id, amount_cents, method, status, paid_at, is_demo, created_at)
         values ($1,$2,$3,'paid',$4,true,$4)`,
        [appointmentId, service.price, method, paidAt],
      );
    }
    createdCount += 1;
    return appointmentId;
  };

  // Histórico
  for (let offset = 30; offset >= 1; offset -= 1) {
    const dateStr = isoDate(subDays(parseISO(todayStr), offset));
    const weekday = parseISO(dateStr).getDay();
    if (weekday === 0 || weekday === 1) continue;
    for (const barberSlug of barberSlugs) {
      const slots = weekday === 6 ? slotsByBarber[barberSlug].sat : slotsByBarber[barberSlug].week;
      for (const time of slots) {
        const roll = rng();
        if (roll > 0.68) continue;
        const serviceSlug = pick(serviceSlugs);
        const cl = pick(clients);
        let status = 'completed';
        let paid = false;
        if (chance(0.05)) { status = 'cancelled'; }
        else if (chance(0.04)) { status = 'no_show'; }
        else { paid = !chance(0.08); }
        await insertAppointment({ dateStr, weekday, time, barberSlug, client: cl, serviceSlug, status, paid });
      }
    }
  }

  // Próximos dias (inclui hoje)
  for (let offset = 0; offset <= 6; offset += 1) {
    const dateStr = isoDate(addDays(parseISO(todayStr), offset));
    const weekday = parseISO(dateStr).getDay();
    if (weekday === 0 || weekday === 1) continue;
    for (const barberSlug of barberSlugs) {
      const slots = weekday === 6 ? slotsByBarber[barberSlug].sat : slotsByBarber[barberSlug].week;
      let used = 0;
      for (const time of slots) {
        const start = zoned(dateStr, time);
        if (start.getTime() <= now.getTime() + 45 * 60000) continue;
        if (offset > 2 && chance(0.45)) continue;
        if (used >= (offset === 0 ? 2 : 2)) break;
        if (chance(0.25)) continue;
        const status = chance(0.65) ? 'confirmed' : 'scheduled';
        await insertAppointment({
          dateStr, weekday, time, barberSlug, client: pick(clients), serviceSlug: pick(serviceSlugs),
          status, paid: false, source: chance(0.2) ? 'admin' : 'online', createdBy: adminId,
        });
        used += 1;
      }
    }
  }

  // -------------------------------------------------------------------------
  // Expansão — fidelidade, avaliações e solicitações de demonstração (is_demo = true)
  // -------------------------------------------------------------------------
  const rewardDefs = [
    ['Desconto de R$ 10,00', 'R$ 10,00 de desconto em qualquer serviço, em um único atendimento.', 100, 'fixed', 1000, null, 'Válido para um atendimento. Não cumulativo com outras recompensas. Apresente o código na recepção.', 30],
    ['10% de desconto', 'Desconto de 10% no valor de qualquer serviço da tabela.', 150, 'percent', 10, null, 'Aplicado sobre o preço de tabela do serviço, em um único atendimento. Não cumulativo.', 30],
    ['Corte tradicional grátis', 'Um corte tradicional, por conta da casa.', 650, 'free_service', 0, services['corte-tradicional'].id, 'Sujeito a disponibilidade na agenda. Apresente o código ao profissional.', 60],
    ['Barba completa grátis', 'Barba completa com toalha quente, navalha e hidratação, sem custo.', 700, 'free_service', 0, services['barba-completa'].id, 'Sujeito a disponibilidade na agenda. Apresente o código ao profissional.', 60],
    ['Degradê com 20% off', '20% de desconto no serviço de degradê.', 180, 'percent', 20, services['degrade'].id, 'Válido apenas para o serviço de degradê, em um único atendimento.', 45],
  ];
  const rewards = [];
  for (let i = 0; i < rewardDefs.length; i += 1) {
    const [name, description, cost, dtype, dvalue, serviceId, rules, validity] = rewardDefs[i];
    const res = await client.query(
      `insert into rewards (establishment_id, name, description, points_cost, discount_type, discount_value, service_id, rules, validity_days, active, sort_order, is_demo)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,true,$10,true) returning id, name, description, points_cost, discount_type, discount_value, service_id, rules, validity_days`,
      [establishmentId, name, description, cost, dtype, dvalue, serviceId, rules, validity, i + 1],
    );
    rewards.push(res.rows[0]);
  }

  await client.query(
    `insert into loyalty_transactions (client_id, type, points, description, appointment_id, payment_id, idempotency_key, expires_at, created_at, is_demo)
     select a.client_id, 'earn', floor(p.amount_cents / 100.0)::int, 'Pontos por pagamento confirmado', a.id, p.id,
            'earn:' || p.id, p.paid_at + interval '365 days', p.paid_at, true
     from payments p join appointments a on a.id = p.appointment_id
     where p.status = 'paid' and p.is_demo = true and floor(p.amount_cents / 100.0)::int > 0
     on conflict (idempotency_key) do nothing`,
  );

  const lucasId = clients[0].id;
  const lucasBalance = async () => Number((await client.query(
    'select coalesce(sum(points), 0)::int as bal from loyalty_transactions where client_id = $1', [lucasId],
  )).rows[0].bal);
  let redemptionSeq = 0;
  const insertRedemption = async (reward, status, createdAt, usedAt = null) => {
    redemptionSeq += 1;
    const code = `FID${String(redemptionSeq).padStart(2, '0')}${Math.floor(rng() * 46656).toString(36).toUpperCase().padStart(3, '0')}`;
    const expires = reward.validity_days ? new Date(createdAt.getTime() + reward.validity_days * 86400000) : null;
    const res = await client.query(
      `insert into reward_redemptions (client_id, reward_id, points_spent, code, status, expires_at, used_at,
         snapshot_name, snapshot_description, discount_type, discount_value, service_id, rules, is_demo, created_at)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,true,$14) returning id`,
      [lucasId, reward.id, reward.points_cost, code, status, expires, usedAt,
        reward.name, reward.description, reward.discount_type, reward.discount_value, reward.service_id, reward.rules, createdAt],
    );
    await client.query(
      `insert into loyalty_transactions (client_id, type, points, description, redemption_id, idempotency_key, created_at, is_demo)
       values ($1, 'redeem', $2, $3, $4, $5, $6, true)`,
      [lucasId, -reward.points_cost, `Resgate: ${reward.name}`, res.rows[0].id, `redeem:${res.rows[0].id}`, createdAt],
    );
    return res.rows[0].id;
  };
  if (await lucasBalance() >= rewards[0].points_cost) {
    await insertRedemption(rewards[0], 'used', new Date(now.getTime() - 12 * 86400000), new Date(now.getTime() - 8 * 86400000));
  }
  if (await lucasBalance() >= rewards[1].points_cost) {
    await insertRedemption(rewards[1], 'active', new Date(now.getTime() - 2 * 86400000));
  }

  // Avaliações vinculadas a atendimentos concluídos
  const demoComments = [
    'Mostrei uma foto e expliquei o que queria. O barbeiro ouviu e acertou em cada detalhe.',
    'Fui atendido no horário e o corte ficou ótimo. Já marquei o próximo.',
    'Ambiente confortável, conversa boa e acabamento muito bem feito. Recomendo.',
    'O corte ficou ótimo e a barba saiu no ponto. Já marquei o próximo horário.',
    'Explicou cada passo do corte e o acabamento durou semanas.',
    'Serviço muito bem feito. A agenda é concorrida, mas vale marcar antes.',
    'Melhor degradê que já fiz. Transição limpa e sem pressa.',
    'Barba com toalha quente, navalha e hidratação. Ficou outra. Volto com certeza.',
    'Atendimento nota dez, sem enrolação. Recomendo para quem tem rotina apertada.',
    'O profissional entendeu meu cabelo e sugeriu algo que ficou melhor do que eu imaginava.',
  ];
  const doneRes = await client.query(
    `select a.id, a.client_id, a.barber_id, a.service_id, a.ends_at
     from appointments a
     where a.is_demo = true and a.status = 'completed'
     order by a.starts_at desc limit 160`,
  );
  let reviewCount = 0;
  const visibleReviewIds = [];
  let hiddenReviewId = null;
  for (let i = 0; i < doneRes.rows.length; i += 1) {
    if (i % 4 !== 1) continue;
    if (reviewCount >= 36) break;
    const row = doneRes.rows[i];
    const rating = rng() < 0.72 ? 5 : (rng() < 0.78 ? 4 : 3);
    const barberRating = rating === 5 ? (rng() < 0.85 ? 5 : 4) : rating;
    const comment = demoComments[(i + reviewCount) % demoComments.length];
    const createdAt = new Date(new Date(row.ends_at).getTime() + 3 * 3600000);
    const hidden = reviewCount === 9;
    const ins = await client.query(
      `insert into appointment_reviews (appointment_id, client_id, barber_id, service_id, rating, barber_rating, comment,
         visible, hidden_reason, hidden_by, hidden_at, is_demo, created_at)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,true,$12)
       on conflict (appointment_id) do nothing returning id`,
      [row.id, row.client_id, row.barber_id, row.service_id, rating, barberRating, comment,
        !hidden, hidden ? 'Comentário de demonstração ocultado pela moderação (exemplo).' : null,
        hidden ? adminId : null, hidden ? createdAt : null, createdAt],
    );
    if (ins.rows[0]) {
      reviewCount += 1;
      if (hidden) hiddenReviewId = ins.rows[0].id;
      else visibleReviewIds.push(ins.rows[0].id);
    }
  }
  if (hiddenReviewId) {
    await client.query(
      `insert into review_reports (review_id, reporter_user_id, reporter_client_id, reason, details, status, resolution_note, resolved_by, resolved_at, is_demo, created_at)
       values ($1, null, $2, 'Comentário inadequado', 'Denúncia de demonstração para ilustrar a fila de moderação.', 'upheld',
               'Comentário ocultado após análise da moderação.', $3, now(), true, now() - interval '1 day')`,
      [hiddenReviewId, clients[1].id, adminId],
    );
    await client.query('update appointment_reviews set reported_count = 1 where id = $1', [hiddenReviewId]);
  }
  if (visibleReviewIds.length > 0) {
    await client.query(
      `insert into review_reports (review_id, reporter_user_id, reporter_client_id, reason, details, status, is_demo, created_at)
       values ($1, null, $2, 'Possível spam', 'Denúncia de demonstração aguardando análise.', 'open', true, now() - interval '3 hours')`,
      [visibleReviewIds[0], clients[2].id],
    );
    await client.query('update appointment_reviews set reported_count = 1 where id = $1', [visibleReviewIds[0]]);
  }

  // Solicitações de disponibilidade (folga, férias e bloqueio)
  const rafaelId = barbers['rafael-moreira'];
  const caioId = barbers['caio-bastos'];
  const pastDay = isoDate(subDays(parseISO(todayStr), 10));
  const pastBlockRes = await client.query(
    `insert into schedule_blocks (barber_id, start_at, end_at, type, reason, created_by)
     values ($1, $2, $3, 'day_off', 'Folga solicitada e aprovada (demonstração)', $4) returning id`,
    [rafaelId, zoned(pastDay, '09:00'), zoned(pastDay, '19:00'), adminId],
  );
  await client.query(
    `insert into availability_requests (barber_id, type, start_at, end_at, reason, status, reviewed_by, reviewed_at, review_note, schedule_block_id, is_demo, created_at)
     values ($1, 'day_off', $2, $3, 'Compromisso pessoal', 'approved', $4, now() - interval '9 days', 'Aprovado. Agenda ajustada.', $5, true, now() - interval '10 days')`,
    [rafaelId, zoned(pastDay, '09:00'), zoned(pastDay, '19:00'), adminId, pastBlockRes.rows[0].id],
  );
  const rejectedDay = isoDate(subDays(parseISO(todayStr), 6));
  await client.query(
    `insert into availability_requests (barber_id, type, start_at, end_at, reason, status, reviewed_by, reviewed_at, review_note, is_demo, created_at)
     values ($1, 'block', $2, $3, 'Consulta médica no meio da tarde', 'rejected', $4, now() - interval '5 days', 'Horário com alta procura; sugerimos remarcar.', true, now() - interval '6 days')`,
    [caioId, zoned(rejectedDay, '14:00'), zoned(rejectedDay, '17:00'), adminId],
  );
  const futureRequestDay = isoDate(addDays(parseISO(todayStr), 20));
  await client.query(
    `insert into availability_requests (barber_id, type, start_at, end_at, reason, status, is_demo, created_at)
     values ($1, 'day_off', $2, $3, 'Viagem em família', 'pending', true, now() - interval '1 day')`,
    [caioId, zoned(futureRequestDay, '10:00'), zoned(futureRequestDay, '20:00')],
  );

  // Galerias individuais de demonstração dos profissionais (is_demo = true).
  const barberGalleryDefs = [
    ['rafael-moreira', '/images/gallery-classic.jpg', 'Corte clássico na tesoura', 'Cabelo', true, 1],
    ['rafael-moreira', '/images/gallery-beard.jpg', 'Barba desenhada com navalha', 'Barba', true, 2],
    ['rafael-moreira', '/images/gallery-grooming.jpg', 'Acabamento e sobrancelha', 'Detalhes', false, 3],
    ['caio-bastos', '/images/gallery-fade.jpg', 'Degradê navalhado', 'Degradês', true, 1],
    ['caio-bastos', '/images/gallery-crop.jpg', 'Textura e taper', 'Degradês', true, 2],
    ['caio-bastos', '/images/gallery-combo.jpg', 'Combo corte + barba', 'Combos', false, 3],
    ['marcos-vieira', '/images/gallery-beard.jpg', 'Barba completa com toalha quente', 'Barbas', true, 1],
    ['marcos-vieira', '/images/gallery-classic.jpg', 'Corte social clássico', 'Cortes', true, 2],
    ['marcos-vieira', '/images/gallery-grooming.jpg', 'Contorno e finalização', 'Detalhes', false, 3],
  ];
  for (const [slug, imageUrl, description, category, featured, order] of barberGalleryDefs) {
    await client.query(
      `insert into barber_gallery (establishment_id, barber_id, image_url, description, category, featured, visible, is_profile_photo, sort_order, is_demo)
       values ($1,$2,$3,$4,$5,$6,true,false,$7,true)`,
      [establishmentId, barbers[slug], imageUrl, description, category, featured, order],
    );
  }

  await client.query(
    `insert into audit_logs (user_id, actor_role, action, entity_type, metadata)
     values ($1, 'system', 'demo.seeded', 'system', $2::jsonb)`,
    [adminId, JSON.stringify({ appointments: createdCount, reviews: reviewCount, notes: 'Dados de demonstração criados pelo seed' })],
  );

  await client.query('commit');
  console.log(`Seed concluído: ${createdCount} agendamentos de demonstração, ${clients.length} clientes, ${serviceDefs.length} serviços, ${barberDefs.length} barbeiros.`);
  console.log('Acesso admin: admin@vertice.demo | barbeiro: rafael@vertice.demo | cliente: cliente@vertice.demo | senha: Vertice@2026');
} catch (error) {
  await client.query('rollback');
  console.error('Falha no seed:', error);
  process.exitCode = 1;
} finally {
  await client.end();
}
