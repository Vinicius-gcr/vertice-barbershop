'use client';

import { useMemo } from 'react';
import { Calendar, dateFnsLocalizer, type EventPropGetter, type SlotInfo } from 'react-big-calendar';
import { format, getDay, parse, startOfWeek } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import 'react-big-calendar/lib/css/react-big-calendar.css';
import { formatTime } from '@/lib/format';
import type { AppointmentStatus } from '@/types';
import type { AdminAppointment } from '@/types/admin';

export type CalendarEvent = {
  id: string;
  title: string;
  start: Date;
  end: Date;
  resource: AdminAppointment;
};

export type CalendarView = 'month' | 'week' | 'day';

const locales = { 'pt-BR': ptBR };

const localizer = dateFnsLocalizer({
  format,
  parse,
  getDay,
  startOfWeek,
  locales,
});

const MESSAGES = {
  allDay: 'Dia inteiro',
  previous: 'Anterior',
  next: 'Próximo',
  today: 'Hoje',
  month: 'Mês',
  week: 'Semana',
  day: 'Dia',
  agenda: 'Agenda',
  date: 'Data',
  time: 'Horário',
  event: 'Agendamento',
  noEventsInRange: 'Nenhum agendamento neste período.',
  showMore: (total: number) => `+${total} mais`,
};

const STATUS_TINT: Record<AppointmentStatus, { bg: string; fg: string; dot: string }> = {
  scheduled: { bg: '#fef3c7', fg: '#92400e', dot: '#d97706' },
  confirmed: { bg: '#d1fae5', fg: '#065f46', dot: '#059669' },
  in_progress: { bg: '#e0f2fe', fg: '#075985', dot: '#0284c7' },
  completed: { bg: '#e4e4e7', fg: '#3f3f46', dot: '#52525b' },
  cancelled: { bg: '#fee2e2', fg: '#991b1b', dot: '#b91c1c' },
  no_show: { bg: '#ffedd5', fg: '#9a3412', dot: '#c2410c' },
};

export function tintForStatus(status: AppointmentStatus) {
  return STATUS_TINT[status] ?? STATUS_TINT.scheduled;
}

type AppointmentCalendarProps = {
  events: CalendarEvent[];
  view: CalendarView;
  date: Date;
  timezone: string;
  onNavigate: (date: Date) => void;
  onView: (view: CalendarView) => void;
  onSelectEvent: (event: CalendarEvent) => void;
  onSelectSlot: (info: { start: Date; end: Date }) => void;
  onDrillDown?: (date: Date) => void;
};

type ChipProps = { event: CalendarEvent };

function makeEventChip(timezone: string, compact: boolean) {
  return function EventChip({ event }: ChipProps) {
    const appt = event.resource;
    const cancelled = appt.status === 'cancelled';
    const strike = cancelled ? 'line-through' : undefined;
    if (compact) {
      return (
        <span className="block truncate text-[11.5px] font-bold leading-tight" style={{ textDecoration: strike }}>
          {formatTime(event.start.toISOString(), timezone)} {event.title}
        </span>
      );
    }
    return (
      <span className="flex min-w-0 flex-col gap-0.5 leading-tight">
        <span className="truncate text-[11.5px] font-bold" style={{ textDecoration: strike }}>
          {event.title}
        </span>
        <span className="truncate text-[10.5px] font-medium opacity-80">
          {appt.serviceName} · {formatTime(appt.startsAt, timezone)}
        </span>
      </span>
    );
  };
}

const eventPropGetter: EventPropGetter<CalendarEvent> = (event) => {
  const tint = tintForStatus(event.resource.status);
  return {
    style: {
      backgroundColor: tint.bg,
      color: tint.fg,
      boxShadow: `inset 3px 0 0 ${tint.dot}`,
      textDecoration: 'none',
    },
  };
};

export function AppointmentCalendar({
  events, view, date, timezone, onNavigate, onView, onSelectEvent, onSelectSlot, onDrillDown,
}: AppointmentCalendarProps) {
  const components = useMemo(
    () => ({ event: makeEventChip(timezone, view === 'month') }),
    [timezone, view],
  );

  return (
    <Calendar<CalendarEvent>
      localizer={localizer}
      culture="pt-BR"
      messages={MESSAGES}
      events={events}
      view={view}
      onView={(next) => onView(next as CalendarView)}
      date={date}
      onNavigate={(next) => onNavigate(next)}
      views={['month', 'week', 'day']}
      startAccessor="start"
      endAccessor="end"
      titleAccessor="title"
      selectable
      popup
      step={30}
      timeslots={2}
      min={new Date(1970, 0, 1, 7, 0, 0)}
      max={new Date(1970, 0, 1, 22, 0, 0)}
      scrollToTime={new Date(1970, 0, 1, 8, 0, 0)}
      onSelectEvent={(event) => onSelectEvent(event)}
      onSelectSlot={(slot: SlotInfo) => onSelectSlot({ start: slot.start, end: slot.end })}
      onDrillDown={(next) => onDrillDown?.(next as unknown as Date)}
      eventPropGetter={eventPropGetter}
      components={components}
      style={{ height: '100%' }}
    />
  );
}
