'use client';

import { useCallback, useEffect, useState } from 'react';
import { CalendarOff, Loader2, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { EmptyState, Field, FormError, LoadingBlock } from '@/components/admin/AdminUI';
import { ApiClientError, apiFetch } from '@/lib/client-api';
import { BLOCK_TYPE_LABELS, formatDateTime } from '@/lib/format';
import type { AdminBarber, AdminBlock } from '@/types/admin';

type BlockFormState = { type: 'day_off' | 'vacation' | 'block'; startAt: string; endAt: string; reason: string };

function defaultForm(): BlockFormState {
  const start = new Date();
  start.setDate(start.getDate() + 1);
  start.setHours(9, 0, 0, 0);
  const end = new Date(start);
  end.setHours(19, 0, 0, 0);
  const toLocal = (date: Date) => {
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
  };
  return { type: 'day_off', startAt: toLocal(start), endAt: toLocal(end), reason: '' };
}

const TYPE_STYLES: Record<string, string> = {
  day_off: 'border-amber-200 bg-amber-50 text-amber-800',
  vacation: 'border-sky-200 bg-sky-50 text-sky-800',
  block: 'border-ink/15 bg-ink/[0.05] text-ink/65',
};

export function BarberBlocksModal({
  open, barber, timezone, onClose, onChanged,
}: {
  open: boolean;
  barber: AdminBarber | null;
  timezone: string;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [items, setItems] = useState<AdminBlock[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<BlockFormState>(defaultForm);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<AdminBlock | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const load = useCallback(async (barberId: string) => {
    setLoading(true);
    setError(null);
    try {
      const result = await apiFetch<{ items: AdminBlock[] }>(`/api/admin/blocks?barberId=${barberId}`);
      setItems(result.items);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Não foi possível carregar os bloqueios.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open && barber) {
      setForm(defaultForm());
      setFieldErrors({});
      setFormError(null);
      setItems(null);
      void load(barber.id);
    }
  }, [open, barber, load]);

  async function handleAdd() {
    if (!barber) return;
    setSaving(true);
    setFormError(null);
    setFieldErrors({});
    try {
      if (!form.startAt || !form.endAt) {
        setFieldErrors({ endAt: 'Informe o início e o término do bloqueio.' });
        setSaving(false);
        return;
      }
      const startIso = new Date(form.startAt);
      const endIso = new Date(form.endAt);
      if (Number.isNaN(startIso.getTime()) || Number.isNaN(endIso.getTime())) {
        setFieldErrors({ endAt: 'Datas inválidas.' });
        setSaving(false);
        return;
      }
      if (endIso <= startIso) {
        setFieldErrors({ endAt: 'O término deve ser posterior ao início.' });
        setSaving(false);
        return;
      }
      const result = await apiFetch<{ block: AdminBlock; affectedAppointments: number }>('/api/admin/blocks', {
        method: 'POST',
        body: {
          barberId: barber.id,
          startAt: startIso.toISOString(),
          endAt: endIso.toISOString(),
          type: form.type,
          reason: form.reason.trim() || '',
        },
      });
      if (result.affectedAppointments > 0) {
        toast.warning(`Bloqueio criado. Atenção: ${result.affectedAppointments} agendamento(s) ativo(s) ficam dentro desse período — reagende-os manualmente.`);
      } else {
        toast.success('Bloqueio adicionado à agenda do profissional.');
      }
      setForm({ ...defaultForm(), type: form.type });
      await load(barber.id);
      onChanged();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setFieldErrors(err.fieldErrors);
        setFormError(Object.keys(err.fieldErrors).length ? null : err.message);
      } else {
        setFormError('Não foi possível criar o bloqueio.');
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!deleting || !barber) return;
    setDeleteLoading(true);
    setDeleteError(null);
    try {
      await apiFetch(`/api/admin/blocks/${deleting.id}`, { method: 'DELETE' });
      toast.success('Bloqueio removido. Os horários voltam a ficar disponíveis.');
      setDeleting(null);
      await load(barber.id);
      onChanged();
    } catch (err) {
      setDeleteError(err instanceof ApiClientError ? err.message : 'Não foi possível remover o bloqueio.');
    } finally {
      setDeleteLoading(false);
    }
  }

  return (
    <>
      <Modal
        open={open}
        onClose={() => { if (!saving) onClose(); }}
        title={barber ? `Folgas e bloqueios · ${barber.name}` : 'Folgas e bloqueios'}
        description="Bloqueie folgas, férias ou horários específicos. Bloqueios impedem novos agendamentos e não cancelam automaticamente os existentes."
        size="lg"
      >
        <div className="space-y-5">
          <div className="rounded-xl border border-ink/[0.08] bg-bone/40 p-4">
            <h3 className="mb-3 text-[13px] font-semibold text-ink">Novo bloqueio</h3>
            <div className="grid gap-3.5 sm:grid-cols-2">
              <Field label="Tipo" htmlFor="blk-type" error={fieldErrors.type}>
                <select id="blk-type" value={form.type} onChange={(event) => setForm({ ...form, type: event.target.value as BlockFormState['type'] })} className="field-input bg-white">
                  <option value="day_off">Folga (um dia ou parte dele)</option>
                  <option value="vacation">Férias (vários dias)</option>
                  <option value="block">Bloqueio pontual (compromisso)</option>
                </select>
              </Field>
              <Field label="Motivo (opcional)" htmlFor="blk-reason" error={fieldErrors.reason}>
                <input id="blk-reason" value={form.reason} onChange={(event) => setForm({ ...form, reason: event.target.value })} className="field-input bg-white" maxLength={300} placeholder="Ex.: férias de verão, curso, consulta médica" />
              </Field>
              <Field label="Início" htmlFor="blk-start" error={fieldErrors.startAt}>
                <input id="blk-start" type="datetime-local" value={form.startAt} onChange={(event) => setForm({ ...form, startAt: event.target.value })} className="field-input bg-white" />
              </Field>
              <Field label="Término" htmlFor="blk-end" error={fieldErrors.endAt}>
                <input id="blk-end" type="datetime-local" value={form.endAt} onChange={(event) => setForm({ ...form, endAt: event.target.value })} className="field-input bg-white" />
              </Field>
            </div>
            <div className="mt-3.5 flex justify-end">
              <Button type="button" size="sm" onClick={() => void handleAdd()} disabled={saving}>
                {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
                Adicionar bloqueio
              </Button>
            </div>
            <div className="mt-3"><FormError message={formError} /></div>
          </div>

          <div>
            <h3 className="mb-2 text-[13px] font-semibold text-ink">Bloqueios ativos</h3>
            {loading && !items ? (
              <LoadingBlock label="Carregando bloqueios…" className="py-8" />
            ) : error ? (
              <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-[12.5px] font-medium text-red-700">{error}</p>
            ) : !items || items.length === 0 ? (
              <EmptyState compact icon={CalendarOff} title="Nenhum bloqueio futuro" description="A agenda deste profissional segue os horários de atendimento configurados." />
            ) : (
              <ul className="max-h-[240px] divide-y divide-ink/[0.06] overflow-y-auto rounded-xl border border-ink/[0.08]">
                {items.map((block) => (
                  <li key={block.id} className="flex items-start gap-3 px-4 py-3">
                    <span className={`mt-0.5 shrink-0 rounded-full border px-2 py-0.5 text-[10.5px] font-bold uppercase tracking-[0.08em] ${TYPE_STYLES[block.type] ?? TYPE_STYLES.block}`}>
                      {BLOCK_TYPE_LABELS[block.type] ?? block.type}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-[12.5px] font-semibold text-ink">
                        {formatDateTime(block.startAt, timezone)} → {formatDateTime(block.endAt, timezone)}
                      </p>
                      {block.reason ? <p className="mt-0.5 text-[11.5px] text-ink/50">{block.reason}</p> : null}
                    </div>
                    <button
                      type="button"
                      onClick={() => { setDeleteError(null); setDeleting(block); }}
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-ink/45 transition-colors hover:bg-red-50 hover:text-red-700"
                      aria-label="Remover bloqueio"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleting)}
        title="Remover bloqueio"
        description="Os horários deste período voltam a ficar disponíveis para agendamento. Deseja continuar?"
        confirmLabel="Remover bloqueio"
        loading={deleteLoading}
        error={deleteError}
        onConfirm={() => void handleDelete()}
        onClose={() => { if (!deleteLoading) { setDeleting(null); setDeleteError(null); } }}
      />
    </>
  );
}
