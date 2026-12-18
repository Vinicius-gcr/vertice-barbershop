import type { Metadata } from 'next';
import Link from 'next/link';
import { ChevronRight, Clock, ShieldCheck } from 'lucide-react';
import { LookupForm } from '@/components/booking/LookupForm';
import { whatsappHref } from '@/lib/links';
import { getSettings } from '@/lib/data';

export const metadata: Metadata = {
  title: 'Meu agendamento',
  description: 'Consulte, reagende ou cancele sua reserva na Vértice Barbearia usando o código recebido na confirmação.',
};

export default async function MyBookingPage() {
  const settings = await getSettings();
  const whatsapp = whatsappHref(settings.whatsapp, 'Oi! Preciso de ajuda com um agendamento.');

  return (
    <>
      <section className="relative overflow-hidden bg-ink pb-14 pt-32 text-paper sm:pb-16 sm:pt-40">
        <div className="pointer-events-none absolute -right-40 top-0 h-[420px] w-[420px] rounded-full bg-copper/10 blur-[120px]" aria-hidden="true" />
        <div className="container-v relative">
          <nav aria-label="Trilha de navegação" className="flex items-center gap-1.5 text-[11.5px] text-white/40">
            <Link href="/" className="transition-colors hover:text-white/75">Início</Link>
            <ChevronRight className="h-3 w-3" />
            <span className="text-white/70">Meu agendamento</span>
          </nav>
          <div className="mt-6">
            <div className="flex items-center gap-3 text-copper-soft">
              <span className="h-px w-9 bg-copper" />
              <span className="kicker">Minha reserva</span>
            </div>
            <h1 className="mt-5 text-[clamp(2.5rem,5.8vw,4.6rem)] font-semibold leading-[1.06] tracking-[-0.02em]">
              Consulte, reagende
              <br />
              <span className="font-serif font-normal italic text-copper-soft">ou cancele.</span>
            </h1>
            <p className="mt-6 max-w-xl text-[14.5px] leading-relaxed text-white/60">
              Para ver sua reserva, informe o código e o e-mail ou telefone usados na hora de agendar.
            </p>
          </div>
        </div>
      </section>

      <section className="bg-paper py-14 sm:py-20">
        <div className="container-v">
          <div className="grid gap-8 lg:grid-cols-12">
            <div className="lg:col-span-6">
              <div className="rounded-[28px] border border-ink/10 bg-white/60 p-7 sm:p-9">
                <span className="kicker text-copper-deep">Consultar</span>
                <h2 className="mt-2.5 text-[26px] font-semibold tracking-[-0.04em] text-ink">Encontre sua reserva</h2>
                <p className="mt-2 text-[13.5px] leading-relaxed text-ink/55">
                  O código tem 10 caracteres e aparece na tela de confirmação e no comprovante.
                </p>
                <div className="mt-7">
                  <LookupForm />
                </div>
              </div>
            </div>

            <div className="space-y-4 lg:col-span-6 lg:pl-6">
              <div className="rounded-[24px] bg-bone p-6">
                <div className="flex items-start gap-3.5">
                  <Clock className="mt-0.5 h-5 w-5 shrink-0 text-copper-deep" strokeWidth={1.7} />
                  <div>
                    <h3 className="text-[15px] font-semibold text-ink">Regras de cancelamento e reagendamento</h3>
                    <p className="mt-1.5 text-[13px] leading-relaxed text-ink/55">
                      Cancelamento até {settings.cancellationHours}h antes do horário. Reagendamento até {settings.rescheduleHours}h antes. Depois desse prazo, fale direto com a barbearia.
                    </p>
                  </div>
                </div>
              </div>
              <div className="rounded-[24px] bg-bone p-6">
                <div className="flex items-start gap-3.5">
                  <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-copper-deep" strokeWidth={1.7} />
                  <div>
                    <h3 className="text-[15px] font-semibold text-ink">Quem pode ver a reserva</h3>
                    <p className="mt-1.5 text-[13px] leading-relaxed text-ink/55">
                      A reserva só aparece para quem informa o código junto com o e-mail ou telefone cadastrado. Seus dados não são compartilhados com terceiros.
                    </p>
                  </div>
                </div>
              </div>
              {whatsapp ? (
                <div className="rounded-[24px] bg-graphite p-6 text-paper">
                  <h3 className="text-[15px] font-semibold">Perdeu o código?</h3>
                  <p className="mt-1.5 text-[13px] leading-relaxed text-white/55">
                    Chame a barbearia informando seu nome e o horário aproximado. A equipe localiza a reserva pelo sistema e te ajuda.
                  </p>
                  <a
                    href={whatsapp}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-4 inline-flex h-11 items-center justify-center rounded-full bg-copper px-5 text-[13px] font-bold text-ink transition-colors hover:bg-copper-soft"
                  >
                    Chamar no WhatsApp
                  </a>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
