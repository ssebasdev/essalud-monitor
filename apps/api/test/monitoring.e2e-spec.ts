import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { CheckLockService } from '../src/monitoring/check-lock.service';
import { SchedulerService } from '../src/monitoring/scheduler.service';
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
import {
  MockEsSaludHandler,
  MockEsSaludRequest,
  MockEsSaludResponse,
  startMockEsSalud,
} from './helpers/mock-essalud-server';
import { createTestApp, TestAppContext } from './helpers/test-app';

const ADMIN_DNI = '00000030';
const ADMIN_PASSWORD = 'AdminSecreta123!';
const SECOND_DNI = '00000020';

const CATALOG_BODY = {
  codError: 0,
  desError: '',
  vDataItem: {
    dataParmFechaDeseada: '2026-01-01',
    dataParmServicioHosp: [
      {
        codServicioHosp: 'S1',
        desServicioHosp: 'Cardiología',
        vdataActSubAct: [
          {
            codActSubAct: 'A1',
            desActHosp: 'Consulta Externa',
            desSubActHosp: 'Primera Vez',
          },
        ],
      },
      {
        codServicioHosp: 'S2',
        desServicioHosp: 'Traumatología',
        vDataActSubAct: [
          {
            codActSubAct: 'A2',
            desActHosp: 'Consulta Trauma',
            desSubActHosp: 'Seguimiento',
          },
        ],
      },
    ],
  },
};

const RETOKEN_BODY = {
  token_type: 'Bearer',
  expires_in: 3600,
  scope: 'read',
  tipo_documento: '1',
  numero_documento: DEFAULT_DNI,
  access_token: 'renewed-access-token',
  refresh_token: 'renewed-refresh-token',
  jti: 'jti-renewed',
};

interface AvailabilityOptions {
  cupos: number[];
  fecha?: string;
  horaBase?: string;
  codRel?: string;
}

function availabilityBody(options: AvailabilityOptions): Record<string, unknown> {
  const codRel = options.codRel ?? 'REL-1';
  return {
    codError: 0,
    desError: '',
    vDataItem: [
      {
        codRel,
        codActividad: 'ACT-1',
        codSubActividad: 'SUB-1',
        codProgAsis: 'PAS-1',
        consultorio: 'C-101',
        fechaCitaProg: options.fecha ?? '2026-03-01',
        turnoIni: '08:00',
        turnoFin: '12:00',
        vCupoDisp: options.cupos.map((nroCupo, index) => ({
          hora: `${options.horaBase ?? '08'}:${String(30 + index * 10).padStart(2, '0')}`,
          nroCupo,
        })),
      },
    ],
    vDataProfAsis: [
      {
        codRel,
        apeNomProf: 'DRA. PEREZ',
        desServHosp: 'Cardiología',
        desActHosp: 'Consulta Externa',
        desSubActHosp: 'Primera Vez',
        progServir: 'PROG-1',
      },
    ],
  };
}

function emptyAvailabilityBody(): Record<string, unknown> {
  return { codError: 0, desError: '', vDataItem: [], vDataProfAsis: [] };
}

describe('Monitoreo, horarios, bloqueo y scheduler (e2e)', () => {
  let ctx: TestAppContext;
  let mock: Awaited<ReturnType<typeof startMockEsSalud>>;
  let programacionHandler: (req: MockEsSaludRequest) => MockEsSaludResponse;
  let encryption: TokenEncryptionService;

  const defaultHandler: MockEsSaludHandler = (req) => {
    if (req.path === '/parametroSolicitud') {
      return { status: 200, body: CATALOG_BODY };
    }
    if (req.path === '/retoken') {
      return { status: 200, body: RETOKEN_BODY };
    }
    if (req.path === '/programacionDisponible') {
      return programacionHandler(req);
    }
    return { status: 404, body: { message: 'not found' } };
  };

  beforeAll(async () => {
    programacionHandler = () => ({
      status: 200,
      body: availabilityBody({ cupos: [1] }),
    });
    mock = await startMockEsSalud((req) => defaultHandler(req));
    ctx = await createTestApp({
      env: {
        ESSALUD_BASE_URL: mock.baseUrl,
        REQUEST_TIMEOUT_MS: '1500',
        REQUEST_SPACING_MS: '0',
        TELEGRAM_BOT_TOKEN: '',
        TELEGRAM_CHAT_ID: '',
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
    programacionHandler = () => ({
      status: 200,
      body: availabilityBody({ cupos: [1] }),
    });
  });

  const server = () => ctx.app.getHttpServer();

  async function registerUser(
    dni: string = DEFAULT_DNI,
  ): Promise<{ id: string; cookie: string }> {
    const payload = validRegisterPayload();
    payload.dni = dni;
    payload.essaludLogin.numeroDocumento = dni;
    const response = await request(server())
      .post('/api/auth/register')
      .send(payload)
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

  async function createWatch(
    cookie: string,
    codServicioHosp = 'S1',
    codActSubAct = 'A1',
    codTurnoDeseado = '1',
  ): Promise<Record<string, unknown>> {
    const response = await request(server())
      .post('/api/me/watches')
      .set('Cookie', cookie)
      .send({ codServicioHosp, codActSubAct, codTurnoDeseado })
      .expect(201);
    return response.body as Record<string, unknown>;
  }

  async function checkNow(
    cookie: string,
    watchId?: string,
  ): Promise<Record<string, unknown>> {
    const req = request(server())
      .post('/api/me/check')
      .set('Cookie', cookie);
    const response = await (watchId === undefined
      ? req.send({})
      : req.send({ watchId })
    ).expect(200);
    return response.body as Record<string, unknown>;
  }

  async function queryRows<T = Record<string, unknown>>(
    sql: string,
    params: unknown[] = [],
  ): Promise<T[]> {
    return ctx.dataSource.query(sql, params) as Promise<T[]>;
  }

  async function countRows(table: string, userId: string): Promise<number> {
    const rows = await queryRows<{ count: number }>(
      `SELECT COUNT(*) AS count FROM ${table} WHERE user_id = ?`,
      [userId],
    );
    return rows[0].count;
  }

  async function countDeliveriesForUser(userId: string): Promise<number> {
    const rows = await queryRows<{ count: number }>(
      `SELECT COUNT(*) AS count
         FROM telegram_deliveries d
         INNER JOIN notifications n ON n.id = d.notification_id
        WHERE n.user_id = ?`,
      [userId],
    );
    return rows[0].count;
  }

  async function programacionPaths(): Promise<string[]> {
    return mock.requests
      .filter((req) => req.path === '/programacionDisponible')
      .map((req) => String((req.body as { codServicioHosp?: unknown }).codServicioHosp));
  }

  it('crea un watch sincronizando catálogo, copia descripciones y valida duplicados y DTO', async () => {
    const user = await registerUser();

    const created = await request(server())
      .post('/api/me/watches')
      .set('Cookie', user.cookie)
      .send({
        codServicioHosp: 'S1',
        codActSubAct: 'A1',
        codTurnoDeseado: '2',
      })
      .expect(201);

    expect(created.body).toMatchObject({
      codServicioHosp: 'S1',
      desServicioHosp: 'Cardiología',
      codActSubAct: 'A1',
      desActHosp: 'Consulta Externa',
      desSubActHosp: 'Primera Vez',
      codTurnoDeseado: '2',
      desTurnoDeseado: 'Tarde',
      enabled: true,
      availability: null,
      lastStatus: null,
      lastCheckedAt: null,
      lastAvailableAt: null,
      lastNotifiedAt: null,
    });
    expect(typeof created.body.id).toBe('string');
    expect(typeof created.body.createdAt).toBe('string');

    const catalogCalls = mock.requests.filter(
      (req) => req.path === '/parametroSolicitud',
    );
    expect(catalogCalls).toHaveLength(1);
    expect(catalogCalls[0].body).toEqual({ codCentro: '409' });
    expect(catalogCalls[0].headers.authorization).toBe(
      `Bearer ${DEFAULT_ACCESS_TOKEN}`,
    );

    const listed = await request(server())
      .get('/api/me/watches')
      .set('Cookie', user.cookie)
      .expect(200);
    expect(listed.body.items).toHaveLength(1);
    expect(listed.body.items[0]).toEqual(created.body);

    await request(server())
      .post('/api/me/watches')
      .set('Cookie', user.cookie)
      .send({
        codServicioHosp: 'S1',
        codActSubAct: 'A1',
        codTurnoDeseado: '2',
      })
      .expect(409);

    await request(server())
      .post('/api/me/watches')
      .set('Cookie', user.cookie)
      .send({
        codServicioHosp: 'S1',
        codActSubAct: 'A1',
        codTurnoDeseado: '9',
      })
      .expect(400);

    await request(server())
      .post('/api/me/watches')
      .set('Cookie', user.cookie)
      .send({
        codServicioHosp: 'S1',
        codActSubAct: 'A1',
        codTurnoDeseado: '1',
        extra: 'no permitido',
      })
      .expect(400);

    await request(server())
      .post('/api/me/watches')
      .set('Cookie', user.cookie)
      .send({
        codServicioHosp: '   ',
        codActSubAct: 'A1',
        codTurnoDeseado: '1',
      })
      .expect(400);

    const beforeUnknown = mock.requests.filter(
      (req) => req.path === '/parametroSolicitud',
    ).length;
    const unknown = await request(server())
      .post('/api/me/watches')
      .set('Cookie', user.cookie)
      .send({
        codServicioHosp: 'S-NO-EXISTE',
        codActSubAct: 'A1',
        codTurnoDeseado: '1',
      })
      .expect(400);
    expect(String(unknown.body.message)).toMatch(/no existe|catálogo/i);
    const afterUnknown = mock.requests.filter(
      (req) => req.path === '/parametroSolicitud',
    ).length;
    expect(afterUnknown).toBe(beforeUnknown + 1);
  });

  it('aplica ownership en listar, editar, borrar, comprobar y programar; valida enabled', async () => {
    const userA = await registerUser();
    const userB = await registerUser(SECOND_DNI);
    const watch = await createWatch(userA.cookie);
    const watchId = watch.id as string;

    const listB = await request(server())
      .get('/api/me/watches')
      .set('Cookie', userB.cookie)
      .expect(200);
    expect(listB.body.items).toEqual([]);

    await request(server())
      .patch(`/api/me/watches/${watchId}`)
      .set('Cookie', userB.cookie)
      .send({ enabled: false })
      .expect(404);
    await request(server())
      .delete(`/api/me/watches/${watchId}`)
      .set('Cookie', userB.cookie)
      .expect(404);
    await request(server())
      .post('/api/me/check')
      .set('Cookie', userB.cookie)
      .send({ watchId })
      .expect(404);

    const patched = await request(server())
      .patch(`/api/me/watches/${watchId}`)
      .set('Cookie', userA.cookie)
      .send({ enabled: false })
      .expect(200);
    expect(patched.body.enabled).toBe(false);
    expect(typeof patched.body.enabled).toBe('boolean');

    const disabledCheck = await request(server())
      .post('/api/me/check')
      .set('Cookie', userA.cookie)
      .send({ watchId })
      .expect(400);
    expect(String(disabledCheck.body.message)).toMatch(/deshabilitado/i);

    await request(server())
      .patch(`/api/me/watches/${watchId}`)
      .set('Cookie', userA.cookie)
      .send({ enabled: 'false' })
      .expect(400);
    await request(server())
      .patch(`/api/me/watches/${watchId}`)
      .set('Cookie', userA.cookie)
      .send({ enabled: true, extra: 1 })
      .expect(400);

    await request(server())
      .patch(`/api/me/watches/${watchId}`)
      .set('Cookie', userA.cookie)
      .send({ enabled: true })
      .expect(200);

    await request(server())
      .post('/api/me/check')
      .set('Cookie', userA.cookie)
      .send({ watchId: randomUUID() })
      .expect(404);

    await request(server())
      .delete(`/api/me/watches/${watchId}`)
      .set('Cookie', userA.cookie)
      .expect(204);
    const afterDelete = await request(server())
      .get('/api/me/watches')
      .set('Cookie', userA.cookie)
      .expect(200);
    expect(afterDelete.body.items).toEqual([]);
    await request(server())
      .delete(`/api/me/watches/${watchId}`)
      .set('Cookie', userA.cookie)
      .expect(404);
  });

  it('protege las rutas /api/me/** y /api/events con sesión y rol user', async () => {
    const adminCookie = await loginAdmin();
    const cases: Array<{ run: () => request.Test }> = [
      { run: () => request(server()).get('/api/me/watches') },
      {
        run: () =>
          request(server()).post('/api/me/watches').send({
            codServicioHosp: 'S1',
            codActSubAct: 'A1',
            codTurnoDeseado: '1',
          }),
      },
      {
        run: () =>
          request(server())
            .patch(`/api/me/watches/${randomUUID()}`)
            .send({ enabled: true }),
      },
      {
        run: () =>
          request(server()).delete(`/api/me/watches/${randomUUID()}`),
      },
      {
        run: () => request(server()).post('/api/me/check').send({}),
      },
      { run: () => request(server()).get('/api/me/schedules') },
      { run: () => request(server()).get('/api/me/notifications') },
      { run: () => request(server()).get('/api/me/notifications/unread-count') },
      {
        run: () =>
          request(server()).post(`/api/me/notifications/${randomUUID()}/read`),
      },
      { run: () => request(server()).post('/api/me/notifications/read-all') },
      {
        run: () =>
          request(server()).post(
            `/api/me/notifications/${randomUUID()}/telegram/retry`,
          ),
      },
      {
        run: () =>
          request(server()).put('/api/me/telegram').send({ chatId: null }),
      },
      { run: () => request(server()).post('/api/me/telegram/test') },
      { run: () => request(server()).get('/api/events') },
    ];

    for (const testCase of cases) {
      const noSession = await testCase.run().expect(401);
      expect(noSession.body.statusCode).toBe(401);
      const admin = await testCase.run().set('Cookie', adminCookie).expect(403);
      expect(admin.body.statusCode).toBe(403);
    }
  });

  it('crea disponibilidad, no duplica con misma firma, limpia al desaparecer y vuelve a notificar al reaparecer o cambiar', async () => {
    const user = await registerUser();
    const watch = await createWatch(user.cookie);
    const watchId = watch.id as string;

    programacionHandler = () => ({
      status: 200,
      body: availabilityBody({ cupos: [1, 2] }),
    });
    const first = await checkNow(user.cookie);
    expect(first.checked).toBe(1);
    const firstResults = first.results as Array<Record<string, unknown>>;
    expect(firstResults).toHaveLength(1);
    expect(firstResults[0]).toMatchObject({
      watchId,
      status: 'ok',
      hasAvailability: true,
      newAvailability: true,
    });
    expect(typeof firstResults[0].notificationId).toBe('string');

    const records1 = await queryRows(
      'SELECT * FROM availability_records WHERE user_id = ?',
      [user.id],
    );
    expect(records1).toHaveLength(1);
    expect(records1[0].watch_id).toBe(watchId);
    expect(records1[0].cod_centro).toBe('409');
    expect(records1[0].total_cupos).toBe(3);
    const storedSlots = JSON.parse(String(records1[0].slots_json)) as unknown[];
    expect(storedSlots).toHaveLength(2);
    expect(storedSlots[0]).toMatchObject({
      codRel: 'REL-1',
      apeNomProf: 'DRA. PEREZ',
      desServHosp: 'Cardiología',
      nroCupo: 1,
    });
    const rawStored = JSON.parse(String(records1[0].raw_response_json)) as {
      codError: number;
      vDataItem: unknown[];
    };
    expect(rawStored.codError).toBe(0);
    expect(rawStored.vDataItem).toHaveLength(1);

    const notifications1 = await queryRows(
      'SELECT * FROM notifications WHERE user_id = ?',
      [user.id],
    );
    expect(notifications1).toHaveLength(1);
    expect(notifications1[0].type).toBe('appointment');
    expect(String(notifications1[0].title)).toContain('Cardiología');
    const bodyText = String(notifications1[0].body);
    expect(bodyText).toContain('PERSONA DE PRUEBA');
    expect(bodyText).toContain(DEFAULT_DNI);
    expect(bodyText).toContain('Cardiología');
    expect(bodyText).toContain('Consulta Externa');
    expect(bodyText).toContain('Cupos disponibles: 3');
    expect(bodyText).toContain('DRA. PEREZ');
    const dataJson = JSON.parse(String(notifications1[0].data_json)) as Record<
      string,
      unknown
    >;
    expect(dataJson).toMatchObject({
      watchId,
      availabilityRecordId: records1[0].id,
      codCentro: '409',
      signature: records1[0].signature,
      totalCupos: 3,
    });
    expect(Array.isArray(dataJson.slots)).toBe(true);

    const deliveries1 = await queryRows(
      'SELECT * FROM telegram_deliveries WHERE notification_id = ?',
      [notifications1[0].id as string],
    );
    expect(deliveries1).toHaveLength(1);
    expect(deliveries1[0]).toMatchObject({
      status: 'not_configured',
      attempts: 0,
      chat_id: '',
      error: 'Telegram no está configurado.',
      sent_at: null,
      telegram_message_id: null,
    });

    const watchRow1 = (
      await queryRows('SELECT * FROM watches WHERE id = ?', [watchId])
    )[0];
    expect(watchRow1.last_status).toBe('ok');
    expect(watchRow1.last_error).toBeNull();
    expect(watchRow1.available_signature).toBe(records1[0].signature);
    expect(watchRow1.availability_json).toBeTruthy();
    expect(typeof watchRow1.last_checked_at).toBe('string');
    expect(typeof watchRow1.last_available_at).toBe('string');
    expect(typeof watchRow1.last_notified_at).toBe('string');

    const listedWatch = await request(server())
      .get('/api/me/watches')
      .set('Cookie', user.cookie)
      .expect(200);
    expect(listedWatch.body.items[0].availability.totalCupos).toBe(3);
    expect(listedWatch.body.items[0].availability.slots).toHaveLength(2);
    expect(listedWatch.body.items[0].enabled).toBe(true);

    const notificationList = await request(server())
      .get('/api/me/notifications')
      .set('Cookie', user.cookie)
      .expect(200);
    expect(notificationList.body.total).toBe(1);
    expect(notificationList.body.items[0].telegram).toMatchObject({
      status: 'not_configured',
      chatId: null,
      attempts: 0,
    });

    const repeated = await checkNow(user.cookie);
    const repeatedResult = (repeated.results as Array<Record<string, unknown>>)[0];
    expect(repeatedResult).toMatchObject({
      status: 'ok',
      hasAvailability: true,
      newAvailability: false,
      notificationId: null,
    });
    expect(await countRows('availability_records', user.id)).toBe(1);
    expect(await countRows('notifications', user.id)).toBe(1);
    expect(await countDeliveriesForUser(user.id)).toBe(1);

    programacionHandler = () => ({
      status: 200,
      body: emptyAvailabilityBody(),
    });
    const gone = await checkNow(user.cookie);
    expect((gone.results as Array<Record<string, unknown>>)[0]).toMatchObject({
      status: 'ok',
      hasAvailability: false,
      newAvailability: false,
      notificationId: null,
    });
    const watchGone = (
      await queryRows('SELECT * FROM watches WHERE id = ?', [watchId])
    )[0];
    expect(watchGone.available_signature).toBeNull();
    expect(watchGone.availability_json).toBeNull();
    expect(await countRows('availability_records', user.id)).toBe(1);
    expect(await countRows('notifications', user.id)).toBe(1);

    programacionHandler = () => ({
      status: 200,
      body: availabilityBody({ cupos: [1, 2] }),
    });
    const back = await checkNow(user.cookie);
    const backResult = (back.results as Array<Record<string, unknown>>)[0];
    expect(backResult).toMatchObject({
      status: 'ok',
      hasAvailability: true,
      newAvailability: true,
    });
    expect(typeof backResult.notificationId).toBe('string');
    expect(await countRows('availability_records', user.id)).toBe(2);
    expect(await countRows('notifications', user.id)).toBe(2);

    programacionHandler = () => ({
      status: 200,
      body: availabilityBody({ cupos: [1, 2, 5] }),
    });
    const changed = await checkNow(user.cookie);
    expect(
      (changed.results as Array<Record<string, unknown>>)[0],
    ).toMatchObject({
      status: 'ok',
      hasAvailability: true,
      newAvailability: true,
    });
    expect(await countRows('availability_records', user.id)).toBe(3);
    expect(await countRows('notifications', user.id)).toBe(3);
  });

  it('aísla el fallo de un watch y no crea notificaciones de error repetitivas', async () => {
    const user = await registerUser();
    const watchFail = await createWatch(user.cookie, 'S1', 'A1', '1');
    const watchOk = await createWatch(user.cookie, 'S2', 'A2', '1');

    programacionHandler = (req) => {
      const body = req.body as { codServicioHosp?: string };
      if (body.codServicioHosp === 'S1') {
        return {
          status: 200,
          body: { codError: 500, desError: 'Servicio no disponible' },
        };
      }
      return { status: 200, body: availabilityBody({ cupos: [2] }) };
    };

    const response = await checkNow(user.cookie);
    expect(response.checked).toBe(2);
    const results = response.results as Array<Record<string, unknown>>;
    const failed = results.find((r) => r.watchId === watchFail.id);
    const succeeded = results.find((r) => r.watchId === watchOk.id);
    expect(failed).toMatchObject({
      status: 'error',
      hasAvailability: false,
      newAvailability: false,
      notificationId: null,
      error: 'Servicio no disponible',
    });
    expect(succeeded).toMatchObject({
      status: 'ok',
      hasAvailability: true,
      newAvailability: true,
    });
    expect(typeof succeeded?.notificationId).toBe('string');

    const failRow = (
      await queryRows('SELECT * FROM watches WHERE id = ?', [watchFail.id])
    )[0];
    expect(failRow.last_status).toBe('error');
    expect(String(failRow.last_error)).toContain('Servicio no disponible');
    const okRow = (
      await queryRows('SELECT * FROM watches WHERE id = ?', [watchOk.id])
    )[0];
    expect(okRow.last_status).toBe('ok');
    expect(okRow.last_error).toBeNull();

    expect(await countRows('notifications', user.id)).toBe(1);
    const firstNotif = await queryRows(
      'SELECT type FROM notifications WHERE user_id = ?',
      [user.id],
    );
    expect(firstNotif[0].type).toBe('appointment');

    await checkNow(user.cookie);
    expect(await countRows('notifications', user.id)).toBe(1);
    const failedAgain = (
      await queryRows('SELECT * FROM watches WHERE id = ?', [watchFail.id])
    )[0];
    expect(failedAgain.last_status).toBe('error');
  });

  it('renueva el token ante 401 durante programacionDisponible y guarda tokens cifrados', async () => {
    const user = await registerUser();
    const watch = await createWatch(user.cookie);
    mock.requests.length = 0;

    let programacionCalls = 0;
    programacionHandler = (req) => {
      programacionCalls += 1;
      if (req.headers.authorization !== 'Bearer renewed-access-token') {
        return { status: 401, body: { message: 'token expirado' } };
      }
      return { status: 200, body: availabilityBody({ cupos: [1] }) };
    };

    const response = await checkNow(user.cookie, watch.id as string);
    expect((response.results as Array<Record<string, unknown>>)[0]).toMatchObject({
      status: 'ok',
      hasAvailability: true,
      newAvailability: true,
    });
    expect(programacionCalls).toBe(2);
    expect(mock.requests.map((req) => req.path)).toEqual([
      '/programacionDisponible',
      '/retoken',
      '/programacionDisponible',
    ]);
    const retokenRequest = mock.requests[1];
    expect(retokenRequest.headers.authorization).toBeUndefined();
    expect(retokenRequest.body).toEqual({
      refresh_token: DEFAULT_REFRESH_TOKEN,
    });

    const profile = (
      await queryRows('SELECT * FROM essalud_profiles WHERE user_id = ?', [
        user.id,
      ])
    )[0];
    expect(profile.token_status).toBe('valid');
    expect(profile.access_token_enc).not.toBe('renewed-access-token');
    expect(profile.refresh_token_enc).not.toBe('renewed-refresh-token');
    expect(encryption.decrypt(String(profile.access_token_enc))).toBe(
      'renewed-access-token',
    );
    expect(encryption.decrypt(String(profile.refresh_token_enc))).toBe(
      'renewed-refresh-token',
    );
    expect(Number.isFinite(Date.parse(String(profile.token_expires_at)))).toBe(
      true,
    );

    const watchRow = (
      await queryRows('SELECT * FROM watches WHERE id = ?', [watch.id])
    )[0];
    expect(watchRow.last_status).toBe('ok');
    expect(watchRow.last_error).toBeNull();
  });

  it('devuelve error legible si el perfil no está vinculado', async () => {
    const user = await registerUser();
    const watch = await createWatch(user.cookie);
    await ctx.dataSource.query(
      'DELETE FROM essalud_profiles WHERE user_id = ?',
      [user.id],
    );

    const response = await checkNow(user.cookie);
    const result = (response.results as Array<Record<string, unknown>>)[0];
    expect(result).toMatchObject({
      watchId: watch.id,
      status: 'error',
      hasAvailability: false,
      newAvailability: false,
      notificationId: null,
      error: 'Perfil de EsSalud no vinculado.',
    });
    const row = (
      await queryRows('SELECT * FROM watches WHERE id = ?', [watch.id])
    )[0];
    expect(row.last_status).toBe('error');
    expect(row.last_error).toBe('Perfil de EsSalud no vinculado.');
  });

  it('pagina y filtra el historial de horarios con ownership', async () => {
    const userA = await registerUser();
    const userB = await registerUser(SECOND_DNI);
    const watch = await createWatch(userA.cookie);

    for (const cupos of [[1], [2], [3]]) {
      programacionHandler = () => ({
        status: 200,
        body: availabilityBody({ cupos }),
      });
      await checkNow(userA.cookie);
    }

    await ctx.dataSource.query(
      `UPDATE availability_records
          SET detected_at = CASE total_cupos
            WHEN 1 THEN '2026-01-01T10:00:00.000Z'
            WHEN 2 THEN '2026-01-02T10:00:00.000Z'
            ELSE '2026-01-03T10:00:00.000Z'
          END
        WHERE user_id = ?`,
      [userA.id],
    );

    const page1 = await request(server())
      .get('/api/me/schedules?page=1&pageSize=2')
      .set('Cookie', userA.cookie)
      .expect(200);
    expect(page1.body).toMatchObject({
      total: 3,
      page: 1,
      pageSize: 2,
    });
    expect(page1.body.items).toHaveLength(2);
    expect(page1.body.items[0].totalCupos).toBe(3);
    expect(page1.body.items[0].detectedAt).toBe('2026-01-03T10:00:00.000Z');
    expect(page1.body.items[1].totalCupos).toBe(2);
    expect(page1.body.items[0].watch).toMatchObject({
      id: watch.id,
      codServicioHosp: 'S1',
      desServicioHosp: 'Cardiología',
      codActSubAct: 'A1',
      desActHosp: 'Consulta Externa',
      desSubActHosp: 'Primera Vez',
      codTurnoDeseado: '1',
      desTurnoDeseado: 'Mañana',
    });
    expect(Array.isArray(page1.body.items[0].slots)).toBe(true);
    expect(page1.body.items[0].slots[0]).toMatchObject({
      nroCupo: 3,
      hora: expect.any(String),
    });
    expect(typeof page1.body.items[0].codCentro).toBe('string');
    expect(page1.body.items[0].codCentro).toBe('409');

    const page2 = await request(server())
      .get('/api/me/schedules?page=2&pageSize=2')
      .set('Cookie', userA.cookie)
      .expect(200);
    expect(page2.body.items).toHaveLength(1);
    expect(page2.body.items[0].totalCupos).toBe(1);

    const filtered = await request(server())
      .get(`/api/me/schedules?watchId=${String(watch.id)}`)
      .set('Cookie', userA.cookie)
      .expect(200);
    expect(filtered.body.total).toBe(3);

    const foreignFilter = await request(server())
      .get(`/api/me/schedules?watchId=${String(watch.id)}`)
      .set('Cookie', userB.cookie)
      .expect(200);
    expect(foreignFilter.body.items).toEqual([]);
    expect(foreignFilter.body.total).toBe(0);

    const foreignList = await request(server())
      .get('/api/me/schedules')
      .set('Cookie', userB.cookie)
      .expect(200);
    expect(foreignList.body.items).toEqual([]);

    await request(server())
      .get('/api/me/schedules?page=0')
      .set('Cookie', userA.cookie)
      .expect(400);
    await request(server())
      .get('/api/me/schedules?pageSize=101')
      .set('Cookie', userA.cookie)
      .expect(400);
  });

  it('devuelve 409 si hay dos comprobaciones concurrentes y el scheduler se salta el bloqueo', async () => {
    const user = await registerUser();
    await createWatch(user.cookie);
    programacionHandler = () => ({
      status: 200,
      body: availabilityBody({ cupos: [1] }),
      delayMs: 250,
    });

    const firstPromise = request(server())
      .post('/api/me/check')
      .set('Cookie', user.cookie)
      .send({})
      .then((res) => res);
    await new Promise((resolve) => setTimeout(resolve, 50));
    const second = await request(server())
      .post('/api/me/check')
      .set('Cookie', user.cookie)
      .send({})
      .expect(409);
    expect(String(second.body.message)).toMatch(/comprobación en curso/i);
    const first = await firstPromise;
    expect(first.status).toBe(200);

    const lock = ctx.app.get(CheckLockService);
    const scheduler = ctx.app.get(SchedulerService);
    expect(lock.tryAcquire()).toBe(true);
    try {
      const manual = await request(server())
        .post('/api/me/check')
        .set('Cookie', user.cookie)
        .send({})
        .expect(409);
      expect(String(manual.body.message)).toMatch(/comprobación en curso/i);
      const cycle = await scheduler.runScheduledCycle();
      expect(cycle).toEqual({ ran: false, skipped: true, checked: 0 });
    } finally {
      lock.release();
    }

    const afterRelease = await checkNow(user.cookie);
    expect(afterRelease.checked).toBe(1);
  });

  it('runScheduledCycle recorre todos los usuarios habilitados y respeta deshabilitados', async () => {
    const userA = await registerUser();
    const userB = await registerUser(SECOND_DNI);
    await createWatch(userA.cookie, 'S1', 'A1', '1');
    const disabled = await createWatch(userA.cookie, 'S2', 'A2', '1');
    await request(server())
      .patch(`/api/me/watches/${String(disabled.id)}`)
      .set('Cookie', userA.cookie)
      .send({ enabled: false })
      .expect(200);
    await createWatch(userB.cookie, 'S1', 'A1', '2');

    programacionHandler = () => ({
      status: 200,
      body: availabilityBody({ cupos: [1] }),
    });
    mock.requests.length = 0;

    const scheduler = ctx.app.get(SchedulerService);
    const cycle = await scheduler.runScheduledCycle();
    expect(cycle).toEqual({ ran: true, skipped: false, checked: 2 });
    expect(mock.requests.filter((r) => r.path === '/programacionDisponible')).toHaveLength(2);
    expect(await programacionPaths()).toHaveLength(2);

    const disabledRow = (
      await queryRows('SELECT * FROM watches WHERE id = ?', [disabled.id])
    )[0];
    expect(disabledRow.last_checked_at).toBeNull();
    expect(disabledRow.last_status).toBeNull();

    const notificationsA = await countRows('notifications', userA.id);
    const notificationsB = await countRows('notifications', userB.id);
    expect(notificationsA).toBe(1);
    expect(notificationsB).toBe(1);

    const lock = ctx.app.get(CheckLockService);
    expect(lock.isLocked).toBe(false);
  });

  it('SCHEDULER_ENABLED=false no arranca timer y con true lo crea y lo limpia al cerrar', async () => {
    const scheduler = ctx.app.get(SchedulerService);
    const disabledTimer = (scheduler as unknown as { timer: unknown }).timer;
    expect(disabledTimer).toBeNull();

    const enabledCtx = await createTestApp({
      env: {
        ESSALUD_BASE_URL: mock.baseUrl,
        REQUEST_TIMEOUT_MS: '1500',
        REQUEST_SPACING_MS: '0',
        SCHEDULER_ENABLED: 'true',
        CHECK_INTERVAL_MINUTES: '1',
      },
    });
    const enabledScheduler = enabledCtx.app.get(SchedulerService);
    try {
      const enabledTimer = (
        enabledScheduler as unknown as { timer: unknown }
      ).timer;
      expect(enabledTimer).not.toBeNull();
    } finally {
      await enabledCtx.close();
    }
    const afterClose = (
      enabledScheduler as unknown as { timer: unknown }
    ).timer;
    expect(afterClose).toBeNull();
  });
});
