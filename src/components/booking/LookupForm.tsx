'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { AlertCircle, ArrowRight, Loader2, Search } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { ApiClientError, apiFetch } from '@/lib/client-api';
import type { PublicBooking } from '@/types';

export function LookupForm() {
  const router = useRouter();
  const [code, setCode] = useState('');
  const [contact, setContact] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (loading) return;
    setError(null);
    const normalizedCode = code.trim().toUpperCase();
    if (!/^[A-Z0-9]{6,16}$/.test(normalizedCode)) {
      setError('Informe o código de 10 caracteres que aparece na confirmação da reserva.');
      return;
    }
    if (contact.trim().length < 5) {
      setError('Informe o e-mail ou telefone usado na reserva.');
      return;
    }
    setLoading(true);
    try {
      const result = await apiFetch<{ booking: PublicBooking }>('/api/bookings/lookup', {
        method: 'POST',
        body: { code: normalizedCode, contact: contact.trim() },
      });
      try {
        sessionStorage.setItem(`vertice_contact_${result.booking.code}`, contact.trim());
      } catch {
        // sem sessionStorage o contato será solicitado na próxima tela
      }
      router.push(`/agendamento/${result.booking.code}`);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Não foi possível consultar a reserva agora. Tente novamente.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-5">
      <div>
        <label htmlFor="lookup-code" className="field-label">Código da reserva</label>
        <input
          id="lookup-code"
          type="text"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 16))}
          placeholder="Ex.: 9F3A2C7B1D"
          maxLength={16}
          className="field-input !font-semibold !tracking-[0.16em]"
          aria-invalid={Boolean(error)}
        />
      </div>
      <div>
        <label htmlFor="lookup-contact" className="field-label">E-mail ou telefone usado na reserva</label>
        <input
          id="lookup-contact"
          type="text"
          autoComplete="email"
          value={contact}
          onChange={(e) => setContact(e.target.value)}
          placeholder="voce@email.com ou (11) 99999-9999"
          className="field-input"
        />
      </div>

      {error ? (
        <p role="alert" className="flex items-start gap-2 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-[12.5px] font-medium leading-relaxed text-red-700">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> {error}
        </p>
      ) : null}

      <Button type="submit" size="lg" disabled={loading} className="w-full">
        {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
        {loading ? 'Consultando reserva…' : 'Consultar reserva'}
        {!loading ? <ArrowRight className="h-4 w-4" /> : null}
      </Button>

      <p className="text-center text-[12px] leading-relaxed text-ink/45">
        Tem uma conta?{' '}
        <Link href="/entrar" className="font-semibold text-copper-deep underline-offset-2 hover:underline">Entre para ver todas as suas reservas</Link>
      </p>
    </form>
  );
}
