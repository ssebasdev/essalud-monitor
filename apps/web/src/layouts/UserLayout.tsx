import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';

import { useAuth } from '@/auth/AuthContext';
import { Brand } from '@/components/Brand';
import { Button } from '@/components/Button';
import { IconBell, IconCalendar, IconLogout, IconMenu, IconUser } from '@/components/Icons';
import { NotificationBell } from '@/components/NotificationBell';
import { EventsProvider } from '@/events/EventsContext';
import { cx } from '@/lib/cx';

const NAV_ITEMS = [
  { to: '/app/monitoreo', label: 'Monitoreo', icon: <IconCalendar size={18} /> },
  { to: '/app/perfil', label: 'Perfil EsSalud', icon: <IconUser size={18} /> },
  { to: '/app/notificaciones', label: 'Notificaciones', icon: <IconBell size={18} /> },
];

export function UserLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  useEffect(() => {
    setMenuOpen(false);
  }, [location.pathname]);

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
    <EventsProvider>
      <div className="app-shell">
        <header className="app-header">
          <div className="app-header__inner">
            <Brand compact subtitle="Monitoreo de citas" />

            <button
              type="button"
              className="nav-toggle"
              aria-expanded={menuOpen}
              aria-controls="app-nav"
              aria-label={menuOpen ? 'Cerrar menú de navegación' : 'Abrir menú de navegación'}
              onClick={() => setMenuOpen((current) => !current)}
            >
              <IconMenu size={22} />
            </button>

            <nav id="app-nav" className={cx('app-nav', menuOpen && 'app-nav--open')} aria-label="Navegación principal">
              {NAV_ITEMS.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className={({ isActive }) => cx('app-nav__link', isActive && 'app-nav__link--active')}
                >
                  <span className="app-nav__icon" aria-hidden="true">
                    {item.icon}
                  </span>
                  {item.label}
                </NavLink>
              ))}
            </nav>

            <div className="app-header__actions">
              <NotificationBell />
              <div className="user-chip">
                <span className="user-chip__avatar" aria-hidden="true">
                  {(user?.dni ?? '??').slice(-2)}
                </span>
                <span className="user-chip__text">
                  <span className="user-chip__dni">DNI {user?.dni ?? '—'}</span>
                  <span className="user-chip__role">Paciente</span>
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
          <p>EsSalud Monitor · Uso personal, sin afiliación con EsSalud.</p>
          <p>Los datos de tu sesión se guardan cifrados en este equipo.</p>
        </footer>
      </div>
    </EventsProvider>
  );
}
