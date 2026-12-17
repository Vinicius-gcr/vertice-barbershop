import type { Metadata } from 'next';
import Link from 'next/link';
import { ChevronRight, ShieldCheck } from 'lucide-react';
import { getBookingData } from '@/lib/data';
import { getAuth } from '@/lib/auth';
import { BookingWizard } from '@/components/booking/BookingWizard';
import { addDaysToDateStr, dateStrInTz } from '@/lib/format';

export const metadata: Metadata = {
  title: 'Agendar horário',
  description: 'Escolha o serviço, o profissional e o horário disponível e reserve na hora, sem precisar ligar.',
};

type SearchParams = Promise<{ servico?: string; barbeiro?: string }>;

export default async function BookingPage({ searchParams }: { searchParams: SearchParams }) {
  const [data, auth, params] = await Promise.all([getBookingData(), getAuth(), searchParams]);
  const { settings, services, barbers, hours } = data;
  const todayStr = dateStrInTz(new Date(), settings.timezone);
  const maxDateStr = addDaysToDateStr(todayStr, settings.maxAdvanceDays);
  const initialService = params.servico ? services.find((s) => s.slug === params.servico) ?? null : null;
  const initialBarber = params.barbeiro ? barbers.find((b) => b.slug === params.barbeiro) ?? null : null;
  const account = auth.user?.role === 'client'
    ? { name: auth.user.name, email: auth.user.email, phone: auth.user.phone }
    : null;

  return (
    <>
      <section className="relative overflow-hidden bg-ink pb-14 pt-32 text-paper sm:pb-16 sm:pt-40">
        <div className="pointer-events-none absolute -right-40 top-0 h-[420px] w-[420px] rounded-full bg-copper/10 blur-[120px]" aria-hidden="true" />
        <div className="container-v relative">
          <nav aria-label="Trilha de navegação" className="flex items-center gap-1.5 text-[11.5px] text-white/40">
            <Link href="/" className="transition-colors hover:text-white/75">Início</Link>
            <ChevronRight className="h-3 w-3" />
            <span className="text-white/70">Agendar</span>
          </nav>
          <div className="mt-6 flex flex-col justify-between gap-6 md:flex-row md:items-end">
            <div>
              <div className="flex items-center gap-3 text-copper-soft">
                <span className="h-px w-9 bg-copper" />
                <span className="kicker">Agenda online</span>
              </div>
              <h1 className="mt-5 text-[clamp(2.5rem,5.8vw,4.8rem)] font-semibold leading-[0.95] tracking-[-0.05em]">
                Escolha o serviço, o
                <br />
                <span className="font-serif font-normal italic text-copper-soft">profissional e a hora.</span>
              </h1>
            </div>
            <div className="flex max-w-xs items-start gap-3 rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3.5">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-copper-soft" strokeWidth={1.8} />
              <p className="text-[12px] leading-relaxed text-white/55">
                Os horários mostrados aqui estão livres agora. Ao confirmar, você recebe um código para consultar, reagendar ou cancelar.
              </p>
            </div>
          </div>
        </div>
      </section>

      <section className="bg-paper py-12 sm:py-16 lg:py-20">
        <div className="container-v">
          {services.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-ink/15 px-6 py-20 text-center">
              <p className="text-lg font-semibold tracking-tight text-ink">Agendamento online indisponível</p>
              <p className="mx-auto mt-2 max-w-sm text-sm text-ink/50">
                A agenda online está fechada no momento. Chame a barbearia no WhatsApp para marcar seu horário.
              </p>
              <Link href="/" className="link-line mt-5 inline-flex text-[13px] font-semibold text-copper-deep">Voltar ao início</Link>
            </div>
          ) : (
            <BookingWizard
              services={services}
              barbers={barbers}
              settings={settings}
              hours={hours}
              todayStr={todayStr}
              maxDateStr={maxDateStr}
              initialServiceId={initialService?.id ?? null}
              initialBarberId={initialBarber?.id ?? null}
              account={account}
            />
          )}
        </div>
      </section>
    </>
  );
}
