import type { MessageEvent } from '@nestjs/common';
import {
  Controller,
  Get,
  Res,
  Sse,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { Observable } from 'rxjs';
import type { PublicUser } from '../auth/auth.types';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { RolesGuard } from '../common/guards/roles.guard';
import { SessionAuthGuard } from '../common/guards/session-auth.guard';
import { EventsService } from './events.service';

@Controller('events')
@UseGuards(SessionAuthGuard, RolesGuard)
@Roles('user')
export class EventsController {
  constructor(private readonly eventsService: EventsService) {}

  @Sse()
  getEvents(
    @CurrentUser() user: PublicUser,
    @Res({ passthrough: true }) res: Response,
  ): Observable<MessageEvent> {
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('X-Accel-Buffering', 'no');
    return this.eventsService.subscribe(user.id);
  }
}
