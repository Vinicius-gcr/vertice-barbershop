'use client';

import { useEffect, useState } from 'react';
import { WEEKDAYS, WEEKDAYS_SHORT } from '@/lib/format';
import type { BusinessHour } from '@/types';

type Status = { open: boolean; label: string };

function computeStatus(hours: BusinessHour[], tz: string): Status {
  const now = new Date();
  const weekdayName = new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short' }).format(now);
  const map: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  const today = map[weekdayName] ?? now.getDay();
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(now);
  const hh = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
  const mm = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
  const minutes = hh * 60 + mm;

  const toMin = (value: string | null) => {
    if (!value) return 0;
    const [h, m] = value.slice(0, 5).split(':').map(Number);
    return h * 60 + m;
  };

  const todayHour = hours.find((h) => h.weekday === today);
  if (todayHour && !todayHour.closed && todayHour.openTime && todayHour.closeTime) {
    const open = toMin(todayHour.openTime);
    const close = toMin(todayHour.closeTime);
    if (minutes >= open && minutes < close) {
      return { open: true, label: `Aberto agora · até ${todayHour.closeTime.slice(0, 5)}` };
    }
    if (minutes < open) {
      return { open: false, label: `Fechado · abre hoje às ${todayHour.openTime.slice(0, 5)}` };
    }
  }

  for (let offset = 1; offset <= 7; offset += 1) {
    const wd = (today + offset) % 7;
    const next = hours.find((h) => h.weekday === wd);
    if (next && !next.closed && next.openTime) {
      const dayLabel = offset === 1 ? 'amanhã' : WEEKDAYS[wd].toLowerCase().replace('-feira', '');
      return { open: false, label: `Fechado · abre ${dayLabel} às ${next.openTime.slice(0, 5)}` };
    }
  }
  return { open: false, label: 'Fechado no momento' };
}

export function OpenStatus({ hours, tz, tone = 'dark' }: { hours: BusinessHour[]; tz: string; tone?: 'dark' | 'light' }) {
  const [status, setStatus] = useState<Status | null>(null);

  useEffect(() => {
    const update = () => setStatus(computeStatus(hours, tz));
    update();
    const timer = window.setInterval(update, 60_000);
    return () => window.clearInterval(timer);
  }, [hours, tz]);

  void WEEKDAYS_SHORT;
  return (
    <span className="inline-flex items-center gap-2.5 text-[12px] font-medium">
      <span className="relative flex h-2 w-2">
        <span className={`absolute inline-flex h-full w-full rounded-full opacity-60 ${status?.open ? 'animate-ping bg-emerald-400' : 'bg-white/30'}`} />
        <span className={`relative inline-flex h-2 w-2 rounded-full ${status?.open ? 'bg-emerald-400' : tone === 'dark' ? 'bg-white/40' : 'bg-ink/35'}`} />
      </span>
      <span className={tone === 'dark' ? 'text-white/70' : 'text-ink/60'}>{status?.label ?? 'Consultando horários…'}</span>
    </span>
  );
}
