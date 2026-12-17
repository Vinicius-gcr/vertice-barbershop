'use client';

import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  CalendarDays, CalendarOff, ExternalLink, Gift, Images, LayoutDashboard, LogOut, Menu, MessageSquareQuote, Scissors, Settings, Star,
  UserCheck, Users, Wallet, X, type LucideIcon,
} from 'lucide-react';
import { toast } from 'sonner';
import { Logo } from '@/components/site/Logo';
import { apiFetch } from '@/lib/client-api';
import { initials } from '@/lib/format';
import { cn } from '@/lib/utils';

type NavItem = { href: string; label: string; icon: LucideIcon; exact?: boolean };
type NavGroup = { label: string; items: NavItem[] };

const NAV: NavGroup[] = [
  {
    label: 'Visão geral',
    items: [{ href: '/admin', label: 'Dashboard', icon: LayoutDashboard, exact: true }],
  },
  {
    label: 'Operação',
    items: [
      { href: '/admin/agendamentos', label: 'Agendamentos', icon: CalendarDays },
      { href: '/admin/clientes', label: 'Clientes', icon: Users },
      { href: '/admin/financeiro', label: 'Financeiro', icon: Wallet },
      { href: '/admin/solicitacoes', label: 'Solicitações', icon: CalendarOff },
    ],
  },
  {
    label: 'Relacionamento',
    items: [
      { href: '/admin/fidelidade', label: 'Fidelidade', icon: Gift },
      { href: '/admin/avaliacoes', label: 'Avaliações', icon: Star },
    ],
  },
  {
    label: 'Catálogo',
    items: [
      { href: '/admin/servicos', label: 'Serviços', icon: Scissors },
      { href: '/admin/barbeiros', label: 'Barbeiros', icon: UserCheck },
      { href: '/admin/galeria', label: 'Galeria', icon: Images },
      { href: '/admin/depoimentos', label: 'Depoimentos', icon: MessageSquareQuote },
    ],
  },
  {
    label: 'Sistema',
    items: [{ href: '/admin/configuracoes', label: 'Configurações', icon: Settings }],
  },
];

function isActive(pathname: string, item: NavItem) {
  if (item.exact) return pathname === item.href;
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}

export function AdminShell({
  user, businessName, demoMode, children,
}: {
  user: { name: string; email: string };
  businessName: string;
  demoMode: boolean;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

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

  const sidebar = (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between px-5 pb-5 pt-6">
        <div className="min-w-0">
          <Logo name={businessName} tone="light" href="/" showTagline={false} />
          <p className="mt-2 text-[9.5px] font-bold uppercase tracking-[0.28em] text-copper-soft">Painel administrativo</p>
        </div>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="flex h-8 w-8 items-center justify-center rounded-full border border-white/15 text-white/70 hover:text-white lg:hidden"
          aria-label="Fechar menu"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {demoMode ? (
        <div className="mx-4 mb-4 rounded-xl border border-copper/30 bg-copper/10 px-3.5 py-2.5">
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-copper-soft">Modo demonstração</p>
          <p className="mt-1 text-[11.5px] leading-relaxed text-white/55">
            Dados de exemplo estão marcados como demo. Desative em Configurações ao iniciar a operação real.
          </p>
        </div>
      ) : null}

      <nav className="no-scrollbar flex-1 space-y-5 overflow-y-auto px-3 pb-4">
        {NAV.map((group) => (
          <div key={group.label}>
            <p className="px-3 pb-1.5 text-[9.5px] font-bold uppercase tracking-[0.22em] text-white/30">{group.label}</p>
            <ul className="space-y-0.5">
              {group.items.map((item) => {
                const active = isActive(pathname, item);
                const Icon = item.icon;
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      aria-current={active ? 'page' : undefined}
                      className={cn(
                        'group relative flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-[13px] font-semibold transition-colors',
                        active ? 'bg-white/[0.08] text-white' : 'text-white/55 hover:bg-white/[0.04] hover:text-white/90',
                      )}
                    >
                      <span
                        className={cn(
                          'absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-copper transition-opacity',
                          active ? 'opacity-100' : 'opacity-0',
                        )}
                      />
                      <Icon className={cn('h-[17px] w-[17px]', active ? 'text-copper-soft' : 'text-white/40 group-hover:text-white/70')} strokeWidth={1.9} />
                      {item.label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="border-t border-white/[0.07] px-4 py-4">
        <Link
          href="/"
          target="_blank"
          className="mb-3 flex items-center justify-between rounded-xl px-2 py-1.5 text-[12px] font-semibold text-white/50 transition-colors hover:text-white"
        >
          Ver site público
          <ExternalLink className="h-3.5 w-3.5" />
        </Link>
        <div className="flex items-center gap-3 rounded-xl bg-white/[0.04] px-3 py-2.5">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-copper text-[12px] font-extrabold text-ink">
            {initials(user.name)}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[12.5px] font-semibold text-white">{user.name}</p>
            <p className="truncate text-[11px] text-white/40">{user.email}</p>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            disabled={loggingOut}
            title="Sair"
            aria-label="Sair da conta"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-white/50 transition-colors hover:bg-white/10 hover:text-white disabled:opacity-40"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#f3f1ec]">
      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-50 w-[268px] bg-graphite text-paper shadow-2xl transition-transform duration-300 ease-out lg:translate-x-0 lg:shadow-none',
          open ? 'translate-x-0' : '-translate-x-full',
        )}
      >
        {sidebar}
      </aside>

      {open ? (
        <button
          type="button"
          aria-label="Fechar menu"
          onClick={() => setOpen(false)}
          className="fixed inset-0 z-40 bg-ink/60 backdrop-blur-[2px] lg:hidden"
        />
      ) : null}

      <div className="lg:pl-[268px]">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-ink/[0.07] bg-[#f3f1ec]/90 px-4 backdrop-blur-md lg:hidden">
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-ink/10 bg-white text-ink"
            aria-label="Abrir menu"
          >
            <Menu className="h-[18px] w-[18px]" />
          </button>
          <span className="truncate text-[13px] font-bold uppercase tracking-[0.18em] text-ink">{businessName}</span>
          <span className="ml-auto rounded-full bg-ink px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.14em] text-paper">Admin</span>
        </header>

        <main className="mx-auto w-full max-w-[1420px] px-4 py-6 sm:px-6 lg:px-10 lg:py-9">{children}</main>
      </div>
    </div>
  );
}
