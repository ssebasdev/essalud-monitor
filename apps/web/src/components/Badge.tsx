import type { ReactNode } from 'react';

import { cx } from '@/lib/cx';

export type BadgeTone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger' | 'info';

interface BadgeProps {
  tone?: BadgeTone;
  children: ReactNode;
  className?: string;
  icon?: ReactNode;
}

export function Badge({ tone = 'neutral', children, className, icon }: BadgeProps) {
  return (
    <span className={cx('badge', `badge--${tone}`, className)}>
      {icon !== undefined && <span className="badge__icon">{icon}</span>}
      {children}
    </span>
  );
}
