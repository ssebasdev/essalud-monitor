import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Link } from 'react-router-dom';

import { IconBell, IconClose } from '@/components/Icons';
import type { NotificationView, UserEvent } from '@/types/api';

export type ConnectionStatus = 'connected' | 'reconnecting' | 'unavailable';

export interface EventsContextValue {
  status: ConnectionStatus;
  lastEventAt: string | null;
}

const EventsContext = createContext<EventsContextValue | null>(null);

const KNOWN_TYPES = new Set(['availability', 'watch', 'notification', 'telegram', 'profile', 'heartbeat']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Parsea el `data` de un evento SSE. Devuelve `null` si el JSON es inválido o
 * no corresponde a un `UserEvent` conocido, para nunca romper la conexión.
 */
export function parseUserEvent(raw: string): UserEvent | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
  if (!isRecord(parsed) || typeof parsed.type !== 'string' || !KNOWN_TYPES.has(parsed.type)) {
    return null;
  }
  switch (parsed.type) {
    case 'availability':
    case 'watch':
      return typeof parsed.watchId === 'string' && parsed.watchId.length > 0
        ? { type: parsed.type, watchId: parsed.watchId }
        : null;
    case 'notification':
    case 'telegram': {
      const notification = parsed.notification;
      if (!isRecord(notification) || typeof notification.id !== 'string' || typeof notification.title !== 'string') {
        return null;
      }
      return { type: parsed.type, notification: notification as unknown as NotificationView };
    }
    case 'profile':
      return { type: 'profile' };
    case 'heartbeat':
      return { type: 'heartbeat', at: typeof parsed.at === 'string' ? parsed.at : '' };
    default:
      return null;
  }
}

export interface ApplyUserEventOptions {
  onNotification?: (notification: NotificationView) => void;
}

/**
 * Aplica un evento del servidor invalidando las queries afectadas.
 * Exportada para poder probarla de forma unitaria sin EventSource.
 */
export async function applyUserEvent(
  event: UserEvent,
  queryClient: QueryClient,
  options: ApplyUserEventOptions = {},
): Promise<void> {
  const invalidations: Array<Promise<void>> = [];
  switch (event.type) {
    case 'notification':
      invalidations.push(queryClient.invalidateQueries({ queryKey: ['notifications'] }));
      options.onNotification?.(event.notification);
      break;
    case 'telegram':
      invalidations.push(queryClient.invalidateQueries({ queryKey: ['notifications'] }));
      break;
    case 'availability':
    case 'watch':
      invalidations.push(queryClient.invalidateQueries({ queryKey: ['watches'] }));
      invalidations.push(queryClient.invalidateQueries({ queryKey: ['schedules'] }));
      break;
    case 'profile':
      invalidations.push(queryClient.invalidateQueries({ queryKey: ['profile'] }));
      invalidations.push(queryClient.invalidateQueries({ queryKey: ['specialties'] }));
      break;
    case 'heartbeat':
      break;
  }
  await Promise.all(invalidations);
}

interface ToastState {
  id: number;
  title: string;
}

const TOAST_TIMEOUT_MS = 7000;

export function EventsProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<ConnectionStatus>('connected');
  const [lastEventAt, setLastEventAt] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const toastCounter = useRef(0);

  const showNotificationToast = useCallback((notification: NotificationView) => {
    if (notification.type !== 'appointment') {
      return;
    }
    toastCounter.current += 1;
    setToast({ id: toastCounter.current, title: notification.title });
  }, []);

  useEffect(() => {
    if (toast === null) {
      return;
    }
    const timeout = window.setTimeout(() => {
      setToast((current) => (current?.id === toast.id ? null : current));
    }, TOAST_TIMEOUT_MS);
    return () => {
      window.clearTimeout(timeout);
    };
  }, [toast]);

  useEffect(() => {
    if (typeof EventSource === 'undefined') {
      setStatus('unavailable');
      return;
    }

    let source: EventSource;
    try {
      source = new EventSource('/api/events', { withCredentials: true });
    } catch {
      setStatus('unavailable');
      return;
    }

    setStatus('connected');

    source.onopen = () => {
      setStatus('connected');
    };

    source.onmessage = (event: MessageEvent<string>) => {
      const parsed = parseUserEvent(event.data);
      if (parsed === null) {
        return;
      }
      if (parsed.type !== 'heartbeat') {
        setStatus('connected');
        setLastEventAt(new Date().toISOString());
      }
      void applyUserEvent(parsed, queryClient, { onNotification: showNotificationToast });
    };

    // EventSource reconecta automáticamente: solo reflejamos el estado sin
    // llenar la consola de errores ni cerrar la conexión de forma permanente.
    source.onerror = () => {
      setStatus('reconnecting');
    };

    return () => {
      source.onopen = null;
      source.onmessage = null;
      source.onerror = null;
      source.close();
    };
  }, [queryClient, showNotificationToast]);

  const value = useMemo<EventsContextValue>(() => ({ status, lastEventAt }), [status, lastEventAt]);

  return (
    <EventsContext.Provider value={value}>
      {children}
      {toast !== null && (
        <div className="toast-region" role="status" aria-live="polite">
          <div className="toast" key={toast.id}>
            <span className="toast__icon" aria-hidden="true">
              <IconBell size={18} />
            </span>
            <div className="toast__content">
              <p className="toast__eyebrow">Nueva notificación</p>
              <p className="toast__title">{toast.title}</p>
              <div className="toast__actions">
                <Link to="/app/notificaciones" onClick={() => setToast(null)}>
                  Ver notificaciones
                </Link>
                <button
                  type="button"
                  className="toast__close"
                  onClick={() => setToast(null)}
                  aria-label="Cerrar aviso de notificación"
                >
                  <IconClose size={15} />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </EventsContext.Provider>
  );
}

/** Estado de la conexión SSE; devuelve `null` fuera de `EventsProvider`. */
export function useEvents(): EventsContextValue | null {
  return useContext(EventsContext);
}
