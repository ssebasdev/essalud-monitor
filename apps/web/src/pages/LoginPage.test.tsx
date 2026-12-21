import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AppRoutes } from '@/App';
import { AuthProvider } from '@/auth/AuthContext';
import type { PublicUser } from '@/types/api';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function publicUser(overrides: Partial<PublicUser> = {}): PublicUser {
  return {
    id: 'user-1',
    dni: '00000010',
    role: 'user',
    lastLoginAt: '2026-12-20T10:00:00.000Z',
    passwordChangedAt: '2026-12-19T10:00:00.000Z',
    createdAt: '2026-12-19T10:00:00.000Z',
    updatedAt: '2026-12-20T10:00:00.000Z',
    ...overrides,
  };
}

type Handler = (init?: RequestInit) => Response | Promise<Response>;

function mockFetch(handlers: Record<string, Handler>) {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const method = (init?.method ?? 'GET').toUpperCase();
    const handler = handlers[`${method} ${url}`];
    if (handler === undefined) {
      throw new Error(`Petición no simulada: ${method} ${url}`);
    }
    return handler(init);
  });
}

function renderApp(initialPath: string) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialPath]}>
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

describe('LoginPage', () => {
  it('muestra el formulario de inicio de sesión tras comprobar la sesión', async () => {
    const fetchMock = mockFetch({
      'GET /api/auth/me': () => jsonResponse({ statusCode: 401, message: 'No autenticado' }, 401),
    });
    vi.stubGlobal('fetch', fetchMock);

    renderApp('/login');

    expect(await screen.findByRole('heading', { name: 'Inicia sesión' })).toBeInTheDocument();
    expect(screen.getByLabelText(/DNI/)).toHaveAttribute('inputMode', 'numeric');
    expect(screen.getByLabelText(/^Contraseña/)).toHaveAttribute('type', 'password');
    expect(screen.getByRole('link', { name: 'Crear una cuenta' })).toHaveAttribute('href', '/register');
    expect(fetchMock).toHaveBeenCalledWith('/api/auth/me', expect.objectContaining({ credentials: 'include' }));
  });

  it('valida DNI y contraseña en el cliente sin llamar al backend', async () => {
    const user = userEvent.setup();
    const fetchMock = mockFetch({
      'GET /api/auth/me': () => jsonResponse({ statusCode: 401, message: 'No autenticado' }, 401),
    });
    vi.stubGlobal('fetch', fetchMock);

    renderApp('/login');
    await screen.findByRole('heading', { name: 'Inicia sesión' });

    await user.click(screen.getByRole('button', { name: /Entrar/ }));

    expect(await screen.findByText('Ingresa tu DNI de 8 dígitos.')).toBeInTheDocument();
    expect(screen.getByText('Ingresa tu contraseña.')).toBeInTheDocument();

    await user.type(screen.getByLabelText(/DNI/), '123');
    await user.click(screen.getByRole('button', { name: /Entrar/ }));
    expect(await screen.findByText('Ingresa tu DNI de 8 dígitos.')).toBeInTheDocument();

    const loginCalls = fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST');
    expect(loginCalls).toHaveLength(0);
  });

  it('muestra el error del backend cuando las credenciales no son válidas', async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      'fetch',
      mockFetch({
        'GET /api/auth/me': () => jsonResponse({ statusCode: 401, message: 'No autenticado' }, 401),
        'POST /api/auth/login': () => jsonResponse({ statusCode: 401, message: 'DNI o contraseña incorrectos.' }, 401),
      }),
    );

    renderApp('/login');
    await screen.findByRole('heading', { name: 'Inicia sesión' });

    await user.type(screen.getByLabelText(/DNI/), '00000010');
    await user.type(screen.getByLabelText(/^Contraseña/), 'incorrecta');
    await user.click(screen.getByRole('button', { name: /Entrar/ }));

    expect(await screen.findByText('DNI o contraseña incorrectos.')).toBeInTheDocument();
  });

  it('inicia sesión como paciente y navega a /app/monitoreo', async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      'fetch',
      mockFetch({
        'GET /api/auth/me': () => jsonResponse({ statusCode: 401, message: 'No autenticado' }, 401),
        'POST /api/auth/login': () => jsonResponse(publicUser({ role: 'user' }), 200),
      }),
    );

    renderApp('/login');
    await screen.findByRole('heading', { name: 'Inicia sesión' });

    await user.type(screen.getByLabelText(/DNI/), '00000010');
    await user.type(screen.getByLabelText(/^Contraseña/), 'secreto123');
    await user.click(screen.getByRole('button', { name: /Entrar/ }));

    expect(await screen.findByRole('heading', { name: 'Monitoreo de citas' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Perfil EsSalud' })).toHaveAttribute('href', '/app/perfil');
  });

  it('inicia sesión como administrador y navega a /admin/usuarios', async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      'fetch',
      mockFetch({
        'GET /api/auth/me': () => jsonResponse({ statusCode: 401, message: 'No autenticado' }, 401),
        'POST /api/auth/login': () => jsonResponse(publicUser({ role: 'admin', dni: '00000001' }), 200),
        'GET /api/admin/users?page=1&pageSize=10': () => jsonResponse({ items: [], total: 0, page: 1, pageSize: 10 }, 200),
      }),
    );

    renderApp('/login');
    await screen.findByRole('heading', { name: 'Inicia sesión' });

    await user.type(screen.getByLabelText(/DNI/), '00000001');
    await user.type(screen.getByLabelText(/^Contraseña/), 'admin12345');
    await user.click(screen.getByRole('button', { name: /Entrar/ }));

    expect(await screen.findByRole('heading', { name: 'Usuarios' })).toBeInTheDocument();
    expect(screen.getByText('Panel de administración')).toBeInTheDocument();
    expect(
      screen.getByText(/No puedes ver ni editar los monitoreos, horarios ni notificaciones de los pacientes/),
    ).toBeInTheDocument();
  });
});

describe('Rutas protegidas', () => {
  it('redirige a /login cuando se intenta entrar a una ruta privada sin sesión', async () => {
    const fetchMock = mockFetch({
      'GET /api/auth/me': () => jsonResponse({ statusCode: 401, message: 'No autenticado' }, 401),
    });
    vi.stubGlobal('fetch', fetchMock);

    renderApp('/app/perfil');

    expect(await screen.findByRole('heading', { name: 'Inicia sesión' })).toBeInTheDocument();
    const profileCalls = fetchMock.mock.calls.filter(([input]) => String(input).includes('/api/me/profile'));
    expect(profileCalls).toHaveLength(0);
  });

  it('redirige a un usuario que intenta abrir el panel de administración', async () => {
    const fetchMock = mockFetch({
      'GET /api/auth/me': () => jsonResponse(publicUser({ role: 'user' }), 200),
    });
    vi.stubGlobal('fetch', fetchMock);

    renderApp('/admin/usuarios');

    expect(await screen.findByRole('heading', { name: 'Monitoreo de citas' })).toBeInTheDocument();
    const adminCalls = fetchMock.mock.calls.filter(([input]) => String(input).includes('/api/admin/users'));
    expect(adminCalls).toHaveLength(0);
  });
});
