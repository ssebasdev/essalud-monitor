import type { UserRole } from '@/types/api';
import type { TokenStatus } from '@/types/api';

import { Badge, type BadgeTone } from './Badge';

interface TokenStatusMeta {
  label: string;
  tone: BadgeTone;
  hint: string;
}

const TOKEN_STATUS: Record<TokenStatus, TokenStatusMeta> = {
  valid: { label: 'Vigente / Conectado', tone: 'success', hint: 'Token de EsSalud vigente' },
  expired: { label: 'Sesión vencida', tone: 'warning', hint: 'Renueva las credenciales de EsSalud' },
  error: { label: 'Error de conexión', tone: 'danger', hint: 'No se pudo conectar con EsSalud' },
  unlinked: { label: 'Sin vincular', tone: 'neutral', hint: 'Aún no hay credenciales de EsSalud' },
};

export function tokenStatusLabel(status: TokenStatus): string {
  return TOKEN_STATUS[status].label;
}

export function tokenStatusHint(status: TokenStatus): string {
  return TOKEN_STATUS[status].hint;
}

export function TokenStatusBadge({ status, className }: { status: TokenStatus; className?: string }) {
  const meta = TOKEN_STATUS[status];
  return (
    <Badge tone={meta.tone} className={className}>
      <span className="status-dot" data-tone={meta.tone} aria-hidden="true" />
      {meta.label}
    </Badge>
  );
}

export function RoleBadge({ role }: { role: UserRole }) {
  return role === 'admin' ? (
    <Badge tone="accent">Administrador</Badge>
  ) : (
    <Badge tone="info">Paciente</Badge>
  );
}
