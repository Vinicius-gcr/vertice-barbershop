import Link from 'next/link';
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { cn } from '@/lib/utils';

type Variant = 'copper' | 'dark' | 'light' | 'outline-light' | 'outline-dark' | 'ghost' | 'danger';
type Size = 'sm' | 'md' | 'lg';

const base =
  'inline-flex items-center justify-center gap-2 rounded-full font-semibold tracking-[-0.01em] transition-all duration-300 disabled:opacity-50 disabled:pointer-events-none select-none whitespace-nowrap';

const variants: Record<Variant, string> = {
  copper: 'bg-copper text-ink hover:bg-copper-soft shadow-[0_14px_34px_-16px_rgba(196,122,74,0.85)] hover:-translate-y-px active:translate-y-0',
  dark: 'bg-ink text-paper hover:bg-carbon',
  light: 'bg-paper text-ink hover:bg-white',
  'outline-light': 'border border-white/25 bg-white/[0.03] text-white hover:border-copper-soft hover:text-copper-soft',
  'outline-dark': 'border border-ink/15 bg-transparent text-ink hover:border-ink/45 hover:bg-ink/[0.03]',
  ghost: 'text-current hover:text-copper',
  danger: 'bg-[#b42318] text-white hover:bg-[#932016]',
};

const sizes: Record<Size, string> = {
  sm: 'h-9 px-4 text-[12px]',
  md: 'h-11 px-5 text-[13px]',
  lg: 'h-[52px] px-7 text-sm',
};

type Props = {
  variant?: Variant;
  size?: Size;
  className?: string;
  children: ReactNode;
  href?: string;
  target?: string;
  rel?: string;
  prefetch?: boolean;
  onClick?: () => void;
} & Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'className' | 'onClick'>;

export function Button({
  variant = 'copper', size = 'md', className, children, href, target, rel, prefetch, onClick,
  type = 'button', disabled, ...rest
}: Props) {
  const classes = cn(base, variants[variant], sizes[size], className);
  if (href && !disabled) {
    return (
      <Link href={href} className={classes} target={target} rel={rel} prefetch={prefetch} onClick={onClick} {...(rest as Record<string, unknown>)}>
        {children}
      </Link>
    );
  }
  return (
    <button type={type} className={classes} disabled={disabled} onClick={onClick} {...rest}>
      {children}
    </button>
  );
}
