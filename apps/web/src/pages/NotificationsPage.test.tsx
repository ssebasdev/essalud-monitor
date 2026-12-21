import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { NotificationsPage } from '@/pages/NotificationsPage';
import type {
  NotificationView,
  NotificationsPage as NotificationsPageData,
  TelegramDeliveryView,
  TelegramStatus,
} from '@/types/api';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function makeTelegram(
  status: TelegramStatus,
  overrides: Partial<TelegramDeliveryView> = {},
): TelegramDeliveryView {
  return {
    status,
    chatId: '123456',
    attempts: status === 'not_configured' ? 0 : 1,
    error: null,
    telegramMessageId: status === 'sent' ? 77 : null,
    lastAttemptAt: '2026-12-20T10:00:00.000Z',
    sentAt: status === 'sent' ? '2026-12-20T10:00:01.000Z' : null,
    updatedAt: '2026-12-20T10:00:01.000Z',
    ...overrides,
  };
}

function makeNotification(id: string, overrides: Partial<NotificationView> = {}): NotificationView {
  return {
    id,
    type: 'appointment',
    title: `Notificación ${id}`,
    body: `Detalle de la notificación ${id}`,
    data: null,
    readAt: null,
    createdAt: '2026-12-20T10:00:00.000Z',
    telegram: null,
    ...overrides,
  };
}

function makePage(
  items: NotificationView[],
  page = 1,
  pageSize = 10,
  total = items.length,
): NotificationsPageData {
  return {
    items,
    total,
    unreadCount: items.filter((item) => item.readAt === null).length,
    page,
    pageSize,
  };
}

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

function renderNotifications() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/app/notificaciones']}>
        <Routes>
          <Route path="/app/notificaciones" element={<NotificationsPage />} />
          <Route path="/app/perfil" element={<div>Perfil</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('NotificationsPage', () => {
  it('muestra los estados de Telegram, errores y enlaces de configuración', async () => {
    const notifications: NotificationView[] = [
      makeNotification('n1', { telegram: makeTelegram('sent') }),
      makeNotification('n2', {
        type: 'error',
        readAt: '2026-12-20T10:05:00.000Z',
        telegram: makeTelegram('failed', { error: 'Chat no encontrado', sentAt: null }),
      }),
      makeNotification('n3', {
        type: 'system',
        readAt: '2026-12-20T10:05:00.000Z',
        telegram: makeTelegram('not_configured', { error: 'Telegram no está configurado.' }),
      }),
      makeNotification('n4', { telegram: makeTelegram('pending', { sentAt: null }) }),
      makeNotification('n5', { readAt: '2026-12-20T10:05:00.000Z', telegram: null }),
    ];

    vi.stubGlobal(
      'fetch',
      mockFetch({
        'GET /api/me/notifications?page=1&pageSize=10': () => jsonResponse(makePage(notifications)),
      }),
    );

    renderNotifications();

    expect(await screen.findByRole('heading', { name: 'Notificaciones' })).toBeInTheDocument();

    const card1 = await screen.findByRole('article', { name: 'Notificación n1' });
    expect(within(card1).getByText('Telegram enviado')).toBeInTheDocument();
    expect(within(card1).getByText('1 intento')).toBeInTheDocument();
    expect(within(card1).getByText('No leída')).toBeInTheDocument();

    const card2 = screen.getByRole('article', { name: 'Notificación n2' });
    expect(within(card2).getByText('Telegram falló')).toBeInTheDocument();
    expect(within(card2).getByText('Chat no encontrado')).toBeInTheDocument();
    expect(within(card2).getByRole('button', { name: 'Reintentar envío' })).toBeInTheDocument();
    expect(within(card2).getByText('Leída')).toBeInTheDocument();

    const card3 = screen.getByRole('article', { name: 'Notificación n3' });
    expect(within(card3).getByText('Telegram no configurado')).toBeInTheDocument();
    const profileLink = within(card3).getByRole('link', { name: 'Configurar Chat ID en el perfil' });
    expect(profileLink).toHaveAttribute('href', '/app/perfil');

    const card4 = screen.getByRole('article', { name: 'Notificación n4' });
    expect(within(card4).getByText('Enviando por Telegram…')).toBeInTheDocument();

    const card5 = screen.getByRole('article', { name: 'Notificación n5' });
    expect(within(card5).queryByText(/Telegram/)).not.toBeInTheDocument();
  });

  it('marca una notificación como leída y actualiza el estado', async () => {
    const user = userEvent.setup();
    let items: NotificationView[] = [
      makeNotification('n1', { telegram: makeTelegram('sent') }),
      makeNotification('n2', { readAt: '2026-12-20T10:05:00.000Z' }),
    ];
    let readRequests = 0;

    const fetchMock = mockFetch({
      'GET /api/me/notifications?page=1&pageSize=10': () => jsonResponse(makePage(items)),
      'POST /api/me/notifications/n1/read': () => {
        readRequests += 1;
        items = items.map((item) =>
          item.id === 'n1' ? { ...item, readAt: '2026-12-20T10:10:00.000Z' } : item,
        );
        const updated = items.find((item) => item.id === 'n1');
        return jsonResponse(updated);
      },
    });
    vi.stubGlobal('fetch', fetchMock);

    renderNotifications();

    const card = await screen.findByRole('article', { name: 'Notificación n1' });
    const markButton = within(card).getByRole('button', { name: 'Marcar como leída' });
    await user.click(markButton);

    expect(await screen.findByText('Notificación marcada como leída.')).toBeInTheDocument();
    expect(readRequests).toBe(1);
    await waitFor(() => {
      const updatedCard = screen.getByRole('article', { name: 'Notificación n1' });
      expect(within(updatedCard).queryByRole('button', { name: 'Marcar como leída' })).not.toBeInTheDocument();
      expect(within(updatedCard).getByText('Leída')).toBeInTheDocument();
    });
  });

  it('marca todas las notificaciones como leídas', async () => {
    const user = userEvent.setup();
    let items: NotificationView[] = [makeNotification('n1'), makeNotification('n2')];
    let readAllRequests = 0;

    vi.stubGlobal(
      'fetch',
      mockFetch({
        'GET /api/me/notifications?page=1&pageSize=10': () => jsonResponse(makePage(items)),
        'POST /api/me/notifications/read-all': () => {
          readAllRequests += 1;
          items = items.map((item) => ({ ...item, readAt: '2026-12-20T10:15:00.000Z' }));
          return jsonResponse({ updated: 2, unreadCount: 0 });
        },
      }),
    );

    renderNotifications();

    expect(await screen.findByRole('article', { name: 'Notificación n1' })).toBeInTheDocument();
    const markAllButton = screen.getByRole('button', { name: 'Marcar todas como leídas' });
    await waitFor(() => expect(markAllButton).toBeEnabled());
    await user.click(markAllButton);

    expect(await screen.findByText('Se marcaron 2 notificaciones como leídas.')).toBeInTheDocument();
    expect(readAllRequests).toBe(1);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Marcar todas como leídas' })).toBeDisabled();
      expect(screen.getByText('Todo al día')).toBeInTheDocument();
    });
  });

  it('reintenta un envío por Telegram con éxito', async () => {
    const user = userEvent.setup();
    let items: NotificationView[] = [
      makeNotification('n1', {
        telegram: makeTelegram('failed', { error: 'Chat no encontrado', sentAt: null }),
      }),
    ];
    let retryRequests = 0;

    vi.stubGlobal(
      'fetch',
      mockFetch({
        'GET /api/me/notifications?page=1&pageSize=10': () => jsonResponse(makePage(items)),
        'POST /api/me/notifications/n1/telegram/retry': () => {
          retryRequests += 1;
          const current = items[0]!;
          const updated: NotificationView = {
            ...current,
            telegram: makeTelegram('sent', { attempts: 2, error: null }),
          };
          items = [updated];
          return jsonResponse(updated);
        },
      }),
    );

    renderNotifications();

    const card = await screen.findByRole('article', { name: 'Notificación n1' });
    await user.click(within(card).getByRole('button', { name: 'Reintentar envío' }));

    expect(await screen.findByText('El aviso se reenvió por Telegram.')).toBeInTheDocument();
    expect(retryRequests).toBe(1);
    await waitFor(() => {
      const updatedCard = screen.getByRole('article', { name: 'Notificación n1' });
      expect(within(updatedCard).getByText('Telegram enviado')).toBeInTheDocument();
      expect(within(updatedCard).getByText('2 intentos')).toBeInTheDocument();
      expect(within(updatedCard).queryByText('Chat no encontrado')).not.toBeInTheDocument();
    });
  });

  it('muestra un error legible si falla el reintento de Telegram', async () => {
    const user = userEvent.setup();
    const notification = makeNotification('n1', {
      telegram: makeTelegram('failed', { error: 'Chat no encontrado', sentAt: null }),
    });

    vi.stubGlobal(
      'fetch',
      mockFetch({
        'GET /api/me/notifications?page=1&pageSize=10': () => jsonResponse(makePage([notification])),
        'POST /api/me/notifications/n1/telegram/retry': () =>
          jsonResponse({ statusCode: 502, message: 'Telegram no respondió.' }, 502),
      }),
    );

    renderNotifications();

    const card = await screen.findByRole('article', { name: 'Notificación n1' });
    await user.click(within(card).getByRole('button', { name: 'Reintentar envío' }));

    expect(await screen.findByText('Telegram no respondió.')).toBeInTheDocument();
    expect(screen.getByText('No se pudo completar la acción')).toBeInTheDocument();
    const updatedCard = screen.getByRole('article', { name: 'Notificación n1' });
    expect(within(updatedCard).getByText('Telegram falló')).toBeInTheDocument();
    expect(within(updatedCard).getByRole('button', { name: 'Reintentar envío' })).toBeEnabled();
  });

  it('filtra notificaciones no leídas y muestra el estado vacío del filtro', async () => {
    const user = userEvent.setup();
    const items = [makeNotification('n1', { readAt: '2026-12-20T10:05:00.000Z' })];
    const fetchMock = mockFetch({
      'GET /api/me/notifications?page=1&pageSize=10': () => jsonResponse(makePage(items)),
      'GET /api/me/notifications?page=1&pageSize=10&unreadOnly=true': () =>
        jsonResponse(makePage([], 1, 10, 0)),
    });
    vi.stubGlobal('fetch', fetchMock);

    renderNotifications();
    expect(await screen.findByRole('article', { name: 'Notificación n1' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'No leídas' }));

    expect(await screen.findByText('No tienes notificaciones sin leer')).toBeInTheDocument();
    expect(
      fetchMock.mock.calls.some(([input]) => String(input).includes('unreadOnly=true')),
    ).toBe(true);

    await user.click(screen.getByRole('button', { name: 'Ver todas' }));
    expect(await screen.findByRole('article', { name: 'Notificación n1' })).toBeInTheDocument();
  });

  it('muestra el estado vacío general con enlace al perfil', async () => {
    vi.stubGlobal(
      'fetch',
      mockFetch({
        'GET /api/me/notifications?page=1&pageSize=10': () => jsonResponse(makePage([], 1, 10, 0)),
      }),
    );

    renderNotifications();

    expect(await screen.findByText('Aún no hay notificaciones')).toBeInTheDocument();
    const link = screen.getByRole('link', { name: 'Configurar Telegram' });
    expect(link).toHaveAttribute('href', '/app/perfil');
  });
});
