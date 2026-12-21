import { chmodSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { ConfigService } from '@nestjs/config';
import type { AppConfig } from '../config/app-config';
import { TokenEncryptionService } from './token-encryption.service';

function createService(options: {
  tokenEncryptionKey: string;
  databasePath: string;
}): TokenEncryptionService {
  const fakeConfig = {
    get: (key: keyof AppConfig) => {
      if (key === 'tokenEncryptionKey') {
        return options.tokenEncryptionKey;
      }
      if (key === 'databasePath') {
        return options.databasePath;
      }
      return undefined;
    },
  } as unknown as ConfigService<AppConfig, true>;
  return new TokenEncryptionService(fakeConfig);
}

describe('TokenEncryptionService (AES-256-GCM)', () => {
  const hexKey = '00112233000000508899aabbccddeeff00112233000000508899aabbccddeeff';
  let workDir: string;

  beforeEach(() => {
    workDir = mkdtempSync(path.join(tmpdir(), 'essalud-encryption-'));
  });

  afterEach(() => {
    rmSync(workDir, { recursive: true, force: true });
  });

  it('cifra y descifra correctamente con clave hex de 32 bytes', () => {
    const service = createService({
      tokenEncryptionKey: hexKey,
      databasePath: path.join(workDir, 'data', 'test.db'),
    });

    const plain = 'token-de-acceso-áéíóú-123';
    const encrypted = service.encrypt(plain);

    expect(encrypted).not.toContain(plain);
    const parsed = JSON.parse(encrypted) as Record<string, unknown>;
    expect(parsed.v).toBe(1);
    expect(parsed.alg).toBe('aes-256-gcm');
    expect(typeof parsed.iv).toBe('string');
    expect(typeof parsed.tag).toBe('string');
    expect(typeof parsed.ciphertext).toBe('string');
    expect(Buffer.from(String(parsed.iv), 'base64')).toHaveLength(12);
    expect(Buffer.from(String(parsed.tag), 'base64')).toHaveLength(16);
    expect(service.decrypt(encrypted)).toBe(plain);
  });

  it('acepta clave base64 de 32 bytes y usa IV aleatorio por cifrado', () => {
    const base64Key = Buffer.from(hexKey, 'hex').toString('base64');
    const service = createService({
      tokenEncryptionKey: base64Key,
      databasePath: path.join(workDir, 'test.db'),
    });

    const first = service.encrypt('mismo-texto');
    const second = service.encrypt('mismo-texto');
    expect(first).not.toBe(second);
    expect(JSON.parse(first).iv).not.toBe(JSON.parse(second).iv);
    expect(service.decrypt(first)).toBe('mismo-texto');
    expect(service.decrypt(second)).toBe('mismo-texto');
  });

  it('falla si se altera el ciphertext, el tag, el IV o el JSON', () => {
    const service = createService({
      tokenEncryptionKey: hexKey,
      databasePath: path.join(workDir, 'test.db'),
    });
    const encrypted = service.encrypt('token-sensible');

    const tamperField = (field: 'ciphertext' | 'tag' | 'iv'): string => {
      const parsed = JSON.parse(encrypted) as Record<string, string>;
      const buffer = Buffer.from(parsed[field], 'base64');
      buffer[0] ^= 0xff;
      return JSON.stringify({ ...parsed, [field]: buffer.toString('base64') });
    };

    expect(() => service.decrypt(tamperField('ciphertext'))).toThrow();
    expect(() => service.decrypt(tamperField('tag'))).toThrow();
    expect(() => service.decrypt(tamperField('iv'))).toThrow();
    expect(() => service.decrypt('no-es-json')).toThrow();
    expect(() => service.decrypt('{}')).toThrow();
  });

  it('rechaza una clave con longitud inválida', () => {
    expect(() =>
      createService({
        tokenEncryptionKey: 'abc123',
        databasePath: path.join(workDir, 'test.db'),
      }),
    ).toThrow(/Clave de cifrado inválida/);
  });

  it('genera clave local en data/.token-key con permisos 0600 si no hay variable', () => {
    const databasePath = path.join(workDir, 'data', 'essalud.db');
    const keyFile = path.join(workDir, 'data', '.token-key');

    const service = createService({
      tokenEncryptionKey: '',
      databasePath,
    });
    const encrypted = service.encrypt('token-local');

    const stored = readFileSync(keyFile, 'utf8').trim();
    expect(stored).toMatch(/^[0-9a-f]{64}$/);
    expect(stored).not.toBe(hexKey);
    expect(statSync(keyFile).mode & 0o777).toBe(0o600);

    const secondService = createService({
      tokenEncryptionKey: '',
      databasePath,
    });
    expect(secondService.decrypt(encrypted)).toBe('token-local');
    expect(readFileSync(keyFile, 'utf8').trim()).toBe(stored);

    chmodSync(keyFile, 0o644);
    createService({ tokenEncryptionKey: '', databasePath });
    expect(statSync(keyFile).mode & 0o777).toBe(0o600);
  });
});
