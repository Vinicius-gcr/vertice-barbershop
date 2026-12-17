'use client';

import { useCallback, useEffect, useState } from 'react';
import { MessageSquareQuote, Pencil, Plus, Star, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import {
  AdminPageHeader, EmptyState, Field, FormError, SectionCard, TableSkeleton, Toggle,
} from '@/components/admin/AdminUI';
import { ApiClientError, apiFetch } from '@/lib/client-api';
import { formatDateShort } from '@/lib/format';
import type { AdminReview } from '@/types/admin';

type ReviewFormState = {
  clientName: string;
  rating: number;
  comment: string;
  serviceId: string;
  approved: boolean;
  featured: boolean;
};

const EMPTY_FORM: ReviewFormState = { clientName: '', rating: 5, comment: '', serviceId: '', approved: true, featured: false };

function Stars({ rating, className = 'h-3.5 w-3.5' }: { rating: number; className?: string }) {
  return (
    <span className="inline-flex items-center gap-0.5" aria-label={`${rating} de 5 estrelas`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star key={n} className={`${className} ${n <= rating ? 'fill-copper text-copper' : 'text-ink/20'}`} strokeWidth={1.6} />
      ))}
    </span>
  );
}

export function ReviewsManager() {
  const [items, setItems] = useState<AdminReview[] | null>(null);
  const [services, setServices] = useState<Array<{ id: string; name: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<AdminReview | null>(null);
  const [form, setForm] = useState<ReviewFormState>(EMPTY_FORM);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [deleting, setDeleting] = useState<AdminReview | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [reviewsRes, servicesRes] = await Promise.all([
        apiFetch<{ items: AdminReview[] }>('/api/admin/reviews'),
        apiFetch<{ items: Array<{ id: string; name: string }> }>('/api/admin/services'),
      ]);
      setItems(reviewsRes.items);
      setServices(servicesRes.items.map((s) => ({ id: s.id, name: s.name })));
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Não foi possível carregar os depoimentos.');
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

  function openEdit(review: AdminReview) {
    setEditing(review);
    setForm({
      clientName: review.clientName,
      rating: review.rating,
      comment: review.comment,
      serviceId: review.serviceId ?? '',
      approved: review.approved,
      featured: review.featured,
    });
    setFieldErrors({});
    setFormError(null);
    setFormOpen(true);
  }

  function buildBody(state: ReviewFormState) {
    return {
      clientName: state.clientName.trim(),
      rating: state.rating,
      comment: state.comment.trim(),
      serviceId: state.serviceId || null,
      approved: state.approved,
      featured: state.featured,
    };
  }

  async function handleSave() {
    setSaving(true);
    setFormError(null);
    setFieldErrors({});
    try {
      const body = buildBody(form);
      if (editing) {
        await apiFetch(`/api/admin/reviews/${editing.id}`, { method: 'PATCH', body });
        toast.success('Depoimento atualizado.');
      } else {
        await apiFetch('/api/admin/reviews', { method: 'POST', body });
        toast.success('Depoimento criado.');
      }
      setFormOpen(false);
      await load();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setFieldErrors(err.fieldErrors);
        setFormError(Object.keys(err.fieldErrors).length ? null : err.message);
      } else {
        setFormError('Não foi possível salvar o depoimento.');
      }
    } finally {
      setSaving(false);
    }
  }

  async function patchReview(review: AdminReview, patch: Partial<ReviewFormState>) {
    setBusyId(review.id);
    try {
      const body = buildBody({
        clientName: review.clientName,
        rating: review.rating,
        comment: review.comment,
        serviceId: review.serviceId ?? '',
        approved: review.approved,
        featured: review.featured,
        ...patch,
      });
      const result = await apiFetch<{ review: AdminReview }>(`/api/admin/reviews/${review.id}`, { method: 'PATCH', body });
      setItems((prev) => (prev ? prev.map((item) => (item.id === review.id ? result.review : item)) : prev));
      toast.success(patch.approved !== undefined ? (result.review.approved ? 'Depoimento aprovado e publicado.' : 'Depoimento ocultado do site.') : result.review.featured ? 'Depoimento destacado.' : 'Destaque removido.');
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Não foi possível atualizar o depoimento.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete() {
    if (!deleting) return;
    setDeleteLoading(true);
    setDeleteError(null);
    try {
      await apiFetch(`/api/admin/reviews/${deleting.id}`, { method: 'DELETE' });
      toast.success('Depoimento excluído.');
      setDeleting(null);
      await load();
    } catch (err) {
      setDeleteError(err instanceof ApiClientError ? err.message : 'Não foi possível excluir o depoimento.');
    } finally {
      setDeleteLoading(false);
    }
  }

  return (
    <div>
      <AdminPageHeader
        kicker="Reputação"
        title="Depoimentos"
        description="Cadastre e modere avaliações de clientes. Somente depoimentos aprovados aparecem na página pública; os destacados ganham prioridade."
        actions={
          <Button size="sm" onClick={openCreate}>
            <Plus className="h-3.5 w-3.5" />
            Novo depoimento
          </Button>
        }
      />

      {error ? (
        <div className="admin-surface flex flex-col items-center gap-3 px-6 py-12 text-center">
          <p className="text-[13.5px] font-medium text-ink/65">{error}</p>
          <Button variant="outline-dark" size="sm" onClick={() => void load()}>Tentar novamente</Button>
        </div>
      ) : loading && !items ? (
        <div className="admin-surface"><TableSkeleton rows={5} /></div>
      ) : !items || items.length === 0 ? (
        <div className="admin-surface">
          <EmptyState
            icon={MessageSquareQuote}
            title="Nenhum depoimento cadastrado"
            description="Registre avaliações reais de clientes para exibir na página pública."
            action={<Button size="sm" onClick={openCreate}><Plus className="h-3.5 w-3.5" />Adicionar depoimento</Button>}
          />
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {items.map((review) => (
            <article key={review.id} className={`admin-surface flex flex-col p-5 ${review.approved ? '' : 'opacity-75'}`}>
              <div className="flex items-start justify-between gap-3">
                <Stars rating={review.rating} className="h-4 w-4" />
                <div className="flex flex-wrap justify-end gap-1.5">
                  {review.isDemo ? (
                    <span className="rounded-full border border-ink/12 bg-bone px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.1em] text-ink/50">Demo</span>
                  ) : null}
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.08em] ${review.approved ? 'bg-emerald-50 text-emerald-800' : 'bg-ink/[0.06] text-ink/50'}`}>
                    {review.approved ? 'Publicado' : 'Oculto'}
                  </span>
                  {review.featured ? (
                    <span className="rounded-full bg-copper/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.08em] text-copper-deep">Destaque</span>
                  ) : null}
                </div>
              </div>
              <p className="mt-3 flex-1 text-[13px] leading-relaxed text-ink/75">“{review.comment}”</p>
              <div className="mt-4">
                <p className="text-[13px] font-semibold text-ink">{review.clientName}</p>
                <p className="text-[11.5px] text-ink/45">
                  {[review.serviceName, formatDateShort(review.createdAt)].filter(Boolean).join(' · ')}
                </p>
              </div>
              <div className="mt-4 flex items-center justify-between gap-2 border-t border-ink/[0.07] pt-4">
                <div className="flex items-center gap-4">
                  <label className="flex items-center gap-2 text-[11.5px] font-semibold text-ink/55">
                    <Toggle
                      checked={review.approved}
                      onChange={(next) => void patchReview(review, { approved: next })}
                      disabled={busyId === review.id}
                      label={`${review.approved ? 'Ocultar' : 'Aprovar'} depoimento de ${review.clientName}`}
                    />
                    Aprovado
                  </label>
                  <label className="flex items-center gap-2 text-[11.5px] font-semibold text-ink/55">
                    <Toggle
                      checked={review.featured}
                      onChange={(next) => void patchReview(review, { featured: next })}
                      disabled={busyId === review.id}
                      label={`Destacar depoimento de ${review.clientName}`}
                    />
                    Destaque
                  </label>
                </div>
                <div className="flex items-center gap-0.5">
                  <button type="button" onClick={() => openEdit(review)} className="flex h-8 w-8 items-center justify-center rounded-lg text-ink/45 transition-colors hover:bg-bone hover:text-ink" aria-label={`Editar depoimento de ${review.clientName}`}>
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button type="button" onClick={() => { setDeleteError(null); setDeleting(review); }} className="flex h-8 w-8 items-center justify-center rounded-lg text-ink/45 transition-colors hover:bg-red-50 hover:text-red-700" aria-label={`Excluir depoimento de ${review.clientName}`}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      <SectionCard className="mt-6" bodyClassName="p-4">
        <p className="text-[12px] leading-relaxed text-ink/50">
          Depoimentos marcados como <strong className="font-semibold text-ink/70">Demo</strong> vieram da base de demonstração e ficam identificados como exemplo. Substitua-os por avaliações reais de clientes antes de publicar o site.
        </p>
      </SectionCard>

      <Modal
        open={formOpen}
        onClose={() => { if (!saving) setFormOpen(false); }}
        title={editing ? 'Editar depoimento' : 'Novo depoimento'}
        description="Use apenas avaliações reais de clientes. Evite incluir dados pessoais sensíveis no texto."
        size="md"
        footer={
          <>
            <Button type="button" variant="ghost" onClick={() => setFormOpen(false)} disabled={saving}>Cancelar</Button>
            <Button type="button" onClick={() => void handleSave()} disabled={saving}>
              {saving ? 'Salvando…' : editing ? 'Salvar alterações' : 'Criar depoimento'}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Field label="Nome do cliente" htmlFor="rev-name" error={fieldErrors.clientName}>
            <input
              id="rev-name"
              value={form.clientName}
              onChange={(event) => setForm({ ...form, clientName: event.target.value })}
              className="field-input"
              placeholder="Ex.: Marcelo T."
              maxLength={80}
              aria-invalid={Boolean(fieldErrors.clientName)}
            />
          </Field>
          <Field label="Avaliação" error={fieldErrors.rating}>
            <div className="flex items-center gap-1.5" role="radiogroup" aria-label="Nota de 1 a 5 estrelas">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  role="radio"
                  aria-checked={form.rating === n}
                  aria-label={`${n} ${n === 1 ? 'estrela' : 'estrelas'}`}
                  onClick={() => setForm({ ...form, rating: n })}
                  className="rounded-md p-0.5 transition-transform hover:scale-110"
                >
                  <Star className={`h-7 w-7 ${n <= form.rating ? 'fill-copper text-copper' : 'text-ink/20'}`} strokeWidth={1.5} />
                </button>
              ))}
              <span className="ml-2 text-[12.5px] font-semibold text-ink/55">{form.rating} de 5</span>
            </div>
          </Field>
          <Field label="Comentário" htmlFor="rev-comment" error={fieldErrors.comment} hint="Entre 8 e 600 caracteres.">
            <textarea
              id="rev-comment"
              value={form.comment}
              onChange={(event) => setForm({ ...form, comment: event.target.value })}
              className="field-input min-h-[96px]"
              placeholder="Ex.: Corte saiu exatamente como pedi, atendimento no horário."
              maxLength={600}
              aria-invalid={Boolean(fieldErrors.comment)}
            />
          </Field>
          <Field label="Serviço relacionado (opcional)" htmlFor="rev-service" error={fieldErrors.serviceId}>
            <select id="rev-service" value={form.serviceId} onChange={(event) => setForm({ ...form, serviceId: event.target.value })} className="field-input">
              <option value="">Sem serviço específico</option>
              {services.map((service) => (
                <option key={service.id} value={service.id}>{service.name}</option>
              ))}
            </select>
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex items-center gap-3 rounded-xl border border-ink/[0.08] bg-bone/40 px-4 py-3">
              <Toggle checked={form.approved} onChange={(next) => setForm({ ...form, approved: next })} label="Aprovado" />
              <div>
                <p className="text-[13px] font-semibold text-ink">Aprovado</p>
                <p className="text-[11.5px] text-ink/50">Exibir na página pública.</p>
              </div>
            </div>
            <div className="flex items-center gap-3 rounded-xl border border-ink/[0.08] bg-bone/40 px-4 py-3">
              <Toggle checked={form.featured} onChange={(next) => setForm({ ...form, featured: next })} label="Destaque" />
              <div>
                <p className="text-[13px] font-semibold text-ink">Destaque</p>
                <p className="text-[11.5px] text-ink/50">Prioridade na home e na lista.</p>
              </div>
            </div>
          </div>
          <FormError message={formError} />
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleting)}
        title="Excluir depoimento"
        description={
          <>
            Tem certeza que deseja excluir o depoimento de <strong className="font-semibold text-ink">{deleting?.clientName}</strong>? Essa ação não pode ser desfeita.
          </>
        }
        confirmLabel="Excluir depoimento"
        loading={deleteLoading}
        error={deleteError}
        onConfirm={() => void handleDelete()}
        onClose={() => { if (!deleteLoading) { setDeleting(null); setDeleteError(null); } }}
      />
    </div>
  );
}
