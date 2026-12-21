import { Logger } from '@nestjs/common';
import request from 'supertest';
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
import {
  MockTelegramResponse,
  startMockTelegram,
} from './helpers/mock-telegram-server';
import { createTestApp, TestAppContext } from './helpers/test-app';

const BOT_TOKEN = 'TEST-BOT-TOKEN-SECRET-123456';
const GLOBAL_CHAT_ID = '900001';
const SECOND_DNI = '00000020';

const CATALOG_BODY = {
  codError: 0,
  desError: '',
  vDataItem: {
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
    ],
  },
};

function availabilityBody(
  cupos: number[],
  options: { fecha?: string; horaBase?: string; codRel?: string } = {},
): Record<string, unknown> {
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
        vCupoDisp: cupos.map((nroCupo, index) => ({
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

function buildEsSaludHandler(
  getAvailability: () => MockEsSaludResponse,
): MockEsSaludHandler {
  return (req: MockEsSaludRequest): MockEsSaludResponse => {
    if (req.path === '/parametroSolicitud') {
      return { status: 200, body: CATALOG_BODY };
    }
    if (req.path === '/programacionDisponible') {
      return getAvailability();
    }
    return { status: 404, body: { message: 'not found' } };
  };
}

async function queryRows<T = Record<string, unknown>>(
  ctx: TestAppContext,
  sql: string,
  params: unknown[] = [],
): Promise<T[]> {
  return ctx.dataSource.query(sql, params) as Promise<T[]>;
}

function registerPayload(dni: string = DEFAULT_DNI): Record<string, unknown> {
  const payload = validRegisterPayload();
  payload.dni = dni;
  payload.essaludLogin.numeroDocumento = dni;
  return payload as unknown as Record<string, unknown>;
}

interface SuiteHarness {
  ctx: TestAppContext;
  essalud: Awaited<ReturnType<typeof startMockEsSalud>>;
  telegram: Awaited<ReturnType<typeof startMockTelegram>>;
  setAvailability: (response: MockEsSaludResponse) => void;
  setTelegramResponse: (response: MockTelegramResponse) => void;
}

async function createHarness(options: {
  botToken: string;
  globalChatId: string;
  requestTimeoutMs?: string;
}): Promise<SuiteHarness> {
  let currentAvailability: MockEsSaludResponse = {
    status: 200,
    body: availabilityBody([1]),
  };
  let currentTelegram: MockTelegramResponse = {
    status: 200,
    body: { ok: true, result: { message_id: 501 } },
  };

  const essalud = await startMockEsSalud(
    buildEsSaludHandler(() => currentAvailability),
  );
  const telegram = await startMockTelegram(() => currentTelegram);
  const ctx = await createTestApp({
    env: {
      ESSALUD_BASE_URL: essalud.baseUrl,
      REQUEST_TIMEOUT_MS: options.requestTimeoutMs ?? '800',
      REQUEST_SPACING_MS: '0',
      TELEGRAM_BOT_TOKEN: options.botToken,
      TELEGRAM_CHAT_ID: options.globalChatId,
      TELEGRAM_API_BASE_URL: telegram.baseUrl,
    },
  });

  return {
    ctx,
    essalud,
    telegram,
    setAvailability: (response) => {
      currentAvailability = response;
    },
    setTelegramResponse: (response) => {
      currentTelegram = response;
    },
  };
}

async function closeHarness(harness: SuiteHarness): Promise<void> {
  await harness.ctx.close();
  await harness.essalud.close();
  await harness.telegram.close();
}

function serverOf(harness: SuiteHarness) {
  return harness.ctx.app.getHttpServer();
}

async function registerUser(
  harness: SuiteHarness,
  dni: string = DEFAULT_DNI,
): Promise<{ id: string; cookie: string }> {
  const response = await request(serverOf(harness))
    .post('/api/auth/register')
    .send(registerPayload(dni))
    .expect(201);
  return {
    id: response.body.id as string,
    cookie: extractSessionCookie(response),
  };
}

async function createWatch(
  harness: SuiteHarness,
  cookie: string,
): Promise<Record<string, unknown>> {
  const response = await request(serverOf(harness))
    .post('/api/me/watches')
    .set('Cookie', cookie)
    .send({
      codServicioHosp: 'S1',
      codActSubAct: 'A1',
      codTurnoDeseado: '1',
    })
    .expect(201);
  return response.body as Record<string, unknown>;
}

async function triggerCheck(
  harness: SuiteHarness,
  cookie: string,
): Promise<Record<string, unknown>> {
  const response = await request(serverOf(harness))
    .post('/api/me/check')
    .set('Cookie', cookie)
    .send({})
    .expect(200);
  return response.body as Record<string, unknown>;
}

describe('Notificaciones y Telegram configurado (e2e)', () => {
  const harness = {} as SuiteHarness;

  beforeAll(async () => {
    Object.assign(
      harness,
      await createHarness({
        botToken: BOT_TOKEN,
        globalChatId: GLOBAL_CHAT_ID,
      }),
    );
  });

  afterAll(async () => {
    await closeHarness(harness);
  });

  beforeEach(async () => {
    await harness.ctx.dataSource.query('DELETE FROM users');
    harness.essalud.requests.length = 0;
    harness.telegram.requests.length = 0;
    harness.setAvailability({
      status: 200,
      body: availabilityBody([1]),
    });
    harness.setTelegramResponse({
      status: 200,
      body: { ok: true, result: { message_id: 501 } },
    });
  });

  it('envía Telegram usando el chat global y guarda delivery sent y notificación', async () => {
    const user = await registerUser(harness);
    await createWatch(harness, user.cookie);
    harness.setAvailability({
      status: 200,
      body: availabilityBody([1, 2]),
    });

    const check = await triggerCheck(harness, user.cookie);
    const result = (check.results as Array<Record<string, unknown>>)[0];
    expect(result).toMatchObject({
      status: 'ok',
      hasAvailability: true,
      newAvailability: true,
    });
    const notificationId = result.notificationId as string;
    expect(typeof notificationId).toBe('string');

    expect(harness.telegram.requests).toHaveLength(1);
    const sentRequest = harness.telegram.requests[0];
    expect(sentRequest.method).toBe('POST');
    expect(sentRequest.path).toBe(`/bot${BOT_TOKEN}/sendMessage`);
    expect(sentRequest.headers['content-type']).toMatch(/application\/json/);
    const sentBody = sentRequest.body as {
      chat_id: string;
      text: string;
      disable_web_page_preview: boolean;
    };
    expect(sentBody.chat_id).toBe(GLOBAL_CHAT_ID);
    expect(sentBody.disable_web_page_preview).toBe(true);
    expect(sentBody.text).toContain('Cardiología');
    expect(sentBody.text).toContain('PERSONA DE PRUEBA');
    expect(sentBody.text).toContain(DEFAULT_DNI);
    expect(sentBody.text).toContain('Consulta Externa');
    expect(sentBody.text).toContain('Cupos disponibles: 3');
    expect(sentBody.text).toContain('2026-03-01');
    expect(sentBody.text).toContain('08:30');
    expect(sentBody.text).toContain('DRA. PEREZ');

    const deliveries = await queryRows(
      harness.ctx,
      'SELECT * FROM telegram_deliveries WHERE notification_id = ?',
      [notificationId],
    );
    expect(deliveries).toHaveLength(1);
    const delivery = deliveries[0];
    expect(delivery).toMatchObject({
      status: 'sent',
      attempts: 1,
      chat_id: GLOBAL_CHAT_ID,
      telegram_message_id: 501,
      error: null,
    });
    expect(typeof delivery.sent_at).toBe('string');
    expect(Number.isFinite(Date.parse(String(delivery.sent_at)))).toBe(true);
    expect(typeof delivery.last_attempt_at).toBe('string');

    const list = await request(serverOf(harness))
      .get('/api/me/notifications')
      .set('Cookie', user.cookie)
      .expect(200);
    expect(list.body.total).toBe(1);
    expect(list.body.unreadCount).toBe(1);
    const item = list.body.items[0] as Record<string, unknown>;
    expect(item).toMatchObject({
      id: notificationId,
      type: 'appointment',
      readAt: null,
    });
    expect(String(item.title)).toContain('Cardiología');
    expect(String(item.body)).toContain('Cupos disponibles: 3');
    expect(item.data).toMatchObject({
      codCentro: '409',
      totalCupos: 3,
    });
    expect(item.telegram).toMatchObject({
      status: 'sent',
      chatId: GLOBAL_CHAT_ID,
      attempts: 1,
      error: null,
      telegramMessageId: 501,
    });
    expect(typeof (item.telegram as Record<string, unknown>).sentAt).toBe(
      'string',
    );
    expect(
      typeof (item.telegram as Record<string, unknown>).lastAttemptAt,
    ).toBe('string');
    expect(
      typeof (item.telegram as Record<string, unknown>).updatedAt,
    ).toBe('string');

    const profile = await request(serverOf(harness))
      .get('/api/me/profile')
      .set('Cookie', user.cookie)
      .expect(200);
    expect(profile.body.telegramChatId).toBeNull();
    expect(profile.body.telegramGlobalFallback).toBe(true);
    expect(JSON.stringify(list.body)).not.toContain(BOT_TOKEN);
    expect(JSON.stringify(profile.body)).not.toContain(BOT_TOKEN);
    expect(JSON.stringify(check)).not.toContain(BOT_TOKEN);
    expect(JSON.stringify(list.body)).not.toContain(DEFAULT_ACCESS_TOKEN);
    expect(JSON.stringify(list.body)).not.toContain(DEFAULT_REFRESH_TOKEN);
  });

  it('prioriza el chat del usuario sobre TELEGRAM_CHAT_ID global', async () => {
    const user = await registerUser(harness);
    await createWatch(harness, user.cookie);

    const updated = await request(serverOf(harness))
      .put('/api/me/telegram')
      .set('Cookie', user.cookie)
      .send({ chatId: '55512345' })
      .expect(200);
    expect(updated.body.telegramChatId).toBe('55512345');

    const profileRow = (
      await queryRows(
        harness.ctx,
        'SELECT telegram_chat_id FROM essalud_profiles WHERE user_id = ?',
        [user.id],
      )
    )[0];
    expect(profileRow.telegram_chat_id).toBe('55512345');

    harness.setAvailability({
      status: 200,
      body: availabilityBody([4]),
    });
    const check = await triggerCheck(harness, user.cookie);
    const result = (check.results as Array<Record<string, unknown>>)[0];
    expect(result.newAvailability).toBe(true);

    expect(harness.telegram.requests).toHaveLength(1);
    expect(
      (harness.telegram.requests[0].body as { chat_id: string }).chat_id,
    ).toBe('55512345');

    const list = await request(serverOf(harness))
      .get('/api/me/notifications')
      .set('Cookie', user.cookie)
      .expect(200);
    expect(list.body.items[0].telegram).toMatchObject({
      status: 'sent',
      chatId: '55512345',
      attempts: 1,
    });
  });

  it('si Telegram falla, la notificación persiste, el check no falla, el error es seguro y el reintento pasa a sent', async () => {
    const user = await registerUser(harness);
    await createWatch(harness, user.cookie);
    harness.setTelegramResponse({
      status: 500,
      body: {
        ok: false,
        description: `Bad Request: chat not found token ${BOT_TOKEN}`,
      },
    });

    const check = await triggerCheck(harness, user.cookie);
    const result = (check.results as Array<Record<string, unknown>>)[0];
    expect(result).toMatchObject({
      status: 'ok',
      hasAvailability: true,
      newAvailability: true,
    });
    const notificationId = result.notificationId as string;

    const notifications = await queryRows(
      harness.ctx,
      'SELECT * FROM notifications WHERE user_id = ?',
      [user.id],
    );
    expect(notifications).toHaveLength(1);
    expect(JSON.stringify(notifications[0])).not.toContain(BOT_TOKEN);
    expect(JSON.stringify(notifications[0])).not.toContain(
      DEFAULT_ACCESS_TOKEN,
    );

    const deliveries = await queryRows(
      harness.ctx,
      'SELECT * FROM telegram_deliveries WHERE notification_id = ?',
      [notificationId],
    );
    expect(deliveries).toHaveLength(1);
    expect(deliveries[0]).toMatchObject({
      status: 'failed',
      attempts: 1,
      chat_id: GLOBAL_CHAT_ID,
      sent_at: null,
      telegram_message_id: null,
    });
    const failureError = String(deliveries[0].error);
    expect(failureError).toMatch(/Telegram/i);
    expect(failureError).not.toContain(BOT_TOKEN);
    expect(failureError).not.toContain('/bot');
    expect(typeof deliveries[0].last_attempt_at).toBe('string');

    const failedView = await request(serverOf(harness))
      .get('/api/me/notifications')
      .set('Cookie', user.cookie)
      .expect(200);
    expect(failedView.body.items[0].telegram).toMatchObject({
      status: 'failed',
      attempts: 1,
      telegramMessageId: null,
      sentAt: null,
      chatId: GLOBAL_CHAT_ID,
    });
    expect(String(failedView.body.items[0].telegram.error)).not.toContain(
      BOT_TOKEN,
    );

    harness.setTelegramResponse({
      status: 200,
      body: { ok: true, result: { message_id: 777 } },
    });
    const retried = await request(serverOf(harness))
      .post(`/api/me/notifications/${notificationId}/telegram/retry`)
      .set('Cookie', user.cookie)
      .expect(200);
    expect(retried.body.id).toBe(notificationId);
    expect(retried.body.telegram).toMatchObject({
      status: 'sent',
      attempts: 2,
      error: null,
      telegramMessageId: 777,
      chatId: GLOBAL_CHAT_ID,
    });
    expect(typeof retried.body.telegram.sentAt).toBe('string');
    expect(harness.telegram.requests).toHaveLength(2);

    const retriedRow = (
      await queryRows(
        harness.ctx,
        'SELECT * FROM telegram_deliveries WHERE notification_id = ?',
        [notificationId],
      )
    )[0];
    expect(retriedRow).toMatchObject({
      status: 'sent',
      attempts: 2,
      telegram_message_id: 777,
      error: null,
    });
    expect(typeof retriedRow.sent_at).toBe('string');

    await request(serverOf(harness))
      .post(`/api/me/notifications/${notificationId}/telegram/retry`)
      .set('Cookie', user.cookie)
      .expect(409);
    expect(harness.telegram.requests).toHaveLength(2);
  });

  it('limita el timeout de Telegram sin romper la comprobación', async () => {
    const user = await registerUser(harness);
    await createWatch(harness, user.cookie);
    harness.setTelegramResponse({
      status: 200,
      body: { ok: true, result: { message_id: 999 } },
      delayMs: 1200,
    });
    harness.setAvailability({
      status: 200,
      body: availabilityBody([6]),
    });

    const check = await triggerCheck(harness, user.cookie);
    const result = (check.results as Array<Record<string, unknown>>)[0];
    expect(result).toMatchObject({
      status: 'ok',
      newAvailability: true,
    });
    const notificationId = result.notificationId as string;
    const delivery = (
      await queryRows(
        harness.ctx,
        'SELECT * FROM telegram_deliveries WHERE notification_id = ?',
        [notificationId],
      )
    )[0];
    expect(delivery.status).toBe('failed');
    expect(delivery.attempts).toBe(1);
    expect(String(delivery.error)).toMatch(/no respondió a tiempo/i);
    expect(String(delivery.error)).not.toContain(BOT_TOKEN);
  });

  it('lista, pagina, filtra no leídas, cuenta, marca leída de forma idempotente y hace read-all con aislamiento entre usuarios', async () => {
    const user = await registerUser(harness);
    await createWatch(harness, user.cookie);

    const createdIds: string[] = [];
    for (const cupos of [[1], [2], [3]]) {
      harness.setAvailability({
        status: 200,
        body: availabilityBody(cupos),
      });
      const check = await triggerCheck(harness, user.cookie);
      const result = (check.results as Array<Record<string, unknown>>)[0];
      createdIds.push(result.notificationId as string);
    }
    const notifications = await queryRows<{
      id: string;
      data_json: string;
    }>(
      harness.ctx,
      'SELECT id, data_json FROM notifications WHERE user_id = ?',
      [user.id],
    );
    expect(notifications).toHaveLength(3);
    for (const row of notifications) {
      const data = JSON.parse(row.data_json) as { totalCupos: number };
      await harness.ctx.dataSource.query(
        'UPDATE notifications SET created_at = ? WHERE id = ?',
        [`2026-01-0${data.totalCupos}T00:00:00.000Z`, row.id],
      );
    }

    const page1 = await request(serverOf(harness))
      .get('/api/me/notifications?page=1&pageSize=2')
      .set('Cookie', user.cookie)
      .expect(200);
    expect(page1.body).toMatchObject({
      total: 3,
      unreadCount: 3,
      page: 1,
      pageSize: 2,
    });
    expect(page1.body.items).toHaveLength(2);
    expect(page1.body.items.map((i: { data: { totalCupos: number } }) => i.data.totalCupos)).toEqual([
      3, 2,
    ]);
    expect(page1.body.items[0].telegram.status).toBe('sent');

    const page2 = await request(serverOf(harness))
      .get('/api/me/notifications?page=2&pageSize=2')
      .set('Cookie', user.cookie)
      .expect(200);
    expect(page2.body.items).toHaveLength(1);
    expect(page2.body.items[0].data.totalCupos).toBe(1);

    const unreadInitial = await request(serverOf(harness))
      .get('/api/me/notifications/unread-count')
      .set('Cookie', user.cookie)
      .expect(200);
    expect(unreadInitial.body).toEqual({ unreadCount: 3 });

    const newestId = page1.body.items[0].id as string;
    const marked = await request(serverOf(harness))
      .post(`/api/me/notifications/${newestId}/read`)
      .set('Cookie', user.cookie)
      .expect(200);
    expect(typeof marked.body.readAt).toBe('string');
    const firstReadAt = marked.body.readAt as string;
    const markedAgain = await request(serverOf(harness))
      .post(`/api/me/notifications/${newestId}/read`)
      .set('Cookie', user.cookie)
      .expect(200);
    expect(markedAgain.body.readAt).toBe(firstReadAt);

    const unreadCount = await request(serverOf(harness))
      .get('/api/me/notifications/unread-count')
      .set('Cookie', user.cookie)
      .expect(200);
    expect(unreadCount.body).toEqual({ unreadCount: 2 });

    const unreadOnly = await request(serverOf(harness))
      .get('/api/me/notifications?unreadOnly=true&pageSize=1')
      .set('Cookie', user.cookie)
      .expect(200);
    expect(unreadOnly.body).toMatchObject({
      total: 2,
      unreadCount: 2,
      page: 1,
      pageSize: 1,
    });
    expect(unreadOnly.body.items).toHaveLength(1);
    expect(unreadOnly.body.items[0].id).not.toBe(newestId);
    expect(unreadOnly.body.items[0].data.totalCupos).toBe(2);

    const all = await request(serverOf(harness))
      .get('/api/me/notifications?unreadOnly=false')
      .set('Cookie', user.cookie)
      .expect(200);
    expect(all.body.total).toBe(3);
    expect(all.body.items[0].readAt).toBe(firstReadAt);

    await request(serverOf(harness))
      .get('/api/me/notifications?unreadOnly=quiz')
      .set('Cookie', user.cookie)
      .expect(400);
    await request(serverOf(harness))
      .get('/api/me/notifications?page=0')
      .set('Cookie', user.cookie)
      .expect(400);
    await request(serverOf(harness))
      .get('/api/me/notifications?pageSize=101')
      .set('Cookie', user.cookie)
      .expect(400);

    const other = await registerUser(harness, SECOND_DNI);
    const otherList = await request(serverOf(harness))
      .get('/api/me/notifications')
      .set('Cookie', other.cookie)
      .expect(200);
    expect(otherList.body).toEqual({
      items: [],
      total: 0,
      unreadCount: 0,
      page: 1,
      pageSize: 20,
    });

    const unreadNotificationId = unreadOnly.body.items[0].id as string;
    await request(serverOf(harness))
      .post(`/api/me/notifications/${unreadNotificationId}/read`)
      .set('Cookie', other.cookie)
      .expect(404);
    await request(serverOf(harness))
      .post(`/api/me/notifications/${newestId}/telegram/retry`)
      .set('Cookie', other.cookie)
      .expect(404);

    const otherReadAll = await request(serverOf(harness))
      .post('/api/me/notifications/read-all')
      .set('Cookie', other.cookie)
      .expect(200);
    expect(otherReadAll.body).toEqual({ updated: 0, unreadCount: 0 });

    const unreadRowBefore = (
      await queryRows(
        harness.ctx,
        'SELECT read_at FROM notifications WHERE id = ?',
        [unreadNotificationId],
      )
    )[0];
    expect(unreadRowBefore.read_at).toBeNull();

    const readAll = await request(serverOf(harness))
      .post('/api/me/notifications/read-all')
      .set('Cookie', user.cookie)
      .expect(200);
    expect(readAll.body).toEqual({ updated: 2, unreadCount: 0 });

    const readAllAgain = await request(serverOf(harness))
      .post('/api/me/notifications/read-all')
      .set('Cookie', user.cookie)
      .expect(200);
    expect(readAllAgain.body).toEqual({ updated: 0, unreadCount: 0 });

    const finalUnread = await request(serverOf(harness))
      .get('/api/me/notifications/unread-count')
      .set('Cookie', user.cookie)
      .expect(200);
    expect(finalUnread.body).toEqual({ unreadCount: 0 });

    const unreadAfter = await request(serverOf(harness))
      .get('/api/me/notifications?unreadOnly=true')
      .set('Cookie', user.cookie)
      .expect(200);
    expect(unreadAfter.body).toMatchObject({
      total: 0,
      unreadCount: 0,
    });
    expect(unreadAfter.body.items).toEqual([]);
  });

  it('valida y guarda el chat en PUT /api/me/telegram y prueba el envío en /api/me/telegram/test', async () => {
    const user = await registerUser(harness);

    const saved = await request(serverOf(harness))
      .put('/api/me/telegram')
      .set('Cookie', user.cookie)
      .send({ chatId: '000000209' })
      .expect(200);
    expect(saved.body.telegramChatId).toBe('000000209');
    expect(JSON.stringify(saved.body)).not.toContain(BOT_TOKEN);
    expect(JSON.stringify(saved.body)).not.toContain(DEFAULT_ACCESS_TOKEN);

    const savedNegative = await request(serverOf(harness))
      .put('/api/me/telegram')
      .set('Cookie', user.cookie)
      .send({ chatId: '-1000000002090' })
      .expect(200);
    expect(savedNegative.body.telegramChatId).toBe('-1000000002090');

    const clearedNull = await request(serverOf(harness))
      .put('/api/me/telegram')
      .set('Cookie', user.cookie)
      .send({ chatId: null })
      .expect(200);
    expect(clearedNull.body.telegramChatId).toBeNull();
    const clearedRow = (
      await queryRows(
        harness.ctx,
        'SELECT telegram_chat_id FROM essalud_profiles WHERE user_id = ?',
        [user.id],
      )
    )[0];
    expect(clearedRow.telegram_chat_id).toBeNull();

    await request(serverOf(harness))
      .put('/api/me/telegram')
      .set('Cookie', user.cookie)
      .send({ chatId: '900000030' })
      .expect(200);
    const clearedEmpty = await request(serverOf(harness))
      .put('/api/me/telegram')
      .set('Cookie', user.cookie)
      .send({ chatId: '   ' })
      .expect(200);
    expect(clearedEmpty.body.telegramChatId).toBeNull();
    const clearedEmptyRow = (
      await queryRows(
        harness.ctx,
        'SELECT telegram_chat_id FROM essalud_profiles WHERE user_id = ?',
        [user.id],
      )
    )[0];
    expect(clearedEmptyRow.telegram_chat_id).toBeNull();

    for (const invalidBody of [
      { chatId: 'abc' },
      { chatId: '12 34' },
      { chatId: '+123' },
      { chatId: '1'.repeat(21) },
      { chatId: 12345 },
      { chatId: '12345', extra: true },
      {},
      { chatId: ['123'] },
    ]) {
      await request(serverOf(harness))
        .put('/api/me/telegram')
        .set('Cookie', user.cookie)
        .send(invalidBody)
        .expect(400);
    }
    const stillCleared = (
      await queryRows(
        harness.ctx,
        'SELECT telegram_chat_id FROM essalud_profiles WHERE user_id = ?',
        [user.id],
      )
    )[0];
    expect(stillCleared.telegram_chat_id).toBeNull();

    // Sin chat propio usa el chat global configurado.
    harness.telegram.requests.length = 0;
    const testGlobal = await request(serverOf(harness))
      .post('/api/me/telegram/test')
      .set('Cookie', user.cookie)
      .expect(200);
    expect(testGlobal.body).toEqual({
      ok: true,
      status: 'sent',
      error: null,
      chatId: GLOBAL_CHAT_ID,
    });
    expect(harness.telegram.requests).toHaveLength(1);
    expect(
      (harness.telegram.requests[0].body as { chat_id: string }).chat_id,
    ).toBe(GLOBAL_CHAT_ID);
    expect(
      (harness.telegram.requests[0].body as { text: string }).text.length,
    ).toBeGreaterThan(0);
    expect(JSON.stringify(testGlobal.body)).not.toContain(BOT_TOKEN);

    await request(serverOf(harness))
      .put('/api/me/telegram')
      .set('Cookie', user.cookie)
      .send({ chatId: '99955' })
      .expect(200);
    harness.telegram.requests.length = 0;
    const testUserChat = await request(serverOf(harness))
      .post('/api/me/telegram/test')
      .set('Cookie', user.cookie)
      .expect(200);
    expect(testUserChat.body).toMatchObject({
      ok: true,
      status: 'sent',
      error: null,
      chatId: '99955',
    });
    expect(
      (harness.telegram.requests[0].body as { chat_id: string }).chat_id,
    ).toBe('99955');

    harness.setTelegramResponse({
      status: 400,
      body: {
        ok: false,
        description: `Bad Request: chat not found ${BOT_TOKEN}`,
      },
    });
    const testFailed = await request(serverOf(harness))
      .post('/api/me/telegram/test')
      .set('Cookie', user.cookie)
      .expect(200);
    expect(testFailed.body).toMatchObject({
      ok: false,
      status: 'failed',
      chatId: '99955',
    });
    expect(typeof testFailed.body.error).toBe('string');
    expect(String(testFailed.body.error)).not.toContain(BOT_TOKEN);
    expect(String(testFailed.body.error)).not.toContain('/bot');

    const notificationCount = await queryRows<{ count: number }>(
      harness.ctx,
      'SELECT COUNT(*) AS count FROM notifications WHERE user_id = ?',
      [user.id],
    );
    expect(notificationCount[0].count).toBe(0);
    const deliveryCount = await queryRows<{ count: number }>(
      harness.ctx,
      'SELECT COUNT(*) AS count FROM telegram_deliveries',
    );
    expect(deliveryCount[0].count).toBe(0);
  });

  it('no filtra tokens del bot ni de EsSalud en respuestas ni en logs', async () => {
    const capturedLogs: string[] = [];
    const loggerProto = Logger.prototype as unknown as Record<
      string,
      (...args: unknown[]) => unknown
    >;
    const loggerSpies = [
      'log',
      'warn',
      'error',
      'debug',
      'verbose',
      'fatal',
    ].map((method) =>
      jest
        .spyOn(loggerProto, method)
        .mockImplementation((...args: unknown[]) => {
          capturedLogs.push(
            args
              .map((arg) =>
                typeof arg === 'string' ? arg : JSON.stringify(arg),
              )
              .join(' '),
          );
        }),
    );
    const consoleMethods = ['log', 'warn', 'error', 'info', 'debug'] as const;
    const consoleSpies = consoleMethods.map((method) =>
      jest.spyOn(console, method).mockImplementation((...args: unknown[]) => {
        capturedLogs.push(
          args
            .map((arg) =>
              typeof arg === 'string' ? arg : JSON.stringify(arg),
            )
            .join(' '),
        );
      }),
    );

    const responses: unknown[] = [];
    try {
      const user = await registerUser(harness);
      await createWatch(harness, user.cookie);
      harness.setAvailability({
        status: 200,
        body: availabilityBody([2]),
      });
      responses.push(await triggerCheck(harness, user.cookie));

      const list = await request(serverOf(harness))
        .get('/api/me/notifications')
        .set('Cookie', user.cookie)
        .expect(200);
      responses.push(list.body);
      const notificationId = list.body.items[0].id as string;

      responses.push(
        (
          await request(serverOf(harness))
            .post(`/api/me/notifications/${notificationId}/read`)
            .set('Cookie', user.cookie)
            .expect(200)
        ).body,
      );
      responses.push(
        (
          await request(serverOf(harness))
            .get('/api/me/watches')
            .set('Cookie', user.cookie)
            .expect(200)
        ).body,
      );
      responses.push(
        (
          await request(serverOf(harness))
            .get('/api/me/profile')
            .set('Cookie', user.cookie)
            .expect(200)
        ).body,
      );
      responses.push(
        (
          await request(serverOf(harness))
            .put('/api/me/telegram')
            .set('Cookie', user.cookie)
            .send({ chatId: '-100555' })
            .expect(200)
        ).body,
      );
      responses.push(
        (
          await request(serverOf(harness))
            .post('/api/me/telegram/test')
            .set('Cookie', user.cookie)
            .expect(200)
        ).body,
      );
      responses.push(
        (
          await request(serverOf(harness))
            .get('/api/me/schedules')
            .set('Cookie', user.cookie)
            .expect(200)
        ).body,
      );
      responses.push(
        (
          await request(serverOf(harness))
            .post(`/api/me/notifications/${notificationId}/telegram/retry`)
            .set('Cookie', user.cookie)
            .expect(409)
        ).body,
      );
    } finally {
      loggerSpies.forEach((spy) => spy.mockRestore());
      consoleSpies.forEach((spy) => spy.mockRestore());
    }

    const secrets = [BOT_TOKEN, DEFAULT_ACCESS_TOKEN, DEFAULT_REFRESH_TOKEN];
    const serializedResponses = JSON.stringify(responses);
    const serializedLogs = capturedLogs.join('\n');
    for (const secret of secrets) {
      expect(serializedResponses).not.toContain(secret);
      expect(serializedLogs).not.toContain(secret);
    }
    const persisted = await queryRows(
      harness.ctx,
      'SELECT * FROM notifications',
    );
    expect(JSON.stringify(persisted)).not.toContain(BOT_TOKEN);
    expect(JSON.stringify(persisted)).not.toContain(DEFAULT_ACCESS_TOKEN);
  });
});

describe('Telegram sin token configurado (e2e)', () => {
  const harness = {} as SuiteHarness;

  beforeAll(async () => {
    Object.assign(
      harness,
      await createHarness({
        botToken: '',
        globalChatId: 'GLOBAL_SIN_TOKEN',
      }),
    );
  });

  afterAll(async () => {
    await closeHarness(harness);
  });

  beforeEach(async () => {
    await harness.ctx.dataSource.query('DELETE FROM users');
    harness.telegram.requests.length = 0;
    harness.essalud.requests.length = 0;
  });

  it('deja notificación en app y delivery not_configured sin llamadas de red; retry mantiene not_configured', async () => {
    const user = await registerUser(harness);
    await createWatch(harness, user.cookie);

    const check = await triggerCheck(harness, user.cookie);
    const result = (check.results as Array<Record<string, unknown>>)[0];
    expect(result).toMatchObject({
      status: 'ok',
      hasAvailability: true,
      newAvailability: true,
    });
    const notificationId = result.notificationId as string;
    expect(harness.telegram.requests).toHaveLength(0);

    const notificationRows = await queryRows(
      harness.ctx,
      'SELECT * FROM notifications WHERE user_id = ?',
      [user.id],
    );
    expect(notificationRows).toHaveLength(1);

    const delivery = (
      await queryRows(
        harness.ctx,
        'SELECT * FROM telegram_deliveries WHERE notification_id = ?',
        [notificationId],
      )
    )[0];
    expect(delivery).toMatchObject({
      status: 'not_configured',
      attempts: 0,
      chat_id: '',
      error: 'Telegram no está configurado.',
      sent_at: null,
      last_attempt_at: null,
      telegram_message_id: null,
    });

    const list = await request(serverOf(harness))
      .get('/api/me/notifications')
      .set('Cookie', user.cookie)
      .expect(200);
    expect(list.body.items[0].telegram).toMatchObject({
      status: 'not_configured',
      chatId: null,
      attempts: 0,
      error: 'Telegram no está configurado.',
      telegramMessageId: null,
      sentAt: null,
      lastAttemptAt: null,
    });

    const retried = await request(serverOf(harness))
      .post(`/api/me/notifications/${notificationId}/telegram/retry`)
      .set('Cookie', user.cookie)
      .expect(200);
    expect(retried.body.telegram).toMatchObject({
      status: 'not_configured',
      chatId: null,
      attempts: 0,
    });
    expect(harness.telegram.requests).toHaveLength(0);

    const testResponse = await request(serverOf(harness))
      .post('/api/me/telegram/test')
      .set('Cookie', user.cookie)
      .expect(200);
    expect(testResponse.body).toMatchObject({
      ok: false,
      status: 'not_configured',
      error: 'Telegram no está configurado.',
    });
    expect(harness.telegram.requests).toHaveLength(0);
  });
});

describe('Telegram sin chat configurado (e2e)', () => {
  const harness = {} as SuiteHarness;

  beforeAll(async () => {
    Object.assign(
      harness,
      await createHarness({
        botToken: 'TOKEN-SIN-CHAT-ENV',
        globalChatId: '',
      }),
    );
  });

  afterAll(async () => {
    await closeHarness(harness);
  });

  beforeEach(async () => {
    await harness.ctx.dataSource.query('DELETE FROM users');
    harness.telegram.requests.length = 0;
    harness.essalud.requests.length = 0;
  });

  it('sin token ni chat por usuario queda not_configured y al guardar chat luego envía', async () => {
    const user = await registerUser(harness);
    await createWatch(harness, user.cookie);

    const check = await triggerCheck(harness, user.cookie);
    const result = (check.results as Array<Record<string, unknown>>)[0];
    expect(result.newAvailability).toBe(true);
    const notificationId = result.notificationId as string;
    expect(harness.telegram.requests).toHaveLength(0);

    const delivery = (
      await queryRows(
        harness.ctx,
        'SELECT * FROM telegram_deliveries WHERE notification_id = ?',
        [notificationId],
      )
    )[0];
    expect(delivery).toMatchObject({
      status: 'not_configured',
      attempts: 0,
      chat_id: '',
      error: 'Telegram no está configurado.',
    });

    const testBefore = await request(serverOf(harness))
      .post('/api/me/telegram/test')
      .set('Cookie', user.cookie)
      .expect(200);
    expect(testBefore.body).toEqual({
      ok: false,
      status: 'not_configured',
      error: 'Telegram no está configurado.',
      chatId: null,
    });
    expect(harness.telegram.requests).toHaveLength(0);

    await request(serverOf(harness))
      .put('/api/me/telegram')
      .set('Cookie', user.cookie)
      .send({ chatId: '88877' })
      .expect(200);
    const testAfter = await request(serverOf(harness))
      .post('/api/me/telegram/test')
      .set('Cookie', user.cookie)
      .expect(200);
    expect(testAfter.body).toMatchObject({
      ok: true,
      status: 'sent',
      chatId: '88877',
    });
    expect(harness.telegram.requests).toHaveLength(1);
    expect(harness.telegram.requests[0].path).toBe(
      `/botTOKEN-SIN-CHAT-ENV/sendMessage`,
    );
  });
});
