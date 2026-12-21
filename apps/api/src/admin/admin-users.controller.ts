import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Roles } from '../common/decorators/roles.decorator';
import { RolesGuard } from '../common/guards/roles.guard';
import { SessionAuthGuard } from '../common/guards/session-auth.guard';
import {
  AdminUsersPage,
  AdminUsersService,
  ResetPasswordResponse,
} from './admin-users.service';
import { AdminUsersQueryDto } from './dto/admin-users-query.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';

@Controller('admin/users')
@UseGuards(SessionAuthGuard, RolesGuard)
@Roles('admin')
export class AdminUsersController {
  constructor(private readonly adminUsersService: AdminUsersService) {}

  @Get()
  listUsers(@Query() query: AdminUsersQueryDto): Promise<AdminUsersPage> {
    return this.adminUsersService.listUsers(query);
  }

  @Post(':id/reset-password')
  @HttpCode(HttpStatus.OK)
  resetPassword(
    @Param('id') id: string,
    @Body() dto: ResetPasswordDto,
  ): Promise<ResetPasswordResponse> {
    return this.adminUsersService.resetPassword(id, dto);
  }
}
