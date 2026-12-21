import type { ReactNode } from 'react';

import { cx } from '@/lib/cx';

interface CardProps {
  title?: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
  headingLevel?: 2 | 3;
}

export function Card({
  title,
  subtitle,
  actions,
  children,
  className,
  bodyClassName,
  headingLevel = 2,
}: CardProps) {
  const Heading = headingLevel === 3 ? 'h3' : 'h2';
  return (
    <section className={cx('card', className)}>
      {(title !== undefined || actions !== undefined) && (
        <header className="card__header">
          <div className="card__heading">
            {title !== undefined && <Heading className="card__title">{title}</Heading>}
            {subtitle !== undefined && <p className="card__subtitle">{subtitle}</p>}
          </div>
          {actions !== undefined && <div className="card__actions">{actions}</div>}
        </header>
      )}
      <div className={cx('card__body', bodyClassName)}>{children}</div>
    </section>
  );
}
