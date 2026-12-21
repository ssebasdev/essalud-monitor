import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { AuthenticatedRequest } from '../../auth/auth.types';
import { toPublicUser } from '../../auth/public-user.mapper';
import {
  SESSION_COOKIE_NAME,
  SessionsService,
} from '../../sessions/sessions.service';

@Injectable()
export class SessionAuthGuard implements CanActivate {
  constructor(private readonly sessionsService: SessionsService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = request.cookies?.[SESSION_COOKIE_NAME] as unknown;

    if (typeof token !== 'string' || token.length === 0) {
      throw new UnauthorizedException('No autenticado.');
    }

    const session = await this.sessionsService.findActiveByToken(token);
    if (!session || !session.user) {
      throw new UnauthorizedException('Sesión inválida o expirada.');
    }

    request.user = toPublicUser(session.user);
    request.sessionId = session.id;
    return true;
  }
}
