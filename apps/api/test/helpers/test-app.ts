import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { INestApplication, Provider, Type } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test, TestingModuleBuilder } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/app.setup';

export interface TestAppOptions {
  env?: Record<string, string>;
  controllers?: Type<unknown>[];
  providers?: Provider[];
  beforeInit?: (builder: TestingModuleBuilder) => void;
  /** Directorio existente para reutilizar la misma base SQLite entre arranques. */
  tmpDir?: string;
  /**
   * Ruta del frontend compilado para pruebas de estáticos. Por defecto `null`
   * (no se sirven estáticos ni se toca `apps/web/dist` real).
   */
  webDistPath?: string | null;
}

export interface TestAppContext {
  app: INestApplication;
  dataSource: DataSource;
  tmpDir: string;
  dbPath: string;
  close: () => Promise<void>;
}

export async function createTestApp(
  options: TestAppOptions = {},
): Promise<TestAppContext> {
  const ownedTmpDir = options.tmpDir === undefined;
  const tmpDir =
    options.tmpDir ?? mkdtempSync(path.join(tmpdir(), 'essalud-api-test-'));
  const dbPath = path.join(tmpDir, 'test.db');

  const baseEnv: Record<string, string> = {
    NODE_ENV: 'test',
    PORT: '3001',
    HOST: '127.0.0.1',
    COOKIE_SECURE: 'false',
    WEB_DIST_PATH: path.join(tmpDir, 'web-dist-missing'),
    DATABASE_PATH: dbPath,
    RETENTION_DAYS: '90',
    CHECK_INTERVAL_MINUTES: '5',
    REQUEST_SPACING_MS: '250',
    REQUEST_TIMEOUT_MS: '20000',
    SCHEDULER_ENABLED: 'false',
    ESSALUD_BASE_URL: 'https://api.miconsulta.essalud.gob.pe/api',
    TELEGRAM_BOT_TOKEN: '',
    TELEGRAM_CHAT_ID: '',
    TELEGRAM_API_BASE_URL: 'https://api.telegram.org',
    SESSION_TTL_HOURS: '168',
    TOKEN_ENCRYPTION_KEY: randomBytes(32).toString('hex'),
    ADMIN_DNI: '',
    ADMIN_PASSWORD: '',
  };
  Object.assign(process.env, baseEnv, options.env ?? {});

  const builder = Test.createTestingModule({
    imports: [AppModule],
    controllers: options.controllers ?? [],
    providers: options.providers ?? [],
  });
  options.beforeInit?.(builder);

  const moduleRef = await builder.compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({
    logger: false,
  });
  configureApp(app, {
    webDistPath:
      options.webDistPath === undefined ? null : options.webDistPath,
  });
  await app.init();

  const dataSource = app.get(DataSource);

  return {
    app,
    dataSource,
    tmpDir,
    dbPath,
    close: async () => {
      await app.close();
      if (ownedTmpDir) {
        rmSync(tmpDir, { recursive: true, force: true });
      }
    },
  };
}
