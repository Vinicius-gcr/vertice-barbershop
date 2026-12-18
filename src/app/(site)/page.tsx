import Image from 'next/image';
import Link from 'next/link';
import {
  ArrowDown, ArrowUpRight, CalendarDays, Check, Clock, MapPin, MessageCircle, Navigation, Phone, Star,
} from 'lucide-react';
import { getSiteData } from '@/lib/data';
import { OpenStatus } from '@/components/site/OpenStatus';
import { Reveal } from '@/components/site/Reveal';
import { ServiceShowcase } from '@/components/site/ServiceShowcase';
import { GalleryGrid } from '@/components/site/GalleryGrid';
import { SectionIntro } from '@/components/site/SectionIntro';
import { Button } from '@/components/ui/Button';
import {
  WEEKDAYS, dateStrInTz, firstName, formatBRL, formatDateShort, formatDuration, onlyDigits, weekdayOfDateStr,
} from '@/lib/format';
import { fullAddress, mapsDirectionsUrl, mapsEmbedUrl, whatsappHref } from '@/lib/links';

export default async function HomePage() {
  const { settings, services, barbers, reviews, gallery, hours, reviewSummary } = await getSiteData();
  const todayWeekday = weekdayOfDateStr(dateStrInTz(new Date(), settings.timezone));
  const address = fullAddress(settings);
  const avgRating = reviews.length ? reviews.reduce((sum, r) => sum + r.rating, 0) / reviews.length : 0;
  const verifiedComments = reviewSummary.comments.filter((c) => c.comment && c.comment.trim().length > 0);
  const hasVerifiedReviews = reviewSummary.total > 0;
  const featuredServices = services.slice(0, 7);
  const barbersList = barbers.slice(0, 3);
  const phoneDigits = onlyDigits(settings.phone);
  const telHref = phoneDigits ? `tel:+${phoneDigits.length <= 11 ? `55${phoneDigits}` : phoneDigits}` : '';
  const whatsapp = whatsappHref(settings.whatsapp, 'Oi! Quero agendar um horário.');
  const cheapest = services.length ? Math.min(...services.map((s) => s.priceCents)) : 0;

  return (
    <>
      {/* ---------------------------------------------------------------- Hero */}
      <section className="relative flex min-h-[100svh] items-end overflow-hidden bg-ink text-paper lg:items-center">
        <Image
          src="/images/hero.jpg"
          alt="Barbeiro finalizando a barba de um cliente na Vértice Barbearia"
          fill
          preload
          sizes="100vw"
          className="object-cover object-[70%_center]"
        />
        <div className="absolute inset-0 bg-[linear-gradient(90deg,rgba(9,9,10,0.97)_0%,rgba(9,9,10,0.86)_30%,rgba(9,9,10,0.36)_66%,rgba(9,9,10,0.12)_100%)]" />
        <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(9,9,10,0.55)_0%,rgba(9,9,10,0)_22%,rgba(9,9,10,0)_68%,rgba(9,9,10,0.82)_100%)]" />

        <div className="container-v relative z-10 pb-20 pt-36 lg:pb-24 lg:pt-32">
          <div className="max-w-[700px]">
            <Reveal>
              <div className="flex items-center gap-3 text-copper-soft">
                <span className="h-px w-9 bg-copper" />
                <span className="kicker">Corte e barba · {settings.addressCity || 'São Paulo'}</span>
              </div>
            </Reveal>

            <Reveal delay={90}>
              <h1 className="mt-7 text-[clamp(3.35rem,8.4vw,7.7rem)] font-semibold leading-[1.04] tracking-[-0.025em] text-paper">
                Corte, barba
                <br />
                e <span className="font-serif font-normal italic tracking-[-0.015em] text-copper-soft">boa conversa.</span>
              </h1>
            </Reveal>

            <Reveal delay={180}>
              <p className="mt-8 max-w-[480px] text-[15px] leading-relaxed text-white/65 sm:text-base">
                Corte clássico, degradê, barba na navalha e acabamento no capricho. A gente ouve o que você quer e faz sem correria. Hora marcada, sem fila.
              </p>
            </Reveal>

            <Reveal delay={260}>
              <div className="mt-9 flex flex-col items-start gap-5 sm:flex-row sm:items-center sm:gap-7">
                <Button href="/agendar" size="lg" className="w-full sm:w-auto">
                  <CalendarDays className="h-4 w-4" strokeWidth={1.9} />
                  Agendar horário
                  <ArrowUpRight className="h-4 w-4" strokeWidth={2} />
                </Button>
                <Link href="/servicos" className="link-line text-[13px] font-semibold text-white/85 hover:text-white">
                  Ver serviços
                </Link>
              </div>
            </Reveal>

            <Reveal delay={340}>
              <div className="mt-11 flex flex-wrap items-center gap-x-6 gap-y-3 border-t border-white/10 pt-5 text-[12px] text-white/50 sm:max-w-[540px]">
                <OpenStatus hours={hours} tz={settings.timezone} />
                <span className="hidden h-3.5 w-px bg-white/15 sm:block" />
                <span className="inline-flex items-center gap-2">
                  <Clock className="h-3.5 w-3.5 text-white/40" strokeWidth={1.7} />
                  Atendimento com hora marcada
                </span>
              </div>
            </Reveal>
          </div>
        </div>

        <div className="absolute bottom-8 left-1/2 z-10 hidden -translate-x-1/2 flex-col items-center gap-2 text-white/35 lg:flex" aria-hidden="true">
          <span className="text-[9px] font-semibold uppercase tracking-[0.3em]">Role</span>
          <ArrowDown className="h-3.5 w-3.5" />
        </div>
        <span className="absolute right-7 top-1/2 z-10 hidden -translate-y-1/2 rotate-180 text-[9px] font-semibold uppercase tracking-[0.34em] text-white/30 [writing-mode:vertical-rl] xl:block" aria-hidden="true">
          Corte · Barba · Acabamento
        </span>
      </section>

      {/* ------------------------------------------------------------ Serviços */}
      <section id="servicos" className="bg-paper py-24 sm:py-28 lg:py-36">
        <div className="container-v">
          <Reveal>
            <SectionIntro
              index="01"
              label="Serviços"
              title={<>Corte, barba<br />e <span className="font-serif font-normal italic text-copper-deep">acabamento.</span></>}
              description="Veja o que a gente faz, quanto tempo leva e quanto custa. Escolha o serviço e reserve o horário."
              action={
                <Link href="/servicos" className="link-line text-[13px] font-semibold text-ink/75 hover:text-ink">
                  Ver todos <ArrowUpRight className="h-4 w-4" />
                </Link>
              }
            />
          </Reveal>
          <Reveal delay={100} className="mt-14">
            <ServiceShowcase services={featuredServices} />
          </Reveal>
          {services.length > 0 ? (
            <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-2 text-[12px] text-ink/45">
              <span>A partir de {formatBRL(cheapest)}</span>
              <span className="h-1 w-1 rounded-full bg-ink/20" />
              <span>Tempo de cada serviço no card</span>
              <span className="h-1 w-1 rounded-full bg-ink/20" />
              <span>Pagamento na barbearia</span>
            </div>
          ) : null}
        </div>
      </section>

      {/* --------------------------------------------------------------- A casa */}
      <section id="a-casa" className="overflow-hidden bg-bone py-24 sm:py-28 lg:py-36">
        <div className="container-v">
          <div className="grid items-center gap-16 lg:grid-cols-12 lg:gap-10">
            <Reveal className="lg:col-span-6">
              <div className="relative mx-auto w-full max-w-[500px] pb-20 pr-12 sm:pr-16">
                <div className="relative aspect-[4/5] overflow-hidden rounded-[24px] bg-graphite">
                  <Image
                    src="/images/about.jpg"
                    alt="Mãos do barbeiro trabalhando com tesoura e pente"
                    fill
                    sizes="(min-width: 1024px) 40vw, 90vw"
                    className="object-cover"
                  />
                </div>
                <div className="absolute bottom-0 right-0 aspect-square w-[48%] overflow-hidden rounded-[20px] border-[7px] border-bone bg-bone shadow-soft">
                  <Image
                    src="/images/atelier.jpg"
                    alt="Ferramentas clássicas de barbearia sobre bancada de pedra"
                    fill
                    sizes="(min-width: 1024px) 20vw, 45vw"
                    className="object-cover"
                  />
                </div>
                <div className="absolute left-5 top-5 rounded-full border border-white/15 bg-ink/55 px-4 py-2 text-[10px] font-semibold uppercase tracking-[0.2em] text-white/85 backdrop-blur">
                  Feito à mão, sem pressa
                </div>
              </div>
            </Reveal>

            <div className="lg:col-span-6 lg:pl-10">
              <Reveal>
                <SectionIntro
                  index="02"
                  label="A casa"
                  title={<>Barbearia de bairro,<br /><span className="font-serif font-normal italic text-copper-deep">serviço profissional.</span></>}
                />
              </Reveal>
              <Reveal delay={100}>
                <div className="mt-7 max-w-xl space-y-5 text-[14.5px] leading-[1.8] text-ink/65">
                  <p>
                    A Vértice é uma barbearia de bairro com agenda enxuta. Trabalhamos com hora marcada: você chega, senta e é atendido sem espera.
                  </p>
                  <p>
                    Do corte social ao degradê, o combinado é sempre feito antes de começar. A gente pergunta o que você usa no dia a dia, olha o formato do seu rosto e faz do jeito que você pediu.
                  </p>
                </div>
              </Reveal>

              <Reveal delay={160}>
                <ul className="mt-10 max-w-xl border-t border-ink/10">
                  {[
                    ['01', 'Horário marcado, sem fila', 'Você reserva, chega na hora e senta na cadeira.'],
                    ['02', 'Cuidado no acabamento', 'Cabelo, barba e pele recebem o produto certo no final.'],
                    ['03', 'Conversa antes da tesoura', 'A gente entende o que você quer antes de começar.'],
                  ].map(([num, title, text]) => (
                    <li key={num} className="grid grid-cols-[36px_1fr] gap-4 border-b border-ink/10 py-4">
                      <span className="pt-0.5 text-[10px] font-bold tracking-[0.18em] text-copper">{num}</span>
                      <span>
                        <span className="block text-[14.5px] font-semibold tracking-[-0.01em] text-ink">{title}</span>
                        <span className="mt-1 block text-[13px] leading-relaxed text-ink/50">{text}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              </Reveal>

              <Reveal delay={220}>
                <div className="mt-9 flex flex-wrap items-center gap-5">
                  <Button href="/#equipe" variant="dark" size="md">
                    Conhecer a equipe
                    <ArrowUpRight className="h-4 w-4" />
                  </Button>
                  <p className="text-[12px] leading-snug text-ink/45">
                    Horários atualizados na hora<br />a cada agendamento.
                  </p>
                </div>
              </Reveal>
            </div>
          </div>
        </div>
      </section>

      {/* -------------------------------------------------------------- Galeria */}
      <section id="galeria" className="relative overflow-hidden bg-ink py-24 text-paper sm:py-28 lg:py-36">
        <div className="pointer-events-none absolute -right-52 top-0 h-[520px] w-[520px] rounded-full bg-copper/10 blur-[130px]" aria-hidden="true" />
        <div className="container-v relative">
          <Reveal>
            <SectionIntro
              tone="dark"
              index="03"
              label="Portfólio"
              title={<>Cortes feitos<br /><span className="font-serif font-normal italic text-copper-soft">aqui dentro.</span></>}
              description="Fotos de cortes, barbas e acabamentos feitos na cadeira. Toque numa foto para ampliar."
              action={
                <Button href="/agendar" variant="outline-light" size="md">
                  Agendar meu corte
                  <ArrowUpRight className="h-4 w-4" />
                </Button>
              }
            />
          </Reveal>
          <Reveal delay={100} className="mt-14">
            <GalleryGrid items={gallery} />
          </Reveal>
        </div>
      </section>

      {/* ---------------------------------------------------------------- Equipe */}
      <section id="equipe" className="bg-paper py-24 sm:py-28 lg:py-36">
        <div className="container-v">
          <Reveal>
            <SectionIntro
              index="04"
              label="Cadeiras"
              title={<>Quem corta<br /><span className="font-serif font-normal italic text-copper-deep">aqui.</span></>}
              description="Veja o perfil de cada barbeiro e escolha com quem quer cortar."
            />
          </Reveal>

          {barbersList.length === 0 ? (
            <div className="mt-14 rounded-2xl border border-dashed border-ink/15 px-6 py-14 text-center text-sm text-ink/50">
              Nenhum profissional cadastrado ainda.
            </div>
          ) : (
            <div className="mt-14 grid gap-x-6 gap-y-12 md:grid-cols-3">
              {barbersList.map((barber, index) => {
                const rating = reviewSummary.byBarber[barber.id];
                const offers = barber.offers ?? [];
                const fromPrice = offers.length > 0 ? Math.min(...offers.map((o) => o.effectivePriceCents)) : null;
                const hasPromo = offers.some((o) => o.promoActive && o.effectivePriceCents < o.priceCents);
                return (
                <Reveal key={barber.id} delay={index * 90} as="article" className="group">
                  <Link href={`/barbeiros/${barber.slug}`} className="block">
                    <div className="relative aspect-[4/5] overflow-hidden rounded-[22px] bg-graphite">
                      {barber.photoUrl ? (
                        <Image
                          src={barber.photoUrl}
                          alt={`Retrato de ${barber.name}`}
                          fill
                          sizes="(min-width: 768px) 32vw, 100vw"
                          className="object-cover object-top transition-transform duration-[1200ms] ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-[1.04]"
                        />
                      ) : (
                        <div className="flex h-full items-center justify-center text-5xl font-semibold text-white/20">{firstName(barber.name)}</div>
                      )}
                      <div className="absolute inset-0 bg-gradient-to-t from-ink/85 via-ink/0 to-transparent" />
                      <span className="absolute left-5 top-5 text-[10px] font-bold tracking-[0.2em] text-white/60">
                        {String(index + 1).padStart(2, '0')}
                      </span>
                      <div className="absolute inset-x-0 bottom-0 p-6">
                        <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-copper-soft">Barbeiro</p>
                        <h3 className="mt-1.5 text-[26px] font-semibold tracking-[-0.035em] text-paper">{barber.name}</h3>
                      </div>
                    </div>
                  </Link>
                  <div className="mt-5">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-copper-deep">
                      {barber.specialties.slice(0, 3).join(' · ') || 'Corte e barba'}
                    </p>
                    {rating && rating.total > 0 ? (
                      <p className="mt-2 inline-flex items-center gap-1.5 text-[12px] font-semibold text-ink/70">
                        <Star className="h-3.5 w-3.5 fill-copper text-copper" strokeWidth={1.5} />
                        {rating.avgBarberRating.toFixed(1)}
                        <span className="font-normal text-ink/45">· {rating.total} {rating.total === 1 ? 'avaliação' : 'avaliações'} de clientes</span>
                      </p>
                    ) : null}
                    <p className="mt-3 line-clamp-3 text-[13.5px] leading-relaxed text-ink/60">{barber.bio}</p>
                    {fromPrice !== null ? (
                      <p className="mt-3 text-[12.5px] font-medium text-ink/55">
                        Serviços a partir de <strong className="font-semibold text-ink">{formatBRL(fromPrice)}</strong>
                        {hasPromo ? <span className="ml-1.5 rounded-full bg-copper/15 px-2 py-0.5 text-[10.5px] font-bold text-copper-deep">com promoção</span> : null}
                      </p>
                    ) : null}
                    <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2">
                      <Link
                        href={`/agendar?barbeiro=${barber.slug}`}
                        className="link-line text-[13px] font-semibold text-ink hover:text-copper-deep"
                      >
                        Agendar com {firstName(barber.name)}
                        <ArrowUpRight className="h-4 w-4" />
                      </Link>
                      <Link
                        href={`/barbeiros/${barber.slug}`}
                        className="link-line text-[13px] font-semibold text-ink/55 hover:text-copper-deep"
                      >
                        Ver perfil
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

      {/* ----------------------------------------------------------- Avaliações */}
      <section id="avaliacoes" className="bg-bone py-24 sm:py-28 lg:py-36">
        <div className="container-v">
          <Reveal>
            <SectionIntro
              index="05"
              label="Quem senta na cadeira"
              title={<>O que os clientes<br /><span className="font-serif font-normal italic text-copper-deep">dizem.</span></>}
              description="Notas e comentários de quem já foi atendido aqui. Só quem concluiu o atendimento pode avaliar."
              action={
                hasVerifiedReviews ? (
                  <div className="flex items-center gap-4">
                    <span className="text-[44px] font-semibold leading-none tracking-[-0.05em] text-ink">{reviewSummary.avgRating.toFixed(1)}</span>
                    <span>
                      <span className="flex gap-0.5 text-copper" aria-label={`Nota média ${reviewSummary.avgRating.toFixed(1)} de 5`}>
                        {Array.from({ length: 5 }).map((_, i) => (
                          <Star key={i} className="h-3.5 w-3.5" fill={i < Math.round(reviewSummary.avgRating) ? 'currentColor' : 'none'} strokeWidth={1.5} />
                        ))}
                      </span>
                      <span className="mt-1 block text-[12px] text-ink/45">
                        {reviewSummary.total} {reviewSummary.total === 1 ? 'avaliação verificada' : 'avaliações verificadas'} · profissional {reviewSummary.avgBarberRating.toFixed(1)}
                      </span>
                    </span>
                  </div>
                ) : reviews.length > 0 ? (
                  <div className="flex items-center gap-4">
                    <span className="text-[44px] font-semibold leading-none tracking-[-0.05em] text-ink">{avgRating.toFixed(1)}</span>
                    <span>
                      <span className="flex gap-0.5 text-copper" aria-label={`Nota média ${avgRating.toFixed(1)} de 5`}>
                        {Array.from({ length: 5 }).map((_, i) => (
                          <Star key={i} className="h-3.5 w-3.5" fill={i < Math.round(avgRating) ? 'currentColor' : 'none'} strokeWidth={1.5} />
                        ))}
                      </span>
                      <span className="mt-1 block text-[12px] text-ink/45">{reviews.length} depoimento{reviews.length === 1 ? '' : 's'} publicado{reviews.length === 1 ? '' : 's'}</span>
                    </span>
                  </div>
                ) : undefined
              }
            />
          </Reveal>

          {hasVerifiedReviews ? (
            verifiedComments.length === 0 ? (
              <div className="mt-14 rounded-2xl border border-dashed border-ink/15 px-6 py-14 text-center text-sm text-ink/50">
                Os clientes já deram notas, mas ainda não deixaram comentários.
              </div>
            ) : (
              <>
                <div className="no-scrollbar -mx-5 mt-14 flex snap-x snap-mandatory gap-5 overflow-x-auto px-5 pb-2 sm:-mx-8 sm:px-8 lg:mx-0 lg:grid lg:grid-cols-3 lg:gap-x-10 lg:overflow-visible lg:px-0">
                  {verifiedComments.slice(0, 9).map((review, index) => (
                    <Reveal
                      key={review.id}
                      delay={index * 70}
                      as="figure"
                      className="flex min-w-[86%] snap-start flex-col border-l-2 border-copper/70 pl-6 sm:min-w-[420px] lg:min-w-0"
                    >
                      <div className="flex gap-0.5 text-copper" aria-label={`${review.rating} de 5 estrelas`}>
                        {Array.from({ length: 5 }).map((_, i) => (
                          <Star key={i} className="h-3.5 w-3.5" fill={i < review.rating ? 'currentColor' : 'none'} strokeWidth={1.5} />
                        ))}
                      </div>
                      <blockquote className="mt-5 flex-1 text-[17px] leading-[1.55] tracking-[-0.015em] text-ink/85">
                        “{review.comment}”
                      </blockquote>
                      <figcaption className="mt-6 border-t border-ink/10 pt-4">
                        <p className="text-[13.5px] font-semibold text-ink">{review.displayName}</p>
                        <p className="mt-0.5 text-[11.5px] text-ink/45">
                          {review.serviceName ?? 'Atendimento Vértice'}{review.barberName ? ` · ${review.barberName}` : ''} · {formatDateShort(review.createdAt, settings.timezone)}
                        </p>
                        <p className="mt-1 text-[11.5px] text-ink/40">Avaliação do profissional: {review.barberRating}/5</p>
                      </figcaption>
                    </Reveal>
                  ))}
                </div>
                {settings.demoMode ? (
                  <p className="mt-8 text-[11.5px] text-ink/35">Avaliações de demonstração, usadas apenas para ilustrar a interface.</p>
                ) : null}
              </>
            )
          ) : reviews.length === 0 ? (
            <div className="mt-14 rounded-2xl border border-dashed border-ink/15 px-6 py-14 text-center text-sm text-ink/50">
              Ainda não há avaliações publicadas.
            </div>
          ) : (
            <>
              <div className="no-scrollbar -mx-5 mt-14 flex snap-x snap-mandatory gap-5 overflow-x-auto px-5 pb-2 sm:-mx-8 sm:px-8 lg:mx-0 lg:grid lg:grid-cols-3 lg:gap-x-10 lg:overflow-visible lg:px-0">
                {reviews.slice(0, 6).map((review, index) => (
                  <Reveal
                    key={review.id}
                    delay={index * 70}
                    as="figure"
                    className="flex min-w-[86%] snap-start flex-col border-l-2 border-copper/70 pl-6 sm:min-w-[420px] lg:min-w-0"
                  >
                    <div className="flex gap-0.5 text-copper" aria-label={`${review.rating} de 5 estrelas`}>
                      {Array.from({ length: 5 }).map((_, i) => (
                        <Star key={i} className="h-3.5 w-3.5" fill={i < review.rating ? 'currentColor' : 'none'} strokeWidth={1.5} />
                      ))}
                    </div>
                    <blockquote className="mt-5 flex-1 text-[17px] leading-[1.55] tracking-[-0.015em] text-ink/85">
                      “{review.comment}”
                    </blockquote>
                    <figcaption className="mt-6 border-t border-ink/10 pt-4">
                      <p className="text-[13.5px] font-semibold text-ink">{review.clientName}</p>
                      <p className="mt-0.5 text-[11.5px] text-ink/45">{review.serviceName ?? 'Cliente Vértice'}</p>
                    </figcaption>
                  </Reveal>
                ))}
              </div>
              {settings.demoMode ? (
                <p className="mt-8 text-[11.5px] text-ink/35">Depoimentos de demonstração, usados apenas para ilustrar a interface.</p>
              ) : null}
            </>
          )}
        </div>
      </section>

      {/* ---------------------------------------------------- Endereço e horários */}
      <section id="contato" className="bg-graphite py-24 text-paper sm:py-28 lg:py-36">
        <div className="container-v">
          <div className="grid gap-12 lg:grid-cols-12 lg:gap-10">
            <div className="lg:col-span-5 lg:pr-6">
              <Reveal>
                <SectionIntro
                  tone="dark"
                  index="06"
                  label="Visite"
                  title={<>Onde a gente<br /><span className="font-serif italic text-copper-soft">fica.</span></>}
                  description="Endereço, horários e contato. Se puder, chegue com alguns minutos de folga."
                />
              </Reveal>

              <Reveal delay={100}>
                <div className="mt-9 space-y-5 border-t border-white/10 pt-7">
                  <div className="flex gap-3.5">
                    <MapPin className="mt-0.5 h-[18px] w-[18px] shrink-0 text-copper" strokeWidth={1.7} />
                    <div>
                      <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-white/35">Endereço</p>
                      <p className="mt-1.5 max-w-xs text-[14px] leading-relaxed text-white/80">{address || 'Endereço a definir'}</p>
                    </div>
                  </div>
                  <div className="flex gap-3.5">
                    <Clock className="mt-0.5 h-[18px] w-[18px] shrink-0 text-copper" strokeWidth={1.7} />
                    <div className="w-full max-w-sm">
                      <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-white/35">Funcionamento</p>
                      <ul className="mt-2 space-y-1.5">
                        {hours.map((hour) => (
                          <li key={hour.weekday} className={`flex items-center justify-between gap-6 text-[13px] ${hour.weekday === todayWeekday ? 'text-paper' : 'text-white/55'}`}>
                            <span>{WEEKDAYS[hour.weekday]}</span>
                            <span className="tabular-nums">
                              {hour.closed ? 'Fechado' : `${hour.openTime?.slice(0, 5)} às ${hour.closeTime?.slice(0, 5)}`}
                              {hour.weekday === todayWeekday ? <span className="ml-2 text-[9px] font-bold uppercase tracking-[0.14em] text-copper-soft">Hoje</span> : null}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </div>
              </Reveal>

              <Reveal delay={160}>
                <div className="mt-9 flex flex-wrap gap-3">
                  {whatsapp ? (
                    <a href={whatsapp} target="_blank" rel="noopener noreferrer" className="inline-flex h-11 items-center gap-2 rounded-full bg-copper px-5 text-[13px] font-bold text-ink transition-colors hover:bg-copper-soft">
                      <MessageCircle className="h-4 w-4" strokeWidth={1.9} />
                      Falar no WhatsApp
                    </a>
                  ) : null}
                  {telHref ? (
                    <a href={telHref} className="inline-flex h-11 items-center gap-2 rounded-full border border-white/18 px-5 text-[13px] font-semibold text-white/85 transition-colors hover:border-copper-soft hover:text-copper-soft">
                      <Phone className="h-4 w-4" strokeWidth={1.8} />
                      Ligar
                    </a>
                  ) : null}
                  {address ? (
                    <a href={mapsDirectionsUrl(settings)} target="_blank" rel="noopener noreferrer" className="inline-flex h-11 items-center gap-2 rounded-full border border-white/18 px-5 text-[13px] font-semibold text-white/85 transition-colors hover:border-copper-soft hover:text-copper-soft">
                      <Navigation className="h-4 w-4" strokeWidth={1.8} />
                      Traçar rota
                    </a>
                  ) : null}
                </div>
              </Reveal>
            </div>

            <Reveal delay={120} className="lg:col-span-7">
              <div className="relative h-[380px] overflow-hidden rounded-[24px] border border-white/10 bg-carbon sm:h-[500px] lg:h-full lg:min-h-[560px]">
                {address ? (
                  <iframe
                    title={`Mapa de localização da ${settings.businessName}`}
                    src={mapsEmbedUrl(settings)}
                    loading="lazy"
                    referrerPolicy="no-referrer-when-downgrade"
                    className="h-full w-full grayscale-[0.35] contrast-[1.05]"
                    style={{ border: 0 }}
                  />
                ) : (
                  <div className="flex h-full items-center justify-center text-sm text-white/35">Mapa indisponível</div>
                )}
                <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-end justify-between gap-4 bg-gradient-to-t from-ink/85 to-transparent p-6">
                  <div>
                    <p className="kicker text-copper-soft">Vértice Barbearia</p>
                    <p className="mt-1.5 text-[13px] text-white/70">{settings.addressNeighborhood ? `${settings.addressNeighborhood} · ` : ''}{settings.addressCity} — {settings.addressState}</p>
                  </div>
                  <span className="hidden items-center gap-2 rounded-full border border-white/20 bg-ink/40 px-4 py-2 text-[11px] text-white/70 backdrop-blur sm:inline-flex">
                    <Check className="h-3.5 w-3.5 text-copper-soft" /> Estacionamento na região
                  </span>
                </div>
              </div>
            </Reveal>
          </div>
        </div>
      </section>

      {/* ------------------------------------------------------------------ CTA */}
      <section className="bg-paper py-20 sm:py-24">
        <div className="container-v">
          <Reveal className="flex flex-col items-start justify-between gap-9 border-t border-ink/10 pt-14 lg:flex-row lg:items-end">
            <div>
              <div className="flex items-center gap-3">
                <span className="kicker text-copper">Agenda aberta</span>
                <span className="h-px w-7 bg-ink/15" />
                <span className="kicker text-ink/40">Confirmação imediata</span>
              </div>
              <h2 className="mt-5 max-w-3xl text-[clamp(2.4rem,5.4vw,5rem)] font-semibold leading-[1.12] tracking-[-0.02em] text-ink">
                Escolheu?<br /><span className="font-serif font-normal italic text-copper-deep">Já pode agendar.</span>
              </h2>
            </div>
            <div className="w-full max-w-xs shrink-0 lg:pb-2">
              <p className="text-[13.5px] leading-relaxed text-ink/55">
                Escolha o serviço, o profissional e o horário. Você acompanha e gerencia a reserva pelo código.
              </p>
              <Button href="/agendar" variant="dark" size="lg" className="mt-6 w-full sm:w-auto">
                Agendar horário
                <ArrowUpRight className="h-4 w-4" />
              </Button>
            </div>
          </Reveal>
        </div>
      </section>
    </>
  );
}
