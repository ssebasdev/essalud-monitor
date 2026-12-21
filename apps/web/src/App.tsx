import { Navigate, Route, Routes } from 'react-router-dom';

import { HomeRedirect, PublicOnly, RequireRole } from '@/components/RouteGuards';
import { AdminLayout } from '@/layouts/AdminLayout';
import { UserLayout } from '@/layouts/UserLayout';
import { AdminUsersPage } from '@/pages/AdminUsersPage';
import { LoginPage } from '@/pages/LoginPage';
import { MonitoringPage } from '@/pages/MonitoringPage';
import { NotFoundPage } from '@/pages/NotFoundPage';
import { NotificationsPage } from '@/pages/NotificationsPage';
import { ProfilePage } from '@/pages/ProfilePage';
import { RegisterPage } from '@/pages/RegisterPage';

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<HomeRedirect />} />

      <Route element={<PublicOnly />}>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
      </Route>

      <Route path="/admin" element={<RequireRole role="admin" />}>
        <Route element={<AdminLayout />}>
          <Route index element={<Navigate to="/admin/usuarios" replace />} />
          <Route path="usuarios" element={<AdminUsersPage />} />
        </Route>
      </Route>

      <Route path="/app" element={<RequireRole role="user" />}>
        <Route element={<UserLayout />}>
          <Route index element={<Navigate to="/app/monitoreo" replace />} />
          <Route path="monitoreo" element={<MonitoringPage />} />
          <Route path="perfil" element={<ProfilePage />} />
          <Route path="notificaciones" element={<NotificationsPage />} />
        </Route>
      </Route>

      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}
