'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle, CalendarRange, Clock, Download, Info, Loader2, ReceiptText, RefreshCw, RotateCcw, Search, TrendingUp, Wallet,
} from 'lucide-react';
import { toast } from 'sonner';
import { Bar, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis, BarChart } from 'recharts';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import {
  AdminPageHeader, EmptyState, LoadingBlock, Pagination, PaymentPill, SectionCard, TableSkeleton, useDebounced,
} from '@/components/admin/AdminUI';
import { PaymentModal, type PayableAppointment } from '@/components/admin/PaymentModal';
import { ApiClientError, apiFetch } from '@/lib/client-api';
import {
  PAYMENT_METHOD_LABELS, addDaysToDateStr, dateStrInTz, formatBRL, formatBRLCompact, formatDateShort, formatDateTime, formatTime,
} from '@/lib/format';
import type { AdminFinancePayment, AdminFinanceResponse } from '@/types/admin';
import type { PaymentMethod } from '@/types';

type Preset = 'today' | '7d' | 'month' | 'lastmonth' | 'custom';
type SeriesPoint = { date: string; label: string; revenueCents: number; count: number };

const METHODS: PaymentMethod[] = ['pix', 'cash', 'credit_card', 'debit_card', 'other'];
const PRESETS: Array<{ key: Preset; label: string }> = [
  { key: 'today', label: 'Hoje' },
  { key: '7d', label: 'Últimos 7 dias' },
  { key: 'month', label: 'Mês atual' },
  { key: 'lastmonth', label: 'Mês anterior' },
];

function presetRange(preset: Exclude<Preset, 'custom'>, todayStr: string): { from: string; to: string } {
  if (preset === 'today') return { from: todayStr, to: todayStr };
  if (preset === '7d') return { from: addDaysToDateStr(todayStr, -6), to: todayStr };
  if (preset === 'month') return { from: `${todayStr.slice(0, 7)}-01`, to: todayStr };
  const base = new Date(`${todayStr.slice(0, 7)}-01T12:00:00Z`);
  base.setUTCMonth(base.getUTCMonth() - 1);
  const year = base.getUTCFullYear();
  const month = base.getUTCMonth();
  const from = `${year}-${String(month + 1).padStart(2, '0')}-01`;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).toISOString().slice(0, 10);
  return { from, to: lastDay };
}

function FinanceTooltip({ active, payload }: { active?: boolean; payload?: Array<{ payload: SeriesPoint }> }) {
  if (!active || !payload?.length) return null;
  const point = payload[0].payload;
  return (
    <div className="rounded-xl border border-ink/10 bg-white px-3.5 py-2.5 text-[12px] shadow-lg">
      <p className="font-semibold text-ink">{formatDateShort(`${point.date}T12:00:00Z`, 'UTC')}</p>
      <p className="mt-1 text-ink/60">Recebido: <span className="font-semibold text-ink">{formatBRL(point.revenueCents)}</span></p>
      <p className="text-ink/60">Pagamentos: <span className="font-semibold text-ink">{point.count}</span></p>
    </div>
  );
}

export function FinanceView({ timezone }: { timezone: string }) {
  const todayStr = useMemo(() => dateStrInTz(new Date(), timezone), [timezone]);
  const initial = useMemo(() => presetRange('month', todayStr), [todayStr]);

  const [preset, setPreset] = useState<Preset>('month');
  const [from, setFrom] = useState(initial.from);
  const [to, setTo] = useState(initial.to);
  const [method, setMethod] = useState('');
  const [status, setStatus] = useState('');
  const [barberId, setBarberId] = useState('');
  const [query, setQuery] = useState('');
  const debouncedQuery = useDebounced(query, 350);
  const [page, setPage] = useState(1);

  const [data, setData] = useState<AdminFinanceResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [barbers, setBarbers] = useState<Array<{ id: string; name: string }>>([]);

  const [refunding, setRefunding] = useState<AdminFinancePayment | null>(null);
  const [refundReason, setRefundReason] = useState('');
  const [refundLoading, setRefundLoading] = useState(false);
  const [refundError, setRefundError] = useState<string | null>(null);

  const [payingAppointment, setPayingAppointment] = useState<PayableAppointment | null>(null);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    apiFetch<{ items: Array<{ id: string; name: string }> }>('/api/admin/barbers')
      .then((res) => setBarbers(res.items.map((b) => ({ id: b.id, name: b.name }))))
      .catch(() => setBarbers([]));
  }, []);

  const load = useCallback(async (silent = false) => {
    if (!from || !to) return;
    if (from > to) {
      setError('A data inicial deve ser anterior ou igual à data final.');
      setLoading(false);
      return;
    }
    if (!silent) setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ from, to, page: String(page), pageSize: '20' });
      if (method) params.set('method', method);
      if (status) params.set('status', status);
      if (barberId) params.set('barberId', barberId);
      if (debouncedQuery.trim()) params.set('q', debouncedQuery.trim());
      const result = await apiFetch<AdminFinanceResponse>(`/api/admin/finance?${params.toString()}`);
      setData(result);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Não foi possível carregar o financeiro.');
    } finally {
      setLoading(false);
    }
  }, [from, to, method, status, barberId, debouncedQuery, page]);

  useEffect(() => {
    void load();
  }, [load]);

  function applyPreset(next: Preset) {
    setPreset(next);
    if (next !== 'custom') {
      const range = presetRange(next, todayStr);
      setFrom(range.from);
      setTo(range.to);
    }
    setPage(1);
  }

  function changeFilter(setter: (value: string) => void, value: string) {
    setter(value);
    setPage(1);
  }

  async function handleRefund() {
    if (!refunding) return;
    setRefundLoading(true);
    setRefundError(null);
    try {
      await apiFetch(`/api/payments/${refunding.id}/refund`, {
        method: 'POST',
        body: { reason: refundReason.trim() || undefined },
      });
      toast.success('Pagamento estornado. O valor saiu do faturamento confirmado.');
      setRefunding(null);
      setRefundReason('');
      await load(true);
    } catch (err) {
      setRefundError(err instanceof ApiClientError ? err.message : 'Não foi possível estornar o pagamento.');
    } finally {
      setRefundLoading(false);
    }
  }

  async function exportCsv() {
    if (!data) return;
    setExporting(true);
    try {
      const params = new URLSearchParams({ from, to, page: '1', pageSize: '100' });
      if (method) params.set('method', method);
      if (status) params.set('status', status);
      if (barberId) params.set('barberId', barberId);
      if (debouncedQuery.trim()) params.set('q', debouncedQuery.trim());
      const all: AdminFinancePayment[] = [];
      let currentPage = 1;
      let totalPages = 1;
      do {
        params.set('page', String(currentPage));
        const result = await apiFetch<AdminFinanceResponse>(`/api/admin/finance?${params.toString()}`);
        all.push(...result.payments);
        totalPages = result.pagination.totalPages;
        currentPage += 1;
      } while (currentPage <= totalPages && currentPage <= 20);

      const escape = (value: string | number | null | undefined) => `"${String(value ?? '').replace(/"/g, '""')}"`;
      const rows = [
        ['Data do pagamento', 'Código', 'Cliente', 'Serviço', 'Profissional', 'Forma', 'Valor (R$)', 'Status', 'Demonstração'].map(escape).join(';'),
        ...all.map((payment) => [
          formatDateTime(payment.paidAt, timezone),
          payment.appointmentCode,
          payment.clientName,
          payment.serviceName,
          payment.barberName,
          PAYMENT_METHOD_LABELS[payment.method] ?? payment.method,
          (payment.amountCents / 100).toFixed(2).replace('.', ','),
          payment.status === 'paid' ? 'Pago' : 'Estornado',
          payment.isDemo ? 'Sim' : 'Não',
        ].map(escape).join(';')),
      ];
      const blob = new Blob([`\uFEFF${rows.join('\r\n')}`], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `financeiro-${from}-a-${to}.csv`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      toast.success(`${all.length} ${all.length === 1 ? 'transação exportada' : 'transações exportadas'} para CSV.`);
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Não foi possível exportar o CSV.');
    } finally {
      setExporting(false);
    }
  }

  const series: SeriesPoint[] = (data?.series ?? []).map((point) => ({
    date: point.date,
    label: point.date.slice(8, 10) + '/' + point.date.slice(5, 7),
    revenueCents: point.revenueCents,
    count: point.count,
  }));
  const maxMethod = Math.max(1, ...(data?.summary.byMethod ?? []).map((m) => m.revenueCents));
  const maxBarber = Math.max(1, ...(data?.summary.byBarber ?? []).map((b) => b.revenueCents));
  const filtersActive = Boolean(method || status || barberId || query.trim());
  const payments = data?.payments ?? [];

  return (
    <div>
      <AdminPageHeader
        kicker="Financeiro"
        title="Financeiro"
        description="Receita, formas de pagamento, desempenho por profissional e histórico de transações. Só entra no faturamento confirmado o pagamento efetivamente registrado."
        actions={
          <>
            <Button variant="outline-dark" size="sm" onClick={() => void load(true)} disabled={loading}>
              {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
              Atualizar
            </Button>
            <Button variant="dark" size="sm" onClick={() => void exportCsv()} disabled={exporting || !data || payments.length === 0}>
              {exporting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
              Exportar CSV
            </Button>
          </>
        }
      />

      {/* Período */}
      <SectionCard className="mb-5" bodyClassName="p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-1.5">
            <CalendarRange className="mr-1 h-4 w-4 text-ink/35" />
            {PRESETS.map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => applyPreset(item.key)}
                className={`h-9 rounded-full px-3.5 text-[12px] font-semibold transition-colors ${preset === item.key ? 'bg-ink text-paper' : 'bg-white text-ink/60 ring-1 ring-ink/10 hover:text-ink'}`}
              >
                {item.label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2 text-[12px] font-medium text-ink/50">
              De
              <input
                type="date"
                value={from}
                max={to || undefined}
                onChange={(event) => { setFrom(event.target.value); setPreset('custom'); setPage(1); }}
                className="field-input h-9! w-[142px]! px-2.5!"
              />
            </label>
            <label className="flex items-center gap-2 text-[12px] font-medium text-ink/50">
              Até
              <input
                type="date"
                value={to}
                min={from || undefined}
                onChange={(event) => { setTo(event.target.value); setPreset('custom'); setPage(1); }}
                className="field-input h-9! w-[142px]! px-2.5!"
              />
            </label>
          </div>
        </div>
      </SectionCard>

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
              <div key={i} className="h-[128px] animate-pulse rounded-[14px] border border-ink/[0.06] bg-white" />
            ))}
          </div>
          <div className="admin-surface"><TableSkeleton rows={8} /></div>
        </div>
      ) : data ? (
        <div className={`space-y-5 transition-opacity ${loading ? 'opacity-60' : ''}`}>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-[14px] border border-ink/[0.07] bg-graphite p-5 text-paper shadow-[0_1px_2px_rgba(9,9,10,0.03)]">
              <div className="flex items-start justify-between gap-3">
                <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-paper/60">Receita confirmada</p>
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/10 text-copper-soft"><TrendingUp className="h-[17px] w-[17px]" strokeWidth={1.9} /></span>
              </div>
              <p className="mt-3 text-[26px] font-semibold leading-none tracking-[-0.04em]">{formatBRL(data.summary.paidRevenueCents)}</p>
              <p className="mt-2 text-[12px] text-paper/60">
                {data.summary.paidCount} {data.summary.paidCount === 1 ? 'pagamento registrado' : 'pagamentos registrados'} no período
              </p>
            </div>
            <div className="rounded-[14px] border border-ink/[0.07] bg-white p-5 shadow-[0_1px_2px_rgba(9,9,10,0.03)]">
              <div className="flex items-start justify-between gap-3">
                <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-ink/45">Ticket médio</p>
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-bone text-copper-deep"><ReceiptText className="h-[17px] w-[17px]" strokeWidth={1.9} /></span>
              </div>
              <p className="mt-3 text-[26px] font-semibold leading-none tracking-[-0.04em] text-ink">{formatBRL(data.summary.averageTicketCents)}</p>
              <p className="mt-2 text-[12px] text-ink/50">Valor médio por pagamento confirmado</p>
            </div>
            <div className="rounded-[14px] border border-ink/[0.07] bg-white p-5 shadow-[0_1px_2px_rgba(9,9,10,0.03)]">
              <div className="flex items-start justify-between gap-3">
                <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-ink/45">Estornos</p>
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-violet-50 text-violet-700"><RotateCcw className="h-[17px] w-[17px]" strokeWidth={1.9} /></span>
              </div>
              <p className="mt-3 text-[26px] font-semibold leading-none tracking-[-0.04em] text-ink">{formatBRL(data.summary.refundedCents)}</p>
              <p className="mt-2 text-[12px] text-ink/50">{data.summary.refundedCount} estorno(s) — já fora da receita confirmada</p>
            </div>
            <div className="rounded-[14px] border border-amber-200 bg-amber-50 p-5">
              <div className="flex items-start justify-between gap-3">
                <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-amber-800/80">A receber</p>
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-100 text-amber-800"><Clock className="h-[17px] w-[17px]" strokeWidth={1.9} /></span>
              </div>
              <p className="mt-3 text-[26px] font-semibold leading-none tracking-[-0.04em] text-amber-950">{formatBRL(data.unpaidTotalCents)}</p>
              <p className="mt-2 text-[12px] leading-relaxed text-amber-900/70">Atendimentos concluídos sem pagamento registrado no período</p>
            </div>
          </div>

          <div className="flex items-start gap-2.5 rounded-xl border border-ink/[0.08] bg-white px-4 py-3 text-[12px] leading-relaxed text-ink/55">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-copper-deep" />
            <p>
              <strong className="font-semibold text-ink/75">Como o faturamento é calculado:</strong> apenas pagamentos com status “pago” entram na receita confirmada, pela data em que foram registrados. Agendar ou concluir um atendimento não gera faturamento até que o pagamento seja registrado.
            </p>
          </div>

          <SectionCard title="Receita confirmada por dia" description={`Período de ${formatDateShort(`${data.period.from}T12:00:00Z`, 'UTC')} a ${formatDateShort(`${data.period.to}T12:00:00Z`, 'UTC')}`} bodyClassName="px-3 pb-4 pt-5 sm:px-5">
            <div className="h-[250px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={series} margin={{ top: 8, right: 8, left: -8, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(9,9,10,0.07)" vertical={false} />
                  <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: '#8d8982' }} interval="preserveStartEnd" minTickGap={16} />
                  <YAxis tickLine={false} axisLine={false} width={66} tick={{ fontSize: 11, fill: '#8d8982' }} tickFormatter={(value) => formatBRLCompact(Number(value))} />
                  <Tooltip content={<FinanceTooltip />} cursor={{ fill: 'rgba(9,9,10,0.04)' }} />
                  <Bar dataKey="revenueCents" fill="#c47a4a" radius={[5, 5, 0, 0]} maxBarSize={34} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </SectionCard>

          <div className="grid gap-5 lg:grid-cols-2">
            <SectionCard title="Receita por forma de pagamento" description="Somente pagamentos confirmados no período.">
              {data.summary.byMethod.length === 0 ? (
                <EmptyState compact icon={Wallet} title="Nenhum pagamento confirmado" description="Registre pagamentos para ver a distribuição por forma." />
              ) : (
                <ul className="space-y-4">
                  {data.summary.byMethod.map((item) => (
                    <li key={item.method}>
                      <div className="flex items-baseline justify-between gap-3">
                        <p className="text-[13px] font-semibold text-ink">{PAYMENT_METHOD_LABELS[item.method] ?? item.method}</p>
                        <p className="text-[13px] font-semibold text-ink">{formatBRL(item.revenueCents)}</p>
                      </div>
                      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-bone">
                        <div className="h-full rounded-full bg-copper" style={{ width: `${Math.max(4, (item.revenueCents / maxMethod) * 100)}%` }} />
                      </div>
                      <p className="mt-1 text-[11.5px] text-ink/45">{item.count} {item.count === 1 ? 'pagamento' : 'pagamentos'}</p>
                    </li>
                  ))}
                </ul>
              )}
            </SectionCard>

            <SectionCard title="Receita por profissional" description="Pagamentos confirmados atribuídos ao profissional do atendimento.">
              {data.summary.byBarber.length === 0 ? (
                <EmptyState compact icon={Wallet} title="Nenhum pagamento confirmado" description="Registre pagamentos para ver o desempenho por profissional." />
              ) : (
                <ul className="space-y-4">
                  {data.summary.byBarber.map((item) => (
                    <li key={item.barberId}>
                      <div className="flex items-baseline justify-between gap-3">
                        <p className="truncate text-[13px] font-semibold text-ink">{item.barberName}</p>
                        <p className="shrink-0 text-[13px] font-semibold text-ink">{formatBRL(item.revenueCents)}</p>
                      </div>
                      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-bone">
                        <div className="h-full rounded-full bg-ink" style={{ width: `${Math.max(4, (item.revenueCents / maxBarber) * 100)}%` }} />
                      </div>
                      <p className="mt-1 text-[11.5px] text-ink/45">{item.count} {item.count === 1 ? 'pagamento' : 'pagamentos'}</p>
                    </li>
                  ))}
                </ul>
              )}
            </SectionCard>
          </div>

          <SectionCard
            title={`A receber · ${data.unpaidCount} ${data.unpaidCount === 1 ? 'atendimento concluído' : 'atendimentos concluídos'} sem pagamento`}
            description="Registre o pagamento para que o valor entre na receita confirmada. Valores ainda não contam como faturamento."
            bodyClassName="p-0"
          >
            {data.unpaid.length === 0 ? (
              <EmptyState compact icon={Wallet} title="Tudo em dia" description="Nenhum atendimento concluído aguardando registro de pagamento neste período." />
            ) : (
              <ul className="divide-y divide-ink/[0.06]">
                {data.unpaid.map((item) => (
                  <li key={item.appointmentId} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3.5">
                    <div className="w-[104px] shrink-0">
                      <p className="text-[12.5px] font-semibold text-ink">{formatDateShort(item.startsAt, timezone)}</p>
                      <p className="text-[11px] text-ink/45">{formatTime(item.startsAt, timezone)} · {item.code}</p>
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13px] font-semibold text-ink">{item.clientName}</p>
                      <p className="truncate text-[11.5px] text-ink/50">{item.serviceName} · {item.barberName}</p>
                    </div>
                    <p className="text-[13px] font-semibold text-amber-900">{formatBRL(item.priceCents)}</p>
                    <Button
                      size="sm"
                      variant="outline-dark"
                      onClick={() => setPayingAppointment({
                        id: item.appointmentId,
                        code: item.code,
                        clientName: item.clientName,
                        serviceName: item.serviceName,
                        barberName: item.barberName,
                        priceCents: item.priceCents,
                        startsAt: item.startsAt,
                      })}
                    >
                      <Wallet className="h-3.5 w-3.5" />
                      Registrar pagamento
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            {data.unpaidCount > data.unpaid.length ? (
              <p className="border-t border-ink/[0.07] px-5 py-3 text-[11.5px] text-ink/45">
                Exibindo os {data.unpaid.length} mais recentes de {data.unpaidCount}. Use o filtro de período para localizar outros.
              </p>
            ) : null}
          </SectionCard>

          <SectionCard title="Histórico de transações" description="Pagamentos registrados no período, incluindo estornos." bodyClassName="p-0">
            <div className="grid gap-3 border-b border-ink/[0.07] px-5 py-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="relative lg:col-span-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink/35" />
                <input
                  type="search"
                  value={query}
                  onChange={(event) => changeFilter(setQuery, event.target.value)}
                  placeholder="Cliente, código ou serviço…"
                  className="field-input h-9! pl-9! text-[12.5px]!"
                  aria-label="Buscar transações"
                />
              </div>
              <select value={method} onChange={(event) => changeFilter(setMethod, event.target.value)} className="field-input h-9! text-[12.5px]!" aria-label="Filtrar por forma de pagamento">
                <option value="">Todas as formas</option>
                {METHODS.map((key) => <option key={key} value={key}>{PAYMENT_METHOD_LABELS[key]}</option>)}
              </select>
              <select value={status} onChange={(event) => changeFilter(setStatus, event.target.value)} className="field-input h-9! text-[12.5px]!" aria-label="Filtrar por status">
                <option value="">Todos os status</option>
                <option value="paid">Pago</option>
                <option value="refunded">Estornado</option>
              </select>
              <select value={barberId} onChange={(event) => changeFilter(setBarberId, event.target.value)} className="field-input h-9! text-[12.5px]!" aria-label="Filtrar por profissional">
                <option value="">Todos os profissionais</option>
                {barbers.map((barber) => <option key={barber.id} value={barber.id}>{barber.name}</option>)}
              </select>
            </div>

            {loading && !data.payments.length ? (
              <TableSkeleton rows={6} />
            ) : payments.length === 0 ? (
              <EmptyState
                icon={ReceiptText}
                title="Nenhuma transação encontrada"
                description={filtersActive ? 'Ajuste os filtros ou amplie o período para ver outros pagamentos.' : 'Quando um pagamento for registrado, ele aparece aqui com data, forma e valor.'}
                action={filtersActive ? (
                  <Button size="sm" variant="outline-dark" onClick={() => { setMethod(''); setStatus(''); setBarberId(''); setQuery(''); setPage(1); }}>
                    Limpar filtros
                  </Button>
                ) : undefined}
              />
            ) : (
              <>
                {/* Desktop */}
                <div className="hidden overflow-x-auto lg:block">
                  <table className="w-full text-left text-[13px]">
                    <thead>
                      <tr className="border-b border-ink/[0.07] text-[10.5px] font-bold uppercase tracking-[0.14em] text-ink/40">
                        <th className="px-5 py-3 font-bold">Pago em</th>
                        <th className="px-4 py-3 font-bold">Cliente / Serviço</th>
                        <th className="px-4 py-3 font-bold">Profissional</th>
                        <th className="px-4 py-3 font-bold">Forma</th>
                        <th className="px-4 py-3 text-right font-bold">Valor</th>
                        <th className="px-4 py-3 font-bold">Status</th>
                        <th className="px-5 py-3 text-right font-bold">Ações</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-ink/[0.06]">
                      {payments.map((payment) => (
                        <tr key={payment.id} className="transition-colors hover:bg-bone/40">
                          <td className="whitespace-nowrap px-5 py-3.5">
                            <p className="font-semibold text-ink">{formatDateShort(payment.paidAt, timezone)}</p>
                            <p className="text-[11.5px] text-ink/45">{formatDateTime(payment.paidAt, timezone).split(' ').pop()}</p>
                          </td>
                          <td className="px-4 py-3.5">
                            <p className="font-semibold text-ink">{payment.clientName}</p>
                            <p className="text-[11.5px] text-ink/50">{payment.serviceName} · {payment.appointmentCode}{payment.isDemo ? ' · demo' : ''}</p>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3.5 text-ink/70">{payment.barberName}</td>
                          <td className="whitespace-nowrap px-4 py-3.5 text-ink/70">{PAYMENT_METHOD_LABELS[payment.method] ?? payment.method}</td>
                          <td className="whitespace-nowrap px-4 py-3.5 text-right font-semibold text-ink">{formatBRL(payment.amountCents)}</td>
                          <td className="whitespace-nowrap px-4 py-3.5">
                            <PaymentPill status={payment.status} />
                          </td>
                          <td className="whitespace-nowrap px-5 py-3.5 text-right">
                            {payment.status === 'paid' ? (
                              <button
                                type="button"
                                onClick={() => { setRefundReason(''); setRefundError(null); setRefunding(payment); }}
                                className="inline-flex h-8 items-center gap-1.5 rounded-full border border-ink/12 px-3 text-[11.5px] font-semibold text-ink/60 transition-colors hover:border-red-200 hover:bg-red-50 hover:text-red-700"
                              >
                                <RotateCcw className="h-3 w-3" />
                                Estornar
                              </button>
                            ) : (
                              <span className="text-[11.5px] text-ink/35">—</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Mobile */}
                <ul className="divide-y divide-ink/[0.06] lg:hidden">
                  {payments.map((payment) => (
                    <li key={payment.id} className="px-4 py-4">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="truncate text-[13.5px] font-semibold text-ink">{payment.clientName}</p>
                          <p className="truncate text-[12px] text-ink/50">{payment.serviceName} · {payment.barberName}</p>
                        </div>
                        <p className="shrink-0 text-[14px] font-semibold text-ink">{formatBRL(payment.amountCents)}</p>
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11.5px] text-ink/50">
                        <span>{formatDateTime(payment.paidAt, timezone)}</span>
                        <span>{PAYMENT_METHOD_LABELS[payment.method] ?? payment.method}</span>
                        <PaymentPill status={payment.status} />
                        {payment.status === 'paid' ? (
                          <button
                            type="button"
                            onClick={() => { setRefundReason(''); setRefundError(null); setRefunding(payment); }}
                            className="ml-auto inline-flex items-center gap-1 font-semibold text-red-700"
                          >
                            <RotateCcw className="h-3 w-3" />Estornar
                          </button>
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ul>

                <Pagination page={data.pagination.page} totalPages={data.pagination.totalPages} total={data.pagination.total} onChange={setPage} />
              </>
            )}
          </SectionCard>
        </div>
      ) : null}

      <PaymentModal
        open={Boolean(payingAppointment)}
        appointment={payingAppointment}
        timezone={timezone}
        onClose={() => setPayingAppointment(null)}
        onPaid={() => void load(true)}
      />

      <ConfirmDialog
        open={Boolean(refunding)}
        title="Estornar pagamento"
        description={
          <>
            O pagamento de <strong className="font-semibold text-ink">{refunding ? formatBRL(refunding.amountCents) : ''}</strong> de <strong className="font-semibold text-ink">{refunding?.clientName}</strong> será marcado como estornado e sairá da receita confirmada. O registro permanece no histórico para auditoria.
          </>
        }
        confirmLabel="Confirmar estorno"
        loading={refundLoading}
        error={refundError}
        onConfirm={() => void handleRefund()}
        onClose={() => { if (!refundLoading) { setRefunding(null); setRefundError(null); } }}
      >
        <label className="block text-[12px] font-semibold text-ink/60" htmlFor="refund-reason">
          Motivo do estorno (opcional)
          <input
            id="refund-reason"
            value={refundReason}
            onChange={(event) => setRefundReason(event.target.value)}
            className="field-input mt-1.5"
            placeholder="Ex.: cobrança duplicada, cliente desistiu antes do atendimento"
            maxLength={300}
          />
        </label>
      </ConfirmDialog>
    </div>
  );
}
