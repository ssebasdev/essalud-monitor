import type { ReactNode } from 'react';

import { cx } from '@/lib/cx';

interface EmptyStateProps {
  icon?: ReactNode;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}

export function EmptyState({ icon, title, description, action, className }: EmptyStateProps) {
  return (
    <div className={cx('empty-state', className)}>
      {icon !== undefined && (
        <span className="empty-state__icon" aria-hidden="true">
          {icon}
        </span>
      )}
      <h3 className="empty-state__title">{title}</h3>
      {description !== undefined && <div className="empty-state__description">{description}</div>}
      {action !== undefined && <div className="empty-state__action">{action}</div>}
    </div>
  );
}
