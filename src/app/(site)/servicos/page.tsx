import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { ArrowUpRight, CalendarCheck, Check, Clock, Scissors, ShieldCheck, Wallet } from 'lucide-react';
import { getSiteData } from '@/lib/data';
import { Reveal } from '@/components/site/Reveal';
import { Button } from '@/components/ui/Button';
import { formatBRL, formatDuration } from '@/lib/format';
import { whatsappHref } from '@/lib/links';

export const metadata: Metadata = {
  title: 'Serviços',
  description: 'Veja os serviços, preços e durações da Vértice Barbearia e agende seu horário online.',
};

export default async function ServicesPage() {
  const { settings, services, hours, barbers } = await getSiteData();
  const minOfferPrice = new Map<string, number>();
  for (const barber of barbers) {
    for (const offer of barber.offers ?? []) {
      const current = minOfferPrice.get(offer.serviceId);
      if (current === undefined || offer.effectivePriceCents < current) minOfferPrice.set(offer.serviceId, offer.effectivePriceCents);
    }
  }
  const openDays = hours.filter((h) => !h.closed);
  const whatsapp = whatsappHref(settings.whatsapp, 'Oi! Tirar dúvida no WhatsApp sobre os serviços.');

  return (
    <>
      <section className="relative overflow-hidden bg-ink pb-20 pt-36 text-paper sm:pb-24 sm:pt-44">
        <div className="pointer-events-none absolute -right-40 top-0 h-[460px] w-[460px] rounded-full bg-copper/10 blur-[120px]" aria-hidden="true" />
        <div className="container-v relative">
          <Reveal>
            <div className="flex items-center gap-3 text-copper-soft">
              <span className="h-px w-9 bg-copper" />
              <span className="kicker">Serviços</span>
            </div>
            <h1 className="mt-6 max-w-4xl text-[clamp(2.8rem,6.6vw,6rem)] font-semibold leading-[1.06] tracking-[-0.02em]">
              Serviços e preços,
              <br />
              sem <span className="font-serif font-normal italic text-copper-soft">surpresa.</span>
            </h1>
            <p className="mt-7 max-w-xl text-[15px] leading-relaxed text-white/60">
              Cada serviço mostra o preço e quanto tempo leva. Escolha o que você quer e reserve o horário.
            </p>
            <div className="mt-9 flex flex-wrap items-center gap-4">
              <Button href="#lista" size="lg">
                Ver serviços
                <ArrowUpRight className="h-4 w-4" />
              </Button>
              {whatsapp ? (
                <a href={whatsapp} target="_blank" rel="noopener noreferrer" className="link-line text-[13px] font-semibold text-white/80 hover:text-white">
                  Tirar dúvida no WhatsApp
                </a>
              ) : null}
            </div>
          </Reveal>
        </div>
      </section>

      <section id="lista" className="scroll-mt-20 bg-paper py-20 sm:py-24 lg:py-28">
        <div className="container-v">
          {services.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-ink/15 px-6 py-20 text-center">
              <Scissors className="mx-auto h-7 w-7 text-ink/25" />
              <p className="mt-4 text-lg font-semibold tracking-tight text-ink">Nenhum serviço disponível</p>
              <p className="mx-auto mt-2 max-w-sm text-sm text-ink/50">
                A lista de serviços está sendo atualizada. Chame no WhatsApp para saber valores e horários.
              </p>
            </div>
          ) : (
            <div className="border-t border-ink/10">
              {services.map((service, index) => {
                const fromPrice = minOfferPrice.get(service.id);
                const promoPrice = fromPrice !== undefined && fromPrice < service.priceCents ? fromPrice : null;
                return (
                <Reveal
                  key={service.id}
                  as="article"
                  delay={Math.min(index * 40, 160)}
                  className="group grid gap-6 border-b border-ink/10 py-9 md:grid-cols-[64px_1fr_auto] md:items-center md:gap-8 lg:gap-12"
                >
                  <div className="hidden md:block">
                    {service.imageUrl ? (
                      <div className="relative h-[76px] w-[64px] overflow-hidden rounded-xl bg-graphite">
                        <Image src={service.imageUrl} alt={service.name} fill sizes="64px" className="object-cover transition-transform duration-700 group-hover:scale-105" />
                      </div>
                    ) : (
                      <span className="flex h-[76px] w-[64px] items-center justify-center rounded-xl border border-ink/10 text-[11px] font-bold tracking-[0.16em] text-ink/30">
                        {String(index + 1).padStart(2, '0')}
                      </span>
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
                      <h2 className="text-[24px] font-semibold tracking-[-0.035em] text-ink sm:text-[28px]">{service.name}</h2>
                      <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-ink/45">
                        <Clock className="h-3.5 w-3.5" strokeWidth={1.8} />
                        {formatDuration(service.durationMin)}
                      </span>
                    </div>
                    <p className="mt-2 max-w-2xl text-[14px] leading-relaxed text-ink/60">{service.description}</p>
                  </div>
                  <div className="flex items-center justify-between gap-6 md:flex-col md:items-end md:gap-3">
                    {promoPrice !== null ? (
                      <span className="flex flex-col items-start md:items-end">
                        <span className="flex items-baseline gap-2">
                          <span className="text-[13px] text-ink/40 line-through tabular-nums">{formatBRL(service.priceCents)}</span>
                          <span className="text-[22px] font-semibold tracking-[-0.03em] text-copper-deep tabular-nums">{formatBRL(promoPrice)}</span>
                        </span>
                        <span className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-copper-deep">promoção · a partir de</span>
                      </span>
                    ) : (
                      <span className="text-[22px] font-semibold tracking-[-0.03em] text-ink tabular-nums">{formatBRL(service.priceCents)}</span>
                    )}
                    <Link
                      href={`/agendar?servico=${service.slug}`}
                      className="inline-flex h-10 items-center gap-2 rounded-full border border-ink/15 px-4 text-[12.5px] font-bold text-ink transition-colors hover:border-ink hover:bg-ink hover:text-paper"
                    >
                      Agendar
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                </Reveal>
                );
              })}
            </div>
          )}

          <Reveal className="mt-16 grid gap-10 lg:grid-cols-12">
            <div className="lg:col-span-5">
              <span className="kicker text-copper-deep">Como funciona</span>
              <h2 className="mt-4 text-[clamp(1.9rem,3.4vw,2.8rem)] font-semibold leading-[1.14] tracking-[-0.015em] text-ink">
                Agendar leva<br /><span className="font-serif font-normal italic text-copper-deep">menos de um minuto.</span>
              </h2>
            </div>
            <div className="grid gap-5 sm:grid-cols-2 lg:col-span-7">
              {[
                { icon: Scissors, title: 'Escolha o serviço', text: 'Veja quanto tempo cada atendimento leva.' },
                { icon: CalendarCheck, title: 'Escolha o profissional e o horário', text: 'A agenda mostra só os horários que estão livres de verdade.' },
                { icon: ShieldCheck, title: 'Confirme seus dados', text: 'Você recebe um código para consultar, reagendar ou cancelar.' },
                { icon: Wallet, title: 'Pague na barbearia', text: 'Pix, dinheiro ou cartão. O pagamento fica registrado no atendimento.' },
              ].map((step, i) => (
                <div key={step.title} className="rounded-2xl border border-ink/10 bg-white/45 p-6">
                  <div className="flex items-center justify-between">
                    <step.icon className="h-5 w-5 text-copper-deep" strokeWidth={1.7} />
                    <span className="text-[10px] font-bold tracking-[0.2em] text-ink/30">0{i + 1}</span>
                  </div>
                  <h3 className="mt-5 text-[15px] font-semibold tracking-[-0.015em] text-ink">{step.title}</h3>
                  <p className="mt-1.5 text-[13px] leading-relaxed text-ink/55">{step.text}</p>
                </div>
              ))}
            </div>
          </Reveal>

          <Reveal className="mt-14 rounded-[24px] bg-bone p-7 sm:p-9">
            <div className="grid gap-8 md:grid-cols-3">
              <div>
                <h3 className="text-[15px] font-semibold text-ink">Cancelamento e reagendamento</h3>
                <p className="mt-2 text-[13px] leading-relaxed text-ink/55">
                  Para cancelar, avise com até <strong className="font-semibold text-ink">{settings.cancellationHours}h</strong> de antecedência. Para reagendar, o prazo é de <strong className="font-semibold text-ink">{settings.rescheduleHours}h</strong>. Depois disso, fale direto com a barbearia.
                </p>
              </div>
              <div>
                <h3 className="text-[15px] font-semibold text-ink">Horários de atendimento</h3>
                <ul className="mt-2 space-y-1 text-[13px] text-ink/55">
                  {openDays.map((h) => (
                    <li key={h.weekday} className="flex justify-between gap-4">
                      <span>{['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'][h.weekday]}</span>
                      <span className="tabular-nums">{h.openTime} às {h.closeTime}</span>
                    </li>
                  ))}
                  {openDays.length === 0 ? <li>Horários a definir.</li> : null}
                </ul>
              </div>
              <div>
                <h3 className="text-[15px] font-semibold text-ink">Pontualidade</h3>
                <p className="mt-2 text-[13px] leading-relaxed text-ink/55">
                  Chegue com 5 a 10 minutos de folga. Se for atrasar, avise pelo WhatsApp: tem gente na fila depois de você.
                </p>
                <ul className="mt-3 space-y-1.5 text-[12.5px] text-ink/60">
                  <li className="flex items-center gap-2"><Check className="h-3.5 w-3.5 text-copper-deep" /> Confirmação na hora</li>
                  <li className="flex items-center gap-2"><Check className="h-3.5 w-3.5 text-copper-deep" /> Código para gerenciar a reserva</li>
                </ul>
              </div>
            </div>
          </Reveal>
        </div>
      </section>
    </>
  );
}
