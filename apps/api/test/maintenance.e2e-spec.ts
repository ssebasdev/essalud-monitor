import { MaintenanceService } from '../src/maintenance/maintenance.service';
import { createTestApp, TestAppContext } from './helpers/test-app';

const USER_ID = 'user-maint-1';
const WATCH_ID = 'watch-maint-1';

async function insertBaseUserAndWatch(ctx: TestAppContext): Promise<void> {
  await ctx.dataSource.query(
    `INSERT INTO users (id, dni, password_hash, role) VALUES (?, ?, ?, 'user')`,
    [USER_ID, '00000050', 'hash'],
  );
  await ctx.dataSource.query(
    `INSERT INTO watches (id, user_id, cod_servicio_hosp, cod_act_sub_act, cod_turno_deseado)
     VALUES (?, ?, 'S1', 'A1', '1')`,
    [WATCH_ID, USER_ID],
  );
}

async function insertSession(
  ctx: TestAppContext,
  id: string,
  expiresAt: string,
  revokedAt: string | null,
): Promise<void> {
  await ctx.dataSource.query(
    `INSERT INTO sessions (id, user_id, token_hash, expires_at, revoked_at)
     VALUES (?, ?, ?, ?, ?)`,
    [id, USER_ID, `hash-${id}`, expiresAt, revokedAt],
  );
}

async function insertAvailability(
  ctx: TestAppContext,
  id: string,
  detectedAt: string,
): Promise<void> {
  await ctx.dataSource.query(
    `INSERT INTO availability_records
      (id, user_id, watch_id, cod_centro, signature, total_cupos, slots_json, detected_at)
     VALUES (?, ?, ?, '409', ?, 1, '[]', ?)`,
    [id, USER_ID, WATCH_ID, `sig-${id}`, detectedAt],
  );
}

async function insertNotificationWithDelivery(
  ctx: TestAppContext,
  id: string,
  createdAt: string,
  availabilityRecordId: string | null,
): Promise<void> {
  await ctx.dataSource.query(
    `INSERT INTO notifications
      (id, user_id, watch_id, availability_record_id, type, title, body, created_at)
     VALUES (?, ?, ?, ?, 'appointment', 'Título', 'Cuerpo', ?)`,
    [id, USER_ID, WATCH_ID, availabilityRecordId, createdAt],
  );
  await ctx.dataSource.query(
    `INSERT INTO telegram_deliveries
      (id, notification_id, chat_id, status, attempts, created_at, updated_at)
     VALUES (?, ?, '123', 'sent', 1, ?, ?)`,
    [`del-${id}`, id, createdAt, createdAt],
  );
}

describe('Mantenimiento y retención (e2e)', () => {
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

  it('limpia sesiones vencidas/revocadas y, con RETENTION_DAYS=90, solo el historial antiguo', async () => {
    const fakeNow = new Date('2026-06-01T00:00:00.000Z');
    await insertBaseUserAndWatch(ctx);

    await insertSession(ctx, 's-active', '2026-07-01T00:00:00.000Z', null);
    await insertSession(ctx, 's-expired', '2026-05-31T23:59:59.000Z', null);
    await insertSession(
      ctx,
      's-revoked',
      '2026-07-01T00:00:00.000Z',
      '2026-05-20T00:00:00.000Z',
    );

    await insertAvailability(ctx, 'av-old', '2026-01-01T00:00:00.000Z');
    await insertAvailability(ctx, 'av-new', '2026-05-31T00:00:00.000Z');

    await insertNotificationWithDelivery(
      ctx,
      'n-old',
      '2026-01-01T00:00:00.000Z',
      'av-old',
    );
    await insertNotificationWithDelivery(
      ctx,
      'n-new',
      '2026-05-31T00:00:00.000Z',
      'av-new',
    );

    const service = ctx.app.get(MaintenanceService);
    const result = await service.runCleanup(fakeNow);

    expect(result).toEqual({
      deletedSessions: 2,
      deletedNotifications: 1,
      deletedAvailabilityRecords: 1,
    });

    const sessions = await ctx.dataSource.query(
      'SELECT id FROM sessions ORDER BY id',
    );
    expect(sessions).toEqual([{ id: 's-active' }]);

    const notifications = await ctx.dataSource.query(
      'SELECT id FROM notifications ORDER BY id',
    );
    expect(notifications).toEqual([{ id: 'n-new' }]);

    const deliveries = await ctx.dataSource.query(
      'SELECT notification_id FROM telegram_deliveries ORDER BY notification_id',
    );
    expect(deliveries).toEqual([{ notification_id: 'n-new' }]);

    const availability = await ctx.dataSource.query(
      'SELECT id FROM availability_records ORDER BY id',
    );
    expect(availability).toEqual([{ id: 'av-new' }]);

    // Usuarios y monitoreos se conservan.
    const users = await ctx.dataSource.query('SELECT id FROM users');
    expect(users).toEqual([{ id: USER_ID }]);
    const watches = await ctx.dataSource.query('SELECT id FROM watches');
    expect(watches).toEqual([{ id: WATCH_ID }]);
  });

  it('en una segunda ejecución sin datos antiguos devuelve conteos en cero', async () => {
    await insertBaseUserAndWatch(ctx);
    await insertSession(ctx, 's-active', '2026-07-01T00:00:00.000Z', null);
    const service = ctx.app.get(MaintenanceService);
    const result = await service.runCleanup(
      new Date('2026-06-01T00:00:00.000Z'),
    );
    expect(result).toEqual({
      deletedSessions: 0,
      deletedNotifications: 0,
      deletedAvailabilityRecords: 0,
    });
  });

  it('programa el intervalo diario con unref y onModuleDestroy lo limpia', async () => {
    const timerCtx = await createTestApp();
    try {
      const service = timerCtx.app.get(MaintenanceService) as unknown as {
        timer: NodeJS.Timeout | null;
        onModuleDestroy: () => void;
      };
      expect(service.timer).not.toBeNull();
      expect(service.timer?.hasRef()).toBe(false);
      service.onModuleDestroy();
      expect(service.timer).toBeNull();
    } finally {
      await timerCtx.close();
    }
  });
});

describe('Mantenimiento con RETENTION_DAYS=0 (e2e)', () => {
  let ctx: TestAppContext;

  beforeAll(async () => {
    ctx = await createTestApp({ env: { RETENTION_DAYS: '0' } });
  });

  afterAll(async () => {
    await ctx.close();
  });

  beforeEach(async () => {
    await ctx.dataSource.query('DELETE FROM users');
  });

  it('conserva todo el historial y solo elimina sesiones vencidas o revocadas', async () => {
    const fakeNow = new Date('2026-06-01T00:00:00.000Z');
    await insertBaseUserAndWatch(ctx);
    await insertSession(ctx, 's-active', '2026-07-01T00:00:00.000Z', null);
    await insertSession(ctx, 's-expired', '2026-05-31T23:59:59.000Z', null);
    await insertSession(
      ctx,
      's-revoked',
      '2026-07-01T00:00:00.000Z',
      '2026-05-20T00:00:00.000Z',
    );
    await insertAvailability(ctx, 'av-old', '2026-01-01T00:00:00.000Z');
    await insertNotificationWithDelivery(
      ctx,
      'n-old',
      '2026-01-01T00:00:00.000Z',
      'av-old',
    );

    const service = ctx.app.get(MaintenanceService);
    const result = await service.runCleanup(fakeNow);

    expect(result).toEqual({
      deletedSessions: 2,
      deletedNotifications: 0,
      deletedAvailabilityRecords: 0,
    });

    const sessions = await ctx.dataSource.query('SELECT id FROM sessions');
    expect(sessions).toEqual([{ id: 's-active' }]);
    const notifications = await ctx.dataSource.query(
      'SELECT id FROM notifications',
    );
    expect(notifications).toEqual([{ id: 'n-old' }]);
    const deliveries = await ctx.dataSource.query(
      'SELECT id FROM telegram_deliveries',
    );
    expect(deliveries).toHaveLength(1);
    const availability = await ctx.dataSource.query(
      'SELECT id FROM availability_records',
    );
    expect(availability).toEqual([{ id: 'av-old' }]);
  });
});
