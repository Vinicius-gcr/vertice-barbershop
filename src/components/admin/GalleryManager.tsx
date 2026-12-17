'use client';

import { useCallback, useEffect, useState } from 'react';
import { ImagePlus, Pencil, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import {
  AdminPageHeader, EmptyState, Field, FormError, SectionCard, TableSkeleton, Toggle,
} from '@/components/admin/AdminUI';
import { ImageUploadField } from '@/components/admin/ImageUploadField';
import { ApiClientError, apiFetch } from '@/lib/client-api';
import type { AdminGalleryItem } from '@/types/admin';

type GalleryFormState = { imageUrl: string; title: string; caption: string; sortOrder: string; active: boolean };
const EMPTY_FORM: GalleryFormState = { imageUrl: '', title: '', caption: '', sortOrder: '0', active: true };

export function GalleryManager() {
  const [items, setItems] = useState<AdminGalleryItem[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<AdminGalleryItem | null>(null);
  const [form, setForm] = useState<GalleryFormState>(EMPTY_FORM);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [deleting, setDeleting] = useState<AdminGalleryItem | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const result = await apiFetch<{ items: AdminGalleryItem[] }>('/api/admin/gallery');
      setItems(result.items);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Não foi possível carregar a galeria.');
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

  function openEdit(item: AdminGalleryItem) {
    setEditing(item);
    setForm({ imageUrl: item.imageUrl, title: item.title, caption: item.caption, sortOrder: String(item.sortOrder), active: item.active });
    setFieldErrors({});
    setFormError(null);
    setFormOpen(true);
  }

  function buildBody(state: GalleryFormState) {
    return {
      imageUrl: state.imageUrl.trim(),
      title: state.title.trim(),
      caption: state.caption.trim(),
      sortOrder: Number.parseInt(state.sortOrder || '0', 10) || 0,
      active: state.active,
    };
  }

  async function handleSave() {
    setSaving(true);
    setFormError(null);
    setFieldErrors({});
    try {
      const body = buildBody(form);
      if (!body.imageUrl) {
        setFieldErrors({ imageUrl: 'Envie uma imagem ou informe uma URL.' });
        setSaving(false);
        return;
      }
      if (editing) {
        await apiFetch(`/api/admin/gallery/${editing.id}`, { method: 'PATCH', body });
        toast.success('Imagem atualizada.');
      } else {
        await apiFetch('/api/admin/gallery', { method: 'POST', body });
        toast.success('Imagem adicionada à galeria.');
      }
      setFormOpen(false);
      await load();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setFieldErrors(err.fieldErrors);
        setFormError(Object.keys(err.fieldErrors).length ? null : err.message);
      } else {
        setFormError('Não foi possível salvar a imagem.');
      }
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(item: AdminGalleryItem) {
    setBusyId(item.id);
    try {
      const result = await apiFetch<{ item: AdminGalleryItem }>(`/api/admin/gallery/${item.id}`, {
        method: 'PATCH',
        body: buildBody({
          imageUrl: item.imageUrl,
          title: item.title,
          caption: item.caption,
          sortOrder: String(item.sortOrder),
          active: !item.active,
        }),
      });
      setItems((prev) => (prev ? prev.map((row) => (row.id === item.id ? result.item : row)) : prev));
      toast.success(result.item.active ? 'Imagem publicada na galeria.' : 'Imagem ocultada do site.');
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Não foi possível atualizar a imagem.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete() {
    if (!deleting) return;
    setDeleteLoading(true);
    setDeleteError(null);
    try {
      await apiFetch(`/api/admin/gallery/${deleting.id}`, { method: 'DELETE' });
      toast.success('Imagem removida.');
      setDeleting(null);
      await load();
    } catch (err) {
      setDeleteError(err instanceof ApiClientError ? err.message : 'Não foi possível remover a imagem.');
    } finally {
      setDeleteLoading(false);
    }
  }

  return (
    <div>
      <AdminPageHeader
        kicker="Vitrine"
        title="Galeria"
        description="Fotos do ambiente, cortes e resultados que aparecem na seção de galeria do site. Arraste a ordem pelo campo de ordenação."
        actions={
          <Button size="sm" onClick={openCreate}>
            <Plus className="h-3.5 w-3.5" />
            Adicionar imagem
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
            icon={ImagePlus}
            title="Galeria vazia"
            description="Adicione fotos do espaço e dos trabalhos para aparecerem na galeria do site."
            action={<Button size="sm" onClick={openCreate}><Plus className="h-3.5 w-3.5" />Adicionar imagem</Button>}
          />
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {items.map((item) => (
            <article key={item.id} className={`admin-surface group overflow-hidden ${item.active ? '' : 'opacity-65'}`}>
              <div className="relative aspect-[4/5] w-full overflow-hidden bg-bone">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={item.imageUrl} alt={item.title} className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]" loading="lazy" />
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-ink/80 via-ink/25 to-transparent p-3.5">
                  <p className="text-[13px] font-semibold text-paper">{item.title}</p>
                  {item.caption ? <p className="mt-0.5 line-clamp-1 text-[11.5px] text-paper/70">{item.caption}</p> : null}
                </div>
                <span className={`absolute left-3 top-3 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.1em] ${item.active ? 'bg-emerald-600 text-white' : 'bg-ink/75 text-paper'}`}>
                  {item.active ? 'Publicada' : 'Oculta'}
                </span>
                {item.isDemo ? (
                  <span className="absolute right-3 top-3 rounded-full bg-paper/90 px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.1em] text-ink/60">Demo</span>
                ) : null}
              </div>
              <div className="flex items-center justify-between gap-2 px-3.5 py-3">
                <label className="flex items-center gap-2 text-[11.5px] font-semibold text-ink/55">
                  <Toggle
                    checked={item.active}
                    onChange={() => void toggleActive(item)}
                    disabled={busyId === item.id}
                    label={`${item.active ? 'Ocultar' : 'Publicar'} ${item.title}`}
                  />
                  {item.active ? 'No site' : 'Oculta'}
                </label>
                <div className="flex items-center gap-0.5">
                  <button type="button" onClick={() => openEdit(item)} className="flex h-8 w-8 items-center justify-center rounded-lg text-ink/45 transition-colors hover:bg-bone hover:text-ink" aria-label={`Editar ${item.title}`}>
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button type="button" onClick={() => { setDeleteError(null); setDeleting(item); }} className="flex h-8 w-8 items-center justify-center rounded-lg text-ink/45 transition-colors hover:bg-red-50 hover:text-red-700" aria-label={`Excluir ${item.title}`}>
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
          Fotos verticais (proporção 4:5, por exemplo 1080×1350 px) se adaptam melhor ao layout da galeria. Itens marcados como <strong className="font-semibold text-ink/70">Demo</strong> são imagens de demonstração.
        </p>
      </SectionCard>

      <Modal
        open={formOpen}
        onClose={() => { if (!saving) setFormOpen(false); }}
        title={editing ? 'Editar imagem' : 'Adicionar imagem'}
        description="Envie uma foto do servidor ou informe uma URL pública."
        size="md"
        footer={
          <>
            <Button type="button" variant="ghost" onClick={() => setFormOpen(false)} disabled={saving}>Cancelar</Button>
            <Button type="button" onClick={() => void handleSave()} disabled={saving}>
              {saving ? 'Salvando…' : editing ? 'Salvar alterações' : 'Adicionar à galeria'}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Field label="Imagem" error={fieldErrors.imageUrl}>
            <ImageUploadField value={form.imageUrl} onChange={(url) => setForm({ ...form, imageUrl: url })} folder="gallery" aspect="square" />
          </Field>
          <div className="grid gap-4 sm:grid-cols-[1fr_120px]">
            <Field label="Título" htmlFor="gal-title" error={fieldErrors.title}>
              <input
                id="gal-title"
                value={form.title}
                onChange={(event) => setForm({ ...form, title: event.target.value })}
                className="field-input"
                placeholder="Ex.: Corte degradê navalhado"
                maxLength={90}
                aria-invalid={Boolean(fieldErrors.title)}
              />
            </Field>
            <Field label="Ordem" htmlFor="gal-order" error={fieldErrors.sortOrder} hint="Menor primeiro.">
              <input
                id="gal-order"
                type="number"
                value={form.sortOrder}
                onChange={(event) => setForm({ ...form, sortOrder: event.target.value })}
                className="field-input"
              />
            </Field>
          </div>
          <Field label="Legenda (opcional)" htmlFor="gal-caption" error={fieldErrors.caption}>
            <input
              id="gal-caption"
              value={form.caption}
              onChange={(event) => setForm({ ...form, caption: event.target.value })}
              className="field-input"
              placeholder="Ex.: Ambiente do salão ao final da tarde"
              maxLength={160}
            />
          </Field>
          <div className="flex items-center gap-3 rounded-xl border border-ink/[0.08] bg-bone/40 px-4 py-3">
            <Toggle checked={form.active} onChange={(next) => setForm({ ...form, active: next })} label="Publicar na galeria" />
            <div>
              <p className="text-[13px] font-semibold text-ink">{form.active ? 'Publicada no site' : 'Oculta no site'}</p>
              <p className="text-[11.5px] text-ink/50">{form.active ? 'Aparece na seção de galeria da página pública.' : 'Fica salva apenas no painel.'}</p>
            </div>
          </div>
          <FormError message={formError} />
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleting)}
        title="Remover imagem"
        description={
          <>
            Tem certeza que deseja remover <strong className="font-semibold text-ink">{deleting?.title}</strong> da galeria? Essa ação não pode ser desfeita.
          </>
        }
        confirmLabel="Remover imagem"
        loading={deleteLoading}
        error={deleteError}
        onConfirm={() => void handleDelete()}
        onClose={() => { if (!deleteLoading) { setDeleting(null); setDeleteError(null); } }}
      />
    </div>
  );
}
