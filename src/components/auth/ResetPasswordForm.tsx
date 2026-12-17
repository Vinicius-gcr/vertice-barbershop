'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { AlertCircle, ArrowLeft, CheckCircle2, Eye, EyeOff, KeyRound, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { ApiClientError, apiFetch } from '@/lib/client-api';

type Props = { token: string | null };

export function ResetPasswordForm({ token }: Props) {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [show, setShow] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [tokenInvalid, setTokenInvalid] = useState(!token || token.length < 20);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (loading || !token) return;
    setError(null);
    const next: Record<string, string> = {};
    if (password.length < 8 || !/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
      next.password = 'A senha deve ter ao menos 8 caracteres, com letras e números.';
    }
    if (confirm !== password) next.confirm = 'As senhas não coincidem.';
    if (Object.keys(next).length > 0) {
      setErrors(next);
      return;
    }
    setErrors({});
    setLoading(true);
    try {
      await apiFetch('/api/auth/reset-password', { method: 'POST', body: { token, password } });
      setDone(true);
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.code === 'INVALID_RESET_TOKEN') {
          setTokenInvalid(true);
        } else if (err.status === 429) {
          setError('Muitas tentativas em pouco tempo. Aguarde alguns minutos e tente novamente.');
        } else {
          setError(err.message);
          const mapped: Record<string, string> = {};
          for (const [key, value] of Object.entries(err.fieldErrors)) {
            if (key === 'password') mapped.password = value;
            else if (key === 'token') setTokenInvalid(true);
          }
          setErrors(mapped);
        }
      } else {
        setError('Não foi possível redefinir a senha agora. Tente novamente.');
      }
    } finally {
      setLoading(false);
    }
  }

  if (done) {
    return (
      <div>
        <div className="flex items-start gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3.5 text-[13px] leading-relaxed text-emerald-800">
          <CheckCircle2 className="mt-0.5 h-[18px] w-[18px] shrink-0" />
          <div>
            <p className="font-semibold">Senha redefinida com sucesso</p>
            <p className="mt-1 text-emerald-700/85">Por segurança, encerramos as sessões antigas. Entre novamente com sua nova senha.</p>
          </div>
        </div>
        <Button href="/entrar" variant="dark" size="lg" className="mt-6 w-full">
          Ir para o login
        </Button>
      </div>
    );
  }

  if (tokenInvalid) {
    return (
      <div>
        <div role="alert" className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3.5 text-[13px] leading-relaxed text-amber-900">
          <AlertCircle className="mt-0.5 h-[18px] w-[18px] shrink-0" />
          <div>
            <p className="font-semibold">Link inválido ou expirado</p>
            <p className="mt-1 text-amber-800/85">Os links de redefinição valem por 30 minutos e só podem ser usados uma vez. Solicite um novo link.</p>
          </div>
        </div>
        <Button href="/esqueci-senha" variant="dark" size="lg" className="mt-6 w-full">
          Solicitar novo link
        </Button>
        <Link href="/entrar" className="mt-5 inline-flex items-center gap-2 text-[13px] font-semibold text-ink/70 transition-colors hover:text-ink">
          <ArrowLeft className="h-4 w-4" /> Voltar para o login
        </Link>
      </div>
    );
  }

  return (
    <div>
      <form onSubmit={handleSubmit} noValidate className="space-y-5">
        <div>
          <label htmlFor="reset-password" className="field-label">Nova senha</label>
          <div className="relative">
            <input
              id="reset-password"
              type={show ? 'text' : 'password'}
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Mínimo de 8 caracteres"
              className="field-input !pr-12"
              aria-invalid={Boolean(errors.password)}
              autoFocus
            />
            <button
              type="button"
              onClick={() => setShow((v) => !v)}
              aria-label={show ? 'Ocultar senha' : 'Mostrar senha'}
              className="absolute right-3.5 top-1/2 -translate-y-1/2 text-ink/40 transition-colors hover:text-ink"
            >
              {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
          {errors.password ? <p className="mt-1.5 text-[12px] font-medium text-red-600" role="alert">{errors.password}</p> : (
            <p className="mt-1.5 text-[11.5px] text-ink/40">Use ao menos 8 caracteres, combinando letras e números.</p>
          )}
        </div>
        <div>
          <label htmlFor="reset-confirm" className="field-label">Confirmar nova senha</label>
          <input
            id="reset-confirm"
            type={show ? 'text' : 'password'}
            autoComplete="new-password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            placeholder="Repita a nova senha"
            className="field-input"
            aria-invalid={Boolean(errors.confirm)}
          />
          {errors.confirm ? <p className="mt-1.5 text-[12px] font-medium text-red-600" role="alert">{errors.confirm}</p> : null}
        </div>

        {error ? (
          <div role="alert" className="flex items-start gap-2.5 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-[12.5px] font-medium leading-relaxed text-red-700">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> {error}
          </div>
        ) : null}

        <Button type="submit" size="lg" disabled={loading} className="w-full">
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}
          {loading ? 'Salvando…' : 'Definir nova senha'}
        </Button>
      </form>
      <Link href="/entrar" className="mt-5 inline-flex items-center gap-2 text-[13px] font-semibold text-ink/70 transition-colors hover:text-ink">
        <ArrowLeft className="h-4 w-4" /> Voltar para o login
      </Link>
    </div>
  );
}
