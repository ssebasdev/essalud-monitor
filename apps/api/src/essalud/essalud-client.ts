import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AppConfig } from '../config/app-config';

export type EssaludErrorCode =
  | 'network'
  | 'timeout'
  | 'http'
  | 'auth'
  | 'api'
  | 'invalid_response';

/**
 * Error seguro del cliente EsSalud. Nunca contiene tokens, cabeceras
 * Authorization ni cuerpos sensibles; solo un mensaje apto para el cliente.
 */
export class EssaludApiError extends Error {
  readonly code: EssaludErrorCode;
  readonly status: number | null;
  readonly authFailure: boolean;

  constructor(
    message: string,
    options: {
      code: EssaludErrorCode;
      status?: number | null;
      authFailure?: boolean;
    },
  ) {
    super(message);
    this.name = 'EssaludApiError';
    this.code = options.code;
    this.status = options.status ?? null;
    this.authFailure = options.authFailure ?? false;
  }
}

export interface RetokenResult {
  accessToken: string;
  /** `null` si EsSalud no devolvió un refresh token; se conserva el anterior. */
  refreshToken: string | null;
  expiresIn: number;
}

export interface ProgramacionDisponibleInput {
  codCentro: string;
  codServicioHosp: string;
  codActSubAct: string;
  codTurnoDeseado: string;
}

interface RequestOptions {
  bearer?: string;
  authFailureStatuses?: number[];
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

function readNonEmptyString(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

function parsePositiveInteger(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isSafeInteger(value) && value > 0 ? value : null;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!/^\d+$/.test(trimmed)) {
      return null;
    }
    const parsed = Number.parseInt(trimmed, 10);
    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
  }
  return null;
}

function safeText(value: unknown, fallback: string): string {
  if (typeof value !== 'string') {
    return fallback;
  }
  const cleaned = value.replace(/\s+/g, ' ').trim().slice(0, 300);
  return cleaned === '' ? fallback : cleaned;
}

@Injectable()
export class EssaludClient {
  constructor(private readonly config: ConfigService<AppConfig, true>) {}

  /**
   * Renueva los tokens. Nunca envía Authorization.
   */
  async retoken(refreshToken: string): Promise<RetokenResult> {
    const payload = await this.post(
      '/retoken',
      { refresh_token: refreshToken },
      { authFailureStatuses: [400, 401, 403] },
    );

    const record = asRecord(payload);
    if (!record) {
      throw new EssaludApiError(
        'EsSalud devolvió una respuesta no válida al renovar la sesión.',
        { code: 'invalid_response' },
      );
    }

    const accessToken = readNonEmptyString(record.access_token);
    if (!accessToken) {
      throw new EssaludApiError(
        'EsSalud no devolvió un access token válido al renovar la sesión.',
        { code: 'invalid_response' },
      );
    }

    const expiresIn = parsePositiveInteger(record.expires_in);
    if (!expiresIn) {
      throw new EssaludApiError(
        'EsSalud no devolvió un expires_in válido al renovar la sesión.',
        { code: 'invalid_response' },
      );
    }

    return {
      accessToken,
      refreshToken: readNonEmptyString(record.refresh_token),
      expiresIn,
    };
  }

  /**
   * Consulta el catálogo de servicios/actividades de un centro.
   */
  async parametroSolicitud(
    codCentro: string,
    accessToken: string,
  ): Promise<Record<string, unknown>> {
    const payload = await this.post(
      '/parametroSolicitud',
      { codCentro },
      { bearer: accessToken, authFailureStatuses: [401] },
    );
    const record = asRecord(payload);
    if (!record) {
      throw new EssaludApiError(
        'EsSalud devolvió una respuesta no válida al consultar las especialidades.',
        { code: 'invalid_response' },
      );
    }
    this.assertApiSuccess(record, 'No se pudo consultar el catálogo de EsSalud.');
    return record;
  }

  /**
   * Preparado para la Fase 4. No se usa todavía en esta fase.
   */
  async programacionDisponible(
    input: ProgramacionDisponibleInput,
    accessToken: string,
  ): Promise<Record<string, unknown>> {
    const payload = await this.post(
      '/programacionDisponible',
      {
        codCentro: input.codCentro,
        codServicioHosp: input.codServicioHosp,
        codActSubAct: input.codActSubAct,
        codTurnoDeseado: input.codTurnoDeseado,
      },
      { bearer: accessToken, authFailureStatuses: [401] },
    );
    const record = asRecord(payload);
    if (!record) {
      throw new EssaludApiError(
        'EsSalud devolvió una respuesta no válida al consultar la disponibilidad.',
        { code: 'invalid_response' },
      );
    }
    this.assertApiSuccess(
      record,
      'No se pudo consultar la disponibilidad en EsSalud.',
    );
    return record;
  }

  private assertApiSuccess(
    record: Record<string, unknown>,
    fallback: string,
  ): void {
    const codError = record.codError;
    if (
      codError !== undefined &&
      codError !== null &&
      codError !== 0 &&
      codError !== '0'
    ) {
      throw new EssaludApiError(safeText(record.desError, fallback), {
        code: 'api',
      });
    }
  }

  private buildHeaders(options: RequestOptions): Record<string, string> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'x-app-platform': this.config.get('essaludAppPlatform', { infer: true }),
      'x-device-id': this.config.get('essaludDeviceId', { infer: true }),
    };

    const origin = this.config.get('essaludOrigin', { infer: true });
    if (origin !== '') {
      headers.Origin = origin;
    }
    const referer = this.config.get('essaludReferer', { infer: true });
    if (referer !== '') {
      headers.Referer = referer;
    }
    if (options.bearer) {
      headers.Authorization = `Bearer ${options.bearer}`;
    }
    return headers;
  }

  private async post(
    pathname: string,
    body: Record<string, unknown>,
    options: RequestOptions = {},
  ): Promise<unknown> {
    const baseUrl = this.config.get('essaludBaseUrl', { infer: true });
    const url = `${baseUrl.replace(/\/+$/, '')}${pathname}`;
    const timeoutMs = this.config.get('requestTimeoutMs', { infer: true });

    let response: Response;
    try {
      response = await fetch(url, {
        method: 'POST',
        headers: this.buildHeaders(options),
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      const name =
        typeof error === 'object' && error !== null && 'name' in error
          ? String((error as { name?: unknown }).name)
          : '';
      if (name === 'TimeoutError' || name === 'AbortError') {
        throw new EssaludApiError(
          'EsSalud no respondió a tiempo. Inténtalo nuevamente en unos minutos.',
          { code: 'timeout' },
        );
      }
      throw new EssaludApiError(
        'No se pudo conectar con EsSalud. Verifica tu conexión e inténtalo nuevamente.',
        { code: 'network' },
      );
    }

    if (!response.ok) {
      const status = response.status;
      if (options.authFailureStatuses?.includes(status)) {
        throw new EssaludApiError(
          'EsSalud rechazó las credenciales de la cuenta.',
          { code: 'auth', status, authFailure: true },
        );
      }
      throw new EssaludApiError(
        `EsSalud respondió con un error (HTTP ${status}). Inténtalo nuevamente.`,
        { code: 'http', status },
      );
    }

    let text = '';
    try {
      text = await response.text();
    } catch {
      text = '';
    }
    if (text.trim() === '') {
      return {};
    }

    try {
      return JSON.parse(text) as unknown;
    } catch {
      throw new EssaludApiError(
        'EsSalud devolvió una respuesta no válida. Inténtalo nuevamente.',
        { code: 'invalid_response' },
      );
    }
  }
}
