import { describe, expect, it } from 'vitest';

import {
  EssaludLoginError,
  normalizeEssaludLogin,
  normalizeEssaludLoginFromText,
} from '@/lib/essalud';

function fullLogin(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    codResult: 1,
    data: {
      successLogin: true,
      paciente: {
        codCentro: '409',
        desCentro: 'CAP III Metropolitano',
        nombreCompleto: 'PEREZ GARCIA JUAN CARLOS',
        tipoDocumento: '1',
        numeroDocumento: '00000010',
        email: 'juan@example.com',
        telefono: '999888777',
        fechaNacimiento: '1980-01-01',
      },
      credenciales: {
        tipo_documento: '1',
        numero_documento: '00000010',
        access_token: '  acceso.secreto.token  ',
        refresh_token: 'refresco.secreto.token',
        expires_in: 86400,
        jti: 'abc-123',
      },
      ...overrides,
    },
  };
}

const WHITELIST_KEYS = [
  'accessToken',
  'codCentro',
  'desCentro',
  'expiresIn',
  'nombreCompleto',
  'numeroDocumento',
  'refreshToken',
  'tipoDocumento',
];

describe('normalizeEssaludLogin', () => {
  it('acepta el JSON completo de login de EsSalud y extrae solo la lista blanca', () => {
    const raw = fullLogin();
    const result = normalizeEssaludLogin(raw);

    expect(result).toEqual({
      codCentro: '409',
      desCentro: 'CAP III Metropolitano',
      nombreCompleto: 'PEREZ GARCIA JUAN CARLOS',
      tipoDocumento: '1',
      numeroDocumento: '00000010',
      accessToken: 'acceso.secreto.token',
      refreshToken: 'refresco.secreto.token',
      expiresIn: 86400,
    });

    // Los campos fuera de la lista blanca nunca se copian.
    expect(Object.keys(result).sort()).toEqual(WHITELIST_KEYS);
    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain('juan@example.com');
    expect(serialized).not.toContain('999888777');
    expect(serialized).not.toContain('jti');
    expect(serialized).not.toContain('fechaNacimiento');
  });

  it('acepta codResult y expires_in como strings numéricas', () => {
    const raw = fullLogin();
    const data = raw.data as Record<string, unknown>;
    const credenciales = data.credenciales as Record<string, unknown>;
    credenciales.expires_in = '3600';

    const result = normalizeEssaludLogin({ ...raw, codResult: '1' });
    expect(result.expiresIn).toBe(3600);
  });

  it('acepta un DTO reducido válido sin rellenar opcionales ausentes', () => {
    const result = normalizeEssaludLogin({
      codCentro: ' 409 ',
      tipoDocumento: '1',
      numeroDocumento: '00000010',
      accessToken: 'token-a',
      refreshToken: 'token-r',
      expiresIn: 1200,
      extra: 'no debe pasar',
    });

    expect(result).toEqual({
      codCentro: '409',
      tipoDocumento: '1',
      numeroDocumento: '00000010',
      accessToken: 'token-a',
      refreshToken: 'token-r',
      expiresIn: 1200,
    });
    expect(Object.keys(result).sort()).toEqual(WHITELIST_KEYS.filter((key) => key !== 'desCentro' && key !== 'nombreCompleto'));
  });

  it('acepta un DTO reducido con claves snake_case', () => {
    const result = normalizeEssaludLogin({
      codCentro: '409',
      tipo_documento: '1',
      numero_documento: '00000010',
      access_token: 'token-a',
      refresh_token: 'token-r',
      expires_in: '600',
    });

    expect(result.codCentro).toBe('409');
    expect(result.accessToken).toBe('token-a');
    expect(result.expiresIn).toBe(600);
  });

  it('rechaza successLogin distinto de true', () => {
    expect(() => normalizeEssaludLogin(fullLogin({ successLogin: false }))).toThrow(EssaludLoginError);
    expect(() => normalizeEssaludLogin(fullLogin({ successLogin: false }))).toThrow(/successLogin/);
    expect(() => normalizeEssaludLogin(fullLogin({ successLogin: 'true' }))).toThrow(/successLogin/);
  });

  it('rechaza codResult fallido si está presente', () => {
    expect(() => normalizeEssaludLogin({ ...fullLogin(), codResult: 0 })).toThrow(/codResult/);
    expect(() => normalizeEssaludLogin({ ...fullLogin(), codResult: '2' })).toThrow(/codResult/);
  });

  it('rechaza número de documento inconsistente entre paciente y credenciales', () => {
    const raw = fullLogin();
    const data = raw.data as Record<string, unknown>;
    const credenciales = data.credenciales as Record<string, unknown>;
    credenciales.numero_documento = '00000020';

    expect(() => normalizeEssaludLogin(raw)).toThrow(/número de documento/i);
  });

  it('rechaza tipo de documento inconsistente entre paciente y credenciales', () => {
    const raw = fullLogin();
    const data = raw.data as Record<string, unknown>;
    const credenciales = data.credenciales as Record<string, unknown>;
    credenciales.tipo_documento = '2';

    expect(() => normalizeEssaludLogin(raw)).toThrow(/tipo de documento/i);
  });

  it('rechaza tokens vacíos, ausentes o solo con espacios', () => {
    const withAccess = fullLogin();
    const accessCreds = (withAccess.data as Record<string, unknown>).credenciales as Record<string, unknown>;
    accessCreds.access_token = '   ';
    expect(() => normalizeEssaludLogin(withAccess)).toThrow(/access token/i);

    const withRefresh = fullLogin();
    const refreshCreds = (withRefresh.data as Record<string, unknown>).credenciales as Record<string, unknown>;
    delete refreshCreds.refresh_token;
    expect(() => normalizeEssaludLogin(withRefresh)).toThrow(/refresh token/i);
  });

  it('rechaza expiresIn inválido (cero, negativo, decimal, texto o ausente)', () => {
    for (const invalid of [0, -10, 1.5, 'abc', null, undefined]) {
      const raw = fullLogin();
      const data = raw.data as Record<string, unknown>;
      const credenciales = data.credenciales as Record<string, unknown>;
      credenciales.expires_in = invalid;
      expect(() => normalizeEssaludLogin(raw)).toThrow(/expiresIn|expires_in/);
    }
  });

  it('rechaza centro de atención o documento ausentes', () => {
    const withoutCenter = fullLogin();
    const data = withoutCenter.data as Record<string, unknown>;
    const paciente = data.paciente as Record<string, unknown>;
    delete paciente.codCentro;
    expect(() => normalizeEssaludLogin(withoutCenter)).toThrow(/codCentro/);

    expect(() =>
      normalizeEssaludLogin({
        codCentro: '409',
        tipoDocumento: '1',
        numeroDocumento: '00000010',
        accessToken: 'a',
        refreshToken: 'r',
        expiresIn: 60,
        successLogin: false,
      }),
    ).toThrow(/successLogin/);
  });

  it('rechaza valores que no son objetos o texto que no es JSON', () => {
    expect(() => normalizeEssaludLogin(null)).toThrow(/no es un objeto válido/);
    expect(() => normalizeEssaludLogin([1, 2, 3])).toThrow(/no es un objeto válido/);
    expect(() => normalizeEssaludLoginFromText('')).toThrow(/Pega el JSON/);
    expect(() => normalizeEssaludLoginFromText('{ roto')).toThrow(/JSON válido/);
  });

  it('normaliza correctamente desde texto JSON', () => {
    const result = normalizeEssaludLoginFromText(JSON.stringify(fullLogin()));
    expect(result.codCentro).toBe('409');
    expect(result.expiresIn).toBe(86400);
  });
});
