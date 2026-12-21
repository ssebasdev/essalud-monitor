import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';

import { Alert } from '@/components/Alert';
import { Badge } from '@/components/Badge';
import { Button } from '@/components/Button';
import { EmptyState } from '@/components/EmptyState';
import { Input } from '@/components/Field';
import { IconCheck, IconPlus, IconRefresh, IconSearch } from '@/components/Icons';
import { Modal } from '@/components/Modal';
import { api, ApiError, getErrorMessage } from '@/lib/api';
import { cx } from '@/lib/cx';
import { countActivities, filterSpecialties, SHIFT_CODES, SHIFT_LABELS } from '@/lib/specialties';
import type {
  CreateWatchInput,
  ShiftCode,
  Specialty,
  SpecialtyActivity,
  SpecialtiesResponse,
  WatchView,
} from '@/types/api';

interface SelectedActivity {
  codServicioHosp: string;
  desServicioHosp: string;
  codActSubAct: string;
  activity: SpecialtyActivity;
}

interface CreateWatchModalProps {
  onClose: () => void;
  onCreated: (watch: WatchView) => void | Promise<void>;
}

const CONFLICT_DEFAULT_MESSAGE = 'La operación entra en conflicto con el estado actual.';

function isUnlinkedError(error: unknown): boolean {
  return error instanceof ApiError && error.status === 409;
}

function createErrorMessage(error: unknown): string {
  if (error instanceof ApiError && error.status === 409) {
    const message = error.message.trim();
    if (message.length === 0 || message === CONFLICT_DEFAULT_MESSAGE) {
      return 'Ya existe un monitoreo para esa especialidad y turno.';
    }
    return message;
  }
  return getErrorMessage(error);
}

function CatalogSkeleton() {
  return (
    <div className="catalog-skeleton" aria-hidden="true">
      {[0, 1, 2].map((index) => (
        <div className="catalog-skeleton__group" key={index}>
          <div className="skeleton skeleton--title" />
          <div className="skeleton skeleton--line" />
          <div className="skeleton skeleton--line skeleton--short" />
        </div>
      ))}
    </div>
  );
}

export function CreateWatchModal({ onClose, onCreated }: CreateWatchModalProps) {
  const queryClient = useQueryClient();
  const searchRef = useRef<HTMLInputElement>(null);
  const searchId = useId();

  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<SelectedActivity | null>(null);
  const [selectedShift, setSelectedShift] = useState<ShiftCode | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitUnlinked, setSubmitUnlinked] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);

  const query = useQuery<SpecialtiesResponse>({
    queryKey: ['specialties'],
    queryFn: ({ signal }) => api.get<SpecialtiesResponse>('/api/me/specialties', signal),
    retry: false,
    staleTime: 60_000,
  });

  const specialties = query.data?.specialties ?? [];
  const filtered = useMemo(() => filterSpecialties(specialties, search), [specialties, search]);

  const handleRefresh = async () => {
    setRefreshing(true);
    setRefreshError(null);
    try {
      const data = await api.get<SpecialtiesResponse>('/api/me/specialties?refresh=true');
      queryClient.setQueryData(['specialties'], data);
      void queryClient.invalidateQueries({ queryKey: ['profile'] });
    } catch (error) {
      setRefreshError(getErrorMessage(error));
    } finally {
      setRefreshing(false);
    }
  };

  const selectActivity = (specialty: Specialty, activity: SpecialtyActivity) => {
    setSelected({
      codServicioHosp: specialty.codServicioHosp,
      desServicioHosp: specialty.desServicioHosp,
      codActSubAct: activity.codActSubAct,
      activity,
    });
    setSubmitError(null);
    setSubmitUnlinked(false);
  };

  const isSelected = (specialty: Specialty, activity: SpecialtyActivity): boolean =>
    selected !== null &&
    selected.codServicioHosp === specialty.codServicioHosp &&
    selected.codActSubAct === activity.codActSubAct;

  const canSubmit = selected !== null && selectedShift !== null && !submitting;

  const handleSubmit = async () => {
    if (selected === null || selectedShift === null || submitting) {
      return;
    }
    setSubmitting(true);
    setSubmitError(null);
    setSubmitUnlinked(false);
    const body: CreateWatchInput = {
      codServicioHosp: selected.codServicioHosp,
      codActSubAct: selected.codActSubAct,
      codTurnoDeseado: selectedShift,
    };
    try {
      const created = await api.post<WatchView>('/api/me/watches', body);
      await onCreated(created);
      onClose();
    } catch (error) {
      setSubmitError(createErrorMessage(error));
      setSubmitUnlinked(
        error instanceof ApiError &&
          error.status === 409 &&
          /vinc|perfil|credencial/i.test(error.message),
      );
      setSubmitting(false);
    }
  };

  const catalogError = query.error;
  const catalogUnlinked = isUnlinkedError(catalogError);
  const refreshUnlinked = refreshError !== null && /vinc|perfil|credencial/i.test(refreshError);

  return (
    <Modal
      open
      title="Agregar monitoreo"
      onClose={() => {
        if (!submitting) {
          onClose();
        }
      }}
      size="md"
      initialFocusRef={searchRef}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancelar
          </Button>
          <Button
            icon={<IconPlus size={16} />}
            loading={submitting}
            disabled={!canSubmit}
            onClick={() => void handleSubmit()}
          >
            Crear monitoreo
          </Button>
        </>
      }
    >
      <div className="create-watch">
        <p className="create-watch__intro">
          Busca y selecciona el servicio y la actividad que quieres vigilar, y elige el turno deseado.
        </p>

        <div className="create-watch__toolbar">
          <Input
            ref={searchRef}
            id={searchId}
            label="Buscar servicio, actividad o código"
            type="search"
            placeholder="Ej. Medicina, Cardiología o código…"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            autoComplete="off"
            containerClassName="create-watch__search"
          />
          <Button
            variant="secondary"
            size="sm"
            icon={<IconRefresh size={15} />}
            loading={refreshing}
            onClick={() => void handleRefresh()}
          >
            Recargar catálogo
          </Button>
        </div>

        {refreshError !== null && (
          <Alert
            tone={refreshUnlinked ? 'warning' : 'danger'}
            title={refreshUnlinked ? 'Perfil sin vincular' : 'No se pudo recargar el catálogo'}
            onDismiss={() => setRefreshError(null)}
          >
            <p>{refreshError}</p>
            {refreshUnlinked && (
              <Link className="btn btn--secondary btn--sm" to="/app/perfil" onClick={onClose}>
                <span>Ir a Perfil EsSalud</span>
              </Link>
            )}
          </Alert>
        )}

        {query.isSuccess && (
          <p className="create-watch__meta">
            {specialties.length} {specialties.length === 1 ? 'servicio' : 'servicios'} ·{' '}
            {countActivities(specialties)} {countActivities(specialties) === 1 ? 'actividad' : 'actividades'}
          </p>
        )}

        {query.isPending && <CatalogSkeleton />}

        {query.isError && (
          <Alert
            tone={catalogUnlinked ? 'warning' : 'danger'}
            title={catalogUnlinked ? 'Perfil sin vincular' : 'No se pudo cargar el catálogo'}
          >
            <p>{getErrorMessage(catalogError)}</p>
            {catalogUnlinked ? (
              <Link className="btn btn--secondary btn--sm" to="/app/perfil" onClick={onClose}>
                <span>Ir a Perfil EsSalud</span>
              </Link>
            ) : (
              <Button
                variant="secondary"
                size="sm"
                icon={<IconRefresh size={15} />}
                onClick={() => void query.refetch()}
              >
                Reintentar
              </Button>
            )}
          </Alert>
        )}

        {query.isSuccess && (
          <>
            {filtered.length === 0 ? (
              <EmptyState
                icon={<IconSearch size={24} />}
                title="Sin resultados"
                description={
                  <p>
                    {search.trim().length > 0
                      ? `No encontramos servicios ni actividades que coincidan con «${search.trim()}».`
                      : 'El catálogo de tu centro no tiene servicios disponibles.'}
                  </p>
                }
                action={
                  search.trim().length > 0 ? (
                    <Button variant="ghost" size="sm" onClick={() => setSearch('')}>
                      Limpiar búsqueda
                    </Button>
                  ) : undefined
                }
              />
            ) : (
              <div className="catalog-list" aria-label="Catálogo de servicios y actividades">
                {filtered.map((specialty) => (
                  <section
                    className="catalog-group"
                    key={specialty.codServicioHosp}
                    aria-labelledby={`catalog-service-${specialty.codServicioHosp}`}
                  >
                    <header className="catalog-group__header">
                      <h3 className="catalog-group__title" id={`catalog-service-${specialty.codServicioHosp}`}>
                        {specialty.desServicioHosp}
                      </h3>
                      <Badge tone="neutral">Código {specialty.codServicioHosp}</Badge>
                    </header>
                    <ul className="catalog-activities">
                      {specialty.activities.map((activity) => {
                        const active = isSelected(specialty, activity);
                        return (
                          <li key={`${specialty.codServicioHosp}-${activity.codActSubAct}`}>
                            <button
                              type="button"
                              className={cx('catalog-activity', active && 'catalog-activity--selected')}
                              aria-pressed={active}
                              onClick={() => selectActivity(specialty, activity)}
                            >
                              <span className="catalog-activity__text">
                                <span className="catalog-activity__title">{activity.desActHosp}</span>
                                {activity.desSubActHosp.length > 0 &&
                                  activity.desSubActHosp !== activity.desActHosp && (
                                    <span className="catalog-activity__subtitle">{activity.desSubActHosp}</span>
                                  )}
                                <span className="catalog-activity__code">
                                  Código de actividad {activity.codActSubAct}
                                </span>
                              </span>
                              {active && (
                                <span className="catalog-activity__check" aria-hidden="true">
                                  <IconCheck size={16} />
                                </span>
                              )}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                ))}
              </div>
            )}

            {selected !== null && (
              <div className="catalog-selection" aria-live="polite">
                <p>
                  <strong>Servicio:</strong> {selected.desServicioHosp}{' '}
                  <span className="catalog-selection__code">({selected.codServicioHosp})</span>
                </p>
                <p>
                  <strong>Actividad:</strong> {selected.activity.desActHosp}{' '}
                  <span className="catalog-selection__code">({selected.codActSubAct})</span>
                </p>
              </div>
            )}

            <fieldset className="shift-picker">
              <legend className="shift-picker__legend">Turno deseado</legend>
              <div className="shift-options">
                {SHIFT_CODES.map((code) => {
                  const active = selectedShift === code;
                  return (
                    <button
                      type="button"
                      key={code}
                      className={cx('shift-option', active && 'shift-option--selected')}
                      aria-pressed={active}
                      onClick={() => {
                        setSelectedShift(code);
                        setSubmitError(null);
                        setSubmitUnlinked(false);
                      }}
                    >
                      <span className="chip__code">{code}</span>
                      <span>{SHIFT_LABELS[code]}</span>
                    </button>
                  );
                })}
              </div>
            </fieldset>
          </>
        )}

        {query.isSuccess && selected === null && (
          <p className="inline-note">Selecciona una actividad del catálogo para continuar.</p>
        )}
        {query.isSuccess && selected !== null && selectedShift === null && (
          <p className="inline-note">Elige el turno deseado para continuar.</p>
        )}

        {submitError !== null && (
          <Alert tone="danger" title="No se pudo crear el monitoreo">
            <p>{submitError}</p>
            {submitUnlinked && (
              <Link className="btn btn--secondary btn--sm" to="/app/perfil" onClick={onClose}>
                <span>Ir a Perfil EsSalud</span>
              </Link>
            )}
          </Alert>
        )}
      </div>
    </Modal>
  );
}
