'use client';

import { useCallback, useEffect, useState } from 'react';
import { CalendarOff, Check, Loader2, RefreshCw, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import {
  AdminPageHeader, EmptyState, FormError, Pagination, SectionCard, TableSkeleton,
} from '@/components/admin/AdminUI';
import { ApiClientError, apiFetch } from '@/lib/client-api';
import { formatDateTime, formatDateLong, formatTime } from '@/lib/format';
import type { AvailabilityRequest } from '@/types/expansion';
import type { AdminListResponse } from '@/types/admin';

type ListResponse = AdminListResponse<AvailabilityRequest> & { counts: Record<string, number> };

const TYPE_LABEL: Record<AvailabilityRequest['type'], string> = {
  day_off: 'Folga',
  vacation: 'Férias',
  block: 'Bloqueio de horário',
};

const STATUS_STYLE: Record<AvailabilityRequest['status'], string> = {
  pending: 'border-amber-200 bg-amber-50 text-amber-800',
  approved: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  rejected: 'border-red-200 bg-red-50 text-red-700',
  cancelled: 'border-ink/15 bg-ink/[0.05] text-ink/55',
};

const STATUS_LABEL: Record<AvailabilityRequest['status'], string> = {
  pending: 'Pendente',
  approved: 'Aprovada',
  rejected: 'Recusada',
  cancelled: 'Cancelada',
};

const TABS: Array<{ value: string; label: string }> = [
  { value: '', label: 'Todas' },
  { value: 'pending', label: 'Pendentes' },
  { value: 'approved', label: 'Aprovadas' },
  { value: 'rejected', label: 'Recusadas' },
  { value: 'cancelled', label: 'Canceladas' },
];

export function AvailabilityRequestsManager({ timezone }: { timezone: string }) {
  const [data, setData] = useState<ListResponse | null>(null);
  const [status, setStatus] = useState('pending');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [decision, setDecision] = useState<{ request: AvailabilityRequest; action: 'approve' | 'reject' } | null>(null);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (status) params.set('status', status);
      params.set('page', String(page));
      const res = await apiFetch<ListResponse>(`/api/admin/availability-requests?${params.toString()}`);
      setData(res);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Não foi possível carregar as solicitações.');
    } finally {
      setLoading(false);
    }
  }, [page, status]);

  useEffect(() => {
    void load();
  }, [load]);

  function openDecision(request: AvailabilityRequest, action: 'approve' | 'reject') {
    setDecision({ request, action });
    setNote('');
    setDialogError(null);
  }

  async function handleDecision() {
    if (!decision || saving) return;
    setDialogError(null);
    if (decision.action === 'reject' && note.trim().length < 3) {
      setDialogError('Informe o motivo da recusa (mínimo 3 caracteres).');
      return;
    }
    setSaving(true);
    try {
      const res = await apiFetch<{ request: AvailabilityRequest; affectedAppointments: number }>(`/api/admin/availability-requests/${decision.request.id}`, {
        method: 'PATCH',
        body: { action: decision.action, note: note.trim() || undefined },
      });
      if (decision.action === 'approve') {
        toast.success(
          res.affectedAppointments > 0
            ? `Solicitação aprovada. Atenção: ${res.affectedAppointments} agendamento(s) futuro(s) nesse período precisam ser remarcados.`
            : 'Solicitação aprovada. O período foi bloqueado na agenda do profissional.',
        );
      } else {
        toast.success('Solicitação recusada.');
      }
      setDecision(null);
      await load();
    } catch (err) {
      setDialogError(err instanceof ApiClientError ? err.message : 'Não foi possível concluir a análise agora.');
    } finally {
      setSaving(false);
    }
  }

  const counts = data?.counts ?? {};
  const totalAll = (counts.pending ?? 0) + (counts.approved ?? 0) + (counts.rejected ?? 0) + (counts.cancelled ?? 0);

  return (
    <>
      <AdminPageHeader
        kicker="Operação"
        title="Solicitações de disponibilidade"
        description="Analise pedidos de folga, férias e bloqueio de horário feitos pelos profissionais. Ao aprovar, o período é bloqueado automaticamente na agenda."
        actions={(
          <Button variant="outline-dark" size="sm" onClick={() => void load()} disabled={loading}>
            {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
            Atualizar
          </Button>
        )}
      />

      <div className="mb-5 flex flex-wrap gap-2">
        {TABS.map((tab) => {
          const active = status === tab.value;
          const count = tab.value === '' ? totalAll : counts[tab.value] ?? 0;
          return (
            <button
              key={tab.value || 'all'}
              type="button"
              onClick={() => { setStatus(tab.value); setPage(1); }}
              className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-[12.5px] font-semibold transition-colors ${
                active ? 'bg-ink text-paper' : 'border border-ink/10 bg-white text-ink/60 hover:border-ink/30 hover:text-ink'
              }`}
            >
              {tab.label}
              <span className={`rounded-full px-2 py-0.5 text-[10.5px] font-bold ${active ? 'bg-copper text-ink' : 'bg-ink/[0.06] text-ink/55'}`}>{count}</span>
            </button>
          );
        })}
      </div>

      <SectionCard bodyClassName="p-0">
        {loading && !data ? (
          <TableSkeleton rows={5} />
        ) : error ? (
          <EmptyState icon={CalendarOff} title="Não foi possível carregar" description={error} action={<Button variant="outline-dark" size="sm" onClick={() => void load()}>Tentar novamente</Button>} />
        ) : !data || data.items.length === 0 ? (
          <EmptyState
            icon={CalendarOff}
            title={status === 'pending' ? 'Nenhuma solicitação pendente' : 'Nenhuma solicitação encontrada'}
            description={status === 'pending' ? 'Quando um profissional pedir folga, férias ou bloqueio, o pedido aparecerá aqui para análise.' : 'Ajuste o filtro para ver solicitações em outros status.'}
          />
        ) : (
          <>
            <ul className="divide-y divide-ink/[0.06]">
              {data.items.map((req) => (
                <li key={req.id} className="px-5 py-4 sm:px-6">
                  <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[14.5px] font-semibold tracking-[-0.015em] text-ink">{req.barberName ?? 'Profissional'}</span>
                        <span className="rounded-full bg-ink/[0.06] px-2.5 py-0.5 text-[10.5px] font-bold text-ink/60">{TYPE_LABEL[req.type]}</span>
                        <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[10.5px] font-bold ${STATUS_STYLE[req.status]}`}>
                          {STATUS_LABEL[req.status]}
                        </span>
                      </div>
                      <p className="mt-1.5 text-[13px] font-medium text-ink/75">
                        {formatDateLong(req.startAt, timezone)} às {formatTime(req.startAt, timezone)}
                        <span className="mx-2 text-ink/30">→</span>
                        {formatDateLong(req.endAt, timezone)} às {formatTime(req.endAt, timezone)}
                      </p>
                      <p className="mt-1.5 max-w-2xl text-[13px] leading-relaxed text-ink/60">{req.reason}</p>
                      {req.reviewNote ? (
                        <p className={`mt-2 inline-block rounded-xl px-3 py-2 text-[12px] leading-relaxed ${req.status === 'rejected' ? 'border border-red-100 bg-red-50 text-red-700' : 'border border-emerald-100 bg-emerald-50 text-emerald-800'}`}>
                          <span className="font-semibold">Observação da análise:</span> {req.reviewNote}
                        </p>
                      ) : null}
                      <p className="mt-2 text-[11.5px] text-ink/40">
                        Solicitada em {formatDateTime(req.createdAt, timezone)}
                        {req.reviewedAt ? ` · analisada em ${formatDateTime(req.reviewedAt, timezone)}` : ''}
                        {req.scheduleBlockId ? ' · bloqueio criado na agenda' : ''}
                      </p>
                    </div>
                    {req.status === 'pending' ? (
                      <div className="flex shrink-0 flex-wrap items-center gap-2">
                        <Button variant="dark" size="sm" onClick={() => openDecision(req, 'approve')}>
                          <Check className="h-3.5 w-3.5" /> Aprovar
                        </Button>
                        <Button variant="outline-dark" size="sm" onClick={() => openDecision(req, 'reject')}>
                          <X className="h-3.5 w-3.5" /> Recusar
                        </Button>
                      </div>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
            <Pagination page={data.pagination.page} totalPages={data.pagination.totalPages} total={data.pagination.total} onChange={setPage} />
          </>
        )}
      </SectionCard>

      <Modal
        open={Boolean(decision)}
        onClose={() => { if (!saving) setDecision(null); }}
        title={decision?.action === 'approve' ? 'Aprovar solicitação' : 'Recusar solicitação'}
        description={decision ? `${decision.request.barberName ?? 'Profissional'} · ${TYPE_LABEL[decision.request.type]}` : undefined}
        size="sm"
        footer={(
          <>
            <Button variant="ghost" onClick={() => setDecision(null)} disabled={saving}>Voltar</Button>
            <Button variant={decision?.action === 'approve' ? 'dark' : 'danger'} onClick={() => void handleDecision()} disabled={saving}>
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {decision?.action === 'approve' ? 'Confirmar aprovação' : 'Confirmar recusa'}
            </Button>
          </>
        )}
      >
        {decision ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-ink/[0.08] bg-bone/50 px-4 py-3 text-[12.5px] text-ink/65">
              <p className="font-semibold text-ink">{formatDateTime(decision.request.startAt, timezone)} → {formatDateTime(decision.request.endAt, timezone)}</p>
              <p className="mt-1 leading-relaxed">{decision.request.reason}</p>
            </div>
            {decision.action === 'approve' ? (
              <p className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[12px] leading-relaxed text-amber-900">
                Ao aprovar, um bloqueio será criado na agenda do profissional para todo o período. Agendamentos já existentes nesse intervalo não são cancelados automaticamente — verifique e reagende os clientes afetados.
              </p>
            ) : null}
            <div>
              <label htmlFor="decision-note" className="field-label">
                {decision.action === 'approve' ? 'Observação (opcional)' : 'Motivo da recusa'}
              </label>
              <textarea
                id="decision-note"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                maxLength={300}
                rows={3}
                placeholder={decision.action === 'approve' ? 'Ex.: aprovado, bom descanso' : 'Ex.: já temos muitos agendamentos nesse dia'}
                className="field-input resize-none"
              />
            </div>
            <FormError message={dialogError} />
          </div>
        ) : null}
      </Modal>
    </>
  );
}
