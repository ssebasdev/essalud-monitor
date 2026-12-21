import { IconAlert, IconCalendar, IconSparkle } from '@/components/Icons';
import type { NotificationType } from '@/types/api';

export function NotificationTypeIcon({ type, size = 18 }: { type: NotificationType; size?: number }) {
  if (type === 'error') {
    return <IconAlert size={size} />;
  }
  if (type === 'system') {
    return <IconSparkle size={size} />;
  }
  return <IconCalendar size={size} />;
}
