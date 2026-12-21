import { Injectable } from '@nestjs/common';
import { Observable, Subject } from 'rxjs';
import type { MessageEvent } from '@nestjs/common';
import type { NotificationView } from '../notifications/notifications.types';

export type UserEvent =
  | { type: 'availability'; watchId: string }
  | { type: 'watch'; watchId: string }
  | { type: 'notification'; notification: NotificationView }
  | { type: 'telegram'; notification: NotificationView }
  | { type: 'profile' }
  | { type: 'heartbeat'; at: string };

export const SSE_HEARTBEAT_MS = 25_000;

/**
 * Canal de eventos en memoria por usuario. Cada suscripción (conexión SSE)
 * recibe exclusivamente los eventos emitidos para su userId.
 */
@Injectable()
export class EventsService {
  private readonly streams = new Map<string, Set<Subject<UserEvent>>>();

  emit(userId: string, event: UserEvent): void {
    const userStreams = this.streams.get(userId);
    if (!userStreams || userStreams.size === 0) {
      return;
    }
    for (const subject of userStreams) {
      subject.next(event);
    }
  }

  subscribe(userId: string): Observable<MessageEvent> {
    return new Observable<MessageEvent>((subscriber) => {
      const subject = new Subject<UserEvent>();
      let userStreams = this.streams.get(userId);
      if (!userStreams) {
        userStreams = new Set<Subject<UserEvent>>();
        this.streams.set(userId, userStreams);
      }
      userStreams.add(subject);

      const subscription = subject.subscribe({
        next: (event) => {
          subscriber.next({ data: JSON.stringify(event) });
        },
        error: (error: unknown) => subscriber.error(error),
        complete: () => subscriber.complete(),
      });

      const timer = setInterval(() => {
        subject.next({ type: 'heartbeat', at: new Date().toISOString() });
      }, SSE_HEARTBEAT_MS);
      timer.unref?.();

      return () => {
        clearInterval(timer);
        subscription.unsubscribe();
        userStreams?.delete(subject);
        if (userStreams && userStreams.size === 0) {
          this.streams.delete(userId);
        }
        subject.complete();
      };
    });
  }
}
