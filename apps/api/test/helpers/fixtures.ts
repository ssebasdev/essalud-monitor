import type { Response } from 'supertest';

export interface RegisterPayload {
  dni: string;
  password: string;
  essaludLogin: {
    codCentro: string;
    desCentro?: string;
    nombreCompleto?: string;
    tipoDocumento: string;
    numeroDocumento: string;
    accessToken: string;
    refreshToken: string;
    expiresIn: number;
  };
}

export const DEFAULT_DNI = '00000010';
export const DEFAULT_PASSWORD = 'ContraseñaSegura123!';
export const DEFAULT_ACCESS_TOKEN = 'access-token-en-claro-123456';
export const DEFAULT_REFRESH_TOKEN = 'refresh-token-en-claro-789012';

export function validRegisterPayload(
  overrides: Partial<RegisterPayload> = {},
): RegisterPayload {
  const dni = overrides.dni ?? DEFAULT_DNI;
  const base: RegisterPayload = {
    dni,
    password: overrides.password ?? DEFAULT_PASSWORD,
    essaludLogin: {
      codCentro: '409',
      desCentro: 'CAP III Metropolitano',
      nombreCompleto: 'PERSONA DE PRUEBA',
      tipoDocumento: '1',
      numeroDocumento: dni,
      accessToken: DEFAULT_ACCESS_TOKEN,
      refreshToken: DEFAULT_REFRESH_TOKEN,
      expiresIn: 86400,
      ...(overrides.essaludLogin ?? {}),
    },
  };
  return base;
}

export function getSetCookieHeaders(response: Response): string[] {
  const raw = response.headers['set-cookie'] as unknown;
  if (!raw) {
    return [];
  }
  return Array.isArray(raw) ? raw.map(String) : [String(raw)];
}

export function extractSessionCookie(response: Response): string {
  const headers = getSetCookieHeaders(response);
  const sessionHeader = headers.find((header) =>
    header.startsWith('essalud_session='),
  );
  if (!sessionHeader) {
    throw new Error('La respuesta no incluyó la cookie de sesión.');
  }
  const value = sessionHeader.split(';')[0];
  if (!value || value === 'essalud_session=') {
    throw new Error('La cookie de sesión está vacía.');
  }
  return value;
}

export function extractSessionToken(response: Response): string {
  return extractSessionCookie(response).replace(/^essalud_session=/, '');
}

export async function sha256Hex(value: string): Promise<string> {
  const { createHash } = await import('node:crypto');
  return createHash('sha256').update(value, 'utf8').digest('hex');
}
