import type { User } from '../entities/user.entity';
import type { PublicUser } from './auth.types';

export function toPublicUser(user: User): PublicUser {
  return {
    id: user.id,
    dni: user.dni,
    role: user.role,
    lastLoginAt: user.lastLoginAt,
    passwordChangedAt: user.passwordChangedAt,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}
