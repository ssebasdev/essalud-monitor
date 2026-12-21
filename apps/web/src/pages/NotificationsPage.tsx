import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';

import { Alert } from '@/components/Alert';
import { Badge } from '@/components/Badge';
import { Button } from '@/components/Button';
import { EmptyState } from '@/components/EmptyState';
import {
  IconAlert,
  IconBell,
  IconCheck,
  IconChevronLeft,
  IconChevronRight,
  IconRefresh,
  IconTelegram,
} from '@/components/Icons';
import { NotificationTypeIcon } from '@/components/NotificationTypeIcon';
import { PageHeader } from '@/components/PageHeader';
import { Spinner } from '@/components/Spinner';
import { api, getErrorMessage } from '@/lib/api';
import { buildQuery } from '@/lib/api';
import { cx } from '@/lib/cx';
import { formatDateTime, formatRelative } from '@/lib/format';
import {
  NOTIFICATION_TYPE_META,
  telegramStatusDescription,
  telegramStatusLabel,
  telegramStatusTone,
} from '@/lib/notifications';
import { useDocumentTitle } from '@/lib/useDocumentTitle';
import type {
  NotificationView,
  NotificationsPage as NotificationsPageData,
  ReadAllResponse,
  TelegramDeliveryView,
} from '@/types/api';

const PAGE_SIZE = 10;

interface Feedback {
  tone: 'success' | 'warning' | 'info';
  text: string;
}

function updateNotificationInCaches(queryClient: QueryClient, updated: NotificationView): void {
  queryClient.setQueriesData<NotificationsPageData>({ queryKey: ['notifications'] }, (old) => {
    if (old === undefined || !Array.isArray(old.items)) {
      return old;
    }
    let changed = false;
    const items = old.items.map((item) => {
      if (item.id === updated.id) {
        changed = true;
        return updated;
      }
      return item;
    });
    return changed ? { ...old, items } : old;
  });
}

function NotificationsSkeleton() {
  return (
    <div className="notification-list" aria-hidden="true">
      {[0, 1, 2].map((index) => (
        <div className="notification-card notification-card--skeleton" key={index}>
          <div className="skeleton skeleton--title" />
          <div className="skeleton skeleton--line" />
          <div className="skeleton skeleton--line skeleton--short" />
        </div>
      ))}
    </div>
  );
}

interface TelegramStatusProps {
  telegram: TelegramDeliveryView;
  retrying: boolean;
  retryDisabled: boolean;
  describedBy: string;
  onRetry: () => void;
}

function TelegramDeliveryStatus({ telegram, retrying, retryDisabled, describedBy, onRetry }: TelegramStatusProps) {
  const status = telegram.status;
  const canRetry = status === 'failed' || status === 'not_configured';
  return (
    <div className={cx('notification-telegram', `notification-telegram--${status}`)}>
      <div className="notification-telegram__header">
        <span className="notification-telegram__icon" aria-hidden="true">
          <IconTelegram size={17} />
        </span>
        <Badge
          tone={telegramStatusTone(status)}
          icon={status === 'pending' ? <Spinner size={12} label="Enviando por Telegram" /> : undefined}
        >
          {telegramStatusLabel(status)}
        </Badge>
        {status === 'sent' && telegram.attempts > 0 && (
          <span className="notification-telegram__meta">
            {telegram.attempts === 1 ? '1 intento' : `${telegram.attempts} intentos`}
          </span>
        )}
      </div>

      {status === 'sent' && (
        <p className="notification-telegram__text">
          {telegram.sentAt !== null
            ? `Enviado el ${formatDateTime(telegram.sentAt)}.`
            : telegramStatusDescription('sent')}
        </p>
      )}

      {status === 'failed' && (
        <p className="notification-telegram__error" role="alert">
          {telegram.error ?? 'No se pudo enviar el aviso por Telegram.'}
        </p>
      )}

      {status === 'not_configured' && (
        <p className="notification-telegram__text">
          Configura tu Chat ID en{' '}
          <Link to="/app/perfil">Configurar Chat ID en el perfil</Link> para recibir los avisos por Telegram.
        </p>
      )}

      {status === 'pending' && (
        <p className="notification-telegram__text">Estamos intentando entregar el aviso por Telegram.</p>
      )}

      {canRetry && (
        <div className="notification-telegram__actions">
          <Button
            variant="secondary"
            size="sm"
            icon={<IconRefresh size={15} />}
            loading={retrying}
            disabled={retryDisabled}
            onClick={onRetry}
            aria-describedby={describedBy}
          >
            Reintentar envío
          </Button>
        </div>
      )}
    </div>
  );
}

export function NotificationsPage() {
  useDocumentTitle('Notificaciones');
  const queryClient = useQueryClient();

  const [page, setPage] = useState(1);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [markingAll, setMarkingAll] = useState(false);
  const [markingId, setMarkingId] = useState<string | null>(null);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const query = useQuery<NotificationsPageData>({
    queryKey: ['notifications', { page, pageSize: PAGE_SIZE, unreadOnly }],
    queryFn: ({ signal }) =>
      api.get<NotificationsPageData>(
        `/api/me/notifications${buildQuery({
          page,
          pageSize: PAGE_SIZE,
          unreadOnly: unreadOnly ? true : undefined,
        })}`,
        signal,
      ),
    retry: false,
  });

  const data = query.data;
  const items = data?.items ?? [];
  const total = data?.total ?? 0;
  const unreadCount = data?.unreadCount ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const changeFilter = (nextUnreadOnly: boolean) => {
    setUnreadOnly(nextUnreadOnly);
    setPage(1);
    setFeedback(null);
    setActionError(null);
  };

  const handleMarkAll = async () => {
    if (markingAll || unreadCount === 0) {
      return;
    }
    setMarkingAll(true);
    setFeedback(null);
    setActionError(null);
    try {
      const result = await api.post<ReadAllResponse>('/api/me/notifications/read-all');
      await queryClient.invalidateQueries({ queryKey: ['notifications'] });
      setFeedback({
        tone: 'success',
        text:
          result.updated === 0
            ? 'No había notificaciones sin leer.'
            : result.updated === 1
              ? 'Se marcó 1 notificación como leída.'
              : `Se marcaron ${result.updated} notificaciones como leídas.`,
      });
    } catch (error) {
      setActionError(getErrorMessage(error));
    } finally {
      setMarkingAll(false);
    }
  };

  const handleMarkRead = async (notification: NotificationView) => {
    if (markingId !== null) {
      return;
    }
    setMarkingId(notification.id);
    setFeedback(null);
    setActionError(null);
    try {
      const updated = await api.post<NotificationView>(`/api/me/notifications/${notification.id}/read`);
      updateNotificationInCaches(queryClient, updated);
      setFeedback({ tone: 'success', text: 'Notificación marcada como leída.' });
      await queryClient.invalidateQueries({ queryKey: ['notifications'] });
    } catch (error) {
      setActionError(getErrorMessage(error));
    } finally {
      setMarkingId(null);
    }
  };

  const handleRetryTelegram = async (notification: NotificationView) => {
    if (retryingId !== null) {
      return;
    }
    setRetryingId(notification.id);
    setFeedback(null);
    setActionError(null);
    try {
      const updated = await api.post<NotificationView>(
        `/api/me/notifications/${notification.id}/telegram/retry`,
      );
      updateNotificationInCaches(queryClient, updated);
      const status = updated.telegram?.status;
      if (status === 'sent') {
        setFeedback({ tone: 'success', text: 'El aviso se reenvió por Telegram.' });
      } else if (status === 'failed') {
        setFeedback({ tone: 'warning', text: 'Se reintentó el envío, pero Telegram volvió a fallar.' });
      } else if (status === 'not_configured') {
        setFeedback({
          tone: 'warning',
          text: 'Telegram sigue sin configurarse. Configura tu Chat ID en el perfil.',
        });
      } else {
        setFeedback({ tone: 'info', text: 'El envío por Telegram quedó pendiente.' });
      }
      await queryClient.invalidateQueries({ queryKey: ['notifications'] });
    } catch (error) {
      setActionError(getErrorMessage(error));
    } finally {
      setRetryingId(null);
    }
  };

  return (
    <div className="page-stack">
      <PageHeader
        eyebrow="Paciente"
        title="Notificaciones"
        description="Avisos de disponibilidad detectada y estado de los envíos por Telegram."
        actions={
          <Button
            variant="secondary"
            size="sm"
            icon={<IconCheck size={16} />}
            loading={markingAll}
            disabled={unreadCount === 0 || query.isPending}
            onClick={() => void handleMarkAll()}
          >
            Marcar todas como leídas
          </Button>
        }
      />

      {feedback !== null && (
        <Alert tone={feedback.tone} onDismiss={() => setFeedback(null)}>
          {feedback.text}
        </Alert>
      )}
      {actionError !== null && (
        <Alert
          tone="danger"
          title="No se pudo completar la acción"
          onDismiss={() => setActionError(null)}
        >
          {actionError}
        </Alert>
      )}

      <div className="notifications-toolbar">
        <div className="segmented" role="group" aria-label="Filtrar notificaciones">
          <button
            type="button"
            className={cx('segmented__button', !unreadOnly && 'segmented__button--active')}
            aria-pressed={!unreadOnly}
            onClick={() => changeFilter(false)}
          >
            Todas
          </button>
          <button
            type="button"
            className={cx('segmented__button', unreadOnly && 'segmented__button--active')}
            aria-pressed={unreadOnly}
            onClick={() => changeFilter(true)}
          >
            No leídas
          </button>
        </div>
        {query.isSuccess && (
          <span className="notifications-toolbar__meta">
            {unreadCount > 0 ? `${unreadCount} sin leer` : 'Todo al día'}
            {query.isFetching && (
              <span className="inline-loading">
                <Spinner size={14} label="Actualizando notificaciones" /> Actualizando…
              </span>
            )}
          </span>
        )}
      </div>

      {query.isPending && <NotificationsSkeleton />}

      {query.isError && (
        <Alert tone="danger" title="No se pudieron cargar las notificaciones">
          <p>{getErrorMessage(query.error)}</p>
          <Button
            variant="secondary"
            size="sm"
            icon={<IconRefresh size={15} />}
            onClick={() => void query.refetch()}
          >
            Reintentar
          </Button>
        </Alert>
      )}

      {query.isSuccess && items.length === 0 && (
        <div className="card">
          {unreadOnly ? (
            <EmptyState
              icon={<IconCheck size={26} />}
              title="No tienes notificaciones sin leer"
              description={<p>Todas tus notificaciones están marcadas como leídas.</p>}
              action={
                <Button variant="secondary" size="sm" onClick={() => changeFilter(false)}>
                  Ver todas
                </Button>
              }
            />
          ) : (
            <EmptyState
              icon={<IconBell size={26} />}
              title="Aún no hay notificaciones"
              description={
                <p>
                  Cuando detectemos cupos para tus monitoreos, los avisos aparecerán aquí. También puedes
                  configurar Telegram para recibirlos en tu chat.
                </p>
              }
              action={
                <Link className="btn btn--secondary btn--sm" to="/app/perfil">
                  <span>Configurar Telegram</span>
                </Link>
              }
            />
          )}
        </div>
      )}

      {query.isSuccess && items.length > 0 && (
        <section aria-label="Lista de notificaciones">
          <ul className="notification-list">
            {items.map((notification) => {
              const unread = notification.readAt === null;
              const titleId = `notification-title-${notification.id}`;
              const typeMeta = NOTIFICATION_TYPE_META[notification.type];
              return (
                <li key={notification.id}>
                  <article
                    className={cx('notification-card', unread && 'notification-card--unread')}
                    aria-labelledby={titleId}
                  >
                    <div className="notification-card__header">
                      <span
                        className={cx(
                          'notification-card__icon',
                          `notification-card__icon--${notification.type}`,
                        )}
                        aria-hidden="true"
                      >
                        <NotificationTypeIcon type={notification.type} size={20} />
                      </span>
                      <div className="notification-card__heading">
                        <div className="notification-card__title-row">
                          <h2 className="notification-card__title" id={titleId}>
                            {notification.title}
                          </h2>
                          <Badge
                            tone={unread ? 'accent' : 'neutral'}
                            icon={unread ? <span className="unread-dot" aria-hidden="true" /> : undefined}
                          >
                            {unread ? 'No leída' : 'Leída'}
                          </Badge>
                        </div>
                        <p className="notification-card__meta">
                          <Badge tone={typeMeta.tone}>{typeMeta.label}</Badge>
                          <time dateTime={notification.createdAt} title={formatDateTime(notification.createdAt)}>
                            {formatRelative(notification.createdAt)}
                          </time>
                          <span aria-hidden="true">·</span>
                          <span>{formatDateTime(notification.createdAt)}</span>
                        </p>
                      </div>
                    </div>

                    <p className="notification-card__body">{notification.body}</p>

                    {notification.telegram !== null && (
                      <TelegramDeliveryStatus
                        telegram={notification.telegram}
                        retrying={retryingId === notification.id}
                        retryDisabled={retryingId !== null}
                        describedBy={titleId}
                        onRetry={() => void handleRetryTelegram(notification)}
                      />
                    )}

                    {unread && (
                      <div className="notification-card__actions">
                        <Button
                          variant="secondary"
                          size="sm"
                          icon={<IconCheck size={15} />}
                          loading={markingId === notification.id}
                          disabled={markingId !== null}
                          onClick={() => void handleMarkRead(notification)}
                          aria-describedby={titleId}
                        >
                          Marcar como leída
                        </Button>
                      </div>
                    )}
                  </article>
                </li>
              );
            })}
          </ul>

          <div className="card notification-pagination">
            <nav className="pagination" aria-label="Paginación de notificaciones">
              <span className="pagination__info">
                Página {page} de {totalPages} · {total} {total === 1 ? 'notificación' : 'notificaciones'}
              </span>
              <div className="pagination__actions">
                <Button
                  variant="secondary"
                  size="sm"
                  icon={<IconChevronLeft size={15} />}
                  disabled={page <= 1 || query.isFetching}
                  onClick={() => setPage((current) => Math.max(1, current - 1))}
                >
                  Anterior
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={page >= totalPages || query.isFetching}
                  onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
                >
                  Siguiente
                  <IconChevronRight size={15} aria-hidden="true" />
                </Button>
              </div>
            </nav>
          </div>
        </section>
      )}

      {query.isError && (
        <p className="muted-text">
          <IconAlert size={14} className="inline-icon" aria-hidden="true" />
          Si el problema continúa, vuelve a intentarlo en unos minutos.
        </p>
      )}
    </div>
  );
}
