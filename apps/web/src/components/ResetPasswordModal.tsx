import { useEffect, useRef, useState, type FormEvent } from 'react';

import { api, getErrorMessage } from '@/lib/api';
import type { AdminUserSummary, ResetPasswordInput, ResetPasswordResponse } from '@/types/api';

import { Alert } from './Alert';
import { Badge } from './Badge';
import { Button } from './Button';
import { PasswordInput } from './Field';
import { IconCheck, IconCopy, IconKey } from './Icons';
import { Modal } from './Modal';
import { RoleBadge } from './StatusBadge';

interface ResetPasswordModalProps {
  open: boolean;
  user: AdminUserSummary | null;
  onClose: () => void;
  onSuccess: () => void;
}

type ResetMode = 'new' | 'temporary';

export function ResetPasswordModal({ open, user, onClose, onSuccess }: ResetPasswordModalProps) {
  const [mode, setMode] = useState<ResetMode>('new');
  const [newPassword, setNewPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [passwordError, setPasswordError] = useState<string | undefined>(undefined);
  const [confirmError, setConfirmError] = useState<string | undefined>(undefined);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<ResetPasswordResponse | null>(null);
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState<string | null>(null);
  const firstRadioRef = useRef<HTMLInputElement>(null);

  const userId = user?.id ?? null;

  useEffect(() => {
    if (!open) {
      return;
    }
    setMode('new');
    setNewPassword('');
    setConfirm('');
    setPasswordError(undefined);
    setConfirmError(undefined);
    setSubmitError(null);
    setSubmitting(false);
    setResult(null);
    setCopied(false);
    setCopyError(null);
  }, [open, userId]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (user === null || submitting) {
      return;
    }
    setSubmitError(null);

    let body: ResetPasswordInput;
    if (mode === 'new') {
      let hasError = false;
      if (newPassword.length < 8 || newPassword.length > 128) {
        setPasswordError('La contraseña debe tener entre 8 y 128 caracteres.');
        hasError = true;
      } else {
        setPasswordError(undefined);
      }
      if (confirm !== newPassword) {
        setConfirmError('Las contraseñas no coinciden.');
        hasError = true;
      } else {
        setConfirmError(undefined);
      }
      if (hasError) {
        return;
      }
      body = { newPassword };
    } else {
      body = { generateTemporary: true };
    }

    setSubmitting(true);
    try {
      const response = await api.post<ResetPasswordResponse>(
        `/api/admin/users/${encodeURIComponent(user.id)}/reset-password`,
        body,
      );
      setResult(response);
      setNewPassword('');
      setConfirm('');
      onSuccess();
    } catch (error) {
      setSubmitError(getErrorMessage(error));
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopy = async () => {
    const temporaryPassword = result?.temporaryPassword;
    if (temporaryPassword === undefined) {
      return;
    }
    try {
      if (navigator.clipboard === undefined) {
        throw new Error('Clipboard no disponible');
      }
      await navigator.clipboard.writeText(temporaryPassword);
      setCopied(true);
      setCopyError(null);
    } catch {
      setCopyError('No se pudo copiar automáticamente. Selecciona el texto y cópialo manualmente.');
    }
  };

  const done = result !== null;
  const handleClose = () => {
    if (!submitting) {
      onClose();
    }
  };

  const footer = done ? (
    <Button variant="primary" onClick={handleClose} autoFocus>
      Cerrar
    </Button>
  ) : (
    <>
      <Button variant="ghost" onClick={handleClose} disabled={submitting}>
        Cancelar
      </Button>
      <Button
        type="submit"
        form="reset-password-form"
        variant="danger"
        loading={submitting}
        icon={<IconKey size={16} />}
      >
        Restablecer contraseña
      </Button>
    </>
  );

  return (
    <Modal
      open={open}
      title="Restablecer contraseña"
      onClose={handleClose}
      footer={footer}
      initialFocusRef={firstRadioRef}
      size="sm"
    >
      {user !== null && (
        <div className="modal-user">
          <span>
            Cuenta: <strong>DNI {user.dni}</strong>
          </span>
          <RoleBadge role={user.role} />
        </div>
      )}

      {done && result !== null ? (
        <div className="form-stack">
          {result.temporaryPassword !== undefined ? (
            <>
              <Alert tone="success" title="Contraseña temporal generada">
                Cópiala ahora y compártela con el usuario. Por seguridad, no se volverá a mostrar.
              </Alert>
              <div className="temp-password">
                <code className="temp-password__value" aria-label="Contraseña temporal generada">
                  {result.temporaryPassword}
                </code>
                <Button
                  variant="secondary"
                  size="sm"
                  icon={copied ? <IconCheck size={15} /> : <IconCopy size={15} />}
                  onClick={() => void handleCopy()}
                >
                  {copied ? 'Copiado' : 'Copiar'}
                </Button>
              </div>
              {copyError !== null && (
                <Alert tone="warning" onDismiss={() => setCopyError(null)}>
                  {copyError}
                </Alert>
              )}
            </>
          ) : (
            <Alert tone="success" title="Contraseña actualizada">
              La nueva contraseña se guardó correctamente. Se cerraron todas las sesiones activas del usuario.
            </Alert>
          )}
          <p className="muted-text">
            Se cerraron todas las sesiones activas del usuario. Deberá iniciar sesión de nuevo con la contraseña nueva.
          </p>
        </div>
      ) : (
        <form id="reset-password-form" className="form-stack" onSubmit={(event) => void handleSubmit(event)} noValidate>
          {submitError !== null && (
            <Alert tone="danger" title="No se pudo restablecer la contraseña" onDismiss={() => setSubmitError(null)}>
              {submitError}
            </Alert>
          )}

          <Alert tone="warning">
            Al restablecer la contraseña se cerrarán todas las sesiones activas del usuario.
          </Alert>

          <fieldset className="radio-group">
            <legend className="field__label">Método de restablecimiento</legend>

            <label className={mode === 'new' ? 'radio-card radio-card--selected' : 'radio-card'}>
              <input
                ref={firstRadioRef}
                type="radio"
                name="reset-mode"
                value="new"
                checked={mode === 'new'}
                onChange={() => {
                  setMode('new');
                  setSubmitError(null);
                }}
                disabled={submitting}
              />
              <span className="radio-card__text">
                <span className="radio-card__title">Definir nueva contraseña</span>
                <span className="radio-card__description">Tú eliges la contraseña y se la comunicas al usuario.</span>
              </span>
            </label>

            <label className={mode === 'temporary' ? 'radio-card radio-card--selected' : 'radio-card'}>
              <input
                type="radio"
                name="reset-mode"
                value="temporary"
                checked={mode === 'temporary'}
                onChange={() => {
                  setMode('temporary');
                  setSubmitError(null);
                  setPasswordError(undefined);
                  setConfirmError(undefined);
                }}
                disabled={submitting}
              />
              <span className="radio-card__text">
                <span className="radio-card__title">Generar contraseña temporal</span>
                <span className="radio-card__description">
                  El sistema crea una contraseña aleatoria y la muestra una sola vez.
                </span>
              </span>
            </label>
          </fieldset>

          {mode === 'new' ? (
            <>
              <PasswordInput
                label="Nueva contraseña"
                id="reset-new-password"
                value={newPassword}
                onChange={(event) => {
                  setNewPassword(event.target.value);
                  setPasswordError(undefined);
                }}
                autoComplete="new-password"
                minLength={8}
                maxLength={128}
                required
                hint="Entre 8 y 128 caracteres."
                error={passwordError}
                disabled={submitting}
              />
              <PasswordInput
                label="Confirmar nueva contraseña"
                id="reset-confirm-password"
                value={confirm}
                onChange={(event) => {
                  setConfirm(event.target.value);
                  setConfirmError(undefined);
                }}
                autoComplete="new-password"
                minLength={8}
                maxLength={128}
                required
                error={confirmError}
                disabled={submitting}
              />
            </>
          ) : (
            <Badge tone="info">Se mostrará una única vez al confirmar</Badge>
          )}
        </form>
      )}
    </Modal>
  );
}
