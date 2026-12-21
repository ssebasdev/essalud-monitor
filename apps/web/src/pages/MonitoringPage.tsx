import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';

import { Alert } from '@/components/Alert';
import { Badge } from '@/components/Badge';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { CreateWatchModal } from '@/components/CreateWatchModal';
import { EmptyState } from '@/components/EmptyState';
import {
  IconCalendar,
  IconChevronDown,
  IconChevronLeft,
  IconChevronRight,
  IconClock,
  IconPlus,
  IconRefresh,
  IconTrash,
} from '@/components/Icons';
import { Modal } from '@/components/Modal';
import { PageHeader } from '@/components/PageHeader';
import { SlotList } from '@/components/SlotList';
import { api, buildQuery, getErrorMessage, isUnauthorized } from '@/lib/api';
import { formatDateTime, formatRelative } from '@/lib/format';
import { pluralizeCupos, pluralizeDates, pluralizeSlots, watchLabel } from '@/lib/monitoring';
import { useDocumentTitle } from '@/lib/useDocumentTitle';
import type {
  CheckResponse,
  ProfileView,
  ScheduleRecordView,
  SchedulesPage,
  WatchView,
  WatchesResponse,
} from '@/types/api';

const SCHEDULE_PAGE_SIZE = 10;

interface Feedback {
  tone: 'success' | 'warning' | 'info';
  text: string;
}

interface CheckErrorSummary {
  label: string;
  message: string;
}

interface CheckSummary {
  checked: number;
  newCount: number;
  errors: CheckErrorSummary[];
}

function isCheckDisabledProfile(profile: ProfileView | undefined): boolean {
  return (
    profile === undefined ||
    !profile.linked ||
    profile.tokenStatus === 'expired' ||
    profile.tokenStatus === 'error' ||
    profile.tokenStatus === 'unlinked'
  );
}

function availabilityLabel(total: number): string {
  return total === 1 ? '1 cupo disponible' : `${total} cupos disponibles`;
}

interface WatchCardProps {
  watch: WatchView;
  toggling: boolean;
  onToggle: (watch: WatchView) => void;
  onDelete: (watch: WatchView) => void;
}

function WatchCard({ watch, toggling, onToggle, onDelete }: WatchCardProps) {
  const titleId = `watch-title-${watch.id}`;
  const service = watch.desServicioHosp ?? watch.codServicioHosp;
  const activity = watch.desActHosp ?? 'Actividad sin descripción';
  const showSubActivity =
    watch.desSubActHosp !== null &&
    watch.desSubActHosp.trim().length > 0 &&
    watch.desSubActHosp !== watch.desActHosp;
  const hasAvailability = watch.availability !== null && watch.availability.totalCupos > 0;
  const availability = hasAvailability ? watch.availability : null;
  const availabilityDays =
    availability !== null
      ? new Set(availability.slots.map((slot) => slot.fechaCitaProg?.trim() ?? '')).size
      : 0;

  return (
    <article
      className={availability !== null ? 'watch-card watch-card--available' : 'watch-card'}
      aria-labelledby={titleId}
    >
      <header className="watch-card__header">
        <div className="watch-card__heading">
          <h3 className="watch-card__title" id={titleId}>
            {service}
          </h3>
          <p className="watch-card__activity">
            {activity}
            {showSubActivity && <span> · {watch.desSubActHosp}</span>}
          </p>
          <p className="watch-card__meta">
            <span className="watch-card__code">Servicio {watch.codServicioHosp}</span>
            <span className="watch-card__code">Actividad {watch.codActSubAct}</span>
            <span className="watch-card__shift">
              <IconClock size={14} aria-hidden="true" />
              {watch.desTurnoDeseado} <span className="watch-card__code">(código {watch.codTurnoDeseado})</span>
            </span>
          </p>
        </div>

        <div className="watch-card__controls">
          <label className="switch" title={watch.enabled ? 'Monitoreo activo' : 'Monitoreo inactivo'}>
            <input
              type="checkbox"
              role="switch"
              checked={watch.enabled}
              onChange={() => onToggle(watch)}
              disabled={toggling}
              aria-busy={toggling || undefined}
            />
            <span className="switch__track" aria-hidden="true">
              <span className="switch__thumb" />
            </span>
            <span className="switch__label">{watch.enabled ? 'Activo' : 'Inactivo'}</span>
          </label>
          <Button
            variant="danger"
            size="sm"
            icon={<IconTrash size={15} />}
            onClick={() => onDelete(watch)}
            aria-describedby={titleId}
          >
            Eliminar
          </Button>
        </div>
      </header>

      <div className="watch-status">
        <div className="watch-status__row">
          <span className="watch-status__label">Última comprobación:</span>
          {watch.lastCheckedAt !== null ? (
            <>
              <time dateTime={watch.lastCheckedAt} title={formatDateTime(watch.lastCheckedAt)}>
                {formatRelative(watch.lastCheckedAt)}
              </time>
              <span className="watch-status__absolute">{formatDateTime(watch.lastCheckedAt)}</span>
            </>
          ) : (
            <span>Sin comprobar todavía</span>
          )}
          {watch.lastStatus === 'ok' && <Badge tone="success">Comprobación correcta</Badge>}
          {watch.lastStatus === 'error' && <Badge tone="danger">Error en la comprobación</Badge>}
        </div>

        {watch.lastStatus === 'error' && watch.lastError !== null && watch.lastError.trim().length > 0 && (
          <p className="watch-status__error" role="alert">
            {watch.lastError}
          </p>
        )}

        {(watch.lastAvailableAt !== null || watch.lastNotifiedAt !== null) && (
          <div className="watch-status__dates">
            {watch.lastAvailableAt !== null && (
              <span>
                Última disponibilidad:{' '}
                <time dateTime={watch.lastAvailableAt} title={formatDateTime(watch.lastAvailableAt)}>
                  {formatRelative(watch.lastAvailableAt)}
                </time>
              </span>
            )}
            {watch.lastNotifiedAt !== null && (
              <span>
                Última notificación:{' '}
                <time dateTime={watch.lastNotifiedAt} title={formatDateTime(watch.lastNotifiedAt)}>
                  {formatRelative(watch.lastNotifiedAt)}
                </time>
              </span>
            )}
          </div>
        )}
      </div>

      {availability !== null ? (
        <div className="watch-availability">
          <div className="watch-availability__header">
            <div className="watch-availability__heading">
              <h4 className="watch-availability__title">Disponibilidad actual</h4>
              <p className="watch-availability__summary">
                {pluralizeSlots(availability.slots.length)} en{' '}
                {pluralizeDates(availabilityDays)}
              </p>
            </div>
            <Badge tone="accent">{availabilityLabel(availability.totalCupos)}</Badge>
          </div>
          <SlotList slots={availability.slots} context={watch} />
        </div>
      ) : (
        <p className="watch-availability-empty">Sin cupos disponibles en la última comprobación.</p>
      )}
    </article>
  );
}

function WatchSkeleton() {
  return (
    <div className="watch-card watch-card--skeleton" aria-hidden="true">
      <div className="skeleton skeleton--title" />
      <div className="skeleton skeleton--line" />
      <div className="skeleton skeleton--line skeleton--short" />
      <div className="skeleton skeleton--line" />
    </div>
  );
}

function SchedulesSkeleton() {
  return (
    <div className="schedule-skeleton" aria-hidden="true">
      {[0, 1, 2].map((index) => (
        <div className="schedule-skeleton__row" key={index}>
          <div className="skeleton skeleton--title" />
          <div className="skeleton skeleton--line skeleton--short" />
        </div>
      ))}
    </div>
  );
}

interface ScheduleCardProps {
  record: ScheduleRecordView;
  expanded: boolean;
  onToggle: () => void;
}

function ScheduleCard({ record, expanded, onToggle }: ScheduleCardProps) {
  const detailId = `schedule-detail-${record.id}`;
  return (
    <article className="schedule-card">
      <div className="schedule-card__head">
        <div className="schedule-card__info">
          <h3 className="schedule-card__title">{watchLabel(record.watch)}</h3>
          <p className="schedule-card__meta">
            <span className="schedule-card__label">Detectado:</span>{' '}
            <time dateTime={record.detectedAt} title={formatDateTime(record.detectedAt)}>
              {formatRelative(record.detectedAt)}
            </time>
            <span aria-hidden="true"> · </span>
            <span>{formatDateTime(record.detectedAt)}</span>
          </p>
        </div>
        <div className="schedule-card__summary">
          <Badge tone="accent">{pluralizeCupos(record.totalCupos)}</Badge>
          <Button
            variant="secondary"
            size="sm"
            icon={expanded ? <IconChevronDown size={15} /> : <IconChevronRight size={15} />}
            aria-expanded={expanded}
            aria-controls={detailId}
            onClick={onToggle}
          >
            {expanded ? 'Ocultar detalle' : 'Ver detalle'}
          </Button>
        </div>
      </div>
      {expanded && (
        <div className="schedule-card__details" id={detailId}>
          <SlotList slots={record.slots} context={record.watch} />
        </div>
      )}
    </article>
  );
}

export function MonitoringPage() {
  useDocumentTitle('Monitoreo');
  const queryClient = useQueryClient();

  const [schedulesPage, setSchedulesPage] = useState(1);
  const [watchFilter, setWatchFilter] = useState('');
  const [expandedSchedules, setExpandedSchedules] = useState<Set<string>>(() => new Set());

  const [checking, setChecking] = useState(false);
  const [checkSummary, setCheckSummary] = useState<CheckSummary | null>(null);
  const [checkError, setCheckError] = useState<string | null>(null);
  const [checkErrorUnauthorized, setCheckErrorUnauthorized] = useState(false);

  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [pendingToggleId, setPendingToggleId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<WatchView | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const profileQuery = useQuery<ProfileView>({
    queryKey: ['profile'],
    queryFn: ({ signal }) => api.get<ProfileView>('/api/me/profile', signal),
    retry: false,
  });

  const watchesQuery = useQuery<WatchesResponse>({
    queryKey: ['watches'],
    queryFn: ({ signal }) => api.get<WatchesResponse>('/api/me/watches', signal),
    retry: false,
  });

  const schedulesQuery = useQuery<SchedulesPage>({
    queryKey: [
      'schedules',
      { page: schedulesPage, pageSize: SCHEDULE_PAGE_SIZE, watchId: watchFilter === '' ? undefined : watchFilter },
    ],
    queryFn: ({ signal }) =>
      api.get<SchedulesPage>(
        `/api/me/schedules${buildQuery({
          page: schedulesPage,
          pageSize: SCHEDULE_PAGE_SIZE,
          watchId: watchFilter === '' ? undefined : watchFilter,
        })}`,
        signal,
      ),
    retry: false,
  });

  const profile = profileQuery.data;
  const watches = watchesQuery.data?.items ?? [];
  const enabledWatches = watches.filter((watch) => watch.enabled);
  const profileNeedsAttention =
    profile !== undefined && (!profile.linked || profile.tokenStatus === 'expired' || profile.tokenStatus === 'error');
  const canCheck = !isCheckDisabledProfile(profile);
  const checkDisabled = checking || enabledWatches.length === 0 || !canCheck;

  let checkDisabledReason: string | null = null;
  if (checking) {
    checkDisabledReason = 'Comprobando disponibilidad…';
  } else if (profile === undefined) {
    checkDisabledReason = 'Cargando tu perfil de EsSalud…';
  } else if (!canCheck) {
    checkDisabledReason = 'Actualiza tus credenciales de EsSalud en el perfil para poder comprobar.';
  } else if (enabledWatches.length === 0) {
    checkDisabledReason = watches.length === 0
      ? 'Crea un monitoreo para poder comprobar disponibilidad.'
      : 'Activa al menos un monitoreo para poder comprobar.';
  }

  useEffect(() => {
    if (!schedulesQuery.isSuccess) {
      return;
    }
    const totalPages = Math.max(1, Math.ceil(schedulesQuery.data.total / SCHEDULE_PAGE_SIZE));
    if (schedulesPage > totalPages) {
      setSchedulesPage(totalPages);
    }
  }, [schedulesQuery.isSuccess, schedulesQuery.data?.total, schedulesPage]);

  const activeCount = enabledWatches.length;
  const withAvailabilityCount = watches.filter(
    (watch) => watch.availability !== null && watch.availability.totalCupos > 0,
  ).length;
  const totalCurrentAvailability = watches.reduce(
    (sum, watch) => sum + (watch.availability?.totalCupos ?? 0),
    0,
  );
  const lastCheckedTimestamp = watches.reduce((latest, watch) => {
    if (watch.lastCheckedAt === null) {
      return latest;
    }
    const timestamp = Date.parse(watch.lastCheckedAt);
    return Number.isNaN(timestamp) ? latest : Math.max(latest, timestamp);
  }, Number.NEGATIVE_INFINITY);
  const lastCheckedAt = Number.isFinite(lastCheckedTimestamp)
    ? new Date(lastCheckedTimestamp).toISOString()
    : null;

  const handleCheck = async () => {
    if (checkDisabled) {
      return;
    }
    setChecking(true);
    setCheckError(null);
    setCheckErrorUnauthorized(false);
    setCheckSummary(null);
    setActionError(null);
    const snapshot = watches;
    try {
      const response = await api.post<CheckResponse>('/api/me/check', {});
      const errors: CheckErrorSummary[] = response.results
        .filter((result) => result.status === 'error')
        .map((result) => {
          const watch = snapshot.find((item) => item.id === result.watchId);
          return {
            label: watch !== undefined ? watchLabel(watch) : `Monitoreo ${result.watchId}`,
            message: result.error ?? 'No se pudo comprobar este monitoreo.',
          };
        });
      const newCount = response.results.filter((result) => result.newAvailability).length;
      setCheckSummary({ checked: response.checked, newCount, errors });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['watches'] }),
        queryClient.invalidateQueries({ queryKey: ['schedules'] }),
        queryClient.invalidateQueries({ queryKey: ['notifications'] }),
      ]);
    } catch (error) {
      setCheckError(getErrorMessage(error));
      setCheckErrorUnauthorized(isUnauthorized(error));
    } finally {
      setChecking(false);
    }
  };

  const handleToggle = async (watch: WatchView) => {
    if (pendingToggleId !== null) {
      return;
    }
    setPendingToggleId(watch.id);
    setActionError(null);
    try {
      const updated = await api.patch<WatchView>(`/api/me/watches/${watch.id}`, { enabled: !watch.enabled });
      queryClient.setQueryData<WatchesResponse>(['watches'], (old) =>
        old === undefined
          ? old
          : { items: old.items.map((item) => (item.id === updated.id ? updated : item)) },
      );
    } catch (error) {
      setActionError(getErrorMessage(error));
    } finally {
      setPendingToggleId(null);
    }
  };

  const openDelete = (watch: WatchView) => {
    setDeleteError(null);
    setPendingDelete(watch);
  };

  const closeDelete = () => {
    if (deleting) {
      return;
    }
    setPendingDelete(null);
    setDeleteError(null);
  };

  const handleDelete = async () => {
    if (pendingDelete === null || deleting) {
      return;
    }
    const target = pendingDelete;
    setDeleting(true);
    setDeleteError(null);
    setActionError(null);
    try {
      await api.delete(`/api/me/watches/${target.id}`);
      setPendingDelete(null);
      setFeedback({ tone: 'success', text: `Se eliminó el monitoreo de ${watchLabel(target)}.` });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['watches'] }),
        queryClient.invalidateQueries({ queryKey: ['schedules'] }),
      ]);
    } catch (error) {
      setDeleteError(getErrorMessage(error));
    } finally {
      setDeleting(false);
    }
  };

  const handleCreated = async (watch: WatchView) => {
    setFeedback({ tone: 'success', text: `Se creó el monitoreo para ${watchLabel(watch)}.` });
    setActionError(null);
    await queryClient.invalidateQueries({ queryKey: ['watches'] });
  };

  const toggleScheduleDetails = (id: string) => {
    setExpandedSchedules((current) => {
      const next = new Set(current);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const scheduleData = schedulesQuery.data;
  const scheduleItems = scheduleData?.items ?? [];
  const scheduleTotal = scheduleData?.total ?? 0;
  const scheduleTotalPages = Math.max(1, Math.ceil(scheduleTotal / SCHEDULE_PAGE_SIZE));
  const watchesErrorUnauthorized = isUnauthorized(watchesQuery.error);
  const schedulesErrorUnauthorized = isUnauthorized(schedulesQuery.error);

  return (
    <div className="page-stack">
      <PageHeader
        eyebrow="Paciente"
        title="Monitoreo de citas"
        description="Gestiona tus monitoreos, comprueba cupos disponibles y revisa el historial de horarios detectados."
        actions={
          <div className="monitoring-header-actions">
            <Button
              icon={<IconRefresh size={17} />}
              loading={checking}
              disabled={checkDisabled}
              onClick={() => void handleCheck()}
              title={checkDisabledReason ?? undefined}
            >
              Comprobar ahora
            </Button>
          </div>
        }
      />

      {checkDisabledReason !== null && !checking && (
        <p className="monitoring-hint">{checkDisabledReason}</p>
      )}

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

      {profileQuery.isError && (
        <Alert
          tone="danger"
          title="No se pudo cargar tu perfil de EsSalud"
        >
          <p>{getErrorMessage(profileQuery.error)}</p>
          <div className="alert-actions">
            <Button
              variant="secondary"
              size="sm"
              icon={<IconRefresh size={15} />}
              onClick={() => void profileQuery.refetch()}
            >
              Reintentar
            </Button>
            {isUnauthorized(profileQuery.error) && (
              <Link className="btn btn--secondary btn--sm" to="/login">
                <span>Iniciar sesión</span>
              </Link>
            )}
          </div>
        </Alert>
      )}

      {profileNeedsAttention && profile !== undefined && (
        <Alert
          tone="warning"
          title={
            !profile.linked
              ? 'Tu perfil de EsSalud no está vinculado'
              : profile.tokenStatus === 'expired'
                ? 'Tu sesión de EsSalud expiró'
                : 'No se pudieron validar tus credenciales de EsSalud'
          }
        >
          <p>
            {!profile.linked
              ? 'Vincula tus credenciales de EsSalud para crear monitoreos y comprobar cupos.'
              : profile.tokenStatus === 'expired'
                ? 'Actualiza tus credenciales en el perfil para seguir comprobando cupos.'
                : profile.tokenError ?? 'Actualiza tus credenciales en el perfil para seguir comprobando cupos.'}
          </p>
          <Link className="btn btn--secondary btn--sm" to="/app/perfil">
            <span>Actualizar credenciales en el perfil</span>
          </Link>
        </Alert>
      )}

      {checkError !== null && (
        <Alert
          tone="danger"
          title="No se pudo completar la comprobación"
          onDismiss={() => {
            setCheckError(null);
            setCheckErrorUnauthorized(false);
          }}
        >
          <p>{checkError}</p>
          {checkErrorUnauthorized && (
            <Link className="btn btn--secondary btn--sm" to="/login">
              <span>Iniciar sesión</span>
            </Link>
          )}
        </Alert>
      )}

      {checkSummary !== null && (
        <div className="check-summary" role="status" aria-live="polite">
          <p className="check-summary__title">Comprobación completada</p>
          <ul className="check-summary__list">
            <li>
              Se {checkSummary.checked === 1 ? 'comprobó' : 'comprobaron'} {checkSummary.checked}{' '}
              {checkSummary.checked === 1 ? 'monitoreo' : 'monitoreos'}.
            </li>
            {checkSummary.newCount > 0 ? (
              <li>
                Se detectaron nuevos cupos en {checkSummary.newCount}{' '}
                {checkSummary.newCount === 1 ? 'monitoreo' : 'monitoreos'}. Se generó una notificación en la app;
                revisa el estado del envío por Telegram en{' '}
                <Link to="/app/notificaciones">Notificaciones</Link>.
              </li>
            ) : (
              <li>No se detectaron nuevos cupos.</li>
            )}
          </ul>
          {checkSummary.errors.length > 0 && (
            <>
              <p className="check-summary__subtitle">Errores durante la comprobación</p>
              <ul className="check-summary__errors">
                {checkSummary.errors.map((item, index) => (
                  <li key={`${item.label}-${index}`}>
                    <strong>{item.label}:</strong> {item.message}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}

      {watchesQuery.isSuccess && watches.length > 0 && (
        <section className="monitoring-summary" aria-label="Resumen de monitoreo">
          <div className="stat-card">
            <span className="stat-card__label">Monitoreos activos</span>
            <span className="stat-card__value">{activeCount}</span>
          </div>
          <div className="stat-card">
            <span className="stat-card__label">Monitoreos con cupos</span>
            <span className="stat-card__value">{withAvailabilityCount}</span>
          </div>
          <div className="stat-card">
            <span className="stat-card__label">Cupos disponibles ahora</span>
            <span className="stat-card__value">{totalCurrentAvailability}</span>
          </div>
          <div className="stat-card">
            <span className="stat-card__label">Último chequeo</span>
            <span className="stat-card__value stat-card__value--text">
              {lastCheckedAt !== null ? (
                <time dateTime={lastCheckedAt} title={formatDateTime(lastCheckedAt)}>
                  {formatRelative(lastCheckedAt)}
                </time>
              ) : (
                'Sin comprobaciones'
              )}
            </span>
          </div>
        </section>
      )}

      <section className="monitoring-section" aria-labelledby="watches-title">
        <div className="section-heading">
          <div>
            <h2 className="section-heading__title" id="watches-title">
              Tus monitoreos
            </h2>
            <p className="section-heading__subtitle">
              {watches.length > 0
                ? `${watches.length} ${watches.length === 1 ? 'monitoreo configurado' : 'monitoreos configurados'}.`
                : 'Configura los servicios y turnos que quieres vigilar.'}
            </p>
          </div>
          {watchesQuery.isSuccess && watches.length > 0 && (
            <Button
              variant="secondary"
              size="sm"
              icon={<IconPlus size={16} />}
              onClick={() => setCreateOpen(true)}
            >
              Agregar monitoreo
            </Button>
          )}
        </div>

        {watchesQuery.isPending && (
          <div className="watch-list" aria-hidden="true">
            <WatchSkeleton />
            <WatchSkeleton />
          </div>
        )}

        {watchesQuery.isError && (
          <Alert tone="danger" title="No se pudieron cargar tus monitoreos">
            <p>{getErrorMessage(watchesQuery.error)}</p>
            <div className="alert-actions">
              <Button
                variant="secondary"
                size="sm"
                icon={<IconRefresh size={15} />}
                onClick={() => void watchesQuery.refetch()}
              >
                Reintentar
              </Button>
              {watchesErrorUnauthorized && (
                <Link className="btn btn--secondary btn--sm" to="/login">
                  <span>Iniciar sesión</span>
                </Link>
              )}
            </div>
          </Alert>
        )}

        {watchesQuery.isSuccess && watches.length === 0 && (
          <Card>
            <EmptyState
              icon={<IconCalendar size={26} />}
              title="Aún no tienes monitoreos"
              description={
                <p>
                  {profile !== undefined && !profile.linked
                    ? 'Vincula tu perfil de EsSalud para poder crear tu primer monitoreo.'
                    : 'Crea tu primer monitoreo para vigilar cupos en un servicio, actividad y turno.'}
                </p>
              }
              action={
                profile !== undefined && !profile.linked ? (
                  <Link className="btn btn--primary btn--md" to="/app/perfil">
                    <span>Ir a Perfil EsSalud</span>
                  </Link>
                ) : (
                  <Button icon={<IconPlus size={16} />} onClick={() => setCreateOpen(true)}>
                    Agregar monitoreo
                  </Button>
                )
              }
            />
          </Card>
        )}

        {watchesQuery.isSuccess && watches.length > 0 && (
          <div className="watch-list">
            {watches.map((watch) => (
              <WatchCard
                key={watch.id}
                watch={watch}
                toggling={pendingToggleId === watch.id}
                onToggle={(target) => void handleToggle(target)}
                onDelete={openDelete}
              />
            ))}
          </div>
        )}
      </section>

      <Card
        title="Historial de horarios detectados"
        subtitle="Cada vez que se detectan cupos nuevos para un monitoreo queda registrado aquí."
        actions={
          <label className="filter-field">
            <span className="filter-field__label">Filtrar por monitoreo</span>
            <select
              className="input filter-field__select"
              value={watchFilter}
              onChange={(event) => {
                setWatchFilter(event.target.value);
                setSchedulesPage(1);
                setExpandedSchedules(new Set());
              }}
            >
              <option value="">Todos los monitoreos</option>
              {watches.map((watch) => (
                <option key={watch.id} value={watch.id}>
                  {watchLabel(watch)}
                </option>
              ))}
            </select>
          </label>
        }
      >
        {schedulesQuery.isPending && <SchedulesSkeleton />}

        {schedulesQuery.isError && (
          <Alert tone="danger" title="No se pudo cargar el historial de horarios">
            <p>{getErrorMessage(schedulesQuery.error)}</p>
            <div className="alert-actions">
              <Button
                variant="secondary"
                size="sm"
                icon={<IconRefresh size={15} />}
                onClick={() => void schedulesQuery.refetch()}
              >
                Reintentar
              </Button>
              {schedulesErrorUnauthorized && (
                <Link className="btn btn--secondary btn--sm" to="/login">
                  <span>Iniciar sesión</span>
                </Link>
              )}
            </div>
          </Alert>
        )}

        {schedulesQuery.isSuccess && scheduleItems.length === 0 && (
          <EmptyState
            icon={<IconCalendar size={26} />}
            title="Aún no se han detectado horarios con cupos."
            description={
              <p>
                {watchFilter !== ''
                  ? 'No hay registros para el monitoreo seleccionado. Prueba con otro filtro.'
                  : 'Cuando una comprobación encuentre cupos disponibles, aparecerán aquí.'}
              </p>
            }
            action={
              watchFilter !== '' ? (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setWatchFilter('');
                    setSchedulesPage(1);
                  }}
                >
                  Ver todos los monitoreos
                </Button>
              ) : undefined
            }
          />
        )}

        {schedulesQuery.isSuccess && scheduleItems.length > 0 && (
          <>
            <ul className="schedule-list">
              {scheduleItems.map((record) => (
                <li key={record.id}>
                  <ScheduleCard
                    record={record}
                    expanded={expandedSchedules.has(record.id)}
                    onToggle={() => toggleScheduleDetails(record.id)}
                  />
                </li>
              ))}
            </ul>
            <nav className="pagination" aria-label="Paginación del historial de horarios">
              <span className="pagination__info">
                Página {schedulesPage} de {scheduleTotalPages} · {scheduleTotal}{' '}
                {scheduleTotal === 1 ? 'registro' : 'registros'}
              </span>
              <div className="pagination__actions">
                <Button
                  variant="secondary"
                  size="sm"
                  icon={<IconChevronLeft size={15} />}
                  disabled={schedulesPage <= 1}
                  onClick={() => setSchedulesPage((current) => Math.max(1, current - 1))}
                >
                  Anterior
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={schedulesPage >= scheduleTotalPages}
                  onClick={() => setSchedulesPage((current) => Math.min(scheduleTotalPages, current + 1))}
                >
                  Siguiente
                  <IconChevronRight size={15} aria-hidden="true" />
                </Button>
              </div>
            </nav>
          </>
        )}
      </Card>

      {createOpen && (
        <CreateWatchModal onClose={() => setCreateOpen(false)} onCreated={handleCreated} />
      )}

      <Modal
        open={pendingDelete !== null}
        title="Eliminar monitoreo"
        onClose={closeDelete}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={closeDelete} disabled={deleting}>
              Cancelar
            </Button>
            <Button
              variant="danger"
              icon={<IconTrash size={15} />}
              loading={deleting}
              onClick={() => void handleDelete()}
            >
              Eliminar monitoreo
            </Button>
          </>
        }
      >
        {pendingDelete !== null && (
          <div className="delete-watch">
            <p>
              ¿Seguro que quieres eliminar el monitoreo de <strong>{watchLabel(pendingDelete)}</strong>?
            </p>
            <p className="muted-text">
              Dejarás de recibir avisos sobre su disponibilidad. Esta acción no se puede deshacer.
            </p>
            {deleteError !== null && (
              <Alert tone="danger" title="No se pudo eliminar el monitoreo">
                <p>{deleteError}</p>
              </Alert>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
