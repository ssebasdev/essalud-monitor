import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';

import { useAuth } from '@/auth/AuthContext';
import { Alert } from '@/components/Alert';
import { Button } from '@/components/Button';
import { EssaludJsonInput } from '@/components/EssaludJsonInput';
import { Input, PasswordInput } from '@/components/Field';
import { IconArrowRight, IconLock } from '@/components/Icons';
import { AuthLayout } from '@/layouts/AuthLayout';
import { getErrorMessage } from '@/lib/api';
import { useDocumentTitle } from '@/lib/useDocumentTitle';
import type { EssaludLoginInput } from '@/types/api';

interface FieldErrors {
  dni?: string;
  password?: string;
  confirm?: string;
  essalud?: string;
}

export function RegisterPage() {
  useDocumentTitle('Crear cuenta');
  const { register } = useAuth();
  const navigate = useNavigate();

  const [dni, setDni] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [jsonText, setJsonText] = useState('');
  const [essaludLogin, setEssaludLogin] = useState<EssaludLoginInput | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const validate = (): boolean => {
    const nextErrors: FieldErrors = {};
    const cleanDni = dni.trim();

    if (!/^\d{8}$/.test(cleanDni)) {
      nextErrors.dni = 'Ingresa tu DNI de 8 dígitos.';
    }
    if (password.length < 8 || password.length > 128) {
      nextErrors.password = 'La contraseña debe tener entre 8 y 128 caracteres.';
    }
    if (confirm !== password) {
      nextErrors.confirm = 'Las contraseñas no coinciden.';
    }
    if (essaludLogin === null) {
      nextErrors.essalud = 'Valida el JSON de EsSalud antes de continuar.';
    } else if (essaludLogin.numeroDocumento !== cleanDni) {
      nextErrors.essalud = `El JSON corresponde al documento ${essaludLogin.numeroDocumento}, que no coincide con el DNI ${cleanDni}.`;
    }

    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);
    if (!validate() || essaludLogin === null) {
      return;
    }
    setSubmitting(true);
    try {
      await register({ dni: dni.trim(), password, essaludLogin });
      navigate('/app/monitoreo', { replace: true });
    } catch (error) {
      setFormError(getErrorMessage(error));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout wide>
      <div className="auth-card__header">
        <p className="auth-card__eyebrow">Primeros pasos</p>
        <h1 className="auth-card__title">Crea tu cuenta</h1>
        <p className="auth-card__subtitle">
          Vincula tu sesión de EsSalud para monitorear la disponibilidad de citas de tu centro de atención.
        </p>
      </div>

      {formError !== null && (
        <Alert tone="danger" title="No se pudo crear la cuenta" onDismiss={() => setFormError(null)}>
          {formError}
        </Alert>
      )}

      <form className="form-stack" onSubmit={(event) => void handleSubmit(event)} noValidate>
        <div className="form-grid form-grid--2">
          <Input
            label="DNI"
            id="register-dni"
            name="dni"
            value={dni}
            onChange={(event) => {
              setDni(event.target.value.replace(/\D/g, '').slice(0, 8));
              if (errors.dni !== undefined) {
                setErrors((current) => ({ ...current, dni: undefined }));
              }
            }}
            placeholder="8 dígitos"
            inputMode="numeric"
            pattern="[0-9]*"
            autoComplete="username"
            maxLength={8}
            required
            error={errors.dni}
          />
        </div>

        <div className="form-grid form-grid--2">
          <PasswordInput
            label="Contraseña"
            id="register-password"
            name="password"
            value={password}
            onChange={(event) => {
              setPassword(event.target.value);
              if (errors.password !== undefined) {
                setErrors((current) => ({ ...current, password: undefined }));
              }
            }}
            autoComplete="new-password"
            minLength={8}
            maxLength={128}
            required
            hint="Entre 8 y 128 caracteres."
            error={errors.password}
          />
          <PasswordInput
            label="Confirmar contraseña"
            id="register-confirm"
            name="confirm"
            value={confirm}
            onChange={(event) => {
              setConfirm(event.target.value);
              if (errors.confirm !== undefined) {
                setErrors((current) => ({ ...current, confirm: undefined }));
              }
            }}
            autoComplete="new-password"
            minLength={8}
            maxLength={128}
            required
            error={errors.confirm}
          />
        </div>

        <div className="form-section">
          <div className="form-section__header">
            <h2 className="form-section__title">Sesión de EsSalud</h2>
            <p className="form-section__description">
              Inicia sesión en EsSalud, copia el JSON de la respuesta de login y pégalo aquí. Se guardarán solo los
              datos necesarios; los tokens se cifran y nunca se muestran.
            </p>
          </div>

          <EssaludJsonInput
            value={jsonText}
            onChange={(next) => {
              setJsonText(next);
              if (errors.essalud !== undefined) {
                setErrors((current) => ({ ...current, essalud: undefined }));
              }
            }}
            onNormalizedChange={(normalized) => {
              setEssaludLogin(normalized);
              if (normalized !== null) {
                setErrors((current) => ({ ...current, essalud: undefined }));
              }
            }}
            expectedDocument={dni.trim()}
          />

          {errors.essalud !== undefined && (
            <Alert tone="danger" title="Revisa el JSON de EsSalud">
              {errors.essalud}
            </Alert>
          )}
        </div>

        <Alert tone="info">
          <span className="inline-icon">
            <IconLock size={16} aria-hidden="true" />
          </span>
          El JSON no se guarda en el navegador ni en localStorage. Solo se envían los campos necesarios a tu servidor
          local, donde los tokens se guardan cifrados.
        </Alert>

        <Button type="submit" fullWidth loading={submitting} icon={<IconArrowRight size={18} />}>
          Crear cuenta y vincular EsSalud
        </Button>
      </form>

      <div className="auth-card__footer">
        <p>
          ¿Ya tienes cuenta? <Link to="/login">Iniciar sesión</Link>
        </p>
      </div>
    </AuthLayout>
  );
}
