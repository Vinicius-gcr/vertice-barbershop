'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle, BarChart3, Check, CircleDollarSign, Loader2, RefreshCw, Star, TrendingUp, Wallet,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { EmptyState, LoadingBlock, SectionCard } from '@/components/admin/AdminUI';
import { Stars } from '@/components/account/parts';
import { ApiClientError, apiFetch } from '@/lib/client-api';
import { formatBRL, formatBRLCompact, formatDateLong, formatDateTime } from '@/lib/format';
import type { BarberPerformance as BarberPerformanceData } from '@/types/expansion';

export function BarberPerformance() {
  const [perf, setPerf] = useState<BarberPerformanceData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [linked, setLinked] = useState(true);

  const load = useCallback(async (silent = false) => {
    if (silent) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ performance: BarberPerformanceData | null }>('/api/barber/performance');
      setPerf(res.performance);
      setLinked(Boolean(res.performance));
    } catch (err) {
      const message = err instanceof ApiClientError ? err.message : 'Não foi possível carregar seu desempenho.';
      if (silent) setError(message);
      else setError(message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading && !perf) {
    return (
      <div className="space-y-5">
        <div className="h-20 animate-pulse rounded-2xl bg-ink/[0.05]" />
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 6 }).map((_, index) => (
            <div key={index} className="h-[112px] animate-pulse rounded-[14px] bg-white" />
          ))}
        </div>
        <div className="admin-surface"><LoadingBlock label="Carregando seu desempenho…" /></div>
      </div>
    );
  }

  if (error && !perf) {
    return (
      <div className="admin-surface flex flex-col items-center gap-3 px-6 py-16 text-center">
        <AlertCircle className="h-6 w-6 text-red-600" />
        <p className="text-[13.5px] font-medium text-ink/70">{error}</p>
        <Button variant="outline-dark" size="sm" onClick={() => void load()}>Tentar novamente</Button>
      </div>
    );
  }

  if (!linked || !perf) {
    return (
      <div className="admin-surface mx-auto max-w-xl px-6 py-12 text-center sm:px-10">
        <BarChart3 className="mx-auto h-7 w-7 text-ink/30" />
        <h1 className="mt-4 text-[20px] font-semibold tracking-[-0.03em] text-ink">Acesso ainda não vinculado</h1>
        <p className="mx-auto mt-2 max-w-md text-[13.5px] leading-relaxed text-ink/55">
          Sua conta ainda não está ligada a um profissional da equipe, então não há indicadores para exibir.
        </p>
      </div>
    );
  }

  const tz = perf.timezone;
  const { stats, rating, monthly, topServices, commissions, reviews, barber } = perf;
  const maxRevenue = Math.max(1, ...monthly.map((m) => m.revenueCents));

  return (
    <>
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <p className="kicker text-copper-deep">Meu desempenho</p>
          <h1 className="mt-2 text-[28px] font-semibold leading-[1.05] tracking-[-0.045em] text-ink sm:text-[34px]">Resultados e comissões</h1>
          <p className="mt-2 max-w-xl text-[13.5px] leading-relaxed text-ink/55">
            Indicadores calculados pelo servidor com base apenas em pagamentos efetivamente registrados. Comissão configurada: <strong className="font-semibold text-ink/75">{barber.commissionPercent}%</strong>.
          </p>
        </div>
        <Button variant="outline-dark" size="sm" onClick={() => void load(true)} disabled={refreshing} className="shrink-0 self-start sm:self-auto">
          {refreshing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
          Atualizar
        </Button>
      </div>

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <div className="rounded-[14px] border border-ink/[0.07] bg-white p-5">
          <div className="flex items-start justify-between gap-3">
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-ink/45">Atendimentos no mês</p>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700"><Check className="h-[17px] w-[17px]" strokeWidth={2} /></span>
          </div>
          <p className="mt-3 text-[30px] font-semibold leading-none tracking-[-0.04em] text-ink">{stats.monthCompleted}</p>
          <p className="mt-2 text-[12px] text-ink/50">atendimentos concluídos neste mês</p>
        </div>
        <div className="rounded-[14px] border border-ink/[0.07] bg-white p-5">
          <div className="flex items-start justify-between gap-3">
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-ink/45">Faturamento no mês</p>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-50 text-sky-700"><TrendingUp className="h-[17px] w-[17px]" strokeWidth={1.9} /></span>
          </div>
          <p className="mt-3 text-[26px] font-semibold leading-none tracking-[-0.04em] text-ink">{formatBRL(stats.monthRevenueCents)}</p>
          <p className="mt-2 text-[12px] text-ink/50">{stats.monthPaidCount} pagamento{stats.monthPaidCount === 1 ? '' : 's'} registrado{stats.monthPaidCount === 1 ? '' : 's'}</p>
        </div>
        <div className="rounded-[14px] border border-ink/[0.07] bg-graphite p-5 text-paper">
          <div className="flex items-start justify-between gap-3">
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-paper/55">Comissão no mês</p>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/10 text-copper-soft"><CircleDollarSign className="h-[17px] w-[17px]" strokeWidth={1.9} /></span>
          </div>
          <p className="mt-3 text-[26px] font-semibold leading-none tracking-[-0.04em] text-paper">{formatBRL(stats.monthCommissionCents)}</p>
          <p className="mt-2 text-[12px] text-paper/50">{barber.commissionPercent}% dos valores recebidos</p>
        </div>
        <div className="rounded-[14px] border border-ink/[0.07] bg-white p-5">
          <div className="flex items-start justify-between gap-3">
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-ink/45">Ticket médio</p>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-50 text-amber-700"><Wallet className="h-[17px] w-[17px]" strokeWidth={1.9} /></span>
          </div>
          <p className="mt-3 text-[26px] font-semibold leading-none tracking-[-0.04em] text-ink">{formatBRL(stats.monthTicketCents)}</p>
          <p className="mt-2 text-[12px] text-ink/50">valor médio por pagamento no mês</p>
        </div>
        <div className="rounded-[14px] border border-ink/[0.07] bg-white p-5">
          <div className="flex items-start justify-between gap-3">
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-ink/45">Esta semana</p>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700"><TrendingUp className="h-[17px] w-[17px]" strokeWidth={1.9} /></span>
          </div>
          <p className="mt-3 text-[26px] font-semibold leading-none tracking-[-0.04em] text-ink">{formatBRL(stats.weekRevenueCents)}</p>
          <p className="mt-2 text-[12px] text-ink/50">recebidos · comissão {formatBRL(stats.weekCommissionCents)}</p>
        </div>
        <div className="rounded-[14px] border border-ink/[0.07] bg-white p-5">
          <div className="flex items-start justify-between gap-3">
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-ink/45">Avaliação média</p>
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-50 text-amber-600"><Star className="h-[17px] w-[17px]" strokeWidth={1.9} /></span>
          </div>
          <div className="mt-3 flex items-end gap-2">
            <p className="text-[26px] font-semibold leading-none tracking-[-0.04em] text-ink">{rating.total > 0 ? rating.avgRating.toFixed(2) : '—'}</p>
            {rating.total > 0 ? <Stars value={Math.round(rating.avgRating)} className="mb-0.5" /> : null}
          </div>
          <p className="mt-2 text-[12px] text-ink/50">
            {rating.total > 0
              ? `Experiência geral ${rating.avgRating.toFixed(2)} · profissional ${rating.avgBarberRating.toFixed(2)} · ${rating.total} avaliaç${rating.total === 1 ? 'ão' : 'ões'}`
              : 'Nenhuma avaliação recebida ainda'}
          </p>
        </div>
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <SectionCard title="Evolução mensal" description="Faturamento e comissão dos últimos 6 meses (pagamentos registrados)." bodyClassName="p-5">
          <div className="flex h-[220px] items-end gap-3">
            {monthly.map((m) => {
              const height = Math.max(3, Math.round((m.revenueCents / maxRevenue) * 100));
              return (
                <div key={m.month} className="flex min-w-0 flex-1 flex-col items-center gap-2">
                  <span className="text-[10.5px] font-semibold tabular-nums text-ink/55">{m.revenueCents > 0 ? formatBRLCompact(m.revenueCents) : '—'}</span>
                  <div className="flex h-[150px] w-full items-end justify-center">
                    <div
                      className="w-full max-w-[38px] rounded-t-lg bg-ink transition-all"
                      style={{ height: `${height}%` }}
                      title={`${m.label}: ${formatBRL(m.revenueCents)} recebidos · comissão ${formatBRL(m.commissionCents)} · ${m.completed} atendimentos`}
                    />
                  </div>
                  <span className="text-[11px] font-bold uppercase tracking-[0.06em] text-ink/45">{m.label}</span>
                </div>
              );
            })}
          </div>
          <p className="mt-4 border-t border-ink/[0.06] pt-3 text-[11.5px] text-ink/45">Passe o cursor sobre as barras para ver comissão e atendimentos concluídos em cada mês.</p>
        </SectionCard>

        <SectionCard title="Serviços mais realizados" description="Ranking por atendimentos concluídos." bodyClassName="p-0">
          {topServices.length === 0 ? (
            <EmptyState compact icon={BarChart3} title="Sem atendimentos concluídos" description="Os serviços mais realizados por você aparecerão aqui." />
          ) : (
            <ul className="divide-y divide-ink/[0.06]">
              {topServices.map((service, index) => (
                <li key={service.name} className="flex items-center gap-3.5 px-5 py-3">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-ink/[0.06] text-[11.5px] font-extrabold text-ink/60">{index + 1}</span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13.5px] font-semibold text-ink">{service.name}</p>
                    <p className="text-[11.5px] text-ink/45">{service.count} atendimento{service.count === 1 ? '' : 's'}</p>
                  </div>
                  <span className="shrink-0 text-[12.5px] font-semibold tabular-nums text-ink/70">{formatBRL(service.revenueCents)}</span>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>

        <SectionCard title="Histórico de comissões" description="Cada pagamento registrado nos seus atendimentos e a comissão correspondente." bodyClassName="p-0">
          {commissions.length === 0 ? (
            <EmptyState compact icon={Wallet} title="Nenhuma comissão registrada" description="Ao registrar pagamentos dos seus atendimentos, as comissões aparecerão aqui." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-left text-[12.5px]">
                <thead>
                  <tr className="border-b border-ink/[0.06] text-[10.5px] font-bold uppercase tracking-[0.12em] text-ink/40">
                    <th className="px-5 py-2.5">Pagamento</th>
                    <th className="px-4 py-2.5">Serviço</th>
                    <th className="px-4 py-2.5 text-right">Valor</th>
                    <th className="px-4 py-2.5 text-right">%</th>
                    <th className="px-5 py-2.5 text-right">Comissão</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink/[0.05]">
                  {commissions.map((c) => (
                    <tr key={c.paymentId}>
                      <td className="px-5 py-3">
                        <p className="font-semibold text-ink">{formatDateTime(c.paidAt, tz)}</p>
                        <p className="font-mono text-[10.5px] text-ink/40">#{c.appointmentCode}</p>
                      </td>
                      <td className="px-4 py-3 text-ink/70">{c.serviceName}</td>
                      <td className="px-4 py-3 text-right tabular-nums text-ink/70">{formatBRL(c.amountCents)}</td>
                      <td className="px-4 py-3 text-right tabular-nums text-ink/50">{c.commissionPercent}%</td>
                      <td className="px-5 py-3 text-right font-semibold tabular-nums text-ink">{formatBRL(c.commissionCents)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </SectionCard>

        <SectionCard title="Avaliações recebidas" description="Comentários dos clientes sobre os seus atendimentos." actions={<span className="rounded-full bg-ink/[0.05] px-2.5 py-1 text-[11.5px] font-bold text-ink/60">{reviews.length}</span>} bodyClassName="p-0">
          {reviews.length === 0 ? (
            <EmptyState compact icon={Star} title="Nenhuma avaliação recebida" description="Quando um cliente avaliar um atendimento seu, a avaliação aparecerá aqui." />
          ) : (
            <ul className="max-h-[420px] divide-y divide-ink/[0.06] overflow-y-auto">
              {reviews.map((review) => (
                <li key={review.id} className={`px-5 py-4 ${!review.visible ? 'bg-bone/40' : ''}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Stars value={review.rating} />
                    <span className="text-[11.5px] text-ink/45">{formatDateLong(review.createdAt, tz)}</span>
                  </div>
                  <p className="mt-1 text-[12px] text-ink/50">
                    {review.clientDisplay} · {review.serviceName} · profissional: <strong className="font-semibold text-ink/70">{review.barberRating}/5</strong>
                  </p>
                  {review.comment ? <p className="mt-2 text-[13px] leading-relaxed text-ink/70">“{review.comment}”</p> : null}
                  {!review.visible ? <p className="mt-2 text-[11.5px] font-semibold text-amber-700">Comentário ocultado pela moderação.</p> : null}
                  {review.reply ? (
                    <div className="mt-2.5 border-l-2 border-copper pl-3">
                      <p className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-copper-deep">Resposta da barbearia</p>
                      <p className="mt-1 text-[12.5px] leading-relaxed text-ink/65">{review.reply}</p>
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </SectionCard>
      </div>
    </>
  );
}
