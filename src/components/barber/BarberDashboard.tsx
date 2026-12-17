'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle, ArrowRight, CalendarClock, CalendarDays, Check, Clock, Loader2, Phone, Play, RefreshCw, Scissors, Star, TrendingUp, UserX,
  Wallet, XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import {
  EmptyState, LoadingBlock, SectionCard, StatusBadge, PaymentPill,
} from '@/components/admin/AdminUI';
import { PaymentModal, type PayableAppointment } from '@/components/admin/PaymentModal';
import { ApiClientError, apiFetch } from '@/lib/client-api';
import {
  WEEKDAYS_SHORT, dateStrInTz, dateStrToLong, firstName, formatBRL, formatDuration, formatPhone, formatTime, onlyDigits,
} from '@/lib/format';
import type { AdminAppointment, BarberDashboardData } from '@/types/admin';
import type { BarberPerformance } from '@/types/expansion';
import type { AppointmentStatus } from '@/types';

type StatusAction = { label: string; next: AppointmentStatus; variant: 'copper' | 'dark' | 'outline-dark' };

const SUCCESS_MESSAGES: Record<string, string> = {
  confirmed: 'Agendamento confirmado.',
  in_progress: 'Atendimento iniciado.',
  completed: 'Atendimento concluído. Registre o pagamento para contabilizar a receita.',
  cancelled: 'Agendamento cancelado.',
  no_show: 'Cliente marcado como não compareceu.',
};

function primaryAction(status: AppointmentStatus): StatusAction | null {
  if (status === 'scheduled') return { label: 'Confirmar', next: 'confirmed', variant: 'dark' };
  if (status === 'confirmed') return { label: 'Iniciar atendimento', next: 'in_progress', variant: 'dark' };
  if (status === 'in_progress') return { label: 'Concluir atendimento', next: 'completed', variant: 'copper' };
  return null;
}

function canClose(status: AppointmentStatus) {
  return status === 'scheduled' || status === 'confirmed' || status === 'in_progress';
}

type BarberDashboardProps = { userEmail?: string };

export function BarberDashboard({ userEmail }: BarberDashboardProps) {
  const [data, setData] = useState<BarberDashboardData | null>(null);
  const [perf, setPerf] = useState<BarberPerformance | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [pending, setPending] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{ appointment: AdminAppointment; kind: 'cancelled' | 'no_show' } | null>(null);
  const [reason, setReason] = useState('');
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [paying, setPaying] = useState<AdminAppointment | null>(null);

  const load = useCallback(async (silent = false) => {
    if (silent) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const [res, perfRes] = await Promise.all([
        apiFetch<BarberDashboardData>('/api/barber/dashboard'),
        apiFetch<{ performance: BarberPerformance | null }>('/api/barber/performance').catch(() => ({ performance: null as BarberPerformance | null })),
      ]);
      setData(res);
      setPerf(perfRes.performance);
    } catch (err) {
      const message = err instanceof ApiClientError ? err.message : 'Não foi possível carregar sua agenda.';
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
      setData((current) => {
        if (!current || !current.linked) return current;
        return {
          ...current,
          items: current.items.map((item) => (item.id === res.appointment.id ? res.appointment : item)),
        };
      });
      void load(true);
    } catch (err) {
      const message = err instanceof ApiClientError ? err.message : 'Não foi possível atualizar o agendamento.';
      if (dialog) setDialogError(message);
      else toast.error(message);
    } finally {
      setPending(null);
    }
  }, [dialog, load]);

  const openDialog = (appointment: AdminAppointment, kind: 'cancelled' | 'no_show') => {
    setDialog({ appointment, kind });
    setReason('');
    setDialogError(null);
  };

  const tz = data && data.linked ? data.timezone : 'America/Sao_Paulo';

  const groups = useMemo(() => {
    if (!data || !data.linked) return { today: [] as AdminAppointment[], upcoming: [] as AdminAppointment[], history: [] as AdminAppointment[] };
    const dayOf = (item: AdminAppointment) => dateStrInTz(new Date(item.startsAt), tz);
    const t = data.todayStr;
    const today = data.items
      .filter((item) => dayOf(item) === t)
      .sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime());
    const upcoming = data.items
      .filter((item) => dayOf(item) > t && (item.status === 'scheduled' || item.status === 'confirmed'))
      .sort((a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime());
    const todayIds = new Set(today.map((item) => item.id));
    const upcomingIds = new Set(upcoming.map((item) => item.id));
    const history = data.items
      .filter((item) => !todayIds.has(item.id) && !upcomingIds.has(item.id))
      .sort((a, b) => new Date(b.startsAt).getTime() - new Date(a.startsAt).getTime())
      .slice(0, 40);
    return { today, upcoming, history };
  }, [data, tz]);

  if (loading && !data) {
    return (
      <div className="space-y-5">
        <div className="h-20 animate-pulse rounded-2xl bg-ink/[0.05]" />
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, index) => (
            <div key={index} className="h-[120px] animate-pulse rounded-[14px] bg-white" />
          ))}
        </div>
        <div className="admin-surface"><LoadingBlock label="Carregando sua agenda…" /></div>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="admin-surface flex flex-col items-center gap-3 px-6 py-16 text-center">
        <AlertCircle className="h-6 w-6 text-red-600" />
        <p className="text-[13.5px] font-medium text-ink/70">{error}</p>
        <Button variant="outline-dark" size="sm" onClick={() => void load()}>Tentar novamente</Button>
      </div>
    );
  }

  if (!data) return null;

  if (!data.linked) {
    return (
      <div className="admin-surface mx-auto max-w-xl px-6 py-12 text-center sm:px-10">
        <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-copper/25 bg-copper/10 text-copper-deep">
          <UserX className="h-6 w-6" strokeWidth={1.7} />
        </span>
        <h1 className="mt-5 text-[22px] font-semibold tracking-[-0.03em] text-ink">Acesso ainda não vinculado</h1>
        <p className="mx-auto mt-2 max-w-md text-[13.5px] leading-relaxed text-ink/55">
          Sua conta de acesso existe{userEmail ? ` (${userEmail})` : ''}, mas ainda não está ligada a um profissional da equipe.
          Peça ao administrador para vincular seu usuário em <strong className="font-semibold text-ink/75">Barbeiros → Editar → Acesso ao painel</strong>.
        </p>
        <p className="mt-4 text-[12px] text-ink/40">Enquanto isso, você pode encerrar a sessão pelo botão no topo da página.</p>
      </div>
    );
  }

  const { barber, stats, settings } = data;

  return (
    <>
      {/* Cabeçalho */}
      <div className="mb-7 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <p className="kicker text-copper-deep">Área do profissional</p>
          <h1 className="mt-2 text-[28px] font-semibold leading-[1.05] tracking-[-0.045em] text-ink sm:text-[34px]">
            Olá, {firstName(barber.name)}
          </h1>
          <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13.5px] text-ink/55">
            <CalendarDays className="h-4 w-4 text-copper-deep" />
            {dateStrToLong(data.todayStr)}
            <span className="text-ink/25">·</span>
            {stats.todayCount === 0
              ? 'Nenhum atendimento hoje'
              : `${stats.todayCount} atendimento${stats.todayCount === 1 ? '' : 's'} hoje`}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {!barber.active ? (
            <span className="rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-[11px] font-semibold text-amber-800">
              Perfil inativo no site
            </span>
          ) : null}
          <Button variant="outline-dark" size="sm" onClick={() => void load(true)} disabled={refreshing}>
            {refreshing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
            Atualizar
          </Button>
        </div>
      </div>

      {/* Indicadores */}
      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-[14px] border border-ink/[0.07] bg-white p-5">
          <div className="flex items-start justify-between gap-3">
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-ink/45">Hoje</p>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-copper/10 text-copper-deep"><Clock className="h-[17px] w-[17px]" strokeWidth={1.9} /></span>
          </div>
          <p className="mt-3 text-[30px] font-semibold leading-none tracking-[-0.04em] text-ink">{stats.todayCount}</p>
          <p className="mt-2 text-[12px] text-ink/50">{stats.todayDone} concluído{stats.todayDone === 1 ? '' : 's'} · {Math.max(0, stats.todayCount - stats.todayDone)} em aberto</p>
        </div>
        <div className="rounded-[14px] border border-ink/[0.07] bg-white p-5">
          <div className="flex items-start justify-between gap-3">
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-ink/45">Próximos</p>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-50 text-sky-700"><CalendarClock className="h-[17px] w-[17px]" strokeWidth={1.9} /></span>
          </div>
          <p className="mt-3 text-[30px] font-semibold leading-none tracking-[-0.04em] text-ink">{stats.upcomingCount}</p>
          <p className="mt-2 text-[12px] text-ink/50">agendados ou confirmados à frente</p>
        </div>
        <div className="rounded-[14px] border border-ink/[0.07] bg-white p-5">
          <div className="flex items-start justify-between gap-3">
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-ink/45">Concluídos no mês</p>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700"><Check className="h-[17px] w-[17px]" strokeWidth={2} /></span>
          </div>
          <p className="mt-3 text-[30px] font-semibold leading-none tracking-[-0.04em] text-ink">{stats.monthCompletedCount}</p>
          <p className="mt-2 text-[12px] text-ink/50">atendimentos finalizados</p>
        </div>
        <div className="rounded-[14px] border border-ink/[0.07] bg-graphite p-5 text-paper">
          <div className="flex items-start justify-between gap-3">
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-paper/55">Recebido no mês</p>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/10 text-copper-soft"><Wallet className="h-[17px] w-[17px]" strokeWidth={1.9} /></span>
          </div>
          <p className="mt-3 text-[28px] font-semibold leading-none tracking-[-0.04em] text-paper">{formatBRL(stats.monthRevenueCents)}</p>
          <p className="mt-2 text-[12px] text-paper/50">{stats.monthPaidCount} pagamento{stats.monthPaidCount === 1 ? '' : 's'} registrado{stats.monthPaidCount === 1 ? '' : 's'}</p>
        </div>
      </div>

      {perf ? (
        <div className="mb-6 grid gap-4 sm:grid-cols-3">
          <div className="rounded-[14px] border border-ink/[0.07] bg-white p-5">
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-ink/45">Comissão no mês</p>
            <p className="mt-2.5 text-[24px] font-semibold leading-none tracking-[-0.04em] text-ink">{formatBRL(perf.stats.monthCommissionCents)}</p>
            <p className="mt-2 text-[12px] text-ink/50">
              {perf.barber.commissionPercent}% sobre {formatBRL(perf.stats.monthRevenueCents)} recebidos
            </p>
          </div>
          <div className="rounded-[14px] border border-ink/[0.07] bg-white p-5">
            <div className="flex items-start justify-between gap-3">
              <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-ink/45">Resumo da semana</p>
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700"><TrendingUp className="h-[17px] w-[17px]" strokeWidth={1.9} /></span>
            </div>
            <p className="mt-3 text-[24px] font-semibold leading-none tracking-[-0.04em] text-ink">{formatBRL(perf.stats.weekRevenueCents)}</p>
            <p className="mt-2 text-[12px] text-ink/50">recebidos nesta semana · comissão {formatBRL(perf.stats.weekCommissionCents)}</p>
          </div>
          <div className="rounded-[14px] border border-ink/[0.07] bg-white p-5">
            <div className="flex items-start justify-between gap-3">
              <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-ink/45">Avaliação média</p>
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-50 text-amber-600"><Star className="h-[17px] w-[17px]" strokeWidth={1.9} /></span>
            </div>
            <p className="mt-3 text-[24px] font-semibold leading-none tracking-[-0.04em] text-ink">
              {perf.rating.total > 0 ? perf.rating.avgBarberRating.toFixed(2) : '—'}
            </p>
            <p className="mt-2 text-[12px] text-ink/50">
              {perf.rating.total > 0
                ? `${perf.rating.total} avaliaç${perf.rating.total === 1 ? 'ão' : 'ões'} recebida${perf.rating.total === 1 ? '' : 's'}`
                : 'Nenhuma avaliação recebida ainda'}
            </p>
          </div>
        </div>
      ) : null}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-5">
          {/* Hoje */}
          <SectionCard
            title="Hoje"
            description="Atendimentos do dia. Confirme, inicie, conclua ou registre ausências."
            actions={<span className="rounded-full bg-ink/[0.05] px-2.5 py-1 text-[11.5px] font-bold text-ink/60">{groups.today.length}</span>}
            bodyClassName="p-0"
          >
            {groups.today.length === 0 ? (
              <EmptyState compact icon={CalendarDays} title="Agenda livre hoje" description="Nenhum atendimento marcado para esta data." />
            ) : (
              <ul className="divide-y divide-ink/[0.06]">
                {groups.today.map((item) => (
                  <AppointmentRow
                    key={item.id}
                    item={item}
                    tz={tz}
                    pending={pending}
                    onStatus={(next) => void changeStatus(item, next)}
                    onOpenDialog={(kind) => openDialog(item, kind)}
                    onPay={() => setPaying(item)}
                  />
                ))}
              </ul>
            )}
          </SectionCard>

          {/* Próximos */}
          <SectionCard
            title="Próximos agendamentos"
            description="Agendamentos futuros aguardando confirmação ou atendimento."
            actions={<span className="rounded-full bg-ink/[0.05] px-2.5 py-1 text-[11.5px] font-bold text-ink/60">{groups.upcoming.length}</span>}
            bodyClassName="p-0"
          >
            {groups.upcoming.length === 0 ? (
              <EmptyState compact icon={CalendarClock} title="Nenhum agendamento futuro" description="Novos agendamentos confirmados aparecerão aqui automaticamente." />
            ) : (
              <ul className="divide-y divide-ink/[0.06]">
                {groups.upcoming.map((item) => (
                  <AppointmentRow
                    key={item.id}
                    item={item}
                    tz={tz}
                    pending={pending}
                    showDate
                    onStatus={(next) => void changeStatus(item, next)}
                    onOpenDialog={(kind) => openDialog(item, kind)}
                    onPay={() => setPaying(item)}
                  />
                ))}
              </ul>
            )}
          </SectionCard>

          {/* Histórico */}
          <SectionCard
            title="Histórico recente"
            description="Últimos 30 dias de atendimentos realizados, cancelados e ausências."
            bodyClassName="p-0"
          >
            {groups.history.length === 0 ? (
              <EmptyState compact icon={Scissors} title="Sem registros no histórico" description="Atendimentos passados aparecerão aqui." />
            ) : (
              <ul className="divide-y divide-ink/[0.06]">
                {groups.history.map((item) => (
                  <li key={item.id} className="flex flex-col gap-2 px-5 py-3.5 sm:flex-row sm:items-center sm:gap-4">
                    <div className="flex w-[118px] shrink-0 flex-col">
                      <span className="text-[12.5px] font-bold text-ink">{dateStrToLong(dateStrInTz(new Date(item.startsAt), tz)).split(',')[0]} {formatTime(item.startsAt, tz)}</span>
                      <span className="text-[11px] text-ink/45">{formatDuration(item.durationMin)}</span>
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13.5px] font-semibold text-ink">{item.clientName}</p>
                      <p className="truncate text-[12px] text-ink/50">{item.serviceName} · {formatBRL(item.priceCents)}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <StatusBadge status={item.status} />
                      {item.status === 'completed' ? <PaymentPill status={item.paymentStatus} /> : null}
                      {item.status === 'completed' && item.paymentStatus !== 'paid' ? (
                        <Button variant="outline-dark" size="sm" className="h-8! px-3 text-[11.5px]!" onClick={() => setPaying(item)}>
                          <Wallet className="h-3.5 w-3.5" /> Registrar pagamento
                        </Button>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>
        </div>

        {/* Perfil e agenda */}
        <aside className="space-y-5">
          <SectionCard title="Meu perfil" bodyClassName="p-5">
            <div className="flex items-center gap-3.5">
              {barber.photoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={barber.photoUrl} alt={barber.name} className="h-16 w-16 shrink-0 rounded-2xl object-cover" />
              ) : (
                <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-ink text-[18px] font-extrabold text-paper">
                  {firstName(barber.name).slice(0, 1)}
                </span>
              )}
              <div className="min-w-0">
                <p className="truncate text-[15px] font-semibold tracking-[-0.02em] text-ink">{barber.name}</p>
                {barber.specialties.length ? (
                  <p className="mt-1 text-[12px] leading-relaxed text-ink/50">{barber.specialties.join(' · ')}</p>
                ) : null}
              </div>
            </div>
            {barber.bio ? <p className="mt-4 text-[12.5px] leading-relaxed text-ink/55">{barber.bio}</p> : null}
            {barber.serviceNames.length ? (
              <div className="mt-4">
                <p className="text-[10.5px] font-bold uppercase tracking-[0.16em] text-ink/40">Serviços que realiza</p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {barber.serviceNames.map((name) => (
                    <span key={name} className="rounded-full bg-bone px-2.5 py-1 text-[11.5px] font-semibold text-ink/70">{name}</span>
                  ))}
                </div>
              </div>
            ) : null}
            <p className="mt-4 border-t border-ink/[0.06] pt-3 text-[11.5px] leading-relaxed text-ink/40">
              Bio, serviços e horários são editados pelo administrador em Barbeiros. Você pode atualizar sua foto em{' '}
              <Link href="/barber/perfil" className="font-semibold text-copper-deep underline-offset-2 hover:underline">Perfil</Link>.
            </p>
            <Link
              href="/barber/desempenho"
              className="mt-3 inline-flex items-center gap-1.5 text-[12px] font-semibold text-copper-deep hover:text-copper"
            >
              Ver meu desempenho completo <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </SectionCard>

          <SectionCard title="Minha semana" description="Horário individual de trabalho" bodyClassName="p-5">
            <ul className="space-y-2">
              {barber.schedule.map((day) => (
                <li key={day.weekday} className="flex items-center justify-between gap-3 text-[12.5px]">
                  <span className={`w-9 font-semibold ${day.isDayOff ? 'text-ink/35' : 'text-ink/75'}`}>{WEEKDAYS_SHORT[day.weekday]}</span>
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
          </SectionCard>

          <div className="rounded-[14px] border border-ink/[0.07] bg-white p-5 text-[12px] leading-relaxed text-ink/50">
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-ink/45">Regras da casa</p>
            <ul className="mt-2.5 space-y-1.5">
              <li>Cancelamento pelo cliente com até {settings.cancellationHours}h de antecedência.</li>
              <li>Reagendamento pelo cliente com até {settings.rescheduleHours}h de antecedência.</li>
              <li>O faturamento do painel considera apenas pagamentos registrados.</li>
            </ul>
          </div>
        </aside>
      </div>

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
            ? <>Cancelar o atendimento de <strong className="font-semibold text-ink">{dialog.appointment.clientName}</strong> ({dialog.appointment.serviceName}) em {formatTime(dialog.appointment.startsAt, tz)}? O horário será liberado na agenda.</>
            : <>Marcar que <strong className="font-semibold text-ink">{dialog.appointment.clientName}</strong> não compareceu ao atendimento das {formatTime(dialog.appointment.startsAt, tz)}? O horário ficará registrado como ausência.</>
        ) : ''}
        confirmLabel={dialog?.kind === 'cancelled' ? 'Cancelar agendamento' : 'Marcar ausência'}
        cancelLabel="Voltar"
        tone="danger"
        loading={pending !== null && dialog !== null && pending.startsWith(`${dialog.appointment.id}:`)}
        error={dialogError}
        onClose={() => { if (pending === null) setDialog(null); }}
        onConfirm={() => {
          if (!dialog) return;
          void changeStatus(dialog.appointment, dialog.kind, reason.trim() || undefined);
        }}
      >
        <label htmlFor="barber-close-reason" className="field-label">Motivo (opcional)</label>
        <input
          id="barber-close-reason"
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

function AppointmentRow({
  item, tz, pending, showDate = false, onStatus, onOpenDialog, onPay,
}: {
  item: AdminAppointment;
  tz: string;
  pending: string | null;
  showDate?: boolean;
  onStatus: (next: AppointmentStatus) => void;
  onOpenDialog: (kind: 'cancelled' | 'no_show') => void;
  onPay: () => void;
}) {
  const action = primaryAction(item.status);
  const closable = canClose(item.status);
  const busy = pending !== null && pending.startsWith(`${item.id}:`);
  const phoneDigits = item.clientPhone ? onlyDigits(item.clientPhone) : '';
  const waPhone = phoneDigits.length >= 10 ? (phoneDigits.startsWith('55') ? phoneDigits : `55${phoneDigits}`) : '';
  const dateLabel = showDate ? dateStrToLong(dateStrInTz(new Date(item.startsAt), tz)).split(',')[0] : '';
  const muted = item.status === 'cancelled' || item.status === 'no_show';

  return (
    <li className={`flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:gap-4 ${muted ? 'opacity-65' : ''}`}>
      <div className="flex w-[86px] shrink-0 flex-col">
        {showDate ? <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-copper-deep">{dateLabel}</span> : null}
        <span className="text-[16px] font-bold leading-tight tracking-[-0.02em] text-ink">{formatTime(item.startsAt, tz)}</span>
        <span className="text-[11px] font-medium text-ink/45">até {formatTime(item.endsAt, tz)}</span>
      </div>

      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <p className="truncate text-[14px] font-semibold tracking-[-0.01em] text-ink">{item.clientName}</p>
          <span className="rounded bg-ink/[0.05] px-1.5 py-0.5 font-mono text-[10.5px] font-semibold text-ink/50">{item.code}</span>
        </div>
        <p className="mt-0.5 text-[12.5px] text-ink/55">
          {item.serviceName} · {formatDuration(item.durationMin)} · <span className="font-semibold text-ink/70">{formatBRL(item.priceCents)}</span>
        </p>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-ink/45">
          {item.clientPhone ? (
            <span className="inline-flex items-center gap-1">
              <Phone className="h-3 w-3" />
              <span>{formatPhone(item.clientPhone)}</span>
            </span>
          ) : null}
          {waPhone ? (
            <a
              href={`https://wa.me/${waPhone}`}
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-emerald-700 underline-offset-2 hover:underline"
            >
              WhatsApp
            </a>
          ) : null}
          {item.notes ? <span className="truncate text-ink/40">“{item.notes}”</span> : null}
        </div>
      </div>

      <div className="flex shrink-0 flex-col items-start gap-2 sm:items-end">
        <div className="flex flex-wrap items-center gap-1.5">
          <StatusBadge status={item.status} />
          {item.status === 'completed' || item.paymentStatus ? <PaymentPill status={item.paymentStatus} /> : null}
        </div>
        {action || closable || (item.status === 'completed' && item.paymentStatus !== 'paid') ? (
          <div className="flex flex-wrap items-center gap-1.5">
            {action ? (
              <Button
                variant={action.variant}
                size="sm"
                className="h-8! px-3 text-[11.5px]!"
                disabled={busy}
                onClick={() => onStatus(action.next)}
              >
                {busy && pending === `${item.id}:${action.next}` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : action.next === 'confirmed' ? <Check className="h-3.5 w-3.5" /> : action.next === 'in_progress' ? <Play className="h-3.5 w-3.5" /> : <Check className="h-3.5 w-3.5" />}
                {action.label}
              </Button>
            ) : null}
            {item.status === 'completed' && item.paymentStatus !== 'paid' ? (
              <Button variant="copper" size="sm" className="h-8! px-3 text-[11.5px]!" disabled={busy} onClick={onPay}>
                <Wallet className="h-3.5 w-3.5" /> Registrar pagamento
              </Button>
            ) : null}
            {closable ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => onOpenDialog('no_show')}
                className="inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-[11.5px] font-semibold text-ink/50 transition-colors hover:bg-orange-50 hover:text-orange-700 disabled:opacity-40"
              >
                <UserX className="h-3.5 w-3.5" /> Não compareceu
              </button>
            ) : null}
            {closable ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => onOpenDialog('cancelled')}
                className="inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-[11.5px] font-semibold text-ink/50 transition-colors hover:bg-red-50 hover:text-red-700 disabled:opacity-40"
              >
                <XCircle className="h-3.5 w-3.5" /> Cancelar
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </li>
  );
}
