import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  OneToOne,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';
import { User } from './user.entity';

export type TokenStatus = 'unlinked' | 'valid' | 'expired' | 'error';

@Entity({ name: 'essalud_profiles' })
export class EssaludProfile {
  @PrimaryColumn({ name: 'user_id', type: 'text' })
  userId!: string;

  @Column({ name: 'cod_centro', type: 'text', nullable: true })
  codCentro!: string | null;

  @Column({ name: 'des_centro', type: 'text', nullable: true })
  desCentro!: string | null;

  @Column({ name: 'nombre_completo', type: 'text', nullable: true })
  nombreCompleto!: string | null;

  @Column({ name: 'refresh_token_enc', type: 'text', nullable: true })
  refreshTokenEnc!: string | null;

  @Column({ name: 'access_token_enc', type: 'text', nullable: true })
  accessTokenEnc!: string | null;

  @Column({ name: 'token_expires_at', type: 'text', nullable: true })
  tokenExpiresAt!: string | null;

  @Column({ name: 'tipo_documento', type: 'text', nullable: true })
  tipoDocumento!: string | null;

  @Column({ name: 'numero_documento', type: 'text', nullable: true })
  numeroDocumento!: string | null;

  @Column({ name: 'token_status', type: 'text', default: 'unlinked' })
  tokenStatus!: TokenStatus;

  @Column({ name: 'token_error', type: 'text', nullable: true })
  tokenError!: string | null;

  @Column({ name: 'token_updated_at', type: 'text', nullable: true })
  tokenUpdatedAt!: string | null;

  @Column({ name: 'specialties_json', type: 'text', nullable: true })
  specialtiesJson!: string | null;

  @Column({ name: 'specialties_fetched_at', type: 'text', nullable: true })
  specialtiesFetchedAt!: string | null;

  @Column({ name: 'specialties_error', type: 'text', nullable: true })
  specialtiesError!: string | null;

  @Column({ name: 'telegram_chat_id', type: 'text', nullable: true })
  telegramChatId!: string | null;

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

  @OneToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user?: User;
}
