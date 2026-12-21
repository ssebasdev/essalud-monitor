import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import request from 'supertest';
import { createTestApp, TestAppContext } from './helpers/test-app';

const INDEX_HTML = `<!doctype html>
<html lang="es">
  <head>
    <meta charset="UTF-8" />
    <link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' fill='%230d7a6b'/%3E%3C/svg%3E" />
    <link rel="stylesheet" href="/assets/app-123.css" />
    <title>EsSalud Monitor</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/assets/app-123.js"></script>
  </body>
</html>
`;

function createWebDist(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'essalud-web-dist-'));
  mkdirSync(path.join(dir, 'assets'), { recursive: true });
  writeFileSync(path.join(dir, 'index.html'), INDEX_HTML, 'utf8');
  writeFileSync(
    path.join(dir, 'assets', 'app-123.js'),
    "console.log('app');",
    'utf8',
  );
  writeFileSync(
    path.join(dir, 'assets', 'app-123.css'),
    'body { color: black; }',
    'utf8',
  );
  return dir;
}

describe('Servido de producción y endurecimiento (e2e)', () => {
  let ctx: TestAppContext;
  let webDistDir: string;

  beforeAll(async () => {
    webDistDir = createWebDist();
    ctx = await createTestApp({ webDistPath: webDistDir });
  });

  afterAll(async () => {
    await ctx.close();
    rmSync(webDistDir, { recursive: true, force: true });
  });

  const server = () => ctx.app.getHttpServer();

  it('sirve index.html en / con cabeceras de seguridad, cache y CSP compatible con Vite', async () => {
    const response = await request(server()).get('/').expect(200);

    expect(response.headers['content-type']).toMatch(/^text\/html/);
    expect(response.text).toContain('<div id="root"></div>');
    expect(response.text).toContain('/assets/app-123.js');
    expect(response.headers['cache-control']).toBe('no-cache');
    expect(response.headers['x-powered-by']).toBeUndefined();
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['x-frame-options']).toBe('SAMEORIGIN');
    expect(response.headers['referrer-policy']).toBe('no-referrer');
    const csp = String(response.headers['content-security-policy'] ?? '');
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("script-src 'self'");
    expect(csp).not.toContain('unsafe-eval');
    expect(csp).not.toContain("script-src 'self' 'unsafe-inline'");
    expect(csp).toMatch(/img-src[^;]*data:/);
  });

  it('sirve assets con caché inmutable y responde 404 JSON si el asset no existe', async () => {
    const asset = await request(server())
      .get('/assets/app-123.js')
      .expect(200);
    expect(asset.headers['content-type']).toMatch(/javascript/);
    expect(asset.headers['cache-control']).toBe(
      'public, max-age=31536000, immutable',
    );
    expect(asset.headers['x-content-type-options']).toBe('nosniff');
    expect(asset.headers['x-powered-by']).toBeUndefined();

    const css = await request(server()).get('/assets/app-123.css').expect(200);
    expect(css.headers['cache-control']).toBe(
      'public, max-age=31536000, immutable',
    );

    const missing = await request(server())
      .get('/assets/no-existe.js')
      .expect(404);
    expect(missing.headers['content-type']).toMatch(/application\/json/);
    expect(missing.body.statusCode).toBe(404);
    expect(missing.text).not.toContain('<div id="root">');
  });

  it('usa fallback SPA para rutas sin extensión fuera de /api y /assets', async () => {
    for (const route of ['/app/monitoreo', '/login', '/app/perfil']) {
      const response = await request(server()).get(route).expect(200);
      expect(response.headers['content-type']).toMatch(/^text\/html/);
      expect(response.headers['cache-control']).toBe('no-cache');
      expect(response.text).toContain('<div id="root"></div>');
    }

    const withExtension = await request(server())
      .get('/app/no-existe.json')
      .expect(404);
    expect(withExtension.text).not.toContain('<div id="root">');
  });

  it('expone /api/health con no-store y devuelve 404 JSON para rutas API inexistentes', async () => {
    const health = await request(server()).get('/api/health').expect(200);
    expect(health.body).toEqual({ ok: true });
    expect(health.headers['cache-control']).toBe('no-store');
    expect(health.headers['x-content-type-options']).toBe('nosniff');
    expect(health.headers['x-frame-options']).toBe('SAMEORIGIN');
    expect(health.headers['content-security-policy']).toContain(
      "default-src 'self'",
    );
    expect(health.headers['x-powered-by']).toBeUndefined();

    const notFound = await request(server())
      .get('/api/ruta-inexistente')
      .expect(404);
    expect(notFound.headers['content-type']).toMatch(/application\/json/);
    expect(notFound.headers['cache-control']).toBe('no-store');
    expect(notFound.body.statusCode).toBe(404);
    expect(typeof notFound.body.message).toBe('string');
    expect(notFound.text).not.toContain('<div id="root">');
  });

  it('rechaza intentos de path traversal sin filtrar archivos fuera de dist', async () => {
    const attempts = [
      '/%2e%2e/%2e%2e/package.json',
      '/assets/%2e%2e/%2e%2e/package.json',
      '/..%2f..%2fpackage.json',
      '/assets/../../package.json',
      '/%2e%2e%5c%2e%2e%5cpackage.json',
    ];
    for (const attempt of attempts) {
      const response = await request(server()).get(attempt);
      expect(response.status).not.toBe(500);
      expect(response.text).not.toContain('"name": "essalud-monitor"');
      expect(response.text).not.toContain('pnpm-workspace.yaml');
      if (response.status === 200) {
        // Solo podría ser el index del SPA, nunca un archivo del repositorio.
        expect(response.text).toContain('<div id="root"></div>');
      } else {
        expect([400, 403, 404]).toContain(response.status);
      }
    }
  });

  it('aplica el límite de cuerpo de 256kb con 413 controlado', async () => {
    const response = await request(server())
      .post('/api/auth/login')
      .send({ dni: '00000020', password: 'x'.repeat(300 * 1024) });
    expect(response.status).toBe(413);
    expect(response.body).toEqual({
      statusCode: 413,
      message: 'El cuerpo de la solicitud es demasiado grande.',
    });
  });

  it('arranca sin index.html en webDistPath y mantiene /api/health operativo', async () => {
    const emptyDir = mkdtempSync(path.join(tmpdir(), 'essalud-web-empty-'));
    let missingCtx: TestAppContext | null = null;
    let nullCtx: TestAppContext | null = null;
    try {
      missingCtx = await createTestApp({ webDistPath: emptyDir });
      await request(missingCtx.app.getHttpServer())
        .get('/api/health')
        .expect(200, { ok: true });
      const rootResponse = await request(missingCtx.app.getHttpServer()).get(
        '/',
      );
      expect(rootResponse.status).toBe(404);
      expect(rootResponse.status).not.toBe(500);

      nullCtx = await createTestApp({ webDistPath: null });
      await request(nullCtx.app.getHttpServer())
        .get('/api/health')
        .expect(200, { ok: true });
      const nullRoot = await request(nullCtx.app.getHttpServer()).get('/');
      expect(nullRoot.status).toBe(404);
      expect(nullRoot.status).not.toBe(500);
    } finally {
      if (missingCtx) {
        await missingCtx.close();
      }
      if (nullCtx) {
        await nullCtx.close();
      }
      rmSync(emptyDir, { recursive: true, force: true });
    }
  });
});
