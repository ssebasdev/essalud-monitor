import { cx } from '@/lib/cx';

interface BrandProps {
  subtitle?: string;
  compact?: boolean;
  className?: string;
}

export function Brand({ subtitle, compact = false, className }: BrandProps) {
  return (
    <div className={cx('brand', compact && 'brand--compact', className)}>
      <span className="brand__mark" aria-hidden="true">
        <svg viewBox="0 0 32 32" width="100%" height="100%" focusable="false">
          <path
            d="M16 7.5v17M7.5 16h17"
            stroke="currentColor"
            strokeWidth="3.2"
            strokeLinecap="round"
          />
          <path
            d="M9 21.5h3.4l1.8-3.2 2.4 5.4 2-8 1.6 5.8h2.8"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity="0.55"
          />
        </svg>
      </span>
      <span className="brand__text">
        <span className="brand__name">EsSalud Monitor</span>
        {subtitle !== undefined && <span className="brand__subtitle">{subtitle}</span>}
      </span>
    </div>
  );
}
