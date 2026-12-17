'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { AlertCircle, ArrowLeft, CheckCircle2, Loader2, MailCheck, Send } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { ApiClientError, apiFetch } from '@/lib/client-api';

type Props = { initialEmail?: string };

export function ForgotPasswordForm({ initialEmail = '' }: Props) {
  const [email, setEmail] = useState(initialEmail);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [devResetUrl, setDevResetUrl] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (loading) return;
    setError(null);
    setFieldError(null);
    const value = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value)) {
      setFieldError('Informe um e-mail válido.');
      return;
    }
    setLoading(true);
    try {
      const result = await apiFetch<{ requested: boolean; resetUrl?: string }>('/api/auth/forgot-password', {
        method: 'POST',
        body: { email: value },
      });
      setSent(true);
      setDevResetUrl(result.resetUrl ?? null);
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.code === 'EMAIL_NOT_FOUND' && Object.keys(err.fieldErrors).length > 0) {
          setFieldError(err.fieldErrors.email ?? err.message);
        } else if (err.status === 429) {
          setError('Muitas tentativas em pouco tempo. Aguarde alguns minutos e tente novamente.');
        } else {
          setError(err.message);
          if (err.fieldErrors.email) setFieldError(err.fieldErrors.email);
        }
      } else {
        setError('Não foi possível enviar o link agora. Tente novamente.');
      }
    } finally {
      setLoading(false);
    }
  }

  if (sent) {
    return (
      <div>
        <div className="flex items-start gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3.5 text-[13px] leading-relaxed text-emerald-800">
          <CheckCircle2 className="mt-0.5 h-[18px] w-[18px] shrink-0" />
          <div>
            <p className="font-semibold">Verifique seu e-mail</p>
            <p className="mt-1 text-emerald-700/85">
              Se existir uma conta com este e-mail, enviaremos um link para redefinir sua senha, válido por 30 minutos.
            </p>
          </div>
        </div>
        {devResetUrl ? (
          <div className="mt-4 rounded-2xl border border-dashed border-copper/50 bg-copper/[0.07] p-4">
            <p className="text-[10.5px] font-bold uppercase tracking-[0.16em] text-copper-deep">Ambiente de desenvolvimento</p>
            <p className="mt-1.5 text-[12px] leading-relaxed text-ink/60">
              O envio de e-mails transacionais não está configurado neste ambiente. Use o link abaixo para continuar:
            </p>
            <Link href={devResetUrl.replace(/^https?:\/\/[^/]+/, '')} className="mt-2 inline-block break-all text-[12px] font-semibold text-copper-deep underline underline-offset-2">
              {devResetUrl}
            </Link>
          </div>
        ) : null}
        <p className="mt-4 text-[12.5px] leading-relaxed text-ink/50">
          Não recebeu? Confira a caixa de spam ou tente novamente em alguns minutos. Por segurança, não informamos se um e-mail está cadastrado.
        </p>
        <Link href="/entrar" className="mt-6 inline-flex items-center gap-2 text-[13px] font-semibold text-ink/70 transition-colors hover:text-ink">
          <ArrowLeft className="h-4 w-4" /> Voltar para o login
        </Link>
      </div>
    );
  }

  return (
    <div>
      <form onSubmit={handleSubmit} noValidate className="space-y-5">
        <div>
          <label htmlFor="forgot-email" className="field-label">E-mail da conta</label>
          <input
            id="forgot-email"
            type="email"
            autoComplete="email"
            inputMode="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="voce@email.com"
            className="field-input"
            aria-invalid={Boolean(fieldError)}
            autoFocus
          />
          {fieldError ? <p className="mt-1.5 text-[12px] font-medium text-red-600" role="alert">{fieldError}</p> : (
            <p className="mt-1.5 text-[11.5px] text-ink/40">Enviaremos um link seguro para você criar uma nova senha.</p>
          )}
        </div>

        {error ? (
          <div role="alert" className="flex items-start gap-2.5 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-[12.5px] font-medium leading-relaxed text-red-700">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> {error}
          </div>
        ) : null}

        <Button type="submit" size="lg" disabled={loading} className="w-full">
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          {loading ? 'Enviando…' : 'Enviar link de redefinição'}
        </Button>
      </form>

      <div className="mt-6 flex items-center gap-2 text-[12px] text-ink/45">
        <MailCheck className="h-4 w-4" /> O link expira em 30 minutos e só pode ser usado uma vez.
      </div>
      <Link href="/entrar" className="mt-5 inline-flex items-center gap-2 text-[13px] font-semibold text-ink/70 transition-colors hover:text-ink">
        <ArrowLeft className="h-4 w-4" /> Voltar para o login
      </Link>
    </div>
  );
}
