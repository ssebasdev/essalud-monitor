import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { EventsService } from '../src/events/events.service';
import {
  DEFAULT_DNI,
  extractSessionCookie,
  validRegisterPayload,
} from './helpers/fixtures';
import { startMockEsSalud } from './helpers/mock-essalud-server';
import {
  MockTelegramResponse,
  startMockTelegram,
} from './helpers/mock-telegram-server';
import { createTestApp, TestAppContext } from './helpers/test-app';

const SECOND_DNI = '00000020';
const BOT_TOKEN = 'SSE-BOT-TOKEN-SECRET';
const CHAT_ID = '700001';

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

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function openSse(
  port: number,
  cookie: string,
): Promise<SseConnection> {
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
        const waiters: Array<() => void> = [];
        let buffer = '';
        let closed = false;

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
                  new Error(
                    `Timeout esperando evento SSE. Recibidos: ${JSON.stringify(
                      events.map((e) => e.data),
                    )}`,
                  ),
                );
              }, timeoutMs);
              const check = () => {
                const found = tryFind();
                if (found) {
                  cleanup();
                  resolveWait(found);
                }
              };
              const onNew = () => check();
              waiters.push(onNew);
              const cleanup = () => {
                clearTimeout(timer);
                const index = waiters.indexOf(onNew);
                if (index >= 0) {
                  waiters.splice(index, 1);
                }
              };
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
    req.on('error', (error) => {
      reject(error);
    });
  });
}

describe('SSE /api/events (e2e)', () => {
  let ctx: TestAppContext;
  let essalud: Awaited<ReturnType<typeof startMockEsSalud>>;
  let telegram: Awaited<ReturnType<typeof startMockTelegram>>;
  let port: number;
  let currentAvailability: Record<string, unknown> = availabilityBody([1]);
  let currentTelegram: MockTelegramResponse = {
    status: 200,
    body: { ok: true, result: { message_id: 501 } },
  };

  const server = () => ctx.app.getHttpServer();

  beforeAll(async () => {
    essalud = await startMockEsSalud((req) => {
      if (req.path === '/parametroSolicitud') {
        return { status: 200, body: CATALOG_BODY };
      }
      if (req.path === '/programacionDisponible') {
        return { status: 200, body: currentAvailability };
      }
      return { status: 404, body: { message: 'not found' } };
    });
    telegram = await startMockTelegram(() => currentTelegram);
    ctx = await createTestApp({
      env: {
        ESSALUD_BASE_URL: essalud.baseUrl,
        REQUEST_TIMEOUT_MS: '800',
        REQUEST_SPACING_MS: '0',
        TELEGRAM_BOT_TOKEN: BOT_TOKEN,
        TELEGRAM_CHAT_ID: CHAT_ID,
        TELEGRAM_API_BASE_URL: telegram.baseUrl,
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
    currentAvailability = availabilityBody([1]);
    currentTelegram = {
      status: 200,
      body: { ok: true, result: { message_id: 501 } },
    };
  });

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

  async function createWatch(
    cookie: string,
  ): Promise<Record<string, unknown>> {
    const response = await request(server())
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

  async function checkNow(
    cookie: string,
  ): Promise<Record<string, unknown>> {
    const response = await request(server())
      .post('/api/me/check')
      .set('Cookie', cookie)
      .send({})
      .expect(200);
    return response.body as Record<string, unknown>;
  }

  it('abre text/event-stream con headers anti-buffering y recibe eventos solo del propio usuario', async () => {
    const userA = await registerUser();
    const userB = await registerUser(SECOND_DNI);

    const sseA = await openSse(port, userA.cookie);
    const sseB = await openSse(port, userB.cookie);

    try {
      expect(sseA.statusCode).toBe(200);
      expect(sseA.headers['content-type']).toMatch(/^text\/event-stream/);
      expect(sseA.headers['cache-control']).toContain('no-cache');
      expect(sseA.headers['cache-control']).toContain('no-transform');
      expect(sseA.headers['x-accel-buffering']).toBe('no');
      expect(sseA.headers.pragma).toBe('no-cache');
      expect(sseB.statusCode).toBe(200);

      const watchA = await createWatch(userA.cookie);
      const watchEventA = await sseA.waitFor(
        (_e, parsed) =>
          parsed.type === 'watch' && parsed.watchId === watchA.id,
      );
      expect(watchEventA).toEqual({ type: 'watch', watchId: watchA.id });

      await sleep(150);
      expect(sseB.events).toHaveLength(0);

      const check = await checkNow(userA.cookie);
      const result = (check.results as Array<Record<string, unknown>>)[0];
      expect(result.newAvailability).toBe(true);
      const notificationId = result.notificationId as string;

      const availabilityEvent = await sseA.waitFor(
        (_e, parsed) =>
          parsed.type === 'availability' && parsed.watchId === watchA.id,
      );
      expect(availabilityEvent).toEqual({
        type: 'availability',
        watchId: watchA.id,
      });

      const notificationEvent = await sseA.waitFor(
        (_e, parsed) => parsed.type === 'notification',
      );
      const notification = notificationEvent.notification as Record<
        string,
        unknown
      >;
      expect(notification.id).toBe(notificationId);
      expect(notification.type).toBe('appointment');
      expect(notification.telegram).toMatchObject({
        status: 'sent',
        chatId: CHAT_ID,
        attempts: 1,
        telegramMessageId: 501,
      });

      const telegramEvent = await sseA.waitFor(
        (_e, parsed) => parsed.type === 'telegram',
      );
      expect(
        (telegramEvent.notification as Record<string, unknown>).telegram,
      ).toMatchObject({ status: 'sent', attempts: 1 });

      const aTypes = sseA.events.map(
        (event) => (JSON.parse(event.data) as { type: string }).type,
      );
      expect(aTypes).toEqual([
        'watch',
        'availability',
        'watch',
        'notification',
        'telegram',
      ]);

      const serializedEvents = JSON.stringify(sseA.events);
      expect(serializedEvents).not.toContain(BOT_TOKEN);
      expect(serializedEvents).not.toContain('DEFAULT_ACCESS_TOKEN');
      expect(sseB.events).toHaveLength(0);

      await request(server())
        .put('/api/me/telegram')
        .set('Cookie', userA.cookie)
        .send({ chatId: '555666' })
        .expect(200);
      const profileEvent = await sseA.waitFor(
        (_e, parsed) => parsed.type === 'profile',
      );
      expect(profileEvent).toEqual({ type: 'profile' });
      await sleep(100);
      expect(sseB.events).toHaveLength(0);

      currentTelegram = {
        status: 500,
        body: { ok: false, description: `chat not found ${BOT_TOKEN}` },
      };
      currentAvailability = availabilityBody([2]);
      await checkNow(userA.cookie);
      const failedEvent = await sseA.waitFor(
        (_e, parsed) =>
          parsed.type === 'telegram' &&
          (parsed.notification as { telegram?: { status?: string } })
            ?.telegram?.status === 'failed',
      );
      expect(
        JSON.stringify(failedEvent),
      ).not.toContain(BOT_TOKEN);
      const failedNotificationId = (
        failedEvent.notification as { id: string }
      ).id;

      const sseAEventCountBeforeRetry = sseA.events.length;
      currentTelegram = {
        status: 200,
        body: { ok: true, result: { message_id: 888 } },
      };
      await request(server())
        .post(`/api/me/notifications/${failedNotificationId}/telegram/retry`)
        .set('Cookie', userA.cookie)
        .expect(200);
      const retriedEvent = await sseA.waitFor(
        (_e, parsed) =>
          parsed.type === 'telegram' &&
          (parsed.notification as { id?: string }).id ===
            failedNotificationId &&
          (parsed.notification as { telegram?: { status?: string } })
            ?.telegram?.status === 'sent',
      );
      expect(
        (retriedEvent.notification as { telegram: Record<string, unknown> })
          .telegram,
      ).toMatchObject({ status: 'sent', attempts: 2 });
      const retryTypes = sseA.events
        .slice(sseAEventCountBeforeRetry)
        .map(
          (event) => (JSON.parse(event.data) as { type: string }).type,
        );
      expect(retryTypes).toEqual(['telegram']);

      const watchB = await createWatch(userB.cookie);
      const bEvent = await sseB.waitFor(
        (_e, parsed) =>
          parsed.type === 'watch' && parsed.watchId === watchB.id,
      );
      expect(bEvent).toEqual({ type: 'watch', watchId: watchB.id });
      await sleep(100);
      const aEventsStillAt = sseA.events.filter(
        (event) =>
          (JSON.parse(event.data) as { watchId?: string }).watchId ===
          watchB.id,
      );
      expect(aEventsStillAt).toEqual([]);
    } finally {
      await sseA.close();
      await sseB.close();
    }
  });

  it('limpia la suscripción del usuario al desconectarse el cliente', async () => {
    const user = await registerUser();
    const sse = await openSse(port, user.cookie);
    const eventsService = ctx.app.get(EventsService) as unknown as {
      streams: Map<string, Set<unknown>>;
    };

    expect(eventsService.streams.get(user.id)?.size).toBe(1);
    await sse.close();

    let cleaned = false;
    for (let attempt = 0; attempt < 40; attempt += 1) {
      if (!eventsService.streams.has(user.id)) {
        cleaned = true;
        break;
      }
      await sleep(25);
    }
    expect(cleaned).toBe(true);

    await request(server())
      .post('/api/me/watches')
      .set('Cookie', user.cookie)
      .send({
        codServicioHosp: 'S1',
        codActSubAct: 'A1',
        codTurnoDeseado: '1',
      })
      .expect(201);
  });
});
