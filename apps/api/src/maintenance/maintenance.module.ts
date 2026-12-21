import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AvailabilityRecord } from '../entities/availability-record.entity';
import { Notification } from '../entities/notification.entity';
import { Session } from '../entities/session.entity';
import { MaintenanceService } from './maintenance.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([Session, Notification, AvailabilityRecord]),
  ],
  providers: [MaintenanceService],
  exports: [MaintenanceService],
})
export class MaintenanceModule {}
