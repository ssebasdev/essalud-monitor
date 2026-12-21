export type TelegramStatus =
  | 'pending'
  | 'sent'
  | 'failed'
  | 'not_configured';

export interface TelegramDeliveryView {
  status: TelegramStatus;
  chatId: string | null;
  attempts: number;
  error: string | null;
  telegramMessageId: number | null;
  lastAttemptAt: string | null;
  sentAt: string | null;
  updatedAt: string;
}

export interface NotificationView {
  id: string;
  type: 'appointment' | 'error' | 'system';
  title: string;
  body: string;
  data: Record<string, unknown> | null;
  readAt: string | null;
  createdAt: string;
  telegram: TelegramDeliveryView | null;
}

export interface NotificationsPage {
  items: NotificationView[];
  total: number;
  unreadCount: number;
  page: number;
  pageSize: number;
}

export interface TelegramTestResponse {
  ok: boolean;
  status: 'sent' | 'failed' | 'not_configured';
  error: string | null;
  chatId: string | null;
}
