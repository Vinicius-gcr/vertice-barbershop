import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ChevronRight } from 'lucide-react';
import { BookingManager } from '@/components/booking/BookingManager';
import { getSiteData } from '@/lib/data';
import { getAuth } from '@/lib/auth';
import { addDaysToDateStr, dateStrInTz } from '@/lib/format';
import { codeSchema } from '@/lib/validation';

export const metadata: Metadata = {
  title: 'Seu agendamento',
  robots: { index: false, follow: false },
};

type Params = Promise<{ code: string }>;
type SearchParams = Promise<{ novo?: string }>;

export default async function BookingConfirmationPage({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  const [{ code }, query, data, auth] = await Promise.all([params, searchParams, getSiteData(), getAuth()]);
  const parsed = codeSchema.safeParse(decodeURIComponent(code));
  if (!parsed.success) notFound();

  const todayStr = dateStrInTz(new Date(), data.settings.timezone);
  const maxDateStr = addDaysToDateStr(todayStr, data.settings.maxAdvanceDays);
  const defaultContact = auth.user?.role === 'client'
    ? (auth.user.email || auth.user.phone || null)
    : null;

  return (
    <>
      <section className="relative overflow-hidden bg-ink pb-12 pt-32 text-paper sm:pb-14 sm:pt-40">
        <div className="pointer-events-none absolute -right-40 top-0 h-[420px] w-[420px] rounded-full bg-copper/10 blur-[120px]" aria-hidden="true" />
        <div className="container-v relative">
          <nav aria-label="Trilha de navegação" className="flex items-center gap-1.5 text-[11.5px] text-white/40">
            <Link href="/" className="transition-colors hover:text-white/75">Início</Link>
            <ChevronRight className="h-3 w-3" />
            <span className="text-white/70">Agendamento {parsed.data}</span>
          </nav>
          <div className="mt-6 flex flex-col justify-between gap-5 md:flex-row md:items-end">
            <div>
              <div className="flex items-center gap-3 text-copper-soft">
                <span className="h-px w-9 bg-copper" />
                <span className="kicker">Reserva {parsed.data}</span>
              </div>
              <h1 className="mt-5 text-[clamp(2.4rem,5.4vw,4.4rem)] font-semibold leading-[1.06] tracking-[-0.05em]">
                Seu horário
                <br />
                <span className="font-serif font-normal italic text-copper-soft">nesta página.</span>
              </h1>
            </div>
            <p className="max-w-xs text-[12.5px] leading-relaxed text-white/50">
              Aqui você vê os detalhes da reserva, salva o horário na sua agenda e, se precisar, cancela ou reagenda.
            </p>
          </div>
        </div>
      </section>

      <section className="bg-paper py-12 sm:py-16">
        <div className="container-v">
          <BookingManager
            code={parsed.data}
            justCreated={query?.novo === '1'}
            defaultContact={defaultContact}
            settings={data.settings}
            barbers={data.barbers}
            todayStr={todayStr}
            maxDateStr={maxDateStr}
          />
        </div>
      </section>
    </>
  );
}
