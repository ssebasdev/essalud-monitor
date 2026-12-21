import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';

import { useAuth } from '@/auth/AuthContext';
import { Alert } from '@/components/Alert';
import { Button } from '@/components/Button';
import { Input, PasswordInput } from '@/components/Field';
import { IconArrowRight } from '@/components/Icons';
import { AuthLayout } from '@/layouts/AuthLayout';
import { getErrorMessage } from '@/lib/api';
import { useDocumentTitle } from '@/lib/useDocumentTitle';

interface FieldErrors {
  dni?: string;
  password?: string;
}

interface LocationState {
  from?: string;
}

export function LoginPage() {
  useDocumentTitle('Iniciar sesión');
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [dni, setDni] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const validate = (): boolean => {
    const nextErrors: FieldErrors = {};
    if (!/^\d{8}$/.test(dni.trim())) {
      nextErrors.dni = 'Ingresa tu DNI de 8 dígitos.';
    }
    if (password.length === 0) {
      nextErrors.password = 'Ingresa tu contraseña.';
    }
    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);
    if (!validate()) {
      return;
    }
    setSubmitting(true);
    try {
      const logged = await login(dni.trim(), password);
      const state = location.state as LocationState | null;
      const from = state?.from;
      const destination =
        logged.role === 'admin'
          ? '/admin/usuarios'
          : from !== undefined && from.startsWith('/app')
            ? from
            : '/app/monitoreo';
      navigate(destination, { replace: true });
    } catch (error) {
      setFormError(getErrorMessage(error));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout>
      <div className="auth-card__header">
        <p className="auth-card__eyebrow">Bienvenido de nuevo</p>
        <h1 className="auth-card__title">Inicia sesión</h1>
        <p className="auth-card__subtitle">Accede con el DNI y la contraseña de tu cuenta local.</p>
      </div>

      {formError !== null && (
        <Alert tone="danger" title="No se pudo iniciar sesión" onDismiss={() => setFormError(null)}>
          {formError}
        </Alert>
      )}

      <form className="form-stack" onSubmit={(event) => void handleSubmit(event)} noValidate>
        <Input
          label="DNI"
          id="login-dni"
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
          autoFocus
          error={errors.dni}
        />

        <PasswordInput
          label="Contraseña"
          id="login-password"
          name="password"
          value={password}
          onChange={(event) => {
            setPassword(event.target.value);
            if (errors.password !== undefined) {
              setErrors((current) => ({ ...current, password: undefined }));
            }
          }}
          autoComplete="current-password"
          required
          error={errors.password}
        />

        <Button type="submit" fullWidth loading={submitting} icon={<IconArrowRight size={18} />}>
          Entrar
        </Button>
      </form>

      <div className="auth-card__footer">
        <p>
          ¿No tienes cuenta? <Link to="/register">Crear una cuenta</Link>
        </p>
        <p className="auth-card__note">La sesión se mantiene con una cookie segura del navegador.</p>
      </div>
    </AuthLayout>
  );
}
