import type { TokenStatus } from '../entities/essalud-profile.entity';

export type ShiftCode = '0' | '1' | '2' | '3';

export interface ShiftOption {
  codTurnoDeseado: ShiftCode;
  desTurnoDeseado: string;
}

export interface SpecialtyActivity {
  codActSubAct: string;
  desActHosp: string;
  desSubActHosp: string;
  shifts: ShiftOption[];
}

export interface Specialty {
  codServicioHosp: string;
  desServicioHosp: string;
  activities: SpecialtyActivity[];
}

export interface SpecialtiesResponse {
  codCentro: string;
  fetchedAt: string;
  fromCache: boolean;
  specialties: Specialty[];
}

export interface ProfileView {
  linked: boolean;
  codCentro: string | null;
  desCentro: string | null;
  nombreCompleto: string | null;
  tipoDocumento: string | null;
  numeroDocumento: string | null;
  tokenStatus: TokenStatus;
  tokenError: string | null;
  tokenExpiresAt: string | null;
  tokenUpdatedAt: string | null;
  specialtiesFetchedAt: string | null;
  specialtiesError: string | null;
  specialtiesCached: boolean;
  telegramChatId: string | null;
  telegramGlobalFallback: boolean;
  updatedAt: string | null;
}

export const FIXED_SHIFTS: readonly ShiftOption[] = [
  { codTurnoDeseado: '0', desTurnoDeseado: 'Cualquier turno' },
  { codTurnoDeseado: '1', desTurnoDeseado: 'Mañana' },
  { codTurnoDeseado: '2', desTurnoDeseado: 'Tarde' },
  { codTurnoDeseado: '3', desTurnoDeseado: 'Noche' },
];
