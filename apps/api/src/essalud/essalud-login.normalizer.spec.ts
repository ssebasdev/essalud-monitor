import { BadRequestException } from '@nestjs/common';
import { normalizeEssaludLogin } from './essalud-login.normalizer';

const DNI = '00000010';

function reduced(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    codCentro: '409',
    desCentro: 'CAP III Metropolitano',
    nombreCompleto: 'PERSONA DE PRUEBA',
    tipoDocumento: '1',
    numeroDocumento: DNI,
    accessToken: 'access-123',
    refreshToken: 'refresh-456',
    expiresIn: 86400,
    ...overrides,
  };
}

function fullJson(overrides: {
  root?: Record<string, unknown>;
  data?: Record<string, unknown>;
  paciente?: Record<string, unknown>;
  credenciales?: Record<string, unknown>;
} = {}): Record<string, unknown> {
  return {
    codResult: 1,
    ...overrides.root,
    data: {
      successLogin: true,
      ...overrides.data,
      paciente: {
        codCentro: '409',
        desCentro: 'CAP III Metropolitano',
        nombreCompleto: 'PERSONA DE PRUEBA',
        tipoDocumento: '1',
        numeroDocumento: DNI,
        direccion: 'AVENIDA SECRETA 123',
        telefono: '999888777',
        ...overrides.paciente,
      },
      credenciales: {
        tipo_documento: '1',
        numero_documento: DNI,
        access_token: 'access-123',
        refresh_token: 'refresh-456',
        expires_in: 86400,
        scope: 'extra-scope',
        ...overrides.credenciales,
      },
    },
  };
}

function expectBadRequest(fn: () => unknown, pattern?: RegExp): void {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(BadRequestException);
    if (pattern) {
      expect((error as Error).message).toMatch(pattern);
    }
    return;
  }
  throw new Error('Se esperaba una BadRequestException.');
}

describe('normalizeEssaludLogin (unit)', () => {
  it('normaliza el DTO reducido y aplica trim', () => {
    const normalized = normalizeEssaludLogin(
      reduced({
        codCentro: ' 409 ',
        accessToken: '  access-123  ',
        expiresIn: '3600',
      }),
      DNI,
    );

    expect(normalized).toEqual({
      codCentro: '409',
      desCentro: 'CAP III Metropolitano',
      nombreCompleto: 'PERSONA DE PRUEBA',
      tipoDocumento: '1',
      numeroDocumento: DNI,
      accessToken: 'access-123',
      refreshToken: 'refresh-456',
      expiresIn: 3600,
    });
  });

  it('acepta el JSON completo y extrae solo la lista blanca sin PII extra', () => {
    const normalized = normalizeEssaludLogin(fullJson(), DNI);

    expect(normalized).toEqual({
      codCentro: '409',
      desCentro: 'CAP III Metropolitano',
      nombreCompleto: 'PERSONA DE PRUEBA',
      tipoDocumento: '1',
      numeroDocumento: DNI,
      accessToken: 'access-123',
      refreshToken: 'refresh-456',
      expiresIn: 86400,
    });
    const serialized = JSON.stringify(normalized);
    expect(serialized).not.toContain('AVENIDA SECRETA');
    expect(serialized).not.toContain('999888777');
    expect(serialized).not.toContain('extra-scope');
  });

  it('acepta codResult "1" y expires_in como string numérica', () => {
    const normalized = normalizeEssaludLogin(
      fullJson({
        root: { codResult: '1' },
        credenciales: { expires_in: '7200' },
      }),
      DNI,
    );
    expect(normalized.expiresIn).toBe(7200);
  });

  it('rechaza campos desconocidos en el DTO reducido', () => {
    expectBadRequest(
      () => normalizeEssaludLogin(reduced({ role: 'admin' }), DNI),
      /campos no permitidos/,
    );
  });

  it('rechaza documento distinto del DNI esperado', () => {
    expectBadRequest(
      () => normalizeEssaludLogin(reduced({ numeroDocumento: '00000040' }), DNI),
      /documento/i,
    );
    expectBadRequest(
      () =>
        normalizeEssaludLogin(
          fullJson({
            paciente: { numeroDocumento: '00000040' },
            credenciales: { numero_documento: '00000040' },
          }),
          DNI,
        ),
      /documento/i,
    );
  });

  it.each([
    ['successLogin false', fullJson({ data: { successLogin: false } })],
    ['codResult 0', fullJson({ root: { codResult: 0 } })],
    ['codResult "0"', fullJson({ root: { codResult: '0' } })],
    [
      'documento paciente/credenciales inconsistente',
      fullJson({ credenciales: { numero_documento: '00000040' } }),
    ],
    [
      'tipo documento inconsistente',
      fullJson({ credenciales: { tipo_documento: '2' } }),
    ],
    ['access token vacío', fullJson({ credenciales: { access_token: '  ' } })],
    [
      'refresh token vacío',
      fullJson({ credenciales: { refresh_token: '' } }),
    ],
    ['expires_in 0', fullJson({ credenciales: { expires_in: 0 } })],
    ['expires_in negativo', fullJson({ credenciales: { expires_in: -5 } })],
    ['expires_in no numérico', fullJson({ credenciales: { expires_in: 'abc' } })],
  ])('rechaza JSON completo inválido: %s', (_label, payload) => {
    expectBadRequest(() => normalizeEssaludLogin(payload, DNI));
  });

  it('rechaza JSON completo sin paciente o sin credenciales', () => {
    const withoutPaciente = fullJson();
    delete ((withoutPaciente.data as Record<string, unknown>) as Record<string, unknown>).paciente;
    expectBadRequest(() => normalizeEssaludLogin(withoutPaciente, DNI));

    const withoutCredenciales = fullJson();
    delete ((withoutCredenciales.data as Record<string, unknown>) as Record<string, unknown>).credenciales;
    expectBadRequest(() => normalizeEssaludLogin(withoutCredenciales, DNI));
  });
});
