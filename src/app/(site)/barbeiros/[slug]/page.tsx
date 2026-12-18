import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import {
  ArrowUpRight, BadgePercent, CalendarCheck, ChevronRight, Clock, Globe, Instagram, Star,
} from 'lucide-react';
import { getBarberPublicProfileBySlug } from '@/lib/data';
import { Reveal } from '@/components/site/Reveal';
import { Button } from '@/components/ui/Button';
import { Stars } from '@/components/account/parts';
import { WEEKDAYS_SHORT, firstName, formatBRL, formatDuration } from '@/lib/format';
import type { BarberPublicProfile } from '@/types/barber-management';

export const dynamic = 'force-dynamic';

type Params = Promise<{ slug: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { slug } = await params;
  const profile = await getBarberPublicProfileBySlug(decodeURIComponent(slug)).catch(() => null);
  if (!profile) return { title: 'Profissional não encontrado' };
  const description = profile.barber.bio
    ? profile.barber.bio.slice(0, 155)
    : `${profile.barber.name}, da Vértice Barbearia: veja serviços, preços e horários para agendar.`;
  return {
    title: `${profile.barber.name} · Profissional`,
    description,
    openGraph: { title: `${profile.barber.name} · Profissional`, description },
  };
}

function socialHref(kind: 'instagram' | 'facebook' | 'tiktok' | 'website', value: string | null): string | null {
  if (!value) return null;
  const v = value.trim();
  if (!v) return null;
  if (/^https?:\/\//i.test(v)) return v;
  const handle = v.replace(/^@/, '');
  if (!handle) return null;
  if (kind === 'instagram') return `https://instagram.com/${handle}`;
  if (kind === 'facebook') return `https://facebook.com/${handle}`;
  if (kind === 'tiktok') return `https://tiktok.com/@${handle}`;
  return null;
}

type SocialIcon = React.ComponentType<{ className?: string; strokeWidth?: number }>;

function SocialLink({ href, label, icon: Icon }: { href: string | null; label: string; icon: SocialIcon }) {
  if (!href) return null;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex h-10 items-center gap-2 rounded-full border border-white/20 bg-white/[0.04] px-4 text-[12.5px] font-semibold text-white/80 transition-colors hover:border-copper-soft hover:text-copper-soft"
    >
      <Icon className="h-4 w-4" strokeWidth={1.8} />
      {label}
    </a>
  );
}

function FacebookIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z" />
    </svg>
  );
}

function TikTokIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M9 12a4 4 0 1 0 4 4V4a5 5 0 0 0 5 5" />
    </svg>
  );
}

export default async function BarberPublicPage({ params }: { params: Params }) {
  const { slug } = await params;
  const profile = await getBarberPublicProfileBySlug(decodeURIComponent(slug));
  if (!profile) notFound();

  const { barber, offers, gallery, rating, schedule } = profile as BarberPublicProfile;
  const bookingBase = `/agendar?barbeiro=${barber.slug}`;
  const instagramHref = socialHref('instagram', barber.instagram);
  const facebookHref = socialHref('facebook', barber.facebook);
  const tiktokHref = socialHref('tiktok', barber.tiktok);
  const websiteHref = socialHref('website', barber.website);
  const hasSocial = Boolean(instagramHref || facebookHref || tiktokHref || websiteHref);

  const galleryByCategory = new Map<string, typeof gallery>();
  for (const item of gallery) {
    const key = item.category || 'Geral';
    const list = galleryByCategory.get(key) ?? [];
    list.push(item);
    galleryByCategory.set(key, list);
  }
  const workDays = schedule.filter((day) => !day.isDayOff);

  return (
    <>
      {/* ------------------------------------------------------------- Hero */}
      <section className="relative overflow-hidden bg-ink pb-16 pt-32 text-paper sm:pb-20 sm:pt-40">
        <div className="pointer-events-none absolute -right-40 top-0 h-[460px] w-[460px] rounded-full bg-copper/10 blur-[120px]" aria-hidden="true" />
        <div className="container-v relative">
          <nav aria-label="Trilha de navegação" className="flex items-center gap-1.5 text-[11.5px] text-white/40">
            <Link href="/" className="transition-colors hover:text-white/75">Início</Link>
            <ChevronRight className="h-3 w-3" />
            <Link href="/#equipe" className="transition-colors hover:text-white/75">Equipe</Link>
            <ChevronRight className="h-3 w-3" />
            <span className="text-white/70">{barber.name}</span>
          </nav>

          <div className="mt-8 grid gap-8 md:grid-cols-[minmax(0,300px)_minmax(0,1fr)] md:items-end lg:grid-cols-[minmax(0,360px)_minmax(0,1fr)] lg:gap-14">
            <Reveal>
              <div className="relative aspect-[4/5] w-full max-w-[360px] overflow-hidden rounded-[26px] border border-white/10 bg-graphite">
                {barber.photoUrl ? (
                  <Image
                    src={barber.photoUrl}
                    alt={`Retrato de ${barber.name}`}
                    fill
                    priority
                    sizes="(min-width: 1024px) 360px, (min-width: 768px) 300px, 90vw"
                    className="object-cover object-top"
                  />
                ) : (
                  <div className="flex h-full items-center justify-center text-6xl font-semibold text-white/20">{firstName(barber.name)}</div>
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-ink/70 via-transparent to-transparent" />
              </div>
            </Reveal>

            <Reveal delay={80}>
              <div className="flex items-center gap-3 text-copper-soft">
                <span className="h-px w-9 bg-copper" />
                <span className="kicker">Barbeiro Vértice</span>
              </div>
              <h1 className="mt-5 text-[clamp(2.6rem,5.8vw,4.8rem)] font-semibold leading-[1.06] tracking-[-0.02em]">
                {barber.name}
              </h1>

              {barber.specialties.length > 0 ? (
                <div className="mt-4 flex flex-wrap gap-1.5">
                  {barber.specialties.map((item) => (
                    <span key={item} className="rounded-full border border-white/15 bg-white/[0.05] px-3 py-1 text-[11.5px] font-semibold text-white/75">
                      {item}
                    </span>
                  ))}
                </div>
              ) : null}

              {rating.total > 0 ? (
                <div className="mt-5 flex flex-wrap items-center gap-3">
                  <span className="inline-flex items-center gap-1 rounded-full bg-white/[0.06] px-3 py-1.5 text-[13px] font-bold text-paper">
                    <Star className="h-4 w-4 fill-copper text-copper" strokeWidth={1.4} />
                    {rating.avgBarberRating.toFixed(1)}
                  </span>
                  <Stars value={Math.round(rating.avgBarberRating)} className="h-4 w-4 text-white/20" />
                  <span className="text-[12.5px] text-white/50">
                    nota do profissional · atendimento {rating.avgRating.toFixed(1)} · {rating.total} avaliaç{rating.total === 1 ? 'ão' : 'ões'}
                  </span>
                </div>
              ) : (
                <p className="mt-5 text-[12.5px] text-white/45">Ainda não tem avaliações.</p>
              )}

              {barber.bio ? (
                <p className="mt-6 max-w-2xl text-[15px] leading-relaxed text-white/65">{barber.bio}</p>
              ) : null}

              {barber.experience ? (
                <div className="mt-5 max-w-2xl border-l-2 border-copper pl-4">
                  <p className="text-[10.5px] font-bold uppercase tracking-[0.18em] text-copper-soft">Experiência profissional</p>
                  <p className="mt-1.5 whitespace-pre-line text-[13.5px] leading-relaxed text-white/60">{barber.experience}</p>
                </div>
              ) : null}

              {hasSocial ? (
                <div className="mt-6 flex flex-wrap items-center gap-2">
                  <SocialLink href={instagramHref} label="Instagram" icon={Instagram} />
                  <SocialLink href={facebookHref} label="Facebook" icon={FacebookIcon} />
                  <SocialLink href={tiktokHref} label="TikTok" icon={TikTokIcon} />
                  <SocialLink href={websiteHref} label="Site" icon={Globe} />
                </div>
              ) : null}

              <div className="mt-8 flex flex-wrap items-center gap-3">
                <Button href={bookingBase} size="lg">
                  <CalendarCheck className="h-4 w-4" />
                  Agendar horário
                </Button>
                {offers.length > 0 ? (
                  <a href="#servicos" className="link-line text-[13px] font-semibold text-white/80 hover:text-white">
                    Ver serviços e preços
                  </a>
                ) : null}
              </div>
            </Reveal>
          </div>
        </div>
      </section>

      {/* --------------------------------------------------------- Serviços */}
      <section id="servicos" className="scroll-mt-20 bg-paper py-16 sm:py-20">
        <div className="container-v">
          <Reveal>
            <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <span className="kicker text-copper-deep">Serviços e valores</span>
                <h2 className="mt-3 text-[clamp(1.9rem,3.6vw,2.9rem)] font-semibold leading-[1.12] tracking-[-0.015em] text-ink">
                  Serviços com <span className="font-serif font-normal italic text-copper-deep">{firstName(barber.name)}.</span>
                </h2>
              </div>
              <p className="max-w-xs text-[13px] leading-relaxed text-ink/50">
                Preços e promoções são atualizados pelo próprio profissional. O valor final aparece na confirmação do agendamento.
              </p>
            </div>
          </Reveal>

          {offers.length === 0 ? (
            <div className="mt-10 rounded-3xl border border-dashed border-ink/15 px-6 py-16 text-center">
              <p className="text-lg font-semibold tracking-tight text-ink">Sem serviços no momento</p>
              <p className="mx-auto mt-2 max-w-sm text-sm text-ink/50">
                Este profissional ainda não publicou serviços. Escolha outro barbeiro da equipe.
              </p>
            </div>
          ) : (
            <div className="mt-10 grid gap-5 md:grid-cols-2">
              {offers.map((offer, index) => {
                const hasPromo = offer.promoActive && offer.effectivePriceCents < offer.priceCents;
                return (
                  <Reveal key={offer.serviceId} delay={Math.min(index * 40, 160)} as="article" className="group flex flex-col overflow-hidden rounded-[22px] border border-ink/10 bg-white/60 sm:flex-row">
                    <div className="relative h-40 w-full shrink-0 overflow-hidden bg-graphite sm:h-auto sm:w-[150px]">
                      {offer.imageUrl ? (
                        <Image
                          src={offer.imageUrl}
                          alt={offer.name}
                          fill
                          sizes="(min-width: 640px) 150px, 100vw"
                          className="object-cover transition-transform duration-700 group-hover:scale-105"
                        />
                      ) : (
                        <div className="flex h-full items-center justify-center text-[11px] font-bold tracking-[0.16em] text-white/30">
                          {String(index + 1).padStart(2, '0')}
                        </div>
                      )}
                      {hasPromo ? (
                        <span className="absolute left-3 top-3 inline-flex items-center gap-1 rounded-full bg-copper px-2.5 py-0.5 text-[10.5px] font-bold text-ink">
                          <BadgePercent className="h-3 w-3" /> {offer.promoLabel ?? 'Promoção'}
                        </span>
                      ) : null}
                    </div>
                    <div className="flex min-w-0 flex-1 flex-col p-5">
                      <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-copper-deep">{offer.category}</p>
                      <div className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                        <h3 className="text-[19px] font-semibold tracking-[-0.03em] text-ink">{offer.name}</h3>
                        <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-ink/45">
                          <Clock className="h-3.5 w-3.5" strokeWidth={1.8} /> {formatDuration(offer.durationMin)}
                        </span>
                      </div>
                      {offer.description ? (
                        <p className="mt-2 text-[13px] leading-relaxed text-ink/60">{offer.description}</p>
                      ) : null}
                      <div className="mt-4 flex flex-wrap items-end justify-between gap-3 border-t border-ink/10 pt-4">
                        <div>
                          {hasPromo ? (
                            <>
                              <p className="text-[11.5px] text-ink/40 line-through">{formatBRL(offer.priceCents)}</p>
                              <p className="flex items-baseline gap-1.5">
                                <span className="text-[22px] font-semibold tracking-[-0.03em] text-ink tabular-nums">{formatBRL(offer.effectivePriceCents)}</span>
                                <span className="text-[11px] font-bold text-copper-deep">promocional</span>
                              </p>
                            </>
                          ) : (
                            <span className="text-[22px] font-semibold tracking-[-0.03em] text-ink tabular-nums">{formatBRL(offer.effectivePriceCents)}</span>
                          )}
                        </div>
                        <Link
                          href={`${bookingBase}&servico=${offer.slug}`}
                          className="inline-flex h-10 items-center gap-2 rounded-full border border-ink/15 px-4 text-[12.5px] font-bold text-ink transition-colors hover:border-ink hover:bg-ink hover:text-paper"
                        >
                          Agendar
                          <ArrowUpRight className="h-3.5 w-3.5" />
                        </Link>
                      </div>
                    </div>
                  </Reveal>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* ---------------------------------------------------------- Galeria */}
      {gallery.length > 0 ? (
        <section id="galeria" className="scroll-mt-20 bg-bone py-16 sm:py-20">
          <div className="container-v">
            <Reveal>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                <div>
                  <span className="kicker text-copper-deep">Galeria de trabalhos</span>
                  <h2 className="mt-3 text-[clamp(1.9rem,3.6vw,2.9rem)] font-semibold leading-[1.12] tracking-[-0.015em] text-ink">
                    Trabalhos de <span className="font-serif font-normal italic text-copper-deep">{firstName(barber.name)}.</span>
                  </h2>
                </div>
                <p className="max-w-xs text-[13px] leading-relaxed text-ink/50">Fotos de cortes e barbas feitos aqui, separadas por categoria.</p>
              </div>
            </Reveal>

            <div className="mt-10 space-y-10">
              {Array.from(galleryByCategory.entries()).map(([category, items]) => (
                <div key={category}>
                  <div className="flex items-center gap-3">
                    <h3 className="text-[11px] font-bold uppercase tracking-[0.18em] text-ink/55">{category}</h3>
                    <span className="h-px flex-1 bg-ink/10" />
                    <span className="text-[11px] font-medium text-ink/35">{items.length} foto{items.length === 1 ? '' : 's'}</span>
                  </div>
                  <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                    {items.map((item) => (
                      <figure key={item.id} className="group relative aspect-square overflow-hidden rounded-2xl bg-graphite">
                        <Image
                          src={item.imageUrl}
                          alt={item.description || `Trabalho de ${barber.name} — ${category}`}
                          fill
                          sizes="(min-width: 1024px) 25vw, (min-width: 640px) 33vw, 50vw"
                          className="object-cover transition-transform duration-700 group-hover:scale-105"
                        />
                        {item.isProfilePhoto || item.featured ? (
                          <span className="absolute left-2.5 top-2.5 rounded-full bg-ink/80 px-2 py-0.5 text-[10px] font-bold text-paper backdrop-blur-sm">
                            {item.isProfilePhoto ? 'Foto principal' : 'Destaque'}
                          </span>
                        ) : null}
                        {item.description ? (
                          <figcaption className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-ink/85 to-transparent px-3 pb-2.5 pt-8 text-[11.5px] font-medium leading-snug text-paper opacity-0 transition-opacity duration-300 group-hover:opacity-100">
                            {item.description}
                          </figcaption>
                        ) : null}
                      </figure>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      ) : null}

      {/* --------------------------------------------- Horários + CTA final */}
      <section className="bg-paper py-16 sm:py-20">
        <div className="container-v grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,420px)] lg:items-start">
          <Reveal>
            <span className="kicker text-copper-deep">Quando atende</span>
            <h2 className="mt-3 text-[clamp(1.7rem,3vw,2.4rem)] font-semibold leading-[1.12] tracking-[-0.015em] text-ink">
              Agenda de <span className="font-serif font-normal italic text-copper-deep">{firstName(barber.name)}</span>
            </h2>
            {workDays.length > 0 ? (
              <ul className="mt-6 grid gap-2 sm:grid-cols-2">
                {schedule.map((day) => (
                  <li key={day.weekday} className="flex items-center justify-between gap-3 rounded-xl border border-ink/10 bg-white/50 px-4 py-2.5 text-[13px]">
                    <span className={`w-9 font-bold ${day.isDayOff ? 'text-ink/35' : 'text-ink/75'}`}>{WEEKDAYS_SHORT[day.weekday]}</span>
                    {day.isDayOff ? (
                      <span className="text-ink/35">Folga</span>
                    ) : (
                      <span className="text-right text-ink/60">
                        {day.startTime} – {day.endTime}
                        {day.breakStart && day.breakEnd ? <span className="block text-[11px] text-ink/35">Pausa {day.breakStart} – {day.breakEnd}</span> : null}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-4 text-[13px] text-ink/50">Horários ainda não definidos. Veja na agenda os próximos horários livres.</p>
            )}
            <p className="mt-3 text-[12px] leading-relaxed text-ink/45">
              Os horários livres já descontam os agendamentos confirmados e as folgas.
            </p>
          </Reveal>

          <Reveal delay={80} className="rounded-[24px] bg-ink p-7 text-paper sm:p-9">
            <span className="kicker text-copper-soft">Reserve seu horário</span>
            <h2 className="mt-3 text-[26px] font-semibold leading-[1.12] tracking-[-0.015em]">
              Escolha o dia e <span className="font-serif font-normal italic text-copper-soft">venha cortar.</span>
            </h2>
            <p className="mt-3 text-[13.5px] leading-relaxed text-white/55">
              Veja os horários livres de {firstName(barber.name)}, escolha o serviço e confirme. Você recebe um código para acompanhar a reserva.
            </p>
            <div className="mt-6 flex flex-wrap items-center gap-3">
              <Button href={bookingBase} size="lg">
                <CalendarCheck className="h-4 w-4" />
                Agendar com {firstName(barber.name)}
              </Button>
              <Link href="/#equipe" className="link-line text-[13px] font-semibold text-white/75 hover:text-white">
                Ver toda a equipe
              </Link>
            </div>
          </Reveal>
        </div>
      </section>
    </>
  );
}
