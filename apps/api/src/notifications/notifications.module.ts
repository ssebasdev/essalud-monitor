import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { RolesGuard } from '../common/guards/roles.guard';
import { SessionAuthGuard } from '../common/guards/session-auth.guard';
import { EssaludProfile } from '../entities/essalud-profile.entity';
import { Notification } from '../entities/notification.entity';
import { TelegramDelivery } from '../entities/telegram-delivery.entity';
import { EssaludModule } from '../essalud/essalud.module';
import {
  NotificationsController,
  TelegramController,
} from './notifications.controller';
import { NotificationsService } from './notifications.service';
import { TelegramClient } from './telegram.client';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Notification,
      TelegramDelivery,
      EssaludProfile,
    ]),
    EssaludModule,
  ],
  controllers: [NotificationsController, TelegramController],
  providers: [
    NotificationsService,
    TelegramClient,
    SessionAuthGuard,
    RolesGuard,
  ],
  exports: [NotificationsService, TelegramClient],
})
export class NotificationsModule {}
