import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { AuthenticatedRequest, PublicUser } from '../../auth/auth.types';

export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): PublicUser | undefined => {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    return request.user;
  },
);
