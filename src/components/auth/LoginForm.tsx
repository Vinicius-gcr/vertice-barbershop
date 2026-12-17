'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { AlertCircle, Eye, EyeOff, Loader2, LogIn } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/Button';
import { ApiClientError, apiFetch } from '@/lib/client-api';

type DemoAccount = { label: string; email: string; role: string };

type Props = {
  demoMode: boolean;
  demoAccounts: DemoAccount[];
  demoPassword: string;
  nextPath?: string;
};

const ROLE_HOME: Record<string, string> = {
  admin: '/admin',
  barber: '/barber',
  client: '/minha-conta',
};

function safeNext(nextPath?: string) {
  if (!nextPath) return '';
  if (!nextPath.startsWith('/') || nextPath.startsWith('//') || nextPath.startsWith('/entrar')) return '';
  return nextPath;
}

export function LoginForm({ demoMode, demoAccounts, demoPassword, nextPath }: Props) {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (loading) return;
    setError(null);
    setFieldErrors({});
    if (!email.trim() || !password) {
      setError('Informe seu e-mail e senha para entrar.');
      return;
    }
    setLoading(true);
    try {
      const result = await apiFetch<{ user: { name: string; role: string } }>('/api/auth/login', {
        method: 'POST',
        body: { email: email.trim(), password },
      });
      toast.success(`Bem-vindo, ${result.user.name.split(' ')[0]}!`);
      const destination = safeNext(nextPath) || ROLE_HOME[result.user.role] || '/';
      router.push(destination);
      router.refresh();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setError(err.message);
        if (Object.keys(err.fieldErrors).length > 0) setFieldErrors(err.fieldErrors);
      } else {
        setError('Não foi possível entrar agora. Tente novamente.');
      }
    } finally {
      setLoading(false);
    }
  }

  function fillDemo(account: DemoAccount) {
    setEmail(account.email);
    setPassword(demoPassword);
    setError(null);
    setFieldErrors({});
  }

  return (
    <div>
      <form onSubmit={handleSubmit} noValidate className="space-y-5">
        <div>
          <label htmlFor="login-email" className="field-label">E-mail</label>
          <input
            id="login-email"
            type="email"
            autoComplete="email"
            inputMode="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="voce@email.com"
            className="field-input"
            aria-invalid={Boolean(fieldErrors.email)}
          />
          {fieldErrors.email ? <p className="mt-1.5 text-[12px] font-medium text-red-600" role="alert">{fieldErrors.email}</p> : null}
        </div>

        <div>
          <div className="flex items-center justify-between">
            <label htmlFor="login-password" className="field-label">Senha</label>
            <Link
              href={email.trim() ? `/esqueci-senha?email=${encodeURIComponent(email.trim())}` : '/esqueci-senha'}
              className="mb-1.5 text-[12px] font-semibold text-copper-deep underline-offset-2 hover:underline"
            >
              Esqueci minha senha
            </Link>
          </div>
          <div className="relative">
            <input
              id="login-password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Sua senha"
              className="field-input !pr-12"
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
          {fieldErrors.password ? <p className="mt-1.5 text-[12px] font-medium text-red-600" role="alert">{fieldErrors.password}</p> : null}
        </div>

        {error ? (
          <div role="alert" className="flex items-start gap-2.5 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-[12.5px] font-medium leading-relaxed text-red-700">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> {error}
          </div>
        ) : null}

        <Button type="submit" size="lg" disabled={loading} className="w-full">
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <LogIn className="h-4 w-4" />}
          {loading ? 'Entrando…' : 'Entrar na minha conta'}
        </Button>
      </form>

      <p className="mt-6 text-center text-[13px] text-ink/55">
        Ainda não tem conta?{' '}
        <Link href={nextPath ? `/cadastro?next=${encodeURIComponent(nextPath)}` : '/cadastro'} className="font-semibold text-copper-deep underline-offset-2 hover:underline">
          Criar conta de cliente
        </Link>
      </p>

      {demoMode && demoAccounts.length > 0 ? (
        <div className="mt-8 rounded-2xl border border-dashed border-copper/45 bg-copper/[0.07] p-5">
          <div className="flex items-center justify-between gap-3">
            <p className="text-[10.5px] font-bold uppercase tracking-[0.18em] text-copper-deep">Ambiente de demonstração</p>
            <span className="rounded-full bg-ink px-2.5 py-0.5 text-[9.5px] font-bold uppercase tracking-[0.14em] text-paper">Demo</span>
          </div>
          <p className="mt-1.5 text-[12px] leading-relaxed text-ink/55">
            Dados fictícios para avaliação. Escolha um perfil para preencher as credenciais:
          </p>
          <div className="mt-3.5 space-y-2">
            {demoAccounts.map((account) => (
              <button
                key={account.email}
                type="button"
                onClick={() => fillDemo(account)}
                className="flex w-full items-center justify-between gap-3 rounded-xl border border-ink/10 bg-white/65 px-3.5 py-2.5 text-left transition-colors hover:border-ink/35 hover:bg-white"
              >
                <span className="min-w-0">
                  <span className="block text-[12.5px] font-semibold text-ink">{account.label}</span>
                  <span className="mt-0.5 block truncate text-[11.5px] text-ink/50">{account.email}</span>
                </span>
                <span className="shrink-0 text-[11px] font-bold text-copper-deep">Usar</span>
              </button>
            ))}
          </div>
          <p className="mt-3 text-[11px] text-ink/45">
            Senha de demonstração: <code className="rounded bg-ink/8 px-1.5 py-0.5 font-mono text-[11px] text-ink/75">{demoPassword}</code>
          </p>
        </div>
      ) : null}
    </div>
  );
}
