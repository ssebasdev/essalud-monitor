import { randomUUID } from 'node:crypto';
import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { AppConfig } from '../config/app-config';
import { User } from '../entities/user.entity';
import { PasswordService } from '../security/password.service';

@Injectable()
export class AdminSeedService implements OnApplicationBootstrap {
  private readonly logger = new Logger(AdminSeedService.name);

  constructor(
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    private readonly config: ConfigService<AppConfig, true>,
    private readonly passwordService: PasswordService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    const dni = this.config.get('adminDni', { infer: true });
    const password = this.config.get('adminPassword', { infer: true });

    if (!dni && !password) {
      this.logger.warn(
        'ADMIN_DNI y ADMIN_PASSWORD no están definidos; no se creará un administrador inicial.',
      );
      return;
    }
    if (!dni || !password) {
      this.logger.warn(
        'ADMIN_DNI y ADMIN_PASSWORD deben definirse ambos; seed de administrador omitido.',
      );
      return;
    }
    if (!/^\d{8}$/.test(dni)) {
      this.logger.warn(
        'ADMIN_DNI no tiene exactamente 8 dígitos; seed de administrador omitido.',
      );
      return;
    }
    if (password.length < 8) {
      this.logger.warn(
        'ADMIN_PASSWORD debe tener al menos 8 caracteres; seed de administrador omitido.',
      );
      return;
    }

    const existing = await this.userRepository.findOne({ where: { dni } });
    if (existing) {
      this.logger.log('El administrador inicial ya existe; no se modifica.');
      return;
    }

    const passwordHash = await this.passwordService.hash(password);
    const nowIso = new Date().toISOString();
    try {
      await this.userRepository.insert({
        id: randomUUID(),
        dni,
        passwordHash,
        role: 'admin',
        lastLoginAt: null,
        passwordChangedAt: null,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      this.logger.log('Usuario administrador inicial creado.');
    } catch (error) {
      if (this.isUniqueViolation(error)) {
        this.logger.log('El administrador inicial ya existe; no se modifica.');
        return;
      }
      throw error;
    }
  }

  private isUniqueViolation(error: unknown): boolean {
    if (typeof error !== 'object' || error === null) {
      return false;
    }
    const candidate = error as {
      code?: string;
      message?: string;
      driverError?: { code?: string; message?: string };
    };
    const code = candidate.driverError?.code ?? candidate.code;
    const message = candidate.driverError?.message ?? candidate.message ?? '';
    return (
      code === 'SQLITE_CONSTRAINT_UNIQUE' &&
      /users\.dni/i.test(message)
    );
  }
}
