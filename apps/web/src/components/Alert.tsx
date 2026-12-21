import type { ReactNode } from 'react';

import { cx } from '@/lib/cx';

import { IconAlert, IconCheckCircle, IconClose, IconSparkle } from './Icons';

export type AlertTone = 'info' | 'success' | 'warning' | 'danger';

interface AlertProps {
  tone?: AlertTone;
  title?: ReactNode;
  children: ReactNode;
  onDismiss?: () => void;
  className?: string;
  dismissLabel?: string;
}

function AlertIcon({ tone }: { tone: AlertTone }) {
  if (tone === 'success') {
    return <IconCheckCircle size={20} />;
  }
  if (tone === 'info') {
    return <IconSparkle size={20} />;
  }
  return <IconAlert size={20} />;
}

export function Alert({ tone = 'info', title, children, onDismiss, className, dismissLabel = 'Cerrar aviso' }: AlertProps) {
  return (
    <div className={cx('alert', `alert--${tone}`, className)} role={tone === 'danger' ? 'alert' : 'status'}>
      <span className="alert__icon" aria-hidden="true">
        <AlertIcon tone={tone} />
      </span>
      <div className="alert__content">
        {title !== undefined && <p className="alert__title">{title}</p>}
        <div className="alert__body">{children}</div>
      </div>
      {onDismiss !== undefined && (
        <button type="button" className="alert__close" onClick={onDismiss} aria-label={dismissLabel}>
          <IconClose size={16} />
        </button>
      )}
    </div>
  );
}
