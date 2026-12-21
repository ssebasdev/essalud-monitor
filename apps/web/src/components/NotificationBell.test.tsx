import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AuthProvider } from '@/auth/AuthContext';
import { UserLayout } from '@/layouts/UserLayout';
import type {
  NotificationView,
  NotificationsPage,
  PublicUser,
  TelegramDeliveryView,
} from '@/types/api';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const USER: PublicUser = {
  id: 'user-1',
  dni: '00000010',
  role: 'user',
  lastLoginAt: '2026-12-20T10:00:00.000Z',
  passwordChangedAt: null,
  createdAt: '2026-12-19T10:00:00.000Z',
  updatedAt: '2026-12-20T10:00:00.000Z',
};

const TELEGRAM_SENT: TelegramDeliveryView = {
  status: 'sent',
  chatId: '123456',
  attempts: 1,
  error: null,
  telegramMessageId: 10,
  lastAttemptAt: '2026-12-20T10:00:00.000Z',
  sentAt: '2026-12-20T10:00:01.000Z',
  updatedAt: '2026-12-20T10:00:01.000Z',
};

const RECENT: NotificationView[] = [
  {
    id: 'n1',
    type: 'appointment',
    title: 'Cupos disponibles: Medicina General',
    body: 'Detalle',
    data: null,
    readAt: null,
    createdAt: '2026-12-20T10:00:00.000Z',
    telegram: TELEGRAM_SENT,
  },
  {
    id: 'n2',
    type: 'system',
    title: 'Bienvenido a EsSalud Monitor',
    body: 'Detalle',
    data: null,
    readAt: '2026-12-20T10:05:00.000Z',
    createdAt: '2026-12-19T10:00:00.000Z',
    telegram: null,
  },
];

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

function renderLayout() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/app/monitoreo']}>
        <AuthProvider>
          <Routes>
            <Route path="/app" element={<UserLayout />}>
              <Route path="monitoreo" element={<div>Contenido de monitoreo</div>} />
              <Route path="perfil" element={<div>Contenido de perfil</div>} />
              <Route path="notificaciones" element={<div>Contenido de notificaciones</div>} />
            </Route>
          </Routes>
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('NotificationBell en UserLayout', () => {
  it('muestra el contador de no leídas y el panel con notificaciones recientes', async () => {
    const user = userEvent.setup();
    const recentPage: NotificationsPage = {
      items: RECENT,
      total: 2,
      unreadCount: 3,
      page: 1,
      pageSize: 5,
    };

    vi.stubGlobal(
      'fetch',
      mockFetch({
        'GET /api/auth/me': () => jsonResponse(USER),
        'GET /api/me/notifications/unread-count': () =>
          jsonResponse({ unreadCount: 3 }),
        'GET /api/me/notifications?page=1&pageSize=5': () => jsonResponse(recentPage),
      }),
    );

    renderLayout();

    const bell = await screen.findByRole('button', { name: 'Notificaciones, 3 sin leer' });
    expect(within(bell).getByText('3')).toBeInTheDocument();
    expect(bell).toHaveAttribute('aria-expanded', 'false');

    await user.click(bell);

    const panel = await screen.findByRole('dialog', { name: 'Notificaciones recientes' });
    expect(bell).toHaveAttribute('aria-expanded', 'true');
    expect(await within(panel).findByText('Cupos disponibles: Medicina General')).toBeInTheDocument();
    expect(within(panel).getByText('Bienvenido a EsSalud Monitor')).toBeInTheDocument();
    expect(within(panel).getByText('Enviado')).toBeInTheDocument();
    expect(within(panel).getByRole('button', { name: 'Marcar leída' })).toBeInTheDocument();
    const seeAll = within(panel).getByRole('link', { name: 'Ver todas' });
    expect(seeAll).toHaveAttribute('href', '/app/notificaciones');

    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(bell).toHaveAttribute('aria-expanded', 'false');
  });
});
