import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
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
  MockEsSaludResponse,
  startMockEsSalud,
} from './helpers/mock-essalud-server';
import { startMockTelegram } from './helpers/mock-telegram-server';
import { createTestApp, TestAppContext } from './helpers/test-app';

const BOT_TOKEN = 'token-secreto-test';
const USER_CHAT_ID = '555444';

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

function availabilityBody(cupos: number[]): Record<string, unknown> {
  return {
    codError: 0,
    desError: '',
    vDataItem: [
      {
        codRel: 'REL-1',
        codActividad: 'ACT-1',
        codSubActividad: 'SUB-1',
        codProgAsis: 'PAS-1',
        consultorio: 'C-101',
        fechaCitaProg: '2026-03-01',
        turnoIni: '08:00',
        turnoFin: '12:00',
        vCupoDisp: cupos.map((nroCupo, index) => ({
          hora: `08:${String(30 + index * 10).padStart(2, '0')}`,
          nroCupo,
        })),
      },
    ],
    vDataProfAsis: [
      {
        codRel: 'REL-1',
        apeNomProf: 'DRA. PEREZ',
        desServHosp: 'Cardiología',
        desActHosp: 'Consulta Externa',
        desSubActHosp: 'Primera Vez',
        progServir: 'PROG-1',
      },
    ],
  };
}

interface ParsedEvent {
  data: string;
  raw: string;
}

interface SseConnection {
  statusCode: number;
  headers: http.IncomingHttpHeaders;
  events: ParsedEvent[];
  waitFor: (
    predicate: (event: ParsedEvent, parsed: Record<string, unknown>) => boolean,
    timeoutMs?: number,
  ) => Promise<Record<string, unknown>>;
  close: () => Promise<void>;
}

function openSse(port: number, cookie: string): Promise<SseConnection> {
  return new Promise((resolve, reject) => {
    const req = http.get(
      {
        host: '127.0.0.1',
        port,
        path: '/api/events',
        headers: {
          Cookie: cookie,
          Accept: 'text/event-stream',
          Connection: 'keep-alive',
        },
      },
      (res) => {
        const events: ParsedEvent[] = [];
        let buffer = '';
        let closed = false;
        const waiters: Array<() => void> = [];

        const connection: SseConnection = {
          statusCode: res.statusCode ?? 0,
          headers: res.headers,
          events,
          waitFor: (predicate, timeoutMs = 4000) => {
            const tryFind = (): Record<string, unknown> | null => {
              for (const event of events) {
                let parsed: unknown;
                try {
                  parsed = JSON.parse(event.data);
                } catch {
                  continue;
                }
                if (
                  typeof parsed === 'object' &&
                  parsed !== null &&
                  predicate(event, parsed as Record<string, unknown>)
                ) {
                  return parsed as Record<string, unknown>;
                }
              }
              return null;
            };
            const existing = tryFind();
            if (existing) {
              return Promise.resolve(existing);
            }
            return new Promise((resolveWait, rejectWait) => {
              const timer = setTimeout(() => {
                cleanup();
                rejectWait(
                  new Error('Timeout esperando evento SSE en el flujo integral.'),
                );
              }, timeoutMs);
              const check = () => {
                const found = tryFind();
                if (found) {
                  cleanup();
                  resolveWait(found);
                }
              };
              const cleanup = () => {
                clearTimeout(timer);
                const index = waiters.indexOf(check);
                if (index >= 0) {
                  waiters.splice(index, 1);
                }
              };
              waiters.push(check);
              check();
            });
          },
          close: () =>
            new Promise<void>((resolveClose) => {
              if (closed) {
                resolveClose();
                return;
              }
              closed = true;
              req.destroy();
              res.destroy();
              resolveClose();
            }),
        };

        res.setEncoding('utf8');
        res.on('data', (chunk: string) => {
          buffer += chunk.replace(/\r\n/g, '\n');
          let separator = buffer.indexOf('\n\n');
          while (separator >= 0) {
            const raw = buffer.slice(0, separator);
            buffer = buffer.slice(separator + 2);
            const dataLines = raw
              .split('\n')
              .filter((line) => line.startsWith('data:'))
              .map((line) => line.slice(5).replace(/^ /, ''));
            if (dataLines.length > 0) {
              events.push({ data: dataLines.join('\n'), raw });
              for (const waiter of [...waiters]) {
                waiter();
              }
            }
            separator = buffer.indexOf('\n\n');
          }
        });
        res.on('end', () => {
          closed = true;
        });
        res.on('close', () => {
          closed = true;
        });

        resolve(connection);
      },
    );
    req.on('error', reject);
  });
}

describe('Flujo integral de producción (e2e)', () => {
  let ctx: TestAppContext;
  let essalud: Awaited<ReturnType<typeof startMockEsSalud>>;
  let telegram: Awaited<ReturnType<typeof startMockTelegram>>;
  let port: number;
  let currentAvailability: MockEsSaludResponse = {
    status: 200,
    body: availabilityBody([1]),
  };

  beforeAll(async () => {
    essalud = await startMockEsSalud((req) => {
      if (req.path === '/parametroSolicitud') {
        return { status: 200, body: CATALOG_BODY };
      }
      if (req.path === '/programacionDisponible') {
        return currentAvailability;
      }
      return { status: 404, body: { message: 'not found' } };
    });
    telegram = await startMockTelegram(() => ({
      status: 200,
      body: { ok: true, result: { message_id: 501 } },
    }));
    ctx = await createTestApp({
      env: {
        ESSALUD_BASE_URL: essalud.baseUrl,
        TELEGRAM_API_BASE_URL: telegram.baseUrl,
        TELEGRAM_BOT_TOKEN: BOT_TOKEN,
        TELEGRAM_CHAT_ID: '',
        REQUEST_SPACING_MS: '0',
        REQUEST_TIMEOUT_MS: '2000',
        SCHEDULER_ENABLED: 'false',
      },
    });
    await ctx.app.listen(0, '127.0.0.1');
    const address = ctx.app.getHttpServer().address() as AddressInfo;
    port = address.port;
  });

  afterAll(async () => {
    await ctx.close();
    await essalud.close();
    await telegram.close();
  });

  beforeEach(async () => {
    await ctx.dataSource.query('DELETE FROM users');
    essalud.requests.length = 0;
    telegram.requests.length = 0;
    currentAvailability = { status: 200, body: availabilityBody([1]) };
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

  it('cubre perfil, especialidades, monitoreo, chequeo, Telegram, lectura, historial y limpieza sin filtrar secretos', async () => {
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
    const consoleSpies = (['log', 'warn', 'error', 'info', 'debug'] as const).map(
      (method) =>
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
      // Registro con DTO reducido y perfil vinculado.
      const registerResponse = await request(server())
        .post('/api/auth/register')
        .send(validRegisterPayload())
        .expect(201);
      const cookie = extractSessionCookie(registerResponse);
      responses.push(registerResponse.body);
      expect(registerResponse.body).toMatchObject({
        dni: DEFAULT_DNI,
        role: 'user',
      });

      const profile = await request(server())
        .get('/api/me/profile')
        .set('Cookie', cookie)
        .expect(200);
      responses.push(profile.body);
      expect(profile.body).toMatchObject({
        linked: true,
        codCentro: '409',
        desCentro: 'CAP III Metropolitano',
        nombreCompleto: 'PERSONA DE PRUEBA',
        tokenStatus: 'valid',
        telegramChatId: null,
        telegramGlobalFallback: false,
      });

      // Configurar chat de Telegram del usuario.
      const telegramUpdated = await request(server())
        .put('/api/me/telegram')
        .set('Cookie', cookie)
        .send({ chatId: USER_CHAT_ID })
        .expect(200);
      responses.push(telegramUpdated.body);
      expect(telegramUpdated.body.telegramChatId).toBe(USER_CHAT_ID);

      // Especialidades desde EsSalud y luego desde caché.
      const specialties = await request(server())
        .get('/api/me/specialties')
        .set('Cookie', cookie)
        .expect(200);
      responses.push(specialties.body);
      expect(specialties.body).toMatchObject({
        codCentro: '409',
        fromCache: false,
      });
      expect(specialties.body.specialties).toHaveLength(1);
      expect(specialties.body.specialties[0]).toMatchObject({
        codServicioHosp: 'S1',
        desServicioHosp: 'Cardiología',
      });
      expect(specialties.body.specialties[0].activities[0].shifts).toEqual([
        { codTurnoDeseado: '0', desTurnoDeseado: 'Cualquier turno' },
        { codTurnoDeseado: '1', desTurnoDeseado: 'Mañana' },
        { codTurnoDeseado: '2', desTurnoDeseado: 'Tarde' },
        { codTurnoDeseado: '3', desTurnoDeseado: 'Noche' },
      ]);
      const specialtiesCached = await request(server())
        .get('/api/me/specialties')
        .set('Cookie', cookie)
        .expect(200);
      responses.push(specialtiesCached.body);
      expect(specialtiesCached.body.fromCache).toBe(true);

      // Crear monitoreo y comprobar ahora.
      const watchCreated = await request(server())
        .post('/api/me/watches')
        .set('Cookie', cookie)
        .send({
          codServicioHosp: 'S1',
          codActSubAct: 'A1',
          codTurnoDeseado: '1',
        })
        .expect(201);
      responses.push(watchCreated.body);
      const watchId = watchCreated.body.id as string;
      expect(watchCreated.body).toMatchObject({
        codServicioHosp: 'S1',
        desServicioHosp: 'Cardiología',
        codActSubAct: 'A1',
        desActHosp: 'Consulta Externa',
        codTurnoDeseado: '1',
        desTurnoDeseado: 'Mañana',
        enabled: true,
        availability: null,
      });

      const check = await request(server())
        .post('/api/me/check')
        .set('Cookie', cookie)
        .send({})
        .expect(200);
      responses.push(check.body);
      expect(check.body.checked).toBe(1);
      const checkResult = check.body.results[0] as Record<string, unknown>;
      expect(checkResult).toMatchObject({
        watchId,
        status: 'ok',
        hasAvailability: true,
        newAvailability: true,
      });
      const notificationId = checkResult.notificationId as string;
      expect(typeof notificationId).toBe('string');

      // Disponibilidad reflejada en el monitoreo.
      const watches = await request(server())
        .get('/api/me/watches')
        .set('Cookie', cookie)
        .expect(200);
      responses.push(watches.body);
      expect(watches.body.items).toHaveLength(1);
      expect(watches.body.items[0]).toMatchObject({
        id: watchId,
        lastStatus: 'ok',
        lastError: null,
        availability: { totalCupos: 1 },
      });
      expect(typeof watches.body.items[0].lastAvailableAt).toBe('string');
      expect(watches.body.items[0].availability.slots[0]).toMatchObject({
        apeNomProf: 'DRA. PEREZ',
        fechaCitaProg: '2026-03-01',
        hora: '08:30',
        nroCupo: 1,
      });

      // Historial de disponibilidad.
      const schedules = await request(server())
        .get('/api/me/schedules')
        .set('Cookie', cookie)
        .expect(200);
      responses.push(schedules.body);
      expect(schedules.body).toMatchObject({ total: 1, page: 1 });
      expect(schedules.body.items[0]).toMatchObject({
        watchId,
        codCentro: '409',
        totalCupos: 1,
      });
      expect(typeof schedules.body.items[0].signature).toBe('string');
      expect(schedules.body.items[0].watch).toMatchObject({
        id: watchId,
        desServicioHosp: 'Cardiología',
        codTurnoDeseado: '1',
      });

      // Notificación en app y entrega Telegram enviada.
      const notifications = await request(server())
        .get('/api/me/notifications')
        .set('Cookie', cookie)
        .expect(200);
      responses.push(notifications.body);
      expect(notifications.body).toMatchObject({
        total: 1,
        unreadCount: 1,
      });
      const notification = notifications.body.items[0] as Record<
        string,
        unknown
      >;
      expect(notification).toMatchObject({
        id: notificationId,
        type: 'appointment',
        readAt: null,
      });
      expect(String(notification.title)).toContain('Cardiología');
      expect(String(notification.body)).toContain('Cupos disponibles: 1');
      expect(notification.telegram).toMatchObject({
        status: 'sent',
        chatId: USER_CHAT_ID,
        attempts: 1,
        error: null,
        telegramMessageId: 501,
      });

      // Mock de Telegram recibió la petición correcta.
      expect(telegram.requests).toHaveLength(1);
      const telegramRequest = telegram.requests[0];
      expect(telegramRequest.method).toBe('POST');
      expect(telegramRequest.path).toBe(`/bot${BOT_TOKEN}/sendMessage`);
      expect(telegramRequest.headers['content-type']).toMatch(
        /application\/json/,
      );
      const telegramBody = telegramRequest.body as {
        chat_id: string;
        text: string;
        disable_web_page_preview: boolean;
      };
      expect(telegramBody.chat_id).toBe(USER_CHAT_ID);
      expect(telegramBody.disable_web_page_preview).toBe(true);
      expect(telegramBody.text).toContain('Cardiología');
      expect(telegramBody.text).toContain('2026-03-01');
      expect(telegramBody.text).toContain('08:30');
      expect(telegramBody.text).toContain('Cupos disponibles: 1');
      expect(telegramBody.text).toContain('DRA. PEREZ');

      // Marcar leída y contar no leídas.
      const marked = await request(server())
        .post(`/api/me/notifications/${notificationId}/read`)
        .set('Cookie', cookie)
        .expect(200);
      responses.push(marked.body);
      expect(typeof marked.body.readAt).toBe('string');
      const unread = await request(server())
        .get('/api/me/notifications/unread-count')
        .set('Cookie', cookie)
        .expect(200);
      responses.push(unread.body);
      expect(unread.body).toEqual({ unreadCount: 0 });

      // Deshabilitar: una comprobación ya no lo revisa.
      const disabled = await request(server())
        .patch(`/api/me/watches/${watchId}`)
        .set('Cookie', cookie)
        .send({ enabled: false })
        .expect(200);
      responses.push(disabled.body);
      expect(disabled.body.enabled).toBe(false);
      const checkSkipped = await request(server())
        .post('/api/me/check')
        .set('Cookie', cookie)
        .send({})
        .expect(200);
      responses.push(checkSkipped.body);
      expect(checkSkipped.body).toEqual({ checked: 0, results: [] });

      // Eliminar el monitoreo limpia su historial de disponibilidad y conserva
      // la notificación ya emitida.
      await request(server())
        .delete(`/api/me/watches/${watchId}`)
        .set('Cookie', cookie)
        .expect(204);
      const watchesAfter = await request(server())
        .get('/api/me/watches')
        .set('Cookie', cookie)
        .expect(200);
      responses.push(watchesAfter.body);
      expect(watchesAfter.body).toEqual({ items: [] });
      const schedulesAfter = await request(server())
        .get('/api/me/schedules')
        .set('Cookie', cookie)
        .expect(200);
      responses.push(schedulesAfter.body);
      expect(schedulesAfter.body).toMatchObject({ total: 0, items: [] });
      const notificationsAfter = await request(server())
        .get('/api/me/notifications')
        .set('Cookie', cookie)
        .expect(200);
      responses.push(notificationsAfter.body);
      expect(notificationsAfter.body.total).toBe(1);
      expect(notificationsAfter.body.items[0].telegram).toMatchObject({
        status: 'sent',
        telegramMessageId: 501,
      });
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
  });

  it('emite eventos SSE del flujo sin exponer tokens de Telegram ni de EsSalud', async () => {
    const user = await registerUser();
    await request(server())
      .put('/api/me/telegram')
      .set('Cookie', user.cookie)
      .send({ chatId: USER_CHAT_ID })
      .expect(200);
    const sse = await openSse(port, user.cookie);
    try {
      expect(sse.statusCode).toBe(200);
      expect(sse.headers['content-type']).toMatch(/^text\/event-stream/);
      expect(sse.headers['cache-control']).toContain('no-cache');
      expect(sse.headers['cache-control']).toContain('no-transform');

      const watchResponse = await request(server())
        .post('/api/me/watches')
        .set('Cookie', user.cookie)
        .send({
          codServicioHosp: 'S1',
          codActSubAct: 'A1',
          codTurnoDeseado: '1',
        })
        .expect(201);
      const watchId = watchResponse.body.id as string;

      await sse.waitFor(
        (_event, parsed) =>
          parsed.type === 'watch' && parsed.watchId === watchId,
      );

      const check = await request(server())
        .post('/api/me/check')
        .set('Cookie', user.cookie)
        .send({})
        .expect(200);
      const notificationId = (check.body.results as Array<Record<string, unknown>>)[0]
        .notificationId as string;

      const availabilityEvent = await sse.waitFor(
        (_event, parsed) =>
          parsed.type === 'availability' && parsed.watchId === watchId,
      );
      expect(availabilityEvent).toEqual({
        type: 'availability',
        watchId,
      });
      const notificationEvent = await sse.waitFor(
        (_event, parsed) =>
          parsed.type === 'notification' &&
          (parsed.notification as { id?: string }).id === notificationId,
      );
      expect(
        (notificationEvent.notification as { telegram?: unknown }).telegram,
      ).toMatchObject({
        status: 'sent',
        chatId: USER_CHAT_ID,
        telegramMessageId: 501,
      });
      const telegramEvent = await sse.waitFor(
        (_event, parsed) =>
          parsed.type === 'telegram' &&
          (parsed.notification as { id?: string }).id === notificationId,
      );
      expect(
        (telegramEvent.notification as { telegram?: unknown }).telegram,
      ).toMatchObject({ status: 'sent', attempts: 1 });

      const serializedEvents = JSON.stringify(sse.events);
      expect(serializedEvents).not.toContain(BOT_TOKEN);
      expect(serializedEvents).not.toContain(DEFAULT_ACCESS_TOKEN);
      expect(serializedEvents).not.toContain(DEFAULT_REFRESH_TOKEN);
    } finally {
      await sse.close();
    }
  });
});
