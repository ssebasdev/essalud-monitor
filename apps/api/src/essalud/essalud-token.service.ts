import {
  BadGatewayException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { EssaludProfile } from '../entities/essalud-profile.entity';
import { TokenEncryptionService } from '../security/token-encryption.service';
import { EssaludApiError, EssaludClient } from './essalud-client';

const EXPIRY_MARGIN_MS = 60_000;
const EXPIRED_MESSAGE =
  'Tu sesión de EsSalud expiró. Vuelve a vincular tu cuenta.';
const RENEW_FAILED_MESSAGE =
  'No se pudo renovar la sesión con EsSalud. Inténtalo nuevamente.';

/**
 * Gestiona los tokens EsSalud cifrados de un usuario: renovación proactiva
 * (≤ 60 s para vencer) y reactiva (un único reintento ante 401), con
 * deduplicación de renovaciones concurrentes por usuario.
 */
@Injectable()
export class EssaludTokenService {
  private readonly renewals = new Map<string, Promise<string>>();

  constructor(
    @InjectRepository(EssaludProfile)
    private readonly profileRepository: Repository<EssaludProfile>,
    private readonly encryption: TokenEncryptionService,
    private readonly client: EssaludClient,
  ) {}

  /**
   * Ejecuta una operación con un access token válido. Si la operación falla
   * por autenticación, renueva una sola vez y reintenta.
   */
  async withAccessToken<T>(
    userId: string,
    operation: (accessToken: string) => Promise<T>,
  ): Promise<T> {
    const profile = await this.profileRepository.findOne({
      where: { userId },
    });
    if (
      !profile ||
      !profile.codCentro ||
      !profile.accessTokenEnc ||
      !profile.refreshTokenEnc
    ) {
      throw new ConflictException(
        'No tienes una cuenta de EsSalud vinculada. Vincula tu cuenta para continuar.',
      );
    }

    let accessToken = this.decryptToken(profile.accessTokenEnc);
    if (this.needsRenewal(profile.tokenExpiresAt)) {
      accessToken = await this.renew(userId);
    }

    try {
      return await operation(accessToken);
    } catch (error) {
      if (!this.isAuthFailure(error)) {
        throw error;
      }

      accessToken = await this.renew(userId);
      try {
        return await operation(accessToken);
      } catch (retryError) {
        if (this.isAuthFailure(retryError)) {
          await this.markStatus(userId, 'expired', EXPIRED_MESSAGE);
          throw new BadGatewayException(EXPIRED_MESSAGE);
        }
        throw retryError;
      }
    }
  }

  private isAuthFailure(error: unknown): boolean {
    return error instanceof EssaludApiError && error.authFailure;
  }

  private needsRenewal(expiresAt: string | null): boolean {
    if (!expiresAt) {
      return true;
    }
    const parsed = Date.parse(expiresAt);
    if (!Number.isFinite(parsed)) {
      return true;
    }
    return parsed - Date.now() <= EXPIRY_MARGIN_MS;
  }

  private decryptToken(payload: string): string {
    return this.encryption.decrypt(payload);
  }

  private renew(userId: string): Promise<string> {
    const inFlight = this.renewals.get(userId);
    if (inFlight) {
      return inFlight;
    }
    const promise = this.performRenew(userId).finally(() => {
      this.renewals.delete(userId);
    });
    this.renewals.set(userId, promise);
    return promise;
  }

  private async performRenew(userId: string): Promise<string> {
    const profile = await this.profileRepository.findOne({
      where: { userId },
    });
    if (!profile || !profile.refreshTokenEnc) {
      await this.markStatus(userId, 'expired', EXPIRED_MESSAGE);
      throw new BadGatewayException(EXPIRED_MESSAGE);
    }

    let refreshToken: string;
    try {
      refreshToken = this.decryptToken(profile.refreshTokenEnc);
    } catch {
      await this.markStatus(userId, 'expired', EXPIRED_MESSAGE);
      throw new BadGatewayException(EXPIRED_MESSAGE);
    }

    try {
      const result = await this.client.retoken(refreshToken);
      const now = new Date();
      const expiresAt = new Date(
        now.getTime() + result.expiresIn * 1000,
      ).toISOString();
      const nextRefreshToken = result.refreshToken ?? refreshToken;

      await this.profileRepository.update(
        { userId },
        {
          accessTokenEnc: this.encryption.encrypt(result.accessToken),
          refreshTokenEnc: this.encryption.encrypt(nextRefreshToken),
          tokenExpiresAt: expiresAt,
          tokenUpdatedAt: now.toISOString(),
          tokenStatus: 'valid',
          tokenError: null,
        },
      );

      return result.accessToken;
    } catch (error) {
      if (error instanceof EssaludApiError && error.authFailure) {
        await this.markStatus(userId, 'expired', EXPIRED_MESSAGE);
        throw new BadGatewayException(EXPIRED_MESSAGE);
      }

      const message =
        error instanceof EssaludApiError ? error.message : RENEW_FAILED_MESSAGE;
      await this.markStatus(userId, 'error', message);
      throw new BadGatewayException(message);
    }
  }

  private async markStatus(
    userId: string,
    tokenStatus: 'expired' | 'error',
    tokenError: string,
  ): Promise<void> {
    await this.profileRepository.update(
      { userId },
      { tokenStatus, tokenError },
    );
  }
}
