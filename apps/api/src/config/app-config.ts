import { existsSync } from 'node:fs';
import * as path from 'node:path';

export interface AppConfig {
  repoRoot: string;
  dataDir: string;
  port: number;
  host: string;
  cookieSecure: boolean;
  webDistPath: string;
  databasePath: string;
  retentionDays: number;
  checkIntervalMinutes: number;
  requestSpacingMs: number;
  requestTimeoutMs: number;
  essaludBaseUrl: string;
  essaludAppPlatform: string;
  essaludDeviceId: string;
  essaludOrigin: string;
  essaludReferer: string;
  schedulerEnabled: boolean;
  telegramBotToken: string;
  telegramChatId: string;
  telegramApiBaseUrl: string;
  sessionTtlHours: number;
  tokenEncryptionKey: string;
  adminDni: string;
  adminPassword: string;
}

/**
 * Localiza la raíz del monorepo subiendo desde este archivo hasta encontrar
 * pnpm-workspace.yaml. Así la configuración no depende del cwd de ejecución.
 */
export function findRepoRoot(startDir: string = __dirname): string {
  let current = path.resolve(startDir);
  for (let i = 0; i < 10; i += 1) {
    if (existsSync(path.join(current, 'pnpm-workspace.yaml'))) {
      return current;
    }
    const parent = path.dirname(current);
    if (parent === current) {
      break;
    }
    current = parent;
  }
  return process.cwd();
}

function readString(raw: Record<string, unknown>, key: string, fallback = ''): string {
  const value = raw[key];
  if (value === undefined || value === null) {
    return fallback;
  }
  return String(value).trim();
}

function parseInteger(
  raw: Record<string, unknown>,
  key: string,
  fallback: number,
  options: { min?: number; max?: number } = {},
): number {
  const value = readString(raw, key);
  if (value === '') {
    return fallback;
  }
  if (!/^-?\d+$/.test(value)) {
    throw new Error(`Configuración inválida: ${key} debe ser un número entero.`);
  }
  const parsed = Number.parseInt(value, 10);
  if (!Number.isSafeInteger(parsed)) {
    throw new Error(`Configuración inválida: ${key} está fuera de rango.`);
  }
  if (options.min !== undefined && parsed < options.min) {
    throw new Error(`Configuración inválida: ${key} debe ser mayor o igual a ${options.min}.`);
  }
  if (options.max !== undefined && parsed > options.max) {
    throw new Error(`Configuración inválida: ${key} debe ser menor o igual a ${options.max}.`);
  }
  return parsed;
}

function parseBoolean(raw: Record<string, unknown>, key: string, fallback: boolean): boolean {
  const value = readString(raw, key).toLowerCase();
  if (value === '') {
    return fallback;
  }
  if (['true', '1', 'yes'].includes(value)) {
    return true;
  }
  if (['false', '0', 'no'].includes(value)) {
    return false;
  }
  throw new Error(`Configuración inválida: ${key} debe ser true o false.`);
}

function resolveDatabasePath(repoRoot: string, configured: string): string {
  const value = configured === '' ? 'data/essalud.db' : configured;
  return path.isAbsolute(value) ? path.normalize(value) : path.resolve(repoRoot, value);
}

function resolveWebDistPath(repoRoot: string, configured: string): string {
  const value = configured === '' ? 'apps/web/dist' : configured;
  return path.isAbsolute(value) ? path.normalize(value) : path.resolve(repoRoot, value);
}

/**
 * Valida y normaliza las variables de entorno al iniciar la aplicación.
 * Los secretos opcionales (Telegram, admin, clave de cifrado) pueden quedar vacíos.
 */
export function validateEnv(raw: Record<string, unknown>): AppConfig & Record<string, unknown> {
  const repoRoot = findRepoRoot();

  const port = parseInteger(raw, 'PORT', 3001, { min: 1, max: 65535 });
  const host = readString(raw, 'HOST', '127.0.0.1') || '127.0.0.1';
  const cookieSecure = parseBoolean(raw, 'COOKIE_SECURE', false);
  const webDistPath = resolveWebDistPath(repoRoot, readString(raw, 'WEB_DIST_PATH'));

  const databasePath = resolveDatabasePath(repoRoot, readString(raw, 'DATABASE_PATH'));
  const dataDir = path.join(repoRoot, 'data');
  const retentionDays = parseInteger(raw, 'RETENTION_DAYS', 90, {
    min: 0,
    max: 3650,
  });

  const checkIntervalMinutes = parseInteger(raw, 'CHECK_INTERVAL_MINUTES', 5, { min: 1 });
  const requestSpacingMs = parseInteger(raw, 'REQUEST_SPACING_MS', 250, { min: 0 });
  const requestTimeoutMs = parseInteger(raw, 'REQUEST_TIMEOUT_MS', 20000, { min: 1 });

  const essaludBaseUrl =
    readString(raw, 'ESSALUD_BASE_URL', 'https://api.miconsulta.essalud.gob.pe/api') ||
    'https://api.miconsulta.essalud.gob.pe/api';
  try {
    const parsedUrl = new URL(essaludBaseUrl);
    if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
      throw new Error('protocolo');
    }
  } catch {
    throw new Error('Configuración inválida: ESSALUD_BASE_URL debe ser una URL http(s) válida.');
  }

  const sessionTtlHours = parseInteger(raw, 'SESSION_TTL_HOURS', 168, { min: 1 });
  const schedulerEnabled = parseBoolean(raw, 'SCHEDULER_ENABLED', true);

  const telegramApiBaseUrl =
    readString(raw, 'TELEGRAM_API_BASE_URL', 'https://api.telegram.org') ||
    'https://api.telegram.org';
  try {
    const parsedUrl = new URL(telegramApiBaseUrl);
    if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
      throw new Error('protocolo');
    }
  } catch {
    throw new Error(
      'Configuración inválida: TELEGRAM_API_BASE_URL debe ser una URL http(s) válida.',
    );
  }

  const config: AppConfig = {
    repoRoot,
    dataDir,
    port,
    host,
    cookieSecure,
    webDistPath,
    databasePath,
    retentionDays,
    checkIntervalMinutes,
    requestSpacingMs,
    requestTimeoutMs,
    essaludBaseUrl,
    essaludAppPlatform: readString(raw, 'ESSALUD_APP_PLATFORM', 'web') || 'web',
    essaludDeviceId:
      readString(raw, 'ESSALUD_DEVICE_ID', 'essalud-monitor-local') ||
      'essalud-monitor-local',
    essaludOrigin: readString(raw, 'ESSALUD_ORIGIN'),
    essaludReferer: readString(raw, 'ESSALUD_REFERER'),
    schedulerEnabled,
    telegramBotToken: readString(raw, 'TELEGRAM_BOT_TOKEN'),
    telegramChatId: readString(raw, 'TELEGRAM_CHAT_ID'),
    telegramApiBaseUrl,
    sessionTtlHours,
    tokenEncryptionKey: readString(raw, 'TOKEN_ENCRYPTION_KEY'),
    adminDni: readString(raw, 'ADMIN_DNI'),
    adminPassword: readString(raw, 'ADMIN_PASSWORD'),
  };

  return config as AppConfig & Record<string, unknown>;
}
