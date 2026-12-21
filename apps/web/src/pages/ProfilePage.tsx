import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent } from 'react';

import { useAuth } from '@/auth/AuthContext';
import { Alert } from '@/components/Alert';
import { Badge } from '@/components/Badge';
import { Button } from '@/components/Button';
import { Card } from '@/components/Card';
import { EssaludJsonInput } from '@/components/EssaludJsonInput';
import { Input } from '@/components/Field';
import {
  IconHospital,
  IconLock,
  IconRefresh,
  IconSend,
  IconTelegram,
} from '@/components/Icons';
import { PageHeader } from '@/components/PageHeader';
import { SpecialtyExplorer } from '@/components/SpecialtyExplorer';
import { TokenStatusBadge, tokenStatusHint } from '@/components/StatusBadge';
import { api, getErrorMessage } from '@/lib/api';
import { formatDateTime, formatRelative } from '@/lib/format';
import { useDocumentTitle } from '@/lib/useDocumentTitle';
import type { EssaludLoginInput, ProfileView, TelegramTestResponse } from '@/types/api';

const TELEGRAM_CHAT_ID_PATTERN = /^-?\d{1,20}$/;

function ProfileSkeleton() {
  return (
    <div className="skeleton-list" aria-hidden="true">
      <div className="skeleton-block">
        <div className="skeleton skeleton--title" />
        <div className="skeleton skeleton--line" />
        <div className="skeleton skeleton--line skeleton--short" />
      </div>
      <div className="skeleton-block">
        <div className="skeleton skeleton--title" />
        <div className="skeleton skeleton--line" />
      </div>
    </div>
  );
}

export function ProfilePage() {
  useDocumentTitle('Perfil EsSalud');
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const profileQuery = useQuery<ProfileView>({
    queryKey: ['profile'],
    queryFn: ({ signal }) => api.get<ProfileView>('/api/me/profile', signal),
    retry: false,
  });
  const profile = profileQuery.data;

  const [jsonText, setJsonText] = useState('');
  const [essaludLogin, setEssaludLogin] = useState<EssaludLoginInput | null>(null);
  const [credentialsError, setCredentialsError] = useState<string | null>(null);
  const [credentialsSuccess, setCredentialsSuccess] = useState<string | null>(null);
  const [savingCredentials, setSavingCredentials] = useState(false);
  const [credentialsFormKey, setCredentialsFormKey] = useState(0);

  const [chatId, setChatId] = useState('');
  const [chatIdError, setChatIdError] = useState<string | null>(null);
  const [telegramFeedback, setTelegramFeedback] = useState<TelegramTestResponse | null>(null);
  const [telegramMessage, setTelegramMessage] = useState<string | null>(null);
  const [telegramError, setTelegramError] = useState<string | null>(null);
  const [savingTelegram, setSavingTelegram] = useState(false);
  const [testingTelegram, setTestingTelegram] = useState(false);

  const profileChatId = profile?.telegramChatId ?? '';
  useEffect(() => {
    setChatId(profileChatId);
  }, [profileChatId]);

  const refreshAll = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['profile'] }),
      queryClient.invalidateQueries({ queryKey: ['specialties'] }),
      queryClient.invalidateQueries({ queryKey: ['watches'] }),
      queryClient.invalidateQueries({ queryKey: ['schedules'] }),
    ]);
  };

  const handleCredentialsSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setCredentialsError(null);
    setCredentialsSuccess(null);

    if (essaludLogin === null) {
      setCredentialsError('Valida el JSON de EsSalud antes de guardar.');
      return;
    }
    if (user !== null && essaludLogin.numeroDocumento !== user.dni) {
      setCredentialsError(
        `El JSON corresponde al documento ${essaludLogin.numeroDocumento}, que no coincide con tu DNI ${user.dni}.`,
      );
      return;
    }

    setSavingCredentials(true);
    try {
      const updated = await api.put<ProfileView>('/api/me/essalud', { essaludLogin });
      queryClient.setQueryData(['profile'], updated);
      setJsonText('');
      setEssaludLogin(null);
      setCredentialsFormKey((current) => current + 1);
      setCredentialsSuccess(
        'Credenciales actualizadas correctamente. Si cambiaste de centro de atención, tus monitoreos se reiniciaron.',
      );
      await refreshAll();
    } catch (error) {
      setCredentialsError(getErrorMessage(error));
    } finally {
      setSavingCredentials(false);
    }
  };

  const handleTelegramSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setTelegramError(null);
    setTelegramMessage(null);
    setTelegramFeedback(null);

    const trimmed = chatId.trim();
    if (trimmed.length > 0 && !TELEGRAM_CHAT_ID_PATTERN.test(trimmed)) {
      setChatIdError('El Chat ID debe ser un número (puede empezar con «-») de hasta 20 dígitos.');
      return;
    }
    setChatIdError(null);
    setSavingTelegram(true);
    try {
      const updated = await api.put<ProfileView>('/api/me/telegram', {
        chatId: trimmed.length > 0 ? trimmed : null,
      });
      queryClient.setQueryData(['profile'], updated);
      setTelegramMessage('Chat ID de Telegram guardado.');
    } catch (error) {
      setTelegramError(getErrorMessage(error));
    } finally {
      setSavingTelegram(false);
    }
  };

  const handleTelegramTest = async () => {
    setTelegramError(null);
    setTelegramMessage(null);
    setTelegramFeedback(null);
    setTestingTelegram(true);
    try {
      const result = await api.post<TelegramTestResponse>('/api/me/telegram/test');
      setTelegramFeedback(result);
    } catch (error) {
      setTelegramError(getErrorMessage(error));
    } finally {
      setTestingTelegram(false);
    }
  };

  return (
    <div className="page-stack">
      <PageHeader
        eyebrow="Paciente"
        title="Perfil EsSalud"
        description="Revisa el estado de tu vínculo, actualiza tus credenciales y configura las notificaciones por Telegram."
        actions={
          <Button
            variant="secondary"
            size="sm"
            icon={<IconRefresh size={16} />}
            onClick={() => void profileQuery.refetch()}
            loading={profileQuery.isFetching}
          >
            Actualizar
          </Button>
        }
      />

      {profileQuery.isPending && (
        <Card>
          <ProfileSkeleton />
        </Card>
      )}

      {profileQuery.isError && (
        <Alert tone="danger" title="No se pudo cargar tu perfil">
          <p>{getErrorMessage(profileQuery.error)}</p>
          <Button variant="secondary" size="sm" onClick={() => void profileQuery.refetch()}>
            Reintentar
          </Button>
        </Alert>
      )}

      {profile !== undefined && (
        <>
          <Card
            title="Estado del vínculo"
            subtitle="Datos obtenidos de tu última sesión de EsSalud."
            actions={<TokenStatusBadge status={profile.tokenStatus} />}
          >
            {!profile.linked && (
              <Alert tone="info" title="Todavía no has vinculado tu cuenta de EsSalud">
                Pega el JSON de inicio de sesión de EsSalud en el formulario de abajo para activar el monitoreo de citas.
              </Alert>
            )}

            {profile.linked && (
              <dl className="data-list">
                <div className="data-row">
                  <dt>Centro de atención</dt>
                  <dd>
                    <span className="data-row__main">
                      <IconHospital size={16} aria-hidden="true" />
                      {profile.desCentro ?? 'Centro sin nombre'}
                    </span>
                    {profile.codCentro !== null && <span className="data-row__meta">Código {profile.codCentro}</span>}
                  </dd>
                </div>
                <div className="data-row">
                  <dt>Paciente</dt>
                  <dd>{profile.nombreCompleto ?? 'No indicado'}</dd>
                </div>
                <div className="data-row">
                  <dt>Documento</dt>
                  <dd>
                    {profile.tipoDocumento ?? '—'} / {profile.numeroDocumento ?? '—'}
                  </dd>
                </div>
                <div className="data-row">
                  <dt>Estado del token</dt>
                  <dd>
                    <TokenStatusBadge status={profile.tokenStatus} />
                    <span className="data-row__meta">{tokenStatusHint(profile.tokenStatus)}</span>
                  </dd>
                </div>
                <div className="data-row">
                  <dt>Vencimiento del token</dt>
                  <dd>
                    {formatDateTime(profile.tokenExpiresAt)}
                    {profile.tokenExpiresAt !== null && (
                      <span className="data-row__meta">{formatRelative(profile.tokenExpiresAt)}</span>
                    )}
                  </dd>
                </div>
                <div className="data-row">
                  <dt>Última actualización de credenciales</dt>
                  <dd>{formatDateTime(profile.tokenUpdatedAt)}</dd>
                </div>
                <div className="data-row">
                  <dt>Última sincronización de especialidades</dt>
                  <dd>
                    {profile.specialtiesFetchedAt !== null ? (
                      <>
                        {formatDateTime(profile.specialtiesFetchedAt)}
                        <span className="data-row__meta">
                          {profile.specialtiesCached ? 'Caché disponible' : 'Sin caché'}
                        </span>
                      </>
                    ) : (
                      'Sin sincronizar'
                    )}
                  </dd>
                </div>
              </dl>
            )}

            {profile.tokenStatus === 'expired' && (
              <Alert tone="warning" title="Tu sesión de EsSalud venció">
                Pega un JSON de inicio de sesión nuevo para renovar el token. Los monitoreos se reanudarán
                automáticamente.
              </Alert>
            )}

            {profile.tokenError !== null && (
              <Alert tone="danger" title="Error del token de EsSalud">
                <p>{profile.tokenError}</p>
              </Alert>
            )}

            {profile.specialtiesError !== null && (
              <Alert tone="warning" title="Error al sincronizar especialidades">
                <p>{profile.specialtiesError}</p>
              </Alert>
            )}
          </Card>

          <div className="profile-grid">
            <Card
              title="Actualizar credenciales de EsSalud"
              subtitle="Pega un JSON de login nuevo para renovar el token o cambiar de centro de atención."
            >
              <Alert tone="warning" title="Importante al cambiar de centro">
                Si cambias de centro de atención, se eliminarán tus monitoreos y se limpiará la caché de
                especialidades.
              </Alert>

              {credentialsError !== null && (
                <Alert tone="danger" title="No se pudieron guardar las credenciales" onDismiss={() => setCredentialsError(null)}>
                  {credentialsError}
                </Alert>
              )}
              {credentialsSuccess !== null && (
                <Alert tone="success" title="Credenciales actualizadas" onDismiss={() => setCredentialsSuccess(null)}>
                  {credentialsSuccess}
                </Alert>
              )}

              <form className="form-stack" onSubmit={(event) => void handleCredentialsSubmit(event)} noValidate>
                <EssaludJsonInput
                  key={credentialsFormKey}
                  id="profile-essalud-json"
                  value={jsonText}
                  onChange={setJsonText}
                  onNormalizedChange={setEssaludLogin}
                  expectedDocument={user?.dni}
                />
                <div className="form-actions">
                  <Button type="submit" loading={savingCredentials} icon={<IconLock size={17} />}>
                    Guardar credenciales
                  </Button>
                </div>
              </form>
            </Card>

            <Card
              title={
                <span className="card-title-with-icon">
                  <IconTelegram size={20} aria-hidden="true" /> Telegram
                </span>
              }
              subtitle="Recibe los avisos de disponibilidad también en tu chat."
            >
              <form className="form-stack" onSubmit={(event) => void handleTelegramSubmit(event)} noValidate>
                <Input
                  label="Chat ID de Telegram"
                  id="profile-telegram-chat"
                  value={chatId}
                  onChange={(event) => {
                    setChatId(event.target.value);
                    setChatIdError(null);
                    setTelegramMessage(null);
                    setTelegramFeedback(null);
                  }}
                  placeholder="Ej.: 987654321"
                  autoComplete="off"
                  error={chatIdError}
                  hint={
                    profile.telegramGlobalFallback
                      ? 'Si dejas el campo vacío se usará el Chat ID global configurado en el servidor.'
                      : 'Si dejas el campo vacío no se enviarán avisos por Telegram (no hay Chat ID global configurado).'
                  }
                />

                {profile.telegramChatId === null && (
                  <p className="muted-text">
                    <Badge tone="neutral">Sin Chat ID propio</Badge>{' '}
                    {profile.telegramGlobalFallback ? 'Se usará el Chat ID global.' : 'Telegram no está configurado.'}
                  </p>
                )}

                {telegramMessage !== null && (
                  <Alert tone="success" onDismiss={() => setTelegramMessage(null)}>
                    {telegramMessage}
                  </Alert>
                )}
                {telegramError !== null && (
                  <Alert tone="danger" title="No se pudo guardar el Chat ID" onDismiss={() => setTelegramError(null)}>
                    {telegramError}
                  </Alert>
                )}
                {telegramFeedback !== null && (
                  <Alert
                    tone={
                      telegramFeedback.status === 'sent'
                        ? 'success'
                        : telegramFeedback.status === 'not_configured'
                          ? 'warning'
                          : 'danger'
                    }
                    title={
                      telegramFeedback.status === 'sent'
                        ? 'Mensaje de prueba enviado'
                        : telegramFeedback.status === 'not_configured'
                          ? 'Telegram no está configurado'
                          : 'No se pudo enviar el mensaje de prueba'
                    }
                    onDismiss={() => setTelegramFeedback(null)}
                  >
                    {telegramFeedback.status === 'sent'
                      ? `Revisa tu chat de Telegram${telegramFeedback.chatId !== null ? ` (${telegramFeedback.chatId})` : ''}.`
                      : (telegramFeedback.error ?? 'Revisa la configuración de Telegram en el servidor.')}
                  </Alert>
                )}

                <div className="form-actions">
                  <Button type="submit" variant="secondary" loading={savingTelegram}>
                    Guardar
                  </Button>
                  <Button
                    variant="ghost"
                    icon={<IconSend size={16} />}
                    loading={testingTelegram}
                    onClick={() => void handleTelegramTest()}
                  >
                    Probar Telegram
                  </Button>
                </div>
              </form>
            </Card>
          </div>

          <SpecialtyExplorer linked={profile.linked} />
        </>
      )}
    </div>
  );
}
