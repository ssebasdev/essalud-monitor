import type { ShiftCode, Specialty, SpecialtyActivity } from '@/types/api';

export const SHIFT_CODES: readonly ShiftCode[] = ['0', '1', '2', '3'];

export const SHIFT_LABELS: Record<ShiftCode, string> = {
  '0': 'Cualquier turno',
  '1': 'Mañana',
  '2': 'Tarde',
  '3': 'Noche',
};

/** Etiqueta de un turno, priorizando las opciones que devuelve el catálogo. */
export function shiftLabel(activity: SpecialtyActivity, code: ShiftCode): string {
  const shift = activity.shifts.find((option) => option.codTurnoDeseado === code);
  return shift?.desTurnoDeseado ?? SHIFT_LABELS[code];
}

function matchesText(value: string | null | undefined, term: string): boolean {
  return typeof value === 'string' && value.toLowerCase().includes(term);
}

/** Filtra servicios y actividades por nombre o código (sin distinguir mayúsculas). */
export function filterSpecialties(specialties: Specialty[], search: string): Specialty[] {
  const term = search.trim().toLowerCase();
  if (term.length === 0) {
    return specialties;
  }
  const result: Specialty[] = [];
  for (const specialty of specialties) {
    const serviceMatches =
      matchesText(specialty.desServicioHosp, term) || matchesText(specialty.codServicioHosp, term);
    const activities = serviceMatches
      ? specialty.activities
      : specialty.activities.filter(
          (activity) =>
            matchesText(activity.desActHosp, term) ||
            matchesText(activity.desSubActHosp, term) ||
            matchesText(activity.codActSubAct, term),
        );
    if (serviceMatches || activities.length > 0) {
      result.push({ ...specialty, activities });
    }
  }
  return result;
}

export function countActivities(specialties: Specialty[]): number {
  return specialties.reduce((total, specialty) => total + specialty.activities.length, 0);
}
