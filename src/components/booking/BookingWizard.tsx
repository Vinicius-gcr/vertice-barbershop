'use client';

import { type FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import Image from 'next/image';
import { toast } from 'sonner';
import {
  AlertCircle, ArrowLeft, ArrowRight, CalendarDays, Check, Clock, Loader2, RefreshCw, Scissors, User,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { ApiClientError, apiFetch } from '@/lib/client-api';
import { publicBookingSchema } from '@/lib/validation';
import {
  WEEKDAYS_SHORT, addDaysToDateStr, dateStrToLong, formatBRL, formatDuration, formatPhone, formatPhoneInput, initials, weekdayOfDateStr,
} from '@/lib/format';
import type {
  AvailabilityResult, AvailabilitySlot, Barber, BusinessHour, PublicBooking, Service, Settings,
} from '@/types';

type Props = {
  services: Service[];
  barbers: Barber[];
  settings: Pick<Settings, 'timezone' | 'maxAdvanceDays' | 'autoConfirm' | 'cancellationHours' | 'rescheduleHours' | 'businessName' | 'minLeadMinutes'>;
  hours: BusinessHour[];
  todayStr: string;
  maxDateStr: string;
  initialServiceId?: string | null;
  initialBarberId?: string | null;
  account?: { name: string; email: string; phone: string | null } | null;
};

type Step = 1 | 2 | 3 | 4;

const STEPS: Array<{ id: Step; label: string; short: string }> = [
  { id: 1, label: 'Serviço', short: 'Serviço' },
  { id: 2, label: 'Profissional', short: 'Profissional' },
  { id: 3, label: 'Data e horário', short: 'Data e hora' },
  { id: 4, label: 'Seus dados', short: 'Dados' },
];

const PERIODS: Array<{ id: AvailabilitySlot['period']; label: string }> = [
  { id: 'morning', label: 'Manhã' },
  { id: 'afternoon', label: 'Tarde' },
  { id: 'evening', label: 'Noite' },
];

const CLOSED_REASON: Record<string, string> = {
  closed: 'A barbearia não funciona neste dia. Escolha outra data.',
  schedule: 'Este profissional não atende neste dia. Tente outra data ou outro profissional.',
  past: 'Esta data já passou. Escolha uma data futura.',
  advance: 'Esta data está além do limite de agendamento antecipado.',
  service: 'Este serviço não está disponível para este profissional.',
  barber: 'Este profissional não está disponível no momento.',
};

const WEEKDAY_LONG = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];

function monthShort(dateStr: string) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC', month: 'short' })
    .format(new Date(Date.UTC(y, m - 1, d, 12)))
    .replace('.', '');
}

function buildDateOptions(todayStr: string, days: number) {
  return Array.from({ length: days }, (_, i) => {
    const date = addDaysToDateStr(todayStr, i);
    return {
      date,
      weekday: weekdayOfDateStr(date),
      dayNum: String(Number(date.slice(8, 10))),
      month: monthShort(date),
      isToday: i === 0,
    };
  });
}

export function BookingWizard({
  services, barbers, settings, hours, todayStr, maxDateStr, initialServiceId, initialBarberId, account,
}: Props) {
  const router = useRouter();

  const [step, setStep] = useState<Step>(() => {
    if (initialServiceId && initialBarberId) return 3;
    if (initialServiceId) return 2;
    return 1;
  });
  const [serviceId, setServiceId] = useState<string | null>(initialServiceId ?? null);
  const [barberId, setBarberId] = useState<string | null>(initialBarberId ?? null);
  const [dateStr, setDateStr] = useState<string>('');
  const [time, setTime] = useState<string | null>(null);

  const [availability, setAvailability] = useState<AvailabilityResult | null>(null);
  const [loadingAvail, setLoadingAvail] = useState(false);
  const [availError, setAvailError] = useState<string | null>(null);
  const [availNotice, setAvailNotice] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  const [form, setForm] = useState({
    name: account?.name ?? '',
    email: account?.email ?? '',
    phone: account?.phone ? formatPhoneInput(account.phone) : '',
    notes: '',
  });
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const selectedService = useMemo(() => services.find((s) => s.id === serviceId) ?? null, [services, serviceId]);
  const selectedBarber = useMemo(() => barbers.find((b) => b.id === barberId) ?? null, [barbers, barberId]);
  const eligibleBarbers = useMemo(
    () => barbers.filter((b) => (serviceId ? b.serviceIds?.includes(serviceId) : true)),
    [barbers, serviceId],
  );
  const selectedOffer = useMemo(() => {
    if (!selectedBarber || !serviceId) return null;
    return selectedBarber.offers?.find((o) => o.serviceId === serviceId) ?? null;
  }, [selectedBarber, serviceId]);
  const selectedDisplayName = selectedOffer?.name ?? selectedService?.name ?? null;
  const selectedDuration = selectedOffer?.durationMin ?? selectedService?.durationMin ?? null;
  const selectedPriceCents = selectedOffer?.effectivePriceCents ?? selectedService?.priceCents ?? null;
  const selectedPromoActive = Boolean(selectedOffer && selectedOffer.promoActive && selectedOffer.effectivePriceCents < selectedOffer.priceCents);

  const dateOptions = useMemo(() => buildDateOptions(todayStr, 14), [todayStr]);
  const closedWeekdays = useMemo(() => new Set(hours.filter((h) => h.closed).map((h) => h.weekday)), [hours]);

  const closedReasonFor = useCallback((date: string) => {
    if (closedWeekdays.has(weekdayOfDateStr(date))) return CLOSED_REASON.closed;
    return null;
  }, [closedWeekdays]);

  // Datas padrão / correções de seleção
  useEffect(() => {
    if (step !== 3 || !serviceId || !barberId) return;
    if (dateStr && !closedReasonFor(dateStr)) return;
    const firstOpen = dateOptions.find((d) => !closedWeekdays.has(d.weekday))?.date ?? todayStr;
    setDateStr(firstOpen);
  }, [step, serviceId, barberId, dateStr, dateOptions, closedWeekdays, closedReasonFor, todayStr]);

  useEffect(() => {
    if (!initialServiceId || !initialBarberId) return;
    const barber = barbers.find((b) => b.id === initialBarberId);
    if (!barber || !barber.serviceIds?.includes(initialServiceId)) {
      setBarberId(null);
      setStep(initialServiceId ? 2 : 1);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Busca de horários em tempo real
  useEffect(() => {
    if (step !== 3 || !serviceId || !barberId || !dateStr) return;
    const controller = new AbortController();
    setLoadingAvail(true);
    setAvailError(null);
    setAvailability(null);

    const params = new URLSearchParams({ serviceId, barberId, date: dateStr });
    apiFetch<AvailabilityResult>(`/api/availability?${params.toString()}`, { signal: controller.signal })
      .then((result) => {
        if (!controller.signal.aborted) setAvailability(result);
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        if (error instanceof DOMException && error.name === 'AbortError') return;
        setAvailError(error instanceof Error ? error.message : 'Não foi possível carregar os horários.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingAvail(false);
      });

    return () => controller.abort();
  }, [step, serviceId, barberId, dateStr, refreshKey]);

  function chooseService(service: Service) {
    if (service.id === serviceId) {
      setStep(serviceId && barberId && eligibleBarbers.some((b) => b.id === barberId) ? 3 : 2);
      return;
    }
    setServiceId(service.id);
    setTime(null);
    setAvailNotice(null);
    if (barberId) {
      const stillOffers = barbers.some((b) => b.id === barberId && b.serviceIds?.includes(service.id));
      if (stillOffers) {
        setStep(3);
        return;
      }
      setBarberId(null);
    }
    if (initialBarberId) {
      const preset = barbers.find((b) => b.id === initialBarberId);
      if (preset?.serviceIds?.includes(service.id)) {
        setBarberId(preset.id);
        setStep(3);
        return;
      }
    }
    setStep(2);
  }

  function chooseBarber(barber: Barber) {
    setBarberId(barber.id);
    setTime(null);
    setAvailNotice(null);
    setStep(3);
  }

  function changeDate(next: string) {
    setDateStr(next);
    setTime(null);
    setAvailNotice(null);
  }

  function goToStep(target: Step) {
    if (target === 2 && !serviceId) return;
    if (target === 3 && (!serviceId || !barberId)) return;
    if (target === 4 && (!serviceId || !barberId || !dateStr || !time)) return;
    setStep(target);
  }

  function goToDetails(slot: AvailabilitySlot) {
    setTime(slot.time);
    setAvailNotice(null);
    setSubmitError(null);
    setStep(4);
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (submitting) return;
    setSubmitError(null);

    const parsed = publicBookingSchema.safeParse({
      serviceId: serviceId ?? '',
      barberId: barberId ?? '',
      date: dateStr,
      time: time ?? '',
      name: form.name,
      email: form.email,
      phone: form.phone,
      notes: form.notes,
    });

    if (!parsed.success) {
      const errors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? '_form');
        if (!errors[key]) errors[key] = issue.message;
      }
      setFieldErrors(errors);
      toast.error('Confira os campos destacados.');
      return;
    }

    setFieldErrors({});
    setSubmitting(true);
    try {
      const result = await apiFetch<{ booking: PublicBooking }>('/api/bookings', {
        method: 'POST',
        body: parsed.data,
      });
      try {
        sessionStorage.setItem(`vertice_contact_${result.booking.code}`, parsed.data.email);
      } catch {
        // sessionStorage indisponível — a página de confirmação pedirá o contato
      }
      toast.success('Horário reservado!');
      router.push(`/agendamento/${result.booking.code}?novo=1`);
    } catch (error) {
      if (error instanceof ApiClientError) {
        if (Object.keys(error.fieldErrors).length > 0) setFieldErrors(error.fieldErrors);
        if (error.code === 'SLOT_CONFLICT' || error.code === 'SLOT_BLOCKED') {
          setAvailNotice(error.message);
          setTime(null);
          setStep(3);
          setRefreshKey((k) => k + 1);
          toast.error(error.message);
        } else {
          setSubmitError(error.message);
          toast.error(error.message);
        }
      } else {
        const message = 'Não foi possível concluir o agendamento. Tente novamente.';
        setSubmitError(message);
        toast.error(message);
      }
    } finally {
      setSubmitting(false);
    }
  }

  const groupedSlots = useMemo(() => {
    const groups: Record<AvailabilitySlot['period'], AvailabilitySlot[]> = { morning: [], afternoon: [], evening: [] };
    for (const slot of availability?.slots ?? []) groups[slot.period].push(slot);
    return groups;
  }, [availability]);

  const totalStepsReached = step;

  return (
    <div className="grid gap-8 lg:grid-cols-12 lg:gap-10">
      {/* ------------------------------------------------------------ Coluna principal */}
      <div className="lg:col-span-8">
        {/* Stepper */}
        <ol className="no-scrollbar -mx-1 flex items-center gap-1 overflow-x-auto pb-1 sm:gap-2" aria-label="Etapas do agendamento">
          {STEPS.map((s, index) => {
            const state = s.id === step ? 'current' : s.id < step ? 'done' : 'todo';
            const reachable = s.id === 1
              || (s.id === 2 && Boolean(serviceId))
              || (s.id === 3 && Boolean(serviceId && barberId))
              || (s.id === 4 && Boolean(serviceId && barberId && dateStr && time));
            return (
              <li key={s.id} className="flex min-w-0 flex-1 items-center gap-1 sm:gap-2">
                <button
                  type="button"
                  onClick={() => goToStep(s.id)}
                  disabled={!reachable}
                  aria-current={state === 'current' ? 'step' : undefined}
                  className={`group flex min-w-0 items-center gap-2.5 rounded-full px-2 py-2 text-left transition-colors disabled:cursor-not-allowed sm:px-3 ${
                    state === 'current' ? 'text-ink' : state === 'done' ? 'text-ink/70 hover:text-ink' : 'text-ink/35'
                  }`}
                >
                  <span
                    className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-[11px] font-bold transition-colors ${
                      state === 'current'
                        ? 'border-ink bg-ink text-paper'
                        : state === 'done'
                          ? 'border-copper bg-copper text-ink'
                          : 'border-ink/15 bg-transparent'
                    }`}
                  >
                    {state === 'done' ? <Check className="h-3.5 w-3.5" strokeWidth={2.4} /> : s.id}
                  </span>
                  <span className="hidden truncate text-[12.5px] font-semibold tracking-[-0.01em] sm:block">{s.label}</span>
                  <span className="truncate text-[12px] font-semibold sm:hidden">{s.short}</span>
                </button>
                {index < STEPS.length - 1 ? <span className={`h-px flex-1 ${s.id < step ? 'bg-copper/60' : 'bg-ink/10'}`} aria-hidden="true" /> : null}
              </li>
            );
          })}
        </ol>

        <div className="mt-6 rounded-[26px] border border-ink/10 bg-white/55 p-5 backdrop-blur-sm sm:p-8">
          {/* ------------------------------------------------------------- Passo 1 */}
          {step === 1 ? (
            <section aria-labelledby="step-service">
              <div className="flex items-end justify-between gap-4">
                <div>
                  <span className="kicker text-copper-deep">Passo 1 de 4</span>
                  <h2 id="step-service" className="mt-2 text-[26px] font-semibold tracking-[-0.04em] text-ink sm:text-[30px]">Qual serviço você quer?</h2>
                </div>
                <Scissors className="hidden h-6 w-6 text-ink/20 sm:block" strokeWidth={1.6} />
              </div>

              {services.length === 0 ? (
                <div className="mt-8 rounded-2xl border border-dashed border-ink/15 px-6 py-12 text-center text-sm text-ink/50">
                  Nenhum serviço disponível para agendamento online no momento.
                </div>
              ) : (
                <div className="mt-6 grid gap-3 sm:grid-cols-2">
                  {services.map((service) => {
                    const active = service.id === serviceId;
                    const offerPrices = barbers
                      .map((b) => b.offers?.find((o) => o.serviceId === service.id)?.effectivePriceCents)
                      .filter((v): v is number => typeof v === 'number');
                    const fromPrice = offerPrices.length > 0 ? Math.min(...offerPrices) : service.priceCents;
                    const hasPromo = fromPrice < service.priceCents;
                    return (
                      <button
                        key={service.id}
                        type="button"
                        onClick={() => chooseService(service)}
                        aria-pressed={active}
                        className={`group relative flex h-full flex-col rounded-2xl border p-5 text-left transition-all duration-200 ${
                          active
                            ? 'border-ink bg-ink text-paper shadow-soft'
                            : 'border-ink/10 bg-white/60 text-ink hover:border-ink/35 hover:bg-white'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <span className={`text-[15px] font-semibold leading-snug tracking-[-0.02em] ${active ? 'text-paper' : 'text-ink'}`}>{service.name}</span>
                          <span
                            className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                              active ? 'border-copper bg-copper text-ink' : 'border-ink/20 text-transparent'
                            }`}
                            aria-hidden="true"
                          >
                            <Check className="h-3 w-3" strokeWidth={2.6} />
                          </span>
                        </div>
                        <p className={`mt-1.5 line-clamp-2 text-[12.5px] leading-relaxed ${active ? 'text-white/60' : 'text-ink/50'}`}>{service.description}</p>
                        <div className={`mt-4 flex items-center justify-between gap-3 border-t pt-3.5 text-[12.5px] ${active ? 'border-white/10' : 'border-ink/8'}`}>
                          <span className={`inline-flex items-center gap-1.5 ${active ? 'text-white/70' : 'text-ink/50'}`}>
                            <Clock className="h-3.5 w-3.5" strokeWidth={1.8} />
                            {formatDuration(service.durationMin)}
                          </span>
                          <span className={`inline-flex items-center gap-2 text-[15px] font-semibold tabular-nums ${active ? 'text-copper-soft' : 'text-ink'}`}>
                            {hasPromo ? (
                              <>
                                <span className={`text-[12px] font-normal line-through ${active ? 'text-white/40' : 'text-ink/35'}`}>{formatBRL(service.priceCents)}</span>
                                <span className="inline-flex items-center gap-1">
                                  <span className={`rounded-full px-1.5 py-0.5 text-[9.5px] font-bold uppercase tracking-[0.08em] ${active ? 'bg-copper/25 text-copper-soft' : 'bg-copper/15 text-copper-deep'}`}>a partir de</span>
                                  {formatBRL(fromPrice)}
                                </span>
                              </>
                            ) : formatBRL(fromPrice)}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
              {serviceId ? (
                <div className="mt-7 flex justify-end">
                  <Button type="button" onClick={() => goToStep(2)} size="lg" className="w-full sm:w-auto">
                    Escolher profissional
                    <ArrowRight className="h-4 w-4" />
                  </Button>
                </div>
              ) : null}
            </section>
          ) : null}

          {/* ------------------------------------------------------------- Passo 2 */}
          {step === 2 && selectedService ? (
            <section aria-labelledby="step-barber">
              <div className="flex items-end justify-between gap-4">
                <div>
                  <span className="kicker text-copper-deep">Passo 2 de 4</span>
                  <h2 id="step-barber" className="mt-2 text-[26px] font-semibold tracking-[-0.04em] text-ink sm:text-[30px]">Com quem você quer cortar?</h2>
                  <p className="mt-2 text-[13px] text-ink/50">Mostrando apenas profissionais que realizam <strong className="font-semibold text-ink/70">{selectedService.name}</strong>.</p>
                </div>
                <User className="hidden h-6 w-6 text-ink/20 sm:block" strokeWidth={1.6} />
              </div>

              {eligibleBarbers.length === 0 ? (
                <div className="mt-8 rounded-2xl border border-dashed border-ink/15 px-6 py-12 text-center">
                  <p className="text-sm font-semibold text-ink">Nenhum profissional realiza este serviço no momento.</p>
                  <button type="button" onClick={() => setStep(1)} className="link-line mt-3 text-[13px] font-semibold text-copper-deep">
                    Escolher outro serviço
                  </button>
                </div>
              ) : (
                <div className="mt-6 grid gap-3 sm:grid-cols-2">
                  {eligibleBarbers.map((barber) => {
                    const active = barber.id === barberId;
                    const offer = serviceId ? barber.offers?.find((o) => o.serviceId === serviceId) ?? null : null;
                    return (
                      <button
                        key={barber.id}
                        type="button"
                        onClick={() => chooseBarber(barber)}
                        aria-pressed={active}
                        className={`group flex items-center gap-4 rounded-2xl border p-4 text-left transition-all duration-200 ${
                          active ? 'border-ink bg-ink text-paper shadow-soft' : 'border-ink/10 bg-white/60 hover:border-ink/35 hover:bg-white'
                        }`}
                      >
                        <div className="relative h-[72px] w-[60px] shrink-0 overflow-hidden rounded-xl bg-graphite">
                          {barber.photoUrl ? (
                            <Image src={barber.photoUrl} alt="" fill sizes="60px" className="object-cover object-top" />
                          ) : (
                            <span className="flex h-full w-full items-center justify-center text-sm font-semibold text-white/50">{initials(barber.name)}</span>
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className={`text-[15px] font-semibold tracking-[-0.02em] ${active ? 'text-paper' : 'text-ink'}`}>{barber.name}</p>
                          <p className={`mt-1 truncate text-[11px] font-semibold uppercase tracking-[0.12em] ${active ? 'text-copper-soft' : 'text-copper-deep'}`}>
                            {barber.specialties.slice(0, 2).join(' · ') || 'Corte e barba'}
                          </p>
                          <p className={`mt-1.5 line-clamp-2 text-[12px] leading-relaxed ${active ? 'text-white/55' : 'text-ink/50'}`}>{barber.bio}</p>
                          {offer ? (
                            <p className={`mt-1.5 flex flex-wrap items-center gap-1.5 text-[12px] font-semibold tabular-nums ${active ? 'text-copper-soft' : 'text-ink/70'}`}>
                              {offer.effectivePriceCents < offer.priceCents ? (
                                <>
                                  <span className={`font-normal line-through ${active ? 'text-white/40' : 'text-ink/35'}`}>{formatBRL(offer.priceCents)}</span>
                                  <span>{formatBRL(offer.effectivePriceCents)}</span>
                                  <span className={`rounded-full px-1.5 py-0.5 text-[9.5px] font-bold uppercase tracking-[0.08em] ${active ? 'bg-copper/25 text-copper-soft' : 'bg-copper/15 text-copper-deep'}`}>{offer.promoLabel ?? 'promoção'}</span>
                                </>
                              ) : formatBRL(offer.effectivePriceCents)}
                            </p>
                          ) : null}
                        </div>
                        <span
                          className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                            active ? 'border-copper bg-copper text-ink' : 'border-ink/20 text-transparent'
                          }`}
                          aria-hidden="true"
                        >
                          <Check className="h-3 w-3" strokeWidth={2.6} />
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="mt-7 flex items-center justify-between gap-4">
                <button type="button" onClick={() => setStep(1)} className="inline-flex items-center gap-2 text-[13px] font-semibold text-ink/60 transition-colors hover:text-ink">
                  <ArrowLeft className="h-4 w-4" /> Voltar
                </button>
                {barberId ? (
                  <Button type="button" onClick={() => goToStep(3)} size="lg">
                    Ver horários
                    <ArrowRight className="h-4 w-4" />
                  </Button>
                ) : null}
              </div>
            </section>
          ) : null}

          {/* ------------------------------------------------------------- Passo 3 */}
          {step === 3 && selectedService && selectedBarber ? (
            <section aria-labelledby="step-datetime">
              <div className="flex items-end justify-between gap-4">
                <div>
                  <span className="kicker text-copper-deep">Passo 3 de 4</span>
                  <h2 id="step-datetime" className="mt-2 text-[26px] font-semibold tracking-[-0.04em] text-ink sm:text-[30px]">Escolha o dia e o horário</h2>
                  <p className="mt-2 text-[13px] text-ink/50">Os horários livres são atualizados a cada nova reserva.</p>
                </div>
                <CalendarDays className="hidden h-6 w-6 text-ink/20 sm:block" strokeWidth={1.6} />
              </div>

              {availNotice ? (
                <div role="alert" className="mt-5 flex items-start gap-3 rounded-2xl border border-copper/40 bg-copper/10 px-4 py-3 text-[13px] leading-relaxed text-ink">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-copper-deep" />
                  <span>{availNotice}</span>
                </div>
              ) : null}

              <div className="mt-6">
                <p className="field-label">Próximos 14 dias</p>
                <div className="no-scrollbar -mx-1 mt-2 flex gap-2 overflow-x-auto px-1 pb-2">
                  {dateOptions.map((option) => {
                    const closed = closedWeekdays.has(option.weekday);
                    const active = option.date === dateStr;
                    return (
                      <button
                        key={option.date}
                        type="button"
                        disabled={closed}
                        onClick={() => changeDate(option.date)}
                        aria-pressed={active}
                        aria-label={`${WEEKDAY_LONG[option.weekday]}, ${Number(option.dayNum)} de ${option.month}${closed ? ' — fechado' : ''}`}
                        title={closed ? 'Fechado' : undefined}
                        className={`flex h-[84px] w-[64px] shrink-0 flex-col items-center justify-center rounded-2xl border transition-all ${
                          active
                            ? 'border-ink bg-ink text-paper shadow-soft'
                            : closed
                              ? 'cursor-not-allowed border-ink/5 bg-ink/[0.02] text-ink/25'
                              : 'border-ink/10 bg-white/60 text-ink hover:border-ink/35 hover:bg-white'
                        }`}
                      >
                        <span className={`text-[10px] font-bold uppercase tracking-[0.12em] ${active ? 'text-copper-soft' : ''}`}>{WEEKDAYS_SHORT[option.weekday]}</span>
                        <span className="mt-1 text-[22px] font-semibold leading-none tracking-[-0.03em] tabular-nums">{option.dayNum}</span>
                        <span className={`mt-1 text-[10px] ${active ? 'text-white/55' : closed ? 'text-ink/25' : 'text-ink/40'}`}>
                          {option.isToday ? 'hoje' : option.month}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-3">
                  <label htmlFor="booking-date" className="text-[12px] font-semibold text-ink/55">Outra data</label>
                  <input
                    id="booking-date"
                    type="date"
                    min={todayStr}
                    max={maxDateStr}
                    value={dateStr}
                    onChange={(e) => {
                      if (e.target.value) changeDate(e.target.value);
                    }}
                    className="field-input !h-10 !w-auto !rounded-full !px-4 text-[12.5px]"
                  />
                  <span className="text-[11.5px] text-ink/40">Agendamento aberto até {settings.maxAdvanceDays} dias à frente</span>
                </div>
              </div>

              <div className="mt-8 border-t border-ink/10 pt-6">
                {dateStr ? (
                  <p className="text-[13px] font-semibold text-ink">
                    {dateStrToLong(dateStr)}
                    <span className="ml-2 inline-flex items-center gap-1.5 text-[12px] font-medium text-ink/45">
                      <Clock className="h-3.5 w-3.5" /> {formatDuration(selectedDuration ?? selectedService.durationMin)}
                    </span>
                  </p>
                ) : null}

                {loadingAvail ? (
                  <div className="mt-5 grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-5" aria-label="Carregando horários" aria-busy="true">
                    {Array.from({ length: 10 }).map((_, i) => (
                      <div key={i} className="h-11 animate-pulse rounded-xl bg-ink/[0.06]" />
                    ))}
                  </div>
                ) : availError ? (
                  <div role="alert" className="mt-5 rounded-2xl border border-red-200 bg-red-50 px-4 py-4 text-[13px] text-red-800">
                    <div className="flex items-start gap-3">
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                      <div>
                        <p className="font-semibold">Não foi possível carregar os horários.</p>
                        <p className="mt-0.5 text-red-700/80">{availError}</p>
                        <button type="button" onClick={() => setRefreshKey((k) => k + 1)} className="mt-2 inline-flex items-center gap-1.5 font-semibold underline underline-offset-2">
                          <RefreshCw className="h-3.5 w-3.5" /> Tentar novamente
                        </button>
                      </div>
                    </div>
                  </div>
                ) : availability?.closed ? (
                  <div className="mt-5 rounded-2xl border border-dashed border-ink/15 px-5 py-8 text-center">
                    <CalendarDays className="mx-auto h-6 w-6 text-ink/25" />
                    <p className="mt-3 text-[14px] font-semibold text-ink">Sem horários nesta data</p>
                    <p className="mx-auto mt-1 max-w-sm text-[13px] leading-relaxed text-ink/50">
                      {CLOSED_REASON[availability.reason ?? ''] ?? 'Escolha outra data para ver os horários disponíveis.'}
                    </p>
                  </div>
                ) : availability && availability.slots.length === 0 ? (
                  <div className="mt-5 rounded-2xl border border-dashed border-ink/15 px-5 py-8 text-center">
                    <Clock className="mx-auto h-6 w-6 text-ink/25" />
                    <p className="mt-3 text-[14px] font-semibold text-ink">Todos os horários deste dia estão ocupados</p>
                    <p className="mx-auto mt-1 max-w-sm text-[13px] leading-relaxed text-ink/50">
                      Tente outra data ou escolha outro profissional. A agenda é atualizada a cada nova reserva.
                    </p>
                  </div>
                ) : availability ? (
                  <div className="mt-5 space-y-6">
                    {PERIODS.map((period) => {
                      const slots = groupedSlots[period.id];
                      if (slots.length === 0) return null;
                      return (
                        <div key={period.id}>
                          <p className="text-[10.5px] font-bold uppercase tracking-[0.18em] text-ink/40">{period.label}</p>
                          <div className="mt-2.5 grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
                            {slots.map((slot) => {
                              const active = time === slot.time;
                              return (
                                <button
                                  key={slot.time}
                                  type="button"
                                  onClick={() => goToDetails(slot)}
                                  aria-pressed={active}
                                  className={`h-11 rounded-xl border text-[13.5px] font-semibold tabular-nums transition-all ${
                                    active
                                      ? 'border-ink bg-ink text-paper shadow-soft'
                                      : 'border-ink/12 bg-white/70 text-ink hover:border-ink hover:bg-ink hover:text-paper'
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

              <div className="mt-7 flex items-center justify-between gap-4">
                <button type="button" onClick={() => setStep(2)} className="inline-flex items-center gap-2 text-[13px] font-semibold text-ink/60 transition-colors hover:text-ink">
                  <ArrowLeft className="h-4 w-4" /> Trocar profissional
                </button>
                <button
                  type="button"
                  onClick={() => setRefreshKey((k) => k + 1)}
                  disabled={loadingAvail}
                  className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-ink/50 transition-colors hover:text-ink disabled:opacity-40"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loadingAvail ? 'animate-spin' : ''}`} /> Atualizar horários
                </button>
              </div>
            </section>
          ) : null}

          {/* ------------------------------------------------------------- Passo 4 */}
          {step === 4 && selectedService && selectedBarber && dateStr && time ? (
            <section aria-labelledby="step-details">
              <div className="flex items-end justify-between gap-4">
                <div>
                  <span className="kicker text-copper-deep">Passo 4 de 4</span>
                  <h2 id="step-details" className="mt-2 text-[26px] font-semibold tracking-[-0.04em] text-ink sm:text-[30px]">Só falta identificar você</h2>
                  <p className="mt-2 text-[13px] text-ink/50">Usamos esses dados apenas para confirmar e gerenciar o seu horário.</p>
                </div>
              </div>

              {account ? (
                <p className="mt-5 rounded-2xl border border-copper/25 bg-copper/[0.07] px-4 py-3 text-[12.5px] leading-relaxed text-ink/70">
                  Você está logado como <strong className="font-semibold text-ink">{account.name}</strong>. Preenchemos seus dados — ajuste se precisar agendar para outra pessoa.
                </p>
              ) : null}

              <form onSubmit={handleSubmit} noValidate className="mt-6 space-y-5">
                <div className="grid gap-5 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <label htmlFor="booking-name" className="field-label">Nome completo *</label>
                    <input
                      id="booking-name"
                      type="text"
                      autoComplete="name"
                      value={form.name}
                      onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                      placeholder="Como podemos chamar você?"
                      maxLength={120}
                      aria-invalid={Boolean(fieldErrors.name)}
                      className="field-input"
                    />
                    {fieldErrors.name ? <p className="mt-1.5 text-[12px] font-medium text-red-600" role="alert">{fieldErrors.name}</p> : null}
                  </div>
                  <div>
                    <label htmlFor="booking-email" className="field-label">E-mail *</label>
                    <input
                      id="booking-email"
                      type="email"
                      autoComplete="email"
                      inputMode="email"
                      value={form.email}
                      onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                      placeholder="voce@email.com"
                      maxLength={160}
                      aria-invalid={Boolean(fieldErrors.email)}
                      className="field-input"
                    />
                    {fieldErrors.email ? <p className="mt-1.5 text-[12px] font-medium text-red-600" role="alert">{fieldErrors.email}</p> : null}
                  </div>
                  <div>
                    <label htmlFor="booking-phone" className="field-label">WhatsApp / telefone *</label>
                    <input
                      id="booking-phone"
                      type="tel"
                      autoComplete="tel"
                      inputMode="numeric"
                      value={form.phone}
                      onChange={(e) => setForm((f) => ({ ...f, phone: formatPhoneInput(e.target.value) }))}
                      placeholder="(11) 99999-9999"
                      aria-invalid={Boolean(fieldErrors.phone)}
                      className="field-input"
                    />
                    {fieldErrors.phone ? <p className="mt-1.5 text-[12px] font-medium text-red-600" role="alert">{fieldErrors.phone}</p> : null}
                  </div>
                  <div className="sm:col-span-2">
                    <label htmlFor="booking-notes" className="field-label">Observações <span className="font-normal normal-case tracking-normal text-ink/35">(opcional)</span></label>
                    <textarea
                      id="booking-notes"
                      rows={3}
                      value={form.notes}
                      onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                      placeholder="Ex.: máquina 1 nas laterais, risco natural, alergia a algum produto…"
                      maxLength={1000}
                      aria-invalid={Boolean(fieldErrors.notes)}
                      className="field-input resize-y"
                    />
                    {fieldErrors.notes ? <p className="mt-1.5 text-[12px] font-medium text-red-600" role="alert">{fieldErrors.notes}</p> : null}
                  </div>
                </div>

                {submitError ? (
                  <div role="alert" className="flex items-start gap-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-[13px] leading-relaxed text-red-800">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{submitError}</span>
                  </div>
                ) : null}

                <div className="rounded-2xl bg-bone px-4 py-3.5 text-[12px] leading-relaxed text-ink/55">
                  Ao confirmar, você concorda com as regras de cancelamento e reagendamento: cancelamentos com até <strong className="font-semibold text-ink/75">{settings.cancellationHours}h</strong> e reagendamentos com até <strong className="font-semibold text-ink/75">{settings.rescheduleHours}h</strong> de antecedência. O pagamento é feito na barbearia, no dia do atendimento.
                </div>

                <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <button type="button" onClick={() => setStep(3)} className="inline-flex items-center justify-center gap-2 text-[13px] font-semibold text-ink/60 transition-colors hover:text-ink">
                    <ArrowLeft className="h-4 w-4" /> Trocar horário
                  </button>
                  <Button type="submit" size="lg" disabled={submitting} className="w-full sm:w-auto">
                    {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" strokeWidth={2.2} />}
                    {submitting ? 'Confirmando reserva…' : 'Confirmar agendamento'}
                  </Button>
                </div>
              </form>
            </section>
          ) : null}
        </div>
      </div>

      {/* ------------------------------------------------------------ Resumo */}
      <aside className="lg:col-span-4">
        <div className="overflow-hidden rounded-[26px] bg-graphite text-paper lg:sticky lg:top-24">
          <div className="border-b border-white/10 px-6 py-5">
            <p className="kicker text-copper-soft">Resumo da reserva</p>
            <p className="mt-1.5 text-[19px] font-semibold tracking-[-0.03em] text-paper">Seu horário na Vértice</p>
          </div>
          <dl className="divide-y divide-white/8 px-6">
            <div className="flex items-start justify-between gap-4 py-4">
              <dt className="text-[12px] font-semibold uppercase tracking-[0.14em] text-white/35">Serviço</dt>
              <dd className="text-right text-[13.5px] font-medium text-paper">
                {selectedService ? (
                  <>
                    {selectedDisplayName}
                    <span className="mt-0.5 block text-[12px] font-normal text-white/50">{formatDuration(selectedDuration ?? selectedService.durationMin)}</span>
                  </>
                ) : (
                  <span className="text-white/35">A escolher</span>
                )}
              </dd>
            </div>
            <div className="flex items-start justify-between gap-4 py-4">
              <dt className="text-[12px] font-semibold uppercase tracking-[0.14em] text-white/35">Profissional</dt>
              <dd className="text-right text-[13.5px] font-medium text-paper">
                {selectedBarber ? (
                  <>
                    {selectedBarber.name}
                    <span className="mt-0.5 block text-[12px] font-normal text-white/50">{selectedBarber.specialties[0] ?? 'Barbeiro'}</span>
                  </>
                ) : (
                  <span className="text-white/35">A escolher</span>
                )}
              </dd>
            </div>
            <div className="flex items-start justify-between gap-4 py-4">
              <dt className="text-[12px] font-semibold uppercase tracking-[0.14em] text-white/35">Quando</dt>
              <dd className="text-right text-[13.5px] font-medium text-paper">
                {dateStr && time ? (
                  <>
                    {dateStrToLong(dateStr)}
                    <span className="mt-0.5 block text-[13px] font-semibold text-copper-soft">às {time}</span>
                  </>
                ) : dateStr && step === 3 ? (
                  <>
                    {dateStrToLong(dateStr)}
                    <span className="mt-0.5 block text-[12px] font-normal text-white/40">escolha um horário</span>
                  </>
                ) : (
                  <span className="text-white/35">A escolher</span>
                )}
              </dd>
            </div>
          </dl>
          <div className="px-6 pb-6 pt-2">
            <div className="flex items-baseline justify-between border-t border-white/10 pt-4">
              <span className="text-[12px] font-semibold uppercase tracking-[0.14em] text-white/35">Total</span>
              <span className="text-[26px] font-semibold tracking-[-0.04em] text-copper-soft tabular-nums">
                {selectedPriceCents !== null ? formatBRL(selectedPriceCents) : '—'}
              </span>
            </div>
            {selectedPromoActive && selectedOffer ? (
              <p className="mt-1.5 flex flex-wrap items-center justify-end gap-2 text-[12px] text-white/45">
                <span className="line-through">{formatBRL(selectedOffer.priceCents)}</span>
                <span className="rounded-full bg-copper/20 px-2 py-0.5 text-[10.5px] font-bold text-copper-soft">{selectedOffer.promoLabel ?? 'Promoção'}</span>
              </p>
            ) : null}
            <p className="mt-3 text-[11.5px] leading-relaxed text-white/40">
              {settings.autoConfirm
                ? 'Seu horário é confirmado automaticamente. O pagamento é feito na barbearia.'
                : 'A barbearia confirmará sua reserva. O pagamento é feito na barbearia.'}
            </p>
            {account && form.phone ? (
              <p className="mt-3 text-[11.5px] text-white/35">Contato informado: {formatPhone(form.phone)}</p>
            ) : null}
          </div>
        </div>

        <div className="mt-4 hidden rounded-2xl border border-ink/10 bg-white/45 px-5 py-4 text-[12px] leading-relaxed text-ink/50 lg:block">
          Prefere falar com alguém? Chame no WhatsApp — a gente responde durante o horário de funcionamento.
          <span className="sr-only">Etapa {totalStepsReached} de 4</span>
        </div>
      </aside>
    </div>
  );
}
