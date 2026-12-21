import { useId, useState, type ComponentPropsWithRef, type ReactNode } from 'react';

import { cx } from '@/lib/cx';

import { IconEye, IconEyeOff } from './Icons';

interface FieldExtras {
  label: string;
  hint?: ReactNode;
  error?: string | null;
  hideLabel?: boolean;
  required?: boolean;
  containerClassName?: string;
}

interface FieldShellProps extends FieldExtras {
  inputId: string;
  children: ReactNode;
}

function FieldShell({
  inputId,
  label,
  hint,
  error,
  hideLabel,
  required,
  containerClassName,
  children,
}: FieldShellProps) {
  return (
    <div className={cx('field', containerClassName)}>
      <label htmlFor={inputId} className={cx('field__label', hideLabel && 'sr-only')}>
        {label}
        {required === true && (
          <span className="field__required" aria-hidden="true">
            {' '}
            *
          </span>
        )}
      </label>
      {children}
      {hint !== undefined && (
        <p className="field__hint" id={`${inputId}-hint`}>
          {hint}
        </p>
      )}
      {error !== undefined && error !== null && error.length > 0 && (
        <p className="field__error" id={`${inputId}-error`} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

function describedBy(inputId: string, hint: ReactNode, error: string | null | undefined): string | undefined {
  const ids: string[] = [];
  if (hint !== undefined) {
    ids.push(`${inputId}-hint`);
  }
  if (error !== undefined && error !== null && error.length > 0) {
    ids.push(`${inputId}-error`);
  }
  return ids.length > 0 ? ids.join(' ') : undefined;
}

export type InputProps = Omit<ComponentPropsWithRef<'input'>, 'id'> &
  FieldExtras & { id?: string };

export function Input({
  id,
  label,
  hint,
  error,
  hideLabel,
  required,
  containerClassName,
  className,
  ...rest
}: InputProps) {
  const autoId = useId();
  const inputId = id ?? autoId;
  return (
    <FieldShell
      inputId={inputId}
      label={label}
      hint={hint}
      error={error}
      hideLabel={hideLabel}
      required={required}
      containerClassName={containerClassName}
    >
      <input
        id={inputId}
        className={cx('input', error !== undefined && error !== null && error.length > 0 && 'input--invalid', className)}
        aria-invalid={error !== undefined && error !== null && error.length > 0 ? true : undefined}
        aria-describedby={describedBy(inputId, hint, error)}
        aria-required={required === true ? true : undefined}
        {...rest}
      />
    </FieldShell>
  );
}

export type TextareaProps = Omit<ComponentPropsWithRef<'textarea'>, 'id'> &
  FieldExtras & { id?: string };

export function Textarea({
  id,
  label,
  hint,
  error,
  hideLabel,
  required,
  containerClassName,
  className,
  ...rest
}: TextareaProps) {
  const autoId = useId();
  const inputId = id ?? autoId;
  return (
    <FieldShell
      inputId={inputId}
      label={label}
      hint={hint}
      error={error}
      hideLabel={hideLabel}
      required={required}
      containerClassName={containerClassName}
    >
      <textarea
        id={inputId}
        className={cx('textarea', error !== undefined && error !== null && error.length > 0 && 'input--invalid', className)}
        aria-invalid={error !== undefined && error !== null && error.length > 0 ? true : undefined}
        aria-describedby={describedBy(inputId, hint, error)}
        aria-required={required === true ? true : undefined}
        {...rest}
      />
    </FieldShell>
  );
}

export type PasswordInputProps = Omit<ComponentPropsWithRef<'input'>, 'id' | 'type'> &
  FieldExtras & { id?: string };

export function PasswordInput({
  id,
  label,
  hint,
  error,
  hideLabel,
  required,
  containerClassName,
  className,
  ...rest
}: PasswordInputProps) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const [visible, setVisible] = useState(false);
  return (
    <FieldShell
      inputId={inputId}
      label={label}
      hint={hint}
      error={error}
      hideLabel={hideLabel}
      required={required}
      containerClassName={containerClassName}
    >
      <div className="input-wrap">
        <input
          id={inputId}
          type={visible ? 'text' : 'password'}
          className={cx(
            'input input--with-action',
            error !== undefined && error !== null && error.length > 0 && 'input--invalid',
            className,
          )}
          aria-invalid={error !== undefined && error !== null && error.length > 0 ? true : undefined}
          aria-describedby={describedBy(inputId, hint, error)}
          aria-required={required === true ? true : undefined}
          {...rest}
        />
        <button
          type="button"
          className="input-wrap__action"
          onClick={() => setVisible((current) => !current)}
          aria-label={visible ? 'Ocultar contraseña' : 'Mostrar contraseña'}
          aria-pressed={visible}
          title={visible ? 'Ocultar contraseña' : 'Mostrar contraseña'}
        >
          {visible ? <IconEyeOff size={18} /> : <IconEye size={18} />}
        </button>
      </div>
    </FieldShell>
  );
}
