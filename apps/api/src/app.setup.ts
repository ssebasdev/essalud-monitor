import { existsSync } from 'node:fs';
import * as path from 'node:path';
import cookieParser from 'cookie-parser';
import type { NextFunction, Request, Response } from 'express';
import helmet from 'helmet';
import { ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { findRepoRoot } from './config/app-config';

export interface ConfigureAppOptions {
  /**
   * Ruta del frontend compilado (apps/web/dist). `null` desactiva el servido
   * de estáticos (por ejemplo en pruebas). `undefined` usa la ruta por defecto
   * del monorepo.
   */
  webDistPath?: string | null;
}

function isCookieSecureEnabled(): boolean {
  const value = (process.env.COOKIE_SECURE ?? '').trim().toLowerCase();
  return ['true', '1', 'yes'].includes(value);
}

function resolveWebDistPath(repoRoot: string, configured: string): string {
  return path.isAbsolute(configured)
    ? path.normalize(configured)
    : path.resolve(repoRoot, configured);
}

export function configureApp(
  app: NestExpressApplication,
  options: ConfigureAppOptions = {},
): void {
  app.disable('x-powered-by');
  app.setGlobalPrefix('api');

  // Cabeceras de seguridad por defecto de helmet. La CSP mantiene
  // script-src 'self' (sin unsafe-inline ni unsafe-eval) y permite el favicon
  // data: del index de Vite vía img-src 'self' data:. Solo se omite
  // upgrade-insecure-requests cuando no se sirve por HTTPS (COOKIE_SECURE=false),
  // porque en HTTP local forzaría a los navegadores a pedir los assets por HTTPS.
  const cookieSecure = isCookieSecureEnabled();
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          ...helmet.contentSecurityPolicy.getDefaultDirectives(),
          ...(cookieSecure ? {} : { 'upgrade-insecure-requests': null }),
        },
      },
    }),
  );
  app.use(cookieParser());
  app.useBodyParser('json', { limit: '256kb' });

  // Todas las respuestas de la API son privadas y no cacheables. SSE
  // (/api/events) fija su propio Cache-Control en el controlador, así que no
  // se pisa aquí.
  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    const isEvents =
      req.path === '/events' || req.path.startsWith('/events/');
    if (!isEvents) {
      res.setHeader('Cache-Control', 'no-store');
    }
    res.setHeader('Pragma', 'no-cache');
    next();
  });

  const repoRoot = findRepoRoot();
  const webDistPath =
    options.webDistPath === null
      ? null
      : options.webDistPath !== undefined
        ? resolveWebDistPath(repoRoot, options.webDistPath)
        : path.join(repoRoot, 'apps/web/dist');

  if (webDistPath !== null) {
    const indexPath = path.join(webDistPath, 'index.html');
    if (existsSync(indexPath)) {
      app.useStaticAssets(webDistPath, {
        index: false,
        redirect: false,
        fallthrough: true,
        dotfiles: 'deny',
        setHeaders: (res: Response, filePath: string) => {
          const relative = path
            .relative(webDistPath, filePath)
            .split(path.sep)
            .join('/');
          res.setHeader(
            'Cache-Control',
            relative.startsWith('assets/')
              ? 'public, max-age=31536000, immutable'
              : 'no-cache',
          );
        },
      });

      // Fallback del SPA: solo GET/HEAD fuera de /api y /assets, y solo para
      // rutas sin extensión. Un asset o recurso inexistente sigue a 404.
      app.use((req: Request, res: Response, next: NextFunction) => {
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          next();
          return;
        }
        const rawPath = req.path;
        if (
          rawPath === '/api' ||
          rawPath.startsWith('/api/') ||
          rawPath === '/assets' ||
          rawPath.startsWith('/assets/')
        ) {
          next();
          return;
        }
        let decodedPath: string;
        try {
          decodedPath = decodeURIComponent(rawPath);
        } catch {
          next();
          return;
        }
        if (
          decodedPath.includes('\0') ||
          decodedPath.includes('\\') ||
          decodedPath.split('/').some((segment) => segment === '..')
        ) {
          next();
          return;
        }
        if (
          decodedPath === '/api' ||
          decodedPath.startsWith('/api/') ||
          decodedPath === '/assets' ||
          decodedPath.startsWith('/assets/')
        ) {
          next();
          return;
        }
        const lastSegment = decodedPath.slice(decodedPath.lastIndexOf('/') + 1);
        if (lastSegment.includes('.')) {
          next();
          return;
        }

        res.setHeader('Cache-Control', 'no-cache');
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.sendFile(indexPath, (error?: Error) => {
          if (error && !res.headersSent) {
            next(error);
          }
        });
      });
    }
  }

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  app.useGlobalFilters(new AllExceptionsFilter());
  app.enableShutdownHooks();
}
