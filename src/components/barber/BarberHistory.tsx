'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle, ArrowRight, History, Loader2, RefreshCw, ShieldCheck, UserRound,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { EmptyState, LoadingBlock, SectionCard } from '@/components/admin/AdminUI';
import { ApiClientError, apiFetch } from '@/lib/client-api';
import { cn } from '@/lib/utils';
import { formatDateTime } from '@/lib/format';
import type { BarberChangeHistoryItem } from '@/types/barber-management';
import { historyValueLabel } from './shared';

const CATEGORY_TABS: Array<{ value: string; label: string }> = [
  { value: 'all', label: 'Todas' },
  { value: 'service', label: 'Serviços' },
  { value: 'price', label: 'Preços' },
  { value: 'discount', label: 'Descontos' },
  { value: 'gallery', label: 'Galeria' },
  { value: 'profile', label: 'Perfil' },
  { value: 'availability', label: 'Disponibilidade' },
  { value: 'schedule', label: 'Jornada' },
  { value: 'permissions', label: 'Permissões' },
];

const CATEGORY_STYLE: Record<string, string> = {
  service: 'border-sky-200 bg-sky-50 text-sky-800',
  price: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  discount: 'border-copper/30 bg-copper/10 text-copper-deep',
  gallery: 'border-violet-200 bg-violet-50 text-violet-800',
  profile: 'border-ink/15 bg-ink/[0.05] text-ink/70',
  availability: 'border-amber-200 bg-amber-50 text-amber-800',
  schedule: 'border-amber-200 bg-amber-50 text-amber-800',
  permissions: 'border-red-200 bg-red-50 text-red-700',
};

const ROLE_LABEL: Record<string, string> = {
  barber: 'Profissional',
  admin: 'Administrador',
  system: 'Sistema',
};

export function BarberHistory() {
  const [items, setItems] = useState<BarberChangeHistoryItem[]>([]);
  const [category, setCategory] = useState('all');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (cat: string, silent = false) => {
    if (silent) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const query = cat === 'all' ? '' : `?category=${encodeURIComponent(cat)}`;
      const res = await apiFetch<{ items: BarberChangeHistoryItem[] }>(`/api/barber/history${query}`);
      setItems(res.items);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Não foi possível carregar o histórico.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load(category);
  }, [category, load]);

  return (
    <>
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <p className="kicker text-copper-deep">Histórico de alterações</p>
          <h1 className="mt-2 text-[28px] font-semibold leading-[1.05] tracking-[-0.045em] text-ink sm:text-[34px]">Tudo o que mudou no seu perfil</h1>
          <p className="mt-2 max-w-xl text-[13.5px] leading-relaxed text-ink/55">
            Registro cronológico de preços, descontos, serviços, fotos, perfil, disponibilidade e permissões. As mesmas informações ficam disponíveis para o administrador.
          </p>
        </div>
        <Button variant="outline-dark" size="sm" onClick={() => void load(category, true)} disabled={refreshing} className="shrink-0 self-start sm:self-auto">
          {refreshing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
          Atualizar
        </Button>
      </div>

      <div className="mb-4 flex gap-1.5 overflow-x-auto pb-1">
        {CATEGORY_TABS.map((tab) => (
          <button
            key={tab.value}
            type="button"
            onClick={() => setCategory(tab.value)}
            aria-pressed={category === tab.value}
            className={cn(
              'h-9 shrink-0 rounded-full border px-3.5 text-[12px] font-semibold transition-colors',
              category === tab.value
                ? 'border-ink bg-ink text-paper'
                : 'border-ink/12 bg-white text-ink/60 hover:border-ink/35 hover:text-ink',
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {loading && items.length === 0 ? (
        <div className="admin-surface"><LoadingBlock label="Carregando histórico…" /></div>
      ) : error && items.length === 0 ? (
        <div className="admin-surface flex flex-col items-center gap-3 px-6 py-16 text-center">
          <AlertCircle className="h-6 w-6 text-red-600" />
          <p className="text-[13.5px] font-medium text-ink/70">{error}</p>
          <Button variant="outline-dark" size="sm" onClick={() => void load(category)}>Tentar novamente</Button>
        </div>
      ) : (
        <SectionCard
          title="Registro de alterações"
          description="Cada linha mostra o que mudou, quando e por quem."
          actions={<span className="rounded-full bg-ink/[0.05] px-2.5 py-1 text-[11.5px] font-bold text-ink/60">{items.length} registro{items.length === 1 ? '' : 's'}</span>}
          bodyClassName="p-0"
        >
          {items.length === 0 ? (
            <EmptyState
              compact
              icon={History}
              title="Nenhuma alteração registrada"
              description={category === 'all'
                ? 'Quando você ou o administrador alterarem preços, serviços, fotos, perfil ou disponibilidade, o registro aparece aqui.'
                : 'Não há registros nesta categoria ainda.'}
            />
          ) : (
            <ul className="divide-y divide-ink/[0.06]">
              {items.map((item) => {
                const hasDiff = Boolean(item.field) && item.oldValue !== null && item.oldValue !== undefined;
                return (
                  <li key={item.id} className="px-5 py-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <span className={cn('inline-flex items-center rounded-full border px-2.5 py-0.5 text-[10.5px] font-bold', CATEGORY_STYLE[item.category] ?? 'border-ink/15 bg-ink/[0.05] text-ink/60')}>
                          {(CATEGORY_TABS.find((t) => t.value === item.category)?.label ?? item.category)}
                        </span>
                        {item.serviceName ? (
                          <span className="truncate text-[12px] font-semibold text-ink/60">{item.serviceName}</span>
                        ) : null}
                      </div>
                      <span className="shrink-0 text-[11.5px] font-medium text-ink/45">{formatDateTime(item.createdAt)}</span>
                    </div>

                    <p className="mt-1.5 text-[13px] leading-relaxed text-ink/80">{item.description}</p>

                    {hasDiff ? (
                      <div className="mt-2 inline-flex max-w-full flex-wrap items-center gap-2 rounded-xl border border-ink/[0.07] bg-bone/50 px-3 py-1.5 text-[12px]">
                        <span className="break-all text-ink/50 line-through decoration-ink/30">{historyValueLabel(item.field, item.oldValue)}</span>
                        <ArrowRight className="h-3.5 w-3.5 shrink-0 text-ink/35" />
                        <span className="break-all font-semibold text-ink">{historyValueLabel(item.field, item.newValue)}</span>
                      </div>
                    ) : null}

                    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-ink/45">
                      {item.actorRole === 'admin' || item.actorRole === 'system' ? (
                        <span className="inline-flex items-center gap-1"><ShieldCheck className="h-3 w-3" /> {ROLE_LABEL[item.actorRole] ?? item.actorRole}</span>
                      ) : (
                        <span className="inline-flex items-center gap-1"><UserRound className="h-3 w-3" /> {ROLE_LABEL[item.actorRole] ?? item.actorRole}</span>
                      )}
                      <span>Responsável: {item.actorName ?? item.actorEmail ?? 'Sistema'}</span>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </SectionCard>
      )}
    </>
  );
}
