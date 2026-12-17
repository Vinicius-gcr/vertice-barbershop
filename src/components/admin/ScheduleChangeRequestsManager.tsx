'use client';

import { useCallback, useEffect, useState } from 'react';
import { CalendarClock, Check, Loader2, RefreshCw, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import {
  AdminPageHeader, EmptyState, FormError, Pagination, SectionCard, TableSkeleton,
} from '@/components/admin/AdminUI';
import { ApiClientError, apiFetch } from '@/lib/client-api';
import { WEEKDAYS, WEEKDAYS_SHORT, formatDateTime } from '@/lib/format';
import type { AdminListResponse } from '@/types/admin';
import type { BarberSchedule } from '@/types';
import type { RequestStatus } from '@/types/expansion';
import type { ScheduleChangeRequest } from '@/types/barber-management';

type ListResponse = AdminListResponse<ScheduleChangeRequest> & { counts: Record<string, number> };

type ScheduleConflict = {
  appointmentId: string;
  code: string;
  startsAt: string;
  endsAt: string;
  serviceName: string;
  weekday: number;
  localStart: string;
  localEnd: string;
};

const STATUS_STYLE: Record<RequestStatus, string> = {
  pending: 'border-amber-200 bg-amber-50 text-amber-800',
  approved: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  rejected: 'border-red-200 bg-red-50 text-red-700',
  cancelled: 'border-ink/15 bg-ink/[0.05] text-ink/55',
};

const STATUS_LABEL: Record<RequestStatus, string> = {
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

function dayLine(day: BarberSchedule) {
  if (day.isDayOff || !day.startTime || !day.endTime) return `${WEEKDAYS[day.weekday]}: folga`;
  const brk = day.breakStart && day.breakEnd ? ` · pausa ${day.breakStart}–${day.breakEnd}` : '';
  return `${WEEKDAYS[day.weekday]}: ${day.startTime}–${day.endTime}${brk}`;
}

function compactDays(days: BarberSchedule[]) {
  return [...days]
    .sort((a, b) => a.weekday - b.weekday)
    .map((d) => (d.isDayOff || !d.startTime || !d.endTime ? `${WEEKDAYS_SHORT[d.weekday]} folga` : `${WEEKDAYS_SHORT[d.weekday]} ${d.startTime}-${d.endTime}`))
    .join(' · ');
}

export function ScheduleChangeRequestsManager({ timezone }: { timezone: string }) {
  const [data, setData] = useState<ListResponse | null>(null);
  const [status, setStatus] = useState('pending');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [decision, setDecision] = useState<{ request: ScheduleChangeRequest; action: 'approve' | 'reject' } | null>(null);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [conflicts, setConflicts] = useState<ScheduleConflict[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (status) params.set('status', status);
      params.set('page', String(page));
      const res = await apiFetch<ListResponse>(`/api/admin/schedule-requests?${params.toString()}`);
      setData(res);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Não foi possível carregar as alterações de jornada.');
    } finally {
      setLoading(false);
    }
  }, [page, status]);

  useEffect(() => {
    void load();
  }, [load]);

  function openDecision(request: ScheduleChangeRequest, action: 'approve' | 'reject') {
    setDecision({ request, action });
    setNote('');
    setDialogError(null);
    setConflicts([]);
  }

  async function handleDecision() {
    if (!decision || saving) return;
    setDialogError(null);
    setConflicts([]);
    if (decision.action === 'reject' && note.trim().length < 3) {
      setDialogError('Informe o motivo da recusa (mínimo 3 caracteres).');
      return;
    }
    setSaving(true);
    try {
      await apiFetch(`/api/admin/schedule-requests/${decision.request.id}`, {
        method: 'PATCH',
        body: { action: decision.action, note: note.trim() || undefined },
      });
      toast.success(decision.action === 'approve' ? 'Nova jornada aplicada à agenda do profissional.' : 'Alteração de jornada recusada.');
      setDecision(null);
      await load();
    } catch (err) {
      if (err instanceof ApiClientError && err.code === 'SCHEDULE_CONFLICT') {
        setConflicts(Array.isArray(err.details.conflicts) ? (err.details.conflicts as ScheduleConflict[]) : []);
        setDialogError(err.message);
      } else {
        setDialogError(err instanceof ApiClientError ? err.message : 'Não foi possível concluir a análise agora.');
      }
    } finally {
      setSaving(false);
    }
  }

  const counts = data?.counts ?? {};
  const totalAll = (counts.pending ?? 0) + (counts.approved ?? 0) + (counts.rejected ?? 0) + (counts.cancelled ?? 0);

  return (
    <section className="mt-10">
      <AdminPageHeader
        kicker="Operação"
        title="Alterações de jornada"
        description="Pedidos dos profissionais para mudar o horário semanal de trabalho. Ao aprovar, a nova jornada substitui a agenda semanal — e só é aceita se não conflitar com agendamentos futuros."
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
          <TableSkeleton rows={4} />
        ) : error ? (
          <EmptyState icon={CalendarClock} title="Não foi possível carregar" description={error} action={<Button variant="outline-dark" size="sm" onClick={() => void load()}>Tentar novamente</Button>} />
        ) : !data || data.items.length === 0 ? (
          <EmptyState
            icon={CalendarClock}
            title={status === 'pending' ? 'Nenhuma alteração pendente' : 'Nenhuma alteração encontrada'}
            description={status === 'pending' ? 'Quando um profissional pedir para mudar a jornada semanal, o pedido aparecerá aqui para análise.' : 'Ajuste o filtro para ver pedidos em outros status.'}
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
                        <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[10.5px] font-bold ${STATUS_STYLE[req.status]}`}>
                          {STATUS_LABEL[req.status]}
                        </span>
                      </div>
                      <p className="mt-2 text-[12.5px] font-medium leading-relaxed text-ink/75">{compactDays(req.changes)}</p>
                      <div className="mt-2 grid gap-1 rounded-xl border border-ink/[0.07] bg-bone/40 px-3 py-2 text-[12px] text-ink/65 sm:grid-cols-2">
                        {[...req.changes].sort((a, b) => a.weekday - b.weekday).map((day) => (
                          <span key={day.weekday}>{dayLine(day)}</span>
                        ))}
                      </div>
                      <p className="mt-2 max-w-2xl text-[13px] leading-relaxed text-ink/60"><span className="font-semibold text-ink/70">Motivo:</span> {req.reason}</p>
                      {req.reviewNote ? (
                        <p className={`mt-2 inline-block rounded-xl px-3 py-2 text-[12px] leading-relaxed ${req.status === 'rejected' ? 'border border-red-100 bg-red-50 text-red-700' : 'border border-emerald-100 bg-emerald-50 text-emerald-800'}`}>
                          <span className="font-semibold">Observação da análise:</span> {req.reviewNote}
                        </p>
                      ) : null}
                      <p className="mt-2 text-[11.5px] text-ink/40">
                        Solicitada em {formatDateTime(req.createdAt, timezone)}
                        {req.reviewedAt ? ` · analisada em ${formatDateTime(req.reviewedAt, timezone)}` : ''}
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
        title={decision?.action === 'approve' ? 'Aprovar alteração de jornada' : 'Recusar alteração de jornada'}
        description={decision ? `${decision.request.barberName ?? 'Profissional'} · nova jornada semanal` : undefined}
        size="md"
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
              <div className="grid gap-1 sm:grid-cols-2">
                {[...decision.request.changes].sort((a, b) => a.weekday - b.weekday).map((day) => (
                  <span key={day.weekday}>{dayLine(day)}</span>
                ))}
              </div>
              <p className="mt-2 border-t border-ink/[0.07] pt-2 leading-relaxed"><span className="font-semibold text-ink">Motivo:</span> {decision.request.reason}</p>
            </div>
            {decision.action === 'approve' ? (
              <p className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[12px] leading-relaxed text-amber-900">
                Ao aprovar, a nova jornada substitui a agenda semanal do profissional imediatamente. A aprovação é bloqueada se algum agendamento futuro deixar de caber nos novos horários.
              </p>
            ) : null}
            {conflicts.length > 0 ? (
              <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-[12px] text-red-800">
                <p className="font-semibold">Agendamentos em conflito com a nova jornada</p>
                <ul className="mt-1.5 space-y-1">
                  {conflicts.map((c) => (
                    <li key={c.appointmentId}>
                      {WEEKDAYS[c.weekday]} · {c.localStart}–{c.localEnd} · {c.serviceName} (código {c.code}, {formatDateTime(c.startsAt, timezone)})
                    </li>
                  ))}
                </ul>
                <p className="mt-2 leading-relaxed">Reagende ou cancele esses atendimentos na agenda antes de aprovar a alteração.</p>
              </div>
            ) : null}
            <div>
              <label htmlFor="schedule-decision-note" className="field-label">
                {decision.action === 'approve' ? 'Observação (opcional)' : 'Motivo da recusa'}
              </label>
              <textarea
                id="schedule-decision-note"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                maxLength={300}
                rows={3}
                placeholder={decision.action === 'approve' ? 'Ex.: aprovado, nova jornada válida a partir de já' : 'Ex.: existem agendamentos que não cabem na nova jornada'}
                className="field-input resize-none"
              />
            </div>
            <FormError message={dialogError} />
          </div>
        ) : null}
      </Modal>
    </section>
  );
}
