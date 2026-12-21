import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { RolesGuard } from '../common/guards/roles.guard';
import { SessionAuthGuard } from '../common/guards/session-auth.guard';
import { AvailabilityRecord } from '../entities/availability-record.entity';
import { EssaludProfile } from '../entities/essalud-profile.entity';
import { User } from '../entities/user.entity';
import { Watch } from '../entities/watch.entity';
import { EssaludModule } from '../essalud/essalud.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { CheckLockService } from './check-lock.service';
import { MonitoringController } from './monitoring.controller';
import { MonitoringService } from './monitoring.service';
import { SchedulerService } from './scheduler.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Watch,
      AvailabilityRecord,
      EssaludProfile,
      User,
    ]),
    EssaludModule,
    NotificationsModule,
  ],
  controllers: [MonitoringController],
  providers: [
    MonitoringService,
    CheckLockService,
    SchedulerService,
    SessionAuthGuard,
    RolesGuard,
  ],
  exports: [MonitoringService, CheckLockService, SchedulerService],
})
export class MonitoringModule {}
