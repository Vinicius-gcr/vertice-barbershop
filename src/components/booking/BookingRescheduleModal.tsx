'use client';

import { useEffect, useMemo, useState } from 'react';
import { AlertCircle, CalendarDays, Clock, Loader2, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { ApiClientError, apiFetch } from '@/lib/client-api';
import {
  WEEKDAYS_SHORT, addDaysToDateStr, formatBRL, formatDateLong, formatDuration, formatTime, initials, weekdayOfDateStr,
} from '@/lib/format';
import type { AvailabilityResult, AvailabilitySlot, Barber, PublicBooking } from '@/types';
import type { BookingPolicy } from '@/lib/bookings';

type Props = {
  open: boolean;
  onClose: () => void;
  mode: 'public' | 'account';
  booking: PublicBooking;
  barbers: Barber[];
  timezone: string;
  todayStr: string;
  maxDateStr: string;
  contact?: string;
  onDone: (payload: { booking: PublicBooking; policy: BookingPolicy }) => void;
};

const PERIODS: Array<{ id: AvailabilitySlot['period']; label: string }> = [
  { id: 'morning', label: 'Manhã' },
  { id: 'afternoon', label: 'Tarde' },
  { id: 'evening', label: 'Noite' },
];

const CLOSED_REASON: Record<string, string> = {
  closed: 'A barbearia não funciona neste dia.',
  schedule: 'Este profissional não atende neste dia.',
  past: 'Esta data já passou.',
  advance: 'Esta data está além do limite de agendamento.',
  service: 'Serviço indisponível.',
  barber: 'Profissional indisponível.',
};

export function BookingRescheduleModal({
  open, onClose, mode, booking, barbers, timezone, todayStr, maxDateStr, contact, onDone,
}: Props) {
  const [barberId, setBarberId] = useState(booking.barberId);
  const [dateStr, setDateStr] = useState(todayStr);
  const [time, setTime] = useState<string | null>(null);
  const [availability, setAvailability] = useState<AvailabilityResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const eligibleBarbers = useMemo(() => {
    const list = barbers.filter((b) => b.active && b.serviceIds?.includes(booking.serviceId));
    const hasCurrent = list.some((b) => b.id === booking.barberId);
    if (!hasCurrent) {
      const current = barbers.find((b) => b.id === booking.barberId);
      if (current) return [current, ...list];
    }
    return list;
  }, [barbers, booking.serviceId, booking.barberId]);

  const dateOptions = useMemo(() => Array.from({ length: 14 }, (_, i) => {
    const date = addDaysToDateStr(todayStr, i);
    const weekday = weekdayOfDateStr(date);
    const [y, m, d] = date.split('-').map(Number);
    const month = new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC', month: 'short' })
      .format(new Date(Date.UTC(y, m - 1, d, 12))).replace('.', '');
    return { date, weekday, dayNum: String(d), month, isToday: i === 0 };
  }), [todayStr]);

  useEffect(() => {
    if (!open) return;
    setBarberId(booking.barberId);
    setDateStr(todayStr);
    setTime(null);
    setAvailability(null);
    setError(null);
    setSubmitError(null);
    setSubmitting(false);
    setRefreshKey((k) => k + 1);
  }, [open, booking.barberId, todayStr]);

  useEffect(() => {
    if (!open || !dateStr) return;
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    setAvailability(null);
    const params = new URLSearchParams({ serviceId: booking.serviceId, barberId, date: dateStr });
    apiFetch<AvailabilityResult>(`/api/availability?${params.toString()}`, { signal: controller.signal })
      .then((result) => {
        if (!controller.signal.aborted) setAvailability(result);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Não foi possível carregar os horários.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [open, booking.serviceId, barberId, dateStr, refreshKey]);

  async function handleConfirm() {
    if (!time || submitting) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const payload = mode === 'public'
        ? { code: booking.code, contact: contact ?? '', date: dateStr, time, barberId }
        : { date: dateStr, time, barberId };
      const url = mode === 'public'
        ? '/api/bookings/reschedule'
        : `/api/account/appointments/${booking.id}/reschedule`;
      const result = await apiFetch<{ booking: PublicBooking; policy: BookingPolicy }>(url, { method: 'POST', body: payload });
      toast.success('Horário reagendado!');
      onDone(result);
      onClose();
    } catch (err) {
      const message = err instanceof ApiClientError ? err.message : 'Não foi possível reagendar agora. Tente novamente.';
      setSubmitError(message);
      toast.error(message);
      if (err instanceof ApiClientError && (err.code === 'SLOT_UNAVAILABLE' || err.code === 'SLOT_CONFLICT' || err.code === 'SLOT_BLOCKED')) {
        setTime(null);
        setRefreshKey((k) => k + 1);
      }
    } finally {
      setSubmitting(false);
    }
  }

  const grouped = useMemo(() => {
    const groups: Record<AvailabilitySlot['period'], AvailabilitySlot[]> = { morning: [], afternoon: [], evening: [] };
    for (const slot of availability?.slots ?? []) groups[slot.period].push(slot);
    return groups;
  }, [availability]);

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!submitting) onClose();
      }}
      title="Reagendar horário"
      description={`${booking.serviceName} · ${formatDuration(booking.serviceDurationMin)} · ${formatBRL(booking.priceCents)}`}
      size="lg"
      footer={
        <>
          <Button type="button" variant="ghost" onClick={onClose} disabled={submitting}>Cancelar</Button>
          <Button type="button" variant="dark" onClick={handleConfirm} disabled={!time || submitting || loading}>
            {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <CalendarDays className="h-4 w-4" />}
            {submitting ? 'Reagendando…' : 'Confirmar novo horário'}
          </Button>
        </>
      }
    >
      <div className="space-y-6">
        <p className="rounded-2xl bg-bone px-4 py-3 text-[12.5px] leading-relaxed text-ink/60">
          Horário atual: <strong className="font-semibold text-ink">{formatDateLong(booking.startsAt, timezone)} às {formatTime(booking.startsAt, timezone)}</strong>.
          Escolha abaixo a nova data, o profissional e o horário.
        </p>

        {eligibleBarbers.length > 1 ? (
          <div>
            <p className="field-label">Profissional</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {eligibleBarbers.map((barber) => {
                const active = barber.id === barberId;
                return (
                  <button
                    key={barber.id}
                    type="button"
                    onClick={() => {
                      setBarberId(barber.id);
                      setTime(null);
                      setSubmitError(null);
                    }}
                    aria-pressed={active}
                    className={`inline-flex items-center gap-2 rounded-full border py-1.5 pl-1.5 pr-4 text-[12.5px] font-semibold transition-colors ${
                      active ? 'border-ink bg-ink text-paper' : 'border-ink/12 bg-white/60 text-ink hover:border-ink/35'
                    }`}
                  >
                    <span className={`flex h-7 w-7 items-center justify-center rounded-full text-[10px] font-bold ${active ? 'bg-copper text-ink' : 'bg-ink/8 text-ink/60'}`}>
                      {initials(barber.name)}
                    </span>
                    {barber.name}
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        <div>
          <p className="field-label">Nova data</p>
          <div className="no-scrollbar -mx-1 mt-2 flex gap-2 overflow-x-auto px-1 pb-2">
            {dateOptions.map((option) => {
              const active = option.date === dateStr;
              return (
                <button
                  key={option.date}
                  type="button"
                  onClick={() => {
                    setDateStr(option.date);
                    setTime(null);
                    setSubmitError(null);
                  }}
                  aria-pressed={active}
                  className={`flex h-[76px] w-[58px] shrink-0 flex-col items-center justify-center rounded-2xl border transition-all ${
                    active ? 'border-ink bg-ink text-paper' : 'border-ink/10 bg-white/60 text-ink hover:border-ink/35 hover:bg-white'
                  }`}
                >
                  <span className={`text-[10px] font-bold uppercase tracking-[0.1em] ${active ? 'text-copper-soft' : ''}`}>{WEEKDAYS_SHORT[option.weekday]}</span>
                  <span className="mt-1 text-[20px] font-semibold leading-none tabular-nums">{option.dayNum}</span>
                  <span className={`mt-1 text-[10px] ${active ? 'text-white/55' : 'text-ink/40'}`}>{option.isToday ? 'hoje' : option.month}</span>
                </button>
              );
            })}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <label htmlFor="reschedule-date" className="text-[12px] font-semibold text-ink/55">Outra data</label>
            <input
              id="reschedule-date"
              type="date"
              min={todayStr}
              max={maxDateStr}
              value={dateStr}
              onChange={(e) => {
                if (e.target.value) {
                  setDateStr(e.target.value);
                  setTime(null);
                  setSubmitError(null);
                }
              }}
              className="field-input !h-10 !w-auto !rounded-full !px-4 text-[12.5px]"
            />
          </div>
        </div>

        <div className="border-t border-ink/10 pt-5">
          {loading ? (
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-5" aria-busy="true" aria-label="Carregando horários">
              {Array.from({ length: 10 }).map((_, i) => (
                <div key={i} className="h-10 animate-pulse rounded-xl bg-ink/[0.06]" />
              ))}
            </div>
          ) : error ? (
            <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-[13px] text-red-800">
              <p>{error}</p>
              <button type="button" onClick={() => setRefreshKey((k) => k + 1)} className="mt-1.5 inline-flex items-center gap-1.5 font-semibold underline underline-offset-2">
                <RefreshCw className="h-3.5 w-3.5" /> Tentar novamente
              </button>
            </div>
          ) : availability?.closed ? (
            <p className="rounded-2xl border border-dashed border-ink/15 px-4 py-6 text-center text-[13px] text-ink/55">
              {CLOSED_REASON[availability.reason ?? ''] ?? 'Data indisponível. Escolha outra data.'}
            </p>
          ) : availability && availability.slots.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-ink/15 px-4 py-6 text-center text-[13px] text-ink/55">
              Nenhum horário livre nesta data. Tente outro dia ou outro profissional.
            </p>
          ) : availability ? (
            <div className="space-y-5">
              {PERIODS.map((period) => {
                const slots = grouped[period.id];
                if (slots.length === 0) return null;
                return (
                  <div key={period.id}>
                    <p className="text-[10.5px] font-bold uppercase tracking-[0.18em] text-ink/40">{period.label}</p>
                    <div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-5">
                      {slots.map((slot) => {
                        const active = time === slot.time;
                        return (
                          <button
                            key={slot.time}
                            type="button"
                            onClick={() => {
                              setTime(slot.time);
                              setSubmitError(null);
                            }}
                            aria-pressed={active}
                            className={`h-10 rounded-xl border text-[13px] font-semibold tabular-nums transition-all ${
                              active ? 'border-ink bg-ink text-paper' : 'border-ink/12 bg-white/70 text-ink hover:border-ink hover:bg-ink hover:text-paper'
                            }`}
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
          ) : null}
        </div>

        {submitError ? (
          <div role="alert" className="flex items-start gap-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-[13px] text-red-800">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{submitError}</span>
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
