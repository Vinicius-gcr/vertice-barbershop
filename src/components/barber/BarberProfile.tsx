'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AlertCircle, BadgeCheck, Camera, ExternalLink, Eye, KeyRound, Loader2, RefreshCw, Save, UserRound,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/Button';
import { FormError, LoadingBlock, SectionCard } from '@/components/admin/AdminUI';
import { ImageUploadField } from '@/components/admin/ImageUploadField';
import { Stars } from '@/components/account/parts';
import { ApiClientError, apiFetch } from '@/lib/client-api';
import { WEEKDAYS_SHORT, firstName, formatDateLong } from '@/lib/format';
import type { BarberPerformance } from '@/types/expansion';
import type { BarberSelfProfile } from '@/types/barber-management';
import { PermissionBanner } from './shared';

type ProfileForm = {
  photoUrl: string;
  name: string;
  bio: string;
  experience: string;
  specialties: string;
  instagram: string;
  facebook: string;
  tiktok: string;
  website: string;
};

function formFromProfile(profile: BarberSelfProfile): ProfileForm {
  return {
    photoUrl: profile.photoUrl ?? '',
    name: profile.name,
    bio: profile.bio ?? '',
    experience: profile.experience ?? '',
    specialties: (profile.specialties ?? []).join(', '),
    instagram: profile.instagram ?? '',
    facebook: profile.facebook ?? '',
    tiktok: profile.tiktok ?? '',
    website: profile.website ?? '',
  };
}

export function BarberProfile() {
  const [perf, setPerf] = useState<BarberPerformance | null>(null);
  const [profile, setProfile] = useState<BarberSelfProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [linked, setLinked] = useState(true);

  const [form, setForm] = useState<ProfileForm>({
    photoUrl: '', name: '', bio: '', experience: '', specialties: '', instagram: '', facebook: '', tiktok: '', website: '',
  });
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const formTouched = useRef(false);

  const [pwd, setPwd] = useState({ current: '', next: '', confirm: '' });
  const [pwdErrors, setPwdErrors] = useState<Record<string, string>>({});
  const [pwdError, setPwdError] = useState<string | null>(null);
  const [pwdSaving, setPwdSaving] = useState(false);

  const load = useCallback(async (silent = false) => {
    if (silent) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const perfRes = await apiFetch<{ performance: BarberPerformance | null }>('/api/barber/performance');
      setPerf(perfRes.performance);
      setLinked(Boolean(perfRes.performance));
      if (perfRes.performance) {
        const profRes = await apiFetch<{ profile: BarberSelfProfile }>('/api/barber/profile');
        setProfile(profRes.profile);
        if (!formTouched.current || silent === false) {
          setForm(formFromProfile(profRes.profile));
        }
      }
    } catch (err) {
      const message = err instanceof ApiClientError ? err.message : 'Não foi possível carregar seu perfil.';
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

  function updateForm<K extends keyof ProfileForm>(key: K, value: ProfileForm[K]) {
    formTouched.current = true;
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  async function handleProfileSave(event: FormEvent) {
    event.preventDefault();
    if (saving || !profile) return;
    setFormError(null);
    const errors: Record<string, string> = {};
    const name = form.name.trim();
    const bio = form.bio.trim();
    const experience = form.experience.trim();
    const specialties = form.specialties.split(',').map((s) => s.trim()).filter(Boolean);
    const instagram = form.instagram.trim();
    const facebook = form.facebook.trim();
    const tiktok = form.tiktok.trim();
    const website = form.website.trim();
    const photoUrl = form.photoUrl.trim();
    if (name.length < 2) errors.name = 'Informe o nome profissional.';
    if (bio.length > 1200) errors.bio = 'A apresentação deve ter até 1200 caracteres.';
    if (experience.length > 2000) errors.experience = 'O texto de experiência deve ter até 2000 caracteres.';
    if (specialties.length > 12) errors.specialties = 'Informe no máximo 12 especialidades.';
    if (specialties.some((s) => s.length > 60)) errors.specialties = 'Cada especialidade deve ter até 60 caracteres.';
    if (website && !/^https?:\/\//i.test(website)) errors.website = 'Informe um endereço começando por http:// ou https://.';
    if (photoUrl && !/^(\/|https?:\/\/)/i.test(photoUrl)) errors.photoUrl = 'Informe uma URL de imagem válida.';
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }
    setFieldErrors({});
    setSaving(true);
    try {
      const res = await apiFetch<{ profile: BarberSelfProfile }>('/api/barber/profile', {
        method: 'PATCH',
        body: {
          photoUrl: photoUrl || null,
          name,
          bio,
          experience,
          specialties,
          instagram: instagram || null,
          facebook: facebook || null,
          tiktok: tiktok || null,
          website: website || null,
        },
      });
      setProfile(res.profile);
      setForm(formFromProfile(res.profile));
      formTouched.current = false;
      toast.success('Perfil público atualizado.');
      await load(true);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setFormError(err.message);
        setFieldErrors(err.fieldErrors);
      } else {
        setFormError('Não foi possível salvar o perfil agora. Tente novamente.');
      }
    } finally {
      setSaving(false);
    }
  }

  async function handlePasswordSubmit(event: FormEvent) {
    event.preventDefault();
    if (pwdSaving) return;
    setPwdError(null);
    const errors: Record<string, string> = {};
    if (!pwd.current) errors.current = 'Informe sua senha atual.';
    if (pwd.next.length < 8 || !/[A-Za-z]/.test(pwd.next) || !/[0-9]/.test(pwd.next)) {
      errors.next = 'A nova senha deve ter ao menos 8 caracteres, com letras e números.';
    }
    if (pwd.confirm !== pwd.next) errors.confirm = 'As senhas não coincidem.';
    if (Object.keys(errors).length > 0) {
      setPwdErrors(errors);
      return;
    }
    setPwdErrors({});
    setPwdSaving(true);
    try {
      await apiFetch('/api/barber/password', { method: 'POST', body: { currentPassword: pwd.current, newPassword: pwd.next } });
      toast.success('Senha alterada.');
      setPwd({ current: '', next: '', confirm: '' });
    } catch (err) {
      if (err instanceof ApiClientError) {
        setPwdError(err.message);
        const mapped: Record<string, string> = {};
        for (const [key, value] of Object.entries(err.fieldErrors)) {
          if (key === 'currentPassword') mapped.current = value;
          else if (key === 'newPassword') mapped.next = value;
        }
        setPwdErrors(mapped);
      } else {
        setPwdError('Não foi possível alterar a senha agora. Tente novamente.');
      }
    } finally {
      setPwdSaving(false);
    }
  }

  if (loading && !perf) {
    return <div className="admin-surface"><LoadingBlock label="Carregando seu perfil…" /></div>;
  }
  if (error && !perf) {
    return (
      <div className="admin-surface flex flex-col items-center gap-3 px-6 py-16 text-center">
        <AlertCircle className="h-6 w-6 text-red-600" />
        <p className="text-[13.5px] font-medium text-ink/70">{error}</p>
        <Button variant="outline-dark" size="sm" onClick={() => void load()}>Tentar novamente</Button>
      </div>
    );
  }
  if (!linked || !perf) {
    return (
      <div className="admin-surface mx-auto max-w-xl px-6 py-12 text-center sm:px-10">
        <UserRound className="mx-auto h-7 w-7 text-ink/30" />
        <h1 className="mt-4 text-[20px] font-semibold tracking-[-0.03em] text-ink">Acesso ainda não vinculado</h1>
        <p className="mx-auto mt-2 max-w-md text-[13.5px] leading-relaxed text-ink/55">
          Sua conta ainda não está ligada a um profissional da equipe. Peça ao administrador para vincular seu usuário em Barbeiros → Editar → Acesso ao painel.
        </p>
      </div>
    );
  }

  const { barber, rating, reviews, timezone: tz } = perf;
  const permissions = profile?.permissions;
  const canEditProfile = permissions?.editPublicProfile ?? false;
  const canPhoto = Boolean(permissions && (permissions.editPublicProfile || permissions.manageGallery));
  const fieldsLocked = !canEditProfile;
  const nameLocked = fieldsLocked || Boolean(profile?.nameLocked);
  const canUpload = Boolean(permissions && (permissions.addPhotos || permissions.editPublicProfile || permissions.manageGallery));

  return (
    <>
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <p className="kicker text-copper-deep">Meu perfil público</p>
          <h1 className="mt-2 text-[28px] font-semibold leading-[1.05] tracking-[-0.045em] text-ink sm:text-[34px]">Minha apresentação</h1>
          <p className="mt-2 max-w-xl text-[13.5px] leading-relaxed text-ink/55">
            Personalize como os clientes veem você no site: foto, nome profissional, apresentação, especialidades, experiência e redes sociais.
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2 self-start sm:self-auto">
          {profile ? (
            <Button href={`/barbeiros/${profile.slug}`} target="_blank" variant="copper" size="sm">
              <Eye className="h-3.5 w-3.5" /> Ver perfil público
            </Button>
          ) : null}
          <Button variant="outline-dark" size="sm" onClick={() => void load(true)} disabled={refreshing}>
            {refreshing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
            Atualizar
          </Button>
        </div>
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,380px)]">
        <div className="space-y-5">
          {!canEditProfile ? (
            <PermissionBanner message={canPhoto
              ? 'A edição dos dados do perfil público está bloqueada pelo administrador. Você ainda pode alterar a foto do perfil.'
              : 'A edição do perfil público está bloqueada pelo administrador no seu acesso. Você pode consultar suas informações, mas não alterá-las.'} />
          ) : null}

          <form onSubmit={handleProfileSave} noValidate className="admin-surface p-5">
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-copper/10 text-copper-deep"><UserRound className="h-[17px] w-[17px]" strokeWidth={1.9} /></span>
              <div>
                <h2 className="text-[15px] font-semibold tracking-[-0.02em] text-ink">Perfil público</h2>
                <p className="text-[11.5px] text-ink/45">Estas informações aparecem na sua página no site e no card da equipe.</p>
              </div>
            </div>

            <div className="mt-4 space-y-4">
              <div>
                <p className="field-label">Foto do perfil</p>
                <ImageUploadField
                  value={form.photoUrl}
                  onChange={(url) => updateForm('photoUrl', url)}
                  folder="barbers"
                  aspect="square"
                  disabled={!canPhoto || !canUpload}
                  hint={!canPhoto
                    ? 'A alteração da foto está bloqueada pelo administrador.'
                    : 'JPG, PNG ou WebP até 5 MB. Você também pode escolher a foto principal na sua Galeria.'}
                />
                {fieldErrors.photoUrl ? <p className="mt-1.5 text-[12px] font-medium text-red-700">{fieldErrors.photoUrl}</p> : null}
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="profile-name" className="field-label">Nome profissional</label>
                  <input
                    id="profile-name"
                    type="text"
                    value={form.name}
                    onChange={(e) => updateForm('name', e.target.value)}
                    maxLength={120}
                    disabled={nameLocked}
                    className="field-input disabled:opacity-60"
                    aria-invalid={Boolean(fieldErrors.name)}
                  />
                  {fieldErrors.name ? <p className="mt-1.5 text-[12px] font-medium text-red-700">{fieldErrors.name}</p> : (
                    profile?.nameLocked && !fieldsLocked ? (
                      <p className="mt-1.5 text-[11.5px] leading-relaxed text-ink/45">O administrador bloqueou a alteração do seu nome profissional.</p>
                    ) : null
                  )}
                </div>
                <div>
                  <label htmlFor="profile-specialties" className="field-label">Especialidades</label>
                  <input
                    id="profile-specialties"
                    type="text"
                    value={form.specialties}
                    onChange={(e) => updateForm('specialties', e.target.value)}
                    disabled={fieldsLocked}
                    placeholder="Degradê, Barba, Coloração"
                    className="field-input disabled:opacity-60"
                    aria-invalid={Boolean(fieldErrors.specialties)}
                  />
                  {fieldErrors.specialties ? <p className="mt-1.5 text-[12px] font-medium text-red-700">{fieldErrors.specialties}</p> : (
                    <p className="mt-1.5 text-[11.5px] leading-relaxed text-ink/45">Separe por vírgulas. Até 12 especialidades.</p>
                  )}
                </div>
              </div>

              <div>
                <label htmlFor="profile-bio" className="field-label">Apresentação (bio)</label>
                <textarea
                  id="profile-bio"
                  value={form.bio}
                  onChange={(e) => updateForm('bio', e.target.value)}
                  maxLength={1200}
                  rows={4}
                  disabled={fieldsLocked}
                  placeholder="Conte em poucas linhas quem você é e como trabalha."
                  className="field-input resize-none disabled:opacity-60"
                  aria-invalid={Boolean(fieldErrors.bio)}
                />
                {fieldErrors.bio ? <p className="mt-1.5 text-[12px] font-medium text-red-700">{fieldErrors.bio}</p> : (
                  <p className="mt-1.5 text-[11.5px] text-ink/45">{form.bio.length}/1200 caracteres</p>
                )}
              </div>

              <div>
                <label htmlFor="profile-experience" className="field-label">Experiência profissional</label>
                <textarea
                  id="profile-experience"
                  value={form.experience}
                  onChange={(e) => updateForm('experience', e.target.value)}
                  maxLength={2000}
                  rows={4}
                  disabled={fieldsLocked}
                  placeholder="Tempo de atuação, formação, cursos e especializações."
                  className="field-input resize-none disabled:opacity-60"
                  aria-invalid={Boolean(fieldErrors.experience)}
                />
                {fieldErrors.experience ? <p className="mt-1.5 text-[12px] font-medium text-red-700">{fieldErrors.experience}</p> : null}
              </div>

              <div>
                <p className="field-label">Redes sociais e site (opcional)</p>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="profile-instagram" className="sr-only">Instagram</label>
                    <input
                      id="profile-instagram"
                      type="text"
                      value={form.instagram}
                      onChange={(e) => updateForm('instagram', e.target.value)}
                      maxLength={120}
                      disabled={fieldsLocked}
                      placeholder="Instagram · @seuperfil ou URL"
                      className="field-input disabled:opacity-60"
                      aria-invalid={Boolean(fieldErrors.instagram)}
                    />
                    {fieldErrors.instagram ? <p className="mt-1.5 text-[12px] font-medium text-red-700">{fieldErrors.instagram}</p> : null}
                  </div>
                  <div>
                    <label htmlFor="profile-facebook" className="sr-only">Facebook</label>
                    <input
                      id="profile-facebook"
                      type="text"
                      value={form.facebook}
                      onChange={(e) => updateForm('facebook', e.target.value)}
                      maxLength={120}
                      disabled={fieldsLocked}
                      placeholder="Facebook · usuário ou URL"
                      className="field-input disabled:opacity-60"
                      aria-invalid={Boolean(fieldErrors.facebook)}
                    />
                    {fieldErrors.facebook ? <p className="mt-1.5 text-[12px] font-medium text-red-700">{fieldErrors.facebook}</p> : null}
                  </div>
                  <div>
                    <label htmlFor="profile-tiktok" className="sr-only">TikTok</label>
                    <input
                      id="profile-tiktok"
                      type="text"
                      value={form.tiktok}
                      onChange={(e) => updateForm('tiktok', e.target.value)}
                      maxLength={120}
                      disabled={fieldsLocked}
                      placeholder="TikTok · @seuperfil ou URL"
                      className="field-input disabled:opacity-60"
                      aria-invalid={Boolean(fieldErrors.tiktok)}
                    />
                    {fieldErrors.tiktok ? <p className="mt-1.5 text-[12px] font-medium text-red-700">{fieldErrors.tiktok}</p> : null}
                  </div>
                  <div>
                    <label htmlFor="profile-website" className="sr-only">Site profissional</label>
                    <input
                      id="profile-website"
                      type="url"
                      value={form.website}
                      onChange={(e) => updateForm('website', e.target.value)}
                      maxLength={200}
                      disabled={fieldsLocked}
                      placeholder="Site · https://..."
                      className="field-input disabled:opacity-60"
                      aria-invalid={Boolean(fieldErrors.website)}
                    />
                    {fieldErrors.website ? <p className="mt-1.5 text-[12px] font-medium text-red-700">{fieldErrors.website}</p> : null}
                  </div>
                </div>
                <p className="mt-1.5 text-[11.5px] leading-relaxed text-ink/45">Somente links autorizados pelo administrador são exibidos no site público. Deixe em branco para ocultar.</p>
              </div>

              <FormError message={formError} />
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-3">
              <Button type="submit" variant="dark" disabled={saving || (fieldsLocked && !canPhoto)}>
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                {saving ? 'Salvando…' : 'Salvar perfil público'}
              </Button>
            </div>
          </form>

          <SectionCard title="Resumo das informações atuais" description="Prévia das informações que os clientes veem hoje no seu perfil." bodyClassName="p-5">
            <div className="flex items-start gap-4">
              {barber.photoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={barber.photoUrl} alt={barber.name} className="h-20 w-20 shrink-0 rounded-2xl object-cover" />
              ) : (
                <span className="flex h-20 w-20 shrink-0 items-center justify-center rounded-2xl bg-ink text-[22px] font-extrabold text-paper">
                  {firstName(barber.name).slice(0, 1)}
                </span>
              )}
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-[18px] font-semibold tracking-[-0.025em] text-ink">{barber.name}</p>
                  {barber.active ? (
                    <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[10.5px] font-bold text-emerald-800">
                      <BadgeCheck className="h-3 w-3" /> Ativo no site
                    </span>
                  ) : (
                    <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[10.5px] font-bold text-amber-800">Inativo no site</span>
                  )}
                </div>
                <p className="mt-1 text-[12.5px] text-ink/50">{barber.email}</p>
                {barber.specialties.length ? (
                  <p className="mt-2 text-[12.5px] text-ink/60">{barber.specialties.join(' · ')}</p>
                ) : null}
                {(profile?.instagram || profile?.facebook || profile?.tiktok || profile?.website) ? (
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    {profile?.instagram ? <span className="rounded-full bg-bone px-2.5 py-1 text-[11px] font-semibold text-ink/65">Instagram: {profile.instagram}</span> : null}
                    {profile?.facebook ? <span className="rounded-full bg-bone px-2.5 py-1 text-[11px] font-semibold text-ink/65">Facebook: {profile.facebook}</span> : null}
                    {profile?.tiktok ? <span className="rounded-full bg-bone px-2.5 py-1 text-[11px] font-semibold text-ink/65">TikTok: {profile.tiktok}</span> : null}
                    {profile?.website ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-bone px-2.5 py-1 text-[11px] font-semibold text-ink/65">
                        <ExternalLink className="h-3 w-3" /> {profile.website}
                      </span>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </div>
            {barber.bio ? <p className="mt-4 border-t border-ink/[0.06] pt-3.5 text-[13px] leading-relaxed text-ink/60">{barber.bio}</p> : null}
            {profile?.experience ? (
              <div className="mt-4 border-t border-ink/[0.06] pt-3.5">
                <p className="text-[10.5px] font-bold uppercase tracking-[0.16em] text-ink/40">Experiência profissional</p>
                <p className="mt-1.5 whitespace-pre-line text-[13px] leading-relaxed text-ink/60">{profile.experience}</p>
              </div>
            ) : null}

            <div className="mt-4 border-t border-ink/[0.06] pt-3.5">
              <p className="text-[10.5px] font-bold uppercase tracking-[0.16em] text-ink/40">Serviços que realiza</p>
              {barber.services.length ? (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {barber.services.map((name) => (
                    <span key={name} className="rounded-full bg-bone px-2.5 py-1 text-[11.5px] font-semibold text-ink/70">{name}</span>
                  ))}
                </div>
              ) : (
                <p className="mt-1.5 text-[12px] text-ink/40">Nenhum serviço vinculado ao seu perfil.</p>
              )}
            </div>

            <div className="mt-4 border-t border-ink/[0.06] pt-3.5">
              <p className="text-[10.5px] font-bold uppercase tracking-[0.16em] text-ink/40">Horário de trabalho</p>
              <ul className="mt-2 grid gap-1.5 sm:grid-cols-2">
                {barber.schedule.map((day) => (
                  <li key={day.weekday} className="flex items-center justify-between gap-3 rounded-xl border border-ink/[0.06] bg-bone/40 px-3.5 py-2 text-[12.5px]">
                    <span className={`w-9 font-bold ${day.isDayOff ? 'text-ink/35' : 'text-ink/75'}`}>{WEEKDAYS_SHORT[day.weekday]}</span>
                    {day.isDayOff ? (
                      <span className="text-ink/35">Folga</span>
                    ) : (
                      <span className="text-right text-ink/60">
                        {day.startTime} – {day.endTime}
                        {day.breakStart && day.breakEnd ? <span className="block text-[11px] text-ink/35">Pausa {day.breakStart} – {day.breakEnd}</span> : null}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          </SectionCard>

          <SectionCard title="Avaliações recebidas" description="Comentários dos clientes sobre os seus atendimentos." actions={<span className="rounded-full bg-ink/[0.05] px-2.5 py-1 text-[11.5px] font-bold text-ink/60">{reviews.length}</span>} bodyClassName="p-0">
            {reviews.length === 0 ? (
              <p className="px-5 py-8 text-center text-[13px] text-ink/45">Nenhuma avaliação recebida ainda.</p>
            ) : (
              <>
                {rating.total > 0 ? (
                  <div className="flex flex-wrap items-center gap-3 border-b border-ink/[0.06] bg-bone/40 px-5 py-3">
                    <span className="text-[22px] font-semibold tracking-[-0.03em] text-ink">{rating.avgRating.toFixed(2)}</span>
                    <Stars value={Math.round(rating.avgRating)} />
                    <span className="text-[12px] text-ink/50">Experiência geral {rating.avgRating.toFixed(2)} · profissional {rating.avgBarberRating.toFixed(2)} · {rating.total} avaliaç{rating.total === 1 ? 'ão' : 'ões'} visíve{rating.total === 1 ? 'l' : 'is'}</span>
                  </div>
                ) : null}
                <ul className="max-h-[420px] divide-y divide-ink/[0.06] overflow-y-auto">
                  {reviews.map((review) => (
                    <li key={review.id} className={`px-5 py-4 ${!review.visible ? 'bg-bone/40' : ''}`}>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <Stars value={review.rating} />
                        <span className="text-[11.5px] text-ink/45">{formatDateLong(review.createdAt, tz)}</span>
                      </div>
                      <p className="mt-1 text-[12px] text-ink/50">{review.clientDisplay} · {review.serviceName} · profissional: <strong className="font-semibold text-ink/70">{review.barberRating}/5</strong></p>
                      {review.comment ? <p className="mt-2 text-[13px] leading-relaxed text-ink/70">“{review.comment}”</p> : null}
                      {!review.visible ? <p className="mt-2 text-[11.5px] font-semibold text-amber-700">Comentário ocultado pela moderação.</p> : null}
                      {review.reply ? (
                        <div className="mt-2.5 border-l-2 border-copper pl-3">
                          <p className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-copper-deep">Resposta da barbearia</p>
                          <p className="mt-1 text-[12.5px] leading-relaxed text-ink/65">{review.reply}</p>
                        </div>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </SectionCard>
        </div>

        <div className="space-y-5">
          <SectionCard title="Foto e galeria" description="Sua foto principal também pode ser escolhida entre as fotos da galeria." bodyClassName="p-5">
            <div className="flex items-center gap-3">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-copper/10 text-copper-deep"><Camera className="h-[17px] w-[17px]" strokeWidth={1.9} /></span>
              <p className="text-[12.5px] leading-relaxed text-ink/55">
                Envie fotos dos seus trabalhos, destaque as melhores e defina a foto principal em <strong className="font-semibold text-ink/75">Minha Galeria</strong>.
              </p>
            </div>
            <Button href="/barber/galeria" variant="outline-dark" size="sm" className="mt-4 w-full">Abrir minha galeria</Button>
          </SectionCard>

          <form onSubmit={handlePasswordSubmit} noValidate className="admin-surface h-fit p-5">
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-ink text-paper"><KeyRound className="h-[17px] w-[17px]" strokeWidth={1.9} /></span>
              <div>
                <h2 className="text-[15px] font-semibold tracking-[-0.02em] text-ink">Alterar senha</h2>
                <p className="text-[11.5px] text-ink/45">Atualize a senha de acesso à sua área.</p>
              </div>
            </div>
            <div className="mt-4 space-y-3.5">
              <div>
                <label htmlFor="barber-pwd-current" className="field-label">Senha atual</label>
                <input
                  id="barber-pwd-current"
                  type="password"
                  autoComplete="current-password"
                  value={pwd.current}
                  onChange={(e) => setPwd((p) => ({ ...p, current: e.target.value }))}
                  className="field-input"
                  aria-invalid={Boolean(pwdErrors.current)}
                />
                {pwdErrors.current ? <p className="mt-1.5 text-[12px] font-medium text-red-600">{pwdErrors.current}</p> : null}
              </div>
              <div>
                <label htmlFor="barber-pwd-next" className="field-label">Nova senha</label>
                <input
                  id="barber-pwd-next"
                  type="password"
                  autoComplete="new-password"
                  value={pwd.next}
                  onChange={(e) => setPwd((p) => ({ ...p, next: e.target.value }))}
                  className="field-input"
                  aria-invalid={Boolean(pwdErrors.next)}
                />
                {pwdErrors.next ? <p className="mt-1.5 text-[12px] font-medium text-red-600">{pwdErrors.next}</p> : (
                  <p className="mt-1.5 text-[11.5px] text-ink/40">Mínimo de 8 caracteres, com letras e números.</p>
                )}
              </div>
              <div>
                <label htmlFor="barber-pwd-confirm" className="field-label">Confirmar nova senha</label>
                <input
                  id="barber-pwd-confirm"
                  type="password"
                  autoComplete="new-password"
                  value={pwd.confirm}
                  onChange={(e) => setPwd((p) => ({ ...p, confirm: e.target.value }))}
                  className="field-input"
                  aria-invalid={Boolean(pwdErrors.confirm)}
                />
                {pwdErrors.confirm ? <p className="mt-1.5 text-[12px] font-medium text-red-600">{pwdErrors.confirm}</p> : null}
              </div>
            </div>
            {pwdError ? <div className="mt-3"><FormError message={pwdError} /></div> : null}
            <Button type="submit" variant="dark" disabled={pwdSaving} className="mt-5 w-full">
              {pwdSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}
              {pwdSaving ? 'Alterando…' : 'Alterar senha'}
            </Button>
            <p className="mt-4 text-[11.5px] leading-relaxed text-ink/40">
              Esqueceu a senha? Encerre a sessão e use “Esqueci minha senha” na tela de login com o seu e-mail.
            </p>
          </form>
        </div>
      </div>
    </>
  );
}
