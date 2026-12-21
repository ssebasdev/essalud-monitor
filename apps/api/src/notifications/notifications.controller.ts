import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import type { PublicUser } from '../auth/auth.types';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { RolesGuard } from '../common/guards/roles.guard';
import { SessionAuthGuard } from '../common/guards/session-auth.guard';
import type { ProfileView } from '../essalud/essalud.types';
import { NotificationsQueryDto } from './dto/notifications-query.dto';
import { UpdateTelegramDto } from './dto/update-telegram.dto';
import { NotificationsService } from './notifications.service';
import type {
  NotificationView,
  NotificationsPage,
  TelegramTestResponse,
} from './notifications.types';

@Controller('me/notifications')
@UseGuards(SessionAuthGuard, RolesGuard)
@Roles('user')
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  @Get()
  listNotifications(
    @CurrentUser() user: PublicUser,
    @Query() query: NotificationsQueryDto,
  ): Promise<NotificationsPage> {
    return this.notificationsService.listNotifications(user.id, {
      page: query.page,
      pageSize: query.pageSize,
      unreadOnly: query.unreadOnly,
    });
  }

  @Get('unread-count')
  async unreadCount(
    @CurrentUser() user: PublicUser,
  ): Promise<{ unreadCount: number }> {
    return {
      unreadCount: await this.notificationsService.getUnreadCount(user.id),
    };
  }

  @Post('read-all')
  @HttpCode(HttpStatus.OK)
  readAll(
    @CurrentUser() user: PublicUser,
  ): Promise<{ updated: number; unreadCount: number }> {
    return this.notificationsService.markAllRead(user.id);
  }

  @Post(':id/read')
  @HttpCode(HttpStatus.OK)
  markRead(
    @CurrentUser() user: PublicUser,
    @Param('id') id: string,
  ): Promise<NotificationView> {
    return this.notificationsService.markRead(user.id, id);
  }

  @Post(':id/telegram/retry')
  @HttpCode(HttpStatus.OK)
  retryTelegram(
    @CurrentUser() user: PublicUser,
    @Param('id') id: string,
  ): Promise<NotificationView> {
    return this.notificationsService.retryTelegram(user.id, id);
  }
}

@Controller('me/telegram')
@UseGuards(SessionAuthGuard, RolesGuard)
@Roles('user')
export class TelegramController {
  constructor(private readonly notificationsService: NotificationsService) {}

  @Put()
  updateTelegram(
    @CurrentUser() user: PublicUser,
    @Body() dto: UpdateTelegramDto,
  ): Promise<ProfileView> {
    return this.notificationsService.updateTelegramChat(user.id, dto.chatId);
  }

  @Post('test')
  @HttpCode(HttpStatus.OK)
  testTelegram(
    @CurrentUser() user: PublicUser,
  ): Promise<TelegramTestResponse> {
    return this.notificationsService.testTelegram(user.id);
  }
}
