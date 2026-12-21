import {
  Column,
  CreateDateColumn,
  Entity,
  OneToOne,
  PrimaryColumn,
} from 'typeorm';
import { TelegramDelivery } from './telegram-delivery.entity';

export type NotificationType = 'appointment' | 'error' | 'system';

@Entity({ name: 'notifications' })
export class Notification {
  @PrimaryColumn({ name: 'id', type: 'text' })
  id!: string;

  @Column({ name: 'user_id', type: 'text' })
  userId!: string;

  @Column({ name: 'watch_id', type: 'text', nullable: true })
  watchId!: string | null;

  @Column({ name: 'availability_record_id', type: 'text', nullable: true })
  availabilityRecordId!: string | null;

  @Column({ name: 'type', type: 'text' })
  type!: NotificationType;

  @Column({ name: 'title', type: 'text' })
  title!: string;

  @Column({ name: 'body', type: 'text' })
  body!: string;

  @Column({ name: 'data_json', type: 'text', nullable: true })
  dataJson!: string | null;

  @Column({ name: 'read_at', type: 'text', nullable: true })
  readAt!: string | null;

  @CreateDateColumn({
    name: 'created_at',
    type: 'text',
    default: () => "strftime('%Y-%m-%dT%H:%M:%fZ','now')",
  })
  createdAt!: string;

  @OneToOne(() => TelegramDelivery, (delivery) => delivery.notification)
  delivery?: TelegramDelivery | null;
}
