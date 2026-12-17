'use client';

import { useEffect, useState } from 'react';
import { Loader2, Wallet } from 'lucide-react';
import { toast } from 'sonner';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Field, FormError } from '@/components/admin/AdminUI';
import { ApiClientError, apiFetch } from '@/lib/client-api';
import { PAYMENT_METHOD_LABELS, formatBRL, formatDateTime } from '@/lib/format';

export type PayableAppointment = {
  id: string;
  code: string;
  clientName: string;
  serviceName: string;
  barberName?: string;
  priceCents: number;
  startsAt: string;
};

type PaymentModalProps = {
  open: boolean;
  onClose: () => void;
  appointment: PayableAppointment | null;
  timezone?: string;
  onPaid: () => void;
};

const METHODS = ['pix', 'cash', 'credit_card', 'debit_card', 'other'] as const;

function centsToInput(cents: number) {
  return (cents / 100).toFixed(2).replace('.', ',');
}

function parseCents(value: string) {
  const normalized = value.replace(/\./g, '').replace(',', '.').trim();
  if (!normalized) return NaN;
  return Math.round(Number(normalized) * 100);
}

export function PaymentModal({ open, onClose, appointment, timezone, onPaid }: PaymentModalProps) {
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<(typeof METHODS)[number]>('pix');
  const [paidAt, setPaidAt] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open && appointment) {
      setAmount(centsToInput(appointment.priceCents));
      setMethod('pix');
      setPaidAt('');
      setNotes('');
      setError(null);
    }
  }, [open, appointment]);

  async function handleSubmit() {
    if (!appointment) return;
    setError(null);
    const amountCents = parseCents(amount);
    if (!Number.isFinite(amountCents) || amountCents < 1) {
      setError('Informe um valor válido maior que zero.');
      return;
    }
    if (amountCents > 10_000_000) {
      setError('O valor máximo permitido é R$ 100.000,00.');
      return;
    }
    if (paidAt && Number.isNaN(new Date(paidAt).getTime())) {
      setError('Data de pagamento inválida.');
      return;
    }
    setSaving(true);
    try {
      await apiFetch('/api/payments', {
        method: 'POST',
        body: {
          appointmentId: appointment.id,
          amountCents,
          method,
          notes: notes.trim() || null,
          ...(paidAt ? { paidAt: new Date(paidAt).toISOString() } : {}),
        },
      });
      toast.success('Pagamento registrado. O valor entrou no faturamento confirmado.');
      onPaid();
      onClose();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setError(err.fieldErrors.amountCents || err.fieldErrors.paidAt || err.message);
      } else {
        setError('Não foi possível registrar o pagamento.');
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!saving) onClose();
      }}
      title="Registrar pagamento"
      description="O valor só entra no faturamento depois que este registro é salvo."
      size="sm"
      footer={
        <>
          <Button type="button" variant="ghost" onClick={onClose} disabled={saving}>Cancelar</Button>
          <Button type="button" onClick={() => void handleSubmit()} disabled={saving || !appointment}>
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wallet className="h-4 w-4" />}
            Confirmar pagamento
          </Button>
        </>
      }
    >
      {appointment ? (
        <div className="space-y-4">
          <div className="rounded-xl border border-ink/[0.08] bg-bone/50 px-4 py-3">
            <p className="text-[13px] font-semibold text-ink">{appointment.clientName}</p>
            <p className="mt-0.5 text-[12px] text-ink/55">
              {appointment.serviceName}{appointment.barberName ? ` · ${appointment.barberName}` : ''}
            </p>
            <p className="mt-1 text-[11.5px] text-ink/45">
              Código {appointment.code} · {formatDateTime(appointment.startsAt, timezone)} · valor do serviço {formatBRL(appointment.priceCents)}
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <Field label="Valor recebido (R$)" htmlFor="pay-amount">
              <input
                id="pay-amount"
                inputMode="decimal"
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                className="field-input"
                placeholder="0,00"
                autoComplete="off"
              />
            </Field>
            <Field label="Forma de pagamento" htmlFor="pay-method">
              <select id="pay-method" value={method} onChange={(event) => setMethod(event.target.value as (typeof METHODS)[number])} className="field-input">
                {METHODS.map((key) => (
                  <option key={key} value={key}>{PAYMENT_METHOD_LABELS[key]}</option>
                ))}
              </select>
            </Field>
          </div>

          <Field label="Data e hora do pagamento (opcional)" htmlFor="pay-date" hint="Se vazio, usa o momento atual do servidor.">
            <input
              id="pay-date"
              type="datetime-local"
              value={paidAt}
              onChange={(event) => setPaidAt(event.target.value)}
              className="field-input"
            />
          </Field>

          <Field label="Observação (opcional)" htmlFor="pay-notes">
            <input
              id="pay-notes"
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              maxLength={300}
              className="field-input"
              placeholder="Ex.: pagamento em dinheiro com troco"
            />
          </Field>

          <FormError message={error} />
        </div>
      ) : null}
    </Modal>
  );
}
