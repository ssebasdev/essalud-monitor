import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { applyUserEvent, EventsProvider, parseUserEvent, useEvents } from '@/events/EventsContext';
import type { NotificationView } from '@/types/api';

const NOTIFICATION: NotificationView = {
  id: 'n1',
  type: 'appointment',
  title: 'Cupos disponibles: Medicina General',
  body: 'Detalle',
  data: null,
  readAt: null,
  createdAt: '2026-12-20T10:00:00.000Z',
  telegram: null,
};

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('parseUserEvent', () => {
  it('parsea eventos válidos del contrato', () => {
    expect(parseUserEvent(JSON.stringify({ type: 'availability', watchId: 'w1' }))).toEqual({
      type: 'availability',
      watchId: 'w1',
    });
    expect(parseUserEvent(JSON.stringify({ type: 'watch', watchId: 'w2' }))).toEqual({
      type: 'watch',
      watchId: 'w2',
    });
    expect(parseUserEvent(JSON.stringify({ type: 'notification', notification: NOTIFICATION }))).toEqual({
      type: 'notification',
      notification: NOTIFICATION,
    });
    expect(parseUserEvent(JSON.stringify({ type: 'telegram', notification: NOTIFICATION }))).toEqual({
      type: 'telegram',
      notification: NOTIFICATION,
    });
    expect(parseUserEvent(JSON.stringify({ type: 'profile' }))).toEqual({ type: 'profile' });
    expect(parseUserEvent(JSON.stringify({ type: 'heartbeat', at: '2026-12-20T10:00:00.000Z' }))).toEqual({
      type: 'heartbeat',
      at: '2026-12-20T10:00:00.000Z',
    });
  });

  it('devuelve null para JSON inválido, tipos desconocidos o payloads incompletos', () => {
    expect(parseUserEvent('no-es-json')).toBeNull();
    expect(parseUserEvent(JSON.stringify({ type: 'desconocido' }))).toBeNull();
    expect(parseUserEvent(JSON.stringify({ type: 'availability' }))).toBeNull();
    expect(parseUserEvent(JSON.stringify({ type: 'notification', notification: { id: 'n1' } }))).toBeNull();
    expect(parseUserEvent(JSON.stringify({ type: 'profile', extra: true }))).toEqual({ type: 'profile' });
  });
});

describe('applyUserEvent', () => {
  it('invalida las queries correspondientes a cada evento', async () => {
    const queryClient = makeQueryClient();
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

    await applyUserEvent({ type: 'availability', watchId: 'w1' }, queryClient);
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['watches'] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['schedules'] });

    invalidateSpy.mockClear();
    await applyUserEvent({ type: 'watch', watchId: 'w1' }, queryClient);
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['watches'] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['schedules'] });

    invalidateSpy.mockClear();
    const onNotification = vi.fn();
    await applyUserEvent({ type: 'notification', notification: NOTIFICATION }, queryClient, {
      onNotification,
    });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['notifications'] });
    expect(onNotification).toHaveBeenCalledWith(NOTIFICATION);

    invalidateSpy.mockClear();
    await applyUserEvent({ type: 'telegram', notification: NOTIFICATION }, queryClient);
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['notifications'] });

    invalidateSpy.mockClear();
    await applyUserEvent({ type: 'profile' }, queryClient);
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['profile'] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['specialties'] });

    invalidateSpy.mockClear();
    await applyUserEvent({ type: 'heartbeat', at: '2026-12-20T10:00:00.000Z' }, queryClient);
    expect(invalidateSpy).not.toHaveBeenCalled();
  });
});

class FakeEventSource {
  static instances: FakeEventSource[] = [];

  readonly url: string;
  readonly withCredentials: boolean;
  closed = false;
  onopen: ((event: Event) => void) | null = null;
  onmessage: ((event: MessageEvent<string>) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;

  constructor(url: string, init?: EventSourceInit) {
    this.url = url;
    this.withCredentials = init?.withCredentials === true;
    FakeEventSource.instances.push(this);
  }

  close(): void {
    this.closed = true;
  }
}

function StatusProbe() {
  const events = useEvents();
  return <span data-testid="realtime-status">{events?.status ?? 'sin-provider'}</span>;
}

describe('EventsProvider', () => {
  it('abre EventSource, aplica eventos recibidos, actualiza estado y cierra al desmontar', async () => {
    FakeEventSource.instances = [];
    vi.stubGlobal('EventSource', FakeEventSource);
    const queryClient = makeQueryClient();
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

    const { unmount } = render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <EventsProvider>
            <StatusProbe />
          </EventsProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(FakeEventSource.instances).toHaveLength(1);
    const source = FakeEventSource.instances[0]!;
    expect(source.url).toBe('/api/events');
    expect(source.withCredentials).toBe(true);
    expect(screen.getByTestId('realtime-status')).toHaveTextContent('connected');

    await act(async () => {
      source.onmessage?.(
        new MessageEvent('message', {
          data: JSON.stringify({ type: 'availability', watchId: 'w1' }),
        }),
      );
    });
    await waitFor(() => {
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['watches'] });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['schedules'] });
    });

    invalidateSpy.mockClear();
    await act(async () => {
      source.onmessage?.(
        new MessageEvent('message', {
          data: JSON.stringify({ type: 'notification', notification: NOTIFICATION }),
        }),
      );
    });
    await waitFor(() => {
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['notifications'] });
    });
    expect(await screen.findByText('Nueva notificación')).toBeInTheDocument();
    expect(screen.getByText('Cupos disponibles: Medicina General')).toBeInTheDocument();

    await act(async () => {
      source.onerror?.(new Event('error'));
    });
    expect(screen.getByTestId('realtime-status')).toHaveTextContent('reconnecting');

    await act(async () => {
      source.onopen?.(new Event('open'));
    });
    expect(screen.getByTestId('realtime-status')).toHaveTextContent('connected');

    unmount();
    expect(source.closed).toBe(true);
  });
});
