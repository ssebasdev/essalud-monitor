import {
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import type { PublicUser } from '../auth/auth.types';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { RolesGuard } from '../common/guards/roles.guard';
import { SessionAuthGuard } from '../common/guards/session-auth.guard';
import { CheckLockService } from './check-lock.service';
import { CheckDto } from './dto/check.dto';
import { CreateWatchDto } from './dto/create-watch.dto';
import { PatchWatchDto } from './dto/patch-watch.dto';
import { SchedulesQueryDto } from './dto/schedules-query.dto';
import { MonitoringService } from './monitoring.service';
import type {
  CheckResponse,
  SchedulesPage,
  WatchView,
} from './monitoring.types';

@Controller('me')
@UseGuards(SessionAuthGuard, RolesGuard)
@Roles('user')
export class MonitoringController {
  constructor(
    private readonly monitoringService: MonitoringService,
    private readonly lock: CheckLockService,
  ) {}

  @Get('watches')
  listWatches(
    @CurrentUser() user: PublicUser,
  ): Promise<{ items: WatchView[] }> {
    return this.monitoringService.listWatches(user.id);
  }

  @Post('watches')
  createWatch(
    @CurrentUser() user: PublicUser,
    @Body() dto: CreateWatchDto,
  ): Promise<WatchView> {
    return this.monitoringService.createWatch(user.id, dto);
  }

  @Patch('watches/:id')
  patchWatch(
    @CurrentUser() user: PublicUser,
    @Param('id') id: string,
    @Body() dto: PatchWatchDto,
  ): Promise<WatchView> {
    return this.monitoringService.patchWatch(user.id, id, dto.enabled);
  }

  @Delete('watches/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async deleteWatch(
    @CurrentUser() user: PublicUser,
    @Param('id') id: string,
  ): Promise<void> {
    await this.monitoringService.deleteWatch(user.id, id);
  }

  @Post('check')
  @HttpCode(HttpStatus.OK)
  async check(
    @CurrentUser() user: PublicUser,
    @Body() dto?: CheckDto,
  ): Promise<CheckResponse> {
    if (!this.lock.tryAcquire()) {
      throw new ConflictException('Ya hay una comprobación en curso.');
    }
    try {
      return await this.monitoringService.checkUser(user.id, dto?.watchId);
    } finally {
      this.lock.release();
    }
  }

  @Get('schedules')
  listSchedules(
    @CurrentUser() user: PublicUser,
    @Query() query: SchedulesQueryDto,
  ): Promise<SchedulesPage> {
    return this.monitoringService.listSchedules(user.id, query);
  }
}
