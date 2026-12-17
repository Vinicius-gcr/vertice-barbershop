'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowRight, CalendarDays, CalendarPlus, Clock, Gift, LayoutDashboard, Loader2, LogOut, RefreshCw, Scissors, Star, User, XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { BookingRescheduleModal } from '@/components/booking/BookingRescheduleModal';
import { LoyaltyTab } from '@/components/account/LoyaltyTab';
import { ReviewsTab } from '@/components/account/ReviewsTab';
import { ProfileTab, type ClientPrefs } from '@/components/account/ProfileTab';
import { Stars, TIER_LABEL, TIER_STYLE, TierBadge } from '@/components/account/parts';
import { ApiClientError, apiFetch } from '@/lib/client-api';
import {
  STATUS_LABELS, formatBRL, formatDateLong, formatDuration, formatTime,
} from '@/lib/format';
import type { Barber, PublicBooking, Settings } from '@/types';
import type { BookingPolicy } from '@/lib/bookings';
import type { ClientLoyaltyData, MyReview, ReviewableAppointment } from '@/types/expansion';

type Item = { booking: PublicBooking; policy: BookingPolicy };
type Tab = 'overview' | 'bookings' | 'loyalty' | 'reviews' | 'profile';

type Props = {
  user: { id: string; name: string; email: string; phone: string | null; prefs: ClientPrefs };
  items: Item[];
  settings: Settings;
  barbers: Barber[];
  todayStr: string;
  maxDateStr: string;
  loyalty: ClientLoyaltyData;
  initialReviews: MyReview[];
  initialReviewable: ReviewableAppointment[];
};

const STATUS_STYLE: Record<string, string> = {
  scheduled: 'border-amber-200 bg-amber-50 text-amber-800',
  confirmed: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  in_progress: 'border-sky-200 bg-sky-50 text-sky-800',
  completed: 'border-ink/15 bg-ink/[0.05] text-ink/65',
  cancelled: 'border-red-200 bg-red-50 text-red-700',
  no_show: 'border-orange-200 bg-orange-50 text-orange-700',
};

function monthShort(iso: string, tz: string) {
  return new Intl.DateTimeFormat('pt-BR', { timeZone: tz, month: 'short' }).format(new Date(iso)).replace('.', '');
}

function weekdayShort(iso: string, tz: string) {
  return new Intl.DateTimeFormat('pt-BR', { timeZone: tz, weekday: 'short' }).format(new Date(iso)).replace('.', '');
}

function dayNumber(iso: string, tz: string) {
  return new Intl.DateTimeFormat('pt-BR', { timeZone: tz, day: '2-digit' }).format(new Date(iso));
}

export function AccountDashboard({
  user: initialUser, items: initialItems, settings, barbers, todayStr, maxDateStr,
  loyalty: initialLoyalty, initialReviews, initialReviewable,
}: Props) {
  const router = useRouter();
  const tz = settings.timezone;

  const [tab, setTab] = useState<Tab>('overview');
  const [items, setItems] = useState<Item[]>(initialItems);
  const [user, setUser] = useState(initialUser);
  const [loyalty, setLoyalty] = useState<ClientLoyaltyData>(initialLoyalty);
  const [reviews, setReviews] = useState<MyReview[]>(initialReviews);
  const [reviewable, setReviewable] = useState<ReviewableAppointment[]>(initialReviewable);

  const [cancelTarget, setCancelTarget] = useState<Item | null>(null);
  const [cancelLoading, setCancelLoading] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [rescheduleTarget, setRescheduleTarget] = useState<Item | null>(null);
  const [logoutLoading, setLogoutLoading] = useState(false);

  const now = Date.now();
  const upcoming = useMemo(
    () => items
      .filter((i) => (i.booking.status === 'scheduled' || i.booking.status === 'confirmed' || i.booking.status === 'in_progress')
        && new Date(i.booking.startsAt).getTime() >= now - 60 * 60 * 1000)
      .sort((a, b) => new Date(a.booking.startsAt).getTime() - new Date(b.booking.startsAt).getTime()),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [items],
  );
  const history = useMemo(
    () => items
      .filter((i) => !upcoming.some((u) => u.booking.id === i.booking.id))
      .sort((a, b) => new Date(b.booking.startsAt).getTime() - new Date(a.booking.startsAt).getTime()),
    [items, upcoming],
  );
  const completedCount = useMemo(() => items.filter((i) => i.booking.status === 'completed').length, [items]);
  const reviewableIds = useMemo(() => new Set(reviewable.map((r) => r.id)), [reviewable]);
  const availableRewards = useMemo(() => loyalty.rewards.filter((r) => r.active && r.canRedeem), [loyalty.rewards]);
  const nextAppointment = upcoming[0] ?? null;

  async function handleLogout() {
    if (logoutLoading) return;
    setLogoutLoading(true);
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
      toast.success('Você saiu da sua conta.');
      router.push('/');
      router.refresh();
    } catch {
      toast.error('Não foi possível sair agora. Tente novamente.');
      setLogoutLoading(false);
    }
  }

  async function refreshLoyalty() {
    try {
      const result = await apiFetch<{ loyalty: ClientLoyaltyData }>('/api/account/loyalty');
      setLoyalty(result.loyalty);
    } catch {
      toast.error('Não foi possível atualizar o programa de fidelidade agora.');
    }
  }

  async function handleCancel() {
    if (!cancelTarget || cancelLoading) return;
    setCancelLoading(true);
    setCancelError(null);
    try {
      await apiFetch(`/api/account/appointments/${cancelTarget.booking.id}/cancel`, { method: 'POST' });
      toast.success('Agendamento cancelado.');
      const id = cancelTarget.booking.id;
      setItems((list) => list.map((item) => item.booking.id === id
        ? {
            booking: { ...item.booking, status: 'cancelled' },
            policy: { ...item.policy, canCancel: false, canReschedule: false },
          }
        : item));
      setCancelTarget(null);
      router.refresh();
    } catch (error) {
      setCancelError(error instanceof ApiClientError ? error.message : 'Não foi possível cancelar agora. Tente novamente.');
    } finally {
      setCancelLoading(false);
    }
  }

  function renderCard(item: Item) {
    const { booking, policy } = item;
    const active = booking.status === 'scheduled' || booking.status === 'confirmed';
    const canReview = booking.status === 'completed' && reviewableIds.has(booking.id);
    return (
      <article key={booking.id} className="rounded-[24px] border border-ink/10 bg-white/60 p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-4">
            <div className="flex h-[64px] w-[58px] shrink-0 flex-col items-center justify-center rounded-2xl bg-ink text-paper">
              <span className="text-[9.5px] font-bold uppercase tracking-[0.16em] text-copper-soft">{weekdayShort(booking.startsAt, tz)}</span>
              <span className="mt-0.5 text-[24px] font-semibold leading-none tracking-[-0.03em] tabular-nums">{dayNumber(booking.startsAt, tz)}</span>
              <span className="mt-1 text-[9.5px] uppercase tracking-[0.12em] text-white/45">{monthShort(booking.startsAt, tz)}</span>
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[17px] font-semibold tracking-[-0.025em] text-ink">{booking.serviceName}</span>
                <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[10.5px] font-bold ${STATUS_STYLE[booking.status] ?? 'border-ink/10 bg-ink/5 text-ink/65'}`}>
                  {STATUS_LABELS[booking.status] ?? booking.status}
                </span>
              </div>
              <p className="mt-1 text-[13px] text-ink/60">
                {formatDateLong(booking.startsAt, tz)} · <strong className="font-semibold text-ink/80">{formatTime(booking.startsAt, tz)}</strong> até {formatTime(booking.endsAt, tz)}
              </p>
              <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-ink/50">
                <span className="inline-flex items-center gap-1.5"><User className="h-3.5 w-3.5" /> {booking.barberName}</span>
                <span className="inline-flex items-center gap-1.5"><Clock className="h-3.5 w-3.5" /> {formatDuration(booking.serviceDurationMin)}</span>
                <span className="inline-flex items-center gap-1.5 font-semibold text-ink/70 tabular-nums">{formatBRL(booking.priceCents)}</span>
              </p>
            </div>
          </div>
          <span className="rounded-full bg-ink/[0.05] px-3 py-1 text-[10.5px] font-bold tracking-[0.14em] text-ink/50">#{booking.code}</span>
        </div>

        {booking.notes ? (
          <p className="mt-4 rounded-xl bg-bone px-3.5 py-2.5 text-[12.5px] leading-relaxed text-ink/60">
            <span className="font-semibold text-ink/70">Observações:</span> {booking.notes}
          </p>
        ) : null}

        <div className="mt-5 flex flex-wrap items-center gap-2.5 border-t border-ink/8 pt-4">
          <Link
            href={`/agendamento/${booking.code}`}
            className="inline-flex h-9 items-center gap-1.5 rounded-full border border-ink/12 px-4 text-[12px] font-semibold text-ink/70 transition-colors hover:border-ink/35 hover:text-ink"
          >
            Ver comprovante
          </Link>
          {canReview ? (
            <button
              type="button"
              onClick={() => setTab('reviews')}
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-copper px-4 text-[12px] font-semibold text-ink transition-colors hover:bg-copper-soft"
            >
              <Star className="h-3.5 w-3.5" /> Avaliar atendimento
            </button>
          ) : null}
          {active ? (
            <>
              <button
                type="button"
                disabled={!policy.canReschedule}
                onClick={() => setRescheduleTarget(item)}
                className="inline-flex h-9 items-center gap-1.5 rounded-full bg-ink px-4 text-[12px] font-semibold text-paper transition-colors hover:bg-carbon disabled:cursor-not-allowed disabled:opacity-35"
              >
                <RefreshCw className="h-3.5 w-3.5" /> Reagendar
              </button>
              <button
                type="button"
                disabled={!policy.canCancel}
                onClick={() => {
                  setCancelError(null);
                  setCancelTarget(item);
                }}
                className="inline-flex h-9 items-center gap-1.5 rounded-full border border-ink/15 px-4 text-[12px] font-semibold text-ink/70 transition-colors hover:border-red-300 hover:bg-red-50 hover:text-red-700 disabled:cursor-not-allowed disabled:opacity-35"
              >
                <XCircle className="h-3.5 w-3.5" /> Cancelar
              </button>
            </>
          ) : null}
          {active && !policy.canReschedule ? (
            <span className="text-[11.5px] text-ink/40">Reagendamento encerrado ({settings.rescheduleHours}h antes)</span>
          ) : null}
        </div>
      </article>
    );
  }

  const totalHistory = items.length;

  return (
    <>
      <section className="relative overflow-hidden bg-ink pb-12 pt-32 text-paper sm:pb-14 sm:pt-40">
        <div className="pointer-events-none absolute -right-40 top-0 h-[420px] w-[420px] rounded-full bg-copper/10 blur-[120px]" aria-hidden="true" />
        <div className="container-v relative">
          <div className="flex flex-col justify-between gap-6 md:flex-row md:items-end">
            <div>
              <div className="flex items-center gap-3 text-copper-soft">
                <span className="h-px w-9 bg-copper" />
                <span className="kicker">Minha conta</span>
              </div>
              <h1 className="mt-5 text-[clamp(2.3rem,5vw,4rem)] font-semibold leading-[0.98] tracking-[-0.05em]">
                Olá, <span className="font-serif font-normal italic text-copper-soft">{user.name.split(' ')[0]}.</span>
              </h1>
              <p className="mt-4 max-w-lg text-[14px] leading-relaxed text-white/55">
                Acompanhe seus próximos horários, acumule pontos no clube de fidelidade e avalie seus atendimentos.
              </p>
            </div>
            <div className="flex items-center gap-3">
              <Button href="/agendar" size="md">
                <CalendarPlus className="h-4 w-4" /> Agendar horário
              </Button>
              <button
                type="button"
                onClick={handleLogout}
                disabled={logoutLoading}
                className="inline-flex h-11 items-center gap-2 rounded-full border border-white/20 px-5 text-[13px] font-semibold text-white/80 transition-colors hover:border-copper-soft hover:text-copper-soft disabled:opacity-50"
              >
                {logoutLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <LogOut className="h-4 w-4" />}
                Sair
              </button>
            </div>
          </div>
        </div>
      </section>

      <section className="bg-paper py-10 sm:py-14">
        <div className="container-v">
          <div className="grid gap-8 lg:grid-cols-12">
            <aside className="lg:col-span-3">
              <nav className="flex gap-2 overflow-x-auto lg:sticky lg:top-24 lg:flex-col" aria-label="Seções da conta">
                {([
                  { id: 'overview', label: 'Visão geral', icon: LayoutDashboard, count: null },
                  { id: 'bookings', label: 'Meus agendamentos', icon: CalendarDays, count: upcoming.length },
                  { id: 'loyalty', label: 'Minha fidelidade', icon: Gift, count: null },
                  { id: 'reviews', label: 'Avaliações', icon: Star, count: reviewable.length },
                  { id: 'profile', label: 'Dados e segurança', icon: User, count: null },
                ] as const).map((entry) => {
                  const active = tab === entry.id;
                  return (
                    <button
                      key={entry.id}
                      type="button"
                      onClick={() => setTab(entry.id)}
                      aria-current={active ? 'page' : undefined}
                      className={`inline-flex shrink-0 items-center gap-2.5 rounded-full px-4 py-2.5 text-left text-[13px] font-semibold transition-colors lg:w-full lg:rounded-2xl ${
                        active ? 'bg-ink text-paper' : 'text-ink/60 hover:bg-ink/[0.04] hover:text-ink'
                      }`}
                    >
                      <entry.icon className="h-4 w-4" />
                      {entry.label}
                      {entry.count !== null && entry.count > 0 ? (
                        <span className={`ml-auto hidden rounded-full px-2 py-0.5 text-[10.5px] font-bold lg:inline ${active ? 'bg-copper text-ink' : 'bg-ink/8 text-ink/60'}`}>
                          {entry.count}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </nav>
              <div className="mt-6 hidden rounded-2xl border border-ink/10 bg-white/45 p-5 text-[12px] leading-relaxed text-ink/50 lg:block">
                <p className="font-semibold text-ink/70">Regras da casa</p>
                <p className="mt-1.5">
                  Cancelamento com até {settings.cancellationHours}h de antecedência e reagendamento com até {settings.rescheduleHours}h.
                </p>
              </div>
            </aside>

            <div className="lg:col-span-9">
              {tab === 'overview' ? (
                <div className="space-y-6">
                  <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                    <div className="rounded-[22px] bg-ink p-5 text-paper">
                      <span className="text-[10.5px] font-bold uppercase tracking-[0.16em] text-copper-soft">Saldo de pontos</span>
                      <p className="mt-2 text-[32px] font-semibold leading-none tracking-[-0.04em] tabular-nums">{loyalty.balance.toLocaleString('pt-BR')}</p>
                      <p className="mt-2 text-[11.5px] text-white/45">Total acumulado: {loyalty.totalEarned.toLocaleString('pt-BR')}</p>
                    </div>
                    <div className={`rounded-[22px] border p-5 ${TIER_STYLE[loyalty.tier].soft}`}>
                      <span className="text-[10.5px] font-bold uppercase tracking-[0.16em] opacity-60">Categoria atual</span>
                      <div className="mt-2 flex items-center gap-2">
                        <span className="text-[24px] font-semibold leading-none tracking-[-0.03em]">{TIER_LABEL[loyalty.tier]}</span>
                        <TierBadge tier={loyalty.tier} />
                      </div>
                      {loyalty.nextTier ? (
                        <p className="mt-2 text-[11.5px] opacity-70">
                          Faltam {formatBRL(loyalty.nextTier.remainingCents)} para {loyalty.nextTier.label}
                        </p>
                      ) : (
                        <p className="mt-2 text-[11.5px] opacity-70">Você está na categoria máxima.</p>
                      )}
                    </div>
                    <div className="rounded-[22px] border border-ink/10 bg-white/60 p-5">
                      <span className="text-[10.5px] font-bold uppercase tracking-[0.16em] text-ink/45">Atendimentos concluídos</span>
                      <p className="mt-2 text-[32px] font-semibold leading-none tracking-[-0.04em] text-ink tabular-nums">{completedCount}</p>
                      <p className="mt-2 text-[11.5px] text-ink/45">{totalHistory} registro{totalHistory === 1 ? '' : 's'} no total</p>
                    </div>
                    <div className="rounded-[22px] border border-ink/10 bg-white/60 p-5">
                      <span className="text-[10.5px] font-bold uppercase tracking-[0.16em] text-ink/45">Avaliações realizadas</span>
                      <p className="mt-2 text-[32px] font-semibold leading-none tracking-[-0.04em] text-ink tabular-nums">{reviews.length}</p>
                      <p className="mt-2 text-[11.5px] text-ink/45">
                        {reviewable.length > 0 ? `${reviewable.length} atendimento${reviewable.length === 1 ? '' : 's'} aguardando avaliação` : 'Tudo avaliado por aqui.'}
                      </p>
                    </div>
                  </div>

                  <div className="grid gap-6 xl:grid-cols-2">
                    <div className="rounded-[26px] border border-ink/10 bg-white/60 p-6">
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <span className="kicker text-copper-deep">Próximo horário</span>
                          <h2 className="mt-1.5 text-[20px] font-semibold tracking-[-0.03em] text-ink">Seu próximo atendimento</h2>
                        </div>
                        <button
                          type="button"
                          onClick={() => setTab('bookings')}
                          className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-copper-deep hover:text-copper"
                        >
                          Ver todos <ArrowRight className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      {nextAppointment ? (
                        <div className="mt-4 rounded-2xl border border-ink/10 bg-bone/70 p-4">
                          <div className="flex items-start gap-4">
                            <div className="flex h-[60px] w-[54px] shrink-0 flex-col items-center justify-center rounded-2xl bg-ink text-paper">
                              <span className="text-[9px] font-bold uppercase tracking-[0.16em] text-copper-soft">{weekdayShort(nextAppointment.booking.startsAt, tz)}</span>
                              <span className="mt-0.5 text-[22px] font-semibold leading-none tracking-[-0.03em] tabular-nums">{dayNumber(nextAppointment.booking.startsAt, tz)}</span>
                              <span className="mt-1 text-[9px] uppercase tracking-[0.12em] text-white/45">{monthShort(nextAppointment.booking.startsAt, tz)}</span>
                            </div>
                            <div className="min-w-0">
                              <p className="text-[15px] font-semibold tracking-[-0.02em] text-ink">{nextAppointment.booking.serviceName}</p>
                              <p className="mt-1 text-[12.5px] text-ink/60">
                                {formatDateLong(nextAppointment.booking.startsAt, tz)} às <strong className="font-semibold text-ink/80">{formatTime(nextAppointment.booking.startsAt, tz)}</strong>
                              </p>
                              <p className="mt-1 text-[12px] text-ink/50">com {nextAppointment.booking.barberName} · {formatBRL(nextAppointment.booking.priceCents)}</p>
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="mt-4 rounded-2xl border border-dashed border-ink/15 px-5 py-8 text-center">
                          <Scissors className="mx-auto h-5 w-5 text-ink/25" />
                          <p className="mt-2.5 text-[13.5px] font-semibold text-ink">Nenhum horário marcado</p>
                          <p className="mt-1 text-[12.5px] text-ink/50">Reserve seu próximo corte em poucos passos.</p>
                          <Button href="/agendar" variant="dark" size="sm" className="mt-4">
                            <CalendarPlus className="h-3.5 w-3.5" /> Agendar agora
                          </Button>
                        </div>
                      )}
                    </div>

                    <div className={`rounded-[26px] border p-6 ${TIER_STYLE[loyalty.tier].soft}`}>
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <span className="text-[10.5px] font-bold uppercase tracking-[0.16em] opacity-60">Clube de fidelidade</span>
                          <h2 className="mt-1.5 text-[20px] font-semibold tracking-[-0.03em]">Sua categoria {TIER_LABEL[loyalty.tier]}</h2>
                        </div>
                        <TierBadge tier={loyalty.tier} />
                      </div>
                      {loyalty.nextTier ? (
                        <>
                          <p className="mt-3 text-[12.5px] opacity-75">
                            Faltam <strong className="font-semibold">{formatBRL(loyalty.nextTier.remainingCents)}</strong> em atendimentos pagos para chegar à categoria {loyalty.nextTier.label}.
                          </p>
                          <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-white/50">
                            <div className={`h-full rounded-full ${TIER_STYLE[loyalty.tier].bar}`} style={{ width: `${Math.min(100, Math.max(2, loyalty.nextTier.progressPercent))}%` }} />
                          </div>
                          <p className="mt-1.5 text-[11px] opacity-60">{Math.min(100, loyalty.nextTier.progressPercent)}% do caminho</p>
                        </>
                      ) : (
                        <p className="mt-3 text-[12.5px] opacity-75">Você já está na categoria máxima do clube e aproveita todas as vantagens.</p>
                      )}
                      <div className="mt-4 flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => setTab('loyalty')}
                          className="inline-flex h-9 items-center gap-1.5 rounded-full bg-ink px-4 text-[12px] font-semibold text-paper transition-colors hover:bg-carbon"
                        >
                          <Gift className="h-3.5 w-3.5" /> Minha fidelidade
                        </button>
                        {availableRewards.length > 0 ? (
                          <span className="text-[12px] font-semibold opacity-75">{availableRewards.length} recompensa{availableRewards.length === 1 ? '' : 's'} disponível{availableRewards.length === 1 ? '' : 'eis'}</span>
                        ) : null}
                      </div>
                    </div>
                  </div>

                  <div className="grid gap-6 xl:grid-cols-2">
                    <div className="rounded-[26px] border border-ink/10 bg-white/60 p-6">
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <span className="kicker text-copper-deep">Recompensas</span>
                          <h2 className="mt-1.5 text-[20px] font-semibold tracking-[-0.03em] text-ink">Disponíveis para resgate</h2>
                        </div>
                        <button
                          type="button"
                          onClick={() => setTab('loyalty')}
                          className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-copper-deep hover:text-copper"
                        >
                          Ver catálogo <ArrowRight className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      {!loyalty.enabled ? (
                        <p className="mt-4 rounded-2xl border border-dashed border-ink/15 px-5 py-6 text-center text-[12.5px] text-ink/50">
                          O programa de fidelidade está temporariamente indisponível.
                        </p>
                      ) : availableRewards.length === 0 ? (
                        <p className="mt-4 rounded-2xl border border-dashed border-ink/15 px-5 py-6 text-center text-[12.5px] text-ink/50">
                          {loyalty.rewards.length === 0
                            ? 'Nenhuma recompensa cadastrada no momento.'
                            : `Você tem ${loyalty.balance.toLocaleString('pt-BR')} pontos. Continue acumulando para resgatar a próxima recompensa.`}
                        </p>
                      ) : (
                        <ul className="mt-4 space-y-2.5">
                          {availableRewards.slice(0, 4).map((reward) => (
                            <li key={reward.id} className="flex items-center justify-between gap-3 rounded-2xl border border-ink/10 bg-bone/60 px-4 py-3">
                              <div className="min-w-0">
                                <p className="truncate text-[13.5px] font-semibold text-ink">{reward.name}</p>
                                <p className="text-[11.5px] text-ink/50">{reward.pointsCost.toLocaleString('pt-BR')} pontos</p>
                              </div>
                              <button
                                type="button"
                                onClick={() => setTab('loyalty')}
                                className="shrink-0 rounded-full border border-ink/15 px-3.5 py-1.5 text-[11.5px] font-semibold text-ink/70 transition-colors hover:border-ink/40 hover:text-ink"
                              >
                                Resgatar
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>

                    <div className="rounded-[26px] border border-ink/10 bg-white/60 p-6">
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <span className="kicker text-copper-deep">Avaliações</span>
                          <h2 className="mt-1.5 text-[20px] font-semibold tracking-[-0.03em] text-ink">Suas avaliações</h2>
                        </div>
                        <button
                          type="button"
                          onClick={() => setTab('reviews')}
                          className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-copper-deep hover:text-copper"
                        >
                          Ver avaliações <ArrowRight className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      {reviewable.length > 0 ? (
                        <div className="mt-4 rounded-2xl border border-copper/40 bg-copper/10 p-4">
                          <p className="text-[13.5px] font-semibold text-ink">
                            {reviewable.length} atendimento{reviewable.length === 1 ? '' : 's'} aguardando sua avaliação
                          </p>
                          <p className="mt-1 text-[12px] leading-relaxed text-ink/60">
                            Conte como foi o atendimento e ajude outros clientes.
                          </p>
                          <button
                            type="button"
                            onClick={() => setTab('reviews')}
                            className="mt-3 inline-flex h-9 items-center gap-1.5 rounded-full bg-copper px-4 text-[12px] font-semibold text-ink transition-colors hover:bg-copper-soft"
                          >
                            <Star className="h-3.5 w-3.5" /> Avaliar agora
                          </button>
                        </div>
                      ) : reviews.length > 0 ? (
                        <div className="mt-4 space-y-3">
                          {reviews.slice(0, 2).map((review) => (
                            <div key={review.id} className="rounded-2xl border border-ink/10 bg-bone/60 px-4 py-3">
                              <div className="flex items-center justify-between gap-3">
                                <span className="text-[13px] font-semibold text-ink">{review.serviceName}</span>
                                <Stars value={review.rating} />
                              </div>
                              <p className="mt-1 text-[11.5px] text-ink/50">com {review.barberName} · {formatDateLong(review.appointmentStartsAt, tz)}</p>
                              {review.reply ? (
                                <p className="mt-2 border-l-2 border-copper pl-2.5 text-[12px] text-ink/60">{review.reply}</p>
                              ) : null}
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="mt-4 rounded-2xl border border-dashed border-ink/15 px-5 py-6 text-center text-[12.5px] text-ink/50">
                          Depois de um atendimento concluído, você pode avaliar o profissional por aqui.
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              ) : null}

              {tab === 'bookings' ? (
                <div className="space-y-10">
                  <div>
                    <div className="flex items-end justify-between gap-4">
                      <div>
                        <span className="kicker text-copper-deep">Próximos</span>
                        <h2 className="mt-1.5 text-[24px] font-semibold tracking-[-0.035em] text-ink">Seus horários reservados</h2>
                      </div>
                      <span className="text-[12px] text-ink/40">{upcoming.length} agendamento{upcoming.length === 1 ? '' : 's'}</span>
                    </div>
                    {upcoming.length === 0 ? (
                      <div className="mt-5 rounded-[24px] border border-dashed border-ink/15 px-6 py-12 text-center">
                        <Scissors className="mx-auto h-6 w-6 text-ink/25" />
                        <p className="mt-3 text-[15px] font-semibold text-ink">Nenhum horário marcado</p>
                        <p className="mx-auto mt-1.5 max-w-sm text-[13px] leading-relaxed text-ink/50">
                          Que tal reservar o próximo corte agora? Você escolhe o serviço, o profissional e o melhor horário.
                        </p>
                        <Button href="/agendar" variant="dark" className="mt-5">
                          <CalendarPlus className="h-4 w-4" /> Agendar horário
                        </Button>
                      </div>
                    ) : (
                      <div className="mt-5 space-y-3.5">{upcoming.map(renderCard)}</div>
                    )}
                  </div>

                  <div>
                    <div className="flex items-end justify-between gap-4">
                      <div>
                        <span className="kicker text-ink/40">Histórico</span>
                        <h2 className="mt-1.5 text-[24px] font-semibold tracking-[-0.035em] text-ink">Atendimentos anteriores</h2>
                      </div>
                      <span className="text-[12px] text-ink/40">{history.length} registro{history.length === 1 ? '' : 's'}</span>
                    </div>
                    {history.length === 0 ? (
                      <p className="mt-5 rounded-2xl border border-dashed border-ink/15 px-6 py-8 text-center text-[13px] text-ink/50">
                        Seus atendimentos concluídos e cancelamentos aparecerão aqui.
                      </p>
                    ) : (
                      <div className="mt-5 space-y-3.5">{history.map(renderCard)}</div>
                    )}
                  </div>
                </div>
              ) : null}

              {tab === 'loyalty' ? (
                <LoyaltyTab loyalty={loyalty} timezone={tz} onRefresh={refreshLoyalty} />
              ) : null}

              {tab === 'reviews' ? (
                <ReviewsTab
                  reviews={reviews}
                  reviewable={reviewable}
                  timezone={tz}
                  onData={(data) => {
                    setReviews(data.reviews);
                    setReviewable(data.reviewable);
                  }}
                />
              ) : null}

              {tab === 'profile' ? (
                <ProfileTab
                  user={{ name: user.name, email: user.email, phone: user.phone }}
                  prefs={user.prefs}
                  onSaved={(updated, prefs) => {
                    setUser((u) => ({ ...u, ...updated, prefs }));
                    router.refresh();
                  }}
                />
              ) : null}

              {tab === 'overview' ? (
                <p className="mt-8 text-[11.5px] text-ink/35">
                  {loyalty.pointsPerReal.toLocaleString('pt-BR', { maximumFractionDigits: 2 })} ponto(s) por R$ 1,00 pago
                  {loyalty.expiryDays > 0 ? ` · validade dos pontos: ${loyalty.expiryDays} dias` : ' · pontos sem expiração'}
                </p>
              ) : null}
            </div>
          </div>
        </div>
      </section>

      <ConfirmDialog
        open={Boolean(cancelTarget)}
        title="Cancelar este agendamento?"
        description={cancelTarget ? (
          <>
            O horário de <strong className="font-semibold text-ink">{formatDateLong(cancelTarget.booking.startsAt, tz)} às {formatTime(cancelTarget.booking.startsAt, tz)}</strong> com {cancelTarget.booking.barberName} será liberado para outros clientes. Essa ação não pode ser desfeita.
          </>
        ) : ''}
        confirmLabel={cancelLoading ? 'Cancelando…' : 'Sim, cancelar'}
        cancelLabel="Manter agendamento"
        loading={cancelLoading}
        error={cancelError}
        onConfirm={handleCancel}
        onClose={() => {
          setCancelTarget(null);
          setCancelError(null);
        }}
      />

      {rescheduleTarget ? (
        <BookingRescheduleModal
          open={Boolean(rescheduleTarget)}
          onClose={() => setRescheduleTarget(null)}
          mode="account"
          booking={rescheduleTarget.booking}
          barbers={barbers}
          timezone={tz}
          todayStr={todayStr}
          maxDateStr={maxDateStr}
          onDone={(result) => {
            const id = rescheduleTarget.booking.id;
            setItems((list) => list.map((item) => item.booking.id === id ? { booking: result.booking, policy: result.policy } : item));
            setRescheduleTarget(null);
          }}
        />
      ) : null}
    </>
  );
}
