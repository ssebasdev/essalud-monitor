# EsSalud Monitor

Aplicación local multiusuario para **monitorear disponibilidad de citas de EsSalud** y avisar por la propia app (campana y página de notificaciones, con SSE en tiempo real) y por **Telegram**. Solo consulta la programación de EsSalud: **no reserva citas** ni modifica nada en el sistema externo.

## Características

- **Multiusuario** con registro e inicio de sesión por DNI (8 dígitos) y contraseña. Roles `user` (paciente) y `admin` (gestión de cuentas).
- **Perfil EsSalud por usuario**: se pega el JSON de login de EsSalud (DTO reducido o JSON completo). El backend extrae solo la lista blanca, valida y **cifra los tokens**; nunca los devuelve en respuestas, logs ni eventos SSE.
- **Explorador de especialidades**: servicios, actividades/subactividades y turnos fijos (`0` Cualquier turno, `1` Mañana, `2` Tarde, `3` Noche), con caché por usuario/centro.
- **Monitoreos** por servicio + actividad + turno, con activar/desactivar, eliminar, comprobación manual ("Comprobar ahora") y **scheduler periódico** en proceso.
- **Detección de disponibilidad** con firma SHA-256: solo notifica cuando aparece disponibilidad nueva; si desaparece y vuelve a aparecer, vuelve a notificar.
- **Historial de horarios** (`/api/me/schedules`) e **historial de notificaciones** con estados de entrega de Telegram.
- **SSE** (`/api/events`) por usuario autenticado para actualizar la UI en tiempo real.
- **Telegram**: bot global configurable y chat por usuario (o chat global de respaldo), mensaje de prueba, reintento de entregas fallidas y estados `pending` / `sent` / `failed` / `not_configured`.
- **Panel de administración** (`/admin/usuarios`): lista resumen de cuentas y restablece contraseñas (definiendo una nueva o generando una temporal que se muestra una sola vez). El administrador **no** ve ni edita monitoreos, horarios, notificaciones, perfiles EsSalud ni tokens de pacientes.
- **Producción en un solo proceso**: NestJS sirve la API `/api/**` y el frontend compilado de `apps/web/dist` (incluido fallback del SPA).
- **Mantenimiento automático diario**: limpia sesiones vencidas/revocadas y, opcionalmente, historial antiguo según `RETENTION_DAYS`.

## Estructura del proyecto

```text
.
├── apps/
│   ├── api/                       # Backend NestJS 11 + TypeORM + SQLite (better-sqlite3)
│   │   ├── src/
│   │   │   ├── admin/             # Seed del admin inicial y panel de usuarios/contraseñas
│   │   │   ├── auth/              # Registro, login, logout, /me y DTOs
│   │   │   ├── common/            # Guards de sesión/roles, decoradores y filtro de errores
│   │   │   ├── config/            # Validación y normalización de variables de entorno
│   │   │   ├── database/          # Módulo TypeORM y migración SQL inicial
│   │   │   ├── entities/          # User, Session, EssaludProfile, Watch, AvailabilityRecord,
│   │   │   │                      # Notification, TelegramDelivery
│   │   │   ├── essalud/           # Cliente HTTP EsSalud, renovación de tokens, login y normalizadores
│   │   │   ├── events/            # SSE /api/events y publicación de eventos por usuario
│   │   │   ├── health/            # GET /api/health
│   │   │   ├── maintenance/       # Limpieza y retención programada (sesiones e historial)
│   │   │   ├── me/                # Perfil EsSalud, credenciales y especialidades
│   │   │   ├── monitoring/        # Monitoreos, comprobaciones, bloqueo global, scheduler e historial
│   │   │   ├── notifications/     # Notificaciones en app y cliente/entrega Telegram
│   │   │   ├── security/          # Argon2id y AES-256-GCM
│   │   │   └── sessions/          # Sesiones y cookie httpOnly
│   │   └── test/                  # Pruebas e2e y unitarias (Jest + Supertest + SQLite temporal)
│   └── web/                       # Frontend React 19 + Vite + React Router + React Query
│       └── src/
│           ├── auth/              # Contexto de autenticación
│           ├── components/        # UI reutilizable, campana, modales, explorador de especialidades
│           ├── events/            # Contexto SSE
│           ├── layouts/           # AdminLayout y UserLayout
│           ├── lib/               # Cliente API, formateo y normalizadores
│           └── pages/             # Login, Register, Monitoring, Profile, Notifications, AdminUsers, NotFound
├── .env.example                   # Plantilla comentada de variables de entorno
├── .nvmrc                         # Node 24
├── package.json                   # Scripts raíz con pnpm recursivo
└── pnpm-workspace.yaml            # Workspace apps/* y allowBuilds para dependencias nativas
```

Rutas del frontend (`apps/web/src/App.tsx`):

| Ruta | Descripción |
| --- | --- |
| `/` | Redirige según sesión/rol (`/login`, `/app/monitoreo` o `/admin/usuarios`). |
| `/login`, `/register` | Acceso y registro (público; redirige si ya hay sesión). |
| `/app/monitoreo` | Panel de monitoreos, comprobación manual e historial de horarios (rol `user`). |
| `/app/perfil` | Perfil EsSalud, credenciales, especialidades y configuración de Telegram (rol `user`). |
| `/app/notificaciones` | Lista de notificaciones, marcar leídas y reintentos de Telegram (rol `user`). |
| `/admin/usuarios` | Lista de cuentas y restablecimiento de contraseñas (rol `admin`). |
| `*` | Página 404 del SPA. |

## Requisitos

- Node.js 24 (ver `.nvmrc`)
- pnpm 12 (`packageManager` fijado en `package.json`)

## Instalación y ejecución local

```bash
pnpm install
cp .env.example .env
# Edita .env (como mínimo revisa DATABASE_PATH, ADMIN_DNI/ADMIN_PASSWORD y, si usas Telegram,
# TELEGRAM_BOT_TOKEN).
pnpm build
pnpm start
```

Con `pnpm build` y `pnpm start`, la API NestJS sirve **en un único puerto** (`PORT`, por defecto `3001`) tanto `/api/**` como el frontend compilado desde `WEB_DIST_PATH` (por defecto `apps/web/dist`). Abre `http://127.0.0.1:3001`.

Si `WEB_DIST_PATH` no contiene `index.html`, la API arranca igualmente y solo expone `/api/**` (útil si sirves el frontend con otro servidor).

Desarrollo con recarga:

```bash
pnpm dev
```

Levanta la API en `http://127.0.0.1:3001` y Vite en `http://127.0.0.1:5173` con proxy de `/api` hacia la API (configurado en `apps/web/vite.config.ts`). Usa `http://127.0.0.1:5173` en desarrollo.

Scripts raíz:

| Script | Efecto |
| --- | --- |
| `pnpm dev` | Ejecuta `dev` en todos los paquetes en paralelo (API + Vite). |
| `pnpm build` | Compila API (`tsc`) y frontend (`tsc --noEmit && vite build`). |
| `pnpm start` | Ejecuta `node dist/main.js` de la API (sirve API + frontend compilado). |
| `pnpm typecheck` | Chequeo de tipos en API y web. |
| `pnpm test` | Pruebas de API (Jest) y web (Vitest). |

## Administrador inicial

No hay credenciales por defecto. Si defines `ADMIN_DNI` (8 dígitos) y `ADMIN_PASSWORD` (8 o más caracteres) al arrancar y no existe un usuario con ese DNI, se crea un usuario `role = 'admin'` con contraseña Argon2id. Si el usuario ya existe no se modifica su contraseña. Si faltan o son inválidos, solo se registra una advertencia.

El administrador inicia sesión en `/login` y accede a `/admin/usuarios`, donde puede buscar cuentas y restablecer contraseñas. Al restablecer se revocan todas las sesiones activas del usuario; la contraseña temporal generada se muestra una única vez.

## Flujo de uso

1. **Registro** en `/register`: DNI de 8 dígitos, contraseña (8–128 caracteres) y credenciales de EsSalud.
2. **Credenciales EsSalud**: en el registro o en `/app/perfil` se pega el JSON de login de EsSalud. Se acepta el DTO reducido (`codCentro`, `tipoDocumento`, `numeroDocumento`, `accessToken`, `refreshToken`, `expiresIn`, opcionalmente `desCentro` y `nombreCompleto`) o el JSON completo de login. El `numeroDocumento` debe coincidir con el DNI del usuario. El backend extrae solo la lista blanca, cifra `accessToken` y `refreshToken` con AES-256-GCM y nunca devuelve los tokens. Si en `PUT /api/me/essalud` cambia `codCentro`, se eliminan los monitoreos del usuario y la caché de especialidades.
3. **Explorar especialidades**: en `/app/perfil` (o vía API) se consultan servicios, actividades/subactividades y turnos disponibles para el centro del perfil. La respuesta se cachea; se puede refrescar con `refresh=true`.
4. **Crear monitoreo**: elige servicio, actividad/subactividad y turno (`0` Cualquier turno, `1` Mañana, `2` Tarde, `3` Noche). No se permiten duplicados para el mismo servicio/actividad/turno del usuario.
5. **Comprobar ahora**: ejecuta una comprobación inmediata de todos los monitoreos habilitados (o de uno con `watchId`). Si ya hay una comprobación en curso responde `409`.
6. **Gestionar monitoreos**: activar/desactivar (un monitoreo deshabilitado no se comprueba), eliminar (204) y revisar el historial de disponibilidad detectada.
7. **Notificaciones**: la campana muestra no leídas; `/app/notificaciones` permite marcar una o todas como leídas, ver el estado de Telegram y reintentar entregas fallidas o no configuradas.
8. **Telegram**: configura tu Chat ID en `/app/perfil` (prioritario sobre `TELEGRAM_CHAT_ID` global), guarda y usa el botón de prueba. El estado de cada entrega es `pending` (pendiente), `sent` (enviado), `failed` (falló) o `not_configured` (sin token o sin chat efectivo).

## Telegram

1. Crea un bot con **BotFather** en Telegram y copia el token.
2. Define `TELEGRAM_BOT_TOKEN` en `.env`.
3. Configura el chat destino: cada usuario puede guardar su `chatId` numérico (hasta 20 dígitos, puede iniciar con `-`) en **Perfil → Telegram**; si no lo define, se usa el `TELEGRAM_CHAT_ID` global como respaldo.
4. Pulsa **Enviar mensaje de prueba** (`POST /api/me/telegram/test`) para verificar la conexión. El envío de prueba no crea notificaciones.

Comportamiento:

- Cada notificación de nueva disponibilidad (`type = 'appointment'`) crea una entrega en `telegram_deliveries` y se intenta enviar a `POST {TELEGRAM_API_BASE_URL}/bot{TOKEN}/sendMessage` con `{ chat_id, text, disable_web_page_preview: true }`.
- Si falta token o chat efectivo, la entrega queda `not_configured` sin llamadas de red; la notificación en la app se conserva siempre.
- Si Telegram falla o expira el timeout (`REQUEST_TIMEOUT_MS`), la entrega queda `failed` con un mensaje legible que nunca incluye el token ni la URL con token; la comprobación no falla y la notificación permanece en la app.
- `POST /api/me/notifications/:id/telegram/retry` reintenta una entrega `failed` o `not_configured`; si ya está `sent` responde `409`.
- El texto del mensaje incluye título y cuerpo de la notificación (paciente/DNI, especialidad, turno, fechas, horas, cupos, profesional y consultorio) y se limita a 4000 caracteres.
- Los tokens de Telegram y EsSalud nunca se exponen en respuestas API, eventos SSE ni logs.

## Monitoreo y scheduler

- `SCHEDULER_ENABLED=true` activa el ciclo periódico en proceso cada `CHECK_INTERVAL_MINUTES` minutos (por defecto 5). El scheduler no ejecuta trabajo inmediato al arrancar; la primera ejecución ocurre tras el intervalo. El usuario puede usar "Comprobar ahora" cuando quiera.
- Cada ciclo adquiere un **bloqueo global de comprobación** (compartido con `POST /api/me/check`); si está ocupado se omite el ciclo y otra comprobación concurrente recibe `409`.
- Recorre los monitoreos habilitados de todos los usuarios en secuencia, agrupados por usuario, respetando `REQUEST_SPACING_MS` entre llamadas a EsSalud (`0` en pruebas). Un error en un monitoreo no detiene al resto.
- **Deduplicación**: al consultar `programacionDisponible` con cupos positivos (`totalCupos > 0`) se calcula una firma SHA-256 determinista de los slots normalizados. Si coincide con la disponibilidad previa del monitoreo, no se crea registro ni notificación. Si es nueva, se inserta en `availability_records` y se notifica.
- **Reaparición**: si una comprobación no encuentra cupos (`totalCupos = 0`), se limpia la firma/disponibilidad guardada sin notificar; cuando la misma disponibilidad vuelve a aparecer, se considera nueva y se notifica de nuevo.
- **Tokens EsSalud**: el cliente renueva con `/retoken` cuando el token vence en ≤ 60 segundos o cuando la API responde `401` (un solo reintento). Si la renovación o el reintento fallan, se actualiza el estado del perfil (`expired`/`error`) y el error se reporta de forma segura. Los fallos de EsSalud hacia el cliente se devuelven como `502` con mensaje legible; la falta de vínculo o `codCentro` es `409`.
- **API externa configurable**: `ESSALUD_BASE_URL` (por defecto `https://api.miconsulta.essalud.gob.pe/api`), con cabeceras opcionales `ESSALUD_APP_PLATFORM`, `ESSALUD_DEVICE_ID`, `ESSALUD_ORIGIN` y `ESSALUD_REFERER`.

## Variables de entorno

Todas se leen del entorno o del archivo `.env` en la raíz del monorepo (ver `.env.example` con comentarios). Las rutas relativas de `DATABASE_PATH` y `WEB_DIST_PATH` se resuelven desde la raíz del monorepo. No se requieren valores secretos reales en el repositorio.

| Variable | Default | Descripción |
| --- | --- | --- |
| `PORT` | `3001` | Puerto HTTP (1–65535). |
| `HOST` | `127.0.0.1` | Interfaz de escucha. |
| `COOKIE_SECURE` | `false` | Marca la cookie de sesión `Secure`; usar `true` detrás de HTTPS. |
| `WEB_DIST_PATH` | `apps/web/dist` | Ruta del frontend compilado que sirve la API; si no existe `index.html`, no se registran estáticos. |
| `DATABASE_PATH` | `data/essalud.db` | Archivo SQLite; el directorio se crea al arrancar. |
| `RETENTION_DAYS` | `90` | Días de historial a conservar (`0`–`3650`). `0` conserva notificaciones y disponibilidad para siempre (solo limpia sesiones vencidas/revocadas). |
| `CHECK_INTERVAL_MINUTES` | `5` | Intervalo del scheduler en minutos (≥ 1). |
| `REQUEST_SPACING_MS` | `250` | Pausa entre llamadas a EsSalud en un ciclo (≥ 0). |
| `REQUEST_TIMEOUT_MS` | `20000` | Timeout de llamadas HTTP a EsSalud y Telegram (≥ 1 ms). |
| `SCHEDULER_ENABLED` | `true` | Activa el ciclo periódico de comprobaciones. |
| `ESSALUD_BASE_URL` | `https://api.miconsulta.essalud.gob.pe/api` | URL base de la API de EsSalud (http/https). |
| `ESSALUD_APP_PLATFORM` | `web` | Cabecera `x-app-platform` hacia EsSalud. |
| `ESSALUD_DEVICE_ID` | `essalud-monitor-local` | Cabecera `x-device-id` hacia EsSalud. |
| `ESSALUD_ORIGIN` | vacío | Si está definido, envía cabecera `Origin`. |
| `ESSALUD_REFERER` | vacío | Si está definido, envía cabecera `Referer`. |
| `TELEGRAM_BOT_TOKEN` | vacío | Token del bot de Telegram; vacío ⇒ entregas `not_configured`. |
| `TELEGRAM_CHAT_ID` | vacío | Chat global de respaldo para usuarios sin chat propio. |
| `TELEGRAM_API_BASE_URL` | `https://api.telegram.org` | URL base de Telegram (configurable para pruebas locales). |
| `SESSION_TTL_HOURS` | `168` | Duración de la sesión en horas (≥ 1). |
| `TOKEN_ENCRYPTION_KEY` | vacío | Clave AES-256 en hexadecimal (64 caracteres) o base64. Si queda vacía se genera una clave local de 32 bytes junto a la base de datos (por defecto `data/.token-key`) con permisos `0600`. |
| `ADMIN_DNI` | vacío | DNI (8 dígitos) del administrador inicial opcional. |
| `ADMIN_PASSWORD` | vacío | Contraseña del administrador inicial opcional. |

Notas de seguridad: no uses `TOKEN_ENCRYPTION_KEY` de ejemplo ni publiques `.env`, `data/essalud.db` ni `data/.token-key`. Los valores de `validateEnv` inválidos (puertos, booleanos, URLs o `RETENTION_DAYS` fuera de rango) impiden el arranque con un mensaje legible.

## Endpoints

Prefijo global `/api`. Formato de error uniforme: `{ "statusCode": number, "message": string }`. Fechas en ISO 8601 UTC. Cookie de sesión `essalud_session` (`httpOnly`, `SameSite=Lax`, `Secure` según `COOKIE_SECURE`).

### Público y autenticación

| Método | Ruta | Rol | Descripción |
| --- | --- | --- | --- |
| GET | `/api/health` | público | `{ "ok": true }`. |
| POST | `/api/auth/register` | público | Body `{ dni, password, essaludLogin }` → `201 PublicUser` y cookie de sesión. |
| POST | `/api/auth/login` | público | Body `{ dni, password }` → `200 PublicUser` y cookie de sesión. |
| POST | `/api/auth/logout` | sesión | Revoca la sesión actual y limpia la cookie → `204`. |
| GET | `/api/auth/me` | sesión | `200 PublicUser`. |

`PublicUser = { id, dni, role, lastLoginAt, passwordChangedAt, createdAt, updatedAt }`.

### Administración (solo `admin`)

| Método | Ruta | Descripción |
| --- | --- | --- |
| GET | `/api/admin/users?search=&page=1&pageSize=20` | Lista paginada de resumen de cuentas (`search` por DNI o nombre; `pageSize` 1–100). Devuelve `{ items, total, page, pageSize }` con estado de vínculo, conteos de monitoreos y si tiene Telegram configurado. |
| POST | `/api/admin/users/:id/reset-password` | Body `{ newPassword }` (8–128) o `{ generateTemporary: true }`. Actualiza la contraseña, revoca todas las sesiones del usuario y devuelve `{ userId, passwordChangedAt, temporaryPassword? }`. |

No existen endpoints de administración para modificar/eliminar usuarios ni para acceder a monitoreos, horarios, notificaciones o perfiles EsSalud.

### Paciente (solo `user`)

| Método | Ruta | Descripción |
| --- | --- | --- |
| GET | `/api/me/profile` | `ProfileView` con estado del vínculo, metadatos de tokens (nunca tokens), caché y chat de Telegram. |
| PUT | `/api/me/essalud` | Body `{ essaludLogin }`; valida y cifra tokens. Si cambia `codCentro`, elimina monitoreos y caché de especialidades. |
| GET | `/api/me/specialties?refresh=true` | Catálogo normalizado de especialidades/turnos; usa caché salvo `refresh=true`. |
| GET | `/api/me/watches` | `{ items: WatchView[] }`. |
| POST | `/api/me/watches` | Body `{ codServicioHosp, codActSubAct, codTurnoDeseado }` (`0`–`3`) → `201 WatchView`. Duplicado `409`. |
| PATCH | `/api/me/watches/:id` | Body `{ enabled: boolean }` → `200 WatchView`. |
| DELETE | `/api/me/watches/:id` | Elimina el monitoreo y su historial de disponibilidad → `204`. |
| POST | `/api/me/check` | Body opcional `{ watchId? }` → `{ checked, results: CheckResult[] }`. `409` si ya hay comprobación en curso. |
| GET | `/api/me/schedules?page=1&pageSize=20&watchId=` | Historial paginado de disponibilidades detectadas. |
| PUT | `/api/me/telegram` | Body `{ chatId: string \| null }` (número de hasta 20 dígitos con `-` opcional, o vacío/null para limpiar) → `ProfileView`. |
| POST | `/api/me/telegram/test` | Envía un mensaje de prueba → `{ ok, status, error, chatId }`; no crea notificación. |
| GET | `/api/me/notifications?page=1&pageSize=20&unreadOnly=true` | Notificaciones paginadas con `{ items, total, unreadCount, page, pageSize }`. |
| GET | `/api/me/notifications/unread-count` | `{ unreadCount }`. |
| POST | `/api/me/notifications/:id/read` | Marca leída (idempotente) → `NotificationView`. |
| POST | `/api/me/notifications/read-all` | `{ updated, unreadCount: 0 }`. |
| POST | `/api/me/notifications/:id/telegram/retry` | Reintenta la entrega; `409` si ya fue enviada. |
| GET | `/api/events` | Stream SSE `text/event-stream` del usuario autenticado (eventos `availability`, `watch`, `notification`, `telegram`, `profile`, `heartbeat`). |

## Seguridad

- **Contraseñas**: hash Argon2id (`memoryCost: 65536`, `timeCost: 3`, `parallelism: 1`).
- **Tokens EsSalud**: cifrado **AES-256-GCM** con IV y auth tag aleatorios; la clave se toma de `TOKEN_ENCRYPTION_KEY` o de un archivo local `0600` junto a la base de datos.
- **Sesiones**: token aleatorio de 32 bytes en cookie `httpOnly`, `SameSite=Lax`, `path=/` (y `Secure` con `COOKIE_SECURE=true`); en la base solo se guarda `sha256(token)`. El logout revoca la sesión y el admin puede revocar todas las de un usuario al resetear la contraseña.
- **Validación**: `ValidationPipe` global con `whitelist: true` y `forbidNonWhitelisted: true`; rechaza campos desconocidos con `400`. Respuestas de error normalizadas por `AllExceptionsFilter`.
- **Cabeceras**: `helmet` (CSP con `script-src 'self'`, `X-Content-Type-Options`, `X-Frame-Options`/`frame-ancestors`, `Referrer-Policy`, etc.), sin `X-Powered-By`. La CSP permite el favicon `data:` del index de Vite sin habilitar `unsafe-eval`; `upgrade-insecure-requests` se omite en HTTP local (`COOKIE_SECURE=false`).
- **Caché**: todas las respuestas `/api/**` llevan `Cache-Control: no-store` (salvo SSE, que fija `no-cache, no-transform` y `X-Accel-Buffering: no`). Los assets de `/assets/**` se sirven inmutables y el resto de estáticos y el fallback SPA con `no-cache`.
- **Límite de cuerpo**: JSON limitado a `256kb` (`413` controlado si se excede).
- **Aislamiento de datos**: cada usuario solo accede a sus monitoreos, horarios, notificaciones y perfil; los recursos ajenos responden `404`. El administrador no accede a datos de monitoreo ni a tokens.
- **Secretos**: los tokens de EsSalud y de Telegram nunca aparecen en respuestas, logs propios, notificaciones persistidas ni eventos SSE. Los errores hacia el cliente son mensajes seguros en español.

## Base de datos y retención

- SQLite mediante `better-sqlite3`, con `journal_mode = WAL`, `foreign_keys = ON` y `busy_timeout = 5000`.
- TypeORM usa `synchronize: false` y `migrationsRun: true`: la migración inicial crea `users`, `sessions`, `essalud_profiles`, `watches`, `availability_records`, `notifications` y `telegram_deliveries` con CHECK, claves foráneas, índices y triggers de `updated_at`.
- **Backup**: detén la aplicación para que SQLite consolide el WAL y copia el archivo de `DATABASE_PATH`. Si no defines `TOKEN_ENCRYPTION_KEY`, copia también `.token-key` junto a la base de datos; sin esa clave los tokens cifrados no se pueden descifrar. Restaura ambos archivos con la app detenida.
- **Limpieza y retención** (`MaintenanceService`, cada 24 h y al arrancar):
  - Siempre elimina sesiones con `expires_at <= ahora` o `revoked_at IS NOT NULL`.
  - Si `RETENTION_DAYS > 0`, elimina primero notificaciones con `created_at` anterior al umbral (sus `telegram_deliveries` se borran en cascada) y luego `availability_records` con `detected_at` anterior al umbral.
  - Con `RETENTION_DAYS=0` no se borra historial; solo se limpian sesiones vencidas/revocadas.
  - Nunca borra usuarios, perfiles, monitoreos ni claves de cifrado.

## Producción local y reverse proxy

- Compila con `pnpm build` y arranca con `pnpm start` (o `node apps/api/dist/main.js`). Un único proceso sirve `/api/**` y el SPA compilado desde `WEB_DIST_PATH`.
- El servidor de estáticos sirve `/assets/**` con caché inmutable y aplica fallback SPA solo a `GET`/`HEAD` sin extensión fuera de `/api` y `/assets`; los assets inexistentes y `/api/**` desconocidos devuelven `404` JSON.
- Para HTTPS tras un proxy inverso, activa `COOKIE_SECURE=true` y configura el proxy para reenviar `Host`/`X-Forwarded-*` según corresponda.
- **SSE**: el proxy debe desactivar el buffering (`proxy_buffering off;` en Nginx) para `/api/events`; la API ya envía `Cache-Control: no-cache, no-transform` y `X-Accel-Buffering: no`.
- El scheduler y el bloqueo de comprobaciones viven en el proceso: ejecuta **una sola instancia** por archivo de base de datos (no hay Redis ni coordinación multi-instancia). El mantenimiento también está pensado para una instancia.

## Pruebas

```bash
pnpm typecheck
pnpm test
pnpm build
```

- Backend: Jest + Supertest con SQLite temporal por suite (no toca `data/essalud.db`), mocks HTTP locales de EsSalud y Telegram, y `SCHEDULER_ENABLED=false` en pruebas. No se necesita red externa. Incluye suites e2e de autenticación, administración, perfil/especialidades, monitoreo, notificaciones/Telegram, SSE, mantenimiento/retención, servido de producción y flujo integral.
- Frontend: Vitest + Testing Library (jsdom).

## Limitaciones conocidas

- Solo monitorea y notifica disponibilidad; **no reserva citas** ni automatiza la confirmación en EsSalud.
- El scheduler y la limpieza corren en el proceso: no hay soporte multi-instancia ni cola distribuida.
- SQLite local es adecuado para uso personal/local; no está pensado para alta concurrencia.
- Los eventos SSE son por proceso (no se comparten entre instancias).
- Los tokens de EsSalud dependen de su vigencia y de la disponibilidad/cambios de la API externa de EsSalud.
- No hay credenciales por defecto: sin `ADMIN_DNI`/`ADMIN_PASSWORD` no se crea administrador automáticamente.
