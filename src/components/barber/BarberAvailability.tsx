'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import {
  AlertCircle, AlertTriangle, CalendarClock, CalendarOff, CheckCircle2, Clock3, Loader2, RefreshCw, Send,
  XCircle,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Modal } from '@/components/ui/Modal';
import { EmptyState, FormError, LoadingBlock, SectionCard, Field, Toggle } from '@/components/admin/AdminUI';
import { ApiClientError, apiFetch } from '@/lib/client-api';
import { WEEKDAYS, WEEKDAYS_SHORT, formatDateTime } from '@/lib/format';
import type { AvailabilityRequest, BarberPerformance } from '@/types/expansion';
import type { BarberPermissions, BarberSelfProfile, ScheduleChangeRequest } from '@/types/barber-management';
import type { ScheduleConflict } from '@/lib/barber-management';
import { PermissionBanner } from './shared';

const TYPE_LABEL: Record<AvailabilityRequest['type'], string> = {
  day_off: 'Folga',
  vacation: 'Férias',
  block: 'Bloqueio de horário',
};

const TYPE_HINT: Record<AvailabilityRequest['type'], string> = {
  day_off: 'Um dia ou período livre. Informe o início e o fim da folga.',
  vacation: 'Vários dias consecutivos de descanso. Informe o primeiro e o último dia.',
  block: 'Indisponibilidade pontual (compromisso, curso, exame etc.). Informe início e fim.',
};

const STATUS_STYLE: Record<string, string> = {
  pending: 'border-amber-200 bg-amber-50 text-amber-800',
  approved: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  rejected: 'border-red-200 bg-red-50 text-red-700',
  cancelled: 'border-ink/15 bg-ink/[0.05] text-ink/55',
};

const STATUS_LABEL: Record<string, string> = {
  pending: 'Pendente de aprovação',
  approved: 'Aprovada',
  rejected: 'Recusada',
  cancelled: 'Cancelada',
};

type DayForm = {
  weekday: number;
  isDayOff: boolean;
  startTime: string;
  endTime: string;
  breakStart: string;
  breakEnd: string;
};

function toLocalInput(date: Date) {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function scheduleToRows(schedule: BarberPerformance['barber']['schedule']): DayForm[] {
  const byDay = new Map(schedule.map((d) => [d.weekday, d]));
  return Array.from({ length: 7 }, (_, weekday) => {
    const d = byDay.get(weekday);
    return {
      weekday,
      isDayOff: d?.isDayOff ?? true,
      startTime: d?.startTime ?? '09:00',
      endTime: d?.endTime ?? '18:00',
      breakStart: d?.breakStart ?? '',
      breakEnd: d?.breakEnd ?? '',
    };
  });
}

function scheduleSummary(rows: DayForm[]) {
  return [...rows]
    .sort((a, b) => a.weekday - b.weekday)
    .map((d) => {
      if (d.isDayOff || !d.startTime || !d.endTime) return `${WEEKDAYS_SHORT[d.weekday]}: folga`;
      const brk = d.breakStart && d.breakEnd ? ` (pausa ${d.breakStart}-${d.breakEnd})` : '';
      return `${WEEKDAYS_SHORT[d.weekday]}: ${d.startTime}-${d.endTime}${brk}`;
    })
    .join(' · ');
}

export function BarberAvailability() {
  const [performance, setPerformance] = useState<BarberPerformance | null>(null);
  const [requests, setRequests] = useState<AvailabilityRequest[]>([]);
  const [permissions, setPermissions] = useState<BarberPermissions | null>(null);
  const [scheduleRequests, setScheduleRequests] = useState<ScheduleChangeRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [linked, setLinked] = useState(true);

  const [type, setType] = useState<AvailabilityRequest['type']>('day_off');
  const [startAt, setStartAt] = useState('');
  const [endAt, setEndAt] = useState('');
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const [cancelTarget, setCancelTarget] = useState<AvailabilityRequest | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);

  const [scheduleModalOpen, setScheduleModalOpen] = useState(false);
  const [scheduleRows, setScheduleRows] = useState<DayForm[]>([]);
  const [scheduleReason, setScheduleReason] = useState('');
  const [scheduleSaving, setScheduleSaving] = useState(false);
  const [scheduleError, setScheduleError] = useState<string | null>(null);
  const [scheduleConflicts, setScheduleConflicts] = useState<ScheduleConflict[]>([]);
  const [scheduleReasonError, setScheduleReasonError] = useState<string | null>(null);

  const [cancelScheduleTarget, setCancelScheduleTarget] = useState<ScheduleChangeRequest | null>(null);
  const [cancellingSchedule, setCancellingSchedule] = useState(false);
  const [cancelScheduleError, setCancelScheduleError] = useState<string | null>(null);

  const tz = performance?.timezone ?? 'America/Sao_Paulo';

  const load = useCallback(async (silent = false) => {
    if (silent) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const [perfRes, reqRes, profRes, schedRes] = await Promise.all([
        apiFetch<{ performance: BarberPerformance | null }>('/api/barber/performance'),
        apiFetch<{ requests: AvailabilityRequest[] }>('/api/barber/requests'),
        apiFetch<{ profile: BarberSelfProfile }>('/api/barber/profile').catch(() => null),
        apiFetch<{ requests: ScheduleChangeRequest[] }>('/api/barber/schedule-requests').catch(() => ({ requests: [] as ScheduleChangeRequest[] })),
      ]);
      setPerformance(perfRes.performance);
      setLinked(Boolean(perfRes.performance));
      setRequests(reqRes.requests);
      setPermissions(profRes?.profile.permissions ?? null);
      setScheduleRequests(schedRes.requests);
    } catch (err) {
      const message = err instanceof ApiClientError ? err.message : 'Não foi possível carregar suas solicitações.';
      if (silent) toast.error(message);
      else setError(message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function prefillDate(offsetDays: number, allDay: boolean) {
    const d = new Date();
    d.setDate(d.getDate() + offsetDays);
    if (allDay) d.setHours(9, 0, 0, 0);
    return d;
  }

  function handleTypeChange(next: AvailabilityRequest['type']) {
    setType(next);
    if (next === 'vacation' && !startAt && !endAt) {
      fillVacationRange();
    }
  }

  function fillVacationRange() {
    const start = prefillDate(7, true);
    const end = prefillDate(11, false);
    end.setHours(18, 0, 0, 0);
    start.setHours(9, 0, 0, 0);
    setStartAt(toLocalInput(start));
    setEndAt(toLocalInput(end));
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    setFormError(null);
    const errors: Record<string, string> = {};
    if (!startAt) errors.startAt = 'Informe a data/hora de início.';
    if (!endAt) errors.endAt = 'Informe a data/hora de término.';
    if (reason.trim().length < 3) errors.reason = 'Descreva o motivo (mínimo 3 caracteres).';
    if (startAt && endAt && new Date(endAt) <= new Date(startAt)) errors.endAt = 'O término deve ser posterior ao início.';
    if (startAt && new Date(startAt).getTime() <= Date.now() - 60_000) errors.startAt = 'Escolha uma data/hora de início futura.';
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }
    setFieldErrors({});
    setSaving(true);
    try {
      const res = await apiFetch<{ request: AvailabilityRequest; affectedAppointments?: number }>('/api/barber/requests', {
        method: 'POST',
        body: {
          type,
          startAt: new Date(startAt).toISOString(),
          endAt: new Date(endAt).toISOString(),
          reason: reason.trim(),
        },
      });
      if (res.affectedAppointments && res.affectedAppointments > 0) {
        toast.warning(`Solicitação enviada. Atenção: ${res.affectedAppointments} agendamento(s) futuro(s) coincidem com o período — o administrador avaliará o impacto.`);
      } else {
        toast.success('Solicitação enviada. Aguarde a aprovação do administrador.');
      }
      setStartAt('');
      setEndAt('');
      setReason('');
      await load(true);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setFormError(err.message);
        setFieldErrors(err.fieldErrors);
      } else {
        setFormError('Não foi possível enviar a solicitação agora. Tente novamente.');
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleCancel() {
    if (!cancelTarget || cancelling) return;
    setCancelling(true);
    setCancelError(null);
    try {
      await apiFetch<{ request: AvailabilityRequest }>(`/api/barber/requests/${cancelTarget.id}`, { method: 'PATCH' });
      toast.success('Solicitação cancelada.');
      setCancelTarget(null);
      await load(true);
    } catch (err) {
      setCancelError(err instanceof ApiClientError ? err.message : 'Não foi possível cancelar a solicitação agora.');
    } finally {
      setCancelling(false);
    }
  }

  function openScheduleModal() {
    const schedule = performance?.barber.schedule ?? [];
    setScheduleRows(scheduleToRows(schedule));
    setScheduleReason('');
    setScheduleError(null);
    setScheduleConflicts([]);
    setScheduleReasonError(null);
    setScheduleModalOpen(true);
  }

  function updateRow(weekday: number, patch: Partial<DayForm>) {
    setScheduleRows((rows) => rows.map((r) => (r.weekday === weekday ? { ...r, ...patch } : r)));
  }

  async function handleScheduleSubmit(event: FormEvent) {
    event.preventDefault();
    if (scheduleSaving) return;
    setScheduleError(null);
    setScheduleConflicts([]);
    const errors: string[] = [];
    for (const row of scheduleRows) {
      if (row.isDayOff) continue;
      const label = WEEKDAYS[row.weekday];
      if (!row.startTime || !row.endTime) errors.push(`${label}: informe início e fim do expediente.`);
      else if (row.endTime <= row.startTime) errors.push(`${label}: o fim deve ser depois do início.`);
      if ((row.breakStart && !row.breakEnd) || (!row.breakStart && row.breakEnd)) errors.push(`${label}: informe início e fim do intervalo.`);
      else if (row.breakStart && row.breakEnd && row.breakEnd <= row.breakStart) errors.push(`${label}: o intervalo deve terminar depois de começar.`);
      else if (row.breakStart && row.breakEnd && row.startTime && row.endTime && (row.breakStart < row.startTime || row.breakEnd > row.endTime)) {
        errors.push(`${label}: o intervalo deve estar dentro do expediente.`);
      }
    }
    if (scheduleReason.trim().length < 3) setScheduleReasonError('Descreva o motivo da alteração (mínimo 3 caracteres).');
    else setScheduleReasonError(null);
    if (errors.length > 0) {
      setScheduleError(errors[0]);
      return;
    }
    if (scheduleReason.trim().length < 3) return;

    setScheduleSaving(true);
    try {
      await apiFetch<{ request: ScheduleChangeRequest }>('/api/barber/schedule-requests', {
        method: 'POST',
        body: {
          reason: scheduleReason.trim(),
          schedule: scheduleRows.map((row) => ({
            weekday: row.weekday,
            isDayOff: row.isDayOff,
            startTime: row.isDayOff ? null : row.startTime || null,
            endTime: row.isDayOff ? null : row.endTime || null,
            breakStart: row.isDayOff || !row.breakStart ? null : row.breakStart,
            breakEnd: row.isDayOff || !row.breakEnd ? null : row.breakEnd,
          })),
        },
      });
      toast.success('Alteração de jornada enviada para aprovação do administrador.');
      setScheduleModalOpen(false);
      await load(true);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setScheduleError(err.message);
        if (err.code === 'SCHEDULE_CONFLICT') {
          const list = (err.details.conflicts as ScheduleConflict[] | undefined) ?? [];
          setScheduleConflicts(list);
        }
      } else {
        setScheduleError('Não foi possível enviar a solicitação agora. Tente novamente.');
      }
    } finally {
      setScheduleSaving(false);
    }
  }

  async function handleCancelSchedule() {
    if (!cancelScheduleTarget || cancellingSchedule) return;
    setCancellingSchedule(true);
    setCancelScheduleError(null);
    try {
      await apiFetch(`/api/barber/schedule-requests/${cancelScheduleTarget.id}`, { method: 'PATCH' });
      toast.success('Solicitação de jornada cancelada.');
      setCancelScheduleTarget(null);
      await load(true);
    } catch (err) {
      setCancelScheduleError(err instanceof ApiClientError ? err.message : 'Não foi possível cancelar a solicitação agora.');
    } finally {
      setCancellingSchedule(false);
    }
  }

  if (loading && !performance && requests.length === 0) {
    return <div className="admin-surface"><LoadingBlock label="Carregando disponibilidade…" /></div>;
  }
  if (error && !performance) {
    return (
      <div className="admin-surface flex flex-col items-center gap-3 px-6 py-16 text-center">
        <AlertCircle className="h-6 w-6 text-red-600" />
        <p className="text-[13.5px] font-medium text-ink/70">{error}</p>
        <Button variant="outline-dark" size="sm" onClick={() => void load()}>Tentar novamente</Button>
      </div>
    );
  }
  if (!linked) {
    return (
      <div className="admin-surface mx-auto max-w-xl px-6 py-12 text-center sm:px-10">
        <CalendarOff className="mx-auto h-7 w-7 text-ink/30" />
        <h1 className="mt-4 text-[20px] font-semibold tracking-[-0.03em] text-ink">Acesso ainda não vinculado</h1>
        <p className="mx-auto mt-2 max-w-md text-[13.5px] leading-relaxed text-ink/55">
          Sua conta ainda não está ligada a um profissional da equipe, então não há horários para exibir.
        </p>
      </div>
    );
  }

  const schedule = performance?.barber.schedule ?? [];
  const pendingCount = requests.filter((r) => r.status === 'pending').length;
  const pendingScheduleCount = scheduleRequests.filter((r) => r.status === 'pending').length;
  const canManage = permissions?.manageAvailability ?? true;

  return (
    <>
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <p className="kicker text-copper-deep">Disponibilidade</p>
          <h1 className="mt-2 text-[28px] font-semibold leading-[1.05] tracking-[-0.045em] text-ink sm:text-[34px]">Meus horários e folgas</h1>
          <p className="mt-2 max-w-xl text-[13.5px] leading-relaxed text-ink/55">
            Consulte seus horários de trabalho e solicite folgas, férias, bloqueios ou alterações de jornada. Toda mudança que afete a agenda passa pela aprovação do administrador.
          </p>
        </div>
        <Button variant="outline-dark" size="sm" onClick={() => void load(true)} disabled={refreshing} className="shrink-0 self-start sm:self-auto">
          {refreshing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
          Atualizar
        </Button>
      </div>

      <div className="space-y-5">
        {!canManage ? (
          <PermissionBanner message="O gerenciamento de disponibilidade está bloqueado pelo administrador no seu acesso. Você pode consultar seus horários e solicitações, mas não enviar novos pedidos." />
        ) : null}

        <div className="grid gap-5 xl:grid-cols-[minmax(0,360px)_minmax(0,1fr)]">
          <div className="space-y-5">
            <SectionCard
              title="Horário de trabalho"
              description="Jornada semanal atual. Para mudar de forma permanente, envie uma solicitação de alteração de jornada."
              actions={(
                <Button variant="outline-dark" size="sm" onClick={openScheduleModal} disabled={!canManage}>
                  <CalendarClock className="h-3.5 w-3.5" /> Solicitar alteração
                </Button>
              )}
              bodyClassName="p-5"
            >
              <ul className="space-y-2">
                {schedule.map((day) => (
                  <li key={day.weekday} className="flex items-center justify-between gap-3 rounded-xl border border-ink/[0.06] bg-bone/40 px-3.5 py-2 text-[12.5px]">
                    <span className={`w-9 font-bold ${day.isDayOff ? 'text-ink/35' : 'text-ink/75'}`}>{WEEKDAYS_SHORT[day.weekday]}</span>
                    {day.isDayOff ? (
                      <span className="text-ink/35">Folga</span>
                    ) : (
                      <span className="text-right text-ink/60">
                        {day.startTime} – {day.endTime}
                        {day.breakStart && day.breakEnd ? <span className="block text-[11px] text-ink/35">Pausa {day.breakStart} – {day.breakEnd}</span> : null}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-[11.5px] leading-relaxed text-ink/45">
                As alterações de jornada são validadas pelo sistema: se a nova jornada entrar em conflito com agendamentos futuros, o pedido é bloqueado até que os atendimentos sejam reagendados.
              </p>
            </SectionCard>

            <form onSubmit={handleSubmit} noValidate className="admin-surface p-5">
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-copper/10 text-copper-deep"><CalendarOff className="h-[17px] w-[17px]" strokeWidth={1.9} /></span>
                <div>
                  <h2 className="text-[15px] font-semibold tracking-[-0.02em] text-ink">Nova solicitação de folga</h2>
                  <p className="text-[11.5px] text-ink/45">Enviada para aprovação do administrador.</p>
                </div>
              </div>
              <div className="mt-4 space-y-3.5">
                <Field label="Tipo de solicitação" htmlFor="req-type" hint={TYPE_HINT[type]}>
                  <select
                    id="req-type"
                    value={type}
                    onChange={(e) => handleTypeChange(e.target.value as AvailabilityRequest['type'])}
                    disabled={!canManage}
                    className="field-input disabled:opacity-60"
                  >
                    <option value="day_off">Folga</option>
                    <option value="vacation">Férias</option>
                    <option value="block">Bloqueio de horário</option>
                  </select>
                </Field>
                {type === 'vacation' ? (
                  <button type="button" onClick={fillVacationRange} className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-copper-deep underline-offset-2 hover:underline">
                    <Clock3 className="h-3.5 w-3.5" /> Preencher exemplo de uma semana
                  </button>
                ) : null}
                <div className="grid gap-3.5 sm:grid-cols-2">
                  <Field label="Início" htmlFor="req-start" error={fieldErrors.startAt}>
                    <input
                      id="req-start"
                      type="datetime-local"
                      value={startAt}
                      onChange={(e) => setStartAt(e.target.value)}
                      disabled={!canManage}
                      className="field-input disabled:opacity-60"
                      aria-invalid={Boolean(fieldErrors.startAt)}
                    />
                  </Field>
                  <Field label="Término" htmlFor="req-end" error={fieldErrors.endAt}>
                    <input
                      id="req-end"
                      type="datetime-local"
                      value={endAt}
                      onChange={(e) => setEndAt(e.target.value)}
                      disabled={!canManage}
                      className="field-input disabled:opacity-60"
                      aria-invalid={Boolean(fieldErrors.endAt)}
                    />
                  </Field>
                </div>
                <Field label="Motivo" htmlFor="req-reason" error={fieldErrors.reason}>
                  <textarea
                    id="req-reason"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    maxLength={300}
                    rows={3}
                    disabled={!canManage}
                    placeholder="Ex.: viagem em família / consulta médica / curso de atualização"
                    className="field-input resize-none disabled:opacity-60"
                    aria-invalid={Boolean(fieldErrors.reason)}
                  />
                </Field>
                <FormError message={formError} />
                <Button type="submit" variant="dark" disabled={saving || !canManage} className="w-full">
                  {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                  {saving ? 'Enviando…' : 'Enviar solicitação'}
                </Button>
              </div>
            </form>
          </div>

          <div className="space-y-5">
            <SectionCard
              title="Minhas solicitações"
              description="Acompanhe o andamento dos seus pedidos. Solicitações pendentes podem ser canceladas por você."
              actions={<span className="rounded-full bg-ink/[0.05] px-2.5 py-1 text-[11.5px] font-bold text-ink/60">{pendingCount} pendente{pendingCount === 1 ? '' : 's'}</span>}
              bodyClassName="p-0"
            >
              {requests.length === 0 ? (
                <EmptyState compact icon={CalendarOff} title="Nenhuma solicitação registrada" description="Use o formulário ao lado para pedir uma folga, férias ou bloqueio de horário." />
              ) : (
                <ul className="divide-y divide-ink/[0.06]">
                  {requests.map((req) => (
                    <li key={req.id} className="px-5 py-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[14px] font-semibold tracking-[-0.015em] text-ink">{TYPE_LABEL[req.type]}</span>
                            <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[10.5px] font-bold ${STATUS_STYLE[req.status]}`}>
                              {STATUS_LABEL[req.status]}
                            </span>
                          </div>
                          <p className="mt-1.5 text-[12.5px] font-medium text-ink/70">
                            {formatDateTime(req.startAt, tz)} <span className="text-ink/35">→</span> {formatDateTime(req.endAt, tz)}
                          </p>
                          <p className="mt-1 text-[12.5px] leading-relaxed text-ink/55">{req.reason}</p>
                          {req.reviewNote ? (
                            <p className={`mt-2 rounded-xl px-3 py-2 text-[12px] leading-relaxed ${req.status === 'rejected' ? 'border border-red-100 bg-red-50 text-red-700' : 'border border-emerald-100 bg-emerald-50 text-emerald-800'}`}>
                              <span className="font-semibold">Resposta do administrador:</span> {req.reviewNote}
                            </p>
                          ) : null}
                          <p className="mt-2 text-[11px] text-ink/40">
                            Solicitada em {formatDateTime(req.createdAt, tz)}
                            {req.reviewedAt ? ` · analisada em ${formatDateTime(req.reviewedAt, tz)}` : ''}
                          </p>
                        </div>
                        {req.status === 'pending' ? (
                          <button
                            type="button"
                            onClick={() => { setCancelError(null); setCancelTarget(req); }}
                            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-ink/15 px-3 text-[11.5px] font-semibold text-ink/60 transition-colors hover:border-red-300 hover:bg-red-50 hover:text-red-700"
                          >
                            <XCircle className="h-3.5 w-3.5" /> Cancelar pedido
                          </button>
                        ) : null}
                      </div>
                      {req.status === 'approved' ? (
                        <p className="mt-2 inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-emerald-700">
                          <CheckCircle2 className="h-3.5 w-3.5" /> Horário bloqueado na sua agenda
                        </p>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </SectionCard>

            <SectionCard
              title="Solicitações de alteração de jornada"
              description="Mudanças permanentes no horário semanal de trabalho, sujeitas à aprovação do administrador."
              actions={<span className="rounded-full bg-ink/[0.05] px-2.5 py-1 text-[11.5px] font-bold text-ink/60">{pendingScheduleCount} pendente{pendingScheduleCount === 1 ? '' : 's'}</span>}
              bodyClassName="p-0"
            >
              {scheduleRequests.length === 0 ? (
                <EmptyState
                  compact
                  icon={CalendarClock}
                  title="Nenhuma alteração de jornada solicitada"
                  description="Use o botão “Solicitar alteração” ao lado do seu horário de trabalho para propor uma nova jornada semanal."
                />
              ) : (
                <ul className="divide-y divide-ink/[0.06]">
                  {scheduleRequests.map((req) => (
                    <li key={req.id} className="px-5 py-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[14px] font-semibold tracking-[-0.015em] text-ink">Alteração de jornada</span>
                            <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[10.5px] font-bold ${STATUS_STYLE[req.status]}`}>
                              {STATUS_LABEL[req.status]}
                            </span>
                          </div>
                          <ul className="mt-2 space-y-1">
                            {[...req.changes].sort((a, b) => a.weekday - b.weekday).map((day) => (
                              <li key={day.weekday} className="flex items-center gap-2 text-[12.5px]">
                                <span className={`w-9 font-bold ${day.isDayOff ? 'text-ink/35' : 'text-ink/75'}`}>{WEEKDAYS_SHORT[day.weekday]}</span>
                                {day.isDayOff ? (
                                  <span className="text-ink/40">Folga</span>
                                ) : (
                                  <span className="text-ink/60">
                                    {day.startTime} – {day.endTime}
                                    {day.breakStart && day.breakEnd ? <span className="text-ink/40"> · pausa {day.breakStart} – {day.breakEnd}</span> : null}
                                  </span>
                                )}
                              </li>
                            ))}
                          </ul>
                          <p className="mt-2 text-[12.5px] leading-relaxed text-ink/55">Motivo: {req.reason}</p>
                          {req.reviewNote ? (
                            <p className={`mt-2 rounded-xl px-3 py-2 text-[12px] leading-relaxed ${req.status === 'rejected' ? 'border border-red-100 bg-red-50 text-red-700' : 'border border-emerald-100 bg-emerald-50 text-emerald-800'}`}>
                              <span className="font-semibold">Resposta do administrador:</span> {req.reviewNote}
                            </p>
                          ) : null}
                          <p className="mt-2 text-[11px] text-ink/40">
                            Solicitada em {formatDateTime(req.createdAt, tz)}
                            {req.reviewedAt ? ` · analisada em ${formatDateTime(req.reviewedAt, tz)}` : ''}
                          </p>
                        </div>
                        {req.status === 'pending' ? (
                          <button
                            type="button"
                            onClick={() => { setCancelScheduleError(null); setCancelScheduleTarget(req); }}
                            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-ink/15 px-3 text-[11.5px] font-semibold text-ink/60 transition-colors hover:border-red-300 hover:bg-red-50 hover:text-red-700"
                          >
                            <XCircle className="h-3.5 w-3.5" /> Cancelar pedido
                          </button>
                        ) : null}
                      </div>
                      {req.status === 'approved' ? (
                        <p className="mt-2 inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-emerald-700">
                          <CheckCircle2 className="h-3.5 w-3.5" /> Nova jornada aplicada à sua agenda
                        </p>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </SectionCard>
          </div>
        </div>
      </div>

      <Modal
        open={scheduleModalOpen}
        onClose={() => { if (!scheduleSaving) setScheduleModalOpen(false); }}
        title="Solicitar alteração de jornada"
        description="Ajuste os dias e horários desejados. A nova jornada só entra em vigor após a aprovação do administrador e não pode conflitar com agendamentos futuros."
        size="lg"
        footer={(
          <>
            <Button variant="outline-dark" size="sm" onClick={() => setScheduleModalOpen(false)} disabled={scheduleSaving}>Cancelar</Button>
            <Button type="submit" form="schedule-change-form" variant="dark" size="sm" disabled={scheduleSaving || !canManage}>
              {scheduleSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              {scheduleSaving ? 'Enviando…' : 'Enviar para aprovação'}
            </Button>
          </>
        )}
      >
        <form id="schedule-change-form" onSubmit={handleScheduleSubmit} noValidate className="space-y-3">
          {scheduleRows.map((row) => (
            <div key={row.weekday} className="rounded-xl border border-ink/[0.07] bg-white px-3.5 py-3">
              <div className="flex items-center justify-between gap-3">
                <span className={`text-[13px] font-semibold ${row.isDayOff ? 'text-ink/45' : 'text-ink'}`}>{WEEKDAYS[row.weekday]}</span>
                <div className="flex items-center gap-2">
                  <span className="text-[11.5px] font-medium text-ink/50">{row.isDayOff ? 'Folga' : 'Trabalha'}</span>
                  <Toggle
                    checked={!row.isDayOff}
                    onChange={(next) => updateRow(row.weekday, { isDayOff: !next })}
                    label={`${WEEKDAYS[row.weekday]} trabalha`}
                  />
                </div>
              </div>
              {!row.isDayOff ? (
                <div className="mt-2.5 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  <div>
                    <label htmlFor={`sch-start-${row.weekday}`} className="mb-1 block text-[10.5px] font-bold uppercase tracking-[0.1em] text-ink/40">Início</label>
                    <input
                      id={`sch-start-${row.weekday}`}
                      type="time"
                      value={row.startTime}
                      onChange={(e) => updateRow(row.weekday, { startTime: e.target.value })}
                      className="field-input h-9! text-[12.5px]"
                    />
                  </div>
                  <div>
                    <label htmlFor={`sch-end-${row.weekday}`} className="mb-1 block text-[10.5px] font-bold uppercase tracking-[0.1em] text-ink/40">Fim</label>
                    <input
                      id={`sch-end-${row.weekday}`}
                      type="time"
                      value={row.endTime}
                      onChange={(e) => updateRow(row.weekday, { endTime: e.target.value })}
                      className="field-input h-9! text-[12.5px]"
                    />
                  </div>
                  <div>
                    <label htmlFor={`sch-bs-${row.weekday}`} className="mb-1 block text-[10.5px] font-bold uppercase tracking-[0.1em] text-ink/40">Pausa início</label>
                    <input
                      id={`sch-bs-${row.weekday}`}
                      type="time"
                      value={row.breakStart}
                      onChange={(e) => updateRow(row.weekday, { breakStart: e.target.value })}
                      className="field-input h-9! text-[12.5px]"
                    />
                  </div>
                  <div>
                    <label htmlFor={`sch-be-${row.weekday}`} className="mb-1 block text-[10.5px] font-bold uppercase tracking-[0.1em] text-ink/40">Pausa fim</label>
                    <input
                      id={`sch-be-${row.weekday}`}
                      type="time"
                      value={row.breakEnd}
                      onChange={(e) => updateRow(row.weekday, { breakEnd: e.target.value })}
                      className="field-input h-9! text-[12.5px]"
                    />
                  </div>
                </div>
              ) : null}
            </div>
          ))}

          <Field
            label="Motivo da alteração"
            htmlFor="sch-reason"
            error={scheduleReasonError ?? undefined}
            hint={`Nova jornada: ${scheduleSummary(scheduleRows)}`}
          >
            <textarea
              id="sch-reason"
              value={scheduleReason}
              onChange={(e) => setScheduleReason(e.target.value)}
              maxLength={500}
              rows={3}
              placeholder="Ex.: passei a fazer faculdade à noite e preciso encerrar mais cedo às terças."
              className="field-input resize-none"
              aria-invalid={Boolean(scheduleReasonError)}
            />
          </Field>

          {scheduleConflicts.length > 0 ? (
            <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3">
              <p className="flex items-center gap-1.5 text-[12.5px] font-semibold text-red-800">
                <AlertTriangle className="h-4 w-4" /> Conflitos com agendamentos futuros
              </p>
              <ul className="mt-2 space-y-1.5">
                {scheduleConflicts.map((c, index) => (
                  <li key={`${c.appointmentId}-${index}`} className="text-[12px] leading-relaxed text-red-700">
                    <strong className="font-semibold">{WEEKDAYS[c.weekday]} · {c.localStart}–{c.localEnd}</strong> · {c.serviceName}
                    <span className="text-red-600/80"> (código {c.code}, {formatDateTime(c.startsAt, tz)})</span>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-[11.5px] leading-relaxed text-red-700/80">
                Reagende ou cancele esses atendimentos na sua Agenda antes de propor a nova jornada.
              </p>
            </div>
          ) : null}

          <FormError message={scheduleError} />
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(cancelTarget)}
        title="Cancelar esta solicitação?"
        description={cancelTarget ? (
          <>A solicitação de <strong className="font-semibold text-ink">{TYPE_LABEL[cancelTarget.type]}</strong> entre {formatDateTime(cancelTarget.startAt, tz)} e {formatDateTime(cancelTarget.endAt, tz)} será retirada da análise do administrador.</>
        ) : ''}
        confirmLabel={cancelling ? 'Cancelando…' : 'Sim, cancelar'}
        cancelLabel="Manter solicitação"
        loading={cancelling}
        error={cancelError}
        onConfirm={handleCancel}
        onClose={() => { setCancelTarget(null); setCancelError(null); }}
      />

      <ConfirmDialog
        open={Boolean(cancelScheduleTarget)}
        title="Cancelar esta alteração de jornada?"
        description="O pedido será retirado da análise do administrador e sua jornada atual permanece inalterada."
        confirmLabel={cancellingSchedule ? 'Cancelando…' : 'Sim, cancelar'}
        cancelLabel="Manter pedido"
        loading={cancellingSchedule}
        error={cancelScheduleError}
        onConfirm={handleCancelSchedule}
        onClose={() => { setCancelScheduleTarget(null); setCancelScheduleError(null); }}
      />
    </>
  );
}
