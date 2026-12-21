import {
  Column,
  CreateDateColumn,
  Entity,
  OneToMany,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Session } from './session.entity';

export type UserRole = 'admin' | 'user';

@Entity({ name: 'users' })
export class User {
  @PrimaryColumn({ name: 'id', type: 'text' })
  id!: string;

  @Column({ name: 'dni', type: 'text', unique: true })
  dni!: string;

  @Column({ name: 'password_hash', type: 'text' })
  passwordHash!: string;

  @Column({ name: 'role', type: 'text' })
  role!: UserRole;

  @Column({ name: 'last_login_at', type: 'text', nullable: true })
  lastLoginAt!: string | null;

  @Column({ name: 'password_changed_at', type: 'text', nullable: true })
  passwordChangedAt!: string | null;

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

  @OneToMany(() => Session, (session) => session.user)
  sessions?: Session[];
}
