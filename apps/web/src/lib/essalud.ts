import type { EssaludLoginInput } from '@/types/api';

/**
 * Error de validación del JSON de EsSalud. El mensaje siempre está en español
 * y es seguro de mostrar al usuario.
 */
export class EssaludLoginError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'EssaludLoginError';
  }
}

export function isEssaludLoginError(error: unknown): error is EssaludLoginError {
  return error instanceof EssaludLoginError;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function cleanString(value: unknown): string | undefined {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value);
  }
  return undefined;
}

function pickString(...values: unknown[]): string | undefined {
  for (const value of values) {
    const cleaned = cleanString(value);
    if (cleaned !== undefined) {
      return cleaned;
    }
  }
  return undefined;
}

function positiveInteger(value: unknown): number | undefined {
  if (typeof value === 'number') {
    return Number.isSafeInteger(value) && value > 0 ? value : undefined;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!/^\d+$/.test(trimmed)) {
      return undefined;
    }
    const parsed = Number(trimmed);
    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : undefined;
  }
  return undefined;
}

function requireString(value: string | undefined, message: string): string {
  if (value === undefined) {
    throw new EssaludLoginError(message);
  }
  return value;
}

/**
 * Verifica que todas las apariciones de un mismo dato coincidan entre sí.
 * Se ignoran las ausentes.
 */
function assertConsistent(label: string, values: ReadonlyArray<string | undefined>): void {
  const present = values.filter((value): value is string => value !== undefined);
  if (present.length < 2) {
    return;
  }
  const first = present[0];
  if (present.some((value) => value !== first)) {
    throw new EssaludLoginError(
      `El ${label} no coincide entre los datos de EsSalud (paciente y credenciales). Revisa el JSON pegado.`,
    );
  }
}

function isSuccessCode(value: unknown): boolean {
  if (value === undefined || value === null || value === '') {
    return true;
  }
  return value === 1 || value === '1' || value === true;
}

function assertSuccessCode(value: unknown): void {
  if (!isSuccessCode(value)) {
    throw new EssaludLoginError(
      'EsSalud devolvió un código de resultado no exitoso (codResult). Vuelve a iniciar sesión en EsSalud y pega el JSON actualizado.',
    );
  }
}

function resolveExpiresIn(value: unknown): number {
  const expiresIn = positiveInteger(value);
  if (expiresIn === undefined) {
    throw new EssaludLoginError(
      'El campo expiresIn (o expires_in) debe ser un número entero positivo en segundos.',
    );
  }
  return expiresIn;
}

function buildResult(fields: {
  codCentro: string | undefined;
  desCentro?: string | undefined;
  nombreCompleto?: string | undefined;
  tipoDocumento: string | undefined;
  numeroDocumento: string | undefined;
  accessToken: string | undefined;
  refreshToken: string | undefined;
  expiresIn: unknown;
}): EssaludLoginInput {
  const codCentro = requireString(
    fields.codCentro,
    'El JSON no incluye el centro de atención (codCentro). Pega el JSON de inicio de sesión de EsSalud.',
  );
  const tipoDocumento = requireString(
    fields.tipoDocumento,
    'El JSON no incluye el tipo de documento (tipoDocumento / tipo_documento).',
  );
  const numeroDocumento = requireString(
    fields.numeroDocumento,
    'El JSON no incluye el número de documento (numeroDocumento / numero_documento).',
  );
  const accessToken = requireString(
    fields.accessToken,
    'El JSON no incluye un access token válido (access_token).',
  );
  const refreshToken = requireString(
    fields.refreshToken,
    'El JSON no incluye un refresh token válido (refresh_token).',
  );
  const expiresIn = resolveExpiresIn(fields.expiresIn);

  const result: EssaludLoginInput = {
    codCentro,
    tipoDocumento,
    numeroDocumento,
    accessToken,
    refreshToken,
    expiresIn,
  };

  if (fields.desCentro !== undefined) {
    result.desCentro = fields.desCentro;
  }
  if (fields.nombreCompleto !== undefined) {
    result.nombreCompleto = fields.nombreCompleto;
  }

  return result;
}

function normalizeFullLogin(root: Record<string, unknown>, data: Record<string, unknown>): EssaludLoginInput {
  if (data.successLogin !== true) {
    throw new EssaludLoginError(
      'El JSON no corresponde a un inicio de sesión exitoso de EsSalud (successLogin debe ser true).',
    );
  }

  assertSuccessCode(root.codResult ?? data.codResult);

  const paciente = isRecord(data.paciente) ? data.paciente : {};
  const credenciales = isRecord(data.credenciales) ? data.credenciales : {};

  if (!isRecord(data.paciente) && !isRecord(data.credenciales)) {
    throw new EssaludLoginError(
      'El JSON de EsSalud no contiene los datos del paciente ni las credenciales de la sesión.',
    );
  }

  const tipoDocumento = pickString(
    paciente.tipoDocumento,
    paciente.tipo_documento,
    credenciales.tipo_documento,
    credenciales.tipoDocumento,
  );
  const numeroDocumento = pickString(
    paciente.numeroDocumento,
    paciente.numero_documento,
    credenciales.numero_documento,
    credenciales.numeroDocumento,
  );

  assertConsistent('tipo de documento', [
    pickString(paciente.tipoDocumento),
    pickString(paciente.tipo_documento),
    pickString(credenciales.tipo_documento),
    pickString(credenciales.tipoDocumento),
  ]);
  assertConsistent('número de documento', [
    pickString(paciente.numeroDocumento),
    pickString(paciente.numero_documento),
    pickString(credenciales.numero_documento),
    pickString(credenciales.numeroDocumento),
  ]);

  return buildResult({
    codCentro: pickString(
      paciente.codCentro,
      paciente.cod_centro,
      credenciales.codCentro,
      credenciales.cod_centro,
    ),
    desCentro: pickString(paciente.desCentro, paciente.des_centro, credenciales.desCentro),
    nombreCompleto: pickString(
      paciente.nombreCompleto,
      paciente.nombre_completo,
      paciente.nombre,
      credenciales.nombreCompleto,
    ),
    tipoDocumento,
    numeroDocumento,
    accessToken: pickString(credenciales.access_token, credenciales.accessToken),
    refreshToken: pickString(credenciales.refresh_token, credenciales.refreshToken),
    expiresIn: credenciales.expires_in ?? credenciales.expiresIn ?? root.expires_in,
  });
}

function normalizeReducedLogin(root: Record<string, unknown>): EssaludLoginInput {
  if ('successLogin' in root && root.successLogin !== true) {
    throw new EssaludLoginError(
      'El JSON no corresponde a un inicio de sesión exitoso de EsSalud (successLogin debe ser true).',
    );
  }
  assertSuccessCode(root.codResult);

  assertConsistent('tipo de documento', [
    pickString(root.tipoDocumento),
    pickString(root.tipo_documento),
  ]);
  assertConsistent('número de documento', [
    pickString(root.numeroDocumento),
    pickString(root.numero_documento),
  ]);

  return buildResult({
    codCentro: pickString(root.codCentro, root.cod_centro),
    desCentro: pickString(root.desCentro, root.des_centro),
    nombreCompleto: pickString(root.nombreCompleto, root.nombre_completo, root.nombre),
    tipoDocumento: pickString(root.tipoDocumento, root.tipo_documento),
    numeroDocumento: pickString(root.numeroDocumento, root.numero_documento),
    accessToken: pickString(root.accessToken, root.access_token),
    refreshToken: pickString(root.refreshToken, root.refresh_token),
    expiresIn: root.expiresIn ?? root.expires_in,
  });
}

/**
 * Normaliza el JSON completo de login de EsSalud (o un DTO reducido ya armado)
 * a la lista blanca `EssaludLoginInput`.
 *
 * Nunca copia campos fuera de la lista blanca (email, teléfono, fechas, etc.).
 * Lanza `EssaludLoginError` con un mensaje claro en español si el JSON no es
 * válido.
 */
export function normalizeEssaludLogin(raw: unknown): EssaludLoginInput {
  if (!isRecord(raw)) {
    throw new EssaludLoginError('El JSON de EsSalud no es un objeto válido.');
  }

  const data = isRecord(raw.data) ? raw.data : null;
  if (data !== null && ('successLogin' in data || isRecord(data.paciente) || isRecord(data.credenciales))) {
    return normalizeFullLogin(raw, data);
  }
  return normalizeReducedLogin(raw);
}

/** Intenta interpretar texto como JSON y normalizarlo. */
export function normalizeEssaludLoginFromText(text: string): EssaludLoginInput {
  const trimmed = text.trim();
  if (trimmed.length === 0) {
    throw new EssaludLoginError('Pega el JSON de inicio de sesión de EsSalud antes de validar.');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed) as unknown;
  } catch {
    throw new EssaludLoginError('El texto pegado no es un JSON válido. Revisa que esté completo y sin comillas extra.');
  }
  return normalizeEssaludLogin(parsed);
}
