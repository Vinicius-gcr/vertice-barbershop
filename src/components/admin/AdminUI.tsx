'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, Loader2, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { STATUS_LABELS } from '@/lib/format';

export function useDebounced<T>(value: T, delay = 350): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

export const STATUS_STYLES: Record<string, string> = {
  scheduled: 'border-amber-200 bg-amber-50 text-amber-800',
  confirmed: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  in_progress: 'border-sky-200 bg-sky-50 text-sky-800',
  completed: 'border-ink/15 bg-ink/[0.05] text-ink/70',
  cancelled: 'border-red-200 bg-red-50 text-red-700',
  no_show: 'border-orange-200 bg-orange-50 text-orange-700',
};

export const STATUS_DOT: Record<string, string> = {
  scheduled: '#d97706',
  confirmed: '#059669',
  in_progress: '#0284c7',
  completed: '#52525b',
  cancelled: '#b91c1c',
  no_show: '#c2410c',
};

export function StatusBadge({ status, className }: { status: string; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-semibold',
        STATUS_STYLES[status] ?? 'border-ink/15 bg-ink/[0.05] text-ink/65',
        className,
      )}
    >
      <span className="h-1.5 w-1.5 rounded-full" style={{ background: STATUS_DOT[status] ?? '#71717a' }} />
      {STATUS_LABELS[status] ?? status}
    </span>
  );
}

export function PaymentPill({ status, className }: { status: 'paid' | 'refunded' | null | undefined; className?: string }) {
  if (status === 'paid') {
    return (
      <span className={cn('inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800', className)}>
        Pago
      </span>
    );
  }
  if (status === 'refunded') {
    return (
      <span className={cn('inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-violet-200 bg-violet-50 px-2.5 py-0.5 text-[11px] font-semibold text-violet-800', className)}>
        Estornado
      </span>
    );
  }
  return (
    <span className={cn('inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-ink/12 bg-white px-2.5 py-0.5 text-[11px] font-semibold text-ink/50', className)}>
      Sem pagamento
    </span>
  );
}

export function AdminPageHeader({
  kicker, title, description, actions,
}: {
  kicker?: string;
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-7 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {kicker ? <p className="kicker text-copper-deep">{kicker}</p> : null}
        <h1 className="mt-2 text-[28px] font-semibold leading-[1.05] tracking-[-0.045em] text-ink sm:text-[34px]">{title}</h1>
        {description ? <p className="mt-2 max-w-2xl text-[13.5px] leading-relaxed text-ink/55">{description}</p> : null}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function SectionCard({
  title, description, actions, children, className, bodyClassName,
}: {
  title?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <section className={cn('admin-surface overflow-hidden', className)}>
      {title || actions ? (
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-ink/[0.07] px-5 py-4">
          <div className="min-w-0">
            {title ? <h2 className="text-[15px] font-semibold tracking-[-0.02em] text-ink">{title}</h2> : null}
            {description ? <p className="mt-0.5 text-[12.5px] leading-relaxed text-ink/50">{description}</p> : null}
          </div>
          {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
        </div>
      ) : null}
      <div className={bodyClassName ?? 'p-5'}>{children}</div>
    </section>
  );
}

export function EmptyState({
  icon: Icon, title, description, action, compact = false,
}: {
  icon: LucideIcon;
  title: string;
  description?: string;
  action?: ReactNode;
  compact?: boolean;
}) {
  return (
    <div className={cn('flex flex-col items-center justify-center text-center', compact ? 'px-4 py-8' : 'px-6 py-14')}>
      <span className="flex h-12 w-12 items-center justify-center rounded-2xl border border-ink/10 bg-bone/60 text-ink/45">
        <Icon className="h-5 w-5" strokeWidth={1.7} />
      </span>
      <h3 className="mt-4 text-[15px] font-semibold tracking-[-0.02em] text-ink">{title}</h3>
      {description ? <p className="mt-1 max-w-sm text-[13px] leading-relaxed text-ink/50">{description}</p> : null}
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

export function LoadingBlock({ label = 'Carregando…', className }: { label?: string; className?: string }) {
  return (
    <div className={cn('flex items-center justify-center gap-2.5 px-6 py-16 text-[13px] font-medium text-ink/50', className)}>
      <Loader2 className="h-4 w-4 animate-spin text-copper" />
      {label}
    </div>
  );
}

export function TableSkeleton({ rows = 6, className }: { rows?: number; className?: string }) {
  return (
    <div className={cn('space-y-2.5 p-5', className)} aria-hidden="true">
      {Array.from({ length: rows }).map((_, index) => (
        <div key={index} className="flex items-center gap-4">
          <div className="h-9 w-9 shrink-0 animate-pulse rounded-full bg-ink/[0.06]" />
          <div className="h-3.5 flex-1 animate-pulse rounded-full bg-ink/[0.06]" />
          <div className="hidden h-3.5 w-24 animate-pulse rounded-full bg-ink/[0.06] sm:block" />
          <div className="hidden h-3.5 w-20 animate-pulse rounded-full bg-ink/[0.06] md:block" />
        </div>
      ))}
    </div>
  );
}

export function Pagination({
  page, totalPages, total, onChange, className,
}: {
  page: number;
  totalPages: number;
  total: number;
  onChange: (page: number) => void;
  className?: string;
}) {
  if (totalPages <= 1 && total === 0) return null;
  return (
    <div className={cn('flex flex-wrap items-center justify-between gap-3 border-t border-ink/[0.07] px-5 py-3.5', className)}>
      <p className="text-[12px] font-medium text-ink/50">
        Página {page} de {Math.max(1, totalPages)} · {total} {total === 1 ? 'registro' : 'registros'}
      </p>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => onChange(page - 1)}
          disabled={page <= 1}
          className="flex h-8 w-8 items-center justify-center rounded-lg border border-ink/10 text-ink/60 transition-colors hover:border-ink/30 hover:text-ink disabled:opacity-35 disabled:pointer-events-none"
          aria-label="Página anterior"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => onChange(page + 1)}
          disabled={page >= totalPages}
          className="flex h-8 w-8 items-center justify-center rounded-lg border border-ink/10 text-ink/60 transition-colors hover:border-ink/30 hover:text-ink disabled:opacity-35 disabled:pointer-events-none"
          aria-label="Próxima página"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

export function Field({
  label, htmlFor, error, hint, children, className,
}: {
  label: string;
  htmlFor?: string;
  error?: string;
  hint?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={className}>
      <label htmlFor={htmlFor} className="field-label">{label}</label>
      {children}
      {error ? <p className="mt-1.5 text-[12px] font-medium text-red-700">{error}</p> : null}
      {!error && hint ? <p className="mt-1.5 text-[11.5px] leading-relaxed text-ink/45">{hint}</p> : null}
    </div>
  );
}

export function Toggle({
  checked, onChange, label, disabled = false, id,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label?: string;
  disabled?: boolean;
  id?: string;
}) {
  return (
    <button
      type="button"
      id={id}
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors duration-200 disabled:opacity-50',
        checked ? 'bg-copper' : 'bg-ink/15',
      )}
    >
      <span className={cn('inline-block h-[18px] w-[18px] transform rounded-full bg-white shadow-sm transition-transform duration-200', checked ? 'translate-x-[23px]' : 'translate-x-[3px]')} />
    </button>
  );
}

export function FormError({ message }: { message?: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-[12.5px] font-medium text-red-700">
      {message}
    </p>
  );
}
