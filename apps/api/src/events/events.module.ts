import { Global, Module } from '@nestjs/common';
import { RolesGuard } from '../common/guards/roles.guard';
import { SessionAuthGuard } from '../common/guards/session-auth.guard';
import { EventsController } from './events.controller';
import { EventsService } from './events.service';

@Global()
@Module({
  controllers: [EventsController],
  providers: [EventsService, SessionAuthGuard, RolesGuard],
  exports: [EventsService],
})
export class EventsModule {}
