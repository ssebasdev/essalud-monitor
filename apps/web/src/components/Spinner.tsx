import { cx } from '@/lib/cx';

interface SpinnerProps {
  size?: number;
  label?: string;
  className?: string;
}

export function Spinner({ size = 20, label = 'Cargando…', className }: SpinnerProps) {
  return (
    <span
      className={cx('spinner', className)}
      style={{ width: size, height: size }}
      role="status"
      aria-live="polite"
    >
      <span className="sr-only">{label}</span>
    </span>
  );
}

interface LoadingScreenProps {
  message?: string;
}

export function LoadingScreen({ message = 'Comprobando tu sesión…' }: LoadingScreenProps) {
  return (
    <div className="loading-screen">
      <div className="loading-screen__card">
        <Spinner size={30} label={message} />
        <p>{message}</p>
      </div>
    </div>
  );
}
