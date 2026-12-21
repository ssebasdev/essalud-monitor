import {
  BadGatewayException,
  ConflictException,
  HttpException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import type { AppConfig } from '../config/app-config';
import { EssaludProfile } from '../entities/essalud-profile.entity';
import { User } from '../entities/user.entity';
import { EventsService } from '../events/events.service';
import { TokenEncryptionService } from '../security/token-encryption.service';
import { EssaludApiError, EssaludClient } from './essalud-client';
import { normalizeEssaludLogin } from './essalud-login.normalizer';
import { EssaludTokenService } from './essalud-token.service';
import type {
  ProfileView,
  Specialty,
  SpecialtiesResponse,
} from './essalud.types';
import { normalizeSpecialties } from './specialties.normalizer';

const NOT_LINKED_MESSAGE =
  'No tienes una cuenta de EsSalud vinculada. Vincula tu cuenta para continuar.';
const SPECIALTIES_ERROR_MESSAGE =
  'No se pudieron obtener las especialidades desde EsSalud. Inténtalo nuevamente.';

@Injectable()
export class EssaludService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly config: ConfigService<AppConfig, true>,
    @InjectRepository(EssaludProfile)
    private readonly profileRepository: Repository<EssaludProfile>,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    private readonly encryption: TokenEncryptionService,
    private readonly tokenService: EssaludTokenService,
    private readonly client: EssaludClient,
    private readonly events: EventsService,
  ) {}

  async getProfile(userId: string): Promise<ProfileView> {
    const profile = await this.profileRepository.findOne({
      where: { userId },
    });
    return this.toProfileView(profile);
  }

  async updateEssalud(
    userId: string,
    essaludLogin: unknown,
  ): Promise<ProfileView> {
    const user = await this.userRepository.findOne({ where: { id: userId } });
    if (!user) {
      throw new NotFoundException('El usuario no existe.');
    }

    const login = normalizeEssaludLogin(essaludLogin, user.dni);
    const now = new Date();
    const nowIso = now.toISOString();
    const expiresAt = new Date(
      now.getTime() + login.expiresIn * 1000,
    ).toISOString();

    const saved = await this.dataSource.transaction(async (manager) => {
      const profiles = manager.getRepository(EssaludProfile);
      let profile = await profiles.findOne({ where: { userId } });
      const previousCodCentro = profile?.codCentro ?? null;

      if (!profile) {
        profile = profiles.create({
          userId,
          codCentro: null,
          desCentro: null,
          nombreCompleto: null,
          refreshTokenEnc: null,
          accessTokenEnc: null,
          tokenExpiresAt: null,
          tipoDocumento: null,
          numeroDocumento: null,
          tokenStatus: 'unlinked',
          tokenError: null,
          tokenUpdatedAt: null,
          specialtiesJson: null,
          specialtiesFetchedAt: null,
          specialtiesError: null,
          telegramChatId: null,
        });
      }

      const centerChanged =
        previousCodCentro !== null && previousCodCentro !== login.codCentro;

      profile.codCentro = login.codCentro;
      profile.desCentro = login.desCentro ?? profile.desCentro;
      profile.nombreCompleto = login.nombreCompleto ?? profile.nombreCompleto;
      profile.tipoDocumento = login.tipoDocumento;
      profile.numeroDocumento = login.numeroDocumento;
      profile.accessTokenEnc = this.encryption.encrypt(login.accessToken);
      profile.refreshTokenEnc = this.encryption.encrypt(login.refreshToken);
      profile.tokenExpiresAt = expiresAt;
      profile.tokenUpdatedAt = nowIso;
      profile.tokenStatus = 'valid';
      profile.tokenError = null;
      profile.updatedAt = nowIso;

      if (centerChanged) {
        profile.specialtiesJson = null;
        profile.specialtiesFetchedAt = null;
        profile.specialtiesError = null;
        await manager.query('DELETE FROM watches WHERE user_id = ?', [userId]);
      }

      await profiles.save(profile);
      return profile;
    });

    this.events.emit(userId, { type: 'profile' });
    return this.toProfileView(saved);
  }

  async updateTelegramChatId(
    userId: string,
    telegramChatId: string | null,
  ): Promise<ProfileView> {
    const nowIso = new Date().toISOString();
    let profile = await this.profileRepository.findOne({ where: { userId } });
    if (!profile) {
      profile = this.profileRepository.create({
        userId,
        codCentro: null,
        desCentro: null,
        nombreCompleto: null,
        refreshTokenEnc: null,
        accessTokenEnc: null,
        tokenExpiresAt: null,
        tipoDocumento: null,
        numeroDocumento: null,
        tokenStatus: 'unlinked',
        tokenError: null,
        tokenUpdatedAt: null,
        specialtiesJson: null,
        specialtiesFetchedAt: null,
        specialtiesError: null,
        telegramChatId,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    } else {
      profile.telegramChatId = telegramChatId;
      profile.updatedAt = nowIso;
    }
    await this.profileRepository.save(profile);
    this.events.emit(userId, { type: 'profile' });
    return this.toProfileView(profile);
  }

  async getSpecialties(
    userId: string,
    refresh: boolean,
  ): Promise<SpecialtiesResponse> {
    const profile = await this.profileRepository.findOne({
      where: { userId },
    });
    if (
      !profile ||
      !profile.codCentro ||
      !profile.accessTokenEnc ||
      !profile.refreshTokenEnc
    ) {
      throw new ConflictException(NOT_LINKED_MESSAGE);
    }

    if (!refresh && profile.specialtiesJson) {
      const cached = this.parseCachedSpecialties(profile.specialtiesJson);
      if (cached) {
        return {
          codCentro: profile.codCentro,
          fetchedAt: profile.specialtiesFetchedAt ?? new Date().toISOString(),
          fromCache: true,
          specialties: cached,
        };
      }
    }

    const codCentro = profile.codCentro;
    try {
      const raw = await this.tokenService.withAccessToken(
        userId,
        (accessToken) => this.client.parametroSolicitud(codCentro, accessToken),
      );
      const specialties = normalizeSpecialties(raw);
      const fetchedAt = new Date().toISOString();
      await this.profileRepository.update(
        { userId },
        {
          specialtiesJson: JSON.stringify(specialties),
          specialtiesFetchedAt: fetchedAt,
          specialtiesError: null,
        },
      );
      return {
        codCentro,
        fetchedAt,
        fromCache: false,
        specialties,
      };
    } catch (error) {
      const message = this.safeErrorMessage(error);
      await this.profileRepository.update(
        { userId },
        { specialtiesError: message },
      );

      if (error instanceof HttpException) {
        throw error;
      }
      throw new BadGatewayException(SPECIALTIES_ERROR_MESSAGE);
    }
  }

  private parseCachedSpecialties(value: string): Specialty[] | null {
    try {
      const parsed: unknown = JSON.parse(value);
      return Array.isArray(parsed) ? (parsed as Specialty[]) : null;
    } catch {
      return null;
    }
  }

  private safeErrorMessage(error: unknown): string {
    if (error instanceof EssaludApiError) {
      return error.message.slice(0, 300);
    }
    if (error instanceof HttpException) {
      const response = error.getResponse();
      if (typeof response === 'string') {
        return response.slice(0, 300);
      }
      if (
        typeof response === 'object' &&
        response !== null &&
        'message' in response
      ) {
        const message = (response as { message?: unknown }).message;
        if (typeof message === 'string') {
          return message.slice(0, 300);
        }
      }
    }
    return SPECIALTIES_ERROR_MESSAGE;
  }

  private toProfileView(profile: EssaludProfile | null): ProfileView {
    const hasTokens =
      profile !== null &&
      profile.accessTokenEnc !== null &&
      profile.refreshTokenEnc !== null;
    const globalTelegram = this.config.get('telegramChatId', { infer: true });

    return {
      linked:
        profile !== null &&
        profile.codCentro !== null &&
        profile.codCentro !== '' &&
        hasTokens,
      codCentro: profile?.codCentro ?? null,
      desCentro: profile?.desCentro ?? null,
      nombreCompleto: profile?.nombreCompleto ?? null,
      tipoDocumento: profile?.tipoDocumento ?? null,
      numeroDocumento: profile?.numeroDocumento ?? null,
      tokenStatus: profile?.tokenStatus ?? 'unlinked',
      tokenError: profile?.tokenError ?? null,
      tokenExpiresAt: profile?.tokenExpiresAt ?? null,
      tokenUpdatedAt: profile?.tokenUpdatedAt ?? null,
      specialtiesFetchedAt: profile?.specialtiesFetchedAt ?? null,
      specialtiesError: profile?.specialtiesError ?? null,
      specialtiesCached: profile?.specialtiesJson !== null && profile?.specialtiesJson !== undefined,
      telegramChatId: profile?.telegramChatId ?? null,
      telegramGlobalFallback: globalTelegram !== '',
      updatedAt: profile?.updatedAt ?? null,
    };
  }
}
