import * as path from 'node:path';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AdminModule } from './admin/admin.module';
import { AuthModule } from './auth/auth.module';
import { findRepoRoot, validateEnv } from './config/app-config';
import { DatabaseModule } from './database/database.module';
import { EssaludModule } from './essalud/essalud.module';
import { EventsModule } from './events/events.module';
import { HealthController } from './health/health.controller';
import { MaintenanceModule } from './maintenance/maintenance.module';
import { MeModule } from './me/me.module';
import { MonitoringModule } from './monitoring/monitoring.module';
import { NotificationsModule } from './notifications/notifications.module';
import { SecurityModule } from './security/security.module';
import { SessionsModule } from './sessions/sessions.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: false,
      envFilePath: [path.join(findRepoRoot(), '.env'), '.env'],
      // Se evalúa al inicializar cada aplicación para respetar el entorno vigente.
      load: [() => validateEnv(process.env)],
    }),
    DatabaseModule,
    SecurityModule,
    SessionsModule,
    EventsModule,
    AuthModule,
    EssaludModule,
    MeModule,
    NotificationsModule,
    MonitoringModule,
    MaintenanceModule,
    AdminModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
