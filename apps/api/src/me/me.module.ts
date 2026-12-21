import { Module } from '@nestjs/common';
import { RolesGuard } from '../common/guards/roles.guard';
import { SessionAuthGuard } from '../common/guards/session-auth.guard';
import { EssaludModule } from '../essalud/essalud.module';
import { MeController } from './me.controller';

@Module({
  imports: [EssaludModule],
  controllers: [MeController],
  providers: [SessionAuthGuard, RolesGuard],
})
export class MeModule {}
