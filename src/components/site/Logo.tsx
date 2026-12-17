import Link from 'next/link';
import { cn } from '@/lib/utils';

export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" fill="none" aria-hidden="true" className={cn('h-7 w-7', className)}>
      <path d="M4 5.5 16 27.5" stroke="currentColor" strokeWidth="2.6" strokeLinecap="square" />
      <path d="M28 5.5 16 27.5" stroke="#C47A4A" strokeWidth="2.6" strokeLinecap="square" />
      <path d="M10.2 5.5 16 16.3 21.8 5.5" stroke="currentColor" strokeWidth="1.2" strokeOpacity="0.55" strokeLinecap="square" />
    </svg>
  );
}

type LogoProps = {
  name: string;
  tone?: 'light' | 'dark';
  href?: string;
  showTagline?: boolean;
  className?: string;
  logoUrl?: string | null;
};

export function Logo({ name, tone = 'light', href = '/', showTagline = true, className, logoUrl }: LogoProps) {
  const words = name.trim().split(/\s+/);
  const primary = words[0] ?? name;
  const rest = words.slice(1).join(' ');
  return (
    <Link href={href} aria-label={`${name} — página inicial`} className={cn('group inline-flex items-center gap-3', tone === 'light' ? 'text-paper' : 'text-ink', className)}>
      {logoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={logoUrl} alt="" className="h-8 w-8 rounded-full object-cover" />
      ) : (
        <LogoMark className="h-8 w-8 transition-transform duration-500 group-hover:-translate-y-0.5" />
      )}
      <span className="flex flex-col leading-none">
        <span className="text-[17px] font-extrabold uppercase tracking-[0.24em]">{primary}</span>
        {showTagline && rest ? (
          <span className={cn('mt-1 text-[8.5px] font-semibold uppercase tracking-[0.42em]', tone === 'light' ? 'text-white/45' : 'text-ink/45')}>
            {rest}
          </span>
        ) : null}
      </span>
    </Link>
  );
}
