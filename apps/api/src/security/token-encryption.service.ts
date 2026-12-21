import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
} from 'node:crypto';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import * as path from 'node:path';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AppConfig } from '../config/app-config';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;
const AUTH_TAG_LENGTH = 16;
const KEY_LENGTH = 32;

interface EncryptedPayload {
  v: 1;
  alg: typeof ALGORITHM;
  iv: string;
  tag: string;
  ciphertext: string;
}

@Injectable()
export class TokenEncryptionService {
  private readonly key: Buffer;

  constructor(private readonly config: ConfigService<AppConfig, true>) {
    this.key = this.resolveKey();
  }

  encrypt(plain: string): string {
    const iv = randomBytes(IV_LENGTH);
    const cipher = createCipheriv(ALGORITHM, this.key, iv, {
      authTagLength: AUTH_TAG_LENGTH,
    });
    const ciphertext = Buffer.concat([
      cipher.update(plain, 'utf8'),
      cipher.final(),
    ]);
    const tag = cipher.getAuthTag();

    const payload: EncryptedPayload = {
      v: 1,
      alg: ALGORITHM,
      iv: iv.toString('base64'),
      tag: tag.toString('base64'),
      ciphertext: ciphertext.toString('base64'),
    };
    return JSON.stringify(payload);
  }

  decrypt(payload: string): string {
    let parsed: unknown;
    try {
      parsed = JSON.parse(payload);
    } catch {
      throw new Error('Payload cifrado inválido.');
    }

    if (typeof parsed !== 'object' || parsed === null) {
      throw new Error('Payload cifrado inválido.');
    }
    const candidate = parsed as Partial<EncryptedPayload>;
    if (
      candidate.v !== 1 ||
      candidate.alg !== ALGORITHM ||
      typeof candidate.iv !== 'string' ||
      typeof candidate.tag !== 'string' ||
      typeof candidate.ciphertext !== 'string'
    ) {
      throw new Error('Payload cifrado inválido.');
    }

    const iv = Buffer.from(candidate.iv, 'base64');
    const tag = Buffer.from(candidate.tag, 'base64');
    const ciphertext = Buffer.from(candidate.ciphertext, 'base64');
    if (iv.length !== IV_LENGTH || tag.length !== AUTH_TAG_LENGTH) {
      throw new Error('Payload cifrado inválido.');
    }

    try {
      const decipher = createDecipheriv(ALGORITHM, this.key, iv, {
        authTagLength: AUTH_TAG_LENGTH,
      });
      decipher.setAuthTag(tag);
      const plain = Buffer.concat([
        decipher.update(ciphertext),
        decipher.final(),
      ]);
      return plain.toString('utf8');
    } catch {
      throw new Error('No se pudo descifrar el payload.');
    }
  }

  private resolveKey(): Buffer {
    const configured = this.config
      .get('tokenEncryptionKey', { infer: true })
      .trim();
    if (configured !== '') {
      return this.parseKey(configured, 'TOKEN_ENCRYPTION_KEY');
    }

    const databasePath = this.config.get('databasePath', { infer: true });
    const keyDirectory = path.dirname(databasePath);
    const keyFile = path.join(keyDirectory, '.token-key');

    mkdirSync(keyDirectory, { recursive: true });

    if (existsSync(keyFile)) {
      chmodSync(keyFile, 0o600);
      const stored = readFileSync(keyFile, 'utf8').trim();
      return this.parseKey(stored, 'archivo de clave local');
    }

    const generated = randomBytes(KEY_LENGTH);
    try {
      writeFileSync(keyFile, `${generated.toString('hex')}\n`, {
        encoding: 'utf8',
        mode: 0o600,
        flag: 'wx',
      });
      chmodSync(keyFile, 0o600);
      return generated;
    } catch (error) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        (error as NodeJS.ErrnoException).code === 'EEXIST'
      ) {
        chmodSync(keyFile, 0o600);
        return this.parseKey(
          readFileSync(keyFile, 'utf8').trim(),
          'archivo de clave local',
        );
      }
      throw error;
    }
  }

  private parseKey(value: string, source: string): Buffer {
    let key: Buffer;
    if (/^[0-9a-fA-F]{64}$/.test(value)) {
      key = Buffer.from(value, 'hex');
    } else {
      key = Buffer.from(value, 'base64');
    }

    if (key.length !== KEY_LENGTH) {
      throw new Error(
        `Clave de cifrado inválida en ${source}: se requieren 32 bytes en hexadecimal o base64.`,
      );
    }
    return key;
  }
}
