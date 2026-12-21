import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { EssaludProfile } from '../entities/essalud-profile.entity';
import { User } from '../entities/user.entity';
import { normalizeEssaludLogin } from '../essalud/essalud-login.normalizer';
import { PasswordService } from '../security/password.service';
import { TokenEncryptionService } from '../security/token-encryption.service';
import { SessionsService } from '../sessions/sessions.service';
import type { PublicUser } from './auth.types';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { toPublicUser } from './public-user.mapper';

interface RegistrationResult {
  user: User;
  token: string;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly passwordService: PasswordService,
    private readonly tokenEncryption: TokenEncryptionService,
    private readonly sessionsService: SessionsService,
  ) {}

  async register(dto: RegisterDto): Promise<{ user: PublicUser; token: string }> {
    const login = normalizeEssaludLogin(dto.essaludLogin, dto.dni);

    const now = new Date();
    const nowIso = now.toISOString();
    const expiresAtMs = now.getTime() + login.expiresIn * 1000;
    if (!Number.isFinite(expiresAtMs) || expiresAtMs > 8.64e15) {
      throw new BadRequestException('essaludLogin.expiresIn está fuera de rango.');
    }
    const tokenExpiresAt = new Date(expiresAtMs).toISOString();

    const userRepository = this.dataSource.getRepository(User);
    const existing = await userRepository.findOne({ where: { dni: dto.dni } });
    if (existing) {
      throw new ConflictException('Ya existe un usuario registrado con ese DNI.');
    }

    const passwordHash = await this.passwordService.hash(dto.password);
    const accessTokenEnc = this.tokenEncryption.encrypt(login.accessToken);
    const refreshTokenEnc = this.tokenEncryption.encrypt(login.refreshToken);

    try {
      const result = await this.dataSource.transaction<RegistrationResult>(
        async (manager) => {
          const users = manager.getRepository(User);
          const profiles = manager.getRepository(EssaludProfile);

          const user = users.create({
            id: randomUUID(),
            dni: dto.dni,
            passwordHash,
            role: 'user',
            lastLoginAt: null,
            passwordChangedAt: null,
            createdAt: nowIso,
            updatedAt: nowIso,
          });
          await users.save(user);

          const profile = profiles.create({
            userId: user.id,
            codCentro: login.codCentro,
            desCentro: login.desCentro ?? null,
            nombreCompleto: login.nombreCompleto ?? null,
            refreshTokenEnc,
            accessTokenEnc,
            tokenExpiresAt,
            tipoDocumento: login.tipoDocumento,
            numeroDocumento: login.numeroDocumento,
            tokenStatus: 'valid',
            tokenError: null,
            tokenUpdatedAt: nowIso,
            specialtiesJson: null,
            specialtiesFetchedAt: null,
            specialtiesError: null,
            telegramChatId: null,
            createdAt: nowIso,
            updatedAt: nowIso,
          });
          await profiles.save(profile);

          const { token } = await this.sessionsService.createSession(
            user.id,
            manager,
          );
          return { user, token };
        },
      );

      return { user: toPublicUser(result.user), token: result.token };
    } catch (error) {
      if (this.isDniUniqueViolation(error)) {
        throw new ConflictException(
          'Ya existe un usuario registrado con ese DNI.',
        );
      }
      throw error;
    }
  }

  async login(dto: LoginDto): Promise<{ user: PublicUser; token: string }> {
    const userRepository = this.dataSource.getRepository(User);
    const user = await userRepository.findOne({ where: { dni: dto.dni } });

    if (!user) {
      throw new UnauthorizedException('Credenciales inválidas.');
    }
    const validPassword = await this.passwordService.verify(
      user.passwordHash,
      dto.password,
    );
    if (!validPassword) {
      throw new UnauthorizedException('Credenciales inválidas.');
    }

    const nowIso = new Date().toISOString();
    user.lastLoginAt = nowIso;
    user.updatedAt = nowIso;
    await userRepository.save(user);

    const { token } = await this.sessionsService.createSession(user.id);
    return { user: toPublicUser(user), token };
  }

  async logout(sessionId: string): Promise<void> {
    await this.sessionsService.revokeSession(sessionId);
  }

  private isDniUniqueViolation(error: unknown): boolean {
    if (typeof error !== 'object' || error === null) {
      return false;
    }
    const candidate = error as {
      code?: string;
      message?: string;
      driverError?: { code?: string; message?: string };
    };
    const code = candidate.driverError?.code ?? candidate.code;
    const message = candidate.driverError?.message ?? candidate.message ?? '';
    return (
      code === 'SQLITE_CONSTRAINT_UNIQUE' &&
      /users\.dni/i.test(message)
    );
  }
}
