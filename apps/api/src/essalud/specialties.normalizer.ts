import {
  FIXED_SHIFTS,
  type ShiftOption,
  type Specialty,
  type SpecialtyActivity,
} from './essalud.types';

function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function readCode(value: unknown): string | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    const text = String(value).trim();
    return text === '' ? null : text;
  }
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

function readText(value: unknown): string {
  if (typeof value === 'string') {
    return value.trim();
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value);
  }
  return '';
}

function cloneShifts(): ShiftOption[] {
  return FIXED_SHIFTS.map((shift) => ({ ...shift }));
}

/**
 * Normaliza la respuesta de `parametroSolicitud` a la estructura pública del
 * contrato. Tolerancias:
 * - `vDataItem` nulo/ausente.
 * - `vdataActSubAct` o `vDataActSubAct`.
 * - Códigos vacíos se descartan.
 * - Servicios y actividades se deduplican por código (se conserva el primero).
 * - Siempre se añaden los 4 turnos fijos 0..3 a cada actividad.
 */
export function normalizeSpecialties(raw: unknown): Specialty[] {
  const root = asRecord(raw);
  if (!root) {
    return [];
  }

  const vDataItem = asRecord(root.vDataItem);
  if (!vDataItem) {
    return [];
  }

  const services = asArray(vDataItem.dataParmServicioHosp);
  const seenServices = new Set<string>();
  const result: Specialty[] = [];

  for (const serviceCandidate of services) {
    const service = asRecord(serviceCandidate);
    if (!service) {
      continue;
    }
    const codServicioHosp = readCode(service.codServicioHosp);
    if (!codServicioHosp || seenServices.has(codServicioHosp)) {
      continue;
    }
    seenServices.add(codServicioHosp);

    const rawActivities =
      service.vdataActSubAct !== undefined
        ? service.vdataActSubAct
        : service.vDataActSubAct;
    const seenActivities = new Set<string>();
    const activities: SpecialtyActivity[] = [];

    for (const activityCandidate of asArray(rawActivities)) {
      const activity = asRecord(activityCandidate);
      if (!activity) {
        continue;
      }
      const codActSubAct = readCode(activity.codActSubAct);
      if (!codActSubAct || seenActivities.has(codActSubAct)) {
        continue;
      }
      seenActivities.add(codActSubAct);

      activities.push({
        codActSubAct,
        desActHosp: readText(activity.desActHosp),
        desSubActHosp: readText(activity.desSubActHosp),
        shifts: cloneShifts(),
      });
    }

    result.push({
      codServicioHosp,
      desServicioHosp: readText(service.desServicioHosp),
      activities,
    });
  }

  return result;
}
