import type { ScheduleWatchRef, Slot, WatchView } from '@/types/api';

type WatchLabelSource = Pick<
  WatchView,
  'codServicioHosp' | 'desServicioHosp' | 'desActHosp' | 'desSubActHosp' | 'desTurnoDeseado'
>;

type ScheduleWatchLabelSource = Pick<
  ScheduleWatchRef,
  'codServicioHosp' | 'desServicioHosp' | 'desActHosp' | 'desSubActHosp' | 'desTurnoDeseado'
>;

function clean(value: string | null | undefined): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/** Nombre legible de un monitoreo para títulos, errores y confirmaciones. */
export function watchLabel(watch: WatchLabelSource | ScheduleWatchLabelSource): string {
  const service = clean(watch.desServicioHosp) ?? watch.codServicioHosp;
  const activity = clean(watch.desActHosp);
  const subActivity = clean(watch.desSubActHosp);
  const activityText =
    activity !== null && subActivity !== null && subActivity !== activity
      ? `${activity} · ${subActivity}`
      : (activity ?? subActivity);
  const parts = [service];
  if (activityText !== null) {
    parts.push(activityText);
  }
  parts.push(watch.desTurnoDeseado);
  return parts.join(' · ');
}

const slotDayFormatter = new Intl.DateTimeFormat('es-PE', {
  weekday: 'short',
  day: '2-digit',
  month: 'short',
  year: 'numeric',
});

function capitalize(value: string): string {
  return value.length > 0 ? value.charAt(0).toLocaleUpperCase('es-PE') + value.slice(1) : value;
}

/** Interpreta una fecha ISO `YYYY-MM-DD` como fecha local para evitar saltos de día. */
function parseIsoDateOnly(raw: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw);
  if (match === null) {
    return null;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(year, month - 1, day);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return null;
  }
  return date;
}

/**
 * Las fechas de EsSalud pueden venir como texto local (dd/mm/aaaa) o ISO.
 * Solo formateamos como fecha local cuando el valor es ISO reconocible.
 */
export function slotDateLabel(value: string | null | undefined): string {
  const raw = clean(value);
  if (raw === null) {
    return 'Fecha no indicada';
  }
  if (/^\d{4}-\d{2}-\d{2}/.test(raw)) {
    const date = parseIsoDateOnly(raw) ?? new Date(raw);
    if (!Number.isNaN(date.getTime())) {
      return capitalize(slotDayFormatter.format(date));
    }
  }
  return raw;
}

/** Etiqueta relativa «Hoy» o «Mañana» para fechas ISO, o null si es otra fecha. */
export function slotDateRelativeTag(
  value: string | null | undefined,
  now: Date = new Date(),
): 'Hoy' | 'Mañana' | null {
  const raw = clean(value);
  if (raw === null) {
    return null;
  }
  const date = parseIsoDateOnly(raw);
  if (date === null) {
    return null;
  }
  const toUtcDay = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  const differenceDays = Math.round((toUtcDay(date) - toUtcDay(now)) / 86_400_000);
  if (differenceDays === 0) {
    return 'Hoy';
  }
  if (differenceDays === 1) {
    return 'Mañana';
  }
  return null;
}

/** Rango horario del turno, sin anteponer la hora de la cita. */
export function slotTurnoLabel(
  slot: Pick<Slot, 'turnoIni' | 'turnoFin'>,
): string | null {
  const ini = clean(slot.turnoIni);
  const fin = clean(slot.turnoFin);
  if (ini !== null && fin !== null) {
    return `${ini}–${fin}`;
  }
  if (ini !== null) {
    return `desde ${ini}`;
  }
  if (fin !== null) {
    return `hasta ${fin}`;
  }
  return null;
}

export function slotTimeLabel(slot: Pick<Slot, 'hora' | 'turnoIni' | 'turnoFin'>): string {
  const parts: string[] = [];
  const hora = clean(slot.hora);
  if (hora !== null) {
    parts.push(hora);
  }
  const ini = clean(slot.turnoIni);
  const fin = clean(slot.turnoFin);
  if (ini !== null && fin !== null) {
    parts.push(`${ini}–${fin}`);
  } else if (ini !== null) {
    parts.push(`desde ${ini}`);
  } else if (fin !== null) {
    parts.push(`hasta ${fin}`);
  }
  return parts.length > 0 ? parts.join(' · ') : 'Hora no indicada';
}

export function slotText(value: string | null | undefined): string | null {
  return clean(value);
}

export function pluralizeCupos(count: number): string {
  return `${count} ${count === 1 ? 'cupo' : 'cupos'}`;
}

export function pluralizeSlots(count: number): string {
  return `${count} ${count === 1 ? 'horario' : 'horarios'}`;
}

export function pluralizeDates(count: number): string {
  return `${count} ${count === 1 ? 'fecha' : 'fechas'}`;
}
