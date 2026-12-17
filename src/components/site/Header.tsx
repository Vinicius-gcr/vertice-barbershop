'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, CalendarDays, Menu, UserRound, X } from 'lucide-react';
import { Logo } from './Logo';
import { cn } from '@/lib/utils';
import type { Role } from '@/types';

const NAV = [
  { label: 'Início', href: '/' },
  { label: 'Serviços', href: '/servicos' },
  { label: 'A casa', href: '/#a-casa' },
  { label: 'Galeria', href: '/#galeria' },
  { label: 'Equipe', href: '/#equipe' },
  { label: 'Contato', href: '/#contato' },
];

type HeaderProps = {
  businessName: string;
  logoUrl: string | null;
  user: { name: string; role: Role } | null;
};

export function Header({ businessName, logoUrl, user }: HeaderProps) {
  const pathname = usePathname();
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    document.body.style.overflow = open ? 'hidden' : '';
    return () => { document.body.style.overflow = ''; };
  }, [open]);

  // Fechado, o painel recebe aria-hidden; se o foco continuar dentro dele o navegador bloqueia o
  // aria-hidden e um leitor de tela ainda alcançaria links invisíveis.
  useEffect(() => {
    if (open) return;
    const menu = menuRef.current;
    const focused = document.activeElement;
    if (menu && focused instanceof HTMLElement && menu.contains(focused)) focused.blur();
  }, [open]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const panelHref = user?.role === 'admin' ? '/admin' : user?.role === 'barber' ? '/barber' : '/minha-conta';
  const panelLabel = user?.role === 'admin' ? 'Painel' : user?.role === 'barber' ? 'Minha agenda' : 'Minha conta';
  const isActive = (href: string) => (href === '/' ? pathname === '/' : href.startsWith('/#') ? false : pathname === href || pathname.startsWith(`${href}/`));

  return (
    <>
      <header
        className={cn(
          'fixed inset-x-0 top-0 z-50 text-paper transition-all duration-500',
          scrolled || open ? 'glass-dark border-b border-white/[0.08]' : 'bg-gradient-to-b from-black/55 to-transparent',
        )}
      >
        <div className={cn('container-v flex items-center justify-between transition-all duration-500', scrolled ? 'h-[68px]' : 'h-[84px]')}>
          <Logo name={businessName} tone="light" logoUrl={logoUrl} />

          <nav className="hidden items-center gap-7 lg:flex" aria-label="Navegação principal">
            {NAV.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  'link-line text-[12.5px] font-medium tracking-wide text-white/70 transition-colors hover:text-white',
                  isActive(item.href) && 'text-white',
                )}
              >
                {item.label}
              </Link>
            ))}
          </nav>

          <div className="hidden items-center gap-5 lg:flex">
            {user ? (
              <Link href={panelHref} className="inline-flex items-center gap-2 text-[12.5px] font-medium text-white/75 transition-colors hover:text-copper-soft">
                <UserRound className="h-3.5 w-3.5" strokeWidth={1.8} />
                {panelLabel}
              </Link>
            ) : (
              <Link href="/entrar" className="text-[12.5px] font-medium text-white/70 transition-colors hover:text-white">
                Entrar
              </Link>
            )}
            <Link
              href="/agendar"
              className="group inline-flex h-10 items-center gap-2 rounded-full bg-copper px-5 text-[12.5px] font-bold text-ink transition-all duration-300 hover:bg-copper-soft"
            >
              <CalendarDays className="h-3.5 w-3.5" strokeWidth={2} />
              Agendar horário
            </Link>
          </div>

          <button
            type="button"
            className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-white/15 text-paper transition-colors hover:border-copper-soft lg:hidden"
            aria-label={open ? 'Fechar menu' : 'Abrir menu'}
            aria-expanded={open}
            aria-controls="mobile-menu"
            onClick={() => setOpen((value) => !value)}
          >
            {open ? <X className="h-5 w-5" strokeWidth={1.7} /> : <Menu className="h-5 w-5" strokeWidth={1.7} />}
          </button>
        </div>
      </header>

      <div
        id="mobile-menu"
        ref={menuRef}
        className={cn(
          'fixed inset-0 z-40 flex flex-col bg-ink px-6 pb-8 pt-28 text-paper transition-all duration-500 lg:hidden',
          open ? 'pointer-events-auto opacity-100' : 'pointer-events-none -translate-y-3 opacity-0',
        )}
        aria-hidden={!open}
      >
        <nav className="flex flex-1 flex-col justify-center gap-1" aria-label="Navegação mobile">
          {NAV.map((item, index) => (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setOpen(false)}
              className="flex items-center justify-between border-b border-white/[0.08] py-4 text-[28px] font-semibold tracking-[-0.03em] text-paper transition-colors hover:text-copper-soft"
            >
              {item.label}
              <span className="text-[10px] font-semibold tracking-[0.2em] text-white/30">0{index + 1}</span>
            </Link>
          ))}
        </nav>
        <div className="mt-8 space-y-3">
          <Link
            href="/agendar"
            onClick={() => setOpen(false)}
            className="flex h-14 w-full items-center justify-center gap-2 rounded-full bg-copper text-sm font-bold text-ink"
          >
            <CalendarDays className="h-4 w-4" />
            Agendar horário
          </Link>
          <Link
            href={user ? panelHref : '/entrar'}
            onClick={() => setOpen(false)}
            className="flex h-12 w-full items-center justify-between rounded-full border border-white/15 px-5 text-[13px] font-medium text-white/80"
          >
            <span className="inline-flex items-center gap-2">
              <UserRound className="h-4 w-4" strokeWidth={1.7} />
              {user ? `${panelLabel} · ${user.name.split(' ')[0]}` : 'Entrar na conta'}
            </span>
            <ArrowUpRight className="h-4 w-4" />
          </Link>
        </div>
      </div>
    </>
  );
}
