import { randomUUID } from 'node:crypto';
import { Controller, Get, UseGuards } from '@nestjs/common';
import request from 'supertest';
import { CurrentUser } from '../src/common/decorators/current-user.decorator';
import { Roles } from '../src/common/decorators/roles.decorator';
import { RolesGuard } from '../src/common/guards/roles.guard';
import { SessionAuthGuard } from '../src/common/guards/session-auth.guard';
import { User } from '../src/entities/user.entity';
import { PasswordService } from '../src/security/password.service';
import type { PublicUser } from '../src/auth/auth.types';
import {
  extractSessionCookie,
  validRegisterPayload,
} from './helpers/fixtures';
import { createTestApp, TestAppContext } from './helpers/test-app';

@Controller('test-admin-only')
class AdminOnlyProbeController {
  @Get()
  @UseGuards(SessionAuthGuard, RolesGuard)
  @Roles('admin')
  getAdminData(@CurrentUser() user: PublicUser): { ok: true; role: string } {
    return { ok: true, role: user.role };
  }
}

describe('Guard de roles en ruta protegida (e2e)', () => {
  let ctx: TestAppContext;

  beforeAll(async () => {
    ctx = await createTestApp({
      controllers: [AdminOnlyProbeController],
      providers: [SessionAuthGuard, RolesGuard],
    });
  });

  afterAll(async () => {
    await ctx.close();
  });

  beforeEach(async () => {
    await ctx.dataSource.query('DELETE FROM users');
  });

  const server = () => ctx.app.getHttpServer();

  it('un usuario normal recibe 403 en una ruta @Roles(admin)', async () => {
    const register = await request(server())
      .post('/api/auth/register')
      .send(validRegisterPayload())
      .expect(201);
    const cookie = extractSessionCookie(register);

    const response = await request(server())
      .get('/api/test-admin-only')
      .set('Cookie', cookie)
      .expect(403);

    expect(response.body.statusCode).toBe(403);
    expect(typeof response.body.message).toBe('string');
  });

  it('sin sesión devuelve 401 antes de evaluar el rol', async () => {
    const response = await request(server())
      .get('/api/test-admin-only')
      .expect(401);
    expect(response.body.statusCode).toBe(401);
  });

  it('un administrador autenticado accede a la ruta @Roles(admin)', async () => {
    const password = 'AdminProbePass123!';
    const passwordHash = await ctx.app.get(PasswordService).hash(password);
    const nowIso = new Date().toISOString();
    await ctx.dataSource.getRepository(User).insert({
      id: randomUUID(),
      dni: '00000030',
      passwordHash,
      role: 'admin',
      lastLoginAt: null,
      passwordChangedAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    });

    const login = await request(server())
      .post('/api/auth/login')
      .send({ dni: '00000030', password })
      .expect(200);
    expect(login.body.role).toBe('admin');
    const cookie = extractSessionCookie(login);

    const response = await request(server())
      .get('/api/test-admin-only')
      .set('Cookie', cookie)
      .expect(200);
    expect(response.body).toEqual({ ok: true, role: 'admin' });
  });
});
