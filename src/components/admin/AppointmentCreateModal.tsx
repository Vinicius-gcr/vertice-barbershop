'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarDays, Check, Clock, Loader2, Search, UserRound, X } from 'lucide-react';
import { toast } from 'sonner';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Field, FormError, Toggle, useDebounced } from '@/components/admin/AdminUI';
import { ApiClientError, apiFetch } from '@/lib/client-api';
import {
  dateStrInTz, dateStrToLong, formatBRL, formatDuration, formatPhone, formatPhoneInput, initials,
} from '@/lib/format';
import type { AdminAppointment, AdminClient, AdminListResponse } from '@/types/admin';
import type { AvailabilityResult } from '@/types';
import {
  CLOSED_REASON_MESSAGES, activeBarbersForService, type BarberOption, type ServiceOption,
} from './appointment-options';

type CreateModalProps = {
  open: boolean;
  onClose: () => void;
  onCreated: (appointment: AdminAppointment) => void;
  services: ServiceOption[];
  barbers: BarberOption[];
  timezone: string;
  defaultDate?: string;
  defaultTime?: string;
};

const PERIODS: Array<{ key: 'morning' | 'afternoon' | 'evening'; label: string }> = [
  { key: 'morning', label: 'Manhã' },
  { key: 'afternoon', label: 'Tarde' },
  { key: 'evening', label: 'Noite' },
];

export function AppointmentCreateModal({
  open, onClose, onCreated, services, barbers, timezone, defaultDate, defaultTime,
}: CreateModalProps) {
  const activeServices = useMemo(() => services.filter((service) => service.active), [services]);

  const [serviceId, setServiceId] = useState('');
  const [barberId, setBarberId] = useState('');
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [availability, setAvailability] = useState<AvailabilityResult | null>(null);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [slotsError, setSlotsError] = useState<string | null>(null);

  const [clientMode, setClientMode] = useState<'new' | 'existing'>('new');
  const [clientId, setClientId] = useState('');
  const [selectedClient, setSelectedClient] = useState<AdminClient | null>(null);
  const [clientQuery, setClientQuery] = useState('');
  const debouncedClientQuery = useDebounced(clientQuery, 300);
  const [clientResults, setClientResults] = useState<AdminClient[] | null>(null);
  const [clientSearchLoading, setClientSearchLoading] = useState(false);
  const [clientName, setClientName] = useState('');
  const [clientEmail, setClientEmail] = useState('');
  const [clientPhone, setClientPhone] = useState('');

  const [notes, setNotes] = useState('');
  const [internalNotes, setInternalNotes] = useState('');
  const [confirm, setConfirm] = useState(true);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const todayStr = useMemo(() => dateStrInTz(new Date(), timezone), [timezone]);

  useEffect(() => {
    if (!open) return;
    setServiceId(activeServices.length === 1 ? activeServices[0].id : '');
    setBarberId('');
    setDate(defaultDate || todayStr);
    setTime(defaultTime || '');
    setAvailability(null);
    setSlotsError(null);
    setClientMode('new');
    setClientId('');
    setSelectedClient(null);
    setClientQuery('');
    setClientResults(null);
    setClientName('');
    setClientEmail('');
    setClientPhone('');
    setNotes('');
    setInternalNotes('');
    setConfirm(true);
    setFormError(null);
    setFieldErrors({});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, defaultDate, defaultTime]);

  const availableBarbers = useMemo(() => activeBarbersForService(barbers, serviceId), [barbers, serviceId]);

  useEffect(() => {
    if (barberId && !availableBarbers.some((barber) => barber.id === barberId)) {
      setBarberId(availableBarbers.length === 1 ? availableBarbers[0].id : '');
    } else if (!barberId && availableBarbers.length === 1 && open) {
      setBarberId(availableBarbers[0].id);
    }
  }, [availableBarbers, barberId, open]);

  useEffect(() => {
    if (!open || !serviceId || !barberId || !date) {
      setAvailability(null);
      return;
    }
    let cancelled = false;
    setSlotsLoading(true);
    setSlotsError(null);
    apiFetch<AvailabilityResult>(`/api/admin/availability?serviceId=${serviceId}&barberId=${barberId}&date=${date}`)
      .then((result) => {
        if (cancelled) return;
        setAvailability(result);
        setTime((current) => (result.slots.some((slot) => slot.time === current) ? current : ''));
      })
      .catch((err) => {
        if (cancelled) return;
        setAvailability(null);
        setSlotsError(err instanceof ApiClientError ? err.message : 'Não foi possível consultar os horários.');
      })
      .finally(() => {
        if (!cancelled) setSlotsLoading(false);
      });
    return () => { cancelled = true; };
  }, [open, serviceId, barberId, date]);

  const searchClients = useCallback(async (term: string) => {
    setClientSearchLoading(true);
    try {
      const result = await apiFetch<AdminListResponse<AdminClient>>(`/api/admin/clients?q=${encodeURIComponent(term)}&pageSize=6&page=1`);
      setClientResults(result.items);
    } catch {
      setClientResults([]);
    } finally {
      setClientSearchLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open || clientMode !== 'existing') return;
    const term = debouncedClientQuery.trim();
    if (term.length < 2) {
      setClientResults(null);
      return;
    }
    void searchClients(term);
  }, [open, clientMode, debouncedClientQuery, searchClients]);

  const selectedService = activeServices.find((service) => service.id === serviceId) ?? null;

  async function handleSubmit() {
    setFormError(null);
    setFieldErrors({});
    const errors: Record<string, string> = {};
    if (!serviceId) errors.serviceId = 'Selecione o serviço.';
    if (!barberId) errors.barberId = 'Selecione o profissional.';
    if (!date) errors.date = 'Informe a data.';
    if (!time) errors.time = 'Selecione um horário disponível.';
    if (clientMode === 'existing') {
      if (!clientId) errors.clientId = 'Selecione um cliente cadastrado ou use “Novo cliente”.';
    } else {
      if (clientName.trim().length < 2) errors.clientName = 'Informe o nome do cliente.';
      if (!clientEmail.trim() && !clientPhone.trim()) errors.clientPhone = 'Informe e-mail ou telefone.';
    }
    if (Object.keys(errors).length) {
      setFieldErrors(errors);
      return;
    }
    setSaving(true);
    try {
      const body: Record<string, unknown> = {
        serviceId,
        barberId,
        date,
        time,
        notes: notes.trim(),
        internalNotes: internalNotes.trim(),
        confirm,
      };
      if (clientMode === 'existing') {
        body.clientId = clientId;
      } else {
        body.clientName = clientName.trim();
        body.clientEmail = clientEmail.trim() || undefined;
        body.clientPhone = clientPhone.trim() || undefined;
      }
      const result = await apiFetch<{ appointment: AdminAppointment }>('/api/admin/appointments', { method: 'POST', body });
      toast.success(`Agendamento ${result.appointment.code} criado para ${result.appointment.clientName}.`);
      onCreated(result.appointment);
      onClose();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setFieldErrors(err.fieldErrors);
        setFormError(Object.keys(err.fieldErrors).length ? null : err.message);
      } else {
        setFormError('Não foi possível criar o agendamento.');
      }
    } finally {
      setSaving(false);
    }
  }

  const slots = availability?.slots ?? [];
  const closedMessage = availability?.closed ? (CLOSED_REASON_MESSAGES[availability.reason ?? ''] ?? 'Data indisponível para este profissional.') : null;

  return (
    <Modal
      open={open}
      onClose={() => { if (!saving) onClose(); }}
      title="Novo agendamento"
      description="Crie um agendamento manualmente. O sistema valida horários, bloqueios e conflitos do profissional em tempo real."
      size="xl"
      footer={
        <>
          <Button type="button" variant="ghost" onClick={onClose} disabled={saving}>Cancelar</Button>
          <Button type="button" onClick={() => void handleSubmit()} disabled={saving}>
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <CalendarDays className="h-4 w-4" />}
            Criar agendamento
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Serviço" htmlFor="new-svc" error={fieldErrors.serviceId}>
            <select id="new-svc" value={serviceId} onChange={(event) => { setServiceId(event.target.value); setTime(''); }} className="field-input" aria-invalid={Boolean(fieldErrors.serviceId)}>
              <option value="">Selecione o serviço…</option>
              {activeServices.map((service) => (
                <option key={service.id} value={service.id}>
                  {service.name} · {formatBRL(service.priceCents)} · {formatDuration(service.durationMin)}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Profissional" htmlFor="new-barber" error={fieldErrors.barberId} hint={serviceId && availableBarbers.length === 0 ? 'Nenhum profissional ativo realiza este serviço.' : undefined}>
            <select id="new-barber" value={barberId} onChange={(event) => { setBarberId(event.target.value); setTime(''); }} className="field-input" disabled={!serviceId} aria-invalid={Boolean(fieldErrors.barberId)}>
              <option value="">{serviceId ? 'Selecione o profissional…' : 'Escolha o serviço primeiro'}</option>
              {availableBarbers.map((barber) => (
                <option key={barber.id} value={barber.id}>{barber.name}</option>
              ))}
            </select>
          </Field>
        </div>

        <div>
          <div className="grid gap-4 sm:grid-cols-[200px_1fr] sm:items-start">
            <Field label="Data" htmlFor="new-date" error={fieldErrors.date}>
              <input
                id="new-date"
                type="date"
                value={date}
                min={todayStr}
                onChange={(event) => { setDate(event.target.value); setTime(''); }}
                className="field-input"
                aria-invalid={Boolean(fieldErrors.date)}
              />
            </Field>
            <div>
              <p className="field-label">Horário {selectedService && barberId && date ? <span className="ml-1 font-medium normal-case tracking-normal text-ink/45">· {dateStrToLong(date)}</span> : null}</p>
              {!serviceId || !barberId || !date ? (
                <div className="flex min-h-[92px] items-center justify-center rounded-xl border border-dashed border-ink/12 bg-bone/30 px-4 text-center text-[12.5px] text-ink/45">
                  Selecione serviço, profissional e data para ver os horários livres.
                </div>
              ) : slotsLoading ? (
                <div className="flex min-h-[92px] items-center justify-center gap-2 rounded-xl border border-ink/[0.07] bg-bone/30 text-[12.5px] font-medium text-ink/50">
                  <Loader2 className="h-4 w-4 animate-spin text-copper" /> Consultando agenda…
                </div>
              ) : slotsError ? (
                <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-[12.5px] font-medium text-red-700">{slotsError}</p>
              ) : closedMessage ? (
                <div className="flex min-h-[92px] items-center justify-center rounded-xl border border-amber-200 bg-amber-50 px-4 text-center text-[12.5px] font-medium text-amber-900">
                  {closedMessage}
                </div>
              ) : slots.length === 0 ? (
                <div className="flex min-h-[92px] items-center justify-center rounded-xl border border-dashed border-ink/12 bg-bone/30 px-4 text-center text-[12.5px] text-ink/50">
                  Nenhum horário livre nesta data para este profissional.
                </div>
              ) : (
                <div className="space-y-3 rounded-xl border border-ink/[0.07] bg-bone/25 p-3.5">
                  {PERIODS.map((period) => {
                    const periodSlots = slots.filter((slot) => slot.period === period.key);
                    if (!periodSlots.length) return null;
                    return (
                      <div key={period.key}>
                        <p className="mb-1.5 text-[10.5px] font-bold uppercase tracking-[0.14em] text-ink/40">{period.label}</p>
                        <div className="flex flex-wrap gap-1.5">
                          {periodSlots.map((slot) => {
                            const active = time === slot.time;
                            return (
                              <button
                                key={slot.time}
                                type="button"
                                onClick={() => setTime(slot.time)}
                                aria-pressed={active}
                                className={`h-9 min-w-[64px] rounded-lg px-2.5 text-[12.5px] font-semibold tabular-nums transition-colors ${active ? 'bg-copper text-ink shadow-sm' : 'bg-white text-ink/70 ring-1 ring-ink/10 hover:ring-ink/35 hover:text-ink'}`}
                              >
                                {slot.time}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
              {fieldErrors.time ? <p className="mt-1.5 text-[12px] font-medium text-red-700">{fieldErrors.time}</p> : null}
            </div>
          </div>
        </div>

        <div>
          <p className="field-label">Cliente</p>
          <div className="mb-3 inline-flex rounded-full bg-bone p-1">
            {(['new', 'existing'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setClientMode(mode)}
                className={`h-8 rounded-full px-4 text-[12px] font-semibold transition-colors ${clientMode === mode ? 'bg-white text-ink shadow-sm' : 'text-ink/50 hover:text-ink'}`}
              >
                {mode === 'new' ? 'Novo cliente' : 'Cliente cadastrado'}
              </button>
            ))}
          </div>

          {clientMode === 'existing' ? (
            <div>
              {selectedClient ? (
                <div className="flex items-center gap-3 rounded-xl border border-copper/40 bg-copper/[0.06] px-4 py-3">
                  <span className="flex h-9 w-9 items-center justify-center rounded-full bg-graphite text-[11.5px] font-bold text-paper">{initials(selectedClient.name)}</span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-semibold text-ink">{selectedClient.name}</p>
                    <p className="truncate text-[11.5px] text-ink/50">{[selectedClient.email, selectedClient.phone ? formatPhone(selectedClient.phone) : null].filter(Boolean).join(' · ') || 'Sem contato'}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => { setSelectedClient(null); setClientId(''); }}
                    className="flex h-8 w-8 items-center justify-center rounded-lg text-ink/45 hover:bg-white hover:text-ink"
                    aria-label="Remover cliente selecionado"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              ) : (
                <>
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink/35" />
                    <input
                      type="search"
                      value={clientQuery}
                      onChange={(event) => setClientQuery(event.target.value)}
                      placeholder="Buscar cliente por nome, e-mail ou telefone…"
                      className="field-input pl-10!"
                      aria-label="Buscar cliente cadastrado"
                      aria-invalid={Boolean(fieldErrors.clientId)}
                    />
                  </div>
                  {fieldErrors.clientId ? <p className="mt-1.5 text-[12px] font-medium text-red-700">{fieldErrors.clientId}</p> : null}
                  <div className="mt-2">
                    {clientSearchLoading ? (
                      <p className="flex items-center gap-2 px-1 py-2 text-[12px] text-ink/45"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Buscando…</p>
                    ) : clientResults === null ? (
                      <p className="px-1 py-2 text-[12px] text-ink/40">Digite ao menos 2 letras para buscar. Se preferir, use “Novo cliente”.</p>
                    ) : clientResults.length === 0 ? (
                      <p className="px-1 py-2 text-[12px] text-ink/45">Nenhum cliente encontrado. Cadastre pelo modo “Novo cliente”.</p>
                    ) : (
                      <ul className="divide-y divide-ink/[0.06] overflow-hidden rounded-xl border border-ink/[0.08]">
                        {clientResults.map((client) => (
                          <li key={client.id}>
                            <button
                              type="button"
                              onClick={() => { setSelectedClient(client); setClientId(client.id); setFieldErrors((prev) => ({ ...prev, clientId: '' })); }}
                              className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-bone/60"
                            >
                              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-bone text-[11px] font-bold text-ink/60">{initials(client.name)}</span>
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-[12.5px] font-semibold text-ink">{client.name}</span>
                                <span className="block truncate text-[11.5px] text-ink/50">{[client.email, client.phone ? formatPhone(client.phone) : null].filter(Boolean).join(' · ') || 'Sem contato'}</span>
                              </span>
                              <Check className="h-4 w-4 shrink-0 text-ink/25" />
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </>
              )}
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Nome completo" htmlFor="new-client-name" error={fieldErrors.clientName}>
                <input id="new-client-name" value={clientName} onChange={(event) => setClientName(event.target.value)} className="field-input" placeholder="Ex.: João Pereira" maxLength={120} aria-invalid={Boolean(fieldErrors.clientName)} />
              </Field>
              <Field label="E-mail" htmlFor="new-client-email" error={fieldErrors.clientEmail}>
                <input id="new-client-email" type="email" value={clientEmail} onChange={(event) => setClientEmail(event.target.value)} className="field-input" placeholder="cliente@email.com" maxLength={160} aria-invalid={Boolean(fieldErrors.clientEmail)} />
              </Field>
              <Field label="Telefone / WhatsApp" htmlFor="new-client-phone" error={fieldErrors.clientPhone}>
                <input id="new-client-phone" value={clientPhone} onChange={(event) => setClientPhone(formatPhoneInput(event.target.value))} className="field-input" placeholder="(11) 99999-9999" inputMode="tel" aria-invalid={Boolean(fieldErrors.clientPhone)} />
              </Field>
            </div>
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Observações do cliente (opcional)" htmlFor="new-notes">
            <textarea id="new-notes" value={notes} onChange={(event) => setNotes(event.target.value)} className="field-input min-h-[76px]" placeholder="Ex.: prefere máquina 2 nas laterais" maxLength={1000} />
          </Field>
          <Field label="Observações internas (opcional)" htmlFor="new-internal" hint="Visível apenas para a equipe no painel.">
            <textarea id="new-internal" value={internalNotes} onChange={(event) => setInternalNotes(event.target.value)} className="field-input min-h-[76px]" placeholder="Ex.: cliente da casa, atrasar cobrança" maxLength={2000} />
          </Field>
        </div>

        <div className="flex items-center gap-3 rounded-xl border border-ink/[0.08] bg-bone/40 px-4 py-3">
          <Toggle checked={confirm} onChange={setConfirm} label="Confirmar automaticamente" />
          <div>
            <p className="text-[13px] font-semibold text-ink">{confirm ? 'Já entra como confirmado' : 'Entra como agendado'}</p>
            <p className="text-[11.5px] text-ink/50">{confirm ? 'O cliente recebe o agendamento confirmado.' : 'Fica aguardando confirmação no painel.'}</p>
          </div>
        </div>

        <FormError message={formError} />
      </div>
    </Modal>
  );
}
