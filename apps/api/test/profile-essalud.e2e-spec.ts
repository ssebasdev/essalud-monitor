import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { User } from '../src/entities/user.entity';
import { PasswordService } from '../src/security/password.service';
import { TokenEncryptionService } from '../src/security/token-encryption.service';
import {
  DEFAULT_ACCESS_TOKEN,
  DEFAULT_DNI,
  DEFAULT_REFRESH_TOKEN,
  extractSessionCookie,
  validRegisterPayload,
} from './helpers/fixtures';
import { createTestApp, TestAppContext } from './helpers/test-app';

const ADMIN_DNI = '00000030';
const ADMIN_PASSWORD = 'AdminSecreta123!';

describe('Perfil EsSalud y revinculación (e2e)', () => {
  let ctx: TestAppContext;
  let encryption: TokenEncryptionService;

  beforeAll(async () => {
    ctx = await createTestApp();
    encryption = ctx.app.get(TokenEncryptionService);
  });

  afterAll(async () => {
    await ctx.close();
  });

  beforeEach(async () => {
    await ctx.dataSource.query('DELETE FROM users');
  });

  const server = () => ctx.app.getHttpServer();

  async function registerUser(): Promise<{ id: string; cookie: string }> {
    const response = await request(server())
      .post('/api/auth/register')
      .send(validRegisterPayload())
      .expect(201);
    return {
      id: response.body.id as string,
      cookie: extractSessionCookie(response),
    };
  }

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

  async function insertWatch(userId: string, id: string): Promise<void> {
    await ctx.dataSource.query(
      `INSERT INTO watches
         (id, user_id, cod_servicio_hosp, cod_act_sub_act, cod_turno_deseado, enabled)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [id, userId, `SERV-${id}`, 'ACT-1', '0', 1],
    );
  }

  async function seedCache(userId: string): Promise<string> {
    const cached = JSON.stringify([
      { codServicioHosp: 'S1', desServicioHosp: 'Serv', activities: [] },
    ]);
    const fetchedAt = '2026-01-02T03:04:05.000Z';
    await ctx.dataSource.query(
      `UPDATE essalud_profiles
          SET specialties_json = ?, specialties_fetched_at = ?, specialties_error = NULL
        WHERE user_id = ?`,
      [cached, fetchedAt, userId],
    );
    return cached;
  }

  async function watchCount(userId: string): Promise<number> {
    const rows = (await ctx.dataSource.query(
      'SELECT COUNT(*) AS count FROM watches WHERE user_id = ?',
      [userId],
    )) as Array<{ count: number }>;
    return rows[0].count;
  }

  it('GET /api/me/profile devuelve la forma del contrato sin tokens', async () => {
    const user = await registerUser();

    const response = await request(server())
      .get('/api/me/profile')
      .set('Cookie', user.cookie)
      .expect(200);

    expect(Object.keys(response.body).sort()).toEqual(
      [
        'linked',
        'codCentro',
        'desCentro',
        'nombreCompleto',
        'tipoDocumento',
        'numeroDocumento',
        'tokenStatus',
        'tokenError',
        'tokenExpiresAt',
        'tokenUpdatedAt',
        'specialtiesFetchedAt',
        'specialtiesError',
        'specialtiesCached',
        'telegramChatId',
        'telegramGlobalFallback',
        'updatedAt',
      ].sort(),
    );
    expect(response.body.linked).toBe(true);
    expect(response.body.codCentro).toBe('409');
    expect(response.body.desCentro).toBe('CAP III Metropolitano');
    expect(response.body.nombreCompleto).toBe('PERSONA DE PRUEBA');
    expect(response.body.tipoDocumento).toBe('1');
    expect(response.body.numeroDocumento).toBe(DEFAULT_DNI);
    expect(response.body.tokenStatus).toBe('valid');
    expect(response.body.tokenError).toBeNull();
    expect(typeof response.body.tokenExpiresAt).toBe('string');
    expect(typeof response.body.tokenUpdatedAt).toBe('string');
    expect(response.body.specialtiesCached).toBe(false);
    expect(response.body.telegramChatId).toBeNull();
    expect(response.body.telegramGlobalFallback).toBe(false);
    expect(typeof response.body.updatedAt).toBe('string');

    const bodyText = JSON.stringify(response.body);
    expect(bodyText).not.toContain(DEFAULT_ACCESS_TOKEN);
    expect(bodyText).not.toContain(DEFAULT_REFRESH_TOKEN);
    expect(bodyText).not.toContain('_enc');
  });

  it('PUT con el mismo centro conserva monitoreos y caché, y cifra los tokens nuevos', async () => {
    const user = await registerUser();
    await insertWatch(user.id, 'watch-1');
    await insertWatch(user.id, 'watch-2');
    const cached = await seedCache(user.id);

    const newAccess = 'nuevo-access-token-111';
    const newRefresh = 'nuevo-refresh-token-222';

    const response = await request(server())
      .put('/api/me/essalud')
      .set('Cookie', user.cookie)
      .send({
        essaludLogin: {
          codCentro: '409',
          tipoDocumento: '1',
          numeroDocumento: DEFAULT_DNI,
          accessToken: newAccess,
          refreshToken: newRefresh,
          expiresIn: 600,
        },
      })
      .expect(200);

    expect(response.body.codCentro).toBe('409');
    expect(response.body.tokenStatus).toBe('valid');
    expect(response.body.tokenError).toBeNull();
    expect(response.body.specialtiesCached).toBe(true);
    expect(response.body.specialtiesFetchedAt).toBe('2026-01-02T03:04:05.000Z');

    const bodyText = JSON.stringify(response.body);
    expect(bodyText).not.toContain(newAccess);
    expect(bodyText).not.toContain(newRefresh);

    expect(await watchCount(user.id)).toBe(2);
    const profiles = (await ctx.dataSource.query(
      'SELECT * FROM essalud_profiles WHERE user_id = ?',
      [user.id],
    )) as Array<Record<string, unknown>>;
    expect(profiles[0].specialties_json).toBe(cached);
    expect(profiles[0].specialties_fetched_at).toBe('2026-01-02T03:04:05.000Z');
    expect(profiles[0].access_token_enc).not.toContain(newAccess);
    expect(profiles[0].refresh_token_enc).not.toContain(newRefresh);
    expect(encryption.decrypt(String(profiles[0].access_token_enc))).toBe(
      newAccess,
    );
    expect(encryption.decrypt(String(profiles[0].refresh_token_enc))).toBe(
      newRefresh,
    );
    expect(
      Date.parse(String(profiles[0].token_expires_at)) -
        Date.parse(String(profiles[0].token_updated_at)),
    ).toBe(600 * 1000);
  });

  it('PUT con centro distinto elimina watches y limpia la caché de especialidades', async () => {
    const user = await registerUser();
    await insertWatch(user.id, 'watch-1');
    await insertWatch(user.id, 'watch-2');
    await seedCache(user.id);

    const response = await request(server())
      .put('/api/me/essalud')
      .set('Cookie', user.cookie)
      .send({
        essaludLogin: {
          codCentro: '500',
          desCentro: 'Hospital Nuevo',
          nombreCompleto: 'PERSONA ACTUALIZADA',
          tipoDocumento: '1',
          numeroDocumento: DEFAULT_DNI,
          accessToken: DEFAULT_ACCESS_TOKEN,
          refreshToken: DEFAULT_REFRESH_TOKEN,
          expiresIn: 3600,
        },
      })
      .expect(200);

    expect(response.body.codCentro).toBe('500');
    expect(response.body.desCentro).toBe('Hospital Nuevo');
    expect(response.body.nombreCompleto).toBe('PERSONA ACTUALIZADA');
    expect(response.body.specialtiesCached).toBe(false);
    expect(response.body.specialtiesFetchedAt).toBeNull();
    expect(response.body.specialtiesError).toBeNull();

    expect(await watchCount(user.id)).toBe(0);
    const profiles = (await ctx.dataSource.query(
      'SELECT specialties_json, specialties_fetched_at, specialties_error FROM essalud_profiles WHERE user_id = ?',
      [user.id],
    )) as Array<Record<string, unknown>>;
    expect(profiles[0].specialties_json).toBeNull();
    expect(profiles[0].specialties_fetched_at).toBeNull();
    expect(profiles[0].specialties_error).toBeNull();
  });

  it('acepta el JSON completo en PUT y valida documento, campos y forma del body', async () => {
    const user = await registerUser();

    const fullResponse = await request(server())
      .put('/api/me/essalud')
      .set('Cookie', user.cookie)
      .send({
        essaludLogin: {
          codResult: 1,
          data: {
            successLogin: true,
            paciente: {
              codCentro: '409',
              tipoDocumento: '1',
              numeroDocumento: DEFAULT_DNI,
              extraPii: 'NO-DEBE-PERSISTIR',
            },
            credenciales: {
              tipo_documento: '1',
              numero_documento: DEFAULT_DNI,
              access_token: 'access-json-completo',
              refresh_token: 'refresh-json-completo',
              expires_in: '1200',
              extra: 'NO-DEBE-PERSISTIR',
            },
          },
        },
      })
      .expect(200);
    expect(fullResponse.body.linked).toBe(true);
    expect(fullResponse.body.tokenStatus).toBe('valid');

    const profileRow = (await ctx.dataSource.query(
      'SELECT * FROM essalud_profiles WHERE user_id = ?',
      [user.id],
    )) as Array<Record<string, unknown>>;
    const serialized = JSON.stringify(profileRow[0]);
    expect(serialized).not.toContain('NO-DEBE-PERSISTIR');
    expect(encryption.decrypt(String(profileRow[0].access_token_enc))).toBe(
      'access-json-completo',
    );

    const mismatch = await request(server())
      .put('/api/me/essalud')
      .set('Cookie', user.cookie)
      .send({
        essaludLogin: {
          codCentro: '409',
          tipoDocumento: '1',
          numeroDocumento: '00000040',
          accessToken: 'a',
          refreshToken: 'r',
          expiresIn: 60,
        },
      })
      .expect(400);
    expect(mismatch.body.message).toMatch(/documento/i);

    await request(server())
      .put('/api/me/essalud')
      .set('Cookie', user.cookie)
      .send({
        essaludLogin: {
          codCentro: '409',
          tipoDocumento: '1',
          numeroDocumento: DEFAULT_DNI,
          accessToken: 'a',
          refreshToken: 'r',
          expiresIn: 60,
          role: 'admin',
        },
      })
      .expect(400);

    await request(server())
      .put('/api/me/essalud')
      .set('Cookie', user.cookie)
      .send({})
      .expect(400);
  });

  it('protege /api/me/** con sesión y rol user (admin 403, sin sesión 401)', async () => {
    const user = await registerUser();
    const adminCookie = await loginAdmin();

    expect(user.id).toBeTruthy();

    await request(server()).get('/api/me/profile').expect(401);
    await request(server()).put('/api/me/essalud').send({}).expect(401);
    await request(server()).get('/api/me/specialties').expect(401);

    await request(server())
      .get('/api/me/profile')
      .set('Cookie', adminCookie)
      .expect(403);
    await request(server())
      .put('/api/me/essalud')
      .set('Cookie', adminCookie)
      .send({ essaludLogin: {} })
      .expect(403);
    await request(server())
      .get('/api/me/specialties')
      .set('Cookie', adminCookie)
      .expect(403);
  });
});
