import type { Request } from 'express';
import type { UserRole } from '../entities/user.entity';

export interface PublicUser {
  id: string;
  dni: string;
  role: UserRole;
  lastLoginAt: string | null;
  passwordChangedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AuthenticatedRequest extends Request {
  user?: PublicUser;
  sessionId?: string;
}
