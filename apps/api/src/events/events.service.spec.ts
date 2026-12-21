import { Observable } from 'rxjs';
import type { MessageEvent } from '@nestjs/common';
import { EventsService, SSE_HEARTBEAT_MS } from './events.service';

describe('EventsService (SSE por usuario)', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('entrega eventos solo al userId suscrito y no a otros usuarios', () => {
    const service = new EventsService();
    const receivedA: string[] = [];
    const receivedB: string[] = [];

    const subA = service.subscribe('user-a').subscribe((event) => {
      receivedA.push(String(event.data));
    });
    const subB = service.subscribe('user-b').subscribe((event) => {
      receivedB.push(String(event.data));
    });

    service.emit('user-a', { type: 'watch', watchId: 'w-1' });
    service.emit('user-c', { type: 'watch', watchId: 'w-2' });
    service.emit('user-b', { type: 'profile' });

    expect(receivedA).toEqual([JSON.stringify({ type: 'watch', watchId: 'w-1' })]);
    expect(receivedB).toEqual([JSON.stringify({ type: 'profile' })]);

    subA.unsubscribe();
    subB.unsubscribe();
  });

  it('emite heartbeat cada 25 s y limpia el timer y el Subject al desuscribirse', () => {
    jest.useFakeTimers();
    const service = new EventsService();
    const events: MessageEvent[] = [];

    expect(SSE_HEARTBEAT_MS).toBe(25_000);

    const subscription = service
      .subscribe('user-a')
      .subscribe((event) => events.push(event));

    expect(events).toHaveLength(0);

    jest.advanceTimersByTime(SSE_HEARTBEAT_MS - 1);
    expect(events).toHaveLength(0);

    jest.advanceTimersByTime(1);
    expect(events).toHaveLength(1);
    const heartbeat = JSON.parse(String(events[0].data)) as {
      type: string;
      at: string;
    };
    expect(heartbeat.type).toBe('heartbeat');
    expect(Number.isFinite(Date.parse(heartbeat.at))).toBe(true);

    jest.advanceTimersByTime(SSE_HEARTBEAT_MS);
    expect(events).toHaveLength(2);

    const streams = (
      service as unknown as { streams: Map<string, { size: number }> }
    ).streams;
    expect(streams.get('user-a')?.size).toBe(1);

    subscription.unsubscribe();
    expect(streams.has('user-a')).toBe(false);

    jest.advanceTimersByTime(SSE_HEARTBEAT_MS * 3);
    expect(events).toHaveLength(2);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('soporta varias conexiones del mismo usuario y las limpia por separado', () => {
    const service = new EventsService();
    const first: MessageEvent[] = [];
    const second: MessageEvent[] = [];

    const firstSub = service.subscribe('user-a').subscribe((e) => first.push(e));
    const secondSub = service
      .subscribe('user-a')
      .subscribe((e) => second.push(e));

    service.emit('user-a', { type: 'availability', watchId: 'w-1' });
    expect(first).toHaveLength(1);
    expect(second).toHaveLength(1);

    firstSub.unsubscribe();
    expect(first).toHaveLength(1);
    expect(second).toHaveLength(1);

    service.emit('user-a', { type: 'availability', watchId: 'w-2' });
    expect(first).toHaveLength(1);
    expect(second).toHaveLength(2);

    secondSub.unsubscribe();
    const streams = (
      service as unknown as { streams: Map<string, Set<unknown>> }
    ).streams;
    expect(streams.size).toBe(0);
    expect(
      typeof (service.subscribe('user-a') as Observable<MessageEvent>).subscribe,
    ).toBe('function');
  });
});
