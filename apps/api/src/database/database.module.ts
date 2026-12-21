import { mkdirSync } from 'node:fs';
import * as path from 'node:path';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import type { AppConfig } from '../config/app-config';
import { AvailabilityRecord } from '../entities/availability-record.entity';
import { EssaludProfile } from '../entities/essalud-profile.entity';
import { Notification } from '../entities/notification.entity';
import { Session } from '../entities/session.entity';
import { TelegramDelivery } from '../entities/telegram-delivery.entity';
import { User } from '../entities/user.entity';
import { Watch } from '../entities/watch.entity';
import { InitialSchema1766188800000 } from './migrations/1766188800000-InitialSchema';

@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService<AppConfig, true>) => {
        const databasePath = config.get('databasePath', { infer: true });
        mkdirSync(path.dirname(databasePath), { recursive: true });

        return {
          type: 'better-sqlite3' as const,
          database: databasePath,
          entities: [
            User,
            Session,
            EssaludProfile,
            Watch,
            AvailabilityRecord,
            Notification,
            TelegramDelivery,
          ],
          migrations: [InitialSchema1766188800000],
          migrationsRun: true,
          synchronize: false,
          logging: false,
          prepareDatabase: (db: {
            pragma: (statement: string) => unknown;
          }) => {
            db.pragma('journal_mode = WAL');
            db.pragma('foreign_keys = ON');
            db.pragma('busy_timeout = 5000');
          },
        };
      },
    }),
  ],
})
export class DatabaseModule {}
