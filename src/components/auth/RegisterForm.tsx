'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { AlertCircle, Eye, EyeOff, Loader2, UserPlus } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/Button';
import { ApiClientError, apiFetch } from '@/lib/client-api';
import { formatPhoneInput } from '@/lib/format';

type Props = {
  nextPath?: string;
};

export function RegisterForm({ nextPath }: Props) {
  const router = useRouter();
  const [form, setForm] = useState({ name: '', email: '', phone: '', password: '', confirm: '' });
  const [showPassword, setShowPassword] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  function update(key: keyof typeof form, value: string) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (loading) return;
    setError(null);
    const errors: Record<string, string> = {};
    if (form.name.trim().length < 2) errors.name = 'Informe seu nome completo.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(form.email.trim())) errors.email = 'Informe um e-mail válido.';
    const digits = form.phone.replace(/\D/g, '');
    if (digits.length !== 10 && digits.length !== 11) errors.phone = 'Informe um telefone válido com DDD.';
    if (form.password.length < 8 || !/[A-Za-z]/.test(form.password) || !/[0-9]/.test(form.password)) {
      errors.password = 'A senha deve ter ao menos 8 caracteres, com letras e números.';
    }
    if (form.confirm !== form.password) errors.confirm = 'As senhas não coincidem.';
    if (!accepted) errors.terms = 'É necessário aceitar a Política de Privacidade.';
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setError('Confira os campos destacados.');
      return;
    }

    setFieldErrors({});
    setLoading(true);
    try {
      const result = await apiFetch<{ user: { name: string } }>('/api/auth/register', {
        method: 'POST',
        body: {
          name: form.name.trim(),
          email: form.email.trim(),
          phone: form.phone,
          password: form.password,
        },
      });
      toast.success(`Conta criada. Bem-vindo, ${result.user.name.split(' ')[0]}!`);
      const destination = nextPath && nextPath.startsWith('/') && !nextPath.startsWith('//') ? nextPath : '/minha-conta';
      router.push(destination);
      router.refresh();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setError(err.message);
        if (Object.keys(err.fieldErrors).length > 0) setFieldErrors(err.fieldErrors);
      } else {
        setError('Não foi possível criar sua conta agora. Tente novamente.');
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      <div>
        <label htmlFor="reg-name" className="field-label">Nome completo</label>
        <input
          id="reg-name"
          type="text"
          autoComplete="name"
          value={form.name}
          onChange={(e) => update('name', e.target.value)}
          placeholder="Como quer ser chamado?"
          className="field-input"
          aria-invalid={Boolean(fieldErrors.name)}
        />
        {fieldErrors.name ? <p className="mt-1.5 text-[12px] font-medium text-red-600" role="alert">{fieldErrors.name}</p> : null}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="reg-email" className="field-label">E-mail</label>
          <input
            id="reg-email"
            type="email"
            autoComplete="email"
            inputMode="email"
            value={form.email}
            onChange={(e) => update('email', e.target.value)}
            placeholder="voce@email.com"
            className="field-input"
            aria-invalid={Boolean(fieldErrors.email)}
          />
          {fieldErrors.email ? <p className="mt-1.5 text-[12px] font-medium text-red-600" role="alert">{fieldErrors.email}</p> : null}
        </div>
        <div>
          <label htmlFor="reg-phone" className="field-label">Telefone / WhatsApp</label>
          <input
            id="reg-phone"
            type="tel"
            autoComplete="tel"
            inputMode="numeric"
            value={form.phone}
            onChange={(e) => update('phone', formatPhoneInput(e.target.value))}
            placeholder="(11) 99999-9999"
            className="field-input"
            aria-invalid={Boolean(fieldErrors.phone)}
          />
          {fieldErrors.phone ? <p className="mt-1.5 text-[12px] font-medium text-red-600" role="alert">{fieldErrors.phone}</p> : null}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="reg-password" className="field-label">Senha</label>
          <div className="relative">
            <input
              id="reg-password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              value={form.password}
              onChange={(e) => update('password', e.target.value)}
              placeholder="Mín. 8 caracteres"
              className="field-input !pr-11"
              aria-invalid={Boolean(fieldErrors.password)}
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
              className="absolute right-3.5 top-1/2 -translate-y-1/2 text-ink/40 transition-colors hover:text-ink"
            >
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
          {fieldErrors.password ? <p className="mt-1.5 text-[12px] font-medium text-red-600" role="alert">{fieldErrors.password}</p> : (
            <p className="mt-1.5 text-[11.5px] text-ink/40">Use letras e números, com pelo menos 8 caracteres.</p>
          )}
        </div>
        <div>
          <label htmlFor="reg-confirm" className="field-label">Confirmar senha</label>
          <input
            id="reg-confirm"
            type={showPassword ? 'text' : 'password'}
            autoComplete="new-password"
            value={form.confirm}
            onChange={(e) => update('confirm', e.target.value)}
            placeholder="Repita a senha"
            className="field-input"
            aria-invalid={Boolean(fieldErrors.confirm)}
          />
          {fieldErrors.confirm ? <p className="mt-1.5 text-[12px] font-medium text-red-600" role="alert">{fieldErrors.confirm}</p> : null}
        </div>
      </div>

      <div>
        <label className="flex cursor-pointer items-start gap-2.5 text-[12.5px] leading-relaxed text-ink/60">
          <input
            type="checkbox"
            checked={accepted}
            onChange={(e) => setAccepted(e.target.checked)}
            className="mt-0.5 h-4 w-4 shrink-0 rounded border-ink/25 accent-ink"
          />
          <span>
            Li e aceito a{' '}
            <Link href="/privacidade" target="_blank" className="font-semibold text-copper-deep underline-offset-2 hover:underline">Política de Privacidade</Link>{' '}
            e autorizo o uso dos meus dados para gerenciar agendamentos nesta barbearia.
          </span>
        </label>
        {fieldErrors.terms ? <p className="mt-1.5 text-[12px] font-medium text-red-600" role="alert">{fieldErrors.terms}</p> : null}
      </div>

      {error ? (
        <div role="alert" className="flex items-start gap-2.5 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-[12.5px] font-medium leading-relaxed text-red-700">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> {error}
        </div>
      ) : null}

      <Button type="submit" size="lg" disabled={loading} className="w-full">
        {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />}
        {loading ? 'Criando sua conta…' : 'Criar minha conta'}
      </Button>
    </form>
  );
}
