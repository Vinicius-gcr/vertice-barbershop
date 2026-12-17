import type { ReactNode } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { ArrowLeft, Check } from 'lucide-react';
import { LogoMark } from '@/components/site/Logo';

type Props = {
  kicker: string;
  title: ReactNode;
  subtitle?: ReactNode;
  image?: string;
  children: ReactNode;
};

export function AuthShell({ kicker, title, subtitle, image = '/images/atelier.jpg', children }: Props) {
  return (
    <div className="grid min-h-[100svh] bg-paper lg:grid-cols-[1.02fr_1fr]">
      {/* Painel visual */}
      <aside className="relative hidden overflow-hidden bg-ink text-paper lg:flex lg:flex-col lg:justify-between lg:p-10 xl:p-12">
        <Image src={image} alt="" fill sizes="50vw" className="object-cover opacity-55" />
        <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(9,9,10,0.82)_0%,rgba(9,9,10,0.45)_42%,rgba(9,9,10,0.92)_100%)]" />
        <div className="relative z-10">
          <Link href="/" className="inline-flex items-center gap-3" aria-label="Vértice Barbearia — início">
            <LogoMark className="h-9 w-9" />
            <span className="leading-none">
              <span className="block text-[19px] font-semibold tracking-[-0.04em]">Vértice</span>
              <span className="mt-1 block text-[9px] font-bold uppercase tracking-[0.28em] text-white/50">Barbearia</span>
            </span>
          </Link>
        </div>

        <div className="relative z-10 max-w-lg">
          <p className="kicker text-copper-soft">Conta única</p>
          <p className="mt-5 text-[clamp(2rem,3.1vw,2.9rem)] font-semibold leading-[1.02] tracking-[-0.045em]">
            Horários, reservas
            <br />
            e histórico
            <br />
            <span className="font-serif font-normal italic text-copper-soft">em um só login.</span>
          </p>
          <ul className="mt-8 space-y-2.5 text-[13px] text-white/65">
            {['Horários livres de verdade, atualizados na hora', 'Todos os seus atendimentos e reservas guardados', 'Reagende ou cancele dentro das regras da barbearia'].map((item) => (
              <li key={item} className="flex items-center gap-2.5">
                <span className="flex h-4 w-4 items-center justify-center rounded-full bg-copper/25 text-copper-soft">
                  <Check className="h-2.5 w-2.5" strokeWidth={2.6} />
                </span>
                {item}
              </li>
            ))}
          </ul>
        </div>

        <p className="relative z-10 text-[11px] text-white/35">© {new Date().getFullYear()} Vértice Barbearia · Ambiente protegido</p>
      </aside>

      {/* Formulário */}
      <main className="flex flex-col px-5 py-8 sm:px-10 lg:px-14 xl:px-20">
        <div className="flex items-center justify-between">
          <Link href="/" className="inline-flex items-center gap-2.5 lg:hidden" aria-label="Vértice Barbearia — início">
            <LogoMark className="h-8 w-8 text-ink" />
            <span className="text-[17px] font-semibold tracking-[-0.04em] text-ink">Vértice</span>
          </Link>
          <Link href="/" className="ml-auto inline-flex items-center gap-2 text-[12.5px] font-semibold text-ink/50 transition-colors hover:text-ink">
            <ArrowLeft className="h-3.5 w-3.5" /> Voltar ao site
          </Link>
        </div>

        <div className="flex flex-1 items-center py-10">
          <div className="w-full max-w-[440px] lg:mx-auto">
            <span className="kicker text-copper-deep">{kicker}</span>
            <h1 className="mt-3 text-[clamp(2rem,4vw,2.7rem)] font-semibold leading-[1.02] tracking-[-0.045em] text-ink">{title}</h1>
            {subtitle ? <p className="mt-3 text-[14px] leading-relaxed text-ink/55">{subtitle}</p> : null}
            <div className="mt-8">{children}</div>
          </div>
        </div>
      </main>
    </div>
  );
}
