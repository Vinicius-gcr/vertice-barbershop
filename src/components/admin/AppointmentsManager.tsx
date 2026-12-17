'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import {
  addDays, addMonths, endOfDay, endOfMonth, endOfWeek, format, startOfDay, startOfMonth, startOfWeek,
} from 'date-fns';
import { ptBR } from 'date-fns/locale';
import {
  AlertCircle, CalendarDays, ChevronLeft, ChevronRight, Loader2, Plus, RefreshCw, Search, X,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { AdminPageHeader, LoadingBlock, SectionCard, STATUS_DOT, useDebounced } from '@/components/admin/AdminUI';
import { AppointmentCreateModal } from '@/components/admin/AppointmentCreateModal';
import { AppointmentDetailModal } from '@/components/admin/AppointmentDetailModal';
import type { BarberOption, ServiceOption } from '@/components/admin/appointment-options';
import type { CalendarEvent, CalendarView } from '@/components/admin/CalendarClient';
import { ApiClientError, apiFetch } from '@/lib/client-api';
import { STATUS_LABELS, firstName, formatBRL } from '@/lib/format';
import type { AdminAppointment, AdminBarber, AdminService, AppointmentsResponse } from '@/types/admin';
import type { AppointmentStatus } from '@/types';

const AppointmentCalendar = dynamic(
  () => import('@/components/admin/CalendarClient').then((mod) => mod.AppointmentCalendar),
  {
    ssr: false,
    loading: () => <LoadingBlock label="Carregando calendário…" className="h-[680px]" />,
  },
);

const VIEWS: Array<{ key: CalendarView; label: string }> = [
  { key: 'day', label: 'Dia' },
  { key: 'week', label: 'Semana' },
  { key: 'month', label: 'Mês' },
];

const CHIP_ORDER: AppointmentStatus[] = ['scheduled', 'confirmed', 'in_progress', 'completed', 'cancelled', 'no_show'];

function capitalize(text: string) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function rangeFor(view: CalendarView, anchor: Date): { start: Date; end: Date } {
  if (view === 'day') return { start: startOfDay(anchor), end: endOfDay(anchor) };
  if (view === 'week') {
    return {
      start: startOfWeek(anchor, { weekStartsOn: 0 }),
      end: endOfWeek(anchor, { weekStartsOn: 0 }),
    };
  }
  return { start: startOfMonth(anchor), end: endOfMonth(anchor) };
}

export function AppointmentsManager({ timezone }: { timezone: string }) {
  const [view, setView] = useState<CalendarView>('month');
  const [anchor, setAnchor] = useState<Date>(() => new Date());

  const [barberId, setBarberId] = useState('');
  const [serviceId, setServiceId] = useState('');
  const [status, setStatus] = useState<AppointmentStatus | ''>('');
  const [query, setQuery] = useState('');
  const debouncedQuery = useDebounced(query, 350);

  const [services, setServices] = useState<ServiceOption[]>([]);
  const [barbers, setBarbers] = useState<BarberOption[]>([]);
  const [metaError, setMetaError] = useState<string | null>(null);

  const [data, setData] = useState<AppointmentsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const [createOpen, setCreateOpen] = useState(false);
  const [createDefaults, setCreateDefaults] = useState<{ date?: string; time?: string }>({});

  const [detailOpen, setDetailOpen] = useState(false);
  const [selected, setSelected] = useState<AdminAppointment | null>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      apiFetch<{ items: AdminService[] }>('/api/admin/services'),
      apiFetch<{ items: AdminBarber[] }>('/api/admin/barbers'),
    ])
      .then(([serviceRes, barberRes]) => {
        if (cancelled) return;
        setServices(serviceRes.items.map((item) => ({
          id: item.id, name: item.name, active: item.active, priceCents: item.priceCents, durationMin: item.durationMin,
        })));
        setBarbers(barberRes.items.map((item) => ({
          id: item.id, name: item.name, photoUrl: item.photoUrl, active: item.active, serviceIds: item.serviceIds ?? [],
        })));
        setMetaError(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setMetaError(err instanceof ApiClientError ? err.message : 'Não foi possível carregar serviços e profissionais.');
      });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const range = rangeFor(view, anchor);
    const params = new URLSearchParams({
      from: range.start.toISOString(),
      to: new Date(range.end.getTime() + 1).toISOString(),
      pageSize: '500',
    });
    if (barberId) params.set('barberId', barberId);
    if (serviceId) params.set('serviceId', serviceId);
    if (status) params.set('status', status);
    if (debouncedQuery.trim()) params.set('q', debouncedQuery.trim());

    setLoading(true);
    setError(null);
    apiFetch<AppointmentsResponse>(`/api/admin/appointments?${params.toString()}`)
      .then((res) => {
        if (cancelled) return;
        setData(res);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof ApiClientError ? err.message : 'Não foi possível carregar os agendamentos.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => { cancelled = true; };
  }, [view, anchor, barberId, serviceId, status, debouncedQuery, reloadKey]);

  const refresh = useCallback(() => setReloadKey((key) => key + 1), []);

  const events: CalendarEvent[] = useMemo(
    () => (data?.items ?? []).map((appointment) => ({
      id: appointment.id,
      title: `${firstName(appointment.clientName)} · ${appointment.serviceName}`,
      start: new Date(appointment.startsAt),
      end: new Date(appointment.endsAt),
      resource: appointment,
    })),
    [data],
  );

  const title = useMemo(() => {
    if (view === 'month') return capitalize(format(anchor, "MMMM 'de' yyyy", { locale: ptBR }));
    if (view === 'day') return capitalize(format(anchor, "EEEE, d 'de' MMMM 'de' yyyy", { locale: ptBR }));
    const start = startOfWeek(anchor, { weekStartsOn: 0 });
    const end = endOfWeek(anchor, { weekStartsOn: 0 });
    if (start.getMonth() === end.getMonth()) {
      return capitalize(`${format(start, 'd', { locale: ptBR })} – ${format(end, "d 'de' MMMM 'de' yyyy", { locale: ptBR })}`);
    }
    return capitalize(`${format(start, "d 'de' MMM 'de'", { locale: ptBR })} – ${format(end, "d 'de' MMM 'de' yyyy", { locale: ptBR })}`);
  }, [view, anchor]);

  const navigate = useCallback((direction: -1 | 1) => {
    setAnchor((current) => {
      if (view === 'month') return addMonths(current, direction);
      if (view === 'week') return addDays(current, direction * 7);
      return addDays(current, direction);
    });
  }, [view]);

  const hasFilters = Boolean(barberId || serviceId || status || query.trim());

  const clearFilters = () => {
    setBarberId('');
    setServiceId('');
    setStatus('');
    setQuery('');
  };

  const handleSelectSlot = useCallback(({ start }: { start: Date; end: Date }) => {
    setCreateDefaults({
      date: format(start, 'yyyy-MM-dd'),
      time: view === 'month' ? undefined : format(start, 'HH:mm'),
    });
    setCreateOpen(true);
  }, [view]);

  const handleSelectEvent = useCallback((event: CalendarEvent) => {
    setSelected(event.resource);
    setDetailOpen(true);
  }, []);

  const handleDrillDown = useCallback((date: Date) => {
    setAnchor(date);
    setView('day');
  }, []);

  const handleCreated = useCallback((appointment: AdminAppointment) => {
    const createdDate = new Date(appointment.startsAt);
    setAnchor((current) => {
      const range = rangeFor(view, current);
      const outside = createdDate.getTime() < range.start.getTime() || createdDate.getTime() > range.end.getTime();
      return outside ? createdDate : current;
    });
    refresh();
  }, [view, refresh]);

  const handleUpdated = useCallback((appointment: AdminAppointment) => {
    setSelected(appointment);
    setData((current) => {
      if (!current) return current;
      const exists = current.items.some((item) => item.id === appointment.id);
      return {
        ...current,
        items: exists
          ? current.items.map((item) => (item.id === appointment.id ? appointment : item))
          : current.items,
      };
    });
    refresh();
  }, [refresh]);

  const summary = data?.summary;

  return (
    <>
      <AdminPageHeader
        kicker="Operação"
        title="Agendamentos"
        description="Visualize a agenda por dia, semana ou mês, crie horários manuais, reagende e acompanhe o status de cada atendimento."
        actions={(
          <Button variant="copper" size="sm" onClick={() => { setCreateDefaults({}); setCreateOpen(true); }}>
            <Plus className="h-4 w-4" /> Novo agendamento
          </Button>
        )}
      />

      {metaError ? (
        <div className="mb-4 flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[12.5px] text-amber-800">
          <AlertCircle className="h-4 w-4 shrink-0" /> {metaError}
        </div>
      ) : null}

      {/* Resumo por status (também filtra) */}
      <div className="no-scrollbar mb-4 flex items-center gap-1.5 overflow-x-auto pb-1">
        <button
          type="button"
          onClick={() => setStatus('')}
          className={`flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[12px] font-semibold transition-colors ${status === '' ? 'bg-ink text-paper' : 'bg-white text-ink/60 ring-1 ring-ink/10 hover:text-ink'}`}
        >
          Todos
          <span className={`rounded-full px-1.5 py-0.5 text-[10.5px] font-bold ${status === '' ? 'bg-white/15 text-paper' : 'bg-ink/[0.06] text-ink/60'}`}>
            {summary?.total ?? '–'}
          </span>
        </button>
        {CHIP_ORDER.map((key) => {
          const count = summary ? summary[statusKey(key)] : null;
          const active = status === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => setStatus(active ? '' : key)}
              className={`flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[12px] font-semibold transition-colors ${active ? 'bg-ink text-paper' : 'bg-white text-ink/60 ring-1 ring-ink/10 hover:text-ink'}`}
            >
              <span className="h-1.5 w-1.5 rounded-full" style={{ background: STATUS_DOT[key] }} />
              {STATUS_LABELS[key]}
              <span className={`rounded-full px-1.5 py-0.5 text-[10.5px] font-bold ${active ? 'bg-white/15 text-paper' : 'bg-ink/[0.06] text-ink/60'}`}>
                {count ?? '–'}
              </span>
            </button>
          );
        })}
      </div>

      {summary ? (
        <div className="mb-4 flex flex-wrap items-center gap-x-5 gap-y-1 px-1 text-[12px] text-ink/50">
          <span>Em aberto (agendados, confirmados e em atendimento): <strong className="font-semibold text-ink/75">{formatBRL(summary.activeValueCents)}</strong></span>
          <span>Concluídos no período: <strong className="font-semibold text-ink/75">{formatBRL(summary.completedValueCents)}</strong></span>
          <span className="text-ink/35">Faturamento confirmado considera apenas pagamentos registrados.</span>
        </div>
      ) : null}

      <SectionCard className="mb-5" bodyClassName="p-4">
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-[1fr_220px_220px_auto]">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink/35" />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Buscar por cliente, telefone, e-mail ou código…"
              aria-label="Buscar agendamentos"
              className="field-input h-10! pl-9! text-[13px]!"
            />
          </div>
          <select
            value={barberId}
            onChange={(event) => setBarberId(event.target.value)}
            aria-label="Filtrar por profissional"
            className="field-input h-10! text-[13px]!"
          >
            <option value="">Todos os profissionais</option>
            {barbers.map((barber) => (
              <option key={barber.id} value={barber.id}>{barber.name}</option>
            ))}
          </select>
          <select
            value={serviceId}
            onChange={(event) => setServiceId(event.target.value)}
            aria-label="Filtrar por serviço"
            className="field-input h-10! text-[13px]!"
          >
            <option value="">Todos os serviços</option>
            {services.map((service) => (
              <option key={service.id} value={service.id}>{service.name}</option>
            ))}
          </select>
          <div className="flex items-center gap-2">
            <Button variant="outline-dark" size="sm" onClick={refresh} disabled={loading} className="h-10!">
              {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
              Atualizar
            </Button>
            {hasFilters ? (
              <Button variant="ghost" size="sm" onClick={clearFilters} className="h-10! px-3 text-ink/55">
                <X className="h-3.5 w-3.5" /> Limpar
              </Button>
            ) : null}
          </div>
        </div>
      </SectionCard>

      <SectionCard bodyClassName="p-0">
        <div className="flex flex-col gap-3 border-b border-ink/[0.07] px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div className="flex items-center gap-2">
            <div className="flex items-center rounded-full bg-ink/[0.04] p-0.5">
              <button
                type="button"
                onClick={() => navigate(-1)}
                aria-label={view === 'month' ? 'Mês anterior' : view === 'week' ? 'Semana anterior' : 'Dia anterior'}
                className="flex h-8 w-8 items-center justify-center rounded-full text-ink/60 transition-colors hover:bg-white hover:text-ink"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setAnchor(new Date())}
                className="h-8 rounded-full px-3 text-[12px] font-semibold text-ink/70 transition-colors hover:bg-white hover:text-ink"
              >
                Hoje
              </button>
              <button
                type="button"
                onClick={() => navigate(1)}
                aria-label={view === 'month' ? 'Próximo mês' : view === 'week' ? 'Próxima semana' : 'Próximo dia'}
                className="flex h-8 w-8 items-center justify-center rounded-full text-ink/60 transition-colors hover:bg-white hover:text-ink"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
            <h2 className="flex items-center gap-2 text-[15px] font-semibold tracking-[-0.02em] text-ink">
              <CalendarDays className="hidden h-4 w-4 text-copper-deep sm:block" />
              {title}
            </h2>
          </div>
          <div className="flex items-center gap-2">
            {loading && data ? <Loader2 className="h-3.5 w-3.5 animate-spin text-ink/35" aria-label="Atualizando" /> : null}
            <div className="flex items-center rounded-full bg-ink/[0.04] p-0.5">
              {VIEWS.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setView(item.key)}
                  className={`h-8 rounded-full px-3.5 text-[12px] font-semibold transition-colors ${view === item.key ? 'bg-ink text-paper shadow-sm' : 'text-ink/55 hover:text-ink'}`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {error && !data ? (
          <div className="flex flex-col items-center gap-3 px-6 py-16 text-center">
            <AlertCircle className="h-6 w-6 text-red-600" />
            <p className="text-[13.5px] font-medium text-ink/70">{error}</p>
            <Button variant="outline-dark" size="sm" onClick={refresh}>Tentar novamente</Button>
          </div>
        ) : (
          <div className="relative">
            {error ? (
              <div className="mx-4 mt-4 flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-[12.5px] text-red-700 sm:mx-5">
                <AlertCircle className="h-4 w-4 shrink-0" /> {error}
              </div>
            ) : null}
            <div className={`h-[680px] p-2 transition-opacity duration-200 sm:p-4 ${loading && data ? 'opacity-55' : ''}`}>
              <AppointmentCalendar
                events={events}
                view={view}
                date={anchor}
                timezone={timezone}
                onNavigate={setAnchor}
                onView={setView}
                onSelectEvent={handleSelectEvent}
                onSelectSlot={handleSelectSlot}
                onDrillDown={handleDrillDown}
              />
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-ink/[0.07] px-4 py-3 text-[11.5px] text-ink/45 sm:px-5">
              <span className="font-semibold text-ink/60">{data?.items.length ?? 0} agendamento(s) no período</span>
              <span className="hidden sm:inline">Clique em um horário vazio para criar · clique em um agendamento para editar</span>
            </div>
          </div>
        )}
      </SectionCard>

      <AppointmentCreateModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={handleCreated}
        services={services}
        barbers={barbers}
        timezone={timezone}
        defaultDate={createDefaults.date}
        defaultTime={createDefaults.time}
      />

      <AppointmentDetailModal
        open={detailOpen}
        appointment={selected}
        onClose={() => setDetailOpen(false)}
        onUpdated={handleUpdated}
        services={services}
        barbers={barbers}
        timezone={timezone}
      />
    </>
  );
}

function statusKey(status: AppointmentStatus): 'scheduled' | 'confirmed' | 'inProgress' | 'completed' | 'cancelled' | 'noShow' {
  if (status === 'in_progress') return 'inProgress';
  if (status === 'no_show') return 'noShow';
  return status;
}
