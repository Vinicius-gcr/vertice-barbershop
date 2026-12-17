import Link from 'next/link';
import { Clock, Instagram, Facebook, Mail, MapPin, MessageCircle, Phone, ArrowUpRight } from 'lucide-react';
import { Logo } from './Logo';
import { WEEKDAYS, dateStrInTz, onlyDigits, weekdayOfDateStr } from '@/lib/format';
import { instagramHref, socialHref, whatsappHref, fullAddress } from '@/lib/links';
import type { BusinessHour, Service, Settings } from '@/types';

type FooterProps = {
  settings: Settings;
  services: Service[];
  hours: BusinessHour[];
};

export function Footer({ settings, services, hours }: FooterProps) {
  const year = new Date().getFullYear();
  const instagram = instagramHref(settings.instagram);
  const facebook = socialHref(settings.facebook, 'https://facebook.com/');
  const whatsapp = whatsappHref(settings.whatsapp, 'Oi! Queria saber sobre horários.');
  const todayWeekday = weekdayOfDateStr(dateStrInTz(new Date(), settings.timezone));
  const phoneDigits = onlyDigits(settings.phone ?? '');
  const telHref = phoneDigits ? `tel:+${phoneDigits.length <= 11 ? `55${phoneDigits}` : phoneDigits}` : '';

  return (
    <footer className="relative overflow-hidden bg-ink text-paper">
      <div className="container-v pb-8 pt-16 sm:pt-20">
        <div className="grid gap-12 border-b border-white/[0.08] pb-14 lg:grid-cols-12 lg:gap-8">
          <div className="lg:col-span-4 lg:pr-10">
            <Logo name={settings.businessName} tone="light" logoUrl={settings.logoUrl} />
            <p className="mt-6 max-w-sm text-[13.5px] leading-relaxed text-white/55">
              Corte, barba e acabamento com hora marcada. Você chega, senta e sai do jeito que pediu.
            </p>
            <div className="mt-7 flex items-center gap-2.5">
              {instagram ? (
                <a href={instagram} target="_blank" rel="noopener noreferrer" aria-label="Instagram" className="flex h-10 w-10 items-center justify-center rounded-full border border-white/12 text-white/70 transition-colors hover:border-copper-soft hover:text-copper-soft">
                  <Instagram className="h-4 w-4" strokeWidth={1.7} />
                </a>
              ) : null}
              {facebook ? (
                <a href={facebook} target="_blank" rel="noopener noreferrer" aria-label="Facebook" className="flex h-10 w-10 items-center justify-center rounded-full border border-white/12 text-white/70 transition-colors hover:border-copper-soft hover:text-copper-soft">
                  <Facebook className="h-4 w-4" strokeWidth={1.7} />
                </a>
              ) : null}
              {whatsapp ? (
                <a href={whatsapp} target="_blank" rel="noopener noreferrer" aria-label="WhatsApp" className="flex h-10 w-10 items-center justify-center rounded-full border border-white/12 text-white/70 transition-colors hover:border-copper-soft hover:text-copper-soft">
                  <MessageCircle className="h-4 w-4" strokeWidth={1.7} />
                </a>
              ) : null}
            </div>
          </div>

          <div className="lg:col-span-2">
            <h3 className="kicker text-white/35">Navegar</h3>
            <ul className="mt-5 space-y-3 text-[13px] text-white/65">
              <li><Link href="/" className="transition-colors hover:text-copper-soft">Início</Link></li>
              <li><Link href="/servicos" className="transition-colors hover:text-copper-soft">Serviços</Link></li>
              <li><Link href="/#a-casa" className="transition-colors hover:text-copper-soft">A casa</Link></li>
              <li><Link href="/#galeria" className="transition-colors hover:text-copper-soft">Galeria</Link></li>
              <li><Link href="/#equipe" className="transition-colors hover:text-copper-soft">Equipe</Link></li>
              <li><Link href="/agendar" className="inline-flex items-center gap-1 text-copper-soft transition-colors hover:text-white">Agendar <ArrowUpRight className="h-3 w-3" /></Link></li>
            </ul>
          </div>

          <div className="lg:col-span-2">
            <h3 className="kicker text-white/35">Serviços</h3>
            <ul className="mt-5 space-y-3 text-[13px] text-white/65">
              {services.slice(0, 6).map((service) => (
                <li key={service.id}>
                  <Link href={`/agendar?servico=${service.slug}`} className="transition-colors hover:text-copper-soft">{service.name}</Link>
                </li>
              ))}
            </ul>
          </div>

          <div className="lg:col-span-2">
            <h3 className="kicker text-white/35">Contato</h3>
            <ul className="mt-5 space-y-4 text-[13px] text-white/65">
              <li className="flex gap-2.5">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-copper" strokeWidth={1.7} />
                <span className="leading-relaxed">{fullAddress(settings) || 'Endereço em breve'}</span>
              </li>
              {settings.phone && telHref ? (
                <li className="flex items-center gap-2.5">
                  <Phone className="h-4 w-4 shrink-0 text-copper" strokeWidth={1.7} />
                  <a href={telHref} className="transition-colors hover:text-copper-soft">{settings.phone}</a>
                </li>
              ) : null}
              {settings.email ? (
                <li className="flex items-center gap-2.5">
                  <Mail className="h-4 w-4 shrink-0 text-copper" strokeWidth={1.7} />
                  <a href={`mailto:${settings.email}`} className="break-all transition-colors hover:text-copper-soft">{settings.email}</a>
                </li>
              ) : null}
            </ul>
          </div>

          <div className="lg:col-span-2">
            <h3 className="kicker flex items-center gap-2 text-white/35"><Clock className="h-3.5 w-3.5" /> Horários</h3>
            <ul className="mt-5 space-y-2.5 text-[12.5px]">
              {hours.map((hour) => (
                <li key={hour.weekday} className={hour.weekday === todayWeekday ? 'flex justify-between gap-3 text-white' : 'flex justify-between gap-3 text-white/55'}>
                  <span>{WEEKDAYS[hour.weekday].replace('-feira', '')}</span>
                  <span className="tabular-nums">{hour.closed ? 'Fechado' : `${hour.openTime?.slice(0, 5)}–${hour.closeTime?.slice(0, 5)}`}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        {settings.demoMode ? (
          <p className="border-b border-white/[0.08] py-5 text-[11.5px] leading-relaxed text-white/35">
            Ambiente de demonstração: marca, endereço, profissionais, imagens e depoimentos exibidos aqui são conteúdos fictícios criados para apresentar o sistema. Nenhum dado real de cliente é utilizado.
          </p>
        ) : null}

        <div className="flex flex-col gap-4 pt-7 text-[11.5px] text-white/35 sm:flex-row sm:items-center sm:justify-between">
          <p>© {year} {settings.businessName}. Todos os direitos reservados.</p>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
            <Link href="/privacidade" className="transition-colors hover:text-copper-soft">Política de privacidade</Link>
            <Link href="/meu-agendamento" className="transition-colors hover:text-copper-soft">Consultar reserva</Link>
            <Link href="/entrar" className="transition-colors hover:text-copper-soft">Entrar</Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
