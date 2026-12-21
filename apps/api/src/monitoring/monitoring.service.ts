import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, Repository } from 'typeorm';
import type { AppConfig } from '../config/app-config';
import { AvailabilityRecord } from '../entities/availability-record.entity';
import { EssaludProfile } from '../entities/essalud-profile.entity';
import { User } from '../entities/user.entity';
import { Watch } from '../entities/watch.entity';
import type {
  Specialty,
  SpecialtyActivity,
} from '../essalud/essalud.types';
import { FIXED_SHIFTS } from '../essalud/essalud.types';
import { EssaludClient } from '../essalud/essalud-client';
import { EssaludService } from '../essalud/essalud.service';
import { EssaludTokenService } from '../essalud/essalud-token.service';
import { EventsService } from '../events/events.service';
import { NotificationsService } from '../notifications/notifications.service';
import {
  normalizeAvailability,
  type NormalizedAvailability,
} from './availability.normalizer';
import type { CreateWatchDto } from './dto/create-watch.dto';
import type { SchedulesQueryDto } from './dto/schedules-query.dto';
import type {
  CheckResult,
  CheckResponse,
  CurrentAvailability,
  ScheduleRecordView,
  ScheduleWatchRef,
  SchedulesPage,
  ShiftCode,
  Slot,
  WatchView,
} from './monitoring.types';

const NOT_LINKED_MESSAGE = 'Perfil de EsSalud no vinculado.';
const CHECK_ERROR_MESSAGE =
  'No se pudo comprobar la disponibilidad en EsSalud.';
const DUPLICATE_WATCH_MESSAGE =
  'Ya existe un monitoreo para esta especialidad, actividad y turno.';
const CATALOG_NOT_FOUND_MESSAGE =
  'La especialidad o actividad seleccionada no existe en el catálogo de tu centro de EsSalud.';
const NOTIFICATION_SLOT_LIMIT = 15;

interface CatalogEntry {
  service: Specialty;
  activity: SpecialtyActivity;
}

@Injectable()
export class MonitoringService {
  private lastEsSaludCallAt: number | null = null;

  constructor(
    private readonly dataSource: DataSource,
    private readonly config: ConfigService<AppConfig, true>,
    @InjectRepository(Watch)
    private readonly watchRepository: Repository<Watch>,
    @InjectRepository(AvailabilityRecord)
    private readonly availabilityRepository: Repository<AvailabilityRecord>,
    @InjectRepository(EssaludProfile)
    private readonly profileRepository: Repository<EssaludProfile>,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    private readonly essaludService: EssaludService,
    private readonly tokenService: EssaludTokenService,
    private readonly client: EssaludClient,
    private readonly notifications: NotificationsService,
    private readonly events: EventsService,
  ) {}

  async listWatches(userId: string): Promise<{ items: WatchView[] }> {
    const watches = await this.watchRepository.find({
      where: { userId },
      order: { createdAt: 'ASC', id: 'ASC' },
    });
    return { items: watches.map((watch) => this.toWatchView(watch)) };
  }

  async createWatch(userId: string, dto: CreateWatchDto): Promise<WatchView> {
    const entry = await this.resolveCatalogEntry(
      userId,
      dto.codServicioHosp,
      dto.codActSubAct,
    );

    const existing = await this.watchRepository.findOne({
      where: {
        userId,
        codServicioHosp: dto.codServicioHosp,
        codActSubAct: dto.codActSubAct,
        codTurnoDeseado: dto.codTurnoDeseado,
      },
    });
    if (existing) {
      throw new ConflictException(DUPLICATE_WATCH_MESSAGE);
    }

    const nowIso = new Date().toISOString();
    const watch = this.watchRepository.create({
      id: randomUUID(),
      userId,
      codServicioHosp: dto.codServicioHosp,
      desServicioHosp: entry.service.desServicioHosp || null,
      codActSubAct: dto.codActSubAct,
      desActHosp: entry.activity.desActHosp || null,
      desSubActHosp: entry.activity.desSubActHosp || null,
      codTurnoDeseado: dto.codTurnoDeseado,
      desTurnoDeseado: this.shiftDescription(dto.codTurnoDeseado),
      enabled: true,
      availableSignature: null,
      availabilityJson: null,
      lastCheckedAt: null,
      lastStatus: null,
      lastError: null,
      lastAvailableAt: null,
      lastNotifiedAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    try {
      await this.watchRepository.save(watch);
    } catch (error) {
      if (this.isUniqueViolation(error)) {
        throw new ConflictException(DUPLICATE_WATCH_MESSAGE);
      }
      throw error;
    }

    this.events.emit(userId, { type: 'watch', watchId: watch.id });
    return this.toWatchView(watch);
  }

  async patchWatch(
    userId: string,
    watchId: string,
    enabled: boolean,
  ): Promise<WatchView> {
    const watch = await this.findOwnedWatch(userId, watchId);
    watch.enabled = enabled;
    watch.updatedAt = new Date().toISOString();
    await this.watchRepository.save(watch);
    this.events.emit(userId, { type: 'watch', watchId: watch.id });
    return this.toWatchView(watch);
  }

  async deleteWatch(userId: string, watchId: string): Promise<void> {
    const watch = await this.findOwnedWatch(userId, watchId);
    await this.watchRepository.delete({ id: watch.id, userId });
    this.events.emit(userId, { type: 'watch', watchId: watch.id });
  }

  async checkUser(userId: string, watchId?: string): Promise<CheckResponse> {
    let watches: Watch[];
    if (watchId !== undefined) {
      const watch = await this.findOwnedWatch(userId, watchId);
      if (!watch.enabled) {
        throw new BadRequestException('El monitoreo está deshabilitado.');
      }
      watches = [watch];
    } else {
      watches = await this.watchRepository.find({
        where: { userId, enabled: true },
        order: { createdAt: 'ASC', id: 'ASC' },
      });
    }

    const results: CheckResult[] = [];
    for (const watch of watches) {
      results.push(await this.checkWatchSafe(watch));
    }
    return { checked: results.length, results };
  }

  /**
   * Recorre todos los monitoreos habilitados de todos los usuarios. No toma
   * el bloqueo: lo hace el llamador (scheduler).
   */
  async checkAllEnabled(): Promise<CheckResult[]> {
    const watches = await this.watchRepository.find({
      where: { enabled: true },
      order: { userId: 'ASC', createdAt: 'ASC', id: 'ASC' },
    });
    const results: CheckResult[] = [];
    for (const watch of watches) {
      results.push(await this.checkWatchSafe(watch));
    }
    return results;
  }

  async listSchedules(
    userId: string,
    query: SchedulesQueryDto,
  ): Promise<SchedulesPage> {
    if (query.watchId !== undefined) {
      const owned = await this.watchRepository.findOne({
        where: { id: query.watchId, userId },
      });
      if (!owned) {
        return {
          items: [],
          total: 0,
          page: query.page,
          pageSize: query.pageSize,
        };
      }
    }

    const where =
      query.watchId !== undefined
        ? { userId, watchId: query.watchId }
        : { userId };
    const [records, total] = await this.availabilityRepository.findAndCount({
      where,
      order: { detectedAt: 'DESC', id: 'DESC' },
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    });

    const watchIds = [...new Set(records.map((record) => record.watchId))];
    const watches =
      watchIds.length === 0
        ? []
        : await this.watchRepository.find({
            where: { id: In(watchIds), userId },
          });
    const watchById = new Map(watches.map((watch) => [watch.id, watch]));

    const items: ScheduleRecordView[] = records.map((record) => {
      const watch = watchById.get(record.watchId);
      return {
        id: record.id,
        watchId: record.watchId,
        codCentro: record.codCentro,
        signature: record.signature,
        totalCupos: Number(record.totalCupos),
        slots: this.parseSlots(record.slotsJson),
        detectedAt: record.detectedAt,
        watch: this.toScheduleWatchRef(record.watchId, watch),
      };
    });

    return {
      items,
      total,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  private async findOwnedWatch(
    userId: string,
    watchId: string,
  ): Promise<Watch> {
    const watch = await this.watchRepository.findOne({
      where: { id: watchId, userId },
    });
    if (!watch) {
      throw new NotFoundException('El monitoreo no existe.');
    }
    return watch;
  }

  private async resolveCatalogEntry(
    userId: string,
    codServicioHosp: string,
    codActSubAct: string,
  ): Promise<CatalogEntry> {
    const first = await this.essaludService.getSpecialties(userId, false);
    const found = this.locateEntry(
      first.specialties,
      codServicioHosp,
      codActSubAct,
    );
    if (found) {
      return found;
    }

    const refreshed = await this.essaludService.getSpecialties(userId, true);
    const refreshedFound = this.locateEntry(
      refreshed.specialties,
      codServicioHosp,
      codActSubAct,
    );
    if (refreshedFound) {
      return refreshedFound;
    }
    throw new BadRequestException(CATALOG_NOT_FOUND_MESSAGE);
  }

  private locateEntry(
    specialties: Specialty[],
    codServicioHosp: string,
    codActSubAct: string,
  ): CatalogEntry | null {
    for (const service of specialties) {
      if (service.codServicioHosp !== codServicioHosp) {
        continue;
      }
      const activity = service.activities.find(
        (candidate) => candidate.codActSubAct === codActSubAct,
      );
      if (activity) {
        return { service, activity };
      }
    }
    return null;
  }

  private shiftDescription(code: ShiftCode): string {
    const shift = FIXED_SHIFTS.find(
      (candidate) => candidate.codTurnoDeseado === code,
    );
    return shift?.desTurnoDeseado ?? code;
  }

  private async checkWatchSafe(watch: Watch): Promise<CheckResult> {
    try {
      return await this.checkWatch(watch);
    } catch (error) {
      const message = this.safeError(error);
      const nowIso = new Date().toISOString();
      try {
        await this.watchRepository.update(
          { id: watch.id, userId: watch.userId },
          {
            lastCheckedAt: nowIso,
            lastStatus: 'error',
            lastError: message,
            updatedAt: nowIso,
          },
        );
      } catch {
        // Un fallo al persistir el error no debe romper el resto del ciclo.
      }
      return {
        watchId: watch.id,
        status: 'error',
        hasAvailability: this.hasStoredAvailability(watch),
        newAvailability: false,
        notificationId: null,
        error: message,
      };
    }
  }

  private async checkWatch(watch: Watch): Promise<CheckResult> {
    const nowIso = new Date().toISOString();
    const profile = await this.profileRepository.findOne({
      where: { userId: watch.userId },
    });
    if (
      !profile ||
      !profile.codCentro ||
      !profile.accessTokenEnc ||
      !profile.refreshTokenEnc
    ) {
      await this.watchRepository.update(
        { id: watch.id, userId: watch.userId },
        {
          lastCheckedAt: nowIso,
          lastStatus: 'error',
          lastError: NOT_LINKED_MESSAGE,
          updatedAt: nowIso,
        },
      );
      return {
        watchId: watch.id,
        status: 'error',
        hasAvailability: this.hasStoredAvailability(watch),
        newAvailability: false,
        notificationId: null,
        error: NOT_LINKED_MESSAGE,
      };
    }

    const previousTokenStatus = profile.tokenStatus;
    const previousTokenUpdatedAt = profile.tokenUpdatedAt;

    let raw: Record<string, unknown>;
    try {
      await this.waitForSpacing();
      raw = await this.tokenService.withAccessToken(
        watch.userId,
        (accessToken) => {
          this.lastEsSaludCallAt = Date.now();
          return this.client.programacionDisponible(
            {
              codCentro: profile.codCentro as string,
              codServicioHosp: watch.codServicioHosp,
              codActSubAct: watch.codActSubAct,
              codTurnoDeseado: watch.codTurnoDeseado,
            },
            accessToken,
          );
        },
      );
    } catch (error) {
      const message = this.safeError(error);
      await this.watchRepository.update(
        { id: watch.id, userId: watch.userId },
        {
          lastCheckedAt: nowIso,
          lastStatus: 'error',
          lastError: message,
          updatedAt: nowIso,
        },
      );
      await this.emitProfileIfTokenChanged(
        watch.userId,
        previousTokenStatus,
        previousTokenUpdatedAt,
      );
      return {
        watchId: watch.id,
        status: 'error',
        hasAvailability: this.hasStoredAvailability(watch),
        newAvailability: false,
        notificationId: null,
        error: message,
      };
    }

    await this.emitProfileIfTokenChanged(
      watch.userId,
      previousTokenStatus,
      previousTokenUpdatedAt,
    );

    const normalized = normalizeAvailability(raw, {
      desServicioHosp: watch.desServicioHosp,
      desActHosp: watch.desActHosp,
      desSubActHosp: watch.desSubActHosp,
    });

    if (normalized.totalCupos > 0 && normalized.signature) {
      return this.handleAvailability(watch, profile, normalized, raw);
    }

    const hadAvailability = this.hasStoredAvailability(watch);
    await this.watchRepository.update(
      { id: watch.id, userId: watch.userId },
      {
        availableSignature: null,
        availabilityJson: null,
        lastCheckedAt: nowIso,
        lastStatus: 'ok',
        lastError: null,
        updatedAt: nowIso,
      },
    );
    if (hadAvailability) {
      this.events.emit(watch.userId, {
        type: 'watch',
        watchId: watch.id,
      });
    }
    return {
      watchId: watch.id,
      status: 'ok',
      hasAvailability: false,
      newAvailability: false,
      notificationId: null,
    };
  }

  private async handleAvailability(
    watch: Watch,
    profile: EssaludProfile,
    normalized: NormalizedAvailability,
    raw: Record<string, unknown>,
  ): Promise<CheckResult> {
    const signature = normalized.signature as string;
    const availabilityJson = JSON.stringify({
      totalCupos: normalized.totalCupos,
      slots: normalized.slots,
    });
    const nowIso = new Date().toISOString();

    if (watch.availableSignature === signature) {
      await this.watchRepository.update(
        { id: watch.id, userId: watch.userId },
        {
          availabilityJson,
          lastCheckedAt: nowIso,
          lastStatus: 'ok',
          lastError: null,
          updatedAt: nowIso,
        },
      );
      return {
        watchId: watch.id,
        status: 'ok',
        hasAvailability: true,
        newAvailability: false,
        notificationId: null,
      };
    }

    const user = await this.userRepository.findOne({
      where: { id: watch.userId },
    });
    const availabilityRecordId = randomUUID();
    const title = `Nueva disponibilidad: ${
      watch.desServicioHosp ?? watch.codServicioHosp
    }`;
    const body = this.buildNotificationBody(watch, profile, user, normalized);
    const data = {
      watchId: watch.id,
      availabilityRecordId,
      codCentro: profile.codCentro ?? '',
      signature,
      totalCupos: normalized.totalCupos,
      slots: normalized.slots,
    };

    const created = await this.dataSource.transaction(async (manager) => {
      await manager.getRepository(AvailabilityRecord).insert({
        id: availabilityRecordId,
        userId: watch.userId,
        watchId: watch.id,
        codCentro: profile.codCentro ?? '',
        signature,
        totalCupos: normalized.totalCupos,
        slotsJson: JSON.stringify(normalized.slots),
        rawResponseJson: JSON.stringify(raw ?? null),
        detectedAt: nowIso,
      });

      await manager.getRepository(Watch).update(
        { id: watch.id, userId: watch.userId },
        {
          availableSignature: signature,
          availabilityJson,
          lastAvailableAt: nowIso,
          lastNotifiedAt: nowIso,
          lastCheckedAt: nowIso,
          lastStatus: 'ok',
          lastError: null,
          updatedAt: nowIso,
        },
      );

      return this.notifications.createAppointmentNotification(manager, {
        userId: watch.userId,
        watchId: watch.id,
        availabilityRecordId,
        title,
        body,
        data,
      });
    });

    if (created.shouldSend) {
      try {
        await this.notifications.sendPendingDelivery(created.notificationId);
      } catch {
        // La notificación en app ya existe; Telegram nunca debe romper el check.
      }
    }

    const view = await this.notifications.getNotificationViewById(
      watch.userId,
      created.notificationId,
    );

    this.events.emit(watch.userId, {
      type: 'availability',
      watchId: watch.id,
    });
    this.events.emit(watch.userId, { type: 'watch', watchId: watch.id });
    if (view) {
      this.events.emit(watch.userId, {
        type: 'notification',
        notification: view,
      });
      this.events.emit(watch.userId, {
        type: 'telegram',
        notification: view,
      });
    }

    return {
      watchId: watch.id,
      status: 'ok',
      hasAvailability: true,
      newAvailability: true,
      notificationId: created.notificationId,
    };
  }

  private buildNotificationBody(
    watch: Watch,
    profile: EssaludProfile,
    user: User | null,
    normalized: NormalizedAvailability,
  ): string {
    const nombre = profile.nombreCompleto ?? user?.dni ?? 'Paciente';
    const dni = profile.numeroDocumento ?? user?.dni ?? '';
    const centro = profile.desCentro
      ? `${profile.desCentro} (${profile.codCentro ?? ''})`
      : (profile.codCentro ?? '');
    const lines: string[] = [
      `Paciente: ${nombre}${dni ? ` (DNI ${dni})` : ''}`,
      `Centro: ${centro}`,
      `Especialidad: ${
        watch.desServicioHosp ?? watch.codServicioHosp
      } (${watch.codServicioHosp})`,
      `Actividad: ${watch.desActHosp ?? 'No especificada'}`,
      `Subactividad: ${watch.desSubActHosp ?? 'No especificada'}`,
      `Turno: ${watch.desTurnoDeseado ?? watch.codTurnoDeseado}`,
      `Cupos disponibles: ${normalized.totalCupos}`,
      '',
      'Horarios:',
    ];

    for (const slot of normalized.slots.slice(0, NOTIFICATION_SLOT_LIMIT)) {
      lines.push(this.formatSlot(slot));
    }
    if (normalized.slots.length > NOTIFICATION_SLOT_LIMIT) {
      lines.push(
        `... y ${
          normalized.slots.length - NOTIFICATION_SLOT_LIMIT
        } horario(s) más.`,
      );
    }
    return lines.join('\n');
  }

  private formatSlot(slot: Slot): string {
    const fecha = slot.fechaCitaProg ?? 'Fecha por confirmar';
    const turno =
      slot.turnoIni || slot.turnoFin
        ? ` (${slot.turnoIni ?? '?'}-${slot.turnoFin ?? '?'})`
        : '';
    const hora = slot.hora ? `${slot.hora} ` : '';
    const profesional = slot.apeNomProf ? ` · ${slot.apeNomProf}` : '';
    const consultorio = slot.consultorio
      ? ` · Consultorio ${slot.consultorio}`
      : '';
    return `- ${fecha}${turno} ${hora}· Cupo ${slot.nroCupo}${profesional}${consultorio}`;
  }

  private async waitForSpacing(): Promise<void> {
    const spacing = this.config.get('requestSpacingMs', { infer: true });
    if (spacing <= 0 || this.lastEsSaludCallAt === null) {
      return;
    }
    const elapsed = Date.now() - this.lastEsSaludCallAt;
    const remaining = spacing - elapsed;
    if (remaining > 0) {
      await new Promise<void>((resolve) => setTimeout(resolve, remaining));
    }
  }

  private async emitProfileIfTokenChanged(
    userId: string,
    previousStatus: string,
    previousUpdatedAt: string | null,
  ): Promise<void> {
    const profile = await this.profileRepository.findOne({
      where: { userId },
    });
    if (!profile) {
      return;
    }
    if (
      profile.tokenStatus !== previousStatus ||
      profile.tokenUpdatedAt !== previousUpdatedAt
    ) {
      this.events.emit(userId, { type: 'profile' });
    }
  }

  private hasStoredAvailability(watch: Watch): boolean {
    return (
      watch.availableSignature !== null && watch.availabilityJson !== null
    );
  }

  private safeError(error: unknown): string {
    let raw = '';
    if (error instanceof HttpException) {
      const response = error.getResponse();
      if (typeof response === 'string') {
        raw = response;
      } else if (typeof response === 'object' && response !== null) {
        const message = (response as { message?: unknown }).message;
        if (typeof message === 'string') {
          raw = message;
        } else if (Array.isArray(message)) {
          raw = message.map(String).join(' ');
        }
      }
    } else if (error instanceof Error) {
      raw = error.message;
    }
    const cleaned = raw.replace(/\s+/g, ' ').trim().slice(0, 300);
    return cleaned === '' ? CHECK_ERROR_MESSAGE : cleaned;
  }

  private isUniqueViolation(error: unknown): boolean {
    if (typeof error !== 'object' || error === null) {
      return false;
    }
    const code = (error as { code?: unknown }).code;
    if (code === 'SQLITE_CONSTRAINT_UNIQUE') {
      return true;
    }
    const message = (error as { message?: unknown }).message;
    return (
      typeof message === 'string' &&
      message.toLowerCase().includes('unique constraint failed')
    );
  }

  private parseSlots(slotsJson: string): Slot[] {
    try {
      const parsed: unknown = JSON.parse(slotsJson);
      return Array.isArray(parsed) ? (parsed as Slot[]) : [];
    } catch {
      return [];
    }
  }

  private parseAvailability(
    availabilityJson: string | null,
  ): CurrentAvailability | null {
    if (!availabilityJson) {
      return null;
    }
    try {
      const parsed: unknown = JSON.parse(availabilityJson);
      if (typeof parsed !== 'object' || parsed === null) {
        return null;
      }
      const record = parsed as { totalCupos?: unknown; slots?: unknown };
      if (!Array.isArray(record.slots)) {
        return null;
      }
      return {
        totalCupos: Number(record.totalCupos ?? 0),
        slots: record.slots as Slot[],
      };
    } catch {
      return null;
    }
  }

  private toWatchView(watch: Watch): WatchView {
    return {
      id: watch.id,
      codServicioHosp: watch.codServicioHosp,
      desServicioHosp: watch.desServicioHosp,
      codActSubAct: watch.codActSubAct,
      desActHosp: watch.desActHosp,
      desSubActHosp: watch.desSubActHosp,
      codTurnoDeseado: watch.codTurnoDeseado as ShiftCode,
      desTurnoDeseado:
        watch.desTurnoDeseado ??
        this.shiftDescription(watch.codTurnoDeseado as ShiftCode),
      enabled: Boolean(watch.enabled),
      lastCheckedAt: watch.lastCheckedAt,
      lastStatus: watch.lastStatus,
      lastError: watch.lastError,
      lastAvailableAt: watch.lastAvailableAt,
      lastNotifiedAt: watch.lastNotifiedAt,
      availability: this.parseAvailability(watch.availabilityJson),
      createdAt: watch.createdAt,
      updatedAt: watch.updatedAt,
    };
  }

  private toScheduleWatchRef(
    watchId: string,
    watch: Watch | undefined,
  ): ScheduleWatchRef {
    return {
      id: watchId,
      codServicioHosp: watch?.codServicioHosp ?? '',
      desServicioHosp: watch?.desServicioHosp ?? null,
      codActSubAct: watch?.codActSubAct ?? '',
      desActHosp: watch?.desActHosp ?? null,
      desSubActHosp: watch?.desSubActHosp ?? null,
      codTurnoDeseado: (watch?.codTurnoDeseado ?? '0') as ShiftCode,
      desTurnoDeseado:
        watch?.desTurnoDeseado ??
        this.shiftDescription(
          (watch?.codTurnoDeseado ?? '0') as ShiftCode,
        ),
    };
  }
}
