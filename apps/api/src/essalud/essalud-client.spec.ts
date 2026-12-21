import { ConfigService } from '@nestjs/config';
import type { AppConfig } from '../config/app-config';
import { EssaludApiError, EssaludClient } from './essalud-client';

function createClient(overrides: Partial<AppConfig> = {}): EssaludClient {
  const values: Partial<AppConfig> = {
    essaludBaseUrl: 'http://127.0.0.1:1',
    requestTimeoutMs: 500,
    essaludAppPlatform: 'web',
    essaludDeviceId: 'essalud-monitor-local',
    essaludOrigin: '',
    essaludReferer: '',
    ...overrides,
  };
  const fakeConfig = {
    get: (key: keyof AppConfig) => values[key],
  } as unknown as ConfigService<AppConfig, true>;
  return new EssaludClient(fakeConfig);
}

describe('EssaludClient (unit)', () => {
  it('traduce un fallo de red a un error legible en español sin filtrar detalles', async () => {
    const client = createClient();
    await expect(
      client.retoken('refresh-token-secreto'),
    ).rejects.toMatchObject({
      name: 'EssaludApiError',
      code: 'network',
    });

    try {
      await client.parametroSolicitud('409', 'access-token-secreto');
      throw new Error('Debió fallar');
    } catch (error) {
      expect(error).toBeInstanceOf(EssaludApiError);
      const apiError = error as EssaludApiError;
      expect(apiError.message).toMatch(/No se pudo conectar con EsSalud/);
      expect(apiError.message).not.toContain('access-token-secreto');
      expect(apiError.message).not.toContain('409');
    }
  });
});
