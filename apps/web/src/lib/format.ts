const dateTimeFormatter = new Intl.DateTimeFormat('es-PE', {
  dateStyle: 'medium',
  timeStyle: 'short',
});

const shortDateTimeFormatter = new Intl.DateTimeFormat('es-PE', {
  dateStyle: 'short',
  timeStyle: 'short',
});

const dateFormatter = new Intl.DateTimeFormat('es-PE', {
  dateStyle: 'long',
});

const relativeFormatter = new Intl.RelativeTimeFormat('es-PE', { numeric: 'auto' });

const RELATIVE_UNITS: ReadonlyArray<[Intl.RelativeTimeFormatUnit, number]> = [
  ['year', 365 * 24 * 60 * 60 * 1000],
  ['month', 30 * 24 * 60 * 60 * 1000],
  ['day', 24 * 60 * 60 * 1000],
  ['hour', 60 * 60 * 1000],
  ['minute', 60 * 1000],
  ['second', 1000],
];

function toDate(value: string | number | Date | null | undefined): Date | null {
  if (value === null || value === undefined || value === '') {
    return null;
  }
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Fecha y hora local en formato es-PE, o «—» si no hay valor válido. */
export function formatDateTime(value: string | number | Date | null | undefined): string {
  const date = toDate(value);
  return date ? dateTimeFormatter.format(date) : '—';
}

/** Fecha y hora local compacta (p. ej. 20/12/2026, 10:48), ideal para tablas. */
export function formatShortDateTime(value: string | number | Date | null | undefined): string {
  const date = toDate(value);
  return date ? shortDateTimeFormatter.format(date) : '—';
}

/** Fecha local sin hora en formato es-PE, o «—» si no hay valor válido. */
export function formatDate(value: string | number | Date | null | undefined): string {
  const date = toDate(value);
  return date ? dateFormatter.format(date) : '—';
}

/** «hace 5 minutos», «en 2 horas»… con respaldo a la fecha completa. */
export function formatRelative(value: string | number | Date | null | undefined, now: Date = new Date()): string {
  const date = toDate(value);
  if (!date) {
    return '—';
  }
  const difference = date.getTime() - now.getTime();
  const absolute = Math.abs(difference);
  if (absolute < 30_000) {
    return difference >= 0 ? 'en unos segundos' : 'hace unos segundos';
  }
  for (const [unit, milliseconds] of RELATIVE_UNITS) {
    if (absolute >= milliseconds) {
      return relativeFormatter.format(Math.round(difference / milliseconds), unit);
    }
  }
  return formatDateTime(date);
}

/** Calcula la fecha de vencimiento de un token a partir de `expiresIn` (segundos). */
export function formatExpiresIn(expiresIn: number, from: Date = new Date()): string {
  return formatDateTime(new Date(from.getTime() + expiresIn * 1000));
}

export function formatNumber(value: number): string {
  return new Intl.NumberFormat('es-PE').format(value);
}

export function formatPercent(value: number): string {
  return new Intl.NumberFormat('es-PE', { style: 'percent', maximumFractionDigits: 0 }).format(value);
}
