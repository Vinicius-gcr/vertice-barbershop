'use client';

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  BadgePercent, CalendarDays, CalendarOff, ExternalLink, History, Images, LayoutDashboard, LogOut,
  Scissors, TrendingUp, UserRound,
} from 'lucide-react';
import { toast } from 'sonner';
import { Logo } from '@/components/site/Logo';
import { apiFetch } from '@/lib/client-api';
import { initials } from '@/lib/format';

const NAV = [
  { href: '/barber', label: 'Início', icon: LayoutDashboard, exact: true },
  { href: '/barber/agenda', label: 'Agenda', icon: CalendarDays, exact: false },
  { href: '/barber/servicos', label: 'Meus Serviços', icon: Scissors, exact: false },
  { href: '/barber/promocoes', label: 'Preços e Promoções', icon: BadgePercent, exact: false },
  { href: '/barber/galeria', label: 'Minha Galeria', icon: Images, exact: false },
  { href: '/barber/perfil', label: 'Meu Perfil Público', icon: UserRound, exact: false },
  { href: '/barber/disponibilidade', label: 'Disponibilidade', icon: CalendarOff, exact: false },
  { href: '/barber/desempenho', label: 'Desempenho', icon: TrendingUp, exact: false },
  { href: '/barber/historico', label: 'Histórico', icon: History, exact: false },
];

export function BarberShell({
  user, businessName, demoMode, children,
}: {
  user: { name: string; email: string };
  businessName: string;
  demoMode: boolean;
  children: ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [loggingOut, setLoggingOut] = useState(false);

  async function handleLogout() {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
      toast.success('Sessão encerrada.');
      router.push('/entrar');
      router.refresh();
    } catch {
      toast.error('Não foi possível sair agora. Tente novamente.');
      setLoggingOut(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#f3f1ec]">
      <header className="sticky top-0 z-40 border-b border-white/[0.06] bg-graphite text-paper">
        <div className="mx-auto flex h-16 w-full max-w-[1180px] items-center gap-3 px-4 sm:px-6">
          <div className="min-w-0">
            <Logo name={businessName} tone="light" href="/" showTagline={false} />
          </div>
          <span className="ml-1 hidden rounded-full border border-copper/40 bg-copper/10 px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.16em] text-copper-soft sm:inline-flex">
            Área do profissional
          </span>
          {demoMode ? (
            <span className="hidden rounded-full border border-white/15 px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.14em] text-white/55 lg:inline-flex">
              Modo demonstração
            </span>
          ) : null}

          <div className="ml-auto flex items-center gap-2">
            <Link
              href="/"
              target="_blank"
              className="hidden h-9 items-center gap-1.5 rounded-full px-3 text-[12px] font-semibold text-white/55 transition-colors hover:text-white sm:inline-flex"
            >
              Site público <ExternalLink className="h-3.5 w-3.5" />
            </Link>
            <div className="flex items-center gap-2.5 rounded-full bg-white/[0.06] py-1 pl-1 pr-1.5">
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-copper text-[11.5px] font-extrabold text-ink">
                {initials(user.name)}
              </span>
              <div className="hidden min-w-0 leading-tight sm:block">
                <p className="max-w-[150px] truncate text-[12.5px] font-semibold text-white">{user.name}</p>
                <p className="max-w-[150px] truncate text-[10.5px] text-white/40">{user.email}</p>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                disabled={loggingOut}
                title="Sair"
                aria-label="Sair da conta"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white/55 transition-colors hover:bg-white/10 hover:text-white disabled:opacity-40"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
        <nav aria-label="Navegação do profissional" className="mx-auto w-full max-w-[1180px] px-4 sm:px-6">
          <div className="-mb-px flex gap-1 overflow-x-auto">
            {NAV.map((item) => {
              const active = item.exact ? pathname === item.href : pathname === item.href || pathname.startsWith(`${item.href}/`);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? 'page' : undefined}
                  className={`inline-flex h-11 shrink-0 items-center gap-2 border-b-2 px-3.5 text-[13px] font-semibold transition-colors ${
                    active
                      ? 'border-copper text-white'
                      : 'border-transparent text-white/50 hover:text-white'
                  }`}
                >
                  <item.icon className="h-4 w-4" />
                  {item.label}
                </Link>
              );
            })}
          </div>
        </nav>
      </header>

      <main className="mx-auto w-full max-w-[1180px] px-4 py-6 sm:px-6 lg:py-9">{children}</main>

      <footer className="border-t border-ink/[0.06] py-6">
        <div className="mx-auto flex w-full max-w-[1180px] flex-col items-center justify-between gap-2 px-4 text-[11.5px] text-ink/40 sm:flex-row sm:px-6">
          <span className="inline-flex items-center gap-1.5">
            <Scissors className="h-3.5 w-3.5" /> {businessName} · painel do profissional
          </span>
          <span>Acesso restrito à sua agenda. Sessão protegida por cookie seguro.</span>
        </div>
      </footer>
    </div>
  );
}
