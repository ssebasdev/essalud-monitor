import { describe, expect, it } from 'vitest';

import {
  NOTIFICATION_TYPE_META,
  notificationTypeLabel,
  notificationTypeTone,
  TELEGRAM_STATUS_META,
  telegramStatusDescription,
  telegramStatusLabel,
  telegramStatusShortLabel,
  telegramStatusTone,
} from '@/lib/notifications';

describe('utilidades de notificaciones', () => {
  it('mapea cada estado de Telegram a texto, tono y descripción legibles', () => {
    expect(telegramStatusLabel('sent')).toBe('Telegram enviado');
    expect(telegramStatusShortLabel('sent')).toBe('Enviado');
    expect(telegramStatusTone('sent')).toBe('success');
    expect(telegramStatusDescription('sent')).toMatch(/envió correctamente/i);

    expect(telegramStatusLabel('failed')).toBe('Telegram falló');
    expect(telegramStatusShortLabel('failed')).toBe('Falló');
    expect(telegramStatusTone('failed')).toBe('danger');
    expect(telegramStatusDescription('failed')).toMatch(/No se pudo enviar/i);

    expect(telegramStatusLabel('not_configured')).toBe('Telegram no configurado');
    expect(telegramStatusShortLabel('not_configured')).toBe('No configurado');
    expect(telegramStatusTone('not_configured')).toBe('warning');
    expect(telegramStatusDescription('not_configured')).toMatch(/Chat ID/i);

    expect(telegramStatusLabel('pending')).toBe('Enviando por Telegram…');
    expect(telegramStatusShortLabel('pending')).toBe('Pendiente');
    expect(telegramStatusTone('pending')).toBe('info');
    expect(telegramStatusDescription('pending')).toMatch(/en curso/i);

    expect(Object.keys(TELEGRAM_STATUS_META)).toEqual(
      expect.arrayContaining(['pending', 'sent', 'failed', 'not_configured']),
    );
  });

  it('expone etiquetas y tonos por tipo de notificación', () => {
    expect(notificationTypeLabel('appointment')).toBe('Cupos disponibles');
    expect(notificationTypeTone('appointment')).toBe('accent');
    expect(notificationTypeLabel('error')).toBe('Error');
    expect(notificationTypeTone('error')).toBe('danger');
    expect(notificationTypeLabel('system')).toBe('Sistema');
    expect(notificationTypeTone('system')).toBe('info');
    expect(Object.keys(NOTIFICATION_TYPE_META)).toHaveLength(3);
  });
});
