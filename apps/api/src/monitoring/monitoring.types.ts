export type ShiftCode = '0' | '1' | '2' | '3';

export interface Slot {
  codRel: string | null;
  apeNomProf: string | null;
  desServHosp: string | null;
  desActHosp: string | null;
  desSubActHosp: string | null;
  progServir: string | null;
  codActividad: string | null;
  codSubActividad: string | null;
  codProgAsis: string | null;
  consultorio: string | null;
  fechaCitaProg: string | null;
  turnoIni: string | null;
  turnoFin: string | null;
  hora: string | null;
  nroCupo: number;
}

export interface CurrentAvailability {
  totalCupos: number;
  slots: Slot[];
}

export interface WatchView {
  id: string;
  codServicioHosp: string;
  desServicioHosp: string | null;
  codActSubAct: string;
  desActHosp: string | null;
  desSubActHosp: string | null;
  codTurnoDeseado: ShiftCode;
  desTurnoDeseado: string;
  enabled: boolean;
  lastCheckedAt: string | null;
  lastStatus: 'ok' | 'error' | null;
  lastError: string | null;
  lastAvailableAt: string | null;
  lastNotifiedAt: string | null;
  availability: CurrentAvailability | null;
  createdAt: string;
  updatedAt: string;
}

export interface CheckResult {
  watchId: string;
  status: 'ok' | 'error';
  hasAvailability: boolean;
  newAvailability: boolean;
  notificationId: string | null;
  error?: string;
}

export interface CheckResponse {
  checked: number;
  results: CheckResult[];
}

export interface SchedulesPageQuery {
  page: number;
  pageSize: number;
  watchId?: string;
}

export interface ScheduleWatchRef {
  id: string;
  codServicioHosp: string;
  desServicioHosp: string | null;
  codActSubAct: string;
  desActHosp: string | null;
  desSubActHosp: string | null;
  codTurnoDeseado: ShiftCode;
  desTurnoDeseado: string;
}

export interface ScheduleRecordView {
  id: string;
  watchId: string;
  codCentro: string;
  signature: string;
  totalCupos: number;
  slots: Slot[];
  detectedAt: string;
  watch: ScheduleWatchRef;
}

export interface SchedulesPage {
  items: ScheduleRecordView[];
  total: number;
  page: number;
  pageSize: number;
}
