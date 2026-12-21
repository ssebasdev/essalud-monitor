import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { RolesGuard } from '../common/guards/roles.guard';
import { SessionAuthGuard } from '../common/guards/session-auth.guard';
import { EssaludProfile } from '../entities/essalud-profile.entity';
import { Session } from '../entities/session.entity';
import { User } from '../entities/user.entity';
import { AdminSeedService } from './admin-seed.service';
import { AdminUsersController } from './admin-users.controller';
import { AdminUsersService } from './admin-users.service';

@Module({
  imports: [TypeOrmModule.forFeature([User, EssaludProfile, Session])],
  controllers: [AdminUsersController],
  providers: [
    AdminSeedService,
    AdminUsersService,
    SessionAuthGuard,
    RolesGuard,
  ],
})
export class AdminModule {}
