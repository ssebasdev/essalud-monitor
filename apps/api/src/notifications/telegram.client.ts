import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AppConfig } from '../config/app-config';

export class TelegramApiError extends Error {
  readonly status: number | null;

  constructor(message: string, status: number | null = null) {
    super(message);
    this.name = 'TelegramApiError';
    this.status = status;
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

@Injectable()
export class TelegramClient {
  constructor(private readonly config: ConfigService<AppConfig, true>) {}

  getToken(): string {
    return this.config.get('telegramBotToken', { infer: true }).trim();
  }

  /**
   * Envía un mensaje de texto al chat indicado. Los errores son seguros:
   * nunca incluyen el token del bot ni la URL que lo contiene.
   */
  async sendMessage(
    chatId: string,
    text: string,
  ): Promise<{ messageId: number }> {
    const token = this.getToken();
    if (token === '') {
      throw new TelegramApiError('Telegram no está configurado.');
    }

    const baseUrl = this.config
      .get('telegramApiBaseUrl', { infer: true })
      .replace(/\/+$/, '');
    const timeoutMs = this.config.get('requestTimeoutMs', { infer: true });
    const url = `${baseUrl}/bot${token}/sendMessage`;

    let response: Response;
    try {
      response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: chatId,
          text,
          disable_web_page_preview: true,
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      const name =
        typeof error === 'object' && error !== null && 'name' in error
          ? String((error as { name?: unknown }).name)
          : '';
      if (name === 'TimeoutError' || name === 'AbortError') {
        throw new TelegramApiError(
          'Telegram no respondió a tiempo. Inténtalo nuevamente.',
        );
      }
      throw new TelegramApiError(
        'No se pudo conectar con Telegram. Verifica tu conexión e inténtalo nuevamente.',
      );
    }

    let rawText = '';
    try {
      rawText = await response.text();
    } catch {
      rawText = '';
    }

    let parsed: Record<string, unknown> | null = null;
    if (rawText.trim() !== '') {
      try {
        parsed = asRecord(JSON.parse(rawText) as unknown);
      } catch {
        parsed = null;
      }
    }

    const description =
      parsed && typeof parsed.description === 'string'
        ? this.sanitize(parsed.description, token).slice(0, 200)
        : null;

    if (response.status !== 200) {
      throw new TelegramApiError(
        description
          ? `Telegram rechazó el envío: ${description}`
          : `Telegram respondió con un error (HTTP ${response.status}).`,
        response.status,
      );
    }

    if (!parsed || parsed.ok !== true) {
      throw new TelegramApiError(
        description
          ? `Telegram rechazó el envío: ${description}`
          : 'Telegram rechazó el envío del mensaje.',
      );
    }

    const result = asRecord(parsed.result);
    const messageId =
      result && typeof result.message_id === 'number'
        ? result.message_id
        : result && typeof result.message_id === 'string'
          ? Number.parseInt(result.message_id, 10)
          : NaN;
    if (!Number.isSafeInteger(messageId)) {
      throw new TelegramApiError(
        'Telegram devolvió una respuesta no válida al enviar el mensaje.',
      );
    }

    return { messageId };
  }

  sanitize(message: string, token: string): string {
    const cleaned = message.replace(/\s+/g, ' ').trim();
    if (token === '') {
      return cleaned;
    }
    return cleaned.split(token).join('[oculto]');
  }
}
