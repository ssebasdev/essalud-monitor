import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, IsNull, Repository } from 'typeorm';
import type { AppConfig } from '../config/app-config';
import { Session } from '../entities/session.entity';

export const SESSION_COOKIE_NAME = 'essalud_session';

export interface CreatedSession {
  token: string;
  session: Session;
}

export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

@Injectable()
export class SessionsService {
  constructor(
    @InjectRepository(Session)
    private readonly sessionRepository: Repository<Session>,
    private readonly config: ConfigService<AppConfig, true>,
  ) {}

  async createSession(
    userId: string,
    manager?: EntityManager,
  ): Promise<CreatedSession> {
    const repository = manager
      ? manager.getRepository(Session)
      : this.sessionRepository;
    const ttlHours = this.config.get('sessionTtlHours', { infer: true });
    const now = new Date();
    const expiresAt = new Date(now.getTime() + ttlHours * 60 * 60 * 1000);

    const token = randomBytes(32).toString('base64url');
    const session = repository.create({
      id: randomUUID(),
      userId,
      tokenHash: hashSessionToken(token),
      expiresAt: expiresAt.toISOString(),
      revokedAt: null,
      lastUsedAt: null,
      createdAt: now.toISOString(),
    });
    await repository.save(session);

    return { token, session };
  }

  async findActiveByToken(token: string): Promise<Session | null> {
    if (!token) {
      return null;
    }
    const session = await this.sessionRepository.findOne({
      where: { tokenHash: hashSessionToken(token) },
      relations: { user: true },
    });
    if (!session || !session.user) {
      return null;
    }
    if (session.revokedAt !== null) {
      return null;
    }
    if (new Date(session.expiresAt).getTime() <= Date.now()) {
      return null;
    }

    const nowIso = new Date().toISOString();
    await this.sessionRepository.update(
      { id: session.id },
      { lastUsedAt: nowIso },
    );
    session.lastUsedAt = nowIso;
    return session;
  }

  async revokeSession(sessionId: string): Promise<void> {
    await this.sessionRepository.update(
      { id: sessionId, revokedAt: IsNull() },
      { revokedAt: new Date().toISOString() },
    );
  }
}
