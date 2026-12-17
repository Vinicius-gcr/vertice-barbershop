'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle, Eye, EyeOff, Images, Loader2, Pencil, Plus, RefreshCw, Sparkles, Star, Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Modal } from '@/components/ui/Modal';
import {
  EmptyState, Field, FormError, LoadingBlock, SectionCard, Toggle,
} from '@/components/admin/AdminUI';
import { ImageUploadField } from '@/components/admin/ImageUploadField';
import { ApiClientError, apiFetch } from '@/lib/client-api';
import { cn } from '@/lib/utils';
import type { BarberGalleryItem, BarberPermissions } from '@/types/barber-management';
import { PermissionBanner } from './shared';

type GalleryResponse = {
  items: BarberGalleryItem[];
  limit: number;
  permissions: BarberPermissions;
  profilePhotoUrl: string | null;
};

type GalleryForm = {
  imageUrl: string;
  description: string;
  category: string;
  featured: boolean;
  visible: boolean;
};

type ModalState = { mode: 'create' } | { mode: 'edit'; item: BarberGalleryItem } | null;

const EMPTY_FORM: GalleryForm = { imageUrl: '', description: '', category: 'Geral', featured: false, visible: true };

export function BarberGallery() {
  const [items, setItems] = useState<BarberGalleryItem[]>([]);
  const [limit, setLimit] = useState(24);
  const [permissions, setPermissions] = useState<BarberPermissions | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [categoryFilter, setCategoryFilter] = useState('Todas');

  const [modal, setModal] = useState<ModalState>(null);
  const [form, setForm] = useState<GalleryForm>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const [deleteTarget, setDeleteTarget] = useState<BarberGalleryItem | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [profileBusyId, setProfileBusyId] = useState<string | null>(null);

  const load = useCallback(async (silent = false) => {
    if (silent) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<GalleryResponse>('/api/barber/gallery');
      setItems(res.items);
      setLimit(res.limit);
      setPermissions(res.permissions);
    } catch (err) {
      const message = err instanceof ApiClientError ? err.message : 'Não foi possível carregar sua galeria.';
      if (silent) toast.error(message);
      else setError(message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const item of items) if (item.category) set.add(item.category);
    return ['Todas', ...Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR'))];
  }, [items]);

  const visibleItems = useMemo(
    () => (categoryFilter === 'Todas' ? items : items.filter((i) => i.category === categoryFilter)),
    [items, categoryFilter],
  );

  function openCreate() {
    setForm(EMPTY_FORM);
    setFormError(null);
    setFieldErrors({});
    setModal({ mode: 'create' });
  }

  function openEdit(item: BarberGalleryItem) {
    setForm({
      imageUrl: item.imageUrl,
      description: item.description,
      category: item.category,
      featured: item.featured,
      visible: item.visible,
    });
    setFormError(null);
    setFieldErrors({});
    setModal({ mode: 'edit', item });
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!modal || saving) return;
    setFormError(null);
    const errors: Record<string, string> = {};
    const imageUrl = form.imageUrl.trim();
    const category = form.category.trim() || 'Geral';
    if (!imageUrl) errors.imageUrl = 'Envie uma imagem ou informe uma URL válida.';
    else if (!/^(\/|https?:\/\/)/i.test(imageUrl)) errors.imageUrl = 'Informe uma URL de imagem válida.';
    if (!category) errors.category = 'Informe a categoria.';
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }
    setFieldErrors({});
    setSaving(true);
    try {
      if (modal.mode === 'create') {
        await apiFetch<{ item: BarberGalleryItem }>('/api/barber/gallery', {
          method: 'POST',
          body: {
            imageUrl,
            description: form.description.trim(),
            category,
            featured: form.featured,
            visible: form.visible,
          },
        });
        toast.success('Foto adicionada à galeria.');
      } else {
        const body: Record<string, unknown> = {
          description: form.description.trim(),
          category,
          featured: form.featured,
          visible: form.visible,
        };
        if (imageUrl !== modal.item.imageUrl) body.imageUrl = imageUrl;
        await apiFetch<{ item: BarberGalleryItem }>(`/api/barber/gallery/${modal.item.id}`, {
          method: 'PATCH',
          body,
        });
        toast.success('Foto atualizada.');
      }
      setModal(null);
      await load(true);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setFormError(err.message);
        setFieldErrors(err.fieldErrors);
      } else {
        setFormError('Não foi possível salvar a foto agora. Tente novamente.');
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await apiFetch(`/api/barber/gallery/${deleteTarget.id}`, { method: 'DELETE' });
      toast.success('Foto excluída da galeria.');
      setDeleteTarget(null);
      await load(true);
    } catch (err) {
      setDeleteError(err instanceof ApiClientError ? err.message : 'Não foi possível excluir a foto agora.');
    } finally {
      setDeleting(false);
    }
  }

  async function handleSetProfile(item: BarberGalleryItem) {
    if (profileBusyId) return;
    setProfileBusyId(item.id);
    try {
      await apiFetch(`/api/barber/gallery/${item.id}`, { method: 'PATCH', body: { isProfilePhoto: true } });
      toast.success('Foto definida como principal do seu perfil.');
      await load(true);
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Não foi possível definir a foto principal.');
    } finally {
      setProfileBusyId(null);
    }
  }

  if (loading && !permissions) {
    return <div className="admin-surface"><LoadingBlock label="Carregando sua galeria…" /></div>;
  }
  if (error && !permissions) {
    return (
      <div className="admin-surface flex flex-col items-center gap-3 px-6 py-16 text-center">
        <AlertCircle className="h-6 w-6 text-red-600" />
        <p className="text-[13.5px] font-medium text-ink/70">{error}</p>
        <Button variant="outline-dark" size="sm" onClick={() => void load()}>Tentar novamente</Button>
      </div>
    );
  }
  if (!permissions) return null;

  const canAdd = permissions.addPhotos;
  const canManage = permissions.manageGallery;
  const canUpload = permissions.addPhotos || permissions.editPublicProfile || permissions.manageGallery;
  const atLimit = items.length >= limit;
  const featuredCount = items.filter((i) => i.featured).length;
  const hiddenCount = items.filter((i) => !i.visible).length;

  return (
    <>
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <p className="kicker text-copper-deep">Minha galeria</p>
          <h1 className="mt-2 text-[28px] font-semibold leading-[1.05] tracking-[-0.045em] text-ink sm:text-[34px]">Fotos do meu trabalho</h1>
          <p className="mt-2 max-w-xl text-[13.5px] leading-relaxed text-ink/55">
            Adicione cortes, organize por categoria, destaque seus melhores trabalhos e escolha a foto principal do seu perfil. As fotos visíveis aparecem na galeria pública.
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2 self-start sm:self-auto">
          <Button variant="outline-dark" size="sm" onClick={() => void load(true)} disabled={refreshing}>
            {refreshing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
            Atualizar
          </Button>
          <Button variant="copper" size="sm" onClick={openCreate} disabled={!canAdd || atLimit}>
            <Plus className="h-3.5 w-3.5" /> Adicionar foto
          </Button>
        </div>
      </div>

      <div className="space-y-5">
        {!canAdd ? (
          <PermissionBanner message="O envio de novas fotografias está bloqueado pelo administrador no seu acesso." />
        ) : null}
        {!canManage ? (
          <PermissionBanner message="Você pode consultar a galeria, mas editar, destacar, definir a foto principal ou excluir está bloqueado pelo administrador." />
        ) : null}

        <div className="flex flex-wrap items-center gap-2 text-[12px]">
          <span className={cn('rounded-full px-2.5 py-1 font-semibold', atLimit ? 'bg-amber-50 text-amber-800' : 'bg-ink/[0.05] text-ink/60')}>
            {items.length} de {limit} fotos
          </span>
          {featuredCount > 0 ? <span className="rounded-full bg-copper/10 px-2.5 py-1 font-semibold text-copper-deep">{featuredCount} em destaque</span> : null}
          {hiddenCount > 0 ? <span className="rounded-full bg-ink/[0.05] px-2.5 py-1 font-semibold text-ink/50">{hiddenCount} oculta{hiddenCount === 1 ? '' : 's'}</span> : null}
          {atLimit ? <span className="text-[11.5px] font-medium text-amber-800">Limite de {limit} fotos atingido. Exclua uma foto para adicionar outra.</span> : null}
        </div>

        {items.length === 0 ? (
          <div className="admin-surface">
            <EmptyState
              icon={Images}
              title="Sua galeria está vazia"
              description="Envie fotos dos seus cortes e trabalhos para mostrar seu estilo aos clientes no seu perfil público."
              action={canAdd ? <Button variant="copper" size="sm" onClick={openCreate}><Plus className="h-3.5 w-3.5" /> Adicionar primeira foto</Button> : undefined}
            />
          </div>
        ) : (
          <SectionCard
            title="Fotos enviadas"
            description="A foto marcada como principal também é usada como foto do seu perfil."
            actions={categories.length > 2 ? (
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                aria-label="Filtrar por categoria"
                className="field-input h-9! w-auto text-[12.5px]"
              >
                {categories.map((cat) => <option key={cat} value={cat}>{cat}</option>)}
              </select>
            ) : undefined}
            bodyClassName="p-5"
          >
            {visibleItems.length === 0 ? (
              <EmptyState compact icon={Images} title="Nenhuma foto nesta categoria" description="Escolha outra categoria ou adicione uma nova foto." />
            ) : (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {visibleItems.map((item) => (
                  <article key={item.id} className={cn('overflow-hidden rounded-2xl border border-ink/[0.08] bg-white', !item.visible && 'opacity-80')}>
                    <div className="relative aspect-square w-full overflow-hidden bg-bone/60">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={item.imageUrl} alt={item.description || 'Foto da galeria'} className="h-full w-full object-cover" loading="lazy" />
                      <div className="absolute left-2.5 top-2.5 flex flex-wrap gap-1.5">
                        {item.isProfilePhoto ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-ink/85 px-2 py-0.5 text-[10px] font-bold text-paper"><Star className="h-3 w-3 fill-copper text-copper" /> Foto principal</span>
                        ) : null}
                        {item.featured ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-copper px-2 py-0.5 text-[10px] font-bold text-ink"><Sparkles className="h-3 w-3" /> Destaque</span>
                        ) : null}
                        {!item.visible ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-bold text-ink/65"><EyeOff className="h-3 w-3" /> Oculta</span>
                        ) : null}
                      </div>
                      <span className="absolute bottom-2.5 left-2.5 rounded-full bg-white/90 px-2 py-0.5 text-[10.5px] font-bold uppercase tracking-[0.08em] text-ink/70">{item.category}</span>
                    </div>
                    <div className="p-3.5">
                      <p className="line-clamp-2 min-h-[2.5em] text-[12.5px] leading-relaxed text-ink/65">
                        {item.description || <span className="text-ink/35">Sem descrição</span>}
                      </p>
                      <div className="mt-3 flex flex-wrap items-center gap-1.5">
                        {!item.isProfilePhoto ? (
                          <button
                            type="button"
                            onClick={() => void handleSetProfile(item)}
                            disabled={!canManage || profileBusyId !== null}
                            className="inline-flex h-8 items-center gap-1.5 rounded-full border border-ink/15 bg-white px-3 text-[11.5px] font-semibold text-ink transition-colors hover:border-ink/40 disabled:pointer-events-none disabled:opacity-40"
                          >
                            {profileBusyId === item.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Star className="h-3.5 w-3.5" />}
                            Foto principal
                          </button>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => openEdit(item)}
                          disabled={!canManage}
                          className="inline-flex h-8 items-center gap-1.5 rounded-full border border-ink/15 bg-white px-3 text-[11.5px] font-semibold text-ink transition-colors hover:border-ink/40 disabled:pointer-events-none disabled:opacity-40"
                        >
                          <Pencil className="h-3.5 w-3.5" /> Editar
                        </button>
                        <button
                          type="button"
                          onClick={() => { setDeleteError(null); setDeleteTarget(item); }}
                          disabled={!canManage}
                          className="inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[11.5px] font-semibold text-red-700 transition-colors hover:bg-red-50 disabled:pointer-events-none disabled:opacity-40"
                        >
                          <Trash2 className="h-3.5 w-3.5" /> Excluir
                        </button>
                      </div>
                      {item.isProfilePhoto && item.visible ? (
                        <p className="mt-2 inline-flex items-center gap-1 text-[11px] font-medium text-ink/45"><Eye className="h-3 w-3" /> Exibida como foto do perfil</p>
                      ) : null}
                    </div>
                  </article>
                ))}
              </div>
            )}
          </SectionCard>
        )}
      </div>

      <Modal
        open={Boolean(modal)}
        onClose={() => { if (!saving) setModal(null); }}
        title={modal?.mode === 'edit' ? 'Editar foto' : 'Adicionar foto'}
        description="JPG, PNG ou WebP até 5 MB. A imagem é otimizada automaticamente antes do envio."
        size="lg"
        footer={(
          <>
            <Button variant="outline-dark" size="sm" onClick={() => setModal(null)} disabled={saving}>Cancelar</Button>
            <Button type="submit" form="barber-gallery-form" variant="dark" size="sm" disabled={saving}>
              {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              {saving ? 'Salvando…' : modal?.mode === 'edit' ? 'Salvar alterações' : 'Adicionar à galeria'}
            </Button>
          </>
        )}
      >
        <form id="barber-gallery-form" onSubmit={handleSubmit} noValidate className="space-y-4">
          <Field
            label="Imagem"
            error={fieldErrors.imageUrl}
            hint={canUpload ? undefined : 'Você não tem permissão para enviar arquivos. Peça ao administrador a liberação de "Adicionar fotografias".'}
          >
            <ImageUploadField
              value={form.imageUrl}
              onChange={(url) => setForm((f) => ({ ...f, imageUrl: url }))}
              folder="barbers"
              aspect="square"
              disabled={!canUpload && modal?.mode === 'create'}
              hint="JPG, PNG ou WebP até 5 MB. Redimensionamos para até 1600 px para carregar mais rápido."
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Categoria" htmlFor="gal-category" error={fieldErrors.category} hint="Ex.: Degradê, Barba, Coloração, Antes e depois.">
              <input
                id="gal-category"
                type="text"
                value={form.category}
                onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}
                maxLength={60}
                className="field-input"
                aria-invalid={Boolean(fieldErrors.category)}
              />
            </Field>
            <Field label="Descrição (opcional)" htmlFor="gal-description" error={fieldErrors.description}>
              <input
                id="gal-description"
                type="text"
                value={form.description}
                onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                maxLength={300}
                placeholder="Ex.: Degradê baixo com risca"
                className="field-input"
                aria-invalid={Boolean(fieldErrors.description)}
              />
            </Field>
          </div>
          <div className="grid gap-3 rounded-2xl border border-ink/[0.08] bg-bone/40 p-4 sm:grid-cols-2">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[12.5px] font-semibold text-ink">Foto em destaque</p>
                <p className="mt-0.5 text-[11.5px] leading-relaxed text-ink/50">Aparece primeiro no seu perfil público.</p>
              </div>
              <Toggle
                checked={form.featured}
                onChange={(next) => setForm((f) => ({ ...f, featured: next }))}
                disabled={modal?.mode === 'edit' && !canManage}
                label="Foto em destaque"
              />
            </div>
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[12.5px] font-semibold text-ink">Visível no site</p>
                <p className="mt-0.5 text-[11.5px] leading-relaxed text-ink/50">Quando desligado, só você e o administrador veem a foto.</p>
              </div>
              <Toggle
                checked={form.visible}
                onChange={(next) => setForm((f) => ({ ...f, visible: next }))}
                disabled={modal?.mode === 'edit' && !canManage}
                label="Visível no site"
              />
            </div>
          </div>
          <FormError message={formError} />
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Excluir esta foto?"
        description={deleteTarget ? (
          <>A foto <strong className="font-semibold text-ink">{deleteTarget.description || deleteTarget.category}</strong> será removida definitivamente da sua galeria{deleteTarget.isProfilePhoto ? ' e deixará de ser a foto do seu perfil' : ''}.</>
        ) : ''}
        confirmLabel={deleting ? 'Excluindo…' : 'Sim, excluir'}
        cancelLabel="Manter foto"
        loading={deleting}
        error={deleteError}
        onConfirm={handleDelete}
        onClose={() => { setDeleteTarget(null); setDeleteError(null); }}
      />
    </>
  );
}
