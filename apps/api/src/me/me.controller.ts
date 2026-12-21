import {
  Body,
  Controller,
  Get,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import type { PublicUser } from '../auth/auth.types';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { RolesGuard } from '../common/guards/roles.guard';
import { SessionAuthGuard } from '../common/guards/session-auth.guard';
import { EssaludService } from '../essalud/essalud.service';
import type {
  ProfileView,
  SpecialtiesResponse,
} from '../essalud/essalud.types';
import { SpecialtiesQueryDto } from './dto/specialties-query.dto';
import { UpdateEssaludDto } from './dto/update-essalud.dto';

@Controller('me')
@UseGuards(SessionAuthGuard, RolesGuard)
@Roles('user')
export class MeController {
  constructor(private readonly essaludService: EssaludService) {}

  @Get('profile')
  getProfile(@CurrentUser() user: PublicUser): Promise<ProfileView> {
    return this.essaludService.getProfile(user.id);
  }

  @Put('essalud')
  updateEssalud(
    @CurrentUser() user: PublicUser,
    @Body() dto: UpdateEssaludDto,
  ): Promise<ProfileView> {
    return this.essaludService.updateEssalud(user.id, dto.essaludLogin);
  }

  @Get('specialties')
  getSpecialties(
    @CurrentUser() user: PublicUser,
    @Query() query: SpecialtiesQueryDto,
  ): Promise<SpecialtiesResponse> {
    return this.essaludService.getSpecialties(user.id, query.refresh === true);
  }
}
