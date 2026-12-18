import { z } from 'zod';
import { onlyDigits } from './format';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(160, 'E-mail muito longo.')
  .regex(EMAIL_RE, 'Informe um e-mail válido.');

export const passwordSchema = z
  .string()
  .min(8, 'A senha deve ter ao menos 8 caracteres.')
  .max(72, 'A senha deve ter no máximo 72 caracteres.')
  .regex(/[A-Za-z]/, 'A senha deve conter ao menos uma letra.')
  .regex(/[0-9]/, 'A senha deve conter ao menos um número.');

export const phoneRequiredSchema = z
  .string()
  .trim()
  .max(24)
  .transform((value) => onlyDigits(value))
  .refine((value) => value.length === 10 || value.length === 11, 'Informe um telefone válido com DDD.');

const emptyToNull = (value: unknown) => (typeof value === 'string' && value.trim() === '' ? null : value);

export const optionalPhoneSchema = z.preprocess((value) => {
  const digits = onlyDigits(String(value ?? ''));
  return digits === '' ? null : digits;
}, z.string().regex(/^[0-9]{10,11}$/, 'Informe um telefone válido com DDD.').nullable().optional());

export const optionalEmailSchema = z.preprocess(emptyToNull, emailSchema.nullable().optional());

const imageUrlSchema = z.preprocess(
  emptyToNull,
  z
    .string()
    .trim()
    .max(600, 'URL de imagem muito longa.')
    .refine((value) => /^(\/|https?:\/\/)/i.test(value), 'Informe uma URL de imagem válida.')
    .nullable()
    .optional(),
);

const isoRegex = /^\d{4}-\d{2}-\d{2}$/;

export const dateStrSchema = z
  .string()
  .regex(isoRegex, 'Data inválida.')
  .refine((value) => {
    const [y, m, d] = value.split('-').map(Number);
    const date = new Date(Date.UTC(y, m - 1, d));
    return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
  }, 'Data inválida.');

export const timeStrSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Horário inválido.');

export const isoDateTimeSchema = z
  .string()
  .min(10)
  .refine((value) => !Number.isNaN(Date.parse(value)), 'Data/hora inválida.')
  .transform((value) => new Date(value).toISOString());

export const uuidSchema = z.string().uuid('Identificador inválido.');

export const codeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9]{6,16}$/, 'Código inválido.');

export const contactSchema = z.string().trim().min(5, 'Informe o e-mail ou telefone usado na reserva.').max(160);

// ---------------------------------------------------------------------------
// Autenticação / conta
// ---------------------------------------------------------------------------
export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Informe sua senha.').max(72),
});

export const registerSchema = z.object({
  name: z.string().trim().min(2, 'Informe seu nome.').max(120),
  email: emailSchema,
  phone: phoneRequiredSchema,
  password: passwordSchema,
});

export const profileUpdateSchema = z.object({
  name: z.string().trim().min(2, 'Informe seu nome.').max(120),
  phone: phoneRequiredSchema,
});

export const passwordChangeSchema = z.object({
  currentPassword: z.string().min(1, 'Informe a senha atual.'),
  newPassword: passwordSchema,
});

// ---------------------------------------------------------------------------
// Agendamento público
// ---------------------------------------------------------------------------
export const availabilityQuerySchema = z.object({
  serviceId: uuidSchema,
  barberId: uuidSchema,
  date: dateStrSchema,
});

export const publicBookingSchema = z.object({
  serviceId: uuidSchema,
  barberId: uuidSchema,
  date: dateStrSchema,
  time: timeStrSchema,
  name: z.string().trim().min(2, 'Informe seu nome completo.').max(120),
  email: emailSchema,
  phone: phoneRequiredSchema,
  notes: z.string().trim().max(1000, 'As observações devem ter até 1000 caracteres.').optional().default(''),
});

export const bookingLookupSchema = z.object({
  code: codeSchema,
  contact: contactSchema,
});

export const bookingCancelSchema = z.object({
  code: codeSchema,
  contact: contactSchema,
  reason: z.string().trim().max(300).optional(),
});

export const bookingRescheduleSchema = z.object({
  code: codeSchema,
  contact: contactSchema,
  date: dateStrSchema,
  time: timeStrSchema,
  barberId: uuidSchema.optional(),
});

export const accountRescheduleSchema = z.object({
  date: dateStrSchema,
  time: timeStrSchema,
  barberId: uuidSchema.optional(),
});

// ---------------------------------------------------------------------------
// Admin — clientes
// ---------------------------------------------------------------------------
export const clientSchema = z
  .object({
    name: z.string().trim().min(2, 'Informe o nome do cliente.').max(120),
    email: optionalEmailSchema,
    phone: optionalPhoneSchema,
    notes: z.preprocess(emptyToNull, z.string().trim().max(2000, 'As observações devem ter até 2000 caracteres.').nullable().optional()),
  })
  .refine((data) => Boolean(data.email || data.phone), {
    message: 'Informe ao menos e-mail ou telefone.',
    path: ['phone'],
  });

// ---------------------------------------------------------------------------
// Admin — serviços
// ---------------------------------------------------------------------------
export const serviceSchema = z.object({
  name: z.string().trim().min(2, 'Informe o nome do serviço.').max(90),
  description: z.string().trim().max(800, 'A descrição deve ter até 800 caracteres.').optional().default(''),
  category: z.string().trim().min(1, 'Informe a categoria.').max(60, 'A categoria deve ter até 60 caracteres.').optional().default('Geral'),
  priceCents: z.number().int('Preço inválido.').min(0, 'O preço não pode ser negativo.').max(10_000_000),
  durationMin: z.number().int('Duração inválida.').min(10, 'Duração mínima de 10 minutos.').max(480, 'Duração máxima de 8 horas.'),
  imageUrl: imageUrlSchema,
  active: z.boolean().optional().default(true),
  sortOrder: z.number().int().min(0).max(999).optional().default(0),
});

// ---------------------------------------------------------------------------
// Admin — barbeiros
// ---------------------------------------------------------------------------
const nullableTime = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? null : value),
  timeStrSchema.nullable(),
);

export const scheduleDaySchema = z
  .object({
    weekday: z.number().int().min(0).max(6),
    isDayOff: z.boolean(),
    startTime: nullableTime,
    endTime: nullableTime,
    breakStart: nullableTime.optional().default(null),
    breakEnd: nullableTime.optional().default(null),
  })
  .superRefine((day, ctx) => {
    if (day.isDayOff) return;
    if (!day.startTime) ctx.addIssue({ code: 'custom', path: ['startTime'], message: 'Informe o início do expediente.' });
    if (!day.endTime) ctx.addIssue({ code: 'custom', path: ['endTime'], message: 'Informe o fim do expediente.' });
    if (day.startTime && day.endTime && day.endTime <= day.startTime) {
      ctx.addIssue({ code: 'custom', path: ['endTime'], message: 'O fim deve ser depois do início.' });
    }
    if ((day.breakStart && !day.breakEnd) || (!day.breakStart && day.breakEnd)) {
      ctx.addIssue({ code: 'custom', path: ['breakEnd'], message: 'Informe o início e o fim do intervalo.' });
    }
    if (day.breakStart && day.breakEnd && day.breakEnd <= day.breakStart) {
      ctx.addIssue({ code: 'custom', path: ['breakEnd'], message: 'O intervalo deve terminar depois de começar.' });
    }
    if (day.breakStart && day.breakEnd && day.startTime && day.endTime) {
      if (day.breakStart < day.startTime || day.breakEnd > day.endTime) {
        ctx.addIssue({ code: 'custom', path: ['breakStart'], message: 'O intervalo deve estar dentro do expediente.' });
      }
    }
  });

export const barberSchema = z
  .object({
    name: z.string().trim().min(2, 'Informe o nome do profissional.').max(120),
    bio: z.string().trim().max(1200, 'A descrição deve ter até 1200 caracteres.').optional().default(''),
    experience: z.string().trim().max(2000, 'O texto de experiência deve ter até 2000 caracteres.').optional().default(''),
    photoUrl: imageUrlSchema,
    specialties: z.array(z.string().trim().min(1).max(60)).max(12, 'Máximo de 12 especialidades.').optional().default([]),
    instagram: z.preprocess(emptyToNull, z.string().trim().max(120).nullable().optional()),
    facebook: z.preprocess(emptyToNull, z.string().trim().max(120).nullable().optional()),
    tiktok: z.preprocess(emptyToNull, z.string().trim().max(120).nullable().optional()),
    website: z.preprocess(emptyToNull, z.string().trim().max(200).nullable().optional()),
    nameLocked: z.boolean().optional().default(false),
    active: z.boolean().optional().default(true),
    sortOrder: z.number().int().min(0).max(999).optional().default(0),
    serviceIds: z.array(uuidSchema).max(50).optional().default([]),
    email: optionalEmailSchema,
    phone: optionalPhoneSchema,
    password: z.preprocess(emptyToNull, passwordSchema.nullable().optional()),
    schedule: z.array(scheduleDaySchema).length(7, 'Envie os horários dos 7 dias da semana.').optional(),
  })
  .superRefine((data, ctx) => {
    if (data.password && !data.email) {
      ctx.addIssue({ code: 'custom', path: ['email'], message: 'Informe o e-mail de acesso.' });
    }
  });

export const barberUpdateSchema = barberSchema;

export const blockSchema = z
  .object({
    barberId: uuidSchema,
    startAt: isoDateTimeSchema,
    endAt: isoDateTimeSchema,
    type: z.enum(['day_off', 'vacation', 'block']),
    reason: z.string().trim().max(300).optional().default(''),
  })
  .refine((data) => new Date(data.endAt) > new Date(data.startAt), {
    message: 'O término do bloqueio deve ser posterior ao início.',
    path: ['endAt'],
  });

// ---------------------------------------------------------------------------
// Admin — agendamentos
// ---------------------------------------------------------------------------
export const adminAppointmentCreateSchema = z
  .object({
    serviceId: uuidSchema,
    barberId: uuidSchema,
    date: dateStrSchema,
    time: timeStrSchema,
    clientId: uuidSchema.nullable().optional(),
    clientName: z.string().trim().max(120).optional().default(''),
    clientEmail: optionalEmailSchema,
    clientPhone: optionalPhoneSchema,
    notes: z.string().trim().max(1000).optional().default(''),
    internalNotes: z.string().trim().max(2000).optional().default(''),
    confirm: z.boolean().optional(),
  })
  .superRefine((data, ctx) => {
    if (!data.clientId) {
      if (data.clientName.trim().length < 2) {
        ctx.addIssue({ code: 'custom', path: ['clientName'], message: 'Informe o nome do cliente.' });
      }
      if (!data.clientEmail && !data.clientPhone) {
        ctx.addIssue({ code: 'custom', path: ['clientPhone'], message: 'Informe e-mail ou telefone do cliente.' });
      }
    }
  });

export const adminAppointmentUpdateSchema = z.object({
  serviceId: uuidSchema.optional(),
  barberId: uuidSchema.optional(),
  date: dateStrSchema.optional(),
  time: timeStrSchema.optional(),
  status: z.enum(['scheduled', 'confirmed', 'in_progress', 'completed', 'cancelled', 'no_show']).optional(),
  notes: z.string().trim().max(1000).optional(),
  internalNotes: z.string().trim().max(2000).optional(),
  cancellationReason: z.string().trim().max(300).optional(),
  clientId: uuidSchema.optional(),
});

export const barberAppointmentStatusSchema = z.object({
  status: z.enum(['confirmed', 'in_progress', 'completed', 'cancelled', 'no_show']),
  reason: z.string().trim().max(300).optional(),
});

// ---------------------------------------------------------------------------
// Financeiro
// ---------------------------------------------------------------------------
export const paymentSchema = z.object({
  appointmentId: uuidSchema,
  amountCents: z.number().int().min(1, 'Informe o valor recebido.').max(10_000_000),
  method: z.enum(['pix', 'cash', 'credit_card', 'debit_card', 'other']),
  notes: z.preprocess(emptyToNull, z.string().trim().max(500).nullable().optional()),
  paidAt: isoDateTimeSchema.optional(),
});

export const refundSchema = z.object({
  reason: z.string().trim().max(300).optional(),
});

// ---------------------------------------------------------------------------
// Conteúdo / configurações
// ---------------------------------------------------------------------------
export const reviewSchema = z.object({
  clientName: z.string().trim().min(2, 'Informe o nome do cliente.').max(80),
  rating: z.number().int().min(1, 'Nota mínima: 1.').max(5, 'Nota máxima: 5.'),
  comment: z.string().trim().min(8, 'O depoimento deve ter ao menos 8 caracteres.').max(600, 'O depoimento deve ter até 600 caracteres.'),
  serviceId: z.preprocess(emptyToNull, uuidSchema.nullable().optional()),
  approved: z.boolean().optional().default(false),
  featured: z.boolean().optional().default(false),
});

export const galleryItemSchema = z.object({
  imageUrl: z
    .string()
    .trim()
    .min(1, 'Envie uma imagem.')
    .max(600)
    .refine((value) => /^(\/|https?:\/\/)/i.test(value), 'Informe uma URL de imagem válida.'),
  title: z.string().trim().min(2, 'Informe um título.').max(90),
  caption: z.string().trim().max(240, 'A legenda deve ter até 240 caracteres.').optional().default(''),
  sortOrder: z.number().int().min(0).max(999).optional().default(0),
  active: z.boolean().optional().default(true),
});

const shortText = (max: number) => z.string().trim().max(max).optional().default('');

export const businessHourSchema = z
  .object({
    weekday: z.number().int().min(0).max(6),
    closed: z.boolean(),
    openTime: nullableTime,
    closeTime: nullableTime,
    breakStart: nullableTime.optional().default(null),
    breakEnd: nullableTime.optional().default(null),
  })
  .superRefine((day, ctx) => {
    if (day.closed) return;
    if (!day.openTime) ctx.addIssue({ code: 'custom', path: ['openTime'], message: 'Informe a abertura.' });
    if (!day.closeTime) ctx.addIssue({ code: 'custom', path: ['closeTime'], message: 'Informe o fechamento.' });
    if (day.openTime && day.closeTime && day.closeTime <= day.openTime) {
      ctx.addIssue({ code: 'custom', path: ['closeTime'], message: 'O fechamento deve ser depois da abertura.' });
    }
    if ((day.breakStart && !day.breakEnd) || (!day.breakStart && day.breakEnd)) {
      ctx.addIssue({ code: 'custom', path: ['breakEnd'], message: 'Informe o início e o fim do intervalo.' });
    }
    if (day.breakStart && day.breakEnd && day.breakEnd <= day.breakStart) {
      ctx.addIssue({ code: 'custom', path: ['breakEnd'], message: 'O intervalo deve terminar depois de começar.' });
    }
    if (day.breakStart && day.breakEnd && day.openTime && day.closeTime) {
      if (day.breakStart < day.openTime || day.breakEnd > day.closeTime) {
        ctx.addIssue({ code: 'custom', path: ['breakStart'], message: 'O intervalo deve estar dentro do horário de funcionamento.' });
      }
    }
  });

const hexColorSchema = z
  .string()
  .trim()
  .regex(/^#[0-9a-fA-F]{6}$/, 'Use uma cor hexadecimal no formato #rrggbb.')
  .transform((value) => value.toLowerCase())
  .optional();

export const settingsSchema = z.object({
  businessName: z.string().trim().min(2, 'Informe o nome da barbearia.').max(80),
  tagline: shortText(140),
  logoUrl: imageUrlSchema,
  description: z.string().trim().max(2000, 'A descrição pode ter até 2000 caracteres.').optional(),
  coverUrl: imageUrlSchema,
  colorPrimary: hexColorSchema,
  colorSecondary: hexColorSchema,
  colorDeep: hexColorSchema,
  publicPageEnabled: z.boolean().optional(),
  showAbout: z.boolean().optional(),
  showServices: z.boolean().optional(),
  showGallery: z.boolean().optional(),
  showTeam: z.boolean().optional(),
  showReviews: z.boolean().optional(),
  showContact: z.boolean().optional(),
  addressStreet: shortText(160),
  addressNumber: shortText(20),
  addressComplement: shortText(80),
  addressNeighborhood: shortText(80),
  addressCity: shortText(80),
  addressState: shortText(2),
  addressPostalCode: shortText(12),
  phone: z.string().trim().max(20).optional().default('').transform((v) => onlyDigits(v)),
  whatsapp: z.string().trim().max(20).optional().default('').transform((v) => onlyDigits(v)),
  email: z.preprocess(emptyToNull, emailSchema.nullable().optional()).transform((v) => v ?? ''),
  instagram: shortText(200),
  facebook: shortText(200),
  tiktok: shortText(200),
  timezone: z
    .string()
    .trim()
    .min(3)
    .max(60)
    .refine((value) => {
      try {
        new Intl.DateTimeFormat('en-US', { timeZone: value });
        return true;
      } catch {
        return false;
      }
    }, 'Informe um fuso horário IANA válido (ex.: America/Sao_Paulo).')
    .optional()
    .default('America/Sao_Paulo'),
  cancellationHours: z.number().int().min(0).max(168),
  rescheduleHours: z.number().int().min(0).max(168),
  minLeadMinutes: z.number().int().min(0).max(1440),
  slotIntervalMin: z.number().int().min(10).max(120),
  maxAdvanceDays: z.number().int().min(1).max(365),
  autoConfirm: z.boolean(),
  demoMode: z.boolean(),
  businessHours: z.array(businessHourSchema).length(7, 'Envie os horários dos 7 dias da semana.'),
});

// ---------------------------------------------------------------------------
// Expansão — recuperação de senha, perfil, fidelidade, avaliações, barbeiro
// ---------------------------------------------------------------------------
export const forgotPasswordSchema = z.object({
  email: emailSchema,
});

export const resetPasswordSchema = z.object({
  token: z.string().trim().min(20, 'Token inválido.').max(200, 'Token inválido.'),
  password: passwordSchema,
});

export const clientProfileSchema = z.object({
  name: z.string().trim().min(2, 'Informe seu nome completo.').max(120),
  email: emailSchema,
  phone: phoneRequiredSchema,
  prefEmailReminders: z.boolean().optional(),
  prefWhatsappReminders: z.boolean().optional(),
  prefPromotions: z.boolean().optional(),
  prefPublicReviews: z.boolean().optional(),
});

export const redeemRewardSchema = z.object({
  rewardId: uuidSchema,
  idempotencyKey: z.string().trim().min(8).max(80).regex(/^[A-Za-z0-9:_-]+$/, 'Chave inválida.').optional(),
});

const optionalComment = z.preprocess(
  emptyToNull,
  z
    .string()
    .trim()
    .min(3, 'O comentário deve ter ao menos 3 caracteres.')
    .max(800, 'O comentário deve ter até 800 caracteres.')
    .nullable()
    .optional(),
);

export const appointmentReviewSchema = z.object({
  appointmentId: uuidSchema,
  rating: z.number().int('Nota inválida.').min(1, 'Escolha de 1 a 5 estrelas.').max(5, 'Nota máxima: 5.'),
  barberRating: z.number().int('Nota inválida.').min(1, 'Avalie o profissional de 1 a 5 estrelas.').max(5, 'Nota máxima: 5.'),
  comment: optionalComment,
});

export const reviewReportSchema = z.object({
  reviewId: uuidSchema,
  reason: z.string().trim().min(3, 'Informe o motivo da denúncia.').max(300, 'O motivo deve ter até 300 caracteres.'),
  details: z.preprocess(emptyToNull, z.string().trim().max(600, 'Os detalhes devem ter até 600 caracteres.').nullable().optional()),
});

const rewardFieldsSchema = z.object({
  name: z.string().trim().min(2, 'Informe o nome da recompensa.').max(90),
  description: z.string().trim().max(600, 'A descrição deve ter até 600 caracteres.').optional().default(''),
  imageUrl: imageUrlSchema,
  pointsCost: z.number().int('Custo inválido.').min(1, 'O custo mínimo é 1 ponto.').max(1_000_000),
  discountType: z.enum(['fixed', 'percent', 'free_service']),
  discountValue: z.number().int('Valor inválido.').min(0).max(10_000_000).optional().default(0),
  serviceId: z.preprocess(emptyToNull, uuidSchema.nullable().optional()),
  rules: z.string().trim().max(1000, 'As regras devem ter até 1000 caracteres.').optional().default(''),
  validityDays: z.preprocess(emptyToNull, z.coerce.number().int('Validade inválida.').min(1).max(3650).nullable().optional()),
  availableFrom: z.preprocess(emptyToNull, dateStrSchema.nullable().optional()),
  availableUntil: z.preprocess(emptyToNull, dateStrSchema.nullable().optional()),
  active: z.boolean().optional().default(true),
  sortOrder: z.number().int().min(0).max(999).optional().default(0),
});

export const rewardSchema = rewardFieldsSchema.superRefine((data, ctx) => {
  if (data.discountType === 'fixed' && data.discountValue < 100) {
    ctx.addIssue({ code: 'custom', path: ['discountValue'], message: 'Informe o desconto em centavos (mínimo R$ 1,00).' });
  }
  if (data.discountType === 'percent' && (data.discountValue < 1 || data.discountValue > 100)) {
    ctx.addIssue({ code: 'custom', path: ['discountValue'], message: 'Informe um percentual entre 1 e 100.' });
  }
  if (data.discountType === 'free_service' && !data.serviceId) {
    ctx.addIssue({ code: 'custom', path: ['serviceId'], message: 'Selecione o serviço gratuito.' });
  }
  if (data.availableFrom && data.availableUntil && data.availableUntil < data.availableFrom) {
    ctx.addIssue({ code: 'custom', path: ['availableUntil'], message: 'A data final deve ser depois da inicial.' });
  }
});

export const loyaltyConfigSchema = z
  .object({
    loyaltyEnabled: z.boolean(),
    loyaltyPointsPerReal: z.number().min(0.01, 'Mínimo de 0,01 ponto por real.').max(100, 'Máximo de 100 pontos por real.'),
    loyaltyExpiryDays: z.number().int('Validade inválida.').min(0, 'Use 0 para não expirar.').max(3650),
    tierSilverMinCents: z.number().int('Valor inválido.').min(0).max(1_000_000_000),
    tierGoldMinCents: z.number().int('Valor inválido.').min(0).max(1_000_000_000),
    tierBronzeBenefits: z.string().trim().max(600, 'Os benefícios devem ter até 600 caracteres.').optional().default(''),
    tierSilverBenefits: z.string().trim().max(600, 'Os benefícios devem ter até 600 caracteres.').optional().default(''),
    tierGoldBenefits: z.string().trim().max(600, 'Os benefícios devem ter até 600 caracteres.').optional().default(''),
    defaultCommissionPercent: z.number().min(0, 'Mínimo 0%.').max(100, 'Máximo 100%.'),
  })
  .superRefine((data, ctx) => {
    if (data.tierGoldMinCents < data.tierSilverMinCents) {
      ctx.addIssue({ code: 'custom', path: ['tierGoldMinCents'], message: 'A faixa Ouro deve ser maior ou igual à faixa Prata.' });
    }
  });

export const loyaltyAdjustSchema = z.object({
  clientId: uuidSchema,
  points: z.number().int('Pontos inválidos.').min(-1_000_000).max(1_000_000).refine((v) => v !== 0, 'Informe um valor diferente de zero.'),
  reason: z.string().trim().min(3, 'Justifique o ajuste (mínimo 3 caracteres).').max(300, 'A justificativa deve ter até 300 caracteres.'),
});

export const commissionUpdateSchema = z.object({
  barberId: uuidSchema,
  commissionPercent: z.preprocess(
    emptyToNull,
    z.coerce.number().min(0, 'Mínimo 0%.').max(100, 'Máximo 100%.').nullable().optional(),
  ),
});

export const redemptionActionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('use') }),
  z.object({ action: z.literal('cancel'), reason: z.string().trim().max(300).optional().default('') }),
]);

export const adminReviewUpdateSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('hide'), reason: z.string().trim().min(3, 'Informe o motivo da ocultação.').max(300) }),
  z.object({ action: z.literal('unhide') }),
  z.object({ action: z.literal('reply'), reply: z.string().trim().min(3, 'Escreva uma resposta.').max(1000, 'A resposta deve ter até 1000 caracteres.') }),
  z.object({
    action: z.literal('resolve_report'),
    reportId: uuidSchema,
    status: z.enum(['dismissed', 'upheld']),
    note: z.string().trim().max(300).optional().default(''),
  }),
]);

export const availabilityRequestSchema = z
  .object({
    type: z.enum(['day_off', 'vacation', 'block']),
    startAt: isoDateTimeSchema,
    endAt: isoDateTimeSchema,
    reason: z.string().trim().min(3, 'Descreva o motivo da solicitação.').max(300, 'O motivo deve ter até 300 caracteres.'),
  })
  .refine((data) => new Date(data.endAt) > new Date(data.startAt), {
    message: 'O término deve ser posterior ao início.',
    path: ['endAt'],
  })
  .refine((data) => new Date(data.startAt).getTime() > Date.now() - 60_000, {
    message: 'Escolha uma data/hora de início futura.',
    path: ['startAt'],
  })
  .refine((data) => new Date(data.endAt).getTime() - new Date(data.startAt).getTime() <= 120 * 24 * 60 * 60 * 1000, {
    message: 'O período máximo por solicitação é de 120 dias.',
    path: ['endAt'],
  });

export const availabilityDecisionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('approve'), note: z.string().trim().max(300).optional().default('') }),
  z.object({ action: z.literal('reject'), note: z.string().trim().min(3, 'Informe o motivo da recusa.').max(300) }),
]);

export const barberProfileUpdateSchema = z.object({
  photoUrl: imageUrlSchema,
  name: z.string().trim().min(2, 'Informe o nome profissional.').max(120).optional(),
  bio: z.string().trim().max(1200, 'A descrição deve ter até 1200 caracteres.').optional(),
  experience: z.string().trim().max(2000, 'O texto de experiência deve ter até 2000 caracteres.').optional(),
  specialties: z.array(z.string().trim().min(1).max(60)).max(12, 'Máximo de 12 especialidades.').optional(),
  instagram: z.preprocess(emptyToNull, z.string().trim().max(120).nullable().optional()),
  facebook: z.preprocess(emptyToNull, z.string().trim().max(120).nullable().optional()),
  tiktok: z.preprocess(emptyToNull, z.string().trim().max(120).nullable().optional()),
  website: z.preprocess(
    emptyToNull,
    z
      .string()
      .trim()
      .max(200)
      .refine((value) => /^https?:\/\//i.test(value), 'Informe um endereço começando por http:// ou https://.')
      .nullable()
      .optional(),
  ),
});

export const barberPasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Informe a senha atual.'),
  newPassword: passwordSchema,
});

// ---------------------------------------------------------------------------
// Barbeiro — gestão personalizada (serviços, promoções, galeria, jornada)
// ---------------------------------------------------------------------------
const requiredImageUrl = z.preprocess(
  emptyToNull,
  z
    .string()
    .trim()
    .max(600, 'URL de imagem muito longa.')
    .refine((value) => /^(\/|https?:\/\/)/i.test(value), 'Informe uma URL de imagem válida.'),
);

const nullableDateTime = z.preprocess(
  (value) => (value === '' || value === null || value === undefined ? null : value),
  isoDateTimeSchema.nullable(),
);

export const barberServiceCreateSchema = z.object({
  name: z.string().trim().min(2, 'Informe o nome do serviço.').max(90, 'O nome deve ter até 90 caracteres.'),
  description: z.string().trim().max(800, 'A descrição deve ter até 800 caracteres.').optional().default(''),
  category: z.string().trim().min(1, 'Informe a categoria.').max(60, 'A categoria deve ter até 60 caracteres.').optional().default('Geral'),
  priceCents: z.number().int('Preço inválido.').min(0, 'O preço não pode ser negativo.').max(10_000_000),
  durationMin: z.number().int('Duração inválida.').min(10, 'Duração mínima de 10 minutos.').max(480, 'Duração máxima de 8 horas.'),
  imageUrl: imageUrlSchema,
});

export const barberServiceUpdateSchema = z.object({
  name: z.string().trim().min(2, 'Informe o nome do serviço.').max(90, 'O nome deve ter até 90 caracteres.'),
  description: z.string().trim().max(800, 'A descrição deve ter até 800 caracteres.').optional().default(''),
  category: z.string().trim().min(1, 'Informe a categoria.').max(60, 'A categoria deve ter até 60 caracteres.').optional().default('Geral'),
  imageUrl: imageUrlSchema,
  priceCents: z.number().int('Preço inválido.').min(0, 'O preço não pode ser negativo.').max(10_000_000),
  durationMin: z.number().int('Duração inválida.').min(10, 'Duração mínima de 10 minutos.').max(480, 'Duração máxima de 8 horas.'),
  visible: z.boolean().optional().default(true),
  active: z.boolean().optional().default(true),
});

export const barberServiceAddSchema = z.object({
  serviceId: uuidSchema,
});

export const barberPromotionSchema = z
  .object({
    enabled: z.boolean(),
    type: z.enum(['percent', 'fixed', 'price']).nullable().optional().default(null),
    value: z.number().int('Valor inválido.').min(0, 'O valor não pode ser negativo.').max(10_000_000).nullable().optional().default(null),
    startsAt: nullableDateTime.optional().default(null),
    endsAt: nullableDateTime.optional().default(null),
  })
  .superRefine((data, ctx) => {
    if (!data.enabled) return;
    if (!data.type) {
      ctx.addIssue({ code: 'custom', path: ['type'], message: 'Escolha o tipo de desconto.' });
    }
    if (data.value === null || data.value === undefined) {
      ctx.addIssue({ code: 'custom', path: ['value'], message: 'Informe o valor do desconto.' });
    }
    if (data.type === 'percent' && data.value !== null && data.value !== undefined && (data.value < 1 || data.value > 100)) {
      ctx.addIssue({ code: 'custom', path: ['value'], message: 'O percentual deve estar entre 1% e 100%.' });
    }
    if (data.type === 'fixed' && data.value !== null && data.value !== undefined && data.value < 1) {
      ctx.addIssue({ code: 'custom', path: ['value'], message: 'Informe um desconto em centavos maior que zero.' });
    }
    if (data.startsAt && data.endsAt && new Date(data.endsAt) <= new Date(data.startsAt)) {
      ctx.addIssue({ code: 'custom', path: ['endsAt'], message: 'O término deve ser posterior ao início.' });
    }
    if (data.endsAt && new Date(data.endsAt).getTime() <= Date.now()) {
      ctx.addIssue({ code: 'custom', path: ['endsAt'], message: 'O término da promoção deve estar no futuro.' });
    }
  });

export const barberGalleryCreateSchema = z.object({
  imageUrl: requiredImageUrl,
  description: z.string().trim().max(300, 'A descrição deve ter até 300 caracteres.').optional().default(''),
  category: z.string().trim().min(1, 'Informe a categoria.').max(60, 'A categoria deve ter até 60 caracteres.').optional().default('Geral'),
  featured: z.boolean().optional().default(false),
  visible: z.boolean().optional().default(true),
});

export const barberGalleryUpdateSchema = z.object({
  imageUrl: imageUrlSchema,
  description: z.string().trim().max(300, 'A descrição deve ter até 300 caracteres.').optional(),
  category: z.string().trim().min(1, 'Informe a categoria.').max(60, 'A categoria deve ter até 60 caracteres.').optional(),
  featured: z.boolean().optional(),
  visible: z.boolean().optional(),
  sortOrder: z.number().int().min(0).max(999).optional(),
  isProfilePhoto: z.boolean().optional(),
});

export const scheduleChangeRequestSchema = z
  .object({
    schedule: z.array(scheduleDaySchema).length(7, 'Envie os horários dos 7 dias da semana.'),
    reason: z.string().trim().min(3, 'Descreva o motivo da alteração.').max(500, 'O motivo deve ter até 500 caracteres.'),
  })
  .superRefine((data, ctx) => {
    const days = new Set(data.schedule.map((day) => day.weekday));
    if (days.size !== 7) {
      ctx.addIssue({ code: 'custom', path: ['schedule'], message: 'Informe exatamente um horário para cada dia da semana.' });
    }
  });
