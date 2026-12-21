import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { EssaludProfile } from '../entities/essalud-profile.entity';
import { User } from '../entities/user.entity';
import { EssaludClient } from './essalud-client';
import { EssaludTokenService } from './essalud-token.service';
import { EssaludService } from './essalud.service';

@Module({
  imports: [TypeOrmModule.forFeature([EssaludProfile, User])],
  providers: [EssaludClient, EssaludTokenService, EssaludService],
  exports: [EssaludService, EssaludClient, EssaludTokenService],
})
export class EssaludModule {}
