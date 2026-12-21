import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, In, IsNull, Repository } from 'typeorm';
import type { AppConfig } from '../config/app-config';
import { EssaludProfile } from '../entities/essalud-profile.entity';
import { Notification } from '../entities/notification.entity';
import {
  TelegramDelivery,
  type TelegramStatus,
} from '../entities/telegram-delivery.entity';
import { EssaludService } from '../essalud/essalud.service';
import type { ProfileView } from '../essalud/essalud.types';
import { EventsService } from '../events/events.service';
import type {
  NotificationView,
  NotificationsPage,
  TelegramDeliveryView,
  TelegramTestResponse,
} from './notifications.types';
import { TelegramApiError, TelegramClient } from './telegram.client';

export const TELEGRAM_NOT_CONFIGURED_MESSAGE = 'Telegram no está configurado.';
const TELEGRAM_TEST_MESSAGE =
  '✅ Prueba de conexión de EsSalud Monitor.\n\nSi recibes este mensaje, las notificaciones por Telegram están funcionando.';
const TELEGRAM_MAX_TEXT_LENGTH = 4000;

export interface CreateAppointmentNotificationInput {
  userId: string;
  watchId: string;
  availabilityRecordId: string;
  title: string;
  body: string;
  data: Record<string, unknown>;
}

export interface CreatedAppointmentNotification {
  notificationId: string;
  deliveryId: string;
  shouldSend: boolean;
}

interface TelegramConfigResolution {
  configured: boolean;
  chatId: string | null;
}

@Injectable()
export class NotificationsService {
  constructor(
    private readonly config: ConfigService<AppConfig, true>,
    @InjectRepository(Notification)
    private readonly notificationRepository: Repository<Notification>,
    @InjectRepository(TelegramDelivery)
    private readonly deliveryRepository: Repository<TelegramDelivery>,
    @InjectRepository(EssaludProfile)
    private readonly profileRepository: Repository<EssaludProfile>,
    private readonly telegramClient: TelegramClient,
    private readonly events: EventsService,
    private readonly essaludService: EssaludService,
  ) {}

  private resolveTelegramConfig(
    profile: EssaludProfile | null,
  ): TelegramConfigResolution {
    const token = this.telegramClient.getToken();
    const profileChat = (profile?.telegramChatId ?? '').trim();
    const globalChat = this.config
      .get('telegramChatId', { infer: true })
      .trim();
    const chatId =
      profileChat !== '' ? profileChat : globalChat !== '' ? globalChat : null;
    return {
      configured: token !== '' && chatId !== null,
      chatId,
    };
  }

  /**
   * Crea la notificación en app y su entrega Telegram dentro de la
   * transacción del llamador (sin hacer red). Devuelve si debe intentarse
   * el envío después de confirmar la transacción.
   */
  async createAppointmentNotification(
    manager: EntityManager,
    input: CreateAppointmentNotificationInput,
  ): Promise<CreatedAppointmentNotification> {
    const nowIso = new Date().toISOString();
    const profile = await manager.getRepository(EssaludProfile).findOne({
      where: { userId: input.userId },
    });
    const config = this.resolveTelegramConfig(profile);
    const configured = config.configured && config.chatId !== null;

    const notificationId = randomUUID();
    const deliveryId = randomUUID();

    const notification = manager.getRepository(Notification).create({
      id: notificationId,
      userId: input.userId,
      watchId: input.watchId,
      availabilityRecordId: input.availabilityRecordId,
      type: 'appointment',
      title: input.title,
      body: input.body,
      dataJson: JSON.stringify(input.data),
      readAt: null,
      createdAt: nowIso,
    });
    await manager.getRepository(Notification).insert(notification);

    const status: TelegramStatus = configured ? 'pending' : 'not_configured';
    const delivery = manager.getRepository(TelegramDelivery).create({
      id: deliveryId,
      notificationId,
      chatId: configured && config.chatId ? config.chatId : '',
      status,
      attempts: 0,
      error: configured ? null : TELEGRAM_NOT_CONFIGURED_MESSAGE,
      telegramMessageId: null,
      lastAttemptAt: null,
      sentAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    await manager.getRepository(TelegramDelivery).insert(delivery);

    return { notificationId, deliveryId, shouldSend: configured };
  }

  /**
   * Procesa una entrega pendiente: envía por Telegram si está configurado y
   * persiste el estado final. Nunca lanza por fallos de red/Telegram.
   */
  async sendPendingDelivery(notificationId: string): Promise<void> {
    const notification = await this.notificationRepository.findOne({
      where: { id: notificationId },
    });
    if (!notification) {
      return;
    }
    const delivery = await this.deliveryRepository.findOne({
      where: { notificationId },
    });
    if (!delivery || delivery.status === 'sent') {
      return;
    }
    const profile = await this.profileRepository.findOne({
      where: { userId: notification.userId },
    });
    const config = this.resolveTelegramConfig(profile);
    const nowIso = new Date().toISOString();
    if (!config.configured || !config.chatId) {
      await this.deliveryRepository.update(
        { id: delivery.id },
        {
          status: 'not_configured',
          chatId: '',
          error: TELEGRAM_NOT_CONFIGURED_MESSAGE,
          updatedAt: nowIso,
        },
      );
      return;
    }
    await this.performDelivery(notification, delivery, config.chatId);
  }

  private async performDelivery(
    notification: Notification,
    delivery: TelegramDelivery,
    chatId: string,
  ): Promise<void> {
    const nowIso = new Date().toISOString();
    const rawText = `🔔 ${notification.title}\n\n${notification.body}`;
    const text =
      rawText.length > TELEGRAM_MAX_TEXT_LENGTH
        ? rawText.slice(0, TELEGRAM_MAX_TEXT_LENGTH)
        : rawText;
    const attempts = Number(delivery.attempts ?? 0) + 1;

    try {
      const result = await this.telegramClient.sendMessage(chatId, text);
      await this.deliveryRepository.update(
        { id: delivery.id },
        {
          status: 'sent',
          chatId,
          attempts,
          error: null,
          telegramMessageId: result.messageId,
          sentAt: nowIso,
          lastAttemptAt: nowIso,
          updatedAt: nowIso,
        },
      );
    } catch (error) {
      const message = this.safeErrorMessage(error);
      await this.deliveryRepository.update(
        { id: delivery.id },
        {
          status: 'failed',
          chatId,
          attempts,
          error: message,
          lastAttemptAt: nowIso,
          updatedAt: nowIso,
        },
      );
    }
  }

  private safeErrorMessage(error: unknown): string {
    const raw =
      error instanceof TelegramApiError
        ? error.message
        : error instanceof Error
          ? error.message
          : '';
    const token = this.telegramClient.getToken();
    const sanitized = raw
      .replace(/https?:\/\/[^\s]*\/bot[^\s]*/gi, '[url oculta]')
      .replace(/\s+/g, ' ')
      .trim();
    const cleaned = this.telegramClient.sanitize(sanitized, token);
    if (cleaned === '') {
      return 'No se pudo enviar el mensaje por Telegram.';
    }
    return cleaned.slice(0, 300);
  }

  async listNotifications(
    userId: string,
    query: { page: number; pageSize: number; unreadOnly: boolean },
  ): Promise<NotificationsPage> {
    const where = query.unreadOnly
      ? { userId, readAt: IsNull() }
      : { userId };
    const [notifications, total] = await this.notificationRepository.findAndCount({
      where,
      order: { createdAt: 'DESC', id: 'DESC' },
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    });
    const unreadCount = await this.notificationRepository.count({
      where: { userId, readAt: IsNull() },
    });
    const items = await this.mapNotifications(notifications);
    return {
      items,
      total,
      unreadCount,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  async getUnreadCount(userId: string): Promise<number> {
    return this.notificationRepository.count({
      where: { userId, readAt: IsNull() },
    });
  }

  async markRead(userId: string, id: string): Promise<NotificationView> {
    const notification = await this.findOwnedNotification(userId, id);
    if (notification.readAt === null) {
      const nowIso = new Date().toISOString();
      await this.notificationRepository.update(
        { id, userId },
        { readAt: nowIso },
      );
      notification.readAt = nowIso;
    }
    const delivery = await this.deliveryRepository.findOne({
      where: { notificationId: id },
    });
    return this.toNotificationView(notification, delivery);
  }

  async markAllRead(
    userId: string,
  ): Promise<{ updated: number; unreadCount: number }> {
    const nowIso = new Date().toISOString();
    const result = await this.notificationRepository.update(
      { userId, readAt: IsNull() },
      { readAt: nowIso },
    );
    return { updated: result.affected ?? 0, unreadCount: 0 };
  }

  async retryTelegram(userId: string, id: string): Promise<NotificationView> {
    const notification = await this.findOwnedNotification(userId, id);
    const delivery = await this.deliveryRepository.findOne({
      where: { notificationId: id },
    });
    if (!delivery) {
      throw new ConflictException(
        'La notificación no tiene una entrega de Telegram.',
      );
    }
    if (delivery.status === 'sent') {
      throw new ConflictException(
        'La notificación ya fue enviada por Telegram.',
      );
    }

    const profile = await this.profileRepository.findOne({
      where: { userId },
    });
    const config = this.resolveTelegramConfig(profile);
    const nowIso = new Date().toISOString();
    if (!config.configured || !config.chatId) {
      await this.deliveryRepository.update(
        { id: delivery.id },
        {
          status: 'not_configured',
          chatId: '',
          error: TELEGRAM_NOT_CONFIGURED_MESSAGE,
          updatedAt: nowIso,
        },
      );
    } else {
      await this.performDelivery(notification, delivery, config.chatId);
    }

    const view = await this.getNotificationViewById(userId, id);
    if (!view) {
      throw new NotFoundException('La notificación no existe.');
    }
    this.events.emit(userId, { type: 'telegram', notification: view });
    return view;
  }

  async testTelegram(userId: string): Promise<TelegramTestResponse> {
    const profile = await this.profileRepository.findOne({
      where: { userId },
    });
    const config = this.resolveTelegramConfig(profile);
    if (!config.configured || !config.chatId) {
      return {
        ok: false,
        status: 'not_configured',
        error: TELEGRAM_NOT_CONFIGURED_MESSAGE,
        chatId: config.chatId,
      };
    }
    try {
      await this.telegramClient.sendMessage(
        config.chatId,
        TELEGRAM_TEST_MESSAGE,
      );
      return {
        ok: true,
        status: 'sent',
        error: null,
        chatId: config.chatId,
      };
    } catch (error) {
      return {
        ok: false,
        status: 'failed',
        error: this.safeErrorMessage(error),
        chatId: config.chatId,
      };
    }
  }

  async updateTelegramChat(
    userId: string,
    chatId: string | null,
  ): Promise<ProfileView> {
    const normalized = chatId === null ? null : chatId.trim();
    if (
      normalized !== null &&
      normalized !== '' &&
      !/^-?\d{1,20}$/.test(normalized)
    ) {
      throw new BadRequestException(
        'El chat de Telegram debe ser un número entero (puede ser negativo) o quedar vacío para limpiar.',
      );
    }
    const stored = normalized === '' ? null : normalized;
    return this.essaludService.updateTelegramChatId(userId, stored);
  }

  async getNotificationViewById(
    userId: string,
    id: string,
  ): Promise<NotificationView | null> {
    const notification = await this.notificationRepository.findOne({
      where: { id, userId },
    });
    if (!notification) {
      return null;
    }
    const delivery = await this.deliveryRepository.findOne({
      where: { notificationId: id },
    });
    return this.toNotificationView(notification, delivery);
  }

  private async findOwnedNotification(
    userId: string,
    id: string,
  ): Promise<Notification> {
    const notification = await this.notificationRepository.findOne({
      where: { id, userId },
    });
    if (!notification) {
      throw new NotFoundException('La notificación no existe.');
    }
    return notification;
  }

  private async mapNotifications(
    notifications: Notification[],
  ): Promise<NotificationView[]> {
    if (notifications.length === 0) {
      return [];
    }
    const ids = notifications.map((notification) => notification.id);
    const deliveries = await this.deliveryRepository.find({
      where: { notificationId: In(ids) },
    });
    const deliveryByNotification = new Map<string, TelegramDelivery>();
    for (const delivery of deliveries) {
      deliveryByNotification.set(delivery.notificationId, delivery);
    }
    return notifications.map((notification) =>
      this.toNotificationView(
        notification,
        deliveryByNotification.get(notification.id) ?? null,
      ),
    );
  }

  private toNotificationView(
    notification: Notification,
    delivery: TelegramDelivery | null,
  ): NotificationView {
    return {
      id: notification.id,
      type: notification.type,
      title: notification.title,
      body: notification.body,
      data: this.parseDataJson(notification.dataJson),
      readAt: notification.readAt,
      createdAt: notification.createdAt,
      telegram: delivery ? this.toDeliveryView(delivery) : null,
    };
  }

  private toDeliveryView(delivery: TelegramDelivery): TelegramDeliveryView {
    return {
      status: delivery.status,
      chatId: delivery.chatId === '' ? null : delivery.chatId,
      attempts: Number(delivery.attempts ?? 0),
      error: delivery.error,
      telegramMessageId:
        delivery.telegramMessageId === null ||
        delivery.telegramMessageId === undefined
          ? null
          : Number(delivery.telegramMessageId),
      lastAttemptAt: delivery.lastAttemptAt,
      sentAt: delivery.sentAt,
      updatedAt: delivery.updatedAt,
    };
  }

  private parseDataJson(dataJson: string | null): Record<string, unknown> | null {
    if (!dataJson) {
      return null;
    }
    try {
      const parsed: unknown = JSON.parse(dataJson);
      if (
        typeof parsed === 'object' &&
        parsed !== null &&
        !Array.isArray(parsed)
      ) {
        return parsed as Record<string, unknown>;
      }
      return null;
    } catch {
      return null;
    }
  }
}
