'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  ArrowRight, CalendarOff, Clock, History, KeyRound, Pencil, Plus, Scissors, ShieldCheck, Trash2, UserCheck, Users, Wallet, X,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import {
  AdminPageHeader, EmptyState, Field, FormError, SectionCard, TableSkeleton, Toggle,
} from '@/components/admin/AdminUI';
import { ImageUploadField } from '@/components/admin/ImageUploadField';
import { BarberBlocksModal } from '@/components/admin/BarberBlocksModal';
import { historyValueLabel } from '@/components/barber/shared';
import { ApiClientError, apiFetch } from '@/lib/client-api';
import { WEEKDAYS, WEEKDAYS_SHORT, formatBRL, formatDateTime, formatPhoneInput } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { AdminBarber } from '@/types/admin';
import type { BarberChangeHistoryItem, BarberPermissions } from '@/types/barber-management';

const PERMISSION_META: Array<{ key: keyof BarberPermissions; label: string; description: string }> = [
  { key: 'editServices', label: 'Editar serviços', description: 'Criar serviços, adicionar do catálogo e alterar nome, descrição, duração, categoria e foto.' },
  { key: 'editPrices', label: 'Alterar preços', description: 'Mudar o preço original dos serviços que oferece.' },
  { key: 'createDiscounts', label: 'Criar descontos', description: 'Criar, editar e desativar promoções e preços promocionais.' },
  { key: 'addPhotos', label: 'Adicionar fotografias', description: 'Enviar novas fotos para a galeria do profissional e trocar a foto do perfil.' },
  { key: 'editPublicProfile', label: 'Editar perfil público', description: 'Alterar foto, bio, experiência, especialidades e redes sociais (o nome depende do bloqueio).' },
  { key: 'manageGallery', label: 'Gerenciar galeria', description: 'Editar, destacar, ocultar, definir foto principal e excluir fotos da própria galeria.' },
  { key: 'manageAvailability', label: 'Gerenciar disponibilidade', description: 'Solicitar folgas, bloqueios de horário e alterações de jornada.' },
];

const HISTORY_CATEGORY_LABEL: Record<string, string> = {
  service: 'Serviço', price: 'Preço', discount: 'Desconto', gallery: 'Galeria',
  profile: 'Perfil', availability: 'Disponibilidade', schedule: 'Jornada', permissions: 'Permissão',
};

const HISTORY_CATEGORY_STYLE: Record<string, string> = {
  service: 'border-sky-200 bg-sky-50 text-sky-800',
  price: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  discount: 'border-copper/30 bg-copper/10 text-copper-deep',
  gallery: 'border-violet-200 bg-violet-50 text-violet-800',
  profile: 'border-ink/15 bg-ink/[0.05] text-ink/70',
  availability: 'border-amber-200 bg-amber-50 text-amber-800',
  schedule: 'border-amber-200 bg-amber-50 text-amber-800',
  permissions: 'border-red-200 bg-red-50 text-red-700',
};

type ScheduleDayForm = {
  weekday: number;
  isDayOff: boolean;
  startTime: string;
  endTime: string;
  breakStart: string;
  breakEnd: string;
};

type BarberFormState = {
  name: string;
  bio: string;
  experience: string;
  photoUrl: string;
  specialties: string;
  instagram: string;
  facebook: string;
  tiktok: string;
  website: string;
  nameLocked: boolean;
  active: boolean;
  sortOrder: string;
  serviceIds: string[];
  email: string;
  phone: string;
  password: string;
  schedule: ScheduleDayForm[];
};

function defaultSchedule(): ScheduleDayForm[] {
  return Array.from({ length: 7 }, (_, weekday) => {
    if (weekday === 0) return { weekday, isDayOff: true, startTime: '09:00', endTime: '19:00', breakStart: '', breakEnd: '' };
    if (weekday === 6) return { weekday, isDayOff: false, startTime: '09:00', endTime: '16:00', breakStart: '', breakEnd: '' };
    return { weekday, isDayOff: false, startTime: '09:00', endTime: '19:00', breakStart: '12:00', breakEnd: '13:00' };
  });
}

function emptyForm(): BarberFormState {
  return {
    name: '', bio: '', experience: '', photoUrl: '', specialties: '', instagram: '', facebook: '', tiktok: '', website: '', nameLocked: false, active: true, sortOrder: '0',
    serviceIds: [], email: '', phone: '', password: '', schedule: defaultSchedule(),
  };
}

function scheduleSummary(barber: AdminBarber) {
  const working = barber.schedule.filter((day) => !day.isDayOff);
  if (working.length === 0) return 'Sem dias de atendimento definidos';
  return `${working.map((day) => WEEKDAYS_SHORT[day.weekday]).join(', ')} · ${working.length}x por semana`;
}

export function BarbersManager({ timezone }: { timezone: string }) {
  const [items, setItems] = useState<AdminBarber[] | null>(null);
  const [services, setServices] = useState<Array<{ id: string; name: string; active: boolean }>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<AdminBarber | null>(null);
  const [form, setForm] = useState<BarberFormState>(emptyForm);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [blocksFor, setBlocksFor] = useState<AdminBarber | null>(null);
  const [blocksOpen, setBlocksOpen] = useState(false);

  const [permFor, setPermFor] = useState<AdminBarber | null>(null);
  const [permForm, setPermForm] = useState<BarberPermissions | null>(null);
  const [permSaving, setPermSaving] = useState(false);
  const [permError, setPermError] = useState<string | null>(null);

  const [historyFor, setHistoryFor] = useState<AdminBarber | null>(null);
  const [historyItems, setHistoryItems] = useState<BarberChangeHistoryItem[] | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [historyCategory, setHistoryCategory] = useState('all');

  const [deleting, setDeleting] = useState<AdminBarber | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [barbersRes, servicesRes] = await Promise.all([
        apiFetch<{ items: AdminBarber[] }>('/api/admin/barbers'),
        apiFetch<{ items: Array<{ id: string; name: string; active: boolean }> }>('/api/admin/services'),
      ]);
      setItems(barbersRes.items);
      setServices(servicesRes.items.map((s) => ({ id: s.id, name: s.name, active: s.active })));
      setBlocksFor((current) => (current ? barbersRes.items.find((b) => b.id === current.id) ?? current : current));
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Não foi possível carregar os profissionais.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function openCreate() {
    setEditing(null);
    setForm(emptyForm());
    setFieldErrors({});
    setFormError(null);
    setFormOpen(true);
  }

  function openEdit(barber: AdminBarber) {
    setEditing(barber);
    setForm({
      name: barber.name,
      bio: barber.bio ?? '',
      experience: barber.experience ?? '',
      photoUrl: barber.photoUrl ?? '',
      specialties: (barber.specialties ?? []).join(', '),
      instagram: barber.instagram ?? '',
      facebook: barber.facebook ?? '',
      tiktok: barber.tiktok ?? '',
      website: barber.website ?? '',
      nameLocked: Boolean(barber.nameLocked),
      active: barber.active,
      sortOrder: String(barber.sortOrder),
      serviceIds: barber.serviceIds ?? [],
      email: barber.email ?? '',
      phone: barber.phone ? formatPhoneInput(barber.phone) : '',
      password: '',
      schedule: barber.schedule.map((day) => ({
        weekday: day.weekday,
        isDayOff: day.isDayOff,
        startTime: day.startTime ?? '09:00',
        endTime: day.endTime ?? '19:00',
        breakStart: day.breakStart ?? '',
        breakEnd: day.breakEnd ?? '',
      })),
    });
    setFieldErrors({});
    setFormError(null);
    setFormOpen(true);
  }

  function updateDay(weekday: number, patch: Partial<ScheduleDayForm>) {
    setForm((prev) => ({
      ...prev,
      schedule: prev.schedule.map((day) => (day.weekday === weekday ? { ...day, ...patch } : day)),
    }));
  }

  function toggleService(serviceId: string) {
    setForm((prev) => ({
      ...prev,
      serviceIds: prev.serviceIds.includes(serviceId)
        ? prev.serviceIds.filter((id) => id !== serviceId)
        : [...prev.serviceIds, serviceId],
    }));
  }

  async function handleSave() {
    setSaving(true);
    setFormError(null);
    setFieldErrors({});
    try {
      const body = {
        name: form.name.trim(),
        bio: form.bio.trim(),
        experience: form.experience.trim(),
        photoUrl: form.photoUrl.trim() || null,
        specialties: form.specialties.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 12),
        instagram: form.instagram.trim() || null,
        facebook: form.facebook.trim() || null,
        tiktok: form.tiktok.trim() || null,
        website: form.website.trim() || null,
        nameLocked: form.nameLocked,
        active: form.active,
        sortOrder: Number.parseInt(form.sortOrder || '0', 10) || 0,
        serviceIds: form.serviceIds,
        email: form.email.trim() || undefined,
        phone: form.phone.trim() || undefined,
        password: form.password || undefined,
        schedule: form.schedule.map((day) => ({
          weekday: day.weekday,
          isDayOff: day.isDayOff,
          startTime: day.isDayOff ? null : day.startTime || null,
          endTime: day.isDayOff ? null : day.endTime || null,
          breakStart: day.isDayOff || !day.breakStart ? null : day.breakStart,
          breakEnd: day.isDayOff || !day.breakEnd ? null : day.breakEnd,
        })),
      };
      if (editing) {
        await apiFetch(`/api/admin/barbers/${editing.id}`, { method: 'PATCH', body });
        toast.success('Profissional atualizado.');
      } else {
        await apiFetch('/api/admin/barbers', { method: 'POST', body });
        toast.success('Profissional cadastrado.');
      }
      setFormOpen(false);
      await load();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setFieldErrors(err.fieldErrors);
        setFormError(Object.keys(err.fieldErrors).length ? null : err.message);
      } else {
        setFormError('Não foi possível salvar o profissional.');
      }
    } finally {
      setSaving(false);
    }
  }

  function openPermissions(barber: AdminBarber) {
    setPermFor(barber);
    setPermForm({ ...barber.permissions });
    setPermError(null);
  }

  async function handleSavePermissions() {
    if (!permFor || !permForm) return;
    setPermSaving(true);
    setPermError(null);
    try {
      const res = await apiFetch<{ permissions: BarberPermissions }>(`/api/admin/barbers/${permFor.id}/permissions`, { method: 'PATCH', body: permForm });
      setItems((prev) => prev ? prev.map((b) => (b.id === permFor.id ? { ...b, permissions: res.permissions } : b)) : prev);
      setPermForm(res.permissions);
      toast.success('Permissões atualizadas.');
      setPermFor(null);
    } catch (err) {
      setPermError(err instanceof ApiClientError ? err.message : 'Não foi possível salvar as permissões.');
    } finally {
      setPermSaving(false);
    }
  }

  const loadHistory = useCallback(async (barberId: string, category: string) => {
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const query = category === 'all' ? '' : `?category=${encodeURIComponent(category)}`;
      const res = await apiFetch<{ barber: { id: string; name: string }; items: BarberChangeHistoryItem[] }>(`/api/admin/barbers/${barberId}/history${query}`);
      setHistoryItems(res.items);
    } catch (err) {
      setHistoryError(err instanceof ApiClientError ? err.message : 'Não foi possível carregar o histórico.');
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  function openHistory(barber: AdminBarber) {
    setHistoryFor(barber);
    setHistoryItems(null);
    setHistoryCategory('all');
    void loadHistory(barber.id, 'all');
  }

  function changeHistoryCategory(category: string) {
    setHistoryCategory(category);
    if (historyFor) void loadHistory(historyFor.id, category);
  }

  async function handleDelete() {
    if (!deleting) return;
    setDeleteLoading(true);
    setDeleteError(null);
    try {
      await apiFetch(`/api/admin/barbers/${deleting.id}`, { method: 'DELETE' });
      toast.success('Profissional excluído.');
      setDeleting(null);
      await load();
    } catch (err) {
      setDeleteError(err instanceof ApiClientError ? err.message : 'Não foi possível excluir o profissional.');
    } finally {
      setDeleteLoading(false);
    }
  }

  const serviceName = (id: string) => services.find((service) => service.id === id)?.name ?? 'Serviço';
  const scheduleErrors = Object.entries(fieldErrors).filter(([key]) => key === 'schedule' || key.startsWith('schedule.'));
  const hasLogin = Boolean(editing?.hasLogin);

  return (
    <div>
      <AdminPageHeader
        kicker="Equipe"
        title="Barbeiros"
        description="Cadastre profissionais, defina foto, especialidades, serviços que realizam, horários individuais, folgas e o acesso ao painel do barbeiro."
        actions={
          <Button size="sm" onClick={openCreate}>
            <Plus className="h-3.5 w-3.5" />
            Novo profissional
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
            icon={UserCheck}
            title="Nenhum profissional cadastrado"
            description="Cadastre os barbeiros da equipe para que apareçam no site e recebam agendamentos."
            action={<Button size="sm" onClick={openCreate}><Plus className="h-3.5 w-3.5" />Cadastrar profissional</Button>}
          />
        </div>
      ) : (
        <div className="grid gap-5 md:grid-cols-2 2xl:grid-cols-3">
          {items.map((barber) => (
            <article key={barber.id} className={`admin-surface flex flex-col overflow-hidden ${barber.active ? '' : 'opacity-70'}`}>
              <div className="flex items-start gap-4 p-5">
                {barber.photoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={barber.photoUrl} alt="" className="h-[76px] w-[76px] shrink-0 rounded-2xl object-cover" />
                ) : (
                  <span className="flex h-[76px] w-[76px] shrink-0 items-center justify-center rounded-2xl bg-graphite text-[20px] font-bold text-paper">
                    {barber.name.slice(0, 2).toUpperCase()}
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h2 className="truncate text-[16px] font-semibold tracking-[-0.02em] text-ink">{barber.name}</h2>
                      <p className="truncate text-[11.5px] text-ink/45">{barber.instagram ? `@${barber.instagram.replace(/^@/, '')}` : barber.slug}</p>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.08em] ${barber.active ? 'bg-emerald-50 text-emerald-800' : 'bg-ink/[0.06] text-ink/50'}`}>
                        {barber.active ? 'Ativo' : 'Inativo'}
                      </span>
                      <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.06em] ${barber.hasLogin ? 'bg-copper/15 text-copper-deep' : 'bg-ink/[0.05] text-ink/40'}`}>
                        <KeyRound className="h-2.5 w-2.5" />
                        {barber.hasLogin ? 'Com acesso' : 'Sem acesso'}
                      </span>
                    </div>
                  </div>
                  <p className="mt-1.5 line-clamp-2 text-[12px] leading-relaxed text-ink/55">{barber.bio || 'Sem descrição cadastrada.'}</p>
                  {(barber.specialties ?? []).length > 0 ? (
                    <div className="mt-2 flex flex-wrap gap-1">
                      {barber.specialties.slice(0, 4).map((tag) => (
                        <span key={tag} className="rounded-full border border-ink/10 bg-white px-2 py-0.5 text-[10.5px] font-medium text-ink/60">{tag}</span>
                      ))}
                    </div>
                  ) : null}
                </div>
              </div>

              <div className="grid grid-cols-4 gap-px border-y border-ink/[0.07] bg-ink/[0.06]">
                <div className="bg-white px-3 py-3 text-center">
                  <p className="text-[10px] font-bold uppercase tracking-[0.08em] text-ink/40">Mês</p>
                  <p className="mt-0.5 text-[15px] font-semibold text-ink">{barber.stats.appointmentsMonth}</p>
                </div>
                <div className="bg-white px-3 py-3 text-center">
                  <p className="text-[10px] font-bold uppercase tracking-[0.08em] text-ink/40">Concluídos</p>
                  <p className="mt-0.5 text-[15px] font-semibold text-ink">{barber.stats.completedMonth}</p>
                </div>
                <div className="bg-white px-3 py-3 text-center">
                  <p className="text-[10px] font-bold uppercase tracking-[0.08em] text-ink/40">Receita</p>
                  <p className="mt-0.5 text-[13px] font-semibold text-ink">{formatBRL(barber.stats.revenueMonthCents)}</p>
                </div>
                <div className="bg-white px-3 py-3 text-center">
                  <p className="text-[10px] font-bold uppercase tracking-[0.08em] text-ink/40">Próximos</p>
                  <p className="mt-0.5 text-[15px] font-semibold text-ink">{barber.stats.upcomingCount}</p>
                </div>
              </div>

              <div className="flex flex-1 flex-col gap-2.5 px-5 py-4 text-[12px]">
                <p className="flex items-start gap-2 text-ink/60">
                  <Scissors className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink/35" />
                  <span className="min-w-0">
                    {(barber.serviceIds ?? []).length > 0
                      ? (barber.serviceIds ?? []).map(serviceName).join(' · ')
                      : 'Nenhum serviço vinculado — não recebe agendamentos.'}
                  </span>
                </p>
                <p className="flex items-start gap-2 text-ink/60">
                  <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink/35" />
                  <span>{scheduleSummary(barber)}</span>
                </p>
                {barber.upcomingBlocks.length > 0 ? (
                  <p className="flex items-center gap-2 font-medium text-amber-800">
                    <CalendarOff className="h-3.5 w-3.5 shrink-0" />
                    {barber.upcomingBlocks.length} {barber.upcomingBlocks.length === 1 ? 'bloqueio futuro' : 'bloqueios futuros'}
                  </p>
                ) : null}
                <p className="flex items-center gap-2 text-ink/60">
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-ink/35" />
                  {PERMISSION_META.filter((p) => barber.permissions[p.key]).length} de {PERMISSION_META.length} permissões liberadas
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-ink/[0.07] px-4 py-3">
                <div className="flex flex-wrap items-center gap-1">
                  <button type="button" onClick={() => openEdit(barber)} className="inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-[12px] font-semibold text-ink/65 transition-colors hover:bg-bone hover:text-ink">
                    <Pencil className="h-3.5 w-3.5" />
                    Editar
                  </button>
                  <button
                    type="button"
                    onClick={() => openPermissions(barber)}
                    className="inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-[12px] font-semibold text-ink/65 transition-colors hover:bg-bone hover:text-ink"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Permissões
                  </button>
                  <button
                    type="button"
                    onClick={() => openHistory(barber)}
                    className="inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-[12px] font-semibold text-ink/65 transition-colors hover:bg-bone hover:text-ink"
                  >
                    <History className="h-3.5 w-3.5" />
                    Histórico
                  </button>
                  <button
                    type="button"
                    onClick={() => { setBlocksFor(barber); setBlocksOpen(true); }}
                    className="inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-[12px] font-semibold text-ink/65 transition-colors hover:bg-bone hover:text-ink"
                  >
                    <CalendarOff className="h-3.5 w-3.5" />
                    Folgas
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => { setDeleteError(null); setDeleting(barber); }}
                  className="flex h-9 w-9 items-center justify-center rounded-full text-ink/45 transition-colors hover:bg-red-50 hover:text-red-700"
                  aria-label={`Excluir ${barber.name}`}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      <SectionCard className="mt-6" bodyClassName="p-4">
        <p className="text-[12px] leading-relaxed text-ink/50">
          <strong className="font-semibold text-ink/70">Agenda individual:</strong> cada profissional só recebe agendamentos dentro dos próprios horários, respeitando também o horário de funcionamento da barbearia. Para impedir agendamentos em um período específico, use <strong className="font-semibold text-ink/70">Folgas</strong>.
        </p>
      </SectionCard>

      <Modal
        open={formOpen}
        onClose={() => { if (!saving) setFormOpen(false); }}
        title={editing ? `Editar ${editing.name}` : 'Novo profissional'}
        description="Dados públicos do profissional, serviços que realiza, agenda semanal e acesso ao painel."
        size="xl"
        footer={
          <>
            <Button type="button" variant="ghost" onClick={() => setFormOpen(false)} disabled={saving}>Cancelar</Button>
            <Button type="button" onClick={() => void handleSave()} disabled={saving}>
              {saving ? 'Salvando…' : editing ? 'Salvar alterações' : 'Cadastrar profissional'}
            </Button>
          </>
        }
      >
        <div className="space-y-6">
          {/* Perfil */}
          <section>
            <h3 className="mb-3 text-[11px] font-bold uppercase tracking-[0.14em] text-copper-deep">Perfil público</h3>
            <div className="grid gap-4 lg:grid-cols-[1fr_240px]">
              <div className="space-y-4">
                <Field label="Nome" htmlFor="barber-name" error={fieldErrors.name}>
                  <input id="barber-name" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} className="field-input" placeholder="Ex.: Rafael Moura" maxLength={120} aria-invalid={Boolean(fieldErrors.name)} />
                </Field>
                <Field label="Bio / apresentação" htmlFor="barber-bio" error={fieldErrors.bio} hint="Conte em poucas linhas a trajetória e o estilo do profissional.">
                  <textarea id="barber-bio" value={form.bio} onChange={(event) => setForm({ ...form, bio: event.target.value })} className="field-input min-h-[92px]" maxLength={1200} />
                </Field>
                <Field label="Experiência profissional" htmlFor="barber-experience" error={fieldErrors.experience} hint="Formação, anos de atuação, cursos e especializações.">
                  <textarea id="barber-experience" value={form.experience} onChange={(event) => setForm({ ...form, experience: event.target.value })} className="field-input min-h-[80px]" maxLength={2000} />
                </Field>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Especialidades" htmlFor="barber-spec" error={fieldErrors.specialties} hint="Separe por vírgula. Ex.: degradê, barba, navalhado">
                    <input id="barber-spec" value={form.specialties} onChange={(event) => setForm({ ...form, specialties: event.target.value })} className="field-input" placeholder="Degradê, Barba, Tesoura" />
                  </Field>
                  <Field label="Instagram" htmlFor="barber-insta" error={fieldErrors.instagram} hint="Somente @perfil ou usuário.">
                    <input id="barber-insta" value={form.instagram} onChange={(event) => setForm({ ...form, instagram: event.target.value })} className="field-input" placeholder="@rafael.moura" maxLength={120} />
                  </Field>
                  <Field label="Facebook" htmlFor="barber-facebook" error={fieldErrors.facebook} hint="Somente @perfil ou usuário.">
                    <input id="barber-facebook" value={form.facebook} onChange={(event) => setForm({ ...form, facebook: event.target.value })} className="field-input" placeholder="@rafael.moura" maxLength={120} />
                  </Field>
                  <Field label="TikTok" htmlFor="barber-tiktok" error={fieldErrors.tiktok} hint="Somente @perfil ou usuário.">
                    <input id="barber-tiktok" value={form.tiktok} onChange={(event) => setForm({ ...form, tiktok: event.target.value })} className="field-input" placeholder="@rafael.moura" maxLength={120} />
                  </Field>
                  <Field label="Site" htmlFor="barber-website" error={fieldErrors.website} hint="Endereço completo começando com https://" className="sm:col-span-2">
                    <input id="barber-website" value={form.website} onChange={(event) => setForm({ ...form, website: event.target.value })} className="field-input" placeholder="https://..." maxLength={200} />
                  </Field>
                </div>
              </div>
              <Field label="Foto" error={fieldErrors.photoUrl}>
                <ImageUploadField value={form.photoUrl} onChange={(url) => setForm({ ...form, photoUrl: url })} folder="barbers" aspect="square" hint="JPG, PNG ou WebP até 5 MB. Prefira retrato com fundo neutro." />
              </Field>
            </div>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <div className="flex items-center gap-3 rounded-xl border border-ink/[0.08] bg-bone/40 px-4 py-3">
                <Toggle checked={form.active} onChange={(next) => setForm({ ...form, active: next })} label="Profissional ativo" />
                <div>
                  <p className="text-[13px] font-semibold text-ink">{form.active ? 'Ativo' : 'Inativo'}</p>
                  <p className="text-[11.5px] text-ink/50">{form.active ? 'Aparece no site e recebe agendamentos.' : 'Oculto no site e sem novos agendamentos.'}</p>
                </div>
              </div>
              <Field label="Ordem de exibição" htmlFor="barber-order" error={fieldErrors.sortOrder} hint="Menor número aparece primeiro.">
                <input id="barber-order" type="number" min={0} max={999} value={form.sortOrder} onChange={(event) => setForm({ ...form, sortOrder: event.target.value })} className="field-input" />
              </Field>
              <div className="flex items-center gap-3 rounded-xl border border-ink/[0.08] bg-bone/40 px-4 py-3 sm:col-span-2">
                <Toggle checked={form.nameLocked} onChange={(next) => setForm({ ...form, nameLocked: next })} label="Bloquear alteração do nome pelo profissional" />
                <div>
                  <p className="text-[13px] font-semibold text-ink">{form.nameLocked ? 'Nome bloqueado para o profissional' : 'Nome liberado para edição'}</p>
                  <p className="text-[11.5px] text-ink/50">{form.nameLocked ? 'Somente o administrador pode alterar o nome exibido no perfil público.' : 'O profissional pode alterar o próprio nome no perfil público (com a permissão de editar perfil).'}</p>
                </div>
              </div>
            </div>
          </section>

          {/* Serviços */}
          <section>
            <h3 className="mb-1 text-[11px] font-bold uppercase tracking-[0.14em] text-copper-deep">Serviços realizados</h3>
            <p className="mb-3 text-[12px] text-ink/50">O profissional só aparece como opção para os serviços marcados abaixo.</p>
            {services.length === 0 ? (
              <p className="rounded-xl border border-dashed border-ink/12 px-4 py-4 text-[12.5px] text-ink/50">Cadastre serviços antes de vinculá-los.</p>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {services.map((service) => {
                  const checked = form.serviceIds.includes(service.id);
                  return (
                    <label
                      key={service.id}
                      className={`flex cursor-pointer items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-[12.5px] font-medium transition-colors ${checked ? 'border-copper bg-copper/[0.07] text-ink' : 'border-ink/10 bg-white text-ink/65 hover:border-ink/25'}`}
                    >
                      <input type="checkbox" checked={checked} onChange={() => toggleService(service.id)} className="h-4 w-4 accent-[#c47a4a]" />
                      <span className="min-w-0 flex-1 truncate">{service.name}</span>
                      {!service.active ? <span className="shrink-0 text-[10px] font-bold uppercase tracking-[0.06em] text-ink/35">Inativo</span> : null}
                    </label>
                  );
                })}
              </div>
            )}
            {fieldErrors.serviceIds ? <p className="mt-2 text-[12px] font-medium text-red-700">{fieldErrors.serviceIds}</p> : null}
          </section>

          {/* Agenda semanal */}
          <section>
            <h3 className="mb-1 text-[11px] font-bold uppercase tracking-[0.14em] text-copper-deep">Agenda semanal</h3>
            <p className="mb-3 text-[12px] text-ink/50">Horários individuais de atendimento. A disponibilidade final é a interseção com o horário de funcionamento da barbearia.</p>
            {scheduleErrors.length > 0 ? (
              <div className="mb-3"><FormError message={scheduleErrors.map(([, message]) => message).join(' ')} /></div>
            ) : null}
            <div className="space-y-2">
              {form.schedule.map((day) => (
                <div key={day.weekday} className={`rounded-xl border px-3.5 py-2.5 ${day.isDayOff ? 'border-ink/[0.06] bg-bone/30' : 'border-ink/[0.08] bg-white'}`}>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                    <div className="flex w-[132px] shrink-0 items-center gap-2.5">
                      <Toggle
                        checked={!day.isDayOff}
                        onChange={(works) => updateDay(day.weekday, {
                          isDayOff: !works,
                          startTime: day.startTime || '09:00',
                          endTime: day.endTime || '19:00',
                        })}
                        label={`${WEEKDAYS[day.weekday]} ${day.isDayOff ? 'trabalha' : 'folga'}`}
                      />
                      <span className={`text-[12.5px] font-semibold ${day.isDayOff ? 'text-ink/45' : 'text-ink'}`}>{WEEKDAYS[day.weekday]}</span>
                    </div>
                    {day.isDayOff ? (
                      <span className="text-[12px] font-medium text-ink/40">Folga</span>
                    ) : (
                      <div className="flex flex-1 flex-wrap items-center gap-x-4 gap-y-2">
                        <label className="flex items-center gap-2 text-[11.5px] font-medium text-ink/55">
                          Início
                          <input type="time" value={day.startTime} onChange={(event) => updateDay(day.weekday, { startTime: event.target.value })} className="field-input h-9! w-[112px]! px-2.5!" aria-label={`Início ${WEEKDAYS[day.weekday]}`} />
                        </label>
                        <label className="flex items-center gap-2 text-[11.5px] font-medium text-ink/55">
                          Fim
                          <input type="time" value={day.endTime} onChange={(event) => updateDay(day.weekday, { endTime: event.target.value })} className="field-input h-9! w-[112px]! px-2.5!" aria-label={`Fim ${WEEKDAYS[day.weekday]}`} />
                        </label>
                        <label className="flex items-center gap-2 text-[11.5px] font-medium text-ink/55">
                          Pausa
                          <input type="time" value={day.breakStart} onChange={(event) => updateDay(day.weekday, { breakStart: event.target.value })} className="field-input h-9! w-[104px]! px-2.5!" aria-label={`Início da pausa ${WEEKDAYS[day.weekday]}`} />
                          <span className="text-ink/35">até</span>
                          <input type="time" value={day.breakEnd} onChange={(event) => updateDay(day.weekday, { breakEnd: event.target.value })} className="field-input h-9! w-[104px]! px-2.5!" aria-label={`Fim da pausa ${WEEKDAYS[day.weekday]}`} />
                        </label>
                        {(day.breakStart || day.breakEnd) ? (
                          <button type="button" onClick={() => updateDay(day.weekday, { breakStart: '', breakEnd: '' })} className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-ink/45 hover:text-red-700">
                            <X className="h-3 w-3" />Sem pausa
                          </button>
                        ) : null}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Acesso */}
          <section>
            <h3 className="mb-1 inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.14em] text-copper-deep">
              <KeyRound className="h-3.5 w-3.5" />
              Acesso ao painel do profissional
            </h3>
            <p className="mb-3 text-[12px] text-ink/50">
              {hasLogin
                ? 'Este profissional já possui login. Altere a senha apenas se quiser redefini-la — deixe em branco para manter.'
                : 'Opcional. Preencha e-mail e senha para o profissional acessar o próprio painel em /barbeiro e gerenciar a agenda dele.'}
            </p>
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="E-mail de acesso" htmlFor="barber-email" error={fieldErrors.email}>
                <input id="barber-email" type="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} className="field-input" placeholder="profissional@barbearia.com" autoComplete="off" aria-invalid={Boolean(fieldErrors.email)} />
              </Field>
              <Field label="Telefone" htmlFor="barber-phone" error={fieldErrors.phone}>
                <input id="barber-phone" value={form.phone} onChange={(event) => setForm({ ...form, phone: formatPhoneInput(event.target.value) })} className="field-input" placeholder="(11) 99999-9999" inputMode="tel" autoComplete="off" />
              </Field>
              <Field label={hasLogin ? 'Nova senha (opcional)' : 'Senha de acesso'} htmlFor="barber-pass" error={fieldErrors.password} hint="Mínimo de 8 caracteres, com letras e números.">
                <input id="barber-pass" type="password" value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} className="field-input" placeholder={hasLogin ? 'Manter senha atual' : 'Defina uma senha segura'} autoComplete="new-password" aria-invalid={Boolean(fieldErrors.password)} />
              </Field>
            </div>
          </section>

          <FormError message={formError} />
        </div>
      </Modal>

      <Modal
        open={Boolean(permFor)}
        onClose={() => { if (!permSaving) setPermFor(null); }}
        title={permFor ? `Permissões de ${permFor.name}` : 'Permissões'}
        description="Defina o que este profissional pode alterar na própria área. Configurações gerais, finanças, comissões e dados de outros profissionais nunca são liberados."
        size="md"
        footer={
          <>
            <Button type="button" variant="ghost" onClick={() => setPermFor(null)} disabled={permSaving}>Cancelar</Button>
            <Button type="button" onClick={() => void handleSavePermissions()} disabled={permSaving}>{permSaving ? 'Salvando…' : 'Salvar permissões'}</Button>
          </>
        }
      >
        {permForm ? (
          <div className="space-y-2.5">
            {PERMISSION_META.map((perm) => {
              const checked = permForm[perm.key];
              return (
                <div key={perm.key} className={cn('flex items-start gap-3 rounded-xl border px-4 py-3', checked ? 'border-copper/40 bg-copper/[0.05]' : 'border-ink/[0.08] bg-bone/30')}>
                  <Toggle
                    id={`perm-${perm.key}`}
                    checked={checked}
                    onChange={(next) => setPermForm({ ...permForm, [perm.key]: next })}
                    label={perm.label}
                  />
                  <div className="min-w-0">
                    <p className="text-[13px] font-semibold text-ink">{perm.label}</p>
                    <p className="mt-0.5 text-[11.5px] leading-relaxed text-ink/50">{perm.description}</p>
                  </div>
                </div>
              );
            })}
            <FormError message={permError} />
          </div>
        ) : null}
      </Modal>

      <Modal
        open={Boolean(historyFor)}
        onClose={() => setHistoryFor(null)}
        title={historyFor ? `Histórico de ${historyFor.name}` : 'Histórico'}
        description="Alterações de preços, descontos, serviços, fotos, perfil, disponibilidade e permissões, com data e responsável."
        size="lg"
        footer={<Button type="button" variant="ghost" onClick={() => setHistoryFor(null)}>Fechar</Button>}
      >
        <div className="mb-4 flex gap-1.5 overflow-x-auto pb-1">
          {[{ value: 'all', label: 'Todas' }, ...Object.entries(HISTORY_CATEGORY_LABEL).map(([value, label]) => ({ value, label }))].map((tab) => (
            <button
              key={tab.value}
              type="button"
              onClick={() => changeHistoryCategory(tab.value)}
              aria-pressed={historyCategory === tab.value}
              className={cn(
                'h-8 shrink-0 rounded-full border px-3 text-[11.5px] font-semibold transition-colors',
                historyCategory === tab.value ? 'border-ink bg-ink text-paper' : 'border-ink/12 bg-white text-ink/60 hover:border-ink/35 hover:text-ink',
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>
        {historyLoading ? (
          <p className="px-1 py-10 text-center text-[13px] text-ink/50">Carregando histórico…</p>
        ) : historyError ? (
          <div className="flex flex-col items-center gap-3 px-1 py-8 text-center">
            <p className="text-[13px] font-medium text-ink/65">{historyError}</p>
            {historyFor ? <Button variant="outline-dark" size="sm" onClick={() => void loadHistory(historyFor.id, historyCategory)}>Tentar novamente</Button> : null}
          </div>
        ) : !historyItems || historyItems.length === 0 ? (
          <p className="px-1 py-10 text-center text-[13px] text-ink/50">Nenhuma alteração registrada{historyCategory === 'all' ? '' : ' nesta categoria'}.</p>
        ) : (
          <ul className="divide-y divide-ink/[0.06] rounded-xl border border-ink/[0.07]">
            {historyItems.map((item) => {
              const hasDiff = Boolean(item.field) && item.oldValue !== null && item.oldValue !== undefined;
              return (
                <li key={item.id} className="px-4 py-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <span className={cn('inline-flex items-center rounded-full border px-2.5 py-0.5 text-[10.5px] font-bold', HISTORY_CATEGORY_STYLE[item.category] ?? 'border-ink/15 bg-ink/[0.05] text-ink/60')}>
                        {HISTORY_CATEGORY_LABEL[item.category] ?? item.category}
                      </span>
                      {item.serviceName ? <span className="truncate text-[12px] font-semibold text-ink/60">{item.serviceName}</span> : null}
                    </div>
                    <span className="shrink-0 text-[11.5px] font-medium text-ink/45">{formatDateTime(item.createdAt)}</span>
                  </div>
                  <p className="mt-1.5 text-[12.5px] leading-relaxed text-ink/80">{item.description}</p>
                  {hasDiff ? (
                    <div className="mt-2 inline-flex max-w-full flex-wrap items-center gap-2 rounded-xl border border-ink/[0.07] bg-bone/50 px-3 py-1.5 text-[12px]">
                      <span className="break-all text-ink/50 line-through decoration-ink/30">{historyValueLabel(item.field, item.oldValue)}</span>
                      <ArrowRight className="h-3.5 w-3.5 shrink-0 text-ink/35" />
                      <span className="break-all font-semibold text-ink">{historyValueLabel(item.field, item.newValue)}</span>
                    </div>
                  ) : null}
                  <p className="mt-2 text-[11.5px] text-ink/45">
                    Responsável: {item.actorName ?? item.actorEmail ?? 'Sistema'} · {item.actorRole === 'admin' ? 'Administrador' : item.actorRole === 'barber' ? 'Profissional' : 'Sistema'}
                  </p>
                </li>
              );
            })}
          </ul>
        )}
      </Modal>

      <BarberBlocksModal
        open={blocksOpen}
        barber={blocksFor}
        timezone={timezone}
        onClose={() => { setBlocksOpen(false); }}
        onChanged={() => void load()}
      />

      <ConfirmDialog
        open={Boolean(deleting)}
        title="Excluir profissional"
        description={
          <>
            Tem certeza que deseja excluir <strong className="font-semibold text-ink">{deleting?.name}</strong>? Profissionais com agendamentos vinculados não podem ser excluídos — desative-o para ocultá-lo do site sem perder o histórico. Se houver login, ele também será removido.
          </>
        }
        confirmLabel="Excluir profissional"
        loading={deleteLoading}
        error={deleteError}
        onConfirm={() => void handleDelete()}
        onClose={() => { if (!deleteLoading) { setDeleting(null); setDeleteError(null); } }}
      />
    </div>
  );
}
