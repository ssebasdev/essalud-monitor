import { createHash } from 'node:crypto';
import type { Slot } from './monitoring.types';

export interface AvailabilityFallback {
  desServicioHosp?: string | null;
  desActHosp?: string | null;
  desSubActHosp?: string | null;
}

export interface NormalizedAvailability {
  slots: Slot[];
  totalCupos: number;
  signature: string | null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function readText(value: unknown): string | null {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed === '' ? null : trimmed;
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value);
  }
  return null;
}

function readPositiveInteger(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isSafeInteger(value) && value > 0 ? value : null;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!/^\d+$/.test(trimmed)) {
      return null;
    }
    const parsed = Number.parseInt(trimmed, 10);
    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
  }
  return null;
}

function compareNullableText(
  a: string | null,
  b: string | null,
): number {
  const left = a ?? '';
  const right = b ?? '';
  if (left === right) {
    return 0;
  }
  return left < right ? -1 : 1;
}

function compareSlots(a: Slot, b: Slot): number {
  const comparisons: Array<number> = [
    compareNullableText(a.fechaCitaProg, b.fechaCitaProg),
    compareNullableText(a.hora, b.hora),
    compareNullableText(a.turnoIni, b.turnoIni),
    compareNullableText(a.turnoFin, b.turnoFin),
    compareNullableText(a.codRel, b.codRel),
    compareNullableText(a.codActividad, b.codActividad),
    compareNullableText(a.codSubActividad, b.codSubActividad),
    compareNullableText(a.consultorio, b.consultorio),
    a.nroCupo - b.nroCupo,
  ];
  for (const comparison of comparisons) {
    if (comparison !== 0) {
      return comparison;
    }
  }
  const left = JSON.stringify(a);
  const right = JSON.stringify(b);
  if (left === right) {
    return 0;
  }
  return left < right ? -1 : 1;
}

/**
 * Normaliza la respuesta cruda de `programacionDisponible` a slots estables.
 * Solo considera cupos con `nroCupo` entero positivo.
 */
export function normalizeAvailability(
  raw: unknown,
  fallback: AvailabilityFallback = {},
): NormalizedAvailability {
  const root = asRecord(raw);
  if (!root) {
    return { slots: [], totalCupos: 0, signature: null };
  }

  const profIndex = new Map<string, Record<string, unknown>>();
  for (const candidate of asArray(root.vDataProfAsis)) {
    const record = asRecord(candidate);
    if (!record) {
      continue;
    }
    const codRel = readText(record.codRel);
    if (codRel && !profIndex.has(codRel)) {
      profIndex.set(codRel, record);
    }
  }

  const slots: Slot[] = [];
  for (const itemCandidate of asArray(root.vDataItem)) {
    const item = asRecord(itemCandidate);
    if (!item) {
      continue;
    }
    const codRel = readText(item.codRel);
    const prof = codRel ? profIndex.get(codRel) : undefined;

    const desServHosp =
      readText(item.desServHosp) ??
      readText(item.desServicioHosp) ??
      readText(prof?.desServHosp) ??
      readText(fallback.desServicioHosp);
    const desActHosp =
      readText(item.desActHosp) ??
      readText(item.desActividad) ??
      readText(prof?.desActHosp) ??
      readText(fallback.desActHosp);
    const desSubActHosp =
      readText(item.desSubActHosp) ??
      readText(item.desSubActividad) ??
      readText(prof?.desSubActHosp) ??
      readText(fallback.desSubActHosp);
    const apeNomProf =
      readText(item.apeNomProf) ?? readText(prof?.apeNomProf);
    const progServir =
      readText(item.progServir) ?? readText(prof?.progServir);

    const base = {
      codRel,
      apeNomProf,
      desServHosp,
      desActHosp,
      desSubActHosp,
      progServir,
      codActividad: readText(item.codActividad),
      codSubActividad: readText(item.codSubActividad),
      codProgAsis: readText(item.codProgAsis),
      consultorio: readText(item.consultorio),
      fechaCitaProg: readText(item.fechaCitaProg),
      turnoIni: readText(item.turnoIni),
      turnoFin: readText(item.turnoFin),
    };

    for (const cupoCandidate of asArray(item.vCupoDisp)) {
      const cupo = asRecord(cupoCandidate);
      if (!cupo) {
        continue;
      }
      const nroCupo = readPositiveInteger(cupo.nroCupo);
      if (nroCupo === null) {
        continue;
      }
      slots.push({
        ...base,
        hora: readText(cupo.hora),
        nroCupo,
      });
    }
  }

  slots.sort(compareSlots);
  const totalCupos = slots.reduce((sum, slot) => sum + slot.nroCupo, 0);
  if (slots.length === 0 || totalCupos <= 0) {
    return { slots: [], totalCupos: 0, signature: null };
  }

  const signature = createHash('sha256')
    .update(JSON.stringify(slots), 'utf8')
    .digest('hex');

  return { slots, totalCupos, signature };
}
