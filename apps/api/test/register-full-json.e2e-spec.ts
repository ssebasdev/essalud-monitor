import request from 'supertest';
import { TokenEncryptionService } from '../src/security/token-encryption.service';
import {
  DEFAULT_ACCESS_TOKEN,
  DEFAULT_DNI,
  DEFAULT_PASSWORD,
  DEFAULT_REFRESH_TOKEN,
} from './helpers/fixtures';
import { createTestApp, TestAppContext } from './helpers/test-app';

function fullLoginJson(overrides: {
  codResult?: unknown;
  successLogin?: unknown;
  paciente?: Record<string, unknown>;
  credenciales?: Record<string, unknown>;
} = {}): Record<string, unknown> {
  return {
    codResult: overrides.codResult ?? 1,
    data: {
      successLogin: overrides.successLogin ?? true,
      paciente: {
        codCentro: '409',
        desCentro: 'CAP III Metropolitano',
        nombreCompleto: 'PERSONA DE PRUEBA',
        tipoDocumento: '1',
        numeroDocumento: DEFAULT_DNI,
        direccion: 'AVENIDA SECRETA 123',
        telefono: '999888777',
        ...overrides.paciente,
      },
      credenciales: {
        tipo_documento: '1',
        numero_documento: DEFAULT_DNI,
        access_token: DEFAULT_ACCESS_TOKEN,
        refresh_token: DEFAULT_REFRESH_TOKEN,
        expires_in: 86400,
        scope: 'scope-extra-privado',
        ...overrides.credenciales,
      },
    },
  };
}

function registerBody(essaludLogin: Record<string, unknown>): Record<string, unknown> {
  return {
    dni: DEFAULT_DNI,
    password: DEFAULT_PASSWORD,
    essaludLogin,
  };
}

describe('Registro con JSON completo de login de EsSalud (e2e)', () => {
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

  async function counts(): Promise<{
    users: number;
    profiles: number;
    sessions: number;
  }> {
    const [users] = (await ctx.dataSource.query(
      'SELECT COUNT(*) AS count FROM users',
    )) as Array<{ count: number }>;
    const [profiles] = (await ctx.dataSource.query(
      'SELECT COUNT(*) AS count FROM essalud_profiles',
    )) as Array<{ count: number }>;
    const [sessions] = (await ctx.dataSource.query(
      'SELECT COUNT(*) AS count FROM sessions',
    )) as Array<{ count: number }>;
    return {
      users: users.count,
      profiles: profiles.count,
      sessions: sessions.count,
    };
  }

  it('acepta el JSON completo y persiste solo la lista blanca sin PII extra', async () => {
    const response = await request(server())
      .post('/api/auth/register')
      .send(registerBody(fullLoginJson()))
      .expect(201);

    expect(response.body.dni).toBe(DEFAULT_DNI);
    expect(response.body.role).toBe('user');
    expect(JSON.stringify(response.body)).not.toContain(DEFAULT_ACCESS_TOKEN);

    const profiles = (await ctx.dataSource.query(
      'SELECT * FROM essalud_profiles WHERE user_id = ?',
      [response.body.id],
    )) as Array<Record<string, unknown>>;
    expect(profiles).toHaveLength(1);
    const profile = profiles[0];

    expect(profile.cod_centro).toBe('409');
    expect(profile.des_centro).toBe('CAP III Metropolitano');
    expect(profile.nombre_completo).toBe('PERSONA DE PRUEBA');
    expect(profile.tipo_documento).toBe('1');
    expect(profile.numero_documento).toBe(DEFAULT_DNI);
    expect(profile.token_status).toBe('valid');
    expect(encryption.decrypt(String(profile.access_token_enc))).toBe(
      DEFAULT_ACCESS_TOKEN,
    );
    expect(encryption.decrypt(String(profile.refresh_token_enc))).toBe(
      DEFAULT_REFRESH_TOKEN,
    );

    const serializedProfile = JSON.stringify(profile);
    expect(serializedProfile).not.toContain('AVENIDA SECRETA');
    expect(serializedProfile).not.toContain('999888777');
    expect(serializedProfile).not.toContain('scope-extra-privado');
    expect(serializedProfile).not.toContain(DEFAULT_ACCESS_TOKEN);
    expect(serializedProfile).not.toContain(DEFAULT_REFRESH_TOKEN);
    expect(Object.keys(profile).sort()).toEqual(
      [
        'access_token_enc',
        'cod_centro',
        'created_at',
        'des_centro',
        'nombre_completo',
        'numero_documento',
        'refresh_token_enc',
        'specialties_error',
        'specialties_fetched_at',
        'specialties_json',
        'telegram_chat_id',
        'tipo_documento',
        'token_error',
        'token_expires_at',
        'token_status',
        'token_updated_at',
        'updated_at',
        'user_id',
      ].sort(),
    );
  });

  it('acepta codResult como string y expires_in como string numérica', async () => {
    const response = await request(server())
      .post('/api/auth/register')
      .send(
        registerBody(
          fullLoginJson({
            codResult: '1',
            credenciales: { expires_in: '3600' },
          }),
        ),
      )
      .expect(201);

    const profiles = (await ctx.dataSource.query(
      'SELECT token_expires_at, token_updated_at FROM essalud_profiles WHERE user_id = ?',
      [response.body.id],
    )) as Array<{ token_expires_at: string; token_updated_at: string }>;
    expect(
      Date.parse(profiles[0].token_expires_at) -
        Date.parse(profiles[0].token_updated_at),
    ).toBe(3600 * 1000);
  });

  it.each([
    ['successLogin false', fullLoginJson({ successLogin: false })],
    ['codResult 0', fullLoginJson({ codResult: 0 })],
    ['codResult "2"', fullLoginJson({ codResult: '2' })],
    [
      'documento distinto del DNI',
      fullLoginJson({
        paciente: { numeroDocumento: '00000040' },
        credenciales: { numero_documento: '00000040' },
      }),
    ],
    [
      'documento paciente y credenciales distinto',
      fullLoginJson({ credenciales: { numero_documento: '00000040' } }),
    ],
    [
      'tipo documento inconsistente',
      fullLoginJson({ credenciales: { tipo_documento: '2' } }),
    ],
    [
      'access_token vacío',
      fullLoginJson({ credenciales: { access_token: '' } }),
    ],
    [
      'refresh_token vacío',
      fullLoginJson({ credenciales: { refresh_token: '   ' } }),
    ],
    ['expires_in 0', fullLoginJson({ credenciales: { expires_in: 0 } })],
    ['expires_in negativo', fullLoginJson({ credenciales: { expires_in: -1 } })],
    ['expires_in no numérico', fullLoginJson({ credenciales: { expires_in: 'x' } })],
  ])('rechaza 400 con %s sin crear registros', async (_label, essaludLogin) => {
    const response = await request(server())
      .post('/api/auth/register')
      .send(registerBody(essaludLogin))
      .expect(400);

    expect(response.body.statusCode).toBe(400);
    expect(typeof response.body.message).toBe('string');
    expect(response.body.message.length).toBeGreaterThan(0);
    expect(await counts()).toEqual({ users: 0, profiles: 0, sessions: 0 });
  });

  it('el DTO reducido sigue rechazando campos desconocidos con 400', async () => {
    const response = await request(server())
      .post('/api/auth/register')
      .send(
        registerBody({
          codCentro: '409',
          tipoDocumento: '1',
          numeroDocumento: DEFAULT_DNI,
          accessToken: DEFAULT_ACCESS_TOKEN,
          refreshToken: DEFAULT_REFRESH_TOKEN,
          expiresIn: 86400,
          role: 'admin',
        }),
      )
      .expect(400);
    expect(response.body.statusCode).toBe(400);
    expect(await counts()).toEqual({ users: 0, profiles: 0, sessions: 0 });
  });
});
