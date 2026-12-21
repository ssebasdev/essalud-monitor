import * as argon2 from 'argon2';
import request from 'supertest';
import { PasswordService } from '../src/security/password.service';
import { TokenEncryptionService } from '../src/security/token-encryption.service';
import {
  DEFAULT_ACCESS_TOKEN,
  DEFAULT_DNI,
  DEFAULT_PASSWORD,
  DEFAULT_REFRESH_TOKEN,
  extractSessionCookie,
  extractSessionToken,
  getSetCookieHeaders,
  sha256Hex,
  validRegisterPayload,
} from './helpers/fixtures';
import { createTestApp, TestAppContext } from './helpers/test-app';

describe('Autenticación y sesiones (e2e)', () => {
  let ctx: TestAppContext;
  let encryption: TokenEncryptionService;
  let passwordService: PasswordService;

  beforeAll(async () => {
    ctx = await createTestApp();
    encryption = ctx.app.get(TokenEncryptionService);
    passwordService = ctx.app.get(PasswordService);
  });

  afterAll(async () => {
    await ctx.close();
  });

  beforeEach(async () => {
    await ctx.dataSource.query('DELETE FROM users');
  });

  const server = () => ctx.app.getHttpServer();

  describe('POST /api/auth/register', () => {
    it('registra usuario, perfil con tokens cifrados y sesión en una transacción', async () => {
      const payload = validRegisterPayload();
      const startedAt = Date.now();

      const response = await request(server())
        .post('/api/auth/register')
        .send(payload)
        .expect(201);
      const finishedAt = Date.now();

      const body = response.body as Record<string, unknown>;
      expect(body.dni).toBe(DEFAULT_DNI);
      expect(body.role).toBe('user');
      expect(typeof body.id).toBe('string');
      expect(typeof body.createdAt).toBe('string');
      expect(Number.isFinite(Date.parse(String(body.createdAt)))).toBe(true);
      expect(body.lastLoginAt).toBeNull();
      expect(body).not.toHaveProperty('password');
      expect(body).not.toHaveProperty('passwordHash');
      expect(body).not.toHaveProperty('essaludLogin');
      expect(body).not.toHaveProperty('accessToken');
      expect(body).not.toHaveProperty('refreshToken');

      const bodyText = JSON.stringify(body);
      expect(bodyText).not.toContain(DEFAULT_PASSWORD);
      expect(bodyText).not.toContain(DEFAULT_ACCESS_TOKEN);
      expect(bodyText).not.toContain(DEFAULT_REFRESH_TOKEN);
      expect(bodyText).not.toContain('password_hash');

      const cookieHeaders = getSetCookieHeaders(response);
      const sessionHeader = cookieHeaders.find((header) =>
        header.startsWith('essalud_session='),
      );
      expect(sessionHeader).toBeDefined();
      expect(sessionHeader).toMatch(/HttpOnly/i);
      expect(sessionHeader).toMatch(/SameSite=Lax/i);
      expect(sessionHeader).toMatch(/Path=\//i);
      expect(sessionHeader).toMatch(/Max-Age=604800/i);
      expect(sessionHeader).not.toMatch(/;\s*Secure/i);

      const token = extractSessionToken(response);
      expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);

      const users = (await ctx.dataSource.query(
        'SELECT * FROM users WHERE id = ?',
        [body.id],
      )) as Array<Record<string, unknown>>;
      expect(users).toHaveLength(1);
      const user = users[0];
      expect(user.dni).toBe(DEFAULT_DNI);
      expect(user.role).toBe('user');
      expect(user.password_hash).not.toBe(DEFAULT_PASSWORD);
      expect(String(user.password_hash)).toMatch(/^\$argon2id\$/);
      expect(
        await argon2.verify(String(user.password_hash), DEFAULT_PASSWORD),
      ).toBe(true);
      expect(
        await argon2.verify(String(user.password_hash), 'OtraClave123!'),
      ).toBe(false);
      expect(await passwordService.verify(String(user.password_hash), DEFAULT_PASSWORD)).toBe(true);
      expect(user.last_login_at).toBeNull();

      const sessions = (await ctx.dataSource.query(
        'SELECT * FROM sessions WHERE user_id = ?',
        [body.id],
      )) as Array<Record<string, unknown>>;
      expect(sessions).toHaveLength(1);
      const session = sessions[0];
      expect(session.token_hash).toBe(await sha256Hex(token));
      expect(session.token_hash).not.toBe(token);
      expect(session.revoked_at).toBeNull();
      expect(
        Date.parse(String(session.expires_at)) -
          Date.parse(String(session.created_at)),
      ).toBe(168 * 60 * 60 * 1000);
      expect(Date.parse(String(session.expires_at))).toBeGreaterThanOrEqual(
        startedAt + 168 * 60 * 60 * 1000 - 1000,
      );
      expect(Date.parse(String(session.expires_at))).toBeLessThanOrEqual(
        finishedAt + 168 * 60 * 60 * 1000 + 1000,
      );

      const profiles = (await ctx.dataSource.query(
        'SELECT * FROM essalud_profiles WHERE user_id = ?',
        [body.id],
      )) as Array<Record<string, unknown>>;
      expect(profiles).toHaveLength(1);
      const profile = profiles[0];
      expect(profile.access_token_enc).not.toBe(DEFAULT_ACCESS_TOKEN);
      expect(profile.refresh_token_enc).not.toBe(DEFAULT_REFRESH_TOKEN);
      expect(JSON.stringify(profile)).not.toContain(DEFAULT_ACCESS_TOKEN);
      expect(JSON.stringify(profile)).not.toContain(DEFAULT_REFRESH_TOKEN);
      expect(encryption.decrypt(String(profile.access_token_enc))).toBe(
        DEFAULT_ACCESS_TOKEN,
      );
      expect(encryption.decrypt(String(profile.refresh_token_enc))).toBe(
        DEFAULT_REFRESH_TOKEN,
      );
      expect(profile.token_status).toBe('valid');
      expect(profile.cod_centro).toBe('409');
      expect(profile.des_centro).toBe('CAP III Metropolitano');
      expect(profile.nombre_completo).toBe('PERSONA DE PRUEBA');
      expect(profile.tipo_documento).toBe('1');
      expect(profile.numero_documento).toBe(DEFAULT_DNI);
      expect(
        Date.parse(String(profile.token_expires_at)) -
          Date.parse(String(profile.token_updated_at)),
      ).toBe(86400 * 1000);
      expect(profile.token_error).toBeNull();
      expect(profile.telegram_chat_id).toBeNull();
    });

    it('rechaza DNI duplicado con 409 sin duplicar perfil ni sesión', async () => {
      const payload = validRegisterPayload();
      await request(server()).post('/api/auth/register').send(payload).expect(201);

      const second = await request(server())
        .post('/api/auth/register')
        .send({ ...payload, password: 'OtraPassword123!' })
        .expect(409);

      expect(second.body.statusCode).toBe(409);
      expect(typeof second.body.message).toBe('string');
      expect(second.body.message).toMatch(/DNI/i);

      const [users] = (await ctx.dataSource.query(
        'SELECT COUNT(*) AS count FROM users',
      )) as Array<{ count: number }>;
      const [profiles] = (await ctx.dataSource.query(
        'SELECT COUNT(*) AS count FROM essalud_profiles',
      )) as Array<{ count: number }>;
      const [sessions] = (await ctx.dataSource.query(
        'SELECT COUNT(*) AS count FROM sessions',
      )) as Array<{ count: number }>;
      expect(users.count).toBe(1);
      expect(profiles.count).toBe(1);
      expect(sessions.count).toBe(1);
    });

    it('rechaza 400 cuando numeroDocumento no coincide con el DNI y no crea nada', async () => {
      const payload = validRegisterPayload();
      payload.essaludLogin.numeroDocumento = '00000040';

      const response = await request(server())
        .post('/api/auth/register')
        .send(payload)
        .expect(400);

      expect(response.body.statusCode).toBe(400);
      expect(response.body.message).toMatch(/documento/i);

      const [users] = (await ctx.dataSource.query(
        'SELECT COUNT(*) AS count FROM users',
      )) as Array<{ count: number }>;
      const [profiles] = (await ctx.dataSource.query(
        'SELECT COUNT(*) AS count FROM essalud_profiles',
      )) as Array<{ count: number }>;
      const [sessions] = (await ctx.dataSource.query(
        'SELECT COUNT(*) AS count FROM sessions',
      )) as Array<{ count: number }>;
      expect(users.count).toBe(0);
      expect(profiles.count).toBe(0);
      expect(sessions.count).toBe(0);
    });

    it.each([
      ['DNI con 7 dígitos', () => ({ ...validRegisterPayload(), dni: '1234567' })],
      ['DNI con letras', () => ({ ...validRegisterPayload(), dni: '1234567a' })],
      [
        'contraseña corta',
        () => ({ ...validRegisterPayload(), password: 'corta' }),
      ],
      [
        'contraseña de más de 128 caracteres',
        () => ({ ...validRegisterPayload(), password: 'a'.repeat(129) }),
      ],
      [
        'accessToken vacío',
        () => {
          const payload = validRegisterPayload();
          payload.essaludLogin.accessToken = '';
          return payload;
        },
      ],
      [
        'refreshToken vacío',
        () => {
          const payload = validRegisterPayload();
          payload.essaludLogin.refreshToken = '';
          return payload;
        },
      ],
      [
        'codCentro vacío',
        () => {
          const payload = validRegisterPayload();
          payload.essaludLogin.codCentro = '';
          return payload;
        },
      ],
      [
        'expiresIn no positivo',
        () => {
          const payload = validRegisterPayload();
          payload.essaludLogin.expiresIn = 0;
          return payload;
        },
      ],
      [
        'campo extra role',
        () => ({ ...validRegisterPayload(), role: 'admin' }),
      ],
      [
        'campo extra en essaludLogin',
        () => {
          const payload = validRegisterPayload();
          return {
            ...payload,
            essaludLogin: {
              ...payload.essaludLogin,
              role: 'admin',
            },
          };
        },
      ],
    ])('rechaza 400 con %s sin crear usuario', async (_label, buildPayload) => {
      const response = await request(server())
        .post('/api/auth/register')
        .send(buildPayload())
        .expect(400);

      expect(response.body.statusCode).toBe(400);
      expect(typeof response.body.message).toBe('string');
      expect(response.body.message.length).toBeGreaterThan(0);

      const [users] = (await ctx.dataSource.query(
        'SELECT COUNT(*) AS count FROM users',
      )) as Array<{ count: number }>;
      expect(users.count).toBe(0);
    });
  });

  describe('POST /api/auth/login', () => {
    it('inicia sesión con credenciales correctas y crea una nueva sesión', async () => {
      const registerResponse = await request(server())
        .post('/api/auth/register')
        .send(validRegisterPayload())
        .expect(201);
      const registerToken = extractSessionToken(registerResponse);

      const login = await request(server())
        .post('/api/auth/login')
        .send({ dni: DEFAULT_DNI, password: DEFAULT_PASSWORD })
        .expect(200);

      expect(login.body.dni).toBe(DEFAULT_DNI);
      expect(login.body.role).toBe('user');
      expect(typeof login.body.lastLoginAt).toBe('string');
      expect(JSON.stringify(login.body)).not.toContain(DEFAULT_PASSWORD);
      expect(JSON.stringify(login.body)).not.toContain('password_hash');

      const loginHeader = getSetCookieHeaders(login).find((header) =>
        header.startsWith('essalud_session='),
      );
      expect(loginHeader).toMatch(/HttpOnly/i);
      expect(loginHeader).toMatch(/SameSite=Lax/i);

      const loginToken = extractSessionToken(login);
      expect(loginToken).not.toBe(registerToken);

      const sessions = (await ctx.dataSource.query(
        'SELECT * FROM sessions WHERE user_id = ? ORDER BY created_at',
        [login.body.id],
      )) as Array<Record<string, unknown>>;
      expect(sessions).toHaveLength(2);
      expect(sessions[1].token_hash).toBe(await sha256Hex(loginToken));

      const users = (await ctx.dataSource.query(
        'SELECT last_login_at FROM users WHERE id = ?',
        [login.body.id],
      )) as Array<{ last_login_at: string }>;
      expect(users[0].last_login_at).toBe(login.body.lastLoginAt);
    });

    it('rechaza 401 y mensaje genérico credenciales inválidas', async () => {
      await request(server())
        .post('/api/auth/register')
        .send(validRegisterPayload())
        .expect(201);

      const wrongPassword = await request(server())
        .post('/api/auth/login')
        .send({ dni: DEFAULT_DNI, password: 'PasswordIncorrecta!' })
        .expect(401);
      const unknownDni = await request(server())
        .post('/api/auth/login')
        .send({ dni: '00000000', password: DEFAULT_PASSWORD })
        .expect(401);

      expect(wrongPassword.body).toEqual({
        statusCode: 401,
        message: 'Credenciales inválidas.',
      });
      expect(unknownDni.body).toEqual(wrongPassword.body);
      expect(getSetCookieHeaders(wrongPassword)).toHaveLength(0);

      const rows = (await ctx.dataSource.query(
        'SELECT password_hash FROM users WHERE dni = ?',
        [DEFAULT_DNI],
      )) as Array<{ password_hash: string }>;
      expect(rows[0].password_hash).not.toBe(DEFAULT_PASSWORD);
      expect(rows[0].password_hash).toMatch(/^\$argon2id\$/);

      const [sessions] = (await ctx.dataSource.query(
        'SELECT COUNT(*) AS count FROM sessions',
      )) as Array<{ count: number }>;
      expect(sessions.count).toBe(1);
    });

    it('rechaza con 413 un cuerpo JSON que excede el límite', async () => {
      const response = await request(server())
        .post('/api/auth/login')
        .send({ dni: '00000020', password: 'x'.repeat(300 * 1024) })
        .expect(413);
      expect(response.body).toEqual({
        statusCode: 413,
        message: 'El cuerpo de la solicitud es demasiado grande.',
      });
    });
  });

  describe('GET /api/auth/me y POST /api/auth/logout', () => {
    it('devuelve el usuario actual con cookie válida', async () => {
      const register = await request(server())
        .post('/api/auth/register')
        .send(validRegisterPayload())
        .expect(201);
      const cookie = extractSessionCookie(register);

      const me = await request(server())
        .get('/api/auth/me')
        .set('Cookie', cookie)
        .expect(200);

      expect(me.body).toEqual(register.body);
      expect(me.body).not.toHaveProperty('password');
      expect(me.body).not.toHaveProperty('passwordHash');
    });

    it('rechaza 401 sin cookie, con cookie alterada, inexistente o expirada', async () => {
      const register = await request(server())
        .post('/api/auth/register')
        .send(validRegisterPayload())
        .expect(201);
      const cookie = extractSessionCookie(register);

      const noCookie = await request(server()).get('/api/auth/me').expect(401);
      expect(noCookie.body.statusCode).toBe(401);
      expect(typeof noCookie.body.message).toBe('string');

      const lastChar = cookie.slice(-1);
      const alteredCookie = `${cookie.slice(0, -1)}${lastChar === 'A' ? 'B' : 'A'}`;
      await request(server())
        .get('/api/auth/me')
        .set('Cookie', alteredCookie)
        .expect(401);

      await request(server())
        .get('/api/auth/me')
        .set('Cookie', 'essalud_session=token-inventado')
        .expect(401);

      await ctx.dataSource.query(
        `UPDATE sessions SET expires_at = ? WHERE user_id = ?`,
        [new Date(Date.now() - 60_000).toISOString(), register.body.id],
      );
      await request(server())
        .get('/api/auth/me')
        .set('Cookie', cookie)
        .expect(401);
    });

    it('logout revoca la sesión, limpia la cookie y la cookie vieja deja de servir', async () => {
      const register = await request(server())
        .post('/api/auth/register')
        .send(validRegisterPayload())
        .expect(201);
      const cookie = extractSessionCookie(register);

      const logout = await request(server())
        .post('/api/auth/logout')
        .set('Cookie', cookie)
        .expect(204);
      expect(logout.text).toBe('');

      const clearHeaders = getSetCookieHeaders(logout);
      const clearHeader = clearHeaders.find((header) =>
        header.startsWith('essalud_session='),
      );
      expect(clearHeader).toBeDefined();
      expect(clearHeader).toMatch(/Expires=Thu, 01 Jan 1970 00:00:00 GMT/i);

      const sessions = (await ctx.dataSource.query(
        'SELECT * FROM sessions WHERE user_id = ?',
        [register.body.id],
      )) as Array<Record<string, unknown>>;
      expect(sessions).toHaveLength(1);
      expect(sessions[0].revoked_at).not.toBeNull();

      await request(server())
        .get('/api/auth/me')
        .set('Cookie', cookie)
        .expect(401);

      await request(server())
        .post('/api/auth/logout')
        .set('Cookie', cookie)
        .expect(401);

      await request(server()).post('/api/auth/logout').expect(401);
    });
  });
});
