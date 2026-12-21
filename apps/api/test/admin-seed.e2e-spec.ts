import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import * as argon2 from 'argon2';
import request from 'supertest';
import { createTestApp, TestAppContext } from './helpers/test-app';

const ADMIN_DNI = '00000030';
const ADMIN_PASSWORD = 'AdminSecreta123!';

describe('Seed de administrador inicial (e2e)', () => {
  let sharedDir: string;
  let ctx: TestAppContext | null = null;

  beforeEach(() => {
    sharedDir = mkdtempSync(path.join(tmpdir(), 'essalud-admin-seed-'));
  });

  afterEach(async () => {
    if (ctx) {
      await ctx.close();
      ctx = null;
    }
    rmSync(sharedDir, { recursive: true, force: true });
  });

  it('crea el admin una sola vez, no cambia su contraseña en reinicios y permite login admin', async () => {
    ctx = await createTestApp({
      tmpDir: sharedDir,
      env: { ADMIN_DNI, ADMIN_PASSWORD },
    });

    let users = (await ctx.dataSource.query(
      'SELECT * FROM users',
    )) as Array<Record<string, unknown>>;
    expect(users).toHaveLength(1);
    expect(users[0].dni).toBe(ADMIN_DNI);
    expect(users[0].role).toBe('admin');
    expect(users[0].password_hash).not.toBe(ADMIN_PASSWORD);
    expect(String(users[0].password_hash)).toMatch(/^\$argon2id\$/);
    expect(
      await argon2.verify(String(users[0].password_hash), ADMIN_PASSWORD),
    ).toBe(true);

    const originalHash = users[0].password_hash;
    const originalId = users[0].id;
    const originalCreatedAt = users[0].created_at;

    const login = await request(ctx.app.getHttpServer())
      .post('/api/auth/login')
      .send({ dni: ADMIN_DNI, password: ADMIN_PASSWORD })
      .expect(200);
    expect(login.body.role).toBe('admin');
    expect(login.body.dni).toBe(ADMIN_DNI);

    const cookie = (login.headers['set-cookie'] as unknown as string[])[0]
      .split(';')[0];
    const me = await request(ctx.app.getHttpServer())
      .get('/api/auth/me')
      .set('Cookie', cookie)
      .expect(200);
    expect(me.body.role).toBe('admin');

    // Segundo arranque con otra contraseña en la variable de entorno:
    // el admin ya existe y no debe modificarse.
    await ctx.close();
    ctx = await createTestApp({
      tmpDir: sharedDir,
      env: { ADMIN_DNI, ADMIN_PASSWORD: 'NuevaPassword999!' },
    });

    users = (await ctx.dataSource.query('SELECT * FROM users')) as Array<
      Record<string, unknown>
    >;
    expect(users).toHaveLength(1);
    expect(users[0].id).toBe(originalId);
    expect(users[0].password_hash).toBe(originalHash);
    expect(users[0].created_at).toBe(originalCreatedAt);

    await request(ctx.app.getHttpServer())
      .post('/api/auth/login')
      .send({ dni: ADMIN_DNI, password: 'NuevaPassword999!' })
      .expect(401);
    await request(ctx.app.getHttpServer())
      .post('/api/auth/login')
      .send({ dni: ADMIN_DNI, password: ADMIN_PASSWORD })
      .expect(200);
  });

  it('sin variables de admin arranca normal y no crea credenciales por defecto', async () => {
    ctx = await createTestApp();

    const health = await request(ctx.app.getHttpServer())
      .get('/api/health')
      .expect(200);
    expect(health.body).toEqual({ ok: true });

    const users = (await ctx.dataSource.query(
      'SELECT COUNT(*) AS count FROM users',
    )) as Array<{ count: number }>;
    expect(users[0].count).toBe(0);
  });
});
