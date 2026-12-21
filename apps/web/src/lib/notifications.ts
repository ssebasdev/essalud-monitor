import type { BadgeTone } from '@/components/Badge';
import type { NotificationType, TelegramStatus } from '@/types/api';

export interface TelegramStatusMeta {
  /** Etiqueta completa y descriptiva para la tarjeta de notificación. */
  label: string;
  /** Etiqueta compacta para el panel desplegable. */
  shortLabel: string;
  tone: BadgeTone;
  description: string;
}

export const TELEGRAM_STATUS_META: Record<TelegramStatus, TelegramStatusMeta> = {
  sent: {
    label: 'Telegram enviado',
    shortLabel: 'Enviado',
    tone: 'success',
    description: 'El aviso se envió correctamente a tu chat de Telegram.',
  },
  failed: {
    label: 'Telegram falló',
    shortLabel: 'Falló',
    tone: 'danger',
    description: 'No se pudo enviar el aviso por Telegram.',
  },
  not_configured: {
    label: 'Telegram no configurado',
    shortLabel: 'No configurado',
    tone: 'warning',
    description: 'Configura tu Chat ID en el perfil para recibir avisos por Telegram.',
  },
  pending: {
    label: 'Enviando por Telegram…',
    shortLabel: 'Pendiente',
    tone: 'info',
    description: 'El envío del aviso por Telegram está en curso.',
  },
};

export function telegramStatusLabel(status: TelegramStatus): string {
  return TELEGRAM_STATUS_META[status].label;
}

export function telegramStatusShortLabel(status: TelegramStatus): string {
  return TELEGRAM_STATUS_META[status].shortLabel;
}

export function telegramStatusTone(status: TelegramStatus): BadgeTone {
  return TELEGRAM_STATUS_META[status].tone;
}

export function telegramStatusDescription(status: TelegramStatus): string {
  return TELEGRAM_STATUS_META[status].description;
}

export interface NotificationTypeMeta {
  label: string;
  tone: BadgeTone;
}

export const NOTIFICATION_TYPE_META: Record<NotificationType, NotificationTypeMeta> = {
  appointment: { label: 'Cupos disponibles', tone: 'accent' },
  error: { label: 'Error', tone: 'danger' },
  system: { label: 'Sistema', tone: 'info' },
};

export function notificationTypeLabel(type: NotificationType): string {
  return NOTIFICATION_TYPE_META[type].label;
}

export function notificationTypeTone(type: NotificationType): BadgeTone {
  return NOTIFICATION_TYPE_META[type].tone;
}
