import type { ReactNode } from 'react';

import { Brand } from '@/components/Brand';
import { IconBell, IconCheckCircle, IconLock, IconRefresh } from '@/components/Icons';
import { cx } from '@/lib/cx';

interface AuthLayoutProps {
  children: ReactNode;
  wide?: boolean;
}

const POINTS = [
  {
    icon: <IconRefresh size={18} />,
    title: 'Revisa disponibilidad',
    text: 'Consulta los cupos de tus especialidades en el centro de atención que elijas.',
  },
  {
    icon: <IconBell size={18} />,
    title: 'Recibe avisos',
    text: 'Notificaciones dentro de la app y, si lo configuras, por Telegram.',
  },
  {
    icon: <IconLock size={18} />,
    title: 'Credenciales cifradas',
    text: 'Los tokens de EsSalud se guardan cifrados en tu equipo y nunca se muestran.',
  },
];

export function AuthLayout({ children, wide = false }: AuthLayoutProps) {
  return (
    <div className="auth-shell">
      <aside className="auth-aside">
        <Brand />
        <div className="auth-aside__content">
          <p className="auth-aside__eyebrow">Monitoreo local</p>
          <h1 className="auth-aside__title">Citas de EsSalud, sin revisar la web todo el día.</h1>
          <p className="auth-aside__lead">
            EsSalud Monitor vigila la programación de tus especialidades y te avisa cuando aparece un cupo.
            Todo se ejecuta en tu propio equipo.
          </p>
          <ul className="auth-points">
            {POINTS.map((point) => (
              <li key={point.title} className="auth-points__item">
                <span className="auth-points__icon" aria-hidden="true">
                  {point.icon}
                </span>
                <span>
                  <strong>{point.title}</strong>
                  <span>{point.text}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
        <p className="auth-aside__foot">
          <IconCheckCircle size={16} aria-hidden="true" /> Sin servicios en la nube ni recursos externos.
        </p>
      </aside>

      <main className="auth-main">
        <div className={cx('auth-card', wide && 'auth-card--wide')}>{children}</div>
      </main>
    </div>
  );
}
