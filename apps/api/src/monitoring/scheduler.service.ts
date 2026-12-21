import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AppConfig } from '../config/app-config';
import { CheckLockService } from './check-lock.service';
import { MonitoringService } from './monitoring.service';

export interface ScheduledCycleResult {
  ran: boolean;
  skipped: boolean;
  checked: number;
}

@Injectable()
export class SchedulerService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(SchedulerService.name);
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly config: ConfigService<AppConfig, true>,
    private readonly monitoringService: MonitoringService,
    private readonly lock: CheckLockService,
  ) {}

  onApplicationBootstrap(): void {
    if (!this.config.get('schedulerEnabled', { infer: true })) {
      return;
    }
    const intervalMinutes = this.config.get('checkIntervalMinutes', {
      infer: true,
    });
    const intervalMs = intervalMinutes * 60_000;
    this.timer = setInterval(() => {
      void this.runScheduledCycle().catch(() => {
        this.logger.warn('El ciclo programado de comprobaciones falló.');
      });
    }, intervalMs);
    this.timer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  /**
   * Ejecuta un ciclo de comprobaciones para todos los monitoreos habilitados.
   * Si el bloqueo global está ocupado, se omite sin lanzar.
   */
  async runScheduledCycle(): Promise<ScheduledCycleResult> {
    if (!this.lock.tryAcquire()) {
      return { ran: false, skipped: true, checked: 0 };
    }
    try {
      const results = await this.monitoringService.checkAllEnabled();
      this.logger.log(
        `Ciclo programado completado: ${results.length} monitoreo(s) revisado(s).`,
      );
      return { ran: true, skipped: false, checked: results.length };
    } catch {
      this.logger.warn('El ciclo programado de comprobaciones falló.');
      return { ran: false, skipped: false, checked: 0 };
    } finally {
      this.lock.release();
    }
  }
}
