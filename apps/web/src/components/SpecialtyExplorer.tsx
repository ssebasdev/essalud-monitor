import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';

import { Alert } from '@/components/Alert';
import { Badge } from '@/components/Badge';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { EmptyState } from '@/components/EmptyState';
import { IconRefresh, IconSearch, IconSparkle } from '@/components/Icons';
import { Spinner } from '@/components/Spinner';
import { api, ApiError, getErrorMessage } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { countActivities, filterSpecialties, shiftLabel } from '@/lib/specialties';
import type { SpecialtiesResponse } from '@/types/api';

function SpecialtySkeleton() {
  return (
    <div className="skeleton-list" aria-hidden="true">
      {[0, 1, 2].map((index) => (
        <div className="skeleton-block" key={index}>
          <div className="skeleton skeleton--title" />
          <div className="skeleton skeleton--line" />
          <div className="skeleton skeleton--line skeleton--short" />
        </div>
      ))}
    </div>
  );
}

export function SpecialtyExplorer({ linked }: { linked: boolean }) {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);

  const query = useQuery<SpecialtiesResponse>({
    queryKey: ['specialties'],
    queryFn: ({ signal }) => api.get<SpecialtiesResponse>('/api/me/specialties', signal),
    enabled: linked,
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

  const error = query.error;
  const isUnlinked = error instanceof ApiError && error.status === 409;

  return (
    <Card
      title="Explorador de especialidades"
      subtitle="Catálogo del centro de atención vinculado. Úsalo para revisar servicios, actividades y turnos disponibles."
      actions={
        linked ? (
          <Button
            variant="secondary"
            size="sm"
            icon={<IconRefresh size={16} />}
            onClick={() => void handleRefresh()}
            loading={refreshing}
          >
            Actualizar catálogo
          </Button>
        ) : undefined
      }
    >
      {!linked && (
        <EmptyState
          icon={<IconSparkle size={26} />}
          title="Vincula tu cuenta de EsSalud"
          description={<p>Actualiza tus credenciales de EsSalud para consultar el catálogo de especialidades de tu centro.</p>}
        />
      )}

      {linked && (
        <div className="specialty-explorer">
          {query.data !== undefined && (
            <div className="specialty-explorer__meta">
              <span>
                {specialties.length} servicios · {countActivities(specialties)} actividades
              </span>
              <span className="specialty-explorer__dates">
                Catálogo obtenido: {formatDateTime(query.data.fetchedAt)}
                <Badge tone={query.data.fromCache ? 'neutral' : 'accent'}>
                  {query.data.fromCache ? 'Caché local' : 'Actualizado ahora'}
                </Badge>
              </span>
            </div>
          )}

          <div className="search-field">
            <label htmlFor="specialty-search" className="sr-only">
              Buscar especialidad, actividad o código
            </label>
            <IconSearch size={18} className="search-field__icon" aria-hidden="true" />
            <input
              id="specialty-search"
              type="search"
              className="input search-field__input"
              placeholder="Buscar por servicio, actividad o código…"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              autoComplete="off"
            />
          </div>

          {refreshError !== null && (
            <Alert tone="danger" title="No se pudo actualizar el catálogo" onDismiss={() => setRefreshError(null)}>
              {refreshError}
            </Alert>
          )}

          {query.isPending && <SpecialtySkeleton />}

          {query.isError && (
            <Alert tone={isUnlinked ? 'warning' : 'danger'} title={isUnlinked ? 'Perfil sin vincular' : 'No se pudo cargar el catálogo'}>
              <p>{getErrorMessage(error)}</p>
              {!isUnlinked && (
                <Button variant="secondary" size="sm" onClick={() => void query.refetch()} icon={<IconRefresh size={15} />}>
                  Reintentar
                </Button>
              )}
            </Alert>
          )}

          {query.isSuccess && filtered.length === 0 && (
            <EmptyState
              icon={<IconSearch size={24} />}
              title="Sin resultados"
              description={<p>No encontramos servicios ni actividades que coincidan con «{search.trim()}».</p>}
              action={
                search.trim().length > 0 ? (
                  <Button variant="ghost" size="sm" onClick={() => setSearch('')}>
                    Limpiar búsqueda
                  </Button>
                ) : undefined
              }
            />
          )}

          {query.isSuccess && filtered.length > 0 && (
            <div className="specialty-list">
              {filtered.map((specialty) => (
                <section className="specialty-group" key={specialty.codServicioHosp} aria-labelledby={`specialty-${specialty.codServicioHosp}`}>
                  <header className="specialty-group__header">
                    <h3 className="specialty-group__title" id={`specialty-${specialty.codServicioHosp}`}>
                      {specialty.desServicioHosp}
                    </h3>
                    <Badge tone="neutral">Código {specialty.codServicioHosp}</Badge>
                  </header>
                  <ul className="activity-list">
                    {specialty.activities.map((activity) => (
                      <li className="activity" key={`${specialty.codServicioHosp}-${activity.codActSubAct}`}>
                        <div className="activity__text">
                          <p className="activity__title">{activity.desActHosp}</p>
                          {activity.desSubActHosp.length > 0 && activity.desSubActHosp !== activity.desActHosp && (
                            <p className="activity__subtitle">{activity.desSubActHosp}</p>
                          )}
                          <p className="activity__code">Código de actividad {activity.codActSubAct}</p>
                        </div>
                        <div className="activity__shifts" aria-label="Turnos disponibles">
                          {(['0', '1', '2', '3'] as const).map((code) => (
                            <span className="chip chip--shift" key={code}>
                              <span className="chip__code">{code}</span>
                              {shiftLabel(activity, code)}
                            </span>
                          ))}
                        </div>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          )}

          {refreshing && (
            <div className="specialty-explorer__refreshing">
              <Spinner size={18} label="Actualizando catálogo" />
              <span>Consultando EsSalud…</span>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
