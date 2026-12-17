import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { ZodError, type ZodType } from 'zod';
import { ApiError, badRequest, unprocessable } from './errors';

export type RouteContext = { params?: Promise<Record<string, string>> };
type RouteHandler = (req: NextRequest, context: RouteContext) => Promise<Response>;

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export function ok<T>(data: T, init?: ResponseInit) {
  return NextResponse.json({ data }, init);
}

export function created<T>(data: T) {
  return NextResponse.json({ data }, { status: 201 });
}

// Tab, CR e LF continuam aceitos (comentários de avaliação podem ter quebras de linha);
// os demais caracteres de controle são rejeitados na entrada porque o PostgreSQL aborta
// a transação ao receber texto com byte nulo, o que viraria um erro 500 genérico.
const CONTROL_CHARS_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

function assertNoControlChars(value: unknown, depth = 0): void {
  if (depth > 6) throw badRequest('Os dados enviados têm estrutura demais.');
  if (typeof value === 'string') {
    if (CONTROL_CHARS_RE.test(value)) throw badRequest('Os campos enviados contêm caracteres inválidos.');
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) assertNoControlChars(item, depth + 1);
    return;
  }
  if (value && typeof value === 'object') {
    for (const nested of Object.values(value)) assertNoControlChars(nested, depth + 1);
  }
}

export function assertSameOrigin(req: NextRequest) {
  if (!MUTATING_METHODS.has(req.method)) return;
  if (req.headers.get('x-requested-with') !== 'vertice-web') {
    throw new ApiError(403, 'CSRF_HEADER_MISSING', 'Requisição bloqueada por política de origem.');
  }
  const host = req.headers.get('host');
  const origin = req.headers.get('origin');
  const referer = req.headers.get('referer');
  let sourceHost: string | null = null;
  try {
    if (origin) sourceHost = new URL(origin).host;
    else if (referer) sourceHost = new URL(referer).host;
  } catch {
    sourceHost = null;
  }
  if (!host || !sourceHost || host !== sourceHost) {
    throw new ApiError(403, 'CSRF_ORIGIN_MISMATCH', 'Origem da requisição não permitida.');
  }
}

export function route(handler: RouteHandler): RouteHandler {
  return async (req, context) => {
    try {
      assertSameOrigin(req);
      return await handler(req, context ?? {});
    } catch (error) {
      return errorResponse(error);
    }
  };
}

export function errorResponse(error: unknown): Response {
  if (error instanceof ApiError) {
    return NextResponse.json(
      { error: { code: error.code, message: error.message, ...(error.details ? { details: error.details } : {}) } },
      { status: error.status, headers: error.headers },
    );
  }
  if (error instanceof ZodError) {
    return validationResponse(error);
  }
  const pgError = error as { code?: string; constraint?: string; message?: string; detail?: string };
  if (pgError?.code === '23505') {
    return NextResponse.json(
      { error: { code: 'CONFLICT', message: 'Já existe um registro com estes dados.' } },
      { status: 409 },
    );
  }
  // Violação de RESTRICT: PostgreSQL 18+ devolve 23001, versões anteriores devolvem 23503.
  if (pgError?.code === '23503' || pgError?.code === '23001') {
    return NextResponse.json(
      {
        error: {
          code: 'IN_USE',
          message: 'Este registro está vinculado a outros dados e não pode ser excluído. Desative-o em vez de excluir.',
        },
      },
      { status: 409 },
    );
  }
  if (pgError?.code === '23514' || pgError?.code === '22023') {
    return NextResponse.json(
      { error: { code: 'INVALID_DATA', message: 'Os dados enviados não respeitam as regras do sistema.' } },
      { status: 422 },
    );
  }
  if (pgError?.code === '23P01') {
    return NextResponse.json(
      { error: { code: 'SLOT_CONFLICT', message: 'Já existe um agendamento neste horário para este profissional.' } },
      { status: 409 },
    );
  }
  if ((pgError?.code === 'P0001' || pgError?.code === 'P0002') && pgError.message) {
    const known: Record<string, { status: number; code: string; message: string }> = {
      slot_conflict: { status: 409, code: 'SLOT_CONFLICT', message: 'Esse horário acabou de ser reservado. Escolha outro.' },
      slot_blocked: { status: 409, code: 'SLOT_BLOCKED', message: 'Esse horário está bloqueado na agenda do profissional.' },
      past_slot: { status: 422, code: 'PAST_SLOT', message: 'Não é possível agendar em um horário que já passou.' },
      out_of_hours: { status: 422, code: 'SLOT_UNAVAILABLE', message: 'Este horário está fora do expediente de atendimento. Escolha outro horário.' },
      not_cancellable: { status: 409, code: 'NOT_CANCELLABLE', message: 'Este agendamento não pode mais ser cancelado.' },
      not_reschedulable: { status: 409, code: 'NOT_RESCHEDULABLE', message: 'Este agendamento não pode mais ser reagendado.' },
      service_unavailable: { status: 422, code: 'SERVICE_UNAVAILABLE', message: 'Serviço indisponível.' },
      barber_unavailable: { status: 422, code: 'BARBER_UNAVAILABLE', message: 'Profissional indisponível.' },
      service_not_offered: { status: 422, code: 'SERVICE_NOT_OFFERED', message: 'Este profissional não realiza o serviço selecionado.' },
      client_not_found: { status: 404, code: 'CLIENT_NOT_FOUND', message: 'Cliente não encontrado.' },
      not_found: { status: 404, code: 'NOT_FOUND', message: 'Registro não encontrado.' },
      client_contact_required: { status: 422, code: 'INVALID_DATA', message: 'Informe o nome e ao menos um contato do cliente.' },
      insufficient_points: { status: 422, code: 'INSUFFICIENT_POINTS', message: 'Saldo de pontos insuficiente para esta recompensa.' },
      reward_unavailable: { status: 409, code: 'REWARD_UNAVAILABLE', message: 'Esta recompensa não está disponível para resgate.' },
      loyalty_disabled: { status: 422, code: 'LOYALTY_DISABLED', message: 'O programa de fidelidade está desativado no momento.' },
      forbidden: { status: 403, code: 'FORBIDDEN', message: 'Você não tem permissão para esta ação.' },
      already_reviewed: { status: 409, code: 'ALREADY_REVIEWED', message: 'Este atendimento já foi avaliado.' },
      appointment_not_completed: { status: 422, code: 'APPOINTMENT_NOT_COMPLETED', message: 'Só é possível avaliar atendimentos concluídos.' },
      redemption_not_active: { status: 409, code: 'REDEMPTION_NOT_ACTIVE', message: 'Este resgate não está mais ativo.' },
      invalid_adjustment: { status: 422, code: 'INVALID_DATA', message: 'Ajuste de pontos inválido.' },
      invalid_rating: { status: 422, code: 'INVALID_DATA', message: 'A nota deve estar entre 1 e 5 estrelas.' },
      invalid_comment: { status: 422, code: 'INVALID_DATA', message: 'O comentário deve ter entre 3 e 800 caracteres.' },
      invalid_reason: { status: 422, code: 'INVALID_DATA', message: 'Informe um motivo válido.' },
      review_immutable: { status: 422, code: 'REVIEW_IMMUTABLE', message: 'As notas e o comentário de uma avaliação não podem ser alterados.' },
      invalid_promo: { status: 422, code: 'INVALID_PROMO', message: 'Promoção inválida. Revise o tipo, o valor e o preço do serviço.' },
      invalid_promo_dates: { status: 422, code: 'INVALID_PROMO_DATES', message: 'As datas da promoção são inválidas. O término deve ser posterior ao início e ao momento atual.' },
      name_locked: { status: 422, code: 'NAME_LOCKED', message: 'O nome profissional está bloqueado pelo administrador e não pode ser alterado.' },
      permission_denied: { status: 403, code: 'PERMISSION_DENIED', message: 'Você não tem permissão para esta ação. Solicite ao administrador a liberação.' },
      service_has_appointments: { status: 409, code: 'SERVICE_HAS_APPOINTMENTS', message: 'Este serviço possui agendamentos futuros ativos e não pode ser removido. Desative-o temporariamente.' },
      gallery_limit_reached: { status: 409, code: 'GALLERY_LIMIT_REACHED', message: 'Limite de 24 fotografias na galeria atingido. Exclua uma imagem antes de adicionar outra.' },
      appointment_immutable: { status: 403, code: 'APPOINTMENT_IMMUTABLE', message: 'O profissional não pode alterar valores ou dados do agendamento.' },
      invalid_data: { status: 422, code: 'VALIDATION_ERROR', message: 'Os dados informados são inválidos.' },
      schedule_conflict: { status: 409, code: 'SCHEDULE_CONFLICT', message: 'A nova jornada entra em conflito com agendamentos existentes.' },
    };
    const mapped = known[pgError.message];
    if (mapped) {
      return NextResponse.json({ error: { code: mapped.code, message: mapped.message } }, { status: mapped.status });
    }
  }
  console.error('[api] erro não tratado:', error);
  return NextResponse.json(
    { error: { code: 'INTERNAL_ERROR', message: 'Não foi possível concluir a operação agora. Tente novamente.' } },
    { status: 500 },
  );
}

export async function parseBody<T>(req: NextRequest, schema: ZodType<T>): Promise<T> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    throw badRequest('Corpo da requisição inválido.');
  }
  assertNoControlChars(raw);
  const result = schema.safeParse(raw);
  if (!result.success) throw result.error;
  return result.data;
}

export function validationResponse(error: ZodError): Response {
  const fieldErrors: Record<string, string> = {};
  for (const issue of error.issues) {
    const path = issue.path.join('.') || '_form';
    if (!fieldErrors[path]) fieldErrors[path] = issue.message;
  }
  return NextResponse.json(
    {
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Revise os campos destacados e tente novamente.',
        details: { fieldErrors },
      },
    },
    { status: 422 },
  );
}

export function getSearchParams(req: NextRequest) {
  const params = new URL(req.url).searchParams;
  for (const [key, value] of params) {
    assertNoControlChars(key);
    assertNoControlChars(value);
  }
  return params;
}

export function paginationFrom(req: NextRequest, defaultSize = 20, maxSize = 100) {
  const params = getSearchParams(req);
  const page = Math.max(1, Number.parseInt(params.get('page') || '1', 10) || 1);
  const pageSize = Math.min(maxSize, Math.max(1, Number.parseInt(params.get('pageSize') || String(defaultSize), 10) || defaultSize));
  return { page, pageSize, offset: (page - 1) * pageSize };
}

export function clientIpFrom(req: NextRequest): string {
  // x-real-ip é definido pelo próprio host (Vercel/Next dev) e não pode ser forjado pelo cliente.
  const realIp = req.headers.get('x-real-ip')?.trim();
  if (realIp) return realIp.slice(0, 64);
  const hops = (req.headers.get('x-forwarded-for') ?? '')
    .split(',')
    .map((hop) => hop.trim())
    .filter(Boolean);
  // A entrada mais à esquerda vem do cliente; o proxy confiável anexa o IP real no final.
  return hops[hops.length - 1]?.slice(0, 64) || '127.0.0.1';
}
