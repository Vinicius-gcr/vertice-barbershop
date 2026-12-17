'use client';

import { useState, type FormEvent } from 'react';
import { AlertCircle, KeyRound, Loader2, ShieldCheck, User } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/Button';
import { ApiClientError, apiFetch } from '@/lib/client-api';
import { formatPhoneInput } from '@/lib/format';

export type ClientPrefs = { emailReminders: boolean; whatsappReminders: boolean; promotions: boolean; publicReviews: boolean };
type ProfileUser = { name: string; email: string; phone: string | null };

type Props = {
  user: ProfileUser;
  prefs: ClientPrefs;
  onSaved: (user: ProfileUser, prefs: ClientPrefs) => void;
};

const PREF_FIELDS: Array<{ key: keyof ClientPrefs; apiKey: string; label: string; description: string }> = [
  { key: 'emailReminders', apiKey: 'prefEmailReminders', label: 'Lembretes por e-mail', description: 'Receba avisos de confirmação e lembrete dos seus agendamentos por e-mail.' },
  { key: 'whatsappReminders', apiKey: 'prefWhatsappReminders', label: 'Lembretes por WhatsApp', description: 'Receba lembretes dos seus horários no número de telefone cadastrado.' },
  { key: 'promotions', apiKey: 'prefPromotions', label: 'Novidades e promoções', description: 'Quero saber sobre campanhas, serviços novos e vantagens do clube de fidelidade.' },
  { key: 'publicReviews', apiKey: 'prefPublicReviews', label: 'Exibir meu nome nas avaliações públicas', description: 'Quando desativado, seus comentários aparecem na página inicial como "Cliente Vértice".' },
];

export function ProfileTab({ user: initialUser, prefs: initialPrefs, onSaved }: Props) {
  const [profile, setProfile] = useState({
    name: initialUser.name,
    email: initialUser.email,
    phone: initialUser.phone ? formatPhoneInput(initialUser.phone) : '',
  });
  const [prefs, setPrefs] = useState<ClientPrefs>(initialPrefs);
  const [profileErrors, setProfileErrors] = useState<Record<string, string>>({});
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileSaving, setProfileSaving] = useState(false);

  const [pwd, setPwd] = useState({ current: '', next: '', confirm: '' });
  const [pwdErrors, setPwdErrors] = useState<Record<string, string>>({});
  const [pwdError, setPwdError] = useState<string | null>(null);
  const [pwdSaving, setPwdSaving] = useState(false);

  async function handleProfileSubmit(event: FormEvent) {
    event.preventDefault();
    if (profileSaving) return;
    setProfileError(null);
    const errors: Record<string, string> = {};
    if (profile.name.trim().length < 2) errors.name = 'Informe seu nome completo.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(profile.email.trim())) errors.email = 'Informe um e-mail válido.';
    const digits = profile.phone.replace(/\D/g, '');
    if (digits.length !== 10 && digits.length !== 11) errors.phone = 'Informe um telefone válido com DDD.';
    if (Object.keys(errors).length > 0) {
      setProfileErrors(errors);
      return;
    }
    setProfileErrors({});
    setProfileSaving(true);
    try {
      const result = await apiFetch<{ user: ProfileUser & { prefs: ClientPrefs } }>('/api/account/profile', {
        method: 'PATCH',
        body: {
          name: profile.name.trim(),
          email: profile.email.trim(),
          phone: profile.phone,
          prefEmailReminders: prefs.emailReminders,
          prefWhatsappReminders: prefs.whatsappReminders,
          prefPromotions: prefs.promotions,
          prefPublicReviews: prefs.publicReviews,
        },
      });
      const updated = { name: result.user.name, email: result.user.email, phone: result.user.phone };
      setProfile({ name: updated.name, email: updated.email, phone: updated.phone ? formatPhoneInput(updated.phone) : '' });
      setPrefs(result.user.prefs);
      onSaved(updated, result.user.prefs);
      toast.success('Dados atualizados.');
    } catch (error) {
      if (error instanceof ApiClientError) {
        setProfileError(error.message);
        if (Object.keys(error.fieldErrors).length > 0) setProfileErrors(error.fieldErrors);
      } else {
        setProfileError('Não foi possível salvar agora. Tente novamente.');
      }
    } finally {
      setProfileSaving(false);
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
      await apiFetch('/api/account/password', {
        method: 'POST',
        body: { currentPassword: pwd.current, newPassword: pwd.next },
      });
      toast.success('Senha alterada.');
      setPwd({ current: '', next: '', confirm: '' });
    } catch (error) {
      if (error instanceof ApiClientError) {
        setPwdError(error.message);
        const mapped: Record<string, string> = {};
        for (const [key, value] of Object.entries(error.fieldErrors)) {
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

  return (
    <div className="grid gap-6 xl:grid-cols-2">
      <form onSubmit={handleProfileSubmit} noValidate className="rounded-[26px] border border-ink/10 bg-white/60 p-6 sm:p-7">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-ink text-paper"><User className="h-4 w-4" /></span>
          <div>
            <h2 className="text-[18px] font-semibold tracking-[-0.025em] text-ink">Dados pessoais</h2>
            <p className="text-[12px] text-ink/45">Usados nas suas reservas, confirmações e no programa de fidelidade.</p>
          </div>
        </div>
        <div className="mt-6 space-y-4">
          <div>
            <label htmlFor="acc-name" className="field-label">Nome completo</label>
            <input
              id="acc-name"
              type="text"
              autoComplete="name"
              value={profile.name}
              onChange={(e) => setProfile((p) => ({ ...p, name: e.target.value }))}
              className="field-input"
              aria-invalid={Boolean(profileErrors.name)}
            />
            {profileErrors.name ? <p className="mt-1.5 text-[12px] font-medium text-red-600">{profileErrors.name}</p> : null}
          </div>
          <div>
            <label htmlFor="acc-email" className="field-label">E-mail de acesso</label>
            <input
              id="acc-email"
              type="email"
              autoComplete="email"
              inputMode="email"
              value={profile.email}
              onChange={(e) => setProfile((p) => ({ ...p, email: e.target.value }))}
              className="field-input"
              aria-invalid={Boolean(profileErrors.email)}
            />
            {profileErrors.email ? <p className="mt-1.5 text-[12px] font-medium text-red-600">{profileErrors.email}</p> : (
              <p className="mt-1.5 text-[11.5px] text-ink/40">Este e-mail é usado para entrar na sua conta e recuperar a senha.</p>
            )}
          </div>
          <div>
            <label htmlFor="acc-phone" className="field-label">Telefone / WhatsApp</label>
            <input
              id="acc-phone"
              type="tel"
              autoComplete="tel"
              inputMode="numeric"
              value={profile.phone}
              onChange={(e) => setProfile((p) => ({ ...p, phone: formatPhoneInput(e.target.value) }))}
              className="field-input"
              aria-invalid={Boolean(profileErrors.phone)}
            />
            {profileErrors.phone ? <p className="mt-1.5 text-[12px] font-medium text-red-600">{profileErrors.phone}</p> : null}
          </div>
        </div>

        <div className="mt-7 border-t border-ink/8 pt-6">
          <h3 className="text-[14px] font-semibold tracking-[-0.015em] text-ink">Preferências de comunicação</h3>
          <div className="mt-3 space-y-2.5">
            {PREF_FIELDS.map((field) => (
              <label
                key={field.key}
                htmlFor={`pref-${field.key}`}
                className="flex cursor-pointer items-start justify-between gap-4 rounded-2xl border border-ink/10 bg-bone/50 px-4 py-3 transition-colors hover:border-ink/25"
              >
                <span className="min-w-0">
                  <span className="block text-[13px] font-semibold text-ink">{field.label}</span>
                  <span className="mt-0.5 block text-[11.5px] leading-relaxed text-ink/50">{field.description}</span>
                </span>
                <input
                  id={`pref-${field.key}`}
                  type="checkbox"
                  checked={prefs[field.key]}
                  onChange={(e) => setPrefs((p) => ({ ...p, [field.key]: e.target.checked }))}
                  className="mt-0.5 h-5 w-5 shrink-0 cursor-pointer accent-[#111214]"
                />
              </label>
            ))}
          </div>
        </div>

        {profileError ? (
          <p role="alert" className="mt-4 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-[12.5px] font-medium text-red-700">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> {profileError}
          </p>
        ) : null}
        <Button type="submit" variant="dark" disabled={profileSaving} className="mt-6">
          {profileSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          {profileSaving ? 'Salvando…' : 'Salvar alterações'}
        </Button>
        <p className="mt-4 flex items-start gap-2 text-[11.5px] leading-relaxed text-ink/40">
          <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          Você só pode alterar os seus próprios dados. Informações administrativas e de terceiros são protegidas pelo servidor (LGPD).
        </p>
      </form>

      <div className="space-y-6">
        <form onSubmit={handlePasswordSubmit} noValidate className="rounded-[26px] border border-ink/10 bg-white/60 p-6 sm:p-7">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-ink text-paper"><KeyRound className="h-4 w-4" /></span>
            <div>
              <h2 className="text-[18px] font-semibold tracking-[-0.025em] text-ink">Alterar senha</h2>
              <p className="text-[12px] text-ink/45">Use uma senha forte e só sua.</p>
            </div>
          </div>
          <div className="mt-6 space-y-4">
            <div>
              <label htmlFor="pwd-current" className="field-label">Senha atual</label>
              <input
                id="pwd-current"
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
              <label htmlFor="pwd-next" className="field-label">Nova senha</label>
              <input
                id="pwd-next"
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
              <label htmlFor="pwd-confirm" className="field-label">Confirmar nova senha</label>
              <input
                id="pwd-confirm"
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
          {pwdError ? (
            <p role="alert" className="mt-4 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-[12.5px] font-medium text-red-700">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> {pwdError}
            </p>
          ) : null}
          <Button type="submit" variant="dark" disabled={pwdSaving} className="mt-6">
            {pwdSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}
            {pwdSaving ? 'Alterando…' : 'Alterar senha'}
          </Button>
        </form>

        <div className="rounded-[26px] border border-ink/10 bg-bone/60 p-6 text-[12.5px] leading-relaxed text-ink/55">
          <p className="text-[13px] font-semibold text-ink">Privacidade dos seus dados</p>
          <p className="mt-1.5">
            Seus dados são usados apenas para operar sua conta, seus agendamentos e o programa de fidelidade. Você pode solicitar a exclusão da conta
            a qualquer momento com a equipe da barbearia. Saiba mais na nossa página de privacidade.
          </p>
        </div>
      </div>
    </div>
  );
}
