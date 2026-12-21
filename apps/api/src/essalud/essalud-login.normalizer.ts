import { BadRequestException } from '@nestjs/common';

/**
 * Resultado normalizado del login de EsSalud. Solo contiene la lista blanca
 * que el backend persiste; cualquier dato extra/PII del JSON completo se
 * descarta antes de llegar a la base de datos.
 */
export interface NormalizedEssaludLogin {
  codCentro: string;
  desCentro: string | null;
  nombreCompleto: string | null;
  tipoDocumento: string;
  numeroDocumento: string;
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

const REDUCED_KEYS = new Set([
  'codCentro',
  'desCentro',
  'nombreCompleto',
  'tipoDocumento',
  'numeroDocumento',
  'accessToken',
  'refreshToken',
  'expiresIn',
]);

function fail(message: string): never {
  throw new BadRequestException(message);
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

function readOptionalString(
  value: unknown,
  field: string,
): string | null {
  if (value === undefined || value === null) {
    return null;
  }
  if (typeof value !== 'string') {
    fail(`${field} debe ser un texto.`);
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

function assertDocumentMatches(numeroDocumento: string, expectedDni: string): void {
  if (numeroDocumento !== expectedDni) {
    fail('El número de documento de EsSalud debe coincidir con el DNI del usuario.');
  }
}

function normalizeReduced(
  input: Record<string, unknown>,
  expectedDni: string,
): NormalizedEssaludLogin {
  const unknownKeys = Object.keys(input).filter((key) => !REDUCED_KEYS.has(key));
  if (unknownKeys.length > 0) {
    fail(`essaludLogin contiene campos no permitidos: ${unknownKeys.join(', ')}.`);
  }

  const codCentro = readNonEmptyString(input.codCentro);
  if (!codCentro) {
    fail('essaludLogin.codCentro no puede estar vacío.');
  }

  const tipoDocumento = readNonEmptyString(input.tipoDocumento);
  if (!tipoDocumento) {
    fail('essaludLogin.tipoDocumento no puede estar vacío.');
  }

  const numeroDocumento = readNonEmptyString(input.numeroDocumento);
  if (!numeroDocumento) {
    fail('essaludLogin.numeroDocumento no puede estar vacío.');
  }

  const accessToken = readNonEmptyString(input.accessToken);
  if (!accessToken) {
    fail('essaludLogin.accessToken no puede estar vacío.');
  }

  const refreshToken = readNonEmptyString(input.refreshToken);
  if (!refreshToken) {
    fail('essaludLogin.refreshToken no puede estar vacío.');
  }

  const expiresIn = parsePositiveInteger(input.expiresIn);
  if (!expiresIn) {
    fail('essaludLogin.expiresIn debe ser un entero positivo.');
  }

  assertDocumentMatches(numeroDocumento, expectedDni);

  return {
    codCentro,
    desCentro: readOptionalString(input.desCentro, 'essaludLogin.desCentro'),
    nombreCompleto: readOptionalString(
      input.nombreCompleto,
      'essaludLogin.nombreCompleto',
    ),
    tipoDocumento,
    numeroDocumento,
    accessToken,
    refreshToken,
    expiresIn,
  };
}

function normalizeFull(
  input: Record<string, unknown>,
  expectedDni: string,
): NormalizedEssaludLogin {
  const data = asRecord(input.data);
  if (!data) {
    fail('El JSON de login de EsSalud no contiene el objeto data.');
  }

  if (data.successLogin !== true) {
    fail('El inicio de sesión de EsSalud no fue exitoso.');
  }

  const codResult = input.codResult ?? data.codResult;
  if (
    codResult !== undefined &&
    codResult !== null &&
    codResult !== 1 &&
    codResult !== '1'
  ) {
    fail('EsSalud devolvió un resultado no exitoso para el inicio de sesión.');
  }

  const paciente = asRecord(data.paciente);
  const credenciales = asRecord(data.credenciales);
  if (!paciente || !credenciales) {
    fail('El JSON de login de EsSalud no contiene los datos del paciente o sus credenciales.');
  }

  const codCentro = readNonEmptyString(paciente.codCentro);
  if (!codCentro) {
    fail('El JSON de login de EsSalud no incluye el código de centro.');
  }

  const tipoDocumentoPaciente = readNonEmptyString(paciente.tipoDocumento);
  const tipoDocumentoCredenciales = readNonEmptyString(
    credenciales.tipo_documento,
  );
  if (
    tipoDocumentoPaciente &&
    tipoDocumentoCredenciales &&
    tipoDocumentoPaciente !== tipoDocumentoCredenciales
  ) {
    fail('El tipo de documento del paciente y de las credenciales no coincide.');
  }
  const tipoDocumento = tipoDocumentoPaciente ?? tipoDocumentoCredenciales;
  if (!tipoDocumento) {
    fail('El JSON de login de EsSalud no incluye el tipo de documento.');
  }

  const numeroDocumentoPaciente = readNonEmptyString(
    paciente.numeroDocumento,
  );
  const numeroDocumentoCredenciales = readNonEmptyString(
    credenciales.numero_documento,
  );
  if (
    numeroDocumentoPaciente &&
    numeroDocumentoCredenciales &&
    numeroDocumentoPaciente !== numeroDocumentoCredenciales
  ) {
    fail('El número de documento del paciente y de las credenciales no coincide.');
  }
  const numeroDocumento =
    numeroDocumentoPaciente ?? numeroDocumentoCredenciales;
  if (!numeroDocumento) {
    fail('El JSON de login de EsSalud no incluye el número de documento.');
  }

  const accessToken = readNonEmptyString(credenciales.access_token);
  if (!accessToken) {
    fail('Las credenciales de EsSalud no incluyen un access token válido.');
  }

  const refreshToken = readNonEmptyString(credenciales.refresh_token);
  if (!refreshToken) {
    fail('Las credenciales de EsSalud no incluyen un refresh token válido.');
  }

  const expiresIn = parsePositiveInteger(credenciales.expires_in);
  if (!expiresIn) {
    fail('Las credenciales de EsSalud no incluyen un expires_in entero positivo.');
  }

  assertDocumentMatches(numeroDocumento, expectedDni);

  return {
    codCentro,
    desCentro: readOptionalString(paciente.desCentro, 'paciente.desCentro'),
    nombreCompleto: readOptionalString(
      paciente.nombreCompleto,
      'paciente.nombreCompleto',
    ),
    tipoDocumento,
    numeroDocumento,
    accessToken,
    refreshToken,
    expiresIn,
  };
}

/**
 * Acepta el DTO reducido canónico o el JSON completo de login de EsSalud y
 * devuelve solo la lista blanca normalizada. Lanza BadRequestException con un
 * mensaje legible en español ante cualquier dato inválido.
 */
export function normalizeEssaludLogin(
  input: unknown,
  expectedDni: string,
): NormalizedEssaludLogin {
  const record = asRecord(input);
  if (!record) {
    fail('essaludLogin debe ser un objeto.');
  }

  if ('data' in record) {
    return normalizeFull(record, expectedDni);
  }
  return normalizeReduced(record, expectedDni);
}
