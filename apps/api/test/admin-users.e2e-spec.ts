import { randomUUID } from 'node:crypto';
import { Logger } from '@nestjs/common';
import request from 'supertest';
import { User } from '../src/entities/user.entity';
import { PasswordService } from '../src/security/password.service';
import {
  DEFAULT_ACCESS_TOKEN,
  DEFAULT_DNI,
  DEFAULT_PASSWORD,
  DEFAULT_REFRESH_TOKEN,
  extractSessionCookie,
  validRegisterPayload,
} from './helpers/fixtures';
import { createTestApp, TestAppContext } from './helpers/test-app';

const ADMIN_DNI = '00000030';
const ADMIN_PASSWORD = 'AdminSecreta123!';

describe('Administración de usuarios (e2e)', () => {
  let ctx: TestAppContext;

  beforeAll(async () => {
    ctx = await createTestApp();
  });

  afterAll(async () => {
    await ctx.close();
  });

  beforeEach(async () => {
    await ctx.dataSource.query('DELETE FROM users');
  });

  const server = () => ctx.app.getHttpServer();

  async function loginAdmin(): Promise<string> {
    const passwordHash = await ctx.app.get(PasswordService).hash(ADMIN_PASSWORD);
    const nowIso = new Date().toISOString();
    await ctx.dataSource.getRepository(User).insert({
      id: randomUUID(),
      dni: ADMIN_DNI,
      passwordHash,
      role: 'admin',
      lastLoginAt: null,
      passwordChangedAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    const login = await request(server())
      .post('/api/auth/login')
      .send({ dni: ADMIN_DNI, password: ADMIN_PASSWORD })
      .expect(200);
    return extractSessionCookie(login);
  }

  async function registerUser(overrides: {
    dni: string;
    password?: string;
    nombreCompleto?: string;
    codCentro?: string;
  }): Promise<{ id: string; cookie: string }> {
    const payload = validRegisterPayload({
      dni: overrides.dni,
      password: overrides.password,
    });
    if (overrides.nombreCompleto !== undefined) {
      payload.essaludLogin.nombreCompleto = overrides.nombreCompleto;
    }
    if (overrides.codCentro !== undefined) {
      payload.essaludLogin.codCentro = overrides.codCentro;
    }
    const response = await request(server())
      .post('/api/auth/register')
      .send(payload)
      .expect(201);
    return {
      id: response.body.id as string,
      cookie: extractSessionCookie(response),
    };
  }

  async function insertWatch(
    userId: string,
    id: string,
    service: string,
    enabled: number,
  ): Promise<void> {
    await ctx.dataSource.query(
      `INSERT INTO watches
         (id, user_id, cod_servicio_hosp, cod_act_sub_act, cod_turno_deseado, enabled)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [id, userId, service, 'ACT-1', '0', enabled],
    );
  }

  describe('GET /api/admin/users', () => {
    it('lista paginado con conteos, perfil y sin exponer tokens ni hashes', async () => {
      const adminCookie = await loginAdmin();
      const userA = await registerUser({
        dni: DEFAULT_DNI,
        nombreCompleto: 'PERSONA DE PRUEBA',
      });
      const userB = await registerUser({
        dni: '00000020',
        nombreCompleto: 'CARLOS PEREZ',
        codCentro: '500',
      });

      await insertWatch(userA.id, 'watch-1', 'S1', 1);
      await insertWatch(userA.id, 'watch-2', 'S2', 0);
      await insertWatch(userB.id, 'watch-3', 'S3', 1);
      await ctx.dataSource.query(
        'UPDATE essalud_profiles SET telegram_chat_id = ? WHERE user_id = ?',
        ['000000209', userA.id],
      );

      const response = await request(server())
        .get('/api/admin/users')
        .set('Cookie', adminCookie)
        .expect(200);

      expect(response.body.total).toBe(3);
      expect(response.body.page).toBe(1);
      expect(response.body.pageSize).toBe(20);
      expect(response.body.items).toHaveLength(3);

      const itemA = response.body.items.find(
        (item: { dni: string }) => item.dni === DEFAULT_DNI,
      );
      expect(itemA).toEqual({
        id: userA.id,
        dni: DEFAULT_DNI,
        role: 'user',
        createdAt: expect.any(String),
        lastLoginAt: null,
        essalud: {
          linked: true,
          codCentro: '409',
          desCentro: 'CAP III Metropolitano',
          nombreCompleto: 'PERSONA DE PRUEBA',
          tokenStatus: 'valid',
        },
        watchesTotal: 2,
        watchesEnabled: 1,
        telegramConfigured: true,
      });

      const itemB = response.body.items.find(
        (item: { dni: string }) => item.dni === '00000020',
      );
      expect(itemB.essalud.codCentro).toBe('500');
      expect(itemB.watchesTotal).toBe(1);
      expect(itemB.watchesEnabled).toBe(1);
      expect(itemB.telegramConfigured).toBe(false);

      const adminItem = response.body.items.find(
        (item: { dni: string }) => item.dni === ADMIN_DNI,
      );
      expect(adminItem.role).toBe('admin');
      expect(adminItem.essalud).toBeNull();
      expect(adminItem.watchesTotal).toBe(0);
      expect(adminItem.telegramConfigured).toBe(false);

      const bodyText = JSON.stringify(response.body);
      expect(bodyText).not.toContain(DEFAULT_ACCESS_TOKEN);
      expect(bodyText).not.toContain(DEFAULT_REFRESH_TOKEN);
      expect(bodyText).not.toContain('password_hash');
      expect(bodyText).not.toContain('passwordHash');
      expect(bodyText).not.toContain('access_token_enc');
      expect(bodyText).not.toContain('refresh_token_enc');
      expect(bodyText).not.toContain('telegram_chat_id');
      for (const item of response.body.items as Array<Record<string, unknown>>) {
        expect(item).not.toHaveProperty('passwordHash');
        expect(item).not.toHaveProperty('accessTokenEnc');
        expect(item).not.toHaveProperty('refreshTokenEnc');
      }
    });

    it('busca por DNI parcial y por nombre completo sin distinguir mayúsculas ASCII', async () => {
      const adminCookie = await loginAdmin();
      await registerUser({ dni: DEFAULT_DNI, nombreCompleto: 'PERSONA DE PRUEBA' });
      await registerUser({ dni: '00000020', nombreCompleto: 'CARLOS PEREZ' });

      const byDni = await request(server())
        .get('/api/admin/users')
        .query({ search: '0010' })
        .set('Cookie', adminCookie)
        .expect(200);
      expect(byDni.body.total).toBe(1);
      expect(byDni.body.items[0].dni).toBe(DEFAULT_DNI);

      const byName = await request(server())
        .get('/api/admin/users')
        .query({ search: 'persona' })
        .set('Cookie', adminCookie)
        .expect(200);
      expect(byName.body.total).toBe(1);
      expect(byName.body.items[0].dni).toBe(DEFAULT_DNI);

      const byOtherName = await request(server())
        .get('/api/admin/users')
        .query({ search: 'PERez' })
        .set('Cookie', adminCookie)
        .expect(200);
      expect(byOtherName.body.total).toBe(1);
      expect(byOtherName.body.items[0].dni).toBe('00000020');

      const noMatch = await request(server())
        .get('/api/admin/users')
        .query({ search: 'ZZZ' })
        .set('Cookie', adminCookie)
        .expect(200);
      expect(noMatch.body.total).toBe(0);
      expect(noMatch.body.items).toEqual([]);
    });

    it('pagina correctamente y valida page/pageSize', async () => {
      const adminCookie = await loginAdmin();
      const first = await registerUser({ dni: DEFAULT_DNI });
      await registerUser({ dni: '00000020' });

      const page1 = await request(server())
        .get('/api/admin/users')
        .query({ page: 1, pageSize: 1 })
        .set('Cookie', adminCookie)
        .expect(200);
      expect(page1.body.total).toBe(3);
      expect(page1.body.page).toBe(1);
      expect(page1.body.pageSize).toBe(1);
      expect(page1.body.items).toHaveLength(1);

      const page2 = await request(server())
        .get('/api/admin/users')
        .query({ page: 2, pageSize: 1 })
        .set('Cookie', adminCookie)
        .expect(200);
      expect(page2.body.items).toHaveLength(1);
      expect(page2.body.items[0].id).not.toBe(page1.body.items[0].id);

      expect(first.id).toBeTruthy();

      await request(server())
        .get('/api/admin/users')
        .query({ page: 0 })
        .set('Cookie', adminCookie)
        .expect(400);
      await request(server())
        .get('/api/admin/users')
        .query({ pageSize: 101 })
        .set('Cookie', adminCookie)
        .expect(400);
      await request(server())
        .get('/api/admin/users')
        .query({ pageSize: 0 })
        .set('Cookie', adminCookie)
        .expect(400);
    });

    it('devuelve 403 para user y 401 sin sesión', async () => {
      const user = await registerUser({ dni: DEFAULT_DNI });

      await request(server())
        .get('/api/admin/users')
        .set('Cookie', user.cookie)
        .expect(403);
      await request(server()).get('/api/admin/users').expect(401);
    });

    it('no existen rutas de administración para monitoreos', async () => {
      const adminCookie = await loginAdmin();
      const user = await registerUser({ dni: DEFAULT_DNI });

      await request(server())
        .get('/api/admin/watches')
        .set('Cookie', adminCookie)
        .expect(404);
      await request(server())
        .patch(`/api/admin/users/${user.id}/watches`)
        .set('Cookie', adminCookie)
        .send({ enabled: false })
        .expect(404);
      await request(server())
        .get('/api/admin/users')
        .set('Cookie', user.cookie)
        .expect(403);
    });
  });

  describe('POST /api/admin/users/:id/reset-password', () => {
    it('cambia la contraseña, invalida la anterior y revoca sesiones previas', async () => {
      const adminCookie = await loginAdmin();
      const user = await registerUser({ dni: DEFAULT_DNI });
      const newPassword = 'NuevaPassword456!';
      const previousSessions = (await ctx.dataSource.query(
        'SELECT id FROM sessions WHERE user_id = ?',
        [user.id],
      )) as Array<{ id: string }>;

      const reset = await request(server())
        .post(`/api/admin/users/${user.id}/reset-password`)
        .set('Cookie', adminCookie)
        .send({ newPassword })
        .expect(200);

      expect(reset.body).toEqual({
        userId: user.id,
        passwordChangedAt: expect.any(String),
      });
      expect(reset.body).not.toHaveProperty('temporaryPassword');
      expect(JSON.stringify(reset.body)).not.toContain(newPassword);

      await request(server())
        .post('/api/auth/login')
        .send({ dni: DEFAULT_DNI, password: DEFAULT_PASSWORD })
        .expect(401);
      await request(server())
        .post('/api/auth/login')
        .send({ dni: DEFAULT_DNI, password: newPassword })
        .expect(200);

      await request(server())
        .get('/api/auth/me')
        .set('Cookie', user.cookie)
        .expect(401);

      const sessions = (await ctx.dataSource.query(
        'SELECT id, revoked_at FROM sessions WHERE user_id = ?',
        [user.id],
      )) as Array<{ id: string; revoked_at: string | null }>;
      const previousIds = new Set(previousSessions.map((row) => row.id));
      for (const session of sessions) {
        if (previousIds.has(session.id)) {
          expect(session.revoked_at).not.toBeNull();
        }
      }
      expect(
        sessions.filter((session) => session.revoked_at === null),
      ).toHaveLength(1);

      const users = (await ctx.dataSource.query(
        'SELECT password_hash, password_changed_at FROM users WHERE id = ?',
        [user.id],
      )) as Array<{ password_hash: string; password_changed_at: string }>;
      expect(users[0].password_hash).toMatch(/^\$argon2id\$/);
      expect(users[0].password_changed_at).toBe(reset.body.passwordChangedAt);
    });

    it('genera contraseña temporal, permite login y no la registra en logs', async () => {
      const adminCookie = await loginAdmin();
      const user = await registerUser({ dni: DEFAULT_DNI });

      const logged: string[] = [];
      const spies = [
        jest.spyOn(Logger.prototype, 'log').mockImplementation((...args: unknown[]) => {
          logged.push(args.map(String).join(' '));
        }),
        jest.spyOn(Logger.prototype, 'error').mockImplementation((...args: unknown[]) => {
          logged.push(args.map(String).join(' '));
        }),
        jest.spyOn(Logger.prototype, 'warn').mockImplementation((...args: unknown[]) => {
          logged.push(args.map(String).join(' '));
        }),
      ];

      try {
        const reset = await request(server())
          .post(`/api/admin/users/${user.id}/reset-password`)
          .set('Cookie', adminCookie)
          .send({ generateTemporary: true })
          .expect(200);

        expect(reset.body.userId).toBe(user.id);
        expect(typeof reset.body.passwordChangedAt).toBe('string');
        const temporaryPassword = reset.body.temporaryPassword as string;
        expect(typeof temporaryPassword).toBe('string');
        expect(temporaryPassword.length).toBeGreaterThanOrEqual(12);

        expect(logged.join('\n')).not.toContain(temporaryPassword);

        await request(server())
          .post('/api/auth/login')
          .send({ dni: DEFAULT_DNI, password: DEFAULT_PASSWORD })
          .expect(401);
        await request(server())
          .post('/api/auth/login')
          .send({ dni: DEFAULT_DNI, password: temporaryPassword })
          .expect(200);

        const stored = (await ctx.dataSource.query(
          'SELECT password_hash FROM users WHERE id = ?',
          [user.id],
        )) as Array<{ password_hash: string }>;
        expect(stored[0].password_hash).not.toContain(temporaryPassword);
      } finally {
        for (const spy of spies) {
          spy.mockRestore();
        }
      }
    });

    it('valida el body, responde 404 si el usuario no existe y 403 para user', async () => {
      const adminCookie = await loginAdmin();
      const user = await registerUser({ dni: DEFAULT_DNI });

      await request(server())
        .post(`/api/admin/users/${user.id}/reset-password`)
        .set('Cookie', adminCookie)
        .send({})
        .expect(400);
      await request(server())
        .post(`/api/admin/users/${user.id}/reset-password`)
        .set('Cookie', adminCookie)
        .send({ newPassword: 'OtraPassword123!', generateTemporary: true })
        .expect(400);
      await request(server())
        .post(`/api/admin/users/${user.id}/reset-password`)
        .set('Cookie', adminCookie)
        .send({ newPassword: 'corta' })
        .expect(400);
      await request(server())
        .post(`/api/admin/users/${user.id}/reset-password`)
        .set('Cookie', adminCookie)
        .send({ newPassword: 'x'.repeat(129) })
        .expect(400);
      await request(server())
        .post(`/api/admin/users/${user.id}/reset-password`)
        .set('Cookie', adminCookie)
        .send({ generateTemporary: false })
        .expect(400);
      await request(server())
        .post(`/api/admin/users/${user.id}/reset-password`)
        .set('Cookie', adminCookie)
        .send({ newPassword: 'OtraPassword123!', extra: true })
        .expect(400);

      await request(server())
        .post('/api/admin/users/no-existe/reset-password')
        .set('Cookie', adminCookie)
        .send({ newPassword: 'OtraPassword123!' })
        .expect(404);

      await request(server())
        .post(`/api/admin/users/${user.id}/reset-password`)
        .set('Cookie', user.cookie)
        .send({ newPassword: 'OtraPassword123!' })
        .expect(403);

      await request(server())
        .post(`/api/admin/users/${user.id}/reset-password`)
        .send({ newPassword: 'OtraPassword123!' })
        .expect(401);
    });
  });
});
