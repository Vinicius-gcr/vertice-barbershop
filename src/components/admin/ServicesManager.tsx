'use client';

import { useCallback, useEffect, useState } from 'react';
import { Clock, Pencil, Plus, Scissors, Trash2, Users } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import {
  AdminPageHeader, EmptyState, Field, FormError, SectionCard, TableSkeleton, Toggle,
} from '@/components/admin/AdminUI';
import { ImageUploadField } from '@/components/admin/ImageUploadField';
import { ApiClientError, apiFetch } from '@/lib/client-api';
import { formatBRL, formatDuration } from '@/lib/format';
import type { AdminService } from '@/types/admin';

type ServiceFormState = {
  name: string;
  description: string;
  category: string;
  price: string;
  durationMin: string;
  imageUrl: string;
  sortOrder: string;
  active: boolean;
};

const EMPTY_FORM: ServiceFormState = {
  name: '', description: '', category: 'Geral', price: '', durationMin: '30', imageUrl: '', sortOrder: '0', active: true,
};

function centsToInput(cents: number) {
  return (cents / 100).toFixed(2).replace('.', ',');
}

function parseCents(value: string) {
  const normalized = value.replace(/\./g, '').replace(',', '.').trim();
  if (!normalized) return NaN;
  return Math.round(Number(normalized) * 100);
}

export function ServicesManager() {
  const [items, setItems] = useState<AdminService[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<AdminService | null>(null);
  const [form, setForm] = useState<ServiceFormState>(EMPTY_FORM);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [deleting, setDeleting] = useState<AdminService | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const result = await apiFetch<{ items: AdminService[] }>('/api/admin/services');
      setItems(result.items);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Não foi possível carregar os serviços.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function openCreate() {
    setEditing(null);
    setForm(EMPTY_FORM);
    setFieldErrors({});
    setFormError(null);
    setFormOpen(true);
  }

  function openEdit(service: AdminService) {
    setEditing(service);
    setForm({
      name: service.name,
      description: service.description,
      category: service.category || 'Geral',
      price: centsToInput(service.priceCents),
      durationMin: String(service.durationMin),
      imageUrl: service.imageUrl ?? '',
      sortOrder: String(service.sortOrder),
      active: service.active,
    });
    setFieldErrors({});
    setFormError(null);
    setFormOpen(true);
  }

  function buildBody(state: ServiceFormState) {
    return {
      name: state.name.trim(),
      description: state.description.trim(),
      category: state.category.trim() || 'Geral',
      priceCents: parseCents(state.price),
      durationMin: Number.parseInt(state.durationMin, 10),
      imageUrl: state.imageUrl.trim() || null,
      active: state.active,
      sortOrder: Number.parseInt(state.sortOrder || '0', 10) || 0,
    };
  }

  async function handleSave() {
    setFormError(null);
    setFieldErrors({});
    const body = buildBody(form);
    if (!Number.isFinite(body.priceCents) || body.priceCents < 0) {
      setFieldErrors({ priceCents: 'Informe um valor válido em reais. Ex.: 45,00' });
      return;
    }
    if (!Number.isFinite(body.durationMin) || body.durationMin < 10 || body.durationMin > 480) {
      setFieldErrors({ durationMin: 'A duração deve ficar entre 10 e 480 minutos.' });
      return;
    }
    setSaving(true);
    try {
      if (editing) {
        await apiFetch(`/api/admin/services/${editing.id}`, { method: 'PATCH', body });
        toast.success('Serviço atualizado.');
      } else {
        await apiFetch('/api/admin/services', { method: 'POST', body });
        toast.success('Serviço criado.');
      }
      setFormOpen(false);
      await load();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setFieldErrors(err.fieldErrors);
        setFormError(Object.keys(err.fieldErrors).length ? null : err.message);
      } else {
        setFormError('Não foi possível salvar o serviço.');
      }
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(service: AdminService) {
    setTogglingId(service.id);
    try {
      const body = buildBody({
        name: service.name,
        description: service.description,
        category: service.category || 'Geral',
        price: centsToInput(service.priceCents),
        durationMin: String(service.durationMin),
        imageUrl: service.imageUrl ?? '',
        sortOrder: String(service.sortOrder),
        active: !service.active,
      });
      const result = await apiFetch<{ service: AdminService }>(`/api/admin/services/${service.id}`, { method: 'PATCH', body });
      setItems((prev) => (prev ? prev.map((item) => (item.id === service.id ? result.service : item)) : prev));
      toast.success(result.service.active ? 'Serviço ativado e disponível para agendamento.' : 'Serviço desativado.');
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Não foi possível alterar o serviço.');
    } finally {
      setTogglingId(null);
    }
  }

  async function handleDelete() {
    if (!deleting) return;
    setDeleteLoading(true);
    setDeleteError(null);
    try {
      await apiFetch(`/api/admin/services/${deleting.id}`, { method: 'DELETE' });
      toast.success('Serviço excluído.');
      setDeleting(null);
      await load();
    } catch (err) {
      setDeleteError(err instanceof ApiClientError ? err.message : 'Não foi possível excluir o serviço.');
    } finally {
      setDeleteLoading(false);
    }
  }

  return (
    <div>
      <AdminPageHeader
        kicker="Catálogo"
        title="Serviços"
        description="Gerencie os serviços oferecidos: preço, duração, imagem e disponibilidade. Serviços inativos somem da página pública e do agendamento."
        actions={
          <Button size="sm" onClick={openCreate}>
            <Plus className="h-3.5 w-3.5" />
            Novo serviço
          </Button>
        }
      />

      {error ? (
        <div className="admin-surface flex flex-col items-center gap-3 px-6 py-12 text-center">
          <p className="text-[13.5px] font-medium text-ink/65">{error}</p>
          <Button variant="outline-dark" size="sm" onClick={() => void load()}>Tentar novamente</Button>
        </div>
      ) : loading && !items ? (
        <div className="admin-surface"><TableSkeleton rows={6} /></div>
      ) : !items || items.length === 0 ? (
        <div className="admin-surface">
          <EmptyState
            icon={Scissors}
            title="Nenhum serviço cadastrado"
            description="Cadastre o primeiro serviço para que os clientes possam agendar online."
            action={<Button size="sm" onClick={openCreate}><Plus className="h-3.5 w-3.5" />Criar serviço</Button>}
          />
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {items.map((service) => (
            <article key={service.id} className={`admin-surface flex flex-col overflow-hidden transition-opacity ${service.active ? '' : 'opacity-70'}`}>
              <div className="relative aspect-[16/9] w-full overflow-hidden bg-bone">
                {service.imageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={service.imageUrl} alt="" className="h-full w-full object-cover" loading="lazy" />
                ) : (
                  <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-graphite to-ink text-copper">
                    <Scissors className="h-8 w-8" strokeWidth={1.4} />
                  </div>
                )}
                <span className={`absolute left-3 top-3 rounded-full px-2.5 py-1 text-[10.5px] font-bold uppercase tracking-[0.1em] ${service.active ? 'bg-emerald-600 text-white' : 'bg-ink/75 text-paper'}`}>
                  {service.active ? 'Ativo' : 'Inativo'}
                </span>
              </div>
              <div className="flex flex-1 flex-col p-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-copper-deep">{service.category || 'Geral'}</p>
                    <h2 className="mt-0.5 text-[16px] font-semibold leading-snug tracking-[-0.02em] text-ink">{service.name}</h2>
                  </div>
                  <p className="shrink-0 text-[16px] font-semibold tracking-[-0.02em] text-copper-deep">{formatBRL(service.priceCents)}</p>
                </div>
                <p className="mt-1.5 line-clamp-2 min-h-[38px] text-[12.5px] leading-relaxed text-ink/55">
                  {service.description || 'Sem descrição.'}
                </p>
                <div className="mt-3.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11.5px] font-medium text-ink/50">
                  <span className="inline-flex items-center gap-1.5"><Clock className="h-3.5 w-3.5 text-ink/35" />{formatDuration(service.durationMin)}</span>
                  <span className="inline-flex items-center gap-1.5"><Users className="h-3.5 w-3.5 text-ink/35" />{service.barbersCount} profissional(is)</span>
                  <span>{service.upcomingCount} agendamento(s) futuro(s)</span>
                </div>
                <div className="mt-5 flex items-center justify-between gap-2 border-t border-ink/[0.07] pt-4">
                  <label className="flex cursor-pointer items-center gap-2.5 text-[12px] font-semibold text-ink/60">
                    <Toggle
                      checked={service.active}
                      onChange={() => void toggleActive(service)}
                      disabled={togglingId === service.id}
                      label={`${service.active ? 'Desativar' : 'Ativar'} ${service.name}`}
                    />
                    {service.active ? 'Disponível' : 'Indisponível'}
                  </label>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openEdit(service)}
                      className="flex h-9 w-9 items-center justify-center rounded-lg text-ink/50 transition-colors hover:bg-bone hover:text-ink"
                      aria-label={`Editar ${service.name}`}
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => { setDeleteError(null); setDeleting(service); }}
                      className="flex h-9 w-9 items-center justify-center rounded-lg text-ink/50 transition-colors hover:bg-red-50 hover:text-red-700"
                      aria-label={`Excluir ${service.name}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      <SectionCard className="mt-6" bodyClassName="p-4">
        <p className="text-[12px] leading-relaxed text-ink/50">
          <strong className="font-semibold text-ink/70">Dica:</strong> a duração define quanto tempo fica reservado na agenda de cada profissional — ela é considerada no cálculo dos horários livres. Desative um serviço em vez de excluí-lo para manter o histórico de agendamentos intacto.
        </p>
      </SectionCard>

      <Modal
        open={formOpen}
        onClose={() => { if (!saving) setFormOpen(false); }}
        title={editing ? 'Editar serviço' : 'Novo serviço'}
        description="As alterações valem imediatamente para a página pública e para o agendamento online."
        size="lg"
        footer={
          <>
            <Button type="button" variant="ghost" onClick={() => setFormOpen(false)} disabled={saving}>Cancelar</Button>
            <Button type="button" onClick={() => void handleSave()} disabled={saving}>
              {saving ? 'Salvando…' : editing ? 'Salvar alterações' : 'Criar serviço'}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Categoria" htmlFor="svc-category" error={fieldErrors.category} hint="Agrupa o serviço no site e na galeria. Ex.: Cabelo, Barba, Combos.">
              <input
                id="svc-category"
                value={form.category}
                onChange={(event) => setForm({ ...form, category: event.target.value })}
                className="field-input"
                placeholder="Cabelo"
                maxLength={60}
                aria-invalid={Boolean(fieldErrors.category)}
              />
            </Field>
            <Field label="Nome do serviço" htmlFor="svc-name" error={fieldErrors.name}>
              <input
                id="svc-name"
                value={form.name}
                onChange={(event) => setForm({ ...form, name: event.target.value })}
                className="field-input"
                placeholder="Ex.: Corte clássico, Barba completa, Combo Vértice"
                maxLength={120}
                aria-invalid={Boolean(fieldErrors.name)}
              />
            </Field>
          </div>
          <Field label="Descrição" htmlFor="svc-desc" error={fieldErrors.description} hint="Aparece no card do serviço na página pública. Seja objetivo e valorize a experiência.">
            <textarea
              id="svc-desc"
              value={form.description}
              onChange={(event) => setForm({ ...form, description: event.target.value })}
              className="field-input min-h-[84px]"
              placeholder="Ex.: Corte na tesoura e máquina com finalização, toalha quente e styling."
              maxLength={600}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Preço (R$)" htmlFor="svc-price" error={fieldErrors.priceCents}>
              <input
                id="svc-price"
                inputMode="decimal"
                value={form.price}
                onChange={(event) => setForm({ ...form, price: event.target.value })}
                className="field-input"
                placeholder="45,00"
                autoComplete="off"
                aria-invalid={Boolean(fieldErrors.priceCents)}
              />
            </Field>
            <Field label="Duração (minutos)" htmlFor="svc-duration" error={fieldErrors.durationMin}>
              <input
                id="svc-duration"
                type="number"
                min={10}
                max={480}
                step={5}
                value={form.durationMin}
                onChange={(event) => setForm({ ...form, durationMin: event.target.value })}
                className="field-input"
                aria-invalid={Boolean(fieldErrors.durationMin)}
              />
            </Field>
            <Field label="Ordem de exibição" htmlFor="svc-order" error={fieldErrors.sortOrder} hint="Menor número aparece primeiro.">
              <input
                id="svc-order"
                type="number"
                value={form.sortOrder}
                onChange={(event) => setForm({ ...form, sortOrder: event.target.value })}
                className="field-input"
              />
            </Field>
          </div>
          <Field label="Imagem do serviço (opcional)" error={fieldErrors.imageUrl}>
            <ImageUploadField value={form.imageUrl} onChange={(url) => setForm({ ...form, imageUrl: url })} folder="services" aspect="video" />
          </Field>
          <div className="flex items-center gap-3 rounded-xl border border-ink/[0.08] bg-bone/40 px-4 py-3">
            <Toggle
              checked={form.active}
              onChange={(next) => setForm({ ...form, active: next })}
              label="Serviço ativo"
            />
            <div>
              <p className="text-[13px] font-semibold text-ink">{form.active ? 'Serviço ativo' : 'Serviço inativo'}</p>
              <p className="text-[11.5px] text-ink/50">{form.active ? 'Visível no site e disponível para agendamento.' : 'Oculto no site e indisponível para novos agendamentos.'}</p>
            </div>
          </div>
          <FormError message={formError} />
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleting)}
        title="Excluir serviço"
        description={
          <>
            Tem certeza que deseja excluir <strong className="font-semibold text-ink">{deleting?.name}</strong>? Serviços com agendamentos vinculados não podem ser excluídos — nesse caso, desative-o.
          </>
        }
        confirmLabel="Excluir serviço"
        loading={deleteLoading}
        error={deleteError}
        onConfirm={() => void handleDelete()}
        onClose={() => { if (!deleteLoading) { setDeleting(null); setDeleteError(null); } }}
      />
    </div>
  );
}
