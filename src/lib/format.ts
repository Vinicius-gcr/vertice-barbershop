export const DEFAULT_TZ = 'America/Sao_Paulo';

export const WEEKDAYS = [
  'Domingo',
  'Segunda-feira',
  'Terça-feira',
  'Quarta-feira',
  'Quinta-feira',
  'Sexta-feira',
  'Sábado',
];

export const WEEKDAYS_SHORT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
export const WEEKDAYS_MIN = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];

export const STATUS_LABELS: Record<string, string> = {
  scheduled: 'Agendado',
  confirmed: 'Confirmado',
  in_progress: 'Em atendimento',
  completed: 'Concluído',
  cancelled: 'Cancelado',
  no_show: 'Não compareceu',
};

export const PAYMENT_METHOD_LABELS: Record<string, string> = {
  pix: 'Pix',
  cash: 'Dinheiro',
  credit_card: 'Cartão de crédito',
  debit_card: 'Cartão de débito',
  other: 'Outro',
};

export const BLOCK_TYPE_LABELS: Record<string, string> = {
  day_off: 'Folga',
  vacation: 'Férias',
  block: 'Bloqueio',
};

export function formatBRL(cents: number) {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format((cents || 0) / 100);
}

export function formatBRLCompact(cents: number) {
  const value = (cents || 0) / 100;
  if (Math.abs(value) >= 1000) {
    return `R$ ${new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 }).format(value / 1000)} mil`;
  }
  return formatBRL(cents);
}

export function onlyDigits(value: string) {
  return value.replace(/\D/g, '');
}

export function formatPhone(raw: string | null | undefined) {
  if (!raw) return '—';
  let digits = onlyDigits(raw);
  if (digits.length > 11 && digits.startsWith('55')) digits = digits.slice(2);
  if (digits.length === 11) return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
  if (digits.length === 10) return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  return raw;
}

export function formatPhoneInput(value: string) {
  const digits = onlyDigits(value).slice(0, 11);
  if (digits.length <= 2) return digits;
  if (digits.length <= 6) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
  if (digits.length <= 10) return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
}

export function formatDuration(minutes: number) {
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 ? `${h}h` : `${h}h ${m}min`;
}

export function formatDateLong(iso: string, tz = DEFAULT_TZ) {
  const text = new Intl.DateTimeFormat('pt-BR', {
    timeZone: tz, weekday: 'long', day: 'numeric', month: 'long',
  }).format(new Date(iso));
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function formatDateShort(iso: string, tz = DEFAULT_TZ) {
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: tz, day: '2-digit', month: 'short', year: 'numeric',
  }).format(new Date(iso)).replace('.', '');
}

export function formatDateNumeric(iso: string, tz = DEFAULT_TZ) {
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: tz, day: '2-digit', month: '2-digit', year: 'numeric',
  }).format(new Date(iso));
}

export function formatTime(iso: string, tz = DEFAULT_TZ) {
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false,
  }).format(new Date(iso));
}

export function formatDateTime(iso: string, tz = DEFAULT_TZ) {
  return `${formatDateShort(iso, tz)} · ${formatTime(iso, tz)}`;
}

export function formatMonthYear(iso: string, tz = DEFAULT_TZ) {
  const text = new Intl.DateTimeFormat('pt-BR', { timeZone: tz, month: 'long', year: 'numeric' }).format(new Date(iso));
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Data de calendário (YYYY-MM-DD) no fuso informado. */
export function dateStrInTz(date: Date | string = new Date(), tz = DEFAULT_TZ) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(date));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function timeStrInTz(date: Date | string = new Date(), tz = DEFAULT_TZ) {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date(date));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('hour')}:${get('minute')}`;
}

export function addDaysToDateStr(dateStr: string, days: number) {
  const d = new Date(`${dateStr}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function weekdayOfDateStr(dateStr: string) {
  return new Date(`${dateStr}T12:00:00Z`).getUTCDay();
}

export function dateStrToLong(dateStr: string) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d, 12));
  const text = new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long',
  }).format(date);
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function dateStrToShort(dateStr: string) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d, 12));
  return `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y}`;
}

export function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((p) => p[0]?.toUpperCase() ?? '').join('');
}

export function firstName(name: string) {
  return name.trim().split(/\s+/)[0] ?? name;
}

export function maskContact(contact: string | null | undefined) {
  if (!contact) return '—';
  if (contact.includes('@')) {
    const [user, domain] = contact.split('@');
    return `${user.slice(0, 2)}***@${domain}`;
  }
  const digits = onlyDigits(contact);
  return digits.length >= 6 ? `•••••-${digits.slice(-4)}` : '•••••';
}

export function formatFileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
