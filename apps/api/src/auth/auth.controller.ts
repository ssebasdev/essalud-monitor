import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { CookieOptions, Response } from 'express';
import type { AppConfig } from '../config/app-config';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { SessionAuthGuard } from '../common/guards/session-auth.guard';
import { SESSION_COOKIE_NAME } from '../sessions/sessions.service';
import type { AuthenticatedRequest, PublicUser } from './auth.types';
import { AuthService } from './auth.service';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly config: ConfigService<AppConfig, true>,
  ) {}

  @Post('register')
  async register(
    @Body() dto: RegisterDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<PublicUser> {
    const { user, token } = await this.authService.register(dto);
    response.cookie(SESSION_COOKIE_NAME, token, this.cookieOptions());
    return user;
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(
    @Body() dto: LoginDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<PublicUser> {
    const { user, token } = await this.authService.login(dto);
    response.cookie(SESSION_COOKIE_NAME, token, this.cookieOptions());
    return user;
  }

  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(SessionAuthGuard)
  async logout(
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    if (request.sessionId) {
      await this.authService.logout(request.sessionId);
    }
    response.clearCookie(SESSION_COOKIE_NAME, this.cookieBaseOptions());
  }

  @Get('me')
  @UseGuards(SessionAuthGuard)
  me(@CurrentUser() user: PublicUser): PublicUser {
    return user;
  }

  private cookieBaseOptions(): CookieOptions {
    return {
      httpOnly: true,
      sameSite: 'lax',
      secure: this.config.get('cookieSecure', { infer: true }),
      path: '/',
    };
  }

  private cookieOptions(): CookieOptions {
    const ttlHours = this.config.get('sessionTtlHours', { infer: true });
    return {
      ...this.cookieBaseOptions(),
      maxAge: ttlHours * 60 * 60 * 1000,
    };
  }
}
