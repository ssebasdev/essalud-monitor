import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';

import { Badge } from '@/components/Badge';
import { Button } from '@/components/Button';
import { IconArrowRight, IconBell } from '@/components/Icons';
import { NotificationTypeIcon } from '@/components/NotificationTypeIcon';
import { Spinner } from '@/components/Spinner';
import { useEvents } from '@/events/EventsContext';
import { api, getErrorMessage } from '@/lib/api';
import { cx } from '@/lib/cx';
import { formatDateTime, formatRelative } from '@/lib/format';
import { telegramStatusShortLabel, telegramStatusTone } from '@/lib/notifications';
import type { NotificationView, NotificationsPage, UnreadCountResponse } from '@/types/api';

const RECENT_PAGE_SIZE = 5;

const REALTIME_LABELS: Record<string, string> = {
  connected: 'Tiempo real conectado',
  reconnecting: 'Reconectando en tiempo real…',
  unavailable: 'Sin conexión en tiempo real',
};

export function NotificationBell() {
  const queryClient = useQueryClient();
  const location = useLocation();
  const events = useEvents();
  const [open, setOpen] = useState(false);
  const [markingId, setMarkingId] = useState<string | null>(null);
  const [panelError, setPanelError] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const panelId = useId();

  const unreadQuery = useQuery<UnreadCountResponse>({
    queryKey: ['notifications', 'unread-count'],
    queryFn: ({ signal }) => api.get<UnreadCountResponse>('/api/me/notifications/unread-count', signal),
    retry: false,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });

  const recentQuery = useQuery<NotificationsPage>({
    queryKey: ['notifications', 'recent'],
    queryFn: ({ signal }) =>
      api.get<NotificationsPage>(`/api/me/notifications?page=1&pageSize=${RECENT_PAGE_SIZE}`, signal),
    enabled: open,
    retry: false,
    staleTime: 10_000,
  });

  const unreadCount = unreadQuery.data?.unreadCount ?? 0;

  useEffect(() => {
    setOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const panel = panelRef.current;
    panel?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    const handlePointerDown = (event: MouseEvent) => {
      if (containerRef.current === null) {
        return;
      }
      if (event.target instanceof Node && !containerRef.current.contains(event.target)) {
        setOpen(false);
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handlePointerDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handlePointerDown);
    };
  }, [open]);

  const toggle = () => {
    setPanelError(null);
    setOpen((current) => !current);
  };

  const markAsRead = async (notification: NotificationView) => {
    if (markingId !== null) {
      return;
    }
    setPanelError(null);
    setMarkingId(notification.id);
    try {
      await api.post<NotificationView>(`/api/me/notifications/${notification.id}/read`);
      await queryClient.invalidateQueries({ queryKey: ['notifications'] });
    } catch (error) {
      setPanelError(getErrorMessage(error));
    } finally {
      setMarkingId(null);
    }
  };

  const badgeText = unreadCount > 99 ? '99+' : String(unreadCount);
  const recentItems = recentQuery.data?.items ?? [];
  const status = events?.status ?? null;

  return (
    <div className="notification-bell" ref={containerRef}>
      <button
        ref={buttonRef}
        type="button"
        className="notification-bell__button"
        aria-label={`Notificaciones, ${unreadCount} sin leer`}
        aria-expanded={open}
        aria-controls={panelId}
        aria-haspopup="dialog"
        onClick={toggle}
      >
        <IconBell size={19} />
        {unreadCount > 0 && (
          <span className="notification-bell__badge" aria-hidden="true">
            {badgeText}
          </span>
        )}
      </button>

      {open && (
        <div
          ref={panelRef}
          id={panelId}
          className="notification-panel"
          role="dialog"
          aria-label="Notificaciones recientes"
          tabIndex={-1}
        >
          <div className="notification-panel__header">
            <h2 className="notification-panel__title">Notificaciones</h2>
            {status !== null && (
              <span className={cx('realtime-status', `realtime-status--${status}`)}>
                <span className="realtime-status__dot" aria-hidden="true" />
                {REALTIME_LABELS[status] ?? status}
              </span>
            )}
          </div>

          <div className="notification-panel__body">
            {recentQuery.isPending && (
              <div className="notification-panel__state">
                <Spinner size={18} label="Cargando notificaciones" />
                <span>Cargando notificaciones…</span>
              </div>
            )}

            {recentQuery.isError && (
              <div className="notification-panel__state notification-panel__state--error">
                <p role="alert">
                  No se pudieron cargar las notificaciones: {getErrorMessage(recentQuery.error)}
                </p>
                <Button variant="secondary" size="sm" onClick={() => void recentQuery.refetch()}>
                  Reintentar
                </Button>
              </div>
            )}

            {recentQuery.isSuccess && recentItems.length === 0 && (
              <p className="notification-panel__empty">No tienes notificaciones todavía.</p>
            )}

            {recentQuery.isSuccess && recentItems.length > 0 && (
              <ul className="notification-panel__list">
                {recentItems.map((notification) => {
                  const unread = notification.readAt === null;
                  return (
                    <li
                      key={notification.id}
                      className={cx('notification-preview', unread && 'notification-preview--unread')}
                    >
                      <span className="notification-preview__icon" aria-hidden="true">
                        <NotificationTypeIcon type={notification.type} size={17} />
                      </span>
                      <div className="notification-preview__content">
                        <div className="notification-preview__top">
                          <p className="notification-preview__title">{notification.title}</p>
                          {unread && <span className="unread-dot" aria-hidden="true" />}
                          {unread && <span className="sr-only">No leída</span>}
                        </div>
                        <div className="notification-preview__meta">
                          <time dateTime={notification.createdAt} title={formatDateTime(notification.createdAt)}>
                            {formatRelative(notification.createdAt)}
                          </time>
                          {notification.telegram !== null && (
                            <Badge tone={telegramStatusTone(notification.telegram.status)}>
                              {telegramStatusShortLabel(notification.telegram.status)}
                            </Badge>
                          )}
                        </div>
                        {unread && (
                          <button
                            type="button"
                            className="notification-preview__action"
                            onClick={() => void markAsRead(notification)}
                            disabled={markingId !== null}
                          >
                            {markingId === notification.id ? 'Marcando…' : 'Marcar leída'}
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}

            {panelError !== null && (
              <p className="notification-panel__error" role="alert">
                {panelError}
              </p>
            )}
          </div>

          <div className="notification-panel__footer">
            <Link to="/app/notificaciones" className="notification-panel__link" onClick={() => setOpen(false)}>
              Ver todas <IconArrowRight size={15} aria-hidden="true" />
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
