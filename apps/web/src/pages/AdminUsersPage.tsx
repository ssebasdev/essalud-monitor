import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent } from 'react';

import { Alert } from '@/components/Alert';
import { Badge } from '@/components/Badge';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { EmptyState } from '@/components/EmptyState';
import {
  IconChevronLeft,
  IconChevronRight,
  IconKey,
  IconRefresh,
  IconSearch,
  IconUsers,
} from '@/components/Icons';
import { PageHeader } from '@/components/PageHeader';
import { ResetPasswordModal } from '@/components/ResetPasswordModal';
import { Spinner } from '@/components/Spinner';
import { RoleBadge, TokenStatusBadge } from '@/components/StatusBadge';
import { api, buildQuery, getErrorMessage } from '@/lib/api';
import { formatShortDateTime } from '@/lib/format';
import { useDocumentTitle } from '@/lib/useDocumentTitle';
import type { AdminUserSummary, AdminUsersPage as AdminUsersPageData } from '@/types/api';

const PAGE_SIZE = 10;
const SEARCH_DEBOUNCE_MS = 350;

function EssaludCell({ user }: { user: AdminUserSummary }) {
  const essalud = user.essalud;
  if (essalud === null || !essalud.linked) {
    return (
      <div className="cell-stack">
        <Badge tone="neutral">No vinculado</Badge>
      </div>
    );
  }
  return (
    <div className="cell-stack">
      <TokenStatusBadge status={essalud.tokenStatus} />
      <span className="cell-primary">{essalud.desCentro ?? 'Centro sin nombre'}</span>
      <span className="cell-meta">
        {essalud.codCentro !== null && `Código ${essalud.codCentro}`}
        {essalud.codCentro !== null && essalud.nombreCompleto !== null && ' · '}
        {essalud.nombreCompleto}
      </span>
    </div>
  );
}

function TableSkeleton() {
  return (
    <div className="table-skeleton" role="status" aria-live="polite">
      <span className="sr-only">Cargando usuarios…</span>
      {[0, 1, 2, 3, 4].map((index) => (
        <div className="table-skeleton__row" key={index} aria-hidden="true">
          <div className="skeleton skeleton--line" />
          <div className="skeleton skeleton--line skeleton--short" />
          <div className="skeleton skeleton--line" />
          <div className="skeleton skeleton--line skeleton--short" />
        </div>
      ))}
    </div>
  );
}

export function AdminUsersPage() {
  useDocumentTitle('Usuarios');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [resetTarget, setResetTarget] = useState<AdminUserSummary | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const next = searchInput.trim();
      if (next !== search) {
        setSearch(next);
        setPage(1);
      }
    }, SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [searchInput, search]);

  const usersQuery = useQuery<AdminUsersPageData>({
    queryKey: ['admin-users', { search, page, pageSize: PAGE_SIZE }],
    queryFn: ({ signal }) =>
      api.get<AdminUsersPageData>(
        `/api/admin/users${buildQuery({ search, page, pageSize: PAGE_SIZE })}`,
        signal,
      ),
    placeholderData: keepPreviousData,
    retry: false,
  });

  const handleSearchSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const next = searchInput.trim();
    if (next !== search) {
      setSearch(next);
    }
    setPage(1);
  };

  const data = usersQuery.data;
  const total = data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const currentPage = data?.page ?? page;
  const items = data?.items ?? [];
  const hasActiveFilters = search.length > 0 || searchInput.trim().length > 0;

  return (
    <div className="page-stack">
      <PageHeader
        eyebrow="Administración"
        title="Usuarios"
        description="Consulta las cuentas registradas y restablece contraseñas cuando sea necesario."
        actions={
          <Button
            variant="secondary"
            size="sm"
            icon={<IconRefresh size={16} />}
            onClick={() => void usersQuery.refetch()}
            loading={usersQuery.isFetching && !usersQuery.isPending}
          >
            Actualizar
          </Button>
        }
      />

      <Alert tone="info" title="Alcance del panel administrador">
        Como administrador puedes gestionar cuentas y restablecer contraseñas. No puedes ver ni editar los monitoreos,
        horarios ni notificaciones de los pacientes.
      </Alert>

      <Card bodyClassName="card__body--flush">
        <form className="toolbar" onSubmit={handleSearchSubmit} role="search">
          <div className="search-field">
            <label htmlFor="admin-user-search" className="sr-only">
              Buscar usuario por DNI o nombre
            </label>
            <IconSearch size={18} className="search-field__icon" aria-hidden="true" />
            <input
              id="admin-user-search"
              type="search"
              className="input search-field__input"
              placeholder="Buscar por DNI o nombre…"
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              autoComplete="off"
            />
          </div>
          <div className="toolbar__actions">
            <Button type="submit" variant="primary" size="sm" icon={<IconSearch size={15} />}>
              Buscar
            </Button>
            {searchInput.length > 0 && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setSearchInput('');
                  setSearch('');
                  setPage(1);
                }}
              >
                Limpiar
              </Button>
            )}
          </div>
        </form>

        <div className="table-summary" aria-live="polite">
          <span>
            {data !== undefined
              ? `${total} ${total === 1 ? 'usuario' : 'usuarios'}${search.length > 0 ? ` para «${search}»` : ''}`
              : 'Cargando usuarios…'}
          </span>
          {usersQuery.isFetching && !usersQuery.isPending && (
            <span className="table-summary__updating">
              <Spinner size={14} label="Actualizando lista" /> Actualizando…
            </span>
          )}
        </div>

        {usersQuery.isPending && <TableSkeleton />}

        {usersQuery.isError && (
          <div className="card__padded">
            <Alert tone="danger" title="No se pudo cargar la lista de usuarios">
              <p>{getErrorMessage(usersQuery.error)}</p>
              <Button variant="secondary" size="sm" onClick={() => void usersQuery.refetch()} icon={<IconRefresh size={15} />}>
                Reintentar
              </Button>
            </Alert>
          </div>
        )}

        {usersQuery.isSuccess && items.length === 0 && (
          <EmptyState
            icon={<IconUsers size={26} />}
            title="No se encontraron usuarios"
            description={
              <p>
                {search.length > 0
                  ? `Ningún usuario coincide con «${search}». Prueba con otro DNI o nombre.`
                  : 'Todavía no hay cuentas registradas en la aplicación.'}
              </p>
            }
            action={
              hasActiveFilters ? (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setSearchInput('');
                    setSearch('');
                    setPage(1);
                  }}
                >
                  Limpiar búsqueda
                </Button>
              ) : undefined
            }
          />
        )}

        {usersQuery.isSuccess && items.length > 0 && (
          <div className="table-wrap">
            <table className="data-table">
              <caption className="sr-only">Cuentas registradas en EsSalud Monitor</caption>
              <thead>
                <tr>
                  <th scope="col">DNI</th>
                  <th scope="col">Rol</th>
                  <th scope="col">Registro</th>
                  <th scope="col">Último acceso</th>
                  <th scope="col">EsSalud</th>
                  <th scope="col">Monitoreos</th>
                  <th scope="col">Telegram</th>
                  <th scope="col">
                    <span className="sr-only">Acciones</span>
                    <span aria-hidden="true">Acción</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {items.map((user) => (
                  <tr key={user.id}>
                    <td data-label="DNI">
                      <div className="cell-stack">
                        <span className="cell-primary cell-primary--strong">{user.dni}</span>
                        {user.essalud?.nombreCompleto !== null && user.essalud?.nombreCompleto !== undefined && (
                          <span className="cell-meta">{user.essalud.nombreCompleto}</span>
                        )}
                      </div>
                    </td>
                    <td data-label="Rol">
                      <RoleBadge role={user.role} />
                    </td>
                    <td data-label="Registro">
                      <span className="cell-nowrap">{formatShortDateTime(user.createdAt)}</span>
                    </td>
                    <td data-label="Último acceso">
                      {user.lastLoginAt !== null ? (
                        <span className="cell-nowrap">{formatShortDateTime(user.lastLoginAt)}</span>
                      ) : (
                        <span className="cell-meta">Nunca</span>
                      )}
                    </td>
                    <td data-label="EsSalud">
                      <EssaludCell user={user} />
                    </td>
                    <td data-label="Monitoreos">
                      <div className="cell-stack">
                        <span className="cell-primary">
                          {user.watchesEnabled} de {user.watchesTotal}
                        </span>
                        <span className="cell-meta">habilitados</span>
                      </div>
                    </td>
                    <td data-label="Telegram">
                      {user.telegramConfigured ? (
                        <Badge tone="success">Configurado</Badge>
                      ) : (
                        <Badge tone="neutral">No configurado</Badge>
                      )}
                    </td>
                    <td data-label="Acción" className="cell-actions">
                      <Button
                        variant="secondary"
                        size="sm"
                        icon={<IconKey size={15} />}
                        onClick={() => setResetTarget(user)}
                        aria-label={`Restablecer contraseña de DNI ${user.dni}`}
                      >
                        Restablecer contraseña
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <nav className="pagination" aria-label="Paginación de usuarios">
          <Button
            variant="secondary"
            size="sm"
            icon={<IconChevronLeft size={16} />}
            disabled={page <= 1 || usersQuery.isFetching}
            onClick={() => setPage((current) => Math.max(1, current - 1))}
          >
            Anterior
          </Button>
          <span className="pagination__info" aria-live="polite">
            Página {currentPage} de {totalPages}
          </span>
          <Button
            variant="secondary"
            size="sm"
            disabled={page >= totalPages || usersQuery.isFetching || data === undefined}
            onClick={() => setPage((current) => current + 1)}
          >
            Siguiente <IconChevronRight size={16} />
          </Button>
        </nav>
      </Card>

      <ResetPasswordModal
        key={resetTarget?.id ?? 'sin-seleccion'}
        open={resetTarget !== null}
        user={resetTarget}
        onClose={() => setResetTarget(null)}
        onSuccess={() => void usersQuery.refetch()}
      />
    </div>
  );
}
