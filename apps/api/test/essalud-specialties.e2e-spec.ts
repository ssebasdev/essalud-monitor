import request from 'supertest';
import { TokenEncryptionService } from '../src/security/token-encryption.service';
import {
  DEFAULT_ACCESS_TOKEN,
  DEFAULT_DNI,
  DEFAULT_REFRESH_TOKEN,
  extractSessionCookie,
  validRegisterPayload,
} from './helpers/fixtures';
import {
  MockEsSaludHandler,
  MockEsSaludRequest,
  startMockEsSalud,
} from './helpers/mock-essalud-server';
import { createTestApp, TestAppContext } from './helpers/test-app';

const NORMALIZED_SPECIALTIES = [
  {
    codServicioHosp: 'S1',
    desServicioHosp: 'Servicio Uno',
    activities: [
      {
        codActSubAct: 'A1',
        desActHosp: 'Actividad 1',
        desSubActHosp: 'Sub 1',
        shifts: [
          { codTurnoDeseado: '0', desTurnoDeseado: 'Cualquier turno' },
          { codTurnoDeseado: '1', desTurnoDeseado: 'Mañana' },
          { codTurnoDeseado: '2', desTurnoDeseado: 'Tarde' },
          { codTurnoDeseado: '3', desTurnoDeseado: 'Noche' },
        ],
      },
    ],
  },
  {
    codServicioHosp: 'S2',
    desServicioHosp: 'Servicio Dos',
    activities: [
      {
        codActSubAct: 'A2',
        desActHosp: 'Actividad 2',
        desSubActHosp: 'Sub 2',
        shifts: [
          { codTurnoDeseado: '0', desTurnoDeseado: 'Cualquier turno' },
          { codTurnoDeseado: '1', desTurnoDeseado: 'Mañana' },
          { codTurnoDeseado: '2', desTurnoDeseado: 'Tarde' },
          { codTurnoDeseado: '3', desTurnoDeseado: 'Noche' },
        ],
      },
    ],
  },
];

const PARAMETRO_SUCCESS_BODY = {
  codError: 0,
  desError: '',
  vDataItem: {
    dataParmFechaDeseada: '2026-01-01',
    dataParmServicioHosp: [
      {
        codServicioHosp: 'S1',
        desServicioHosp: 'Servicio Uno',
        vdataActSubAct: [
          {
            codActSubAct: 'A1',
            desActHosp: 'Actividad 1',
            desSubActHosp: 'Sub 1',
          },
          {
            codActSubAct: 'A1',
            desActHosp: 'Duplicada',
            desSubActHosp: 'Duplicada',
          },
          { codActSubAct: '', desActHosp: 'Vacía', desSubActHosp: 'Vacía' },
        ],
      },
      {
        codServicioHosp: 'S2',
        desServicioHosp: 'Servicio Dos',
        vDataActSubAct: [
          { codActSubAct: 'A2', desActHosp: 'Actividad 2', desSubActHosp: 'Sub 2' },
        ],
      },
      { codServicioHosp: 'S1', desServicioHosp: 'Duplicado', vdataActSubAct: [] },
      { codServicioHosp: '  ', desServicioHosp: 'Sin código', vdataActSubAct: [] },
    ],
  },
};

const RETOKEN_SUCCESS_BODY = {
  token_type: 'Bearer',
  expires_in: 3600,
  scope: 'read',
  tipo_documento: '1',
  numero_documento: DEFAULT_DNI,
  access_token: 'new-access-token',
  refresh_token: 'new-refresh-token',
  jti: 'jti-1',
};

describe('EsSalud: especialidades, cliente HTTP y tokens (e2e)', () => {
  let ctx: TestAppContext;
  let encryption: TokenEncryptionService;
  let mock: Awaited<ReturnType<typeof startMockEsSalud>>;
  let handler: MockEsSaludHandler;

  const defaultHandler: MockEsSaludHandler = (req) => {
    if (req.path === '/parametroSolicitud') {
      return { status: 200, body: PARAMETRO_SUCCESS_BODY };
    }
    if (req.path === '/retoken') {
      return { status: 200, body: RETOKEN_SUCCESS_BODY };
    }
    return { status: 404, body: { message: 'not found' } };
  };

  beforeAll(async () => {
    handler = defaultHandler;
    mock = await startMockEsSalud((req) => handler(req));
    ctx = await createTestApp({
      env: {
        ESSALUD_BASE_URL: mock.baseUrl,
        REQUEST_TIMEOUT_MS: '800',
        REQUEST_SPACING_MS: '0',
        ESSALUD_ORIGIN: 'https://web.essalud.test',
        ESSALUD_REFERER: 'https://web.essalud.test/monitor',
      },
    });
    encryption = ctx.app.get(TokenEncryptionService);
  });

  afterAll(async () => {
    await ctx.close();
    await mock.close();
  });

  beforeEach(async () => {
    await ctx.dataSource.query('DELETE FROM users');
    mock.requests.length = 0;
    handler = defaultHandler;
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

  async function setTokenExpiry(userId: string, iso: string): Promise<void> {
    await ctx.dataSource.query(
      'UPDATE essalud_profiles SET token_expires_at = ? WHERE user_id = ?',
      [iso, userId],
    );
  }

  async function readProfile(userId: string): Promise<Record<string, unknown>> {
    const rows = (await ctx.dataSource.query(
      'SELECT * FROM essalud_profiles WHERE user_id = ?',
      [userId],
    )) as Array<Record<string, unknown>>;
    return rows[0];
  }

  function paths(): string[] {
    return mock.requests.map((req) => req.path);
  }

  it('GET /api/me/specialties llama a EsSalud con el body y cabeceras correctos, normaliza y cachea', async () => {
    const user = await registerUser();

    const first = await request(server())
      .get('/api/me/specialties')
      .set('Cookie', user.cookie)
      .expect(200);

    expect(first.body.codCentro).toBe('409');
    expect(first.body.fromCache).toBe(false);
    expect(Number.isFinite(Date.parse(first.body.fetchedAt))).toBe(true);
    expect(first.body.specialties).toEqual(NORMALIZED_SPECIALTIES);

    expect(mock.requests).toHaveLength(1);
    const req = mock.requests[0];
    expect(req.method).toBe('POST');
    expect(req.path).toBe('/parametroSolicitud');
    expect(req.body).toEqual({ codCentro: '409' });
    expect(Object.keys(req.body as Record<string, unknown>)).toEqual([
      'codCentro',
    ]);
    expect(req.headers.authorization).toBe(`Bearer ${DEFAULT_ACCESS_TOKEN}`);
    expect(req.headers['content-type']).toMatch(/application\/json/);
    expect(req.headers['x-app-platform']).toBe('web');
    expect(req.headers['x-device-id']).toBe('essalud-monitor-local');
    expect(req.headers.origin).toBe('https://web.essalud.test');
    expect(req.headers.referer).toBe('https://web.essalud.test/monitor');

    const bodyText = JSON.stringify(first.body);
    expect(bodyText).not.toContain(DEFAULT_ACCESS_TOKEN);
    expect(bodyText).not.toContain(DEFAULT_REFRESH_TOKEN);

    const profile = await readProfile(user.id);
    expect(profile.specialties_json).toBe(
      JSON.stringify(NORMALIZED_SPECIALTIES),
    );
    expect(typeof profile.specialties_fetched_at).toBe('string');
    expect(profile.specialties_error).toBeNull();

    const second = await request(server())
      .get('/api/me/specialties')
      .set('Cookie', user.cookie)
      .expect(200);
    expect(second.body.fromCache).toBe(true);
    expect(second.body.specialties).toEqual(NORMALIZED_SPECIALTIES);
    expect(second.body.fetchedAt).toBe(first.body.fetchedAt);
    expect(mock.requests).toHaveLength(1);

    const refreshed = await request(server())
      .get('/api/me/specialties')
      .query({ refresh: 'true' })
      .set('Cookie', user.cookie)
      .expect(200);
    expect(refreshed.body.fromCache).toBe(false);
    expect(mock.requests).toHaveLength(2);
  });

  it('renueva proactivamente cuando el token vence en ≤ 60 s y retoken no lleva Bearer', async () => {
    const user = await registerUser();
    await setTokenExpiry(user.id, new Date(Date.now() + 30_000).toISOString());

    const response = await request(server())
      .get('/api/me/specialties')
      .query({ refresh: 'true' })
      .set('Cookie', user.cookie)
      .expect(200);

    expect(response.body.fromCache).toBe(false);
    expect(paths()).toEqual(['/retoken', '/parametroSolicitud']);

    const retokenRequest: MockEsSaludRequest = mock.requests[0];
    expect(retokenRequest.headers.authorization).toBeUndefined();
    expect(retokenRequest.body).toEqual({
      refresh_token: DEFAULT_REFRESH_TOKEN,
    });
    expect(retokenRequest.headers['content-type']).toMatch(/application\/json/);
    expect(retokenRequest.headers['x-app-platform']).toBe('web');
    expect(retokenRequest.headers['x-device-id']).toBe(
      'essalud-monitor-local',
    );

    const parametroRequest = mock.requests[1];
    expect(parametroRequest.headers.authorization).toBe(
      'Bearer new-access-token',
    );
    expect(parametroRequest.body).toEqual({ codCentro: '409' });

    const profile = await readProfile(user.id);
    expect(encryption.decrypt(String(profile.access_token_enc))).toBe(
      'new-access-token',
    );
    expect(encryption.decrypt(String(profile.refresh_token_enc))).toBe(
      'new-refresh-token',
    );
    expect(profile.token_status).toBe('valid');
    expect(profile.token_error).toBeNull();
    expect(
      Date.parse(String(profile.token_expires_at)) -
        Date.parse(String(profile.token_updated_at)),
    ).toBe(3600 * 1000);
  });

  it('renueva reactivamente una sola vez ante HTTP 401', async () => {
    const user = await registerUser();
    await setTokenExpiry(
      user.id,
      new Date(Date.now() + 3600_000).toISOString(),
    );

    let parametroCalls = 0;
    handler = (req) => {
      if (req.path === '/parametroSolicitud') {
        parametroCalls += 1;
        if (parametroCalls === 1) {
          return { status: 401, body: { message: 'no autorizado' } };
        }
        return { status: 200, body: PARAMETRO_SUCCESS_BODY };
      }
      if (req.path === '/retoken') {
        return { status: 200, body: RETOKEN_SUCCESS_BODY };
      }
      return { status: 404, body: {} };
    };

    const response = await request(server())
      .get('/api/me/specialties')
      .query({ refresh: 'true' })
      .set('Cookie', user.cookie)
      .expect(200);

    expect(response.body.fromCache).toBe(false);
    expect(paths()).toEqual([
      '/parametroSolicitud',
      '/retoken',
      '/parametroSolicitud',
    ]);
    expect(mock.requests[0].headers.authorization).toBe(
      `Bearer ${DEFAULT_ACCESS_TOKEN}`,
    );
    expect(mock.requests[1].headers.authorization).toBeUndefined();
    expect(mock.requests[1].body).toEqual({
      refresh_token: DEFAULT_REFRESH_TOKEN,
    });
    expect(mock.requests[2].headers.authorization).toBe(
      'Bearer new-access-token',
    );

    const profile = await readProfile(user.id);
    expect(profile.token_status).toBe('valid');
    expect(encryption.decrypt(String(profile.access_token_enc))).toBe(
      'new-access-token',
    );
  });

  it('marca expired y devuelve 502 si retoken falla por autenticación', async () => {
    const user = await registerUser();
    await setTokenExpiry(
      user.id,
      new Date(Date.now() + 3600_000).toISOString(),
    );

    handler = (req) => {
      if (req.path === '/parametroSolicitud') {
        return { status: 401, body: { message: 'no autorizado' } };
      }
      if (req.path === '/retoken') {
        return { status: 401, body: { message: 'refresh inválido' } };
      }
      return { status: 404, body: {} };
    };

    const response = await request(server())
      .get('/api/me/specialties')
      .set('Cookie', user.cookie)
      .expect(502);

    expect(typeof response.body.message).toBe('string');
    expect(response.body.message.length).toBeGreaterThan(0);
    expect(JSON.stringify(response.body)).not.toContain(DEFAULT_ACCESS_TOKEN);
    expect(JSON.stringify(response.body)).not.toContain(DEFAULT_REFRESH_TOKEN);
    expect(paths()).toEqual(['/parametroSolicitud', '/retoken']);

    const profile = await readProfile(user.id);
    expect(profile.token_status).toBe('expired');
    expect(typeof profile.token_error).toBe('string');
    expect(String(profile.token_error)).not.toContain(DEFAULT_ACCESS_TOKEN);
    expect(String(profile.token_error)).not.toContain(DEFAULT_REFRESH_TOKEN);
  });

  it('marca expired y devuelve 502 si el reintento tras renovar vuelve a dar 401', async () => {
    const user = await registerUser();
    await setTokenExpiry(
      user.id,
      new Date(Date.now() + 3600_000).toISOString(),
    );

    handler = (req) => {
      if (req.path === '/parametroSolicitud') {
        return { status: 401, body: { message: 'no autorizado' } };
      }
      if (req.path === '/retoken') {
        return { status: 200, body: RETOKEN_SUCCESS_BODY };
      }
      return { status: 404, body: {} };
    };

    await request(server())
      .get('/api/me/specialties')
      .set('Cookie', user.cookie)
      .expect(502);

    expect(paths()).toEqual([
      '/parametroSolicitud',
      '/retoken',
      '/parametroSolicitud',
    ]);
    const retokenRequests = mock.requests.filter(
      (req) => req.path === '/retoken',
    );
    expect(retokenRequests).toHaveLength(1);

    const profile = await readProfile(user.id);
    expect(profile.token_status).toBe('expired');
    expect(typeof profile.token_error).toBe('string');
  });

  it('marca error y devuelve 502 ante un fallo inesperado de retoken', async () => {
    const user = await registerUser();
    await setTokenExpiry(
      user.id,
      new Date(Date.now() - 1000).toISOString(),
    );

    handler = (req) => {
      if (req.path === '/retoken') {
        return { status: 500, body: { message: 'error interno' } };
      }
      return { status: 200, body: PARAMETRO_SUCCESS_BODY };
    };

    const response = await request(server())
      .get('/api/me/specialties')
      .set('Cookie', user.cookie)
      .expect(502);

    expect(response.body.statusCode).toBe(502);
    expect(JSON.stringify(response.body)).not.toContain(DEFAULT_ACCESS_TOKEN);

    const profile = await readProfile(user.id);
    expect(profile.token_status).toBe('error');
    expect(typeof profile.token_error).toBe('string');
    expect(profile.specialties_error).not.toBeNull();
  });

  it('traduce timeout de red a 502 con mensaje legible y guarda specialties_error', async () => {
    const user = await registerUser();
    await setTokenExpiry(
      user.id,
      new Date(Date.now() - 1000).toISOString(),
    );

    handler = (req) => {
      if (req.path === '/retoken') {
        return {
          status: 200,
          body: RETOKEN_SUCCESS_BODY,
          delayMs: 1500,
        };
      }
      return { status: 200, body: PARAMETRO_SUCCESS_BODY };
    };

    const response = await request(server())
      .get('/api/me/specialties')
      .set('Cookie', user.cookie)
      .expect(502);

    expect(response.body.statusCode).toBe(502);
    expect(response.body.message).toMatch(/tiempo/i);
    expect(JSON.stringify(response.body)).not.toContain(DEFAULT_ACCESS_TOKEN);

    const profile = await readProfile(user.id);
    expect(profile.token_status).toBe('error');
    expect(typeof profile.specialties_error).toBe('string');
    expect(String(profile.specialties_error)).toMatch(/tiempo/i);
  });

  it('interpreta codError no exitoso como 502 seguro y guarda specialties_error', async () => {
    const user = await registerUser();

    handler = (req) => {
      if (req.path === '/parametroSolicitud') {
        return {
          status: 200,
          body: { codError: '1', desError: 'Servicio temporalmente caído' },
        };
      }
      return { status: 200, body: PARAMETRO_SUCCESS_BODY };
    };

    const response = await request(server())
      .get('/api/me/specialties')
      .set('Cookie', user.cookie)
      .expect(502);

    expect(response.body.statusCode).toBe(502);
    expect(typeof response.body.message).toBe('string');

    const profile = await readProfile(user.id);
    expect(profile.specialties_error).toBe('Servicio temporalmente caído');
    expect(profile.specialties_json).toBeNull();
  });

  it('devuelve 409 si el usuario no tiene perfil vinculado', async () => {
    const user = await registerUser();
    await ctx.dataSource.query('DELETE FROM essalud_profiles WHERE user_id = ?', [
      user.id,
    ]);

    const response = await request(server())
      .get('/api/me/specialties')
      .set('Cookie', user.cookie)
      .expect(409);
    expect(response.body.statusCode).toBe(409);
    expect(mock.requests).toHaveLength(0);

    const profile = await request(server())
      .get('/api/me/profile')
      .set('Cookie', user.cookie)
      .expect(200);
    expect(profile.body.linked).toBe(false);
    expect(profile.body.tokenStatus).toBe('unlinked');
  });
});
