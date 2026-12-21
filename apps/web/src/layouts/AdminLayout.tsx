import { useState } from 'react';
import { Outlet, useNavigate } from 'react-router-dom';

import { useAuth } from '@/auth/AuthContext';
import { Brand } from '@/components/Brand';
import { Button } from '@/components/Button';
import { IconLogout, IconShield } from '@/components/Icons';

export function AdminLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [loggingOut, setLoggingOut] = useState(false);

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await logout();
      navigate('/login', { replace: true });
    } finally {
      setLoggingOut(false);
    }
  };

  return (
    <div className="app-shell app-shell--admin">
      <header className="app-header app-header--admin">
        <div className="app-header__inner">
          <Brand compact />
          <span className="admin-badge">
            <IconShield size={17} aria-hidden="true" />
            Panel de administración
          </span>
          <div className="app-header__actions">
            <div className="user-chip">
              <span className="user-chip__avatar" aria-hidden="true">
                {(user?.dni ?? '??').slice(-2)}
              </span>
              <span className="user-chip__text">
                <span className="user-chip__dni">DNI {user?.dni ?? '—'}</span>
                <span className="user-chip__role">Administrador</span>
              </span>
            </div>
            <Button
              variant="ghost"
              size="sm"
              icon={<IconLogout size={17} />}
              onClick={() => void handleLogout()}
              loading={loggingOut}
              aria-label="Cerrar sesión"
            >
              Cerrar sesión
            </Button>
          </div>
        </div>
      </header>

      <main className="app-main">
        <div className="app-main__inner">
          <Outlet />
        </div>
      </main>

      <footer className="app-footer">
        <p>EsSalud Monitor · Panel de administración de cuentas.</p>
      </footer>
    </div>
  );
}
