'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Activity, AlertCircle, CalendarDays, CircleDollarSign, Clock, Loader2, RefreshCw, Scissors, TrendingUp, Users, Wallet,
} from 'lucide-react';
import {
  Area, CartesianGrid, ComposedChart, Bar, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { Button } from '@/components/ui/Button';
import { AdminPageHeader, EmptyState, PaymentPill, SectionCard, StatusBadge, TableSkeleton } from '@/components/admin/AdminUI';
import { ApiClientError, apiFetch } from '@/lib/client-api';
import {
  formatBRL, formatBRLCompact, formatDateShort, formatDateTime, formatMonthYear, formatTime,
} from '@/lib/format';
import type { AdminDashboardData } from '@/types/admin';

const ACTION_LABELS: Record<string, string> = {
  'appointment.created': 'Novo agendamento criado',
  'appointment.created_manual': 'Agendamento manual criado',
  'appointment.updated': 'Agendamento atualizado',
  'appointment.cancelled': 'Agendamento cancelado',
  'appointment.rescheduled': 'Agendamento reagendado',
  'appointment.status_changed': 'Status de agendamento alterado',
  'payment.registered': 'Pagamento registrado',
  'payment.refunded': 'Pagamento estornado',
  'client.created': 'Cliente cadastrado',
  'client.updated': 'Cliente atualizado',
  'client.deleted': 'Cliente excluído',
  'service.created': 'Serviço criado',
  'service.updated': 'Serviço atualizado',
  'service.deleted': 'Serviço excluído',
  'barber.created': 'Profissional cadastrado',
  'barber.updated': 'Profissional atualizado',
  'barber.deleted': 'Profissional excluído',
  'block.created': 'Bloqueio de agenda criado',
  'block.deleted': 'Bloqueio de agenda removido',
  'settings.updated': 'Configurações atualizadas',
  'review.created': 'Depoimento criado',
  'review.updated': 'Depoimento atualizado',
  'review.deleted': 'Depoimento excluído',
  'gallery.created': 'Imagem adicionada à galeria',
  'gallery.updated': 'Imagem da galeria atualizada',
  'gallery.deleted': 'Imagem removida da galeria',
  'account.profile_updated': 'Cliente atualizou o perfil',
  'account.password_changed': 'Cliente alterou a senha',
};

type ChartPoint = {
  date: string;
  label: string;
  revenue: number;
  revenueCents: number;
  paidCount: number;
  appointments: number;
  completed: number;
};

function ChartTooltip({ active, payload }: { active?: boolean; payload?: Array<{ payload: ChartPoint }> }) {
  if (!active || !payload?.length) return null;
  const point = payload[0].payload;
  return (
    <div className="rounded-xl border border-ink/10 bg-white px-3.5 py-2.5 text-[12px] shadow-lg">
      <p className="font-semibold text-ink">{formatDateShort(`${point.date}T12:00:00Z`, 'UTC')}</p>
      <p className="mt-1 text-ink/60">Recebido: <span className="font-semibold text-ink">{formatBRL(point.revenueCents)}</span></p>
      <p className="text-ink/60">Atendimentos: <span className="font-semibold text-ink">{point.appointments}</span> ({point.completed} concluídos)</p>
    </div>
  );
}

function KpiCard({
  label, value, hint, icon: Icon, tone = 'default',
}: {
  label: string;
  value: string;
  hint: string;
  icon: typeof Wallet;
  tone?: 'default' | 'copper' | 'amber' | 'dark';
}) {
  const toneClass = {
    default: 'bg-white text-ink',
    copper: 'bg-gradient-to-br from-copper to-copper-deep text-ink',
    amber: 'bg-amber-50 text-amber-950 border-amber-200!',
    dark: 'bg-graphite text-paper',
  }[tone];
  const muted = tone === 'copper' || tone === 'dark' ? 'text-current/70' : 'text-ink/50';
  const iconClass = tone === 'copper' || tone === 'dark' ? 'bg-white/15 text-current' : tone === 'amber' ? 'bg-amber-100 text-amber-800' : 'bg-bone text-copper-deep';
  return (
    <div className={`rounded-[14px] border border-ink/[0.07] p-5 shadow-[0_1px_2px_rgba(9,9,10,0.03)] ${toneClass}`}>
      <div className="flex items-start justify-between gap-3">
        <p className={`text-[11px] font-bold uppercase tracking-[0.16em] ${muted}`}>{label}</p>
        <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${iconClass}`}>
          <Icon className="h-[17px] w-[17px]" strokeWidth={1.9} />
        </span>
      </div>
      <p className="mt-3 text-[26px] font-semibold leading-none tracking-[-0.04em]">{value}</p>
      <p className={`mt-2 text-[12px] leading-relaxed ${muted}`}>{hint}</p>
    </div>
  );
}

export function DashboardView() {
  const [data, setData] = useState<AdminDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setError(null);
    try {
      const result = await apiFetch<AdminDashboardData>('/api/admin/dashboard');
      setData(result);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Não foi possível carregar o dashboard.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const tz = data?.timezone ?? 'America/Sao_Paulo';
  const series: ChartPoint[] = (data?.series ?? []).map((point) => ({
    date: point.date,
    label: point.date.slice(8, 10) + '/' + point.date.slice(5, 7),
    revenue: point.revenueCents / 100,
    revenueCents: point.revenueCents,
    paidCount: point.paidCount,
    appointments: point.appointments,
    completed: point.completed,
  }));

  const maxServiceRevenue = Math.max(1, ...(data?.topServices ?? []).map((s) => s.revenueCents));

  return (
    <div>
      <AdminPageHeader
        kicker="Visão geral"
        title="Dashboard"
        description={data ? `Movimento da barbearia em ${formatMonthYear(`${data.monthLabel}T12:00:00Z`, 'UTC')}. O faturamento considera apenas pagamentos efetivamente registrados.` : 'Acompanhe faturamento, atendimentos e a performance da equipe.'}
        actions={
          <>
            <Button variant="outline-dark" size="sm" onClick={() => void load(true)} disabled={loading}>
              {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
              Atualizar
            </Button>
            <Button href="/admin/agendamentos" size="sm">
              <CalendarDays className="h-3.5 w-3.5" />
              Abrir agenda
            </Button>
          </>
        }
      />

      {error ? (
        <div className="admin-surface flex flex-col items-center gap-3 px-6 py-12 text-center">
          <AlertCircle className="h-6 w-6 text-red-600" />
          <p className="text-[13.5px] font-medium text-ink/70">{error}</p>
          <Button variant="outline-dark" size="sm" onClick={() => void load()}>Tentar novamente</Button>
        </div>
      ) : loading && !data ? (
        <div className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-[132px] animate-pulse rounded-[14px] border border-ink/[0.06] bg-white" />
            ))}
          </div>
          <div className="admin-surface"><TableSkeleton rows={7} /></div>
        </div>
      ) : data ? (
        <div className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <KpiCard
              label="Faturamento hoje"
              value={formatBRL(data.today.revenueCents)}
              hint={`${data.today.paidCount} ${data.today.paidCount === 1 ? 'pagamento registrado' : 'pagamentos registrados'} hoje`}
              icon={CircleDollarSign}
              tone="dark"
            />
            <KpiCard
              label="Faturamento no mês"
              value={formatBRL(data.month.revenueCents)}
              hint={`${data.month.paidCount} pagamentos · ticket médio ${formatBRL(data.month.averageTicketCents)}`}
              icon={TrendingUp}
              tone="copper"
            />
            <KpiCard
              label="Atendimentos hoje"
              value={`${data.today.appointmentsActive}`}
              hint={`${data.today.appointmentsTotal} na agenda · ${data.today.byStatus.completed ?? 0} concluídos · ${data.today.byStatus.cancelled ?? 0} cancelados`}
              icon={CalendarDays}
            />
            <div className="rounded-[14px] border border-amber-200 bg-amber-50 p-5">
              <div className="flex items-start justify-between gap-3">
                <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-amber-800/80">A receber</p>
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-800">
                  <Clock className="h-[17px] w-[17px]" strokeWidth={1.9} />
                </span>
              </div>
              <p className="mt-3 text-[26px] font-semibold leading-none tracking-[-0.04em] text-amber-950">{formatBRL(data.pending.unpaidCompletedCents)}</p>
              <p className="mt-2 text-[12px] leading-relaxed text-amber-900/70">
                {data.pending.unpaidCompletedCount} {data.pending.unpaidCompletedCount === 1 ? 'atendimento concluído sem pagamento' : 'atendimentos concluídos sem pagamento'}
              </p>
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <div className="rounded-[14px] border border-ink/[0.07] bg-white px-5 py-4 shadow-[0_1px_2px_rgba(9,9,10,0.03)]">
              <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-ink/40">Atendimentos no mês</p>
              <p className="mt-1 text-[20px] font-semibold tracking-[-0.03em] text-ink">
                {data.month.appointmentsCount}
                <span className="ml-2 text-[12px] font-medium text-ink/45">{data.month.completedCount} concluídos · {data.month.cancelledCount} cancelados</span>
              </p>
            </div>
            <div className="rounded-[14px] border border-ink/[0.07] bg-white px-5 py-4 shadow-[0_1px_2px_rgba(9,9,10,0.03)]">
              <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-ink/40">Estornos no mês</p>
              <p className="mt-1 text-[20px] font-semibold tracking-[-0.03em] text-ink">
                {formatBRL(data.month.refundedCents)}
                <span className="ml-2 text-[12px] font-medium text-ink/45">{data.month.refundedCount} estorno(s)</span>
              </p>
            </div>
            <div className="rounded-[14px] border border-ink/[0.07] bg-white px-5 py-4 shadow-[0_1px_2px_rgba(9,9,10,0.03)]">
              <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-ink/40">Previsto · próximos 7 dias</p>
              <p className="mt-1 text-[20px] font-semibold tracking-[-0.03em] text-ink">
                {formatBRL(data.pending.expectedNext7DaysCents)}
                <span className="ml-2 text-[12px] font-medium text-ink/45">{data.pending.expectedNext7DaysCount} agendamento(s) ativos</span>
              </p>
            </div>
          </div>

          <div className="grid gap-5 xl:grid-cols-[1.55fr_1fr]">
            <SectionCard
              title="Receita e atendimentos · últimos 14 dias"
              description="Valores recebidos por data de pagamento registrado."
              bodyClassName="px-3 pb-4 pt-5 sm:px-5"
            >
              <div className="h-[290px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={series} margin={{ top: 8, right: 8, left: -8, bottom: 0 }}>
                    <defs>
                      <linearGradient id="revFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#c47a4a" stopOpacity={0.35} />
                        <stop offset="100%" stopColor="#c47a4a" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(9,9,10,0.07)" vertical={false} />
                    <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: '#8d8982' }} interval="preserveStartEnd" minTickGap={18} />
                    <YAxis yAxisId="left" tickLine={false} axisLine={false} width={62} tick={{ fontSize: 11, fill: '#8d8982' }} tickFormatter={(value) => formatBRLCompact(Number(value) * 100)} />
                    <YAxis yAxisId="right" orientation="right" hide />
                    <Tooltip content={<ChartTooltip />} cursor={{ fill: 'rgba(9,9,10,0.04)' }} />
                    <Bar yAxisId="right" dataKey="appointments" fill="rgba(9,9,10,0.1)" radius={[4, 4, 0, 0]} barSize={18} />
                    <Area yAxisId="left" type="monotone" dataKey="revenue" stroke="#c47a4a" strokeWidth={2.4} fill="url(#revFill)" activeDot={{ r: 4 }} />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1 px-2 text-[11.5px] font-medium text-ink/50">
                <span className="inline-flex items-center gap-2"><span className="h-2 w-3 rounded-full bg-copper" /> Receita recebida (R$)</span>
                <span className="inline-flex items-center gap-2"><span className="h-2 w-3 rounded-full bg-ink/15" /> Atendimentos (barra)</span>
              </div>
            </SectionCard>

            <SectionCard title="Serviços que mais faturaram" description="Por receita recebida no mês.">
              {data.topServices.length === 0 ? (
                <EmptyState compact icon={Scissors} title="Nenhum pagamento no mês" description="Registre pagamentos para ver o ranking de serviços." />
              ) : (
                <ul className="space-y-4">
                  {data.topServices.map((service, index) => (
                    <li key={service.name}>
                      <div className="flex items-baseline justify-between gap-3">
                        <p className="flex min-w-0 items-baseline gap-2 text-[13px] font-semibold text-ink">
                          <span className="text-[11px] font-bold text-copper-deep">{String(index + 1).padStart(2, '0')}</span>
                          <span className="truncate">{service.name}</span>
                        </p>
                        <p className="shrink-0 text-[13px] font-semibold text-ink">{formatBRL(service.revenueCents)}</p>
                      </div>
                      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-bone">
                        <div className="h-full rounded-full bg-copper" style={{ width: `${Math.max(4, (service.revenueCents / maxServiceRevenue) * 100)}%` }} />
                      </div>
                      <p className="mt-1 text-[11.5px] text-ink/45">{service.paidCount} {service.paidCount === 1 ? 'pagamento' : 'pagamentos'}</p>
                    </li>
                  ))}
                </ul>
              )}
            </SectionCard>
          </div>

          <div className="grid gap-5 xl:grid-cols-[1.35fr_1fr]">
            <SectionCard
              title="Próximos agendamentos"
              description="Os 8 atendimentos ativos mais próximos."
              actions={<Link href="/admin/agendamentos" className="link-line text-[12px] font-semibold text-copper-deep">Ver agenda</Link>}
              bodyClassName="p-0"
            >
              {data.upcoming.length === 0 ? (
                <EmptyState compact icon={CalendarDays} title="Agenda livre à frente" description="Novos agendamentos aparecerão aqui automaticamente." />
              ) : (
                <ul className="divide-y divide-ink/[0.06]">
                  {data.upcoming.map((item) => (
                    <li key={item.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3.5">
                      <div className="flex w-[92px] shrink-0 flex-col">
                        <span className="text-[13px] font-semibold text-ink">{formatTime(item.startsAt, tz)}</span>
                        <span className="text-[11px] text-ink/45">{formatDateShort(item.startsAt, tz)}</span>
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13px] font-semibold text-ink">{item.clientName}</p>
                        <p className="truncate text-[12px] text-ink/50">{item.serviceName} · {item.barberName}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <PaymentPill status={item.paymentStatus} />
                        <StatusBadge status={item.status} />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </SectionCard>

            <SectionCard title="Equipe no mês" description="Atendimentos e receita recebida por profissional." bodyClassName="p-0">
              {data.barbers.length === 0 ? (
                <EmptyState compact icon={Users} title="Nenhum profissional cadastrado" description="Cadastre a equipe em Barbeiros." />
              ) : (
                <ul className="divide-y divide-ink/[0.06]">
                  {data.barbers.map((barber) => (
                    <li key={barber.id} className="flex items-center gap-3.5 px-5 py-3.5">
                      {barber.photoUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={barber.photoUrl} alt="" className="h-10 w-10 shrink-0 rounded-full object-cover" />
                      ) : (
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-bone text-[12px] font-bold text-ink/60">
                          {barber.name.slice(0, 2).toUpperCase()}
                        </span>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13px] font-semibold text-ink">{barber.name}</p>
                        <p className="text-[11.5px] text-ink/50">
                          {barber.appointmentsCount} atendimentos · {barber.completedCount} concluídos
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-[13px] font-semibold text-ink">{formatBRL(barber.revenueCents)}</p>
                        <p className="text-[11px] text-ink/45">{barber.paidCount} pagto(s)</p>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </SectionCard>
          </div>

          <SectionCard title="Atividade recente" description="Últimas operações registradas na auditoria do sistema." bodyClassName="p-0">
            {data.activity.length === 0 ? (
              <EmptyState compact icon={Activity} title="Sem atividades ainda" description="As operações importantes do sistema ficam registradas aqui." />
            ) : (
              <ul className="divide-y divide-ink/[0.06]">
                {data.activity.map((entry) => (
                  <li key={entry.id} className="flex items-start gap-3 px-5 py-3">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-copper" />
                    <div className="min-w-0 flex-1">
                      <p className="text-[12.5px] font-semibold text-ink">{ACTION_LABELS[entry.action] ?? entry.action}</p>
                      <p className="text-[11.5px] text-ink/45">
                        {formatDateTime(entry.createdAt, tz)} · {entry.actorRole}
                        {entry.metadata && typeof entry.metadata.code === 'string' ? ` · código ${entry.metadata.code}` : ''}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>
        </div>
      ) : null}
    </div>
  );
}
