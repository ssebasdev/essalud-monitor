import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';
import type { AppConfig } from './config/app-config';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  const config = app.get(ConfigService<AppConfig, true>);
  configureApp(app, {
    webDistPath: config.get('webDistPath', { infer: true }),
  });

  const port = config.get('port', { infer: true });
  const host = config.get('host', { infer: true });

  await app.listen(port, host);
  Logger.log(
    `API de EsSalud Monitor escuchando en http://${host}:${port}/api`,
    'Bootstrap',
  );
}

bootstrap().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : 'Error desconocido';
  Logger.error(`No se pudo iniciar la API: ${message}`, 'Bootstrap');
  process.exitCode = 1;
});
