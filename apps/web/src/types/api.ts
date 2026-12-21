/**
 * Tipos del contrato de la API de EsSalud Monitor (Fases 1–5).
 * Fuente de verdad: contrato compartido backend/frontend.
 */

export type UserRole = 'admin' | 'user';

export interface PublicUser {
  id: string;
  dni: string;
  role: UserRole;
  lastLoginAt: string | null;
  passwordChangedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface LoginInput {
  dni: string;
  password: string;
}

export interface RegisterInput {
  dni: string;
  password: string;
  essaludLogin: EssaludLoginInput;
}

/** DTO reducido canónico que envía el frontend. */
export interface EssaludLoginInput {
  codCentro: string;
  desCentro?: string;
  nombreCompleto?: string;
  tipoDocumento: string;
  numeroDocumento: string;
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

export type TokenStatus = 'unlinked' | 'valid' | 'expired' | 'error';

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

/* ─── Fase 2 — Administración ─────────────────────────────────────────────── */

export interface AdminEssaludSummary {
  linked: boolean;
  codCentro: string | null;
  desCentro: string | null;
  nombreCompleto: string | null;
  tokenStatus: TokenStatus;
}

export interface AdminUserSummary {
  id: string;
  dni: string;
  role: UserRole;
  createdAt: string;
  lastLoginAt: string | null;
  essalud: AdminEssaludSummary | null;
  watchesTotal: number;
  watchesEnabled: number;
  telegramConfigured: boolean;
}

export interface AdminUsersPage {
  items: AdminUserSummary[];
  total: number;
  page: number;
  pageSize: number;
}

export interface AdminUsersQuery {
  search?: string;
  page?: number;
  pageSize?: number;
}

export type ResetPasswordInput = { newPassword: string } | { generateTemporary: true };

export interface ResetPasswordResponse {
  userId: string;
  passwordChangedAt: string;
  temporaryPassword?: string;
}

/* ─── Fase 3 — Especialidades ─────────────────────────────────────────────── */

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

/* ─── Fase 4 — Monitoreo y horarios ───────────────────────────────────────── */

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

export interface WatchesResponse {
  items: WatchView[];
}

export interface CreateWatchInput {
  codServicioHosp: string;
  codActSubAct: string;
  codTurnoDeseado: ShiftCode;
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

export interface SchedulesQuery {
  page?: number;
  pageSize?: number;
  watchId?: string;
}

/* ─── Fase 5 — Notificaciones y Telegram ──────────────────────────────────── */

export type TelegramStatus = 'pending' | 'sent' | 'failed' | 'not_configured';

export interface TelegramDeliveryView {
  status: TelegramStatus;
  chatId: string | null;
  attempts: number;
  error: string | null;
  telegramMessageId: number | null;
  lastAttemptAt: string | null;
  sentAt: string | null;
  updatedAt: string;
}

export type NotificationType = 'appointment' | 'error' | 'system';

export interface NotificationView {
  id: string;
  type: NotificationType;
  title: string;
  body: string;
  data: Record<string, unknown> | null;
  readAt: string | null;
  createdAt: string;
  telegram: TelegramDeliveryView | null;
}

export interface NotificationsPage {
  items: NotificationView[];
  total: number;
  unreadCount: number;
  page: number;
  pageSize: number;
}

export interface NotificationsQuery {
  page?: number;
  pageSize?: number;
  unreadOnly?: boolean;
}

export interface UnreadCountResponse {
  unreadCount: number;
}

export interface ReadAllResponse {
  updated: number;
  unreadCount: number;
}

export interface TelegramSettingsInput {
  chatId: string | null;
}

export interface TelegramTestResponse {
  ok: boolean;
  status: 'sent' | 'failed' | 'not_configured';
  error: string | null;
  chatId: string | null;
}

/* ─── SSE ─────────────────────────────────────────────────────────────────── */

export type UserEvent =
  | { type: 'availability'; watchId: string }
  | { type: 'watch'; watchId: string }
  | { type: 'notification'; notification: NotificationView }
  | { type: 'telegram'; notification: NotificationView }
  | { type: 'profile' }
  | { type: 'heartbeat'; at: string };
