'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle, CalendarClock, Check, Clock, Loader2, Mail, Phone, RotateCcw, UserX, Wallet, X,
} from 'lucide-react';
import { toast } from 'sonner';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Field, FormError, PaymentPill, StatusBadge } from '@/components/admin/AdminUI';
import { PaymentModal, type PayableAppointment } from '@/components/admin/PaymentModal';
import { ApiClientError, apiFetch } from '@/lib/client-api';
import {
  PAYMENT_METHOD_LABELS, STATUS_LABELS, dateStrInTz, dateStrToLong, formatBRL, formatDateTime, formatDuration, formatPhone, formatTime,
} from '@/lib/format';
import type { AdminAppointment } from '@/types/admin';
import type { AvailabilityResult, AppointmentStatus } from '@/types';
import {
  CLOSED_REASON_MESSAGES, activeBarbersForService, type BarberOption, type ServiceOption,
} from './appointment-options';

type DetailModalProps = {
  open: boolean;
  appointment: AdminAppointment | null;
  onClose: () => void;
  onUpdated: (appointment: AdminAppointment) => void;
  services: ServiceOption[];
  barbers: BarberOption[];
  timezone: string;
};

const SOURCE_LABELS: Record<string, string> = {
  online: 'Agendamento online',
  admin: 'Painel administrativo',
  barber: 'Painel do profissional',
  client: 'Área do cliente',
};

const QUICK_STATUSES: Record<string, Array<{ label: string; next: AppointmentStatus; variant: 'copper' | 'dark' | 'outline-dark' }>> = {
  scheduled: [
    { label: 'Confirmar', next: 'confirmed', variant: 'dark' },
    { label: 'Iniciar atendimento', next: 'in_progress', variant: 'outline-dark' },
    { label: 'Concluir', next: 'completed', variant: 'outline-dark' },
  ],
  confirmed: [
    { label: 'Iniciar atendimento', next: 'in_progress', variant: 'dark' },
    { label: 'Concluir', next: 'completed', variant: 'outline-dark' },
  ],
  in_progress: [
    { label: 'Concluir atendimento', next: 'completed', variant: 'copper' },
  ],
  completed: [],
  cancelled: [
    { label: 'Reabrir como agendado', next: 'scheduled', variant: 'outline-dark' },
  ],
  no_show: [
    { label: 'Reabrir como agendado', next: 'scheduled', variant: 'outline-dark' },
  ],
};

const PERIODS: Array<{ key: 'morning' | 'afternoon' | 'evening'; label: string }> = [
  { key: 'morning', label: 'Manhã' },
  { key: 'afternoon', label: 'Tarde' },
  { key: 'evening', label: 'Noite' },
];

export function AppointmentDetailModal({
  open, appointment, onClose, onUpdated, services, barbers, timezone,
}: DetailModalProps) {
  const [pending, setPending] = useState<string | null>(null);
  const [notesDraft, setNotesDraft] = useState('');
  const [internalDraft, setInternalDraft] = useState('');
  const [savingNotes, setSavingNotes] = useState(false);

  const [dialog, setDialog] = useState<'cancel' | 'no_show' | null>(null);
  const [reason, setReason] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [dialogLoading, setDialogLoading] = useState(false);

  const [rescheduleOpen, setRescheduleOpen] = useState(false);
  const [rServiceId, setRServiceId] = useState('');
  const [rBarberId, setRBarberId] = useState('');
  const [rDate, setRDate] = useState('');
  const [rTime, setRTime] = useState('');
  const [rAvailability, setRAvailability] = useState<AvailabilityResult | null>(null);
  const [rLoading, setRLoading] = useState(false);
  const [rError, setRError] = useState<string | null>(null);
  const [rFieldErrors, setRFieldErrors] = useState<Record<string, string>>({});
  const [rSaving, setRSaving] = useState(false);

  const [paymentOpen, setPaymentOpen] = useState(false);

  const appointmentId = appointment?.id ?? null;
  const appointmentNotes = appointment?.notes ?? '';
  const appointmentInternal = appointment?.internalNotes ?? '';

  useEffect(() => {
    if (!open) return;
    setNotesDraft(appointmentNotes);
    setInternalDraft(appointmentInternal);
    setRescheduleOpen(false);
    setDialog(null);
    setReason('');
    setActionError(null);
    setPending(null);
    setPaymentOpen(false);
    setRFieldErrors({});
    setRError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, appointmentId, appointmentNotes, appointmentInternal]);

  const todayStr = useMemo(() => dateStrInTz(new Date(), timezone), [timezone]);
  const activeServices = useMemo(() => services.filter((service) => service.active), [services]);
  const rBarbers = useMemo(() => activeBarbersForService(barbers, rServiceId), [barbers, rServiceId]);

  useEffect(() => {
    if (!rescheduleOpen) return;
    if (rBarberId && !rBarbers.some((barber) => barber.id === rBarberId)) {
      setRBarberId(rBarbers.length === 1 ? rBarbers[0].id : '');
    }
  }, [rBarbers, rBarberId, rescheduleOpen]);

  useEffect(() => {
    if (!rescheduleOpen || !appointment || !rServiceId || !rBarberId || !rDate) {
      setRAvailability(null);
      return;
    }
    let cancelled = false;
    setRLoading(true);
    setRError(null);
    apiFetch<AvailabilityResult>(
      `/api/admin/availability?serviceId=${rServiceId}&barberId=${rBarberId}&date=${rDate}&excludeId=${appointment.id}`,
    )
      .then((result) => {
        if (cancelled) return;
        setRAvailability(result);
        setRTime((current) => (result.slots.some((slot) => slot.time === current) ? current : ''));
      })
      .catch((err) => {
        if (cancelled) return;
        setRAvailability(null);
        setRError(err instanceof ApiClientError ? err.message : 'Não foi possível consultar os horários.');
      })
      .finally(() => {
        if (!cancelled) setRLoading(false);
      });
    return () => { cancelled = true; };
  }, [rescheduleOpen, appointment, rServiceId, rBarberId, rDate]);

  const patchAppointment = useCallback(async (body: Record<string, unknown>, successMessage: string, pendingKey = 'status') => {
    if (!appointment) return false;
    setPending(pendingKey);
    try {
      const result = await apiFetch<{ appointment: AdminAppointment }>(`/api/admin/appointments/${appointment.id}`, {
        method: 'PATCH',
        body,
      });
      toast.success(successMessage);
      onUpdated(result.appointment);
      return true;
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Não foi possível atualizar o agendamento.');
      return false;
    } finally {
      setPending(null);
    }
  }, [appointment, onUpdated]);

  if (!appointment) {
    return <Modal open={open} onClose={onClose} title="Agendamento" size="lg"><div /></Modal>;
  }

  const isActive = ['scheduled', 'confirmed', 'in_progress'].includes(appointment.status);
  const quickActions = QUICK_STATUSES[appointment.status] ?? [];
  const closedRescheduleMessage = rAvailability?.closed ? (CLOSED_REASON_MESSAGES[rAvailability.reason ?? ''] ?? 'Data indisponível para este profissional.') : null;
  const rSlots = rAvailability?.slots ?? [];
  const notesDirty = notesDraft !== appointmentNotes || internalDraft !== appointmentInternal;

  const payable: PayableAppointment = {
    id: appointment.id,
    code: appointment.code,
    clientName: appointment.clientName,
    serviceName: appointment.serviceName,
    barberName: appointment.barberName,
    priceCents: appointment.priceCents,
    startsAt: appointment.startsAt,
  };

  function openReschedule() {
    if (!appointment) return;
    setRServiceId(appointment.serviceId);
    setRBarberId(appointment.barberId);
    setRDate(dateStrInTz(appointment.startsAt, timezone) < todayStr ? todayStr : dateStrInTz(appointment.startsAt, timezone));
    setRTime('');
    setRFieldErrors({});
    setRError(null);
    setRescheduleOpen(true);
  }

  async function handleSaveNotes() {
    setSavingNotes(true);
    try {
      const okSaved = await patchAppointment(
        { notes: notesDraft, internalNotes: internalDraft },
        'Observações salvas.',
        'notes',
      );
      if (!okSaved) setNotesDraft(appointmentNotes);
    } finally {
      setSavingNotes(false);
    }
  }

  async function handleDialogConfirm() {
    if (!appointment || !dialog) return;
    setDialogLoading(true);
    setActionError(null);
    try {
      const body: Record<string, unknown> = dialog === 'cancel'
        ? { status: 'cancelled', cancellationReason: reason.trim() || 'Cancelado pelo painel administrativo' }
        : { status: 'no_show', ...(reason.trim() ? { cancellationReason: reason.trim() } : {}) };
      const result = await apiFetch<{ appointment: AdminAppointment }>(`/api/admin/appointments/${appointment.id}`, {
        method: 'PATCH',
        body,
      });
      toast.success(dialog === 'cancel' ? 'Agendamento cancelado. O horário foi liberado na agenda.' : 'Agendamento marcado como não compareceu.');
      onUpdated(result.appointment);
      setDialog(null);
      setReason('');
    } catch (err) {
      setActionError(err instanceof ApiClientError ? err.message : 'Não foi possível concluir a ação.');
    } finally {
      setDialogLoading(false);
    }
  }

  async function handleReschedule() {
    if (!appointment) return;
    const errors: Record<string, string> = {};
    if (!rServiceId) errors.serviceId = 'Selecione o serviço.';
    if (!rBarberId) errors.barberId = 'Selecione o profissional.';
    if (!rDate) errors.date = 'Informe a data.';
    if (!rTime) errors.time = 'Selecione um horário disponível.';
    if (Object.keys(errors).length) {
      setRFieldErrors(errors);
      return;
    }
    setRSaving(true);
    setRFieldErrors({});
    try {
      const result = await apiFetch<{ appointment: AdminAppointment }>(`/api/admin/appointments/${appointment.id}`, {
        method: 'PATCH',
        body: { serviceId: rServiceId, barberId: rBarberId, date: rDate, time: rTime },
      });
      toast.success('Agendamento reagendado. O novo horário já está reservado.');
      onUpdated(result.appointment);
      setRescheduleOpen(false);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setRFieldErrors(err.fieldErrors);
        if (Object.keys(err.fieldErrors).length === 0) setRError(err.message);
      } else {
        setRError('Não foi possível reagendar.');
      }
    } finally {
      setRSaving(false);
    }
  }

  async function refreshAfterPayment() {
    if (!appointment) return;
    try {
      const result = await apiFetch<{ appointment: AdminAppointment }>(`/api/admin/appointments/${appointment.id}`);
      onUpdated(result.appointment);
    } catch {
      toast.info('Pagamento registrado. Feche e reabra o agendamento para ver os detalhes atualizados.');
    }
  }

  return (
    <>
      <Modal
        open={open}
        onClose={() => { if (!pending && !rSaving) onClose(); }}
        title={appointment.clientName}
        description={`Código ${appointment.code} · ${SOURCE_LABELS[appointment.source] ?? appointment.source}`}
        size="lg"
        footer={<Button type="button" variant="ghost" onClick={onClose}>Fechar</Button>}
      >
        <div className="space-y-5">
          {/* Resumo */}
          <div className="rounded-2xl border border-ink/[0.08] bg-bone/40 p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-[18px] font-semibold leading-tight tracking-[-0.02em] text-ink">{appointment.serviceName}</p>
                <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] text-ink/55">
                  <CalendarClock className="h-3.5 w-3.5 text-ink/35" />
                  {dateStrToLong(dateStrInTz(appointment.startsAt, timezone))}
                  <span className="text-ink/30">·</span>
                  <Clock className="h-3.5 w-3.5 text-ink/35" />
                  {formatTime(appointment.startsAt, timezone)} – {formatTime(appointment.endsAt, timezone)}
                  <span className="text-ink/30">·</span>
                  {formatDuration(appointment.durationMin)}
                </p>
                <p className="mt-1 text-[12.5px] text-ink/55">
                  Profissional: <strong className="font-semibold text-ink/75">{appointment.barberName}</strong>
                  <span className="mx-2 text-ink/25">|</span>
                  Valor: <strong className="font-semibold text-ink/75">{formatBRL(appointment.priceCents)}</strong>
                </p>
              </div>
              <div className="flex flex-col items-end gap-1.5">
                <StatusBadge status={appointment.status} />
                <PaymentPill status={appointment.paymentStatus} />
              </div>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1.5 border-t border-ink/[0.07] pt-3 text-[12px] text-ink/60">
              {appointment.clientPhone ? (
                <span className="inline-flex items-center gap-1.5"><Phone className="h-3.5 w-3.5 text-ink/35" />{formatPhone(appointment.clientPhone)}</span>
              ) : null}
              {appointment.clientEmail ? (
                <span className="inline-flex items-center gap-1.5"><Mail className="h-3.5 w-3.5 text-ink/35" />{appointment.clientEmail}</span>
              ) : null}
              {!appointment.clientPhone && !appointment.clientEmail ? <span>Sem contato cadastrado</span> : null}
            </div>
          </div>

          {appointment.cancellationReason && (appointment.status === 'cancelled' || appointment.status === 'no_show') ? (
            <div className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-[12.5px] leading-relaxed text-red-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <p>
                <strong className="font-semibold">{appointment.status === 'cancelled' ? 'Motivo do cancelamento:' : 'Observação:'}</strong> {appointment.cancellationReason}
              </p>
            </div>
          ) : null}

          {/* Ações de status */}
          <div className="flex flex-wrap items-center gap-2">
            {quickActions.map((action) => (
              <Button
                key={action.next}
                type="button"
                size="sm"
                variant={action.variant}
                disabled={Boolean(pending)}
                onClick={() => void patchAppointment({ status: action.next }, `Status atualizado para “${STATUS_LABELS[action.next]}”.`)}
              >
                {pending === 'status' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                {action.label}
              </Button>
            ))}
            {isActive ? (
              <>
                <Button type="button" size="sm" variant="outline-dark" onClick={() => (rescheduleOpen ? setRescheduleOpen(false) : openReschedule())} disabled={Boolean(pending)}>
                  <RotateCcw className="h-3.5 w-3.5" />
                  {rescheduleOpen ? 'Fechar reagendamento' : 'Reagendar'}
                </Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => { setReason(''); setActionError(null); setDialog('no_show'); }} disabled={Boolean(pending)} className="text-orange-700! hover:bg-orange-50!">
                  <UserX className="h-3.5 w-3.5" />
                  Não compareceu
                </Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => { setReason(''); setActionError(null); setDialog('cancel'); }} disabled={Boolean(pending)} className="text-red-700! hover:bg-red-50!">
                  <X className="h-3.5 w-3.5" />
                  Cancelar agendamento
                </Button>
              </>
            ) : null}
          </div>

          {/* Pagamento */}
          {appointment.status === 'completed' ? (
            appointment.paymentStatus === 'paid' && appointment.paymentAmountCents !== null ? (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-[12.5px] text-emerald-900">
                <span className="inline-flex items-center gap-1.5 font-semibold"><Wallet className="h-4 w-4" />Pagamento registrado</span>
                <span>{formatBRL(appointment.paymentAmountCents)}</span>
                {appointment.paymentMethod ? <span>{PAYMENT_METHOD_LABELS[appointment.paymentMethod] ?? appointment.paymentMethod}</span> : null}
                {appointment.paymentPaidAt ? <span>em {formatDateTime(appointment.paymentPaidAt, timezone)}</span> : null}
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3">
                <div className="text-[12.5px] leading-relaxed text-amber-950/85">
                  <p className="font-semibold text-amber-950">
                    {appointment.paymentStatus === 'refunded' ? 'Pagamento estornado' : 'Atendimento concluído sem pagamento registrado'}
                  </p>
                  <p className="mt-0.5">
                    {appointment.paymentStatus === 'refunded'
                      ? 'O valor estornado não conta como faturamento. Registre um novo pagamento se necessário.'
                      : 'O valor só entra no faturamento depois que o pagamento for registrado.'}
                  </p>
                </div>
                <Button type="button" size="sm" variant="dark" onClick={() => setPaymentOpen(true)}>
                  <Wallet className="h-3.5 w-3.5" />
                  Registrar pagamento
                </Button>
              </div>
            )
          ) : null}

          {/* Reagendamento */}
          {rescheduleOpen && isActive ? (
            <div className="rounded-2xl border border-ink/[0.09] bg-white p-4 shadow-[0_1px_2px_rgba(9,9,10,0.03)]">
              <h3 className="text-[13.5px] font-semibold text-ink">Reagendar atendimento</h3>
              <p className="mt-0.5 text-[12px] text-ink/50">Escolha o novo serviço, profissional, data e horário. O horário atual é liberado automaticamente ao confirmar.</p>
              <div className="mt-3.5 grid gap-3.5 sm:grid-cols-3">
                <Field label="Serviço" htmlFor="res-svc" error={rFieldErrors.serviceId}>
                  <select
                    id="res-svc"
                    value={rServiceId}
                    onChange={(event) => { setRServiceId(event.target.value); setRTime(''); }}
                    className="field-input"
                  >
                    {activeServices.some((service) => service.id === rServiceId) ? null : (
                      <option value={rServiceId}>{appointment.serviceName} (atual)</option>
                    )}
                    {activeServices.map((service) => (
                      <option key={service.id} value={service.id}>{service.name} · {formatBRL(service.priceCents)}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Profissional" htmlFor="res-barber" error={rFieldErrors.barberId} hint={rBarbers.length === 0 ? 'Nenhum profissional ativo realiza este serviço.' : undefined}>
                  <select id="res-barber" value={rBarberId} onChange={(event) => { setRBarberId(event.target.value); setRTime(''); }} className="field-input">
                    <option value="">Selecione…</option>
                    {rBarbers.some((barber) => barber.id === rBarberId) ? null : (
                      <option value={rBarberId}>{appointment.barberName} (atual)</option>
                    )}
                    {rBarbers.map((barber) => (
                      <option key={barber.id} value={barber.id}>{barber.name}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Nova data" htmlFor="res-date" error={rFieldErrors.date}>
                  <input
                    id="res-date"
                    type="date"
                    value={rDate}
                    min={todayStr}
                    onChange={(event) => { setRDate(event.target.value); setRTime(''); }}
                    className="field-input"
                  />
                </Field>
              </div>

              <div className="mt-3.5">
                {rLoading ? (
                  <div className="flex items-center justify-center gap-2 rounded-xl border border-ink/[0.07] bg-bone/30 py-6 text-[12.5px] font-medium text-ink/50">
                    <Loader2 className="h-4 w-4 animate-spin text-copper" /> Consultando horários livres…
                  </div>
                ) : rError ? (
                  <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-[12.5px] font-medium text-red-700">{rError}</p>
                ) : closedRescheduleMessage ? (
                  <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-center text-[12.5px] font-medium text-amber-900">{closedRescheduleMessage}</p>
                ) : rSlots.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-ink/12 bg-bone/30 px-4 py-4 text-center text-[12.5px] text-ink/50">
                    {rServiceId && rBarberId && rDate ? 'Nenhum horário livre nesta data. Tente outra data ou profissional.' : 'Selecione serviço, profissional e data.'}
                  </p>
                ) : (
                  <div className="space-y-2.5 rounded-xl border border-ink/[0.07] bg-bone/25 p-3.5">
                    {PERIODS.map((period) => {
                      const periodSlots = rSlots.filter((slot) => slot.period === period.key);
                      if (!periodSlots.length) return null;
                      return (
                        <div key={period.key}>
                          <p className="mb-1.5 text-[10.5px] font-bold uppercase tracking-[0.14em] text-ink/40">{period.label}</p>
                          <div className="flex flex-wrap gap-1.5">
                            {periodSlots.map((slot) => {
                              const active = rTime === slot.time;
                              return (
                                <button
                                  key={slot.time}
                                  type="button"
                                  aria-pressed={active}
                                  onClick={() => setRTime(slot.time)}
                                  className={`h-9 min-w-[64px] rounded-lg px-2.5 text-[12.5px] font-semibold tabular-nums transition-colors ${active ? 'bg-copper text-ink shadow-sm' : 'bg-white text-ink/70 ring-1 ring-ink/10 hover:text-ink hover:ring-ink/35'}`}
                                >
                                  {slot.time}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
                {rFieldErrors.time ? <p className="mt-1.5 text-[12px] font-medium text-red-700">{rFieldErrors.time}</p> : null}
              </div>

              <div className="mt-4 flex justify-end gap-2">
                <Button type="button" size="sm" variant="ghost" onClick={() => setRescheduleOpen(false)} disabled={rSaving}>Voltar</Button>
                <Button type="button" size="sm" onClick={() => void handleReschedule()} disabled={rSaving || rLoading}>
                  {rSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                  Confirmar reagendamento
                </Button>
              </div>
            </div>
          ) : null}

          {/* Observações */}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Observações do cliente" htmlFor="det-notes">
              <textarea
                id="det-notes"
                value={notesDraft}
                onChange={(event) => setNotesDraft(event.target.value)}
                className="field-input min-h-[84px]"
                placeholder="Sem observações do cliente."
                maxLength={1000}
              />
            </Field>
            <Field label="Observações internas" htmlFor="det-internal" hint="Visível apenas para a equipe.">
              <textarea
                id="det-internal"
                value={internalDraft}
                onChange={(event) => setInternalDraft(event.target.value)}
                className="field-input min-h-[84px]"
                placeholder="Anote preferências, combinados e detalhes do atendimento."
                maxLength={2000}
              />
            </Field>
          </div>
          <div className="flex items-center justify-between gap-3">
            <p className="text-[11.5px] text-ink/45">
              Criado em {formatDateTime(appointment.createdAt, timezone)}
              {appointment.rescheduleCount > 0 ? ` · Reagendado ${appointment.rescheduleCount}x` : ''}
            </p>
            <Button type="button" size="sm" variant="outline-dark" onClick={() => void handleSaveNotes()} disabled={!notesDirty || savingNotes}>
              {savingNotes ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              Salvar observações
            </Button>
          </div>
        </div>
      </Modal>

      <PaymentModal
        open={paymentOpen}
        appointment={payable}
        timezone={timezone}
        onClose={() => setPaymentOpen(false)}
        onPaid={() => void refreshAfterPayment()}
      />

      <ConfirmDialog
        open={Boolean(dialog)}
        title={dialog === 'cancel' ? 'Cancelar agendamento' : 'Marcar como não compareceu'}
        description={
          dialog === 'cancel' ? (
            <>
              O agendamento de <strong className="font-semibold text-ink">{appointment.clientName}</strong> em {formatDateTime(appointment.startsAt, timezone)} será cancelado e o horário liberado na agenda.
            </>
          ) : (
            <>
              Confirmar que <strong className="font-semibold text-ink">{appointment.clientName}</strong> não compareceu ao atendimento de {formatDateTime(appointment.startsAt, timezone)}? O horário passado não é reaberto automaticamente.
            </>
          )
        }
        confirmLabel={dialog === 'cancel' ? 'Cancelar agendamento' : 'Marcar não compareceu'}
        cancelLabel="Voltar"
        tone="danger"
        loading={dialogLoading}
        error={actionError}
        onConfirm={() => void handleDialogConfirm()}
        onClose={() => { if (!dialogLoading) { setDialog(null); setActionError(null); } }}
      >
        <label className="block text-[12px] font-semibold text-ink/60" htmlFor="dialog-reason">
          {dialog === 'cancel' ? 'Motivo do cancelamento (opcional)' : 'Observação (opcional)'}
          <input
            id="dialog-reason"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            className="field-input mt-1.5"
            placeholder={dialog === 'cancel' ? 'Ex.: cliente pediu para remarcar por telefone' : 'Ex.: cliente não atendeu às ligações'}
            maxLength={300}
          />
        </label>
      </ConfirmDialog>
    </>
  );
}
