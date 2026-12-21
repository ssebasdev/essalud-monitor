import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { AppConfig } from '../config/app-config';
import { AvailabilityRecord } from '../entities/availability-record.entity';
import { Notification } from '../entities/notification.entity';
import { Session } from '../entities/session.entity';

export interface CleanupResult {
  deletedSessions: number;
  deletedNotifications: number;
  deletedAvailabilityRecords: number;
}

const DAY_MS = 86_400_000;
const CLEANUP_INTERVAL_MS = DAY_MS;

@Injectable()
export class MaintenanceService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(MaintenanceService.name);
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly config: ConfigService<AppConfig, true>,
    @InjectRepository(Session)
    private readonly sessionRepository: Repository<Session>,
    @InjectRepository(Notification)
    private readonly notificationRepository: Repository<Notification>,
    @InjectRepository(AvailabilityRecord)
    private readonly availabilityRepository: Repository<AvailabilityRecord>,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    try {
      await this.runCleanup();
    } catch {
      // runCleanup ya captura sus errores; nunca debe tumbar el arranque.
    }
    this.timer = setInterval(() => {
      void this.runCleanup().catch(() => {
        this.logger.warn('La limpieza programada de datos falló.');
      });
    }, CLEANUP_INTERVAL_MS);
    this.timer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  /**
   * Limpia sesiones vencidas/revocadas y, si retentionDays > 0, historial
   * (notificaciones y disponibilidades) más antiguo que N días. Nunca lanza
   * errores hacia el llamador y solo registra conteos, nunca datos sensibles.
   */
  async runCleanup(now: Date = new Date()): Promise<CleanupResult> {
    const result: CleanupResult = {
      deletedSessions: 0,
      deletedNotifications: 0,
      deletedAvailabilityRecords: 0,
    };
    const nowIso = now.toISOString();

    try {
      const sessionResult = await this.sessionRepository
        .createQueryBuilder()
        .delete()
        .from(Session)
        .where('expires_at <= :nowIso OR revoked_at IS NOT NULL', { nowIso })
        .execute();
      result.deletedSessions = sessionResult.affected ?? 0;
    } catch (error) {
      this.logCleanupFailure('sesiones', error);
    }

    const retentionDays = this.config.get('retentionDays', { infer: true });
    if (retentionDays > 0) {
      const thresholdIso = new Date(
        now.getTime() - retentionDays * DAY_MS,
      ).toISOString();

      try {
        const notificationResult = await this.notificationRepository
          .createQueryBuilder()
          .delete()
          .from(Notification)
          .where('created_at < :thresholdIso', { thresholdIso })
          .execute();
        result.deletedNotifications = notificationResult.affected ?? 0;
      } catch (error) {
        this.logCleanupFailure('notificaciones', error);
      }

      try {
        const availabilityResult = await this.availabilityRepository
          .createQueryBuilder()
          .delete()
          .from(AvailabilityRecord)
          .where('detected_at < :thresholdIso', { thresholdIso })
          .execute();
        result.deletedAvailabilityRecords = availabilityResult.affected ?? 0;
      } catch (error) {
        this.logCleanupFailure('disponibilidades', error);
      }
    }

    if (
      result.deletedSessions > 0 ||
      result.deletedNotifications > 0 ||
      result.deletedAvailabilityRecords > 0
    ) {
      this.logger.log(
        `Limpieza completada: ${result.deletedSessions} sesión(es), ${result.deletedNotifications} notificación(es) y ${result.deletedAvailabilityRecords} registro(s) de disponibilidad eliminados.`,
      );
    }

    return result;
  }

  private logCleanupFailure(table: string, error: unknown): void {
    const name = error instanceof Error ? error.name : 'Error';
    this.logger.warn(
      `No se pudo limpiar ${table} durante el mantenimiento (${name}).`,
    );
  }
}
