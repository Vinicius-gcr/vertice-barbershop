'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  addDays, endOfMonth, endOfWeek, format, startOfMonth, startOfWeek, subDays,
} from 'date-fns';
import { ptBR } from 'date-fns/locale';
import {
  AlertCircle, CalendarDays, Check, ChevronLeft, ChevronRight, Clock, Loader2, Phone, Play, RefreshCw, UserX, Wallet, XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Modal } from '@/components/ui/Modal';
import { AppointmentCalendar, type CalendarEvent, type CalendarView } from '@/components/admin/CalendarClient';
import { EmptyState, LoadingBlock, PaymentPill, SectionCard, StatusBadge } from '@/components/admin/AdminUI';
import { PaymentModal } from '@/components/admin/PaymentModal';
import { ApiClientError, apiFetch } from '@/lib/client-api';
import {
  formatBRL, formatDateLong, formatDuration, formatPhone, formatTime, onlyDigits,
} from '@/lib/format';
import type { AdminAppointment } from '@/types/admin';
import type { AppointmentStatus } from '@/types';

type CalendarResponse = { from: string | null; to: string | null; todayStr: string | null; timezone: string | null; items: AdminAppointment[] };

const SUCCESS_MESSAGES: Record<string, string> = {
  confirmed: 'Agendamento confirmado.',
  in_progress: 'Atendimento iniciado.',
  completed: 'Atendimento concluído. Registre o pagamento para contabilizar a receita e a comissão.',
  cancelled: 'Agendamento cancelado.',
  no_show: 'Cliente marcado como não compareceu.',
};

function primaryAction(status: AppointmentStatus): { label: string; next: AppointmentStatus; variant: 'copper' | 'dark' } | null {
  if (status === 'scheduled') return { label: 'Confirmar', next: 'confirmed', variant: 'dark' };
  if (status === 'confirmed') return { label: 'Iniciar atendimento', next: 'in_progress', variant: 'dark' };
  if (status === 'in_progress') return { label: 'Concluir atendimento', next: 'completed', variant: 'copper' };
  return null;
}

function canClose(status: AppointmentStatus) {
  return status === 'scheduled' || status === 'confirmed' || status === 'in_progress';
}

const VIEW_LABEL: Record<CalendarView, string> = { month: 'Mês', week: 'Semana', day: 'Dia' };

export function BarberAgenda() {
  const [view, setView] = useState<CalendarView>('week');
  const [date, setDate] = useState<Date>(() => new Date());
  const [items, setItems] = useState<AdminAppointment[]>([]);
  const [tz, setTz] = useState('America/Sao_Paulo');
  const [linked, setLinked] = useState(true);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [selected, setSelected] = useState<AdminAppointment | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{ appointment: AdminAppointment; kind: 'cancelled' | 'no_show' } | null>(null);
  const [reason, setReason] = useState('');
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [paying, setPaying] = useState<AdminAppointment | null>(null);

  const rangeKey = `${view}:${format(date, 'yyyy-MM-dd')}`;
  const lastKey = useRef('');

  const computeRange = useCallback((target: Date, v: CalendarView) => {
    if (v === 'month') {
      return { from: subDays(startOfMonth(target), 7), to: addDays(endOfMonth(target), 7) };
    }
    if (v === 'week') {
      return { from: subDays(startOfWeek(target, { weekStartsOn: 1 }), 1), to: addDays(endOfWeek(target, { weekStartsOn: 1 }), 1) };
    }
    return { from: subDays(target, 1), to: addDays(target, 1) };
  }, []);

  const load = useCallback(async (silent = false) => {
    const key = rangeKey;
    lastKey.current = key;
    if (silent) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const range = computeRange(date, view);
      const params = new URLSearchParams({ from: format(range.from, 'yyyy-MM-dd'), to: format(range.to, 'yyyy-MM-dd') });
      const res = await apiFetch<CalendarResponse>(`/api/barber/calendar?${params.toString()}`);
      if (lastKey.current !== key) return;
      if (!res.timezone) {
        setLinked(false);
        setItems([]);
      } else {
        setLinked(true);
        setTz(res.timezone);
        setItems(res.items);
      }
    } catch (err) {
      if (lastKey.current !== key) return;
      const message = err instanceof ApiClientError ? err.message : 'Não foi possível carregar sua agenda.';
      if (silent) toast.error(message);
      else setError(message);
    } finally {
      if (lastKey.current === key) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [computeRange, date, rangeKey, view]);

  useEffect(() => {
    void load();
  }, [load]);

  const events = useMemo<CalendarEvent[]>(
    () => items.map((item) => ({
      id: item.id,
      title: item.clientName,
      start: new Date(item.startsAt),
      end: new Date(item.endsAt),
      resource: item,
    })),
    [items],
  );

  const dayKey = format(date, 'yyyy-MM-dd');
  const dayItems = useMemo(
    () => items
      .filter((item) => format(new Date(item.startsAt), 'yyyy-MM-dd') === dayKey)
      .sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime()),
    [items, dayKey],
  );

  const changeStatus = useCallback(async (appointment: AdminAppointment, next: AppointmentStatus, closeReason?: string) => {
    setPending(`${appointment.id}:${next}`);
    try {
      const res = await apiFetch<{ appointment: AdminAppointment }>(`/api/barber/appointments/${appointment.id}`, {
        method: 'PATCH',
        body: { status: next, ...(closeReason ? { reason: closeReason } : {}) },
      });
      toast.success(SUCCESS_MESSAGES[next] ?? 'Status atualizado.');
      setDialog(null);
      setDialogError(null);
      setItems((list) => list.map((item) => (item.id === res.appointment.id ? res.appointment : item)));
      setSelected((cur) => (cur && cur.id === res.appointment.id ? res.appointment : cur));
      void load(true);
    } catch (err) {
      const message = err instanceof ApiClientError ? err.message : 'Não foi possível atualizar o agendamento.';
      if (dialog) setDialogError(message);
      else toast.error(message);
    } finally {
      setPending(null);
    }
  }, [dialog, load]);

  function openDialog(appointment: AdminAppointment, kind: 'cancelled' | 'no_show') {
    setDialog({ appointment, kind });
    setReason('');
    setDialogError(null);
  }

  const periodLabel = useMemo(() => {
    if (view === 'day') return formatDateLong(date.toISOString(), tz);
    if (view === 'week') {
      const start = startOfWeek(date, { weekStartsOn: 1 });
      const end = endOfWeek(date, { weekStartsOn: 1 });
      return `${format(start, "dd 'de' MMM", { locale: ptBR })} – ${format(end, "dd 'de' MMM yyyy", { locale: ptBR })}`;
    }
    return format(date, "MMMM 'de' yyyy", { locale: ptBR });
  }, [date, tz, view]);

  function shiftPeriod(direction: -1 | 1) {
    if (view === 'day') setDate((d) => addDays(d, direction));
    else if (view === 'week') setDate((d) => addDays(d, 7 * direction));
    else {
      setDate((d) => {
        const next = new Date(d.getFullYear(), d.getMonth() + direction, 1);
        return next;
      });
    }
  }

  if (!linked) {
    return (
      <div className="admin-surface mx-auto max-w-xl px-6 py-12 text-center sm:px-10">
        <CalendarDays className="mx-auto h-7 w-7 text-ink/30" />
        <h1 className="mt-4 text-[20px] font-semibold tracking-[-0.03em] text-ink">Acesso ainda não vinculado</h1>
        <p className="mx-auto mt-2 max-w-md text-[13.5px] leading-relaxed text-ink/55">
          Sua conta ainda não está ligada a um profissional da equipe. Peça ao administrador para vincular seu usuário em Barbeiros → Editar → Acesso ao painel.
        </p>
      </div>
    );
  }

  return (
    <>
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <p className="kicker text-copper-deep">Minha agenda</p>
          <h1 className="mt-2 text-[28px] font-semibold leading-[1.05] tracking-[-0.045em] text-ink sm:text-[34px]">
            Agendamentos
          </h1>
          <p className="mt-2 text-[13.5px] text-ink/55">Visualize seus atendimentos por dia, semana ou mês e atualize o status conforme o atendimento acontece.</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button variant="outline-dark" size="sm" onClick={() => void load(true)} disabled={refreshing}>
            {refreshing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
            Atualizar
          </Button>
        </div>
      </div>

      {error ? (
        <div className="admin-surface mb-5 flex flex-col items-center gap-3 px-6 py-12 text-center">
          <AlertCircle className="h-6 w-6 text-red-600" />
          <p className="text-[13.5px] font-medium text-ink/70">{error}</p>
          <Button variant="outline-dark" size="sm" onClick={() => void load()}>Tentar novamente</Button>
        </div>
      ) : null}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
        <SectionCard
          title={<span className="capitalize">{periodLabel}</span>}
          description="Toque em um atendimento para ver detalhes e atualizar o status."
          actions={(
            <div className="flex items-center gap-1 rounded-full border border-ink/10 bg-white p-1">
              {(['day', 'week', 'month'] as CalendarView[]).map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setView(v)}
                  className={`rounded-full px-3 py-1.5 text-[11.5px] font-semibold transition-colors ${view === v ? 'bg-ink text-paper' : 'text-ink/55 hover:text-ink'}`}
                >
                  {VIEW_LABEL[v]}
                </button>
              ))}
            </div>
          )}
          bodyClassName="p-0"
        >
          <div className="flex items-center justify-between gap-2 border-b border-ink/[0.06] px-4 py-3">
            <button type="button" onClick={() => shiftPeriod(-1)} aria-label="Período anterior" className="flex h-9 w-9 items-center justify-center rounded-full border border-ink/12 text-ink/60 transition-colors hover:border-ink/35 hover:text-ink">
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button type="button" onClick={() => setDate(new Date())} className="rounded-full px-3.5 py-1.5 text-[12px] font-semibold text-ink/65 transition-colors hover:bg-ink/[0.05] hover:text-ink">
              Hoje
            </button>
            <button type="button" onClick={() => shiftPeriod(1)} aria-label="Próximo período" className="flex h-9 w-9 items-center justify-center rounded-full border border-ink/12 text-ink/60 transition-colors hover:border-ink/35 hover:text-ink">
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
          <div className="h-[560px] p-2 sm:h-[620px] sm:p-3">
            {loading ? (
              <LoadingBlock label="Carregando agenda…" />
            ) : (
              <AppointmentCalendar
                events={events}
                view={view}
                date={date}
                timezone={tz}
                onNavigate={(next) => setDate(next)}
                onView={(next) => setView(next)}
                onSelectEvent={(event) => setSelected(event.resource)}
                onSelectSlot={({ start }) => { setDate(start); setView('day'); }}
                onDrillDown={(next) => { setDate(next); setView('day'); }}
              />
            )}
          </div>
        </SectionCard>

        <SectionCard
          title={`Atendimentos de ${format(date, 'dd/MM', { locale: ptBR })}`}
          description="Lista do dia selecionado no calendário."
          actions={<span className="rounded-full bg-ink/[0.05] px-2.5 py-1 text-[11.5px] font-bold text-ink/60">{dayItems.length}</span>}
          bodyClassName="p-0"
        >
          {loading ? (
            <LoadingBlock label="Carregando…" />
          ) : dayItems.length === 0 ? (
            <EmptyState compact icon={CalendarDays} title="Nenhum atendimento neste dia" description="Escolha outra data no calendário para ver os atendimentos." />
          ) : (
            <ul className="divide-y divide-ink/[0.06]">
              {dayItems.map((item) => {
                const action = primaryAction(item.status);
                const closable = canClose(item.status);
                const busy = pending !== null && pending.startsWith(`${item.id}:`);
                const phoneDigits = item.clientPhone ? onlyDigits(item.clientPhone) : '';
                const waPhone = phoneDigits.length >= 10 ? (phoneDigits.startsWith('55') ? phoneDigits : `55${phoneDigits}`) : '';
                return (
                  <li key={item.id} className={`px-4 py-3.5 ${item.status === 'cancelled' || item.status === 'no_show' ? 'opacity-65' : ''}`}>
                    <button type="button" onClick={() => setSelected(item)} className="flex w-full items-start justify-between gap-3 text-left">
                      <div className="min-w-0">
                        <p className="text-[14px] font-bold leading-tight text-ink">{formatTime(item.startsAt, tz)} <span className="text-[11.5px] font-medium text-ink/45">até {formatTime(item.endsAt, tz)}</span></p>
                        <p className="mt-1 truncate text-[13.5px] font-semibold text-ink">{item.clientName}</p>
                        <p className="truncate text-[12px] text-ink/50">{item.serviceName} · {formatDuration(item.durationMin)} · <span className="font-semibold text-ink/70">{formatBRL(item.priceCents)}</span></p>
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1.5">
                        <StatusBadge status={item.status} />
                        {item.status === 'completed' || item.paymentStatus ? <PaymentPill status={item.paymentStatus} /> : null}
                      </div>
                    </button>
                    {item.clientPhone ? (
                      <div className="mt-1.5 flex items-center gap-3 text-[11.5px] text-ink/45">
                        <span className="inline-flex items-center gap-1"><Phone className="h-3 w-3" /> {formatPhone(item.clientPhone)}</span>
                        {waPhone ? (
                          <a href={`https://wa.me/${waPhone}`} target="_blank" rel="noopener noreferrer" className="font-semibold text-emerald-700 underline-offset-2 hover:underline">WhatsApp</a>
                        ) : null}
                      </div>
                    ) : null}
                    {action || closable || (item.status === 'completed' && item.paymentStatus !== 'paid') ? (
                      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                        {action ? (
                          <Button variant={action.variant} size="sm" className="h-8! px-3 text-[11.5px]!" disabled={busy} onClick={() => void changeStatus(item, action.next)}>
                            {busy && pending === `${item.id}:${action.next}` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : action.next === 'in_progress' ? <Play className="h-3.5 w-3.5" /> : <Check className="h-3.5 w-3.5" />}
                            {action.label}
                          </Button>
                        ) : null}
                        {item.status === 'completed' && item.paymentStatus !== 'paid' ? (
                          <Button variant="copper" size="sm" className="h-8! px-3 text-[11.5px]!" onClick={() => setPaying(item)}>
                            <Wallet className="h-3.5 w-3.5" /> Registrar pagamento
                          </Button>
                        ) : null}
                        {closable ? (
                          <button type="button" disabled={busy} onClick={() => openDialog(item, 'no_show')} className="inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-[11.5px] font-semibold text-ink/50 transition-colors hover:bg-orange-50 hover:text-orange-700 disabled:opacity-40">
                            <UserX className="h-3.5 w-3.5" /> Não compareceu
                          </button>
                        ) : null}
                        {closable ? (
                          <button type="button" disabled={busy} onClick={() => openDialog(item, 'cancelled')} className="inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-[11.5px] font-semibold text-ink/50 transition-colors hover:bg-red-50 hover:text-red-700 disabled:opacity-40">
                            <XCircle className="h-3.5 w-3.5" /> Cancelar
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </SectionCard>
      </div>

      <Modal
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={selected ? selected.clientName : ''}
        description={selected ? `Código ${selected.code}` : undefined}
        size="md"
        footer={selected ? (
          <>
            <Button variant="ghost" onClick={() => setSelected(null)}>Fechar</Button>
            {selected.status === 'completed' && selected.paymentStatus !== 'paid' ? (
              <Button variant="copper" onClick={() => { setPaying(selected); setSelected(null); }}>
                <Wallet className="h-4 w-4" /> Registrar pagamento
              </Button>
            ) : null}
            {primaryAction(selected.status) ? (
              <Button
                variant={primaryAction(selected.status)!.variant}
                disabled={pending !== null}
                onClick={() => void changeStatus(selected, primaryAction(selected.status)!.next)}
              >
                {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                {primaryAction(selected.status)!.label}
              </Button>
            ) : null}
          </>
        ) : undefined}
      >
        {selected ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={selected.status} />
              {selected.status === 'completed' || selected.paymentStatus ? <PaymentPill status={selected.paymentStatus} /> : null}
            </div>
            <dl className="grid gap-3 text-[13px] sm:grid-cols-2">
              <div className="rounded-xl border border-ink/[0.08] bg-bone/50 px-4 py-3">
                <dt className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-ink/40">Data e horário</dt>
                <dd className="mt-1 font-semibold text-ink">{formatDateLong(selected.startsAt, tz)}</dd>
                <dd className="mt-0.5 inline-flex items-center gap-1.5 text-[12px] text-ink/55"><Clock className="h-3.5 w-3.5" /> {formatTime(selected.startsAt, tz)} – {formatTime(selected.endsAt, tz)} ({formatDuration(selected.durationMin)})</dd>
              </div>
              <div className="rounded-xl border border-ink/[0.08] bg-bone/50 px-4 py-3">
                <dt className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-ink/40">Serviço</dt>
                <dd className="mt-1 font-semibold text-ink">{selected.serviceName}</dd>
                <dd className="mt-0.5 text-[12px] text-ink/55">{formatBRL(selected.priceCents)}</dd>
              </div>
              <div className="rounded-xl border border-ink/[0.08] bg-bone/50 px-4 py-3 sm:col-span-2">
                <dt className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-ink/40">Contato do cliente</dt>
                <dd className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-ink/70">
                  {selected.clientPhone ? <span className="inline-flex items-center gap-1.5"><Phone className="h-3.5 w-3.5" /> {formatPhone(selected.clientPhone)}</span> : <span className="text-ink/40">Telefone não informado</span>}
                  {selected.clientEmail ? <span>{selected.clientEmail}</span> : null}
                </dd>
              </div>
            </dl>
            {selected.notes ? (
              <div className="rounded-xl border border-ink/[0.08] bg-bone/50 px-4 py-3 text-[12.5px] leading-relaxed text-ink/65">
                <p className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-ink/40">Observações do cliente</p>
                <p className="mt-1">{selected.notes}</p>
              </div>
            ) : null}
            {selected.cancellationReason ? (
              <p className="rounded-xl border border-red-100 bg-red-50 px-4 py-2.5 text-[12.5px] text-red-700">Motivo do cancelamento: {selected.cancellationReason}</p>
            ) : null}
            {canClose(selected.status) ? (
              <div className="flex flex-wrap gap-2 border-t border-ink/[0.08] pt-4">
                <button type="button" disabled={pending !== null} onClick={() => { const target = selected; setSelected(null); openDialog(target, 'no_show'); }} className="inline-flex h-9 items-center gap-1.5 rounded-full border border-ink/15 px-4 text-[12px] font-semibold text-ink/65 transition-colors hover:border-orange-300 hover:bg-orange-50 hover:text-orange-700 disabled:opacity-40">
                  <UserX className="h-3.5 w-3.5" /> Marcar ausência
                </button>
                <button type="button" disabled={pending !== null} onClick={() => { const target = selected; setSelected(null); openDialog(target, 'cancelled'); }} className="inline-flex h-9 items-center gap-1.5 rounded-full border border-ink/15 px-4 text-[12px] font-semibold text-ink/65 transition-colors hover:border-red-300 hover:bg-red-50 hover:text-red-700 disabled:opacity-40">
                  <XCircle className="h-3.5 w-3.5" /> Cancelar agendamento
                </button>
              </div>
            ) : null}
          </div>
        ) : null}
      </Modal>

      <PaymentModal
        open={Boolean(paying)}
        onClose={() => setPaying(null)}
        appointment={paying ? {
          id: paying.id,
          code: paying.code,
          clientName: paying.clientName,
          serviceName: paying.serviceName,
          priceCents: paying.priceCents,
          startsAt: paying.startsAt,
        } : null}
        timezone={tz}
        onPaid={() => { setPaying(null); void load(true); }}
      />

      <ConfirmDialog
        open={Boolean(dialog)}
        title={dialog?.kind === 'cancelled' ? 'Cancelar agendamento' : 'Marcar ausência'}
        description={dialog ? (
          dialog.kind === 'cancelled'
            ? <>Cancelar o atendimento de <strong className="font-semibold text-ink">{dialog.appointment.clientName}</strong> ({dialog.appointment.serviceName}) em {formatDateLong(dialog.appointment.startsAt, tz)} às {formatTime(dialog.appointment.startsAt, tz)}? O horário será liberado na agenda.</>
            : <>Marcar que <strong className="font-semibold text-ink">{dialog.appointment.clientName}</strong> não compareceu ao atendimento das {formatTime(dialog.appointment.startsAt, tz)}? O horário ficará registrado como ausência.</>
        ) : ''}
        confirmLabel={dialog?.kind === 'cancelled' ? 'Cancelar agendamento' : 'Marcar ausência'}
        cancelLabel="Voltar"
        tone="danger"
        loading={pending !== null && dialog !== null && pending.startsWith(`${dialog.appointment.id}:`)}
        error={dialogError}
        onClose={() => { if (pending === null) setDialog(null); }}
        onConfirm={() => { if (dialog) void changeStatus(dialog.appointment, dialog.kind, reason.trim() || undefined); }}
      >
        <label htmlFor="barber-agenda-reason" className="field-label">Motivo (opcional)</label>
        <input
          id="barber-agenda-reason"
          type="text"
          value={reason}
          maxLength={200}
          onChange={(event) => setReason(event.target.value)}
          placeholder={dialog?.kind === 'cancelled' ? 'Ex.: cliente pediu para remarcar' : 'Ex.: não respondeu às tentativas de contato'}
          className="field-input"
        />
      </ConfirmDialog>
    </>
  );
}
