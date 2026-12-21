import { useCallback, useEffect, useState } from 'react';

import { cx } from '@/lib/cx';
import { normalizeEssaludLoginFromText } from '@/lib/essalud';
import { formatExpiresIn } from '@/lib/format';
import type { EssaludLoginInput } from '@/types/api';

import { Alert } from './Alert';
import { Button } from './Button';
import { IconCheckCircle, IconDocument } from './Icons';

interface EssaludLoginPreviewProps {
  data: EssaludLoginInput;
  expectedDocument?: string;
  className?: string;
}

export function EssaludLoginPreview({ data, expectedDocument, className }: EssaludLoginPreviewProps) {
  const documentMismatch =
    expectedDocument !== undefined &&
    expectedDocument.trim().length > 0 &&
    data.numeroDocumento !== expectedDocument.trim();

  return (
    <div className={cx('essalud-preview', className)}>
      <div className="essalud-preview__header">
        <span className="essalud-preview__icon" aria-hidden="true">
          <IconCheckCircle size={18} />
        </span>
        <div>
          <p className="essalud-preview__title">JSON válido</p>
          <p className="essalud-preview__subtitle">Estos son los datos que se guardarán (los tokens se cifran).</p>
        </div>
      </div>

      <dl className="essalud-preview__grid">
        <div>
          <dt>Centro de atención</dt>
          <dd>
            {data.desCentro ?? 'Centro sin nombre'}
            <span className="essalud-preview__code">Código {data.codCentro}</span>
          </dd>
        </div>
        <div>
          <dt>Paciente</dt>
          <dd>{data.nombreCompleto ?? 'No indicado en el JSON'}</dd>
        </div>
        <div>
          <dt>Documento</dt>
          <dd>
            {data.tipoDocumento} — {data.numeroDocumento}
          </dd>
        </div>
        <div>
          <dt>Vencimiento aproximado del token</dt>
          <dd>{formatExpiresIn(data.expiresIn)}</dd>
        </div>
      </dl>

      {documentMismatch && (
        <Alert tone="warning" title="El documento no coincide con el DNI">
          El JSON corresponde al documento <strong>{data.numeroDocumento}</strong> y el DNI ingresado es{' '}
          <strong>{expectedDocument}</strong>. Verifica que estés usando tu propia sesión de EsSalud.
        </Alert>
      )}
    </div>
  );
}

interface EssaludJsonInputProps {
  value: string;
  onChange: (value: string) => void;
  onNormalizedChange: (data: EssaludLoginInput | null) => void;
  expectedDocument?: string;
  id?: string;
  disabled?: boolean;
  label?: string;
  hint?: string;
}

export function EssaludJsonInput({
  value,
  onChange,
  onNormalizedChange,
  expectedDocument,
  id = 'essalud-json',
  disabled = false,
  label = 'JSON de inicio de sesión de EsSalud',
  hint = 'Pega el JSON completo que obtienes al iniciar sesión en EsSalud. Se guardarán solo los datos necesarios; los tokens se cifran.',
}: EssaludJsonInputProps) {
  const [result, setResult] = useState<EssaludLoginInput | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [validateOnNextChange, setValidateOnNextChange] = useState(false);

  const validate = useCallback(
    (text: string) => {
      if (text.trim().length === 0) {
        setResult(null);
        setError(null);
        onNormalizedChange(null);
        return;
      }
      try {
        const normalized = normalizeEssaludLoginFromText(text);
        setResult(normalized);
        setError(null);
        onNormalizedChange(normalized);
      } catch (validationError) {
        setResult(null);
        setError(
          validationError instanceof Error
            ? validationError.message
            : 'No se pudo validar el JSON de EsSalud.',
        );
        onNormalizedChange(null);
      }
    },
    [onNormalizedChange],
  );

  useEffect(() => {
    if (!validateOnNextChange) {
      return;
    }
    setValidateOnNextChange(false);
    validate(value);
  }, [validateOnNextChange, validate, value]);

  const handleChange = (next: string) => {
    onChange(next);
    if (result !== null || error !== null) {
      setResult(null);
      setError(null);
      onNormalizedChange(null);
    }
  };

  return (
    <div className="essalud-json">
      <label htmlFor={id} className="field__label">
        {label}
      </label>
      <textarea
        id={id}
        className={cx('textarea textarea--code', error !== null && 'input--invalid')}
        value={value}
        onChange={(event) => handleChange(event.target.value)}
        onPaste={() => setValidateOnNextChange(true)}
        placeholder={'{\n  "codResult": 1,\n  "data": { "successLogin": true, ... }\n}'}
        rows={9}
        spellCheck={false}
        autoComplete="off"
        aria-describedby={`${id}-hint${error !== null ? ` ${id}-error` : ''}`}
        aria-invalid={error !== null ? true : undefined}
        disabled={disabled}
      />
      <p className="field__hint" id={`${id}-hint`}>
        {hint}
      </p>

      <div className="essalud-json__actions">
        <Button
          variant="secondary"
          size="sm"
          icon={<IconDocument size={16} />}
          onClick={() => validate(value)}
          disabled={disabled}
        >
          Validar JSON
        </Button>
        {value.trim().length > 0 && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              onChange('');
              setResult(null);
              setError(null);
              onNormalizedChange(null);
            }}
            disabled={disabled}
          >
            Limpiar
          </Button>
        )}
      </div>

      {error !== null && (
        <p className="field__error" id={`${id}-error`} role="alert">
          {error}
        </p>
      )}

      {result !== null && <EssaludLoginPreview data={result} expectedDocument={expectedDocument} />}
    </div>
  );
}
