import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AppRoutes } from '@/App';
import { AuthProvider } from '@/auth/AuthContext';
import type { AdminUsersPage, PublicUser } from '@/types/api';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const ADMIN: PublicUser = {
  id: 'admin-1',
  dni: '00000001',
  role: 'admin',
  lastLoginAt: '2026-12-20T10:00:00.000Z',
  passwordChangedAt: '2026-12-19T10:00:00.000Z',
  createdAt: '2026-12-19T10:00:00.000Z',
  updatedAt: '2026-12-20T10:00:00.000Z',
};

const USERS_PAGE: AdminUsersPage = {
  items: [
    {
      id: 'user-1',
      dni: '00000010',
      role: 'user',
      createdAt: '2026-12-10T10:00:00.000Z',
      lastLoginAt: '2026-12-20T10:00:00.000Z',
      essalud: {
        linked: true,
        codCentro: '409',
        desCentro: 'CAP III Metropolitano',
        nombreCompleto: 'PEREZ GARCIA JUAN CARLOS',
        tokenStatus: 'valid',
      },
      watchesTotal: 2,
      watchesEnabled: 1,
      telegramConfigured: true,
    },
  ],
  total: 1,
  page: 1,
  pageSize: 10,
};

type Handler = (init?: RequestInit) => Response | Promise<Response>;

function mockFetch(handlers: Record<string, Handler>) {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const method = (init?.method ?? 'GET').toUpperCase();
    const handler = handlers[`${method} ${url}`];
    if (handler === undefined) {
      throw new Error(`Petición no simulada: ${method} ${url}`);
    }
    return handler(init);
  });
}

function renderAdmin() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/admin/usuarios']}>
        <AuthProvider>
          <AppRoutes />
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('AdminUsersPage', () => {
  it('lista usuarios y restablece la contraseña con una contraseña temporal', async () => {
    const user = userEvent.setup();
    let resetBody: unknown = null;
    const fetchMock = mockFetch({
      'GET /api/auth/me': () => jsonResponse(ADMIN),
      'GET /api/admin/users?page=1&pageSize=10': () => jsonResponse(USERS_PAGE),
      'POST /api/admin/users/user-1/reset-password': (init) => {
        resetBody = init?.body !== undefined ? (JSON.parse(String(init.body)) as unknown) : null;
        return jsonResponse({
          userId: 'user-1',
          passwordChangedAt: '2026-12-20T11:00:00.000Z',
          temporaryPassword: 'Temp-1234!',
        });
      },
    });
    vi.stubGlobal('fetch', fetchMock);

    renderAdmin();

    expect(await screen.findByRole('heading', { name: 'Usuarios' })).toBeInTheDocument();
    expect(await screen.findByText('00000010')).toBeInTheDocument();
    expect(screen.getByText('CAP III Metropolitano')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Restablecer contraseña de DNI 00000010' }));

    const dialog = await screen.findByRole('dialog', { name: 'Restablecer contraseña' });
    expect(dialog).toBeInTheDocument();

    await user.click(within(dialog).getByRole('radio', { name: /Generar contraseña temporal/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Restablecer contraseña' }));

    expect(await within(dialog).findByText('Temp-1234!')).toBeInTheDocument();
    expect(resetBody).toEqual({ generateTemporary: true });
    expect(within(dialog).getByText('Contraseña temporal generada')).toBeInTheDocument();
  });

  it('valida la nueva contraseña antes de enviar y permite cerrar con Escape', async () => {
    const user = userEvent.setup();
    const fetchMock = mockFetch({
      'GET /api/auth/me': () => jsonResponse(ADMIN),
      'GET /api/admin/users?page=1&pageSize=10': () => jsonResponse(USERS_PAGE),
    });
    vi.stubGlobal('fetch', fetchMock);

    renderAdmin();
    await screen.findByText('00000010');

    await user.click(screen.getByRole('button', { name: 'Restablecer contraseña de DNI 00000010' }));
    const dialog = await screen.findByRole('dialog', { name: 'Restablecer contraseña' });

    await user.type(within(dialog).getByLabelText(/Nueva contraseña/), 'corta');
    await user.click(within(dialog).getByRole('button', { name: 'Restablecer contraseña' }));

    expect(
      await within(dialog).findByText('La contraseña debe tener entre 8 y 128 caracteres.'),
    ).toBeInTheDocument();
    const resetCalls = fetchMock.mock.calls.filter(([input]) => String(input).includes('reset-password'));
    expect(resetCalls).toHaveLength(0);

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
