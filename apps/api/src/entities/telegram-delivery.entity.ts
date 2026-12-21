import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  OneToOne,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Notification } from './notification.entity';

export type TelegramStatus = 'pending' | 'sent' | 'failed' | 'not_configured';

@Entity({ name: 'telegram_deliveries' })
export class TelegramDelivery {
  @PrimaryColumn({ name: 'id', type: 'text' })
  id!: string;

  @Column({ name: 'notification_id', type: 'text', unique: true })
  notificationId!: string;

  @Column({ name: 'chat_id', type: 'text', default: '' })
  chatId!: string;

  @Column({ name: 'status', type: 'text' })
  status!: TelegramStatus;

  @Column({ name: 'attempts', type: 'integer', default: 0 })
  attempts!: number;

  @Column({ name: 'error', type: 'text', nullable: true })
  error!: string | null;

  @Column({ name: 'telegram_message_id', type: 'integer', nullable: true })
  telegramMessageId!: number | null;

  @Column({ name: 'last_attempt_at', type: 'text', nullable: true })
  lastAttemptAt!: string | null;

  @Column({ name: 'sent_at', type: 'text', nullable: true })
  sentAt!: string | null;

  @CreateDateColumn({
    name: 'created_at',
    type: 'text',
    default: () => "strftime('%Y-%m-%dT%H:%M:%fZ','now')",
  })
  createdAt!: string;

  @UpdateDateColumn({
    name: 'updated_at',
    type: 'text',
    default: () => "strftime('%Y-%m-%dT%H:%M:%fZ','now')",
  })
  updatedAt!: string;

  @OneToOne(() => Notification, (notification) => notification.delivery, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'notification_id' })
  notification?: Notification;
}
