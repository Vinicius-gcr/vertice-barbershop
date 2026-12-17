'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle, BadgePercent, Clock, Eye, EyeOff, ImageOff, Loader2, Pencil, Plus, Power, RefreshCw,
  Scissors, Trash2,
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
import { formatBRL, formatDuration } from '@/lib/format';
import type { BarberPermissions, BarberServiceItem } from '@/types/barber-management';
import { PermissionBanner, centsToReaisInput, reaisToCents } from './shared';

type CatalogItem = {
  id: string;
  name: string;
  slug: string;
  category: string;
  priceCents: number;
  durationMin: number;
  imageUrl: string | null;
};

type ServicesResponse = {
  services: BarberServiceItem[];
  permissions: BarberPermissions;
  catalog: CatalogItem[];
};

type ServiceForm = {
  name: string;
  description: string;
  category: string;
  price: string;
  duration: string;
  imageUrl: string;
  visible: boolean;
  active: boolean;
};

type ModalState = { mode: 'create' } | { mode: 'edit'; item: BarberServiceItem } | null;

function promoStatusLabel(item: BarberServiceItem): string | null {
  const { promo } = item;
  if (!promo.enabled || !promo.type || promo.value === null) return null;
  if (promo.activeNow) return null;
  const now = Date.now();
  if (promo.startsAt && new Date(promo.startsAt).getTime() > now) return 'Promoção agendada';
  if (promo.endsAt && new Date(promo.endsAt).getTime() <= now) return 'Promoção expirada';
  return 'Promoção inativa';
}

export function BarberServices() {
  const [services, setServices] = useState<BarberServiceItem[]>([]);
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [permissions, setPermissions] = useState<BarberPermissions | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [modal, setModal] = useState<ModalState>(null);
  const [form, setForm] = useState<ServiceForm>({
    name: '', description: '', category: 'Geral', price: '', duration: '30', imageUrl: '', visible: true, active: true,
  });
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const [deleteTarget, setDeleteTarget] = useState<BarberServiceItem | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const [addingId, setAddingId] = useState<string | null>(null);

  const load = useCallback(async (silent = false) => {
    if (silent) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<ServicesResponse>('/api/barber/services');
      setServices(res.services);
      setCatalog(res.catalog);
      setPermissions(res.permissions);
    } catch (err) {
      const message = err instanceof ApiClientError ? err.message : 'Não foi possível carregar seus serviços.';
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

  function openCreate() {
    setForm({ name: '', description: '', category: 'Geral', price: '', duration: '30', imageUrl: '', visible: true, active: true });
    setFormError(null);
    setFieldErrors({});
    setModal({ mode: 'create' });
  }

  function openEdit(item: BarberServiceItem) {
    setForm({
      name: item.name,
      description: item.description,
      category: item.category,
      price: centsToReaisInput(item.priceCents),
      duration: String(item.durationMin),
      imageUrl: item.imageUrl ?? '',
      visible: item.visible,
      active: item.active,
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
    const name = form.name.trim();
    const category = form.category.trim() || 'Geral';
    const priceCents = reaisToCents(form.price);
    const durationMin = Number(form.duration);
    const imageUrl = form.imageUrl.trim();
    if (name.length < 2) errors.name = 'Informe o nome do serviço.';
    if (!category) errors.category = 'Informe a categoria.';
    if (priceCents === null || priceCents < 0) errors.priceCents = 'Informe um preço válido (ex.: 40,00).';
    if (!Number.isInteger(durationMin) || durationMin < 10 || durationMin > 480) {
      errors.durationMin = 'A duração deve ser entre 10 e 480 minutos.';
    }
    if (imageUrl && !/^(\/|https?:\/\/)/i.test(imageUrl)) errors.imageUrl = 'Informe uma URL de imagem válida.';
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }
    setFieldErrors({});
    setSaving(true);
    try {
      if (modal.mode === 'create') {
        await apiFetch<{ service: BarberServiceItem }>('/api/barber/services', {
          method: 'POST',
          body: {
            name,
            description: form.description.trim(),
            category,
            priceCents: priceCents ?? 0,
            durationMin,
            imageUrl: imageUrl || null,
          },
        });
        toast.success('Serviço criado e disponível para agendamento.');
      } else {
        await apiFetch<{ service: BarberServiceItem }>(`/api/barber/services/${modal.item.serviceId}`, {
          method: 'PATCH',
          body: {
            name,
            description: form.description.trim(),
            category,
            priceCents: priceCents ?? 0,
            durationMin,
            imageUrl: imageUrl || null,
            visible: form.visible,
            active: form.active,
          },
        });
        toast.success('Serviço atualizado.');
      }
      setModal(null);
      await load(true);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setFormError(err.message);
        setFieldErrors(err.fieldErrors);
      } else {
        setFormError('Não foi possível salvar o serviço agora. Tente novamente.');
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
      await apiFetch(`/api/barber/services/${deleteTarget.serviceId}`, { method: 'DELETE' });
      toast.success('Serviço removido da sua lista.');
      setDeleteTarget(null);
      await load(true);
    } catch (err) {
      setDeleteError(err instanceof ApiClientError ? err.message : 'Não foi possível excluir o serviço agora.');
    } finally {
      setDeleting(false);
    }
  }

  async function handleAddExisting(item: CatalogItem) {
    if (addingId) return;
    setAddingId(item.id);
    try {
      await apiFetch('/api/barber/services/add-existing', { method: 'POST', body: { serviceId: item.id } });
      toast.success(`"${item.name}" adicionado aos seus serviços.`);
      await load(true);
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : 'Não foi possível adicionar o serviço.');
    } finally {
      setAddingId(null);
    }
  }

  if (loading && !permissions) {
    return <div className="admin-surface"><LoadingBlock label="Carregando seus serviços…" /></div>;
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

  const canEdit = permissions.editServices;
  const canPrice = permissions.editPrices;
  const canUpload = permissions.addPhotos || permissions.editPublicProfile || permissions.manageGallery;
  const creating = modal?.mode === 'create';
  const editItem = modal?.mode === 'edit' ? modal.item : null;
  const priceLocked = !canPrice;
  const fieldsLocked = !canEdit;
  const visibleInList = services.filter((s) => s.active && s.visible && s.catalogActive).length;

  return (
    <>
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <p className="kicker text-copper-deep">Meus serviços</p>
          <h1 className="mt-2 text-[28px] font-semibold leading-[1.05] tracking-[-0.045em] text-ink sm:text-[34px]">Serviços que você oferece</h1>
          <p className="mt-2 max-w-xl text-[13.5px] leading-relaxed text-ink/55">
            Cadastre e edite seus serviços, preços, duração e fotos. O que estiver ativo e visível aparece no seu perfil público e na agenda de reservas.
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2 self-start sm:self-auto">
          <Button variant="outline-dark" size="sm" onClick={() => void load(true)} disabled={refreshing}>
            {refreshing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
            Atualizar
          </Button>
          <Button variant="copper" size="sm" onClick={openCreate} disabled={!canEdit}>
            <Plus className="h-3.5 w-3.5" /> Novo serviço
          </Button>
        </div>
      </div>

      <div className="space-y-5">
        {!canEdit ? (
          <PermissionBanner message="O administrador desativou a edição de serviços no seu acesso. Você pode consultar sua lista, mas não alterar nem cadastrar serviços." />
        ) : !canPrice ? (
          <PermissionBanner message="Você pode editar os dados dos serviços, mas a alteração de preços está bloqueada pelo administrador." />
        ) : null}

        <div className="flex flex-wrap items-center gap-2 text-[12px] text-ink/50">
          <span className="rounded-full bg-ink/[0.05] px-2.5 py-1 font-semibold text-ink/60">{services.length} serviço{services.length === 1 ? '' : 's'} na sua lista</span>
          <span className="rounded-full bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-700">{visibleInList} visível{visibleInList === 1 ? '' : 'eis'} no perfil público</span>
        </div>

        {services.length === 0 ? (
          <div className="admin-surface">
            <EmptyState
              icon={Scissors}
              title="Nenhum serviço cadastrado"
              description="Cadastre um novo serviço ou adicione um item do catálogo da barbearia para começar a receber agendamentos."
              action={canEdit ? <Button variant="copper" size="sm" onClick={openCreate}><Plus className="h-3.5 w-3.5" /> Novo serviço</Button> : undefined}
            />
          </div>
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {services.map((item) => {
              const promoLabel = promoStatusLabel(item);
              const listed = item.active && item.visible && item.catalogActive;
              return (
                <article key={item.serviceId} className="admin-surface flex flex-col gap-4 p-4 sm:flex-row">
                  <div className="relative h-28 w-full shrink-0 overflow-hidden rounded-xl border border-ink/[0.06] bg-bone/60 sm:h-28 sm:w-28">
                    {item.imageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={item.imageUrl} alt={item.name} className="h-full w-full object-cover" />
                    ) : (
                      <span className="flex h-full w-full items-center justify-center text-ink/25"><ImageOff className="h-6 w-6" strokeWidth={1.6} /></span>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-copper-deep">{item.category}</p>
                        <h3 className="mt-0.5 text-[15px] font-semibold tracking-[-0.02em] text-ink">{item.name}</h3>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {listed ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10.5px] font-bold text-emerald-800"><Eye className="h-3 w-3" /> No perfil público</span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full border border-ink/12 bg-white px-2 py-0.5 text-[10.5px] font-bold text-ink/50"><EyeOff className="h-3 w-3" /> Fora do perfil</span>
                        )}
                        {!item.active ? (
                          <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10.5px] font-bold text-amber-800"><Power className="h-3 w-3" /> Desativado</span>
                        ) : null}
                      </div>
                    </div>

                    {item.description ? (
                      <p className="mt-1.5 line-clamp-2 text-[12.5px] leading-relaxed text-ink/55">{item.description}</p>
                    ) : null}

                    <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[13px]">
                      {item.promo.activeNow && item.effectivePriceCents < item.priceCents ? (
                        <>
                          <span className="text-[12px] text-ink/40 line-through">{formatBRL(item.priceCents)}</span>
                          <span className="text-[15px] font-bold text-ink">{formatBRL(item.effectivePriceCents)}</span>
                          <span className="inline-flex items-center gap-0.5 rounded-full bg-copper/15 px-2 py-0.5 text-[10.5px] font-bold text-copper-deep">
                            <BadgePercent className="h-3 w-3" /> {item.discountPercent}% OFF
                          </span>
                        </>
                      ) : (
                        <span className="text-[15px] font-bold text-ink">{formatBRL(item.priceCents)}</span>
                      )}
                      <span className="inline-flex items-center gap-1 text-[12px] font-medium text-ink/50">
                        <Clock className="h-3.5 w-3.5" /> {formatDuration(item.durationMin)}
                      </span>
                    </div>

                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      {item.createdByBarber ? (
                        <span className="rounded-full bg-copper/10 px-2 py-0.5 text-[10.5px] font-bold text-copper-deep">Criado por você</span>
                      ) : null}
                      {promoLabel ? (
                        <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10.5px] font-bold text-amber-800">{promoLabel}</span>
                      ) : null}
                      {item.upcomingCount > 0 ? (
                        <span className="rounded-full bg-ink/[0.05] px-2 py-0.5 text-[10.5px] font-semibold text-ink/55">
                          {item.upcomingCount} agendamento{item.upcomingCount === 1 ? '' : 's'} futuro{item.upcomingCount === 1 ? '' : 's'}
                        </span>
                      ) : null}
                    </div>

                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openEdit(item)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-full border border-ink/15 bg-white px-3 text-[11.5px] font-semibold text-ink transition-colors hover:border-ink/40"
                      >
                        <Pencil className="h-3.5 w-3.5" /> Editar
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDeleteError(null);
                          if (item.canDelete) setDeleteTarget(item);
                          else toast.error('Este serviço possui agendamentos futuros ativos. Cancele ou conclua os agendamentos antes de excluí-lo.');
                        }}
                        disabled={!canEdit}
                        title={item.canDelete ? 'Excluir serviço' : 'Possui agendamentos futuros ativos'}
                        className="inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[11.5px] font-semibold text-red-700 transition-colors hover:bg-red-50 disabled:pointer-events-none disabled:opacity-35"
                      >
                        <Trash2 className="h-3.5 w-3.5" /> Excluir
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        <SectionCard
          title="Adicionar do catálogo"
          description="Serviços já cadastrados pela barbearia que ainda não fazem parte da sua lista. Ao adicionar, você poderá personalizar preço, descrição, duração e visibilidade."
          actions={<span className="rounded-full bg-ink/[0.05] px-2.5 py-1 text-[11.5px] font-bold text-ink/60">{catalog.length} disponíve{catalog.length === 1 ? 'l' : 'is'}</span>}
          bodyClassName="p-0"
        >
          {catalog.length === 0 ? (
            <EmptyState compact icon={Scissors} title="Todos os serviços do catálogo já estão na sua lista" />
          ) : (
            <ul className="divide-y divide-ink/[0.06]">
              {catalog.map((item) => (
                <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="h-11 w-11 shrink-0 overflow-hidden rounded-lg border border-ink/[0.06] bg-bone/60">
                      {item.imageUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={item.imageUrl} alt={item.name} className="h-full w-full object-cover" />
                      ) : (
                        <span className="flex h-full w-full items-center justify-center text-ink/25"><Scissors className="h-4 w-4" /></span>
                      )}
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-[13.5px] font-semibold text-ink">{item.name}</p>
                      <p className="text-[11.5px] text-ink/50">
                        {item.category} · {formatBRL(item.priceCents)} · {formatDuration(item.durationMin)}
                      </p>
                    </div>
                  </div>
                  <Button
                    variant="outline-dark"
                    size="sm"
                    onClick={() => void handleAddExisting(item)}
                    disabled={!canEdit || addingId !== null}
                  >
                    {addingId === item.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
                    Adicionar
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>
      </div>

      <Modal
        open={Boolean(modal)}
        onClose={() => { if (!saving) setModal(null); }}
        title={modal?.mode === 'edit' ? 'Editar serviço' : 'Novo serviço'}
        description={modal?.mode === 'edit' ? 'As alterações valem para novos agendamentos; agendamentos já confirmados mantêm o valor contratado.' : 'O serviço é criado já vinculado ao seu perfil e pode ser exibido no site público.'}
        size="lg"
        footer={(
          <>
            <Button variant="outline-dark" size="sm" onClick={() => setModal(null)} disabled={saving}>Cancelar</Button>
            <Button type="submit" form="barber-service-form" variant="dark" size="sm" disabled={saving || fieldsLocked}>
              {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              {saving ? 'Salvando…' : modal?.mode === 'edit' ? 'Salvar alterações' : 'Criar serviço'}
            </Button>
          </>
        )}
      >
        <form id="barber-service-form" onSubmit={handleSubmit} noValidate className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Nome do serviço" htmlFor="svc-name" error={fieldErrors.name}>
              <input
                id="svc-name"
                type="text"
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                maxLength={90}
                disabled={fieldsLocked}
                className="field-input"
                aria-invalid={Boolean(fieldErrors.name)}
              />
            </Field>
            <Field label="Categoria" htmlFor="svc-category" error={fieldErrors.category} hint="Ex.: Corte, Barba, Coloração, Combos.">
              <input
                id="svc-category"
                type="text"
                value={form.category}
                onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}
                maxLength={60}
                disabled={fieldsLocked}
                className="field-input"
                aria-invalid={Boolean(fieldErrors.category)}
              />
            </Field>
          </div>

          <Field label="Descrição" htmlFor="svc-description" error={fieldErrors.description}>
            <textarea
              id="svc-description"
              value={form.description}
              onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
              maxLength={800}
              rows={3}
              disabled={fieldsLocked}
              placeholder="Como o atendimento é feito, o que está incluso etc."
              className="field-input resize-none"
              aria-invalid={Boolean(fieldErrors.description)}
            />
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Preço (R$)"
              htmlFor="svc-price"
              error={fieldErrors.priceCents}
              hint={priceLocked
                ? (creating ? 'Sem permissão para alterar preços: o serviço será criado com R$ 0,00 e o administrador definirá o valor.' : 'A alteração de preços está bloqueada pelo administrador.')
                : 'Use vírgula para os centavos. Ex.: 40,00.'}
            >
              <input
                id="svc-price"
                type="text"
                inputMode="decimal"
                value={form.price}
                onChange={(e) => setForm((f) => ({ ...f, price: e.target.value }))}
                disabled={priceLocked || fieldsLocked}
                placeholder="0,00"
                className="field-input disabled:opacity-60"
                aria-invalid={Boolean(fieldErrors.priceCents)}
              />
            </Field>
            <Field label="Duração (minutos)" htmlFor="svc-duration" error={fieldErrors.durationMin}>
              <input
                id="svc-duration"
                type="number"
                inputMode="numeric"
                min={10}
                max={480}
                step={5}
                value={form.duration}
                onChange={(e) => setForm((f) => ({ ...f, duration: e.target.value }))}
                disabled={fieldsLocked}
                className="field-input"
                aria-invalid={Boolean(fieldErrors.durationMin)}
              />
            </Field>
          </div>

          <Field label="Fotografia do serviço" error={fieldErrors.imageUrl} hint={canUpload ? undefined : 'Você não tem permissão para enviar fotografias. Peça ao administrador a liberação de "Adicionar fotografias".'}>
            <ImageUploadField
              value={form.imageUrl}
              onChange={(url) => setForm((f) => ({ ...f, imageUrl: url }))}
              folder="barbers"
              aspect="video"
              disabled={fieldsLocked || !canUpload}
            />
          </Field>

          {editItem ? (
            <div className="grid gap-3 rounded-2xl border border-ink/[0.08] bg-bone/40 p-4 sm:grid-cols-2">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-[12.5px] font-semibold text-ink">Exibir no perfil público</p>
                  <p className="mt-0.5 text-[11.5px] leading-relaxed text-ink/50">Quando desligado, o serviço não aparece no site nem na reserva.</p>
                </div>
                <Toggle
                  checked={form.visible}
                  onChange={(next) => setForm((f) => ({ ...f, visible: next }))}
                  disabled={fieldsLocked}
                  label="Exibir no perfil público"
                />
              </div>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-[12.5px] font-semibold text-ink">Serviço ativo</p>
                  <p className="mt-0.5 text-[11.5px] leading-relaxed text-ink/50">Desative temporariamente para pausar novos agendamentos sem excluir.</p>
                </div>
                <Toggle
                  checked={form.active}
                  onChange={(next) => setForm((f) => ({ ...f, active: next }))}
                  disabled={fieldsLocked}
                  label="Serviço ativo"
                />
              </div>
            </div>
          ) : null}

          <FormError message={formError} />
          <p className="text-[11.5px] leading-relaxed text-ink/45">
            Preços e promoções alterados aqui não modificam agendamentos já confirmados: cada reserva mantém o valor contratado no momento da confirmação.
          </p>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Excluir este serviço?"
        description={deleteTarget ? (
          <>O serviço <strong className="font-semibold text-ink">{deleteTarget.name}</strong> será removido da sua lista. Serviços criados por você e sem histórico de agendamentos são apagados do catálogo; os demais apenas deixam de ser oferecidos.</>
        ) : ''}
        confirmLabel={deleting ? 'Excluindo…' : 'Sim, excluir'}
        cancelLabel="Manter serviço"
        loading={deleting}
        error={deleteError}
        onConfirm={handleDelete}
        onClose={() => { setDeleteTarget(null); setDeleteError(null); }}
      />
    </>
  );
}
