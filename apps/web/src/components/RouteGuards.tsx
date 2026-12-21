import { Navigate, Outlet, useLocation } from 'react-router-dom';

import { homePathFor, useAuth } from '@/auth/AuthContext';
import { LoadingScreen } from '@/components/Spinner';
import type { UserRole } from '@/types/api';

/** Rutas solo para visitantes sin sesión. */
export function PublicOnly() {
  const { user, isLoading } = useAuth();
  if (isLoading) {
    return <LoadingScreen />;
  }
  if (user !== null) {
    return <Navigate to={homePathFor(user)} replace />;
  }
  return <Outlet />;
}

/** Rutas protegidas por rol. */
export function RequireRole({ role }: { role: UserRole }) {
  const { user, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return <LoadingScreen />;
  }
  if (user === null) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }
  if (user.role !== role) {
    return <Navigate to={homePathFor(user)} replace />;
  }
  return <Outlet />;
}

/** Redirige la raíz a la home del rol autenticado. */
export function HomeRedirect() {
  const { user, isLoading } = useAuth();
  if (isLoading) {
    return <LoadingScreen />;
  }
  return <Navigate to={homePathFor(user)} replace />;
}
