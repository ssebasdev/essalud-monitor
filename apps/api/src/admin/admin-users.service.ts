import { randomBytes } from 'node:crypto';
import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, IsNull, Repository } from 'typeorm';
import { EssaludProfile, type TokenStatus } from '../entities/essalud-profile.entity';
import { Session } from '../entities/session.entity';
import { User, type UserRole } from '../entities/user.entity';
import { PasswordService } from '../security/password.service';
import { AdminUsersQueryDto } from './dto/admin-users-query.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';

export interface AdminUserSummary {
  id: string;
  dni: string;
  role: UserRole;
  createdAt: string;
  lastLoginAt: string | null;
  essalud: {
    linked: boolean;
    codCentro: string | null;
    desCentro: string | null;
    nombreCompleto: string | null;
    tokenStatus: TokenStatus;
  } | null;
  watchesTotal: number;
  watchesEnabled: number;
  telegramConfigured: boolean;
}

export interface AdminUsersPage {
  items: AdminUserSummary[];
  total: number;
  page: number;
  pageSize: number;
}

export interface ResetPasswordResponse {
  userId: string;
  passwordChangedAt: string;
  temporaryPassword?: string;
}

interface RawAdminUserRow {
  id: string;
  dni: string;
  role: UserRole;
  createdAt: string;
  lastLoginAt: string | null;
  profileUserId: string | null;
  codCentro: string | null;
  desCentro: string | null;
  nombreCompleto: string | null;
  tokenStatus: TokenStatus | null;
  hasTokens: number | null;
  telegramChatId: string | null;
}

const TEMP_PASSWORD_ALPHABET =
  'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';

function generateTemporaryPassword(length = 16): string {
  const bytes = randomBytes(length);
  let result = '';
  for (let i = 0; i < length; i += 1) {
    result += TEMP_PASSWORD_ALPHABET[bytes[i] % TEMP_PASSWORD_ALPHABET.length];
  }
  return result;
}

@Injectable()
export class AdminUsersService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    private readonly passwordService: PasswordService,
  ) {}

  async listUsers(query: AdminUsersQueryDto): Promise<AdminUsersPage> {
    const page = query.page;
    const pageSize = query.pageSize;
    const search = query.search?.trim() ?? '';

    const qb = this.userRepository
      .createQueryBuilder('u')
      .leftJoin(EssaludProfile, 'p', 'p.user_id = u.id');

    if (search !== '') {
      const term = `%${search.toLowerCase()}%`;
      qb.where(
        "(LOWER(u.dni) LIKE :term OR LOWER(COALESCE(p.nombre_completo, '')) LIKE :term)",
        { term },
      );
    }

    const total = await qb.clone().getCount();

    const rows = await qb
      .select([
        'u.id AS id',
        'u.dni AS dni',
        'u.role AS role',
        'u.created_at AS createdAt',
        'u.last_login_at AS lastLoginAt',
        'p.user_id AS profileUserId',
        'p.cod_centro AS codCentro',
        'p.des_centro AS desCentro',
        'p.nombre_completo AS nombreCompleto',
        'p.token_status AS tokenStatus',
        'p.telegram_chat_id AS telegramChatId',
        'CASE WHEN p.user_id IS NOT NULL AND p.cod_centro IS NOT NULL AND p.cod_centro <> \'\' AND p.access_token_enc IS NOT NULL AND p.refresh_token_enc IS NOT NULL THEN 1 ELSE 0 END AS hasTokens',
      ])
      .orderBy('u.created_at', 'DESC')
      .addOrderBy('u.id', 'ASC')
      .limit(pageSize)
      .offset((page - 1) * pageSize)
      .getRawMany<RawAdminUserRow>();

    const watchCounts = await this.loadWatchCounts(rows.map((row) => row.id));

    const items: AdminUserSummary[] = rows.map((row) => {
      const hasProfile = row.profileUserId !== null;
      const counts = watchCounts.get(row.id) ?? { total: 0, enabled: 0 };
      const telegramChatId =
        typeof row.telegramChatId === 'string' ? row.telegramChatId.trim() : '';

      return {
        id: row.id,
        dni: row.dni,
        role: row.role,
        createdAt: row.createdAt,
        lastLoginAt: row.lastLoginAt ?? null,
        essalud: hasProfile
          ? {
              linked: Number(row.hasTokens) === 1,
              codCentro: row.codCentro ?? null,
              desCentro: row.desCentro ?? null,
              nombreCompleto: row.nombreCompleto ?? null,
              tokenStatus: (row.tokenStatus ?? 'unlinked') as TokenStatus,
            }
          : null,
        watchesTotal: counts.total,
        watchesEnabled: counts.enabled,
        telegramConfigured: telegramChatId !== '',
      };
    });

    return { items, total, page, pageSize };
  }

  async resetPassword(
    userId: string,
    dto: ResetPasswordDto,
  ): Promise<ResetPasswordResponse> {
    const hasNewPassword = dto.newPassword !== undefined;
    const wantsTemporary = dto.generateTemporary === true;

    if (hasNewPassword === wantsTemporary) {
      throw new BadRequestException(
        'Debes indicar exactamente una opción: newPassword o generateTemporary.',
      );
    }

    const user = await this.userRepository.findOne({ where: { id: userId } });
    if (!user) {
      throw new NotFoundException('El usuario no existe.');
    }

    const temporaryPassword = wantsTemporary
      ? generateTemporaryPassword()
      : null;
    const password = temporaryPassword ?? (dto.newPassword as string);
    const passwordHash = await this.passwordService.hash(password);
    const passwordChangedAt = new Date().toISOString();

    await this.dataSource.transaction(async (manager) => {
      await manager.getRepository(User).update(
        { id: userId },
        { passwordHash, passwordChangedAt, updatedAt: passwordChangedAt },
      );
      await manager
        .getRepository(Session)
        .update(
          { userId, revokedAt: IsNull() },
          { revokedAt: passwordChangedAt },
        );
    });

    const response: ResetPasswordResponse = {
      userId,
      passwordChangedAt,
    };
    if (temporaryPassword !== null) {
      response.temporaryPassword = temporaryPassword;
    }
    return response;
  }

  private async loadWatchCounts(
    userIds: string[],
  ): Promise<Map<string, { total: number; enabled: number }>> {
    const result = new Map<string, { total: number; enabled: number }>();
    if (userIds.length === 0) {
      return result;
    }
    const placeholders = userIds.map(() => '?').join(', ');
    const rows = (await this.dataSource.query(
      `SELECT user_id AS userId,
              COUNT(*) AS total,
              SUM(CASE WHEN enabled = 1 THEN 1 ELSE 0 END) AS enabled
         FROM watches
        WHERE user_id IN (${placeholders})
        GROUP BY user_id`,
      userIds,
    )) as Array<{ userId: string; total: number | string; enabled: number | string }>;

    for (const row of rows) {
      result.set(row.userId, {
        total: Number(row.total ?? 0),
        enabled: Number(row.enabled ?? 0),
      });
    }
    return result;
  }
}
