'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import Link from 'next/link';
import {
  AlertCircle, ArrowLeft, BadgeCheck, CalendarDays, CalendarPlus, CheckCircle2, Clock, Copy, Download, Loader2, MapPin, MessageCircle, RefreshCw, Scissors, User, XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { BookingRescheduleModal } from './BookingRescheduleModal';
import { ApiClientError, apiFetch } from '@/lib/client-api';
import {
  STATUS_LABELS, formatBRL, formatDateLong, formatDuration, formatPhone, formatTime,
} from '@/lib/format';
import { fullAddress, whatsappHref } from '@/lib/links';
import type { Barber, PublicBooking, Settings } from '@/types';
import type { BookingPolicy } from '@/lib/bookings';

type Props = {
  code: string;
  justCreated: boolean;
  defaultContact?: string | null;
  settings: Settings;
  barbers: Barber[];
  todayStr: string;
  maxDateStr: string;
};

const STATUS_STYLE: Record<string, string> = {
  scheduled: 'border-amber-200 bg-amber-50 text-amber-800',
  confirmed: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  in_progress: 'border-sky-200 bg-sky-50 text-sky-800',
  completed: 'border-ink/15 bg-ink/[0.05] text-ink/70',
  cancelled: 'border-red-200 bg-red-50 text-red-700',
  no_show: 'border-orange-200 bg-orange-50 text-orange-700',
};

function icsDate(iso: string) {
  return new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

function escapeIcs(text: string) {
  return text.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
}

function downloadIcs(booking: PublicBooking, settings: Settings) {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Vertice Barbearia//Agendamento//PT-BR',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:${booking.code}@vertice.barbearia`,
    `DTSTAMP:${icsDate(new Date().toISOString())}`,
    `DTSTART:${icsDate(booking.startsAt)}`,
    `DTEND:${icsDate(booking.endsAt)}`,
    `SUMMARY:${escapeIcs(`${settings.businessName} — ${booking.serviceName}`)}`,
    `DESCRIPTION:${escapeIcs(`Código ${booking.code} · Profissional: ${booking.barberName}`)}`,
    `LOCATION:${escapeIcs(fullAddress(settings))}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  const blob = new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `vertice-${booking.code}.ics`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function googleCalendarUrl(booking: PublicBooking, settings: Settings) {
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: `${settings.businessName} — ${booking.serviceName}`,
    dates: `${icsDate(booking.startsAt)}/${icsDate(booking.endsAt)}`,
    details: `Código ${booking.code} · Profissional: ${booking.barberName}`,
    location: fullAddress(settings),
    ctz: settings.timezone,
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

export function BookingManager({ code, justCreated, defaultContact, settings, barbers, todayStr, maxDateStr }: Props) {
  const tz = settings.timezone;
  const [booking, setBooking] = useState<PublicBooking | null>(null);
  const [policy, setPolicy] = useState<BookingPolicy | null>(null);
  const [contactUsed, setContactUsed] = useState<string>('');
  const [contactInput, setContactInput] = useState('');
  const [checking, setChecking] = useState(true);
  const [gateLoading, setGateLoading] = useState(false);
  const [gateError, setGateError] = useState<string | null>(null);

  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [rescheduleOpen, setRescheduleOpen] = useState(false);
  const [showCelebration, setShowCelebration] = useState(justCreated);

  const lookup = useCallback(async (contact: string, silent: boolean) => {
    const trimmed = contact.trim();
    if (trimmed.length < 5) {
      if (!silent) setGateError('Informe o e-mail ou telefone usado na reserva.');
      return;
    }
    if (silent) setChecking(true);
    else setGateLoading(true);
    setGateError(null);
    try {
      const result = await apiFetch<{ booking: PublicBooking; policy: BookingPolicy }>('/api/bookings/lookup', {
        method: 'POST',
        body: { code, contact: trimmed },
      });
      setBooking(result.booking);
      setPolicy(result.policy);
      setContactUsed(trimmed);
      setContactInput(trimmed);
    } catch (error) {
      const message = error instanceof ApiClientError
        ? error.message
        : 'Não foi possível consultar a reserva agora. Tente novamente.';
      if (!silent) setGateError(message);
    } finally {
      setChecking(false);
      setGateLoading(false);
    }
  }, [code]);

  useEffect(() => {
    let candidate = '';
    try {
      candidate = sessionStorage.getItem(`vertice_contact_${code}`) ?? '';
    } catch {
      candidate = '';
    }
    if (!candidate) candidate = defaultContact ?? '';
    if (candidate) {
      setContactInput(candidate);
      void lookup(candidate, true);
    } else {
      setChecking(false);
    }
  }, [code, defaultContact, lookup]);

  function handleGateSubmit(event: FormEvent) {
    event.preventDefault();
    if (gateLoading) return;
    void lookup(contactInput, false);
  }

  async function handleCopyCode() {
    try {
      await navigator.clipboard.writeText(code);
      toast.success('Código copiado.');
    } catch {
      toast.error('Não foi possível copiar. Selecione o código manualmente.');
    }
  }

  async function handleCancel() {
    if (!booking || cancelling) return;
    setCancelling(true);
    setCancelError(null);
    try {
      await apiFetch('/api/bookings/cancel', {
        method: 'POST',
        body: { code: booking.code, contact: contactUsed, reason: cancelReason.trim() || undefined },
      });
      toast.success('Agendamento cancelado.');
      setCancelOpen(false);
      setCancelReason('');
      setShowCelebration(false);
      await lookup(contactUsed, true);
    } catch (error) {
      const message = error instanceof ApiClientError ? error.message : 'Não foi possível cancelar agora. Tente novamente.';
      setCancelError(message);
    } finally {
      setCancelling(false);
    }
  }

  const active = booking ? booking.status === 'scheduled' || booking.status === 'confirmed' : false;
  const whatsappMessage = useMemo(() => {
    if (!booking) return '';
    return `Oi! Queria falar sobre meu agendamento ${booking.code} — ${booking.serviceName} em ${formatDateLong(booking.startsAt, tz)} às ${formatTime(booking.startsAt, tz)}.`;
  }, [booking, tz]);

  return (
    <div className="mx-auto max-w-5xl">
      {checking ? (
        <div className="rounded-[28px] border border-ink/10 bg-white/55 p-6 sm:p-9" aria-busy="true" aria-label="Consultando reserva">
          <div className="h-5 w-32 animate-pulse rounded-full bg-ink/[0.07]" />
          <div className="mt-5 h-12 w-2/3 animate-pulse rounded-2xl bg-ink/[0.07]" />
          <div className="mt-8 grid gap-4 sm:grid-cols-2">
            <div className="h-24 animate-pulse rounded-2xl bg-ink/[0.05]" />
            <div className="h-24 animate-pulse rounded-2xl bg-ink/[0.05]" />
          </div>
        </div>
      ) : !booking || !policy ? (
        <div className="mx-auto max-w-md rounded-[28px] border border-ink/10 bg-white/60 p-7 sm:p-9">
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-ink text-paper">
            <BadgeCheck className="h-5 w-5" strokeWidth={1.8} />
          </span>
          <h2 className="mt-5 text-[26px] font-semibold tracking-[-0.04em] text-ink">Confirme que é você</h2>
          <p className="mt-2 text-[13.5px] leading-relaxed text-ink/55">
            Para proteger seus dados, informe o e-mail ou telefone usado na reserva do código{' '}
            <strong className="font-semibold tracking-wide text-ink">{code}</strong>.
          </p>
          <form onSubmit={handleGateSubmit} className="mt-6 space-y-4" noValidate>
            <div>
              <label htmlFor="lookup-contact" className="field-label">E-mail ou telefone</label>
              <input
                id="lookup-contact"
                type="text"
                autoComplete="email"
                value={contactInput}
                onChange={(e) => setContactInput(e.target.value)}
                placeholder="voce@email.com ou (11) 99999-9999"
                className="field-input"
                aria-invalid={Boolean(gateError)}
              />
              {gateError ? (
                <p role="alert" className="mt-2 flex items-start gap-1.5 text-[12.5px] font-medium text-red-600">
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {gateError}
                </p>
              ) : null}
            </div>
            <Button type="submit" size="lg" disabled={gateLoading} className="w-full">
              {gateLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {gateLoading ? 'Consultando…' : 'Consultar minha reserva'}
            </Button>
          </form>
          <p className="mt-5 text-center text-[12px] text-ink/45">
            É da barbearia ou precisa de ajuda?{' '}
            <Link href="/meu-agendamento" className="font-semibold text-copper-deep underline-offset-2 hover:underline">Voltar à consulta</Link>
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {showCelebration && active ? (
            <div className="flex flex-col gap-4 rounded-[26px] border border-copper/35 bg-copper/[0.10] p-6 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-4">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-ink text-copper-soft">
                  <CheckCircle2 className="h-5 w-5" strokeWidth={1.9} />
                </span>
                <div>
                  <p className="text-[17px] font-semibold tracking-[-0.025em] text-ink">
                    {booking.status === 'confirmed' ? 'Horário reservado e confirmado!' : 'Horário reservado! Aguardando confirmação da barbearia.'}
                  </p>
                  <p className="mt-1 max-w-xl text-[13px] leading-relaxed text-ink/60">
                    Guarde o código <strong className="font-semibold tracking-wide text-ink">{booking.code}</strong> e o contato informado ({booking.clientEmail ?? formatPhone(booking.clientPhone)}) para consultar, reagendar ou cancelar quando precisar.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowCelebration(false)}
                className="shrink-0 self-start text-[12px] font-semibold text-ink/45 underline-offset-2 hover:text-ink hover:underline sm:self-center"
              >
                Fechar aviso
              </button>
            </div>
          ) : null}

          <div className="grid gap-6 lg:grid-cols-12">
            {/* Detalhes */}
            <div className="lg:col-span-8">
              <div className="overflow-hidden rounded-[28px] border border-ink/10 bg-white/60">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink/10 px-6 py-5 sm:px-8">
                  <div className="flex items-center gap-3">
                    <span className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11.5px] font-bold ${STATUS_STYLE[booking.status] ?? 'border-ink/10 bg-ink/5 text-ink/70'}`}>
                      {STATUS_LABELS[booking.status] ?? booking.status}
                    </span>
                    <span className="text-[12px] text-ink/40">Reserva feita em {formatDateLong(booking.createdAt, tz)}</span>
                  </div>
                  <button
                    type="button"
                    onClick={handleCopyCode}
                    className="inline-flex items-center gap-2 rounded-full border border-ink/12 px-3.5 py-1.5 text-[12px] font-semibold text-ink/70 transition-colors hover:border-ink/35 hover:text-ink"
                    title="Copiar código da reserva"
                  >
                    Código <span className="font-bold tracking-[0.12em] text-ink">{booking.code}</span>
                    <Copy className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="px-6 py-7 sm:px-8">
                  <p className="kicker text-copper-deep">Seu horário</p>
                  <h2 className="mt-2.5 text-[clamp(1.7rem,4vw,2.5rem)] font-semibold leading-[1.05] tracking-[-0.045em] text-ink">
                    {formatDateLong(booking.startsAt, tz)}
                  </h2>
                  <p className="mt-1 text-[19px] font-semibold text-copper-deep">
                    {formatTime(booking.startsAt, tz)} <span className="text-[13px] font-medium text-ink/40">até {formatTime(booking.endsAt, tz)}</span>
                  </p>

                  <dl className="mt-8 grid gap-px overflow-hidden rounded-2xl border border-ink/10 bg-ink/10 sm:grid-cols-2">
                    <div className="bg-paper px-5 py-4">
                      <dt className="flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-[0.16em] text-ink/40">
                        <Scissors className="h-3.5 w-3.5" /> Serviço
                      </dt>
                      <dd className="mt-1.5 text-[15px] font-semibold tracking-[-0.015em] text-ink">{booking.serviceName}</dd>
                      <dd className="mt-0.5 text-[12.5px] text-ink/50">{formatDuration(booking.serviceDurationMin)}</dd>
                    </div>
                    <div className="bg-paper px-5 py-4">
                      <dt className="flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-[0.16em] text-ink/40">
                        <User className="h-3.5 w-3.5" /> Profissional
                      </dt>
                      <dd className="mt-1.5 text-[15px] font-semibold tracking-[-0.015em] text-ink">{booking.barberName}</dd>
                      <dd className="mt-0.5 text-[12.5px] text-ink/50">Profissional</dd>
                    </div>
                    <div className="bg-paper px-5 py-4">
                      <dt className="text-[10.5px] font-bold uppercase tracking-[0.16em] text-ink/40">Cliente</dt>
                      <dd className="mt-1.5 text-[15px] font-semibold tracking-[-0.015em] text-ink">{booking.clientName}</dd>
                      <dd className="mt-0.5 text-[12.5px] text-ink/50">{booking.clientEmail ?? ''}{booking.clientEmail && booking.clientPhone ? ' · ' : ''}{booking.clientPhone ? formatPhone(booking.clientPhone) : ''}</dd>
                    </div>
                    <div className="bg-paper px-5 py-4">
                      <dt className="text-[10.5px] font-bold uppercase tracking-[0.16em] text-ink/40">Valor do serviço</dt>
                      <dd className="mt-1.5 text-[15px] font-semibold tracking-[-0.015em] text-ink tabular-nums">{formatBRL(booking.priceCents)}</dd>
                      <dd className="mt-0.5 text-[12.5px] text-ink/50">Pago presencialmente na barbearia</dd>
                    </div>
                  </dl>

                  {booking.notes ? (
                    <div className="mt-5 rounded-2xl bg-bone px-4 py-3.5">
                      <p className="text-[10.5px] font-bold uppercase tracking-[0.16em] text-ink/40">Suas observações</p>
                      <p className="mt-1 whitespace-pre-line text-[13.5px] leading-relaxed text-ink/70">{booking.notes}</p>
                    </div>
                  ) : null}

                  <div className="mt-6 flex items-start gap-3 rounded-2xl border border-ink/10 px-4 py-3.5">
                    <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-copper-deep" strokeWidth={1.8} />
                    <div>
                      <p className="text-[12.5px] font-semibold text-ink">{settings.businessName}</p>
                      <p className="mt-0.5 text-[12.5px] leading-relaxed text-ink/55">{fullAddress(settings) || 'Endereço disponível no site'}</p>
                    </div>
                  </div>

                  {!active ? (
                    <div className={`mt-6 rounded-2xl border px-4 py-4 text-[13px] leading-relaxed ${booking.status === 'cancelled' ? 'border-red-200 bg-red-50 text-red-800' : 'border-ink/10 bg-ink/[0.03] text-ink/65'}`}>
                      {booking.status === 'cancelled'
                        ? 'Este agendamento foi cancelado. Se quiser marcar um novo horário, é só voltar ao agendamento online.'
                        : booking.status === 'completed'
                          ? 'Atendimento concluído. Valeu pela visita e até a próxima!'
                          : booking.status === 'no_show'
                            ? 'Este horário foi registrado como não comparecimento. Fale com a barbearia se precisar de ajuda.'
                            : 'Este atendimento está em andamento.'}
                    </div>
                  ) : null}
                </div>
              </div>
            </div>

            {/* Ações e política */}
            <aside className="space-y-4 lg:col-span-4">
              <div className="rounded-[26px] bg-graphite p-6 text-paper">
                <p className="kicker text-copper-soft">Adicionar à agenda</p>
                <div className="mt-4 space-y-2.5">
                  <a
                    href={googleCalendarUrl(booking, settings)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex h-11 w-full items-center justify-center gap-2 rounded-full bg-paper text-[13px] font-semibold text-ink transition-colors hover:bg-white"
                  >
                    <CalendarPlus className="h-4 w-4" /> Google Agenda
                  </a>
                  <button
                    type="button"
                    onClick={() => downloadIcs(booking, settings)}
                    className="flex h-11 w-full items-center justify-center gap-2 rounded-full border border-white/18 text-[13px] font-semibold text-white/85 transition-colors hover:border-copper-soft hover:text-copper-soft"
                  >
                    <Download className="h-4 w-4" /> Baixar arquivo .ics
                  </button>
                  {settings.whatsapp ? (
                    <a
                      href={whatsappHref(settings.whatsapp, whatsappMessage)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex h-11 w-full items-center justify-center gap-2 rounded-full bg-copper text-[13px] font-bold text-ink transition-colors hover:bg-copper-soft"
                    >
                      <MessageCircle className="h-4 w-4" /> Falar com a barbearia
                    </a>
                  ) : null}
                </div>
              </div>

              <div className="rounded-[26px] border border-ink/10 bg-white/60 p-6">
                <p className="kicker text-ink/40">Gerenciar reserva</p>

                {active ? (
                  <div className="mt-4 space-y-4">
                    <div className="flex items-start gap-2.5 text-[12.5px] leading-relaxed text-ink/60">
                      <Clock className="mt-0.5 h-4 w-4 shrink-0 text-copper-deep" strokeWidth={1.8} />
                      <p>
                        Reagendamento até <strong className="font-semibold text-ink/80">{formatDateLong(policy.rescheduleDeadline, tz)} às {formatTime(policy.rescheduleDeadline, tz)}</strong>.
                        Cancelamento até <strong className="font-semibold text-ink/80">{formatDateLong(policy.cancelDeadline, tz)} às {formatTime(policy.cancelDeadline, tz)}</strong>.
                      </p>
                    </div>

                    <Button
                      type="button"
                      variant="dark"
                      className="w-full"
                      disabled={!policy.canReschedule}
                      onClick={() => setRescheduleOpen(true)}
                    >
                      <RefreshCw className="h-4 w-4" /> Reagendar horário
                    </Button>
                    {!policy.canReschedule ? (
                      <p className="-mt-1 text-[11.5px] leading-relaxed text-ink/45">
                        O prazo de {settings.rescheduleHours}h para reagendar já passou. Fale com a barbearia para verificar a possibilidade.
                      </p>
                    ) : null}

                    <Button
                      type="button"
                      variant="outline-dark"
                      className="w-full"
                      disabled={!policy.canCancel}
                      onClick={() => {
                        setCancelError(null);
                        setCancelOpen(true);
                      }}
                    >
                      <XCircle className="h-4 w-4" /> Cancelar agendamento
                    </Button>
                    {!policy.canCancel ? (
                      <p className="-mt-1 text-[11.5px] leading-relaxed text-ink/45">
                        O prazo de {settings.cancellationHours}h para cancelar já passou. Fale com a barbearia para verificar a possibilidade.
                      </p>
                    ) : null}
                  </div>
                ) : (
                  <div className="mt-3">
                    <p className="text-[13px] leading-relaxed text-ink/55">
                      Esta reserva não está mais ativa. Para marcar outro horário, use a agenda online.
                    </p>
                    <Button href="/agendar" variant="dark" className="mt-4 w-full">
                      <CalendarDays className="h-4 w-4" /> Agendar novo horário
                    </Button>
                  </div>
                )}

                <div className="mt-5 border-t border-ink/10 pt-4">
                  <Link href="/minha-conta" className="link-line text-[12.5px] font-semibold text-ink/65 hover:text-ink">
                    Ver todas as minhas reservas
                  </Link>
                </div>
              </div>
            </aside>
          </div>
        </div>
      )}

      <div className="mt-8">
        <Link href="/" className="inline-flex items-center gap-2 text-[13px] font-semibold text-ink/55 transition-colors hover:text-ink">
          <ArrowLeft className="h-4 w-4" /> Voltar para o início
        </Link>
      </div>

      {booking && policy ? (
        <>
          <ConfirmDialog
            open={cancelOpen}
            title="Cancelar este agendamento?"
            description={
              <>
                O horário de <strong className="font-semibold text-ink">{formatDateLong(booking.startsAt, tz)} às {formatTime(booking.startsAt, tz)}</strong> com {booking.barberName} será liberado para outros clientes. Essa ação não pode ser desfeita.
              </>
            }
            confirmLabel={cancelling ? 'Cancelando…' : 'Sim, cancelar'}
            cancelLabel="Manter agendamento"
            loading={cancelling}
            error={cancelError}
            onConfirm={handleCancel}
            onClose={() => {
              setCancelOpen(false);
              setCancelError(null);
            }}
          >
            <div>
              <label htmlFor="cancel-reason" className="field-label">Motivo <span className="font-normal normal-case tracking-normal text-ink/35">(opcional)</span></label>
              <textarea
                id="cancel-reason"
                rows={2}
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                maxLength={300}
                placeholder="Conte rapidamente o que aconteceu, se quiser."
                className="field-input resize-none"
              />
            </div>
          </ConfirmDialog>

          <BookingRescheduleModal
            open={rescheduleOpen}
            onClose={() => setRescheduleOpen(false)}
            mode="public"
            booking={booking}
            barbers={barbers}
            timezone={tz}
            todayStr={todayStr}
            maxDateStr={maxDateStr}
            contact={contactUsed}
            onDone={(result) => {
              setBooking(result.booking);
              setPolicy(result.policy);
            }}
          />
        </>
      ) : null}
    </div>
  );
}
