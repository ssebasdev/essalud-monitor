import request from 'supertest';
import { createTestApp, TestAppContext } from './helpers/test-app';

const OLD_DATE = '2020-01-01T00:00:00.000Z';

describe('Base de datos, migraciones y esquema (e2e)', () => {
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

  const query = (sql: string, params: unknown[] = []) =>
    ctx.dataSource.query(sql, params);

  async function insertUser(
    overrides: {
      id?: string;
      dni?: string;
      role?: string;
      passwordHash?: string;
      createdAt?: string;
      updatedAt?: string;
    } = {},
  ): Promise<void> {
    const now = new Date().toISOString();
    await query(
      `INSERT INTO users (id, dni, password_hash, role, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        overrides.id ?? 'user-1',
        overrides.dni ?? '00000020',
        overrides.passwordHash ?? 'hash-falso',
        overrides.role ?? 'user',
        overrides.createdAt ?? now,
        overrides.updatedAt ?? now,
      ],
    );
  }

  async function insertWatch(
    overrides: {
      id?: string;
      userId?: string;
      codServicio?: string;
      codActividad?: string;
      codTurno?: string;
      enabled?: number;
      availableSignature?: string | null;
      availabilityJson?: string | null;
    } = {},
  ): Promise<void> {
    const now = new Date().toISOString();
    await query(
      `INSERT INTO watches (
         id, user_id, cod_servicio_hosp, cod_act_sub_act, cod_turno_deseado,
         enabled, available_signature, availability_json, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        overrides.id ?? 'watch-1',
        overrides.userId ?? 'user-1',
        overrides.codServicio ?? 'SERV-1',
        overrides.codActividad ?? 'ACT-1',
        overrides.codTurno ?? '0',
        overrides.enabled ?? 1,
        overrides.availableSignature === undefined
          ? null
          : overrides.availableSignature,
        overrides.availabilityJson === undefined
          ? null
          : overrides.availabilityJson,
        now,
        now,
      ],
    );
  }

  it('expone /api/health público con cabeceras de seguridad', async () => {
    const response = await request(ctx.app.getHttpServer())
      .get('/api/health')
      .expect(200);
    expect(response.body).toEqual({ ok: true });
    expect(response.headers['x-content-type-options']).toBe('nosniff');
  });

  it('aplica la migración inicial con todas las tablas e índices esperados', async () => {
    const tables = (await query(
      `SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name`,
    )) as Array<{ name: string }>;
    const tableNames = tables.map((row) => row.name);
    expect(tableNames).toEqual(
      expect.arrayContaining([
        'availability_records',
        'essalud_profiles',
        'migrations',
        'notifications',
        'sessions',
        'telegram_deliveries',
        'users',
        'watches',
      ]),
    );
    expect(tableNames).not.toContain('schema_migrations');

    const migrations = (await query(
      'SELECT name FROM migrations',
    )) as Array<{ name: string }>;
    expect(migrations.map((row) => row.name)).toContain(
      'InitialSchema1766188800000',
    );

    const indexes = (await query(
      `SELECT name FROM sqlite_master WHERE type = 'index' AND name LIKE 'idx_%'`,
    )) as Array<{ name: string }>;
    const indexNames = indexes.map((row) => row.name);
    for (const expected of [
      'idx_sessions_user_id',
      'idx_sessions_expires_at',
      'idx_watches_user_enabled',
      'idx_availability_records_user_detected',
      'idx_availability_records_watch_detected',
      'idx_notifications_user_created',
      'idx_notifications_user_read',
      'idx_telegram_deliveries_status',
    ]) {
      expect(indexNames).toContain(expected);
    }

    const triggers = (await query(
      `SELECT name FROM sqlite_master WHERE type = 'trigger' ORDER BY name`,
    )) as Array<{ name: string }>;
    expect(triggers.map((row) => row.name)).toEqual(
      expect.arrayContaining([
        'trg_users_updated_at',
        'trg_essalud_profiles_updated_at',
        'trg_watches_updated_at',
        'trg_telegram_deliveries_updated_at',
      ]),
    );
  });

  it('activa WAL, foreign_keys y busy_timeout en la conexión', async () => {
    const journal = (await query('PRAGMA journal_mode')) as Array<{
      journal_mode: string;
    }>;
    expect(journal[0].journal_mode.toLowerCase()).toBe('wal');

    const foreignKeys = (await query('PRAGMA foreign_keys')) as Array<{
      foreign_keys: number;
    }>;
    expect(foreignKeys[0].foreign_keys).toBe(1);

    const busyTimeout = (await query('PRAGMA busy_timeout')) as Array<{
      timeout: number;
    }>;
    expect(busyTimeout[0].timeout).toBe(5000);
  });

  it('aplica CHECK y UNIQUE de users y watches', async () => {
    await expect(
      insertUser({ role: 'superadmin' }),
    ).rejects.toThrow();
    await expect(insertUser({ dni: '1234567' })).rejects.toThrow();
    await expect(insertUser({ dni: 'abcdefgh' })).rejects.toThrow();

    await insertUser();
    await expect(insertUser({ id: 'user-2' })).rejects.toThrow();

    await insertWatch();
    await expect(insertWatch({ id: 'watch-2' })).rejects.toThrow();
    await expect(
      insertWatch({ id: 'watch-3', codServicio: 'SERV-3', codTurno: '4' }),
    ).rejects.toThrow();
    await expect(
      insertWatch({ id: 'watch-4', codServicio: 'SERV-4', enabled: 2 }),
    ).rejects.toThrow();
    await expect(
      insertWatch({
        id: 'watch-5',
        codServicio: 'SERV-5',
        availableSignature: 'sig-sin-json',
      }),
    ).rejects.toThrow();
    await expect(
      insertWatch({
        id: 'watch-6',
        codServicio: 'SERV-6',
        availabilityJson: '{"slots":[]}',
      }),
    ).rejects.toThrow();

    await insertWatch({
      id: 'watch-7',
      codServicio: 'SERV-7',
      availableSignature: 'sig-1',
      availabilityJson: '{"slots":[]}',
    });
    await expect(
      query(
        `UPDATE watches SET last_status = 'desconocido' WHERE id = 'watch-7'`,
      ),
    ).rejects.toThrow();
  });

  it('aplica CHECK, FKs y cascadas en el resto de tablas', async () => {
    await insertUser();
    await query(
      `INSERT INTO essalud_profiles (user_id, token_status) VALUES (?, ?)`,
      ['user-1', 'valid'],
    );
    await expect(
      query(`UPDATE essalud_profiles SET token_status = 'otro'`),
    ).rejects.toThrow();

    await query(
      `INSERT INTO sessions (id, user_id, token_hash, expires_at)
       VALUES (?, ?, ?, ?)`,
      ['session-1', 'user-1', 'hash-sesion-1', new Date().toISOString()],
    );
    await insertWatch();

    await expect(
      query(
        `INSERT INTO availability_records
           (id, user_id, watch_id, cod_centro, signature, total_cupos, slots_json)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        ['avail-bad', 'user-1', 'watch-1', '409', 'sig', 0, '[]'],
      ),
    ).rejects.toThrow();
    await expect(
      query(
        `INSERT INTO availability_records
           (id, user_id, watch_id, cod_centro, signature, total_cupos, slots_json)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        ['avail-bad2', 'user-1', 'watch-inexistente', '409', 'sig', 1, '[]'],
      ),
    ).rejects.toThrow();

    await query(
      `INSERT INTO availability_records
         (id, user_id, watch_id, cod_centro, signature, total_cupos, slots_json)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ['avail-1', 'user-1', 'watch-1', '409', 'sig', 2, '[]'],
    );

    await expect(
      query(
        `INSERT INTO notifications (id, user_id, type, title, body)
         VALUES (?, ?, ?, ?, ?)`,
        ['notif-bad', 'user-1', 'otro', 'T', 'B'],
      ),
    ).rejects.toThrow();

    await query(
      `INSERT INTO notifications
         (id, user_id, watch_id, availability_record_id, type, title, body)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ['notif-1', 'user-1', 'watch-1', 'avail-1', 'appointment', 'T', 'B'],
    );

    await expect(
      query(
        `INSERT INTO telegram_deliveries
           (id, notification_id, chat_id, status, attempts)
         VALUES (?, ?, ?, ?, ?)`,
        ['tg-bad', 'notif-1', 'chat-1', 'queued', 0],
      ),
    ).rejects.toThrow();
    await expect(
      query(
        `INSERT INTO telegram_deliveries
           (id, notification_id, chat_id, status, attempts)
         VALUES (?, ?, ?, ?, ?)`,
        ['tg-bad2', 'notif-1', 'chat-1', 'pending', -1],
      ),
    ).rejects.toThrow();

    await query(
      `INSERT INTO telegram_deliveries
         (id, notification_id, chat_id, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        'tg-1',
        'notif-1',
        'chat-1',
        'pending',
        OLD_DATE,
        OLD_DATE,
      ],
    );
    await expect(
      query(
        `INSERT INTO telegram_deliveries (id, notification_id, chat_id, status)
         VALUES (?, ?, ?, ?)`,
        ['tg-2', 'notif-1', 'chat-1', 'pending'],
      ),
    ).rejects.toThrow();

    await query(`DELETE FROM users WHERE id = ?`, ['user-1']);
    for (const table of [
      'users',
      'essalud_profiles',
      'sessions',
      'watches',
      'availability_records',
      'notifications',
      'telegram_deliveries',
    ]) {
      const rows = (await query(
        `SELECT COUNT(*) AS count FROM ${table}`,
      )) as Array<{ count: number }>;
      expect(rows[0].count).toBe(0);
    }
  });

  it('actualiza updated_at mediante triggers en las tablas que lo tienen', async () => {
    await insertUser({ createdAt: OLD_DATE, updatedAt: OLD_DATE });
    await query(`UPDATE users SET password_hash = ? WHERE id = ?`, [
      'nuevo-hash',
      'user-1',
    ]);

    await query(
      `INSERT INTO essalud_profiles (user_id, token_status, created_at, updated_at)
       VALUES (?, ?, ?, ?)`,
      ['user-1', 'valid', OLD_DATE, OLD_DATE],
    );
    await query(
      `UPDATE essalud_profiles SET token_error = ? WHERE user_id = ?`,
      ['err', 'user-1'],
    );

    await insertWatch();
    await query(
      `UPDATE watches SET created_at = ?, updated_at = ? WHERE id = ?`,
      [OLD_DATE, OLD_DATE, 'watch-1'],
    );
    await query(`UPDATE watches SET enabled = 0 WHERE id = ?`, ['watch-1']);

    await query(
      `INSERT INTO notifications (id, user_id, type, title, body)
       VALUES (?, ?, ?, ?, ?)`,
      ['notif-1', 'user-1', 'system', 'T', 'B'],
    );
    await query(
      `INSERT INTO telegram_deliveries
         (id, notification_id, chat_id, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      ['tg-1', 'notif-1', 'chat-1', 'pending', OLD_DATE, OLD_DATE],
    );
    await query(
      `UPDATE telegram_deliveries SET status = 'sent' WHERE id = ?`,
      ['tg-1'],
    );

    const isoPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
    const checked = [
      ['users', 'id', 'user-1'],
      ['essalud_profiles', 'user_id', 'user-1'],
      ['watches', 'id', 'watch-1'],
      ['telegram_deliveries', 'id', 'tg-1'],
    ] as const;

    for (const [table, keyColumn, keyValue] of checked) {
      const rows = (await query(
        `SELECT updated_at FROM ${table} WHERE ${keyColumn} = ?`,
        [keyValue],
      )) as Array<{ updated_at: string }>;
      expect(rows[0].updated_at).not.toBe(OLD_DATE);
      expect(rows[0].updated_at).toMatch(isoPattern);
    }
  });
});
