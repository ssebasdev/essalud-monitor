import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';

export type WatchLastStatus = 'ok' | 'error';

export const BOOLEAN_INT_TRANSFORMER = {
  to: (value: boolean | null | undefined): number | null | undefined =>
    value === null || value === undefined ? value : value ? 1 : 0,
  from: (value: unknown): boolean =>
    value === 1 || value === true || value === '1',
};

@Entity({ name: 'watches' })
export class Watch {
  @PrimaryColumn({ name: 'id', type: 'text' })
  id!: string;

  @Column({ name: 'user_id', type: 'text' })
  userId!: string;

  @Column({ name: 'cod_servicio_hosp', type: 'text' })
  codServicioHosp!: string;

  @Column({ name: 'des_servicio_hosp', type: 'text', nullable: true })
  desServicioHosp!: string | null;

  @Column({ name: 'cod_act_sub_act', type: 'text' })
  codActSubAct!: string;

  @Column({ name: 'des_act_hosp', type: 'text', nullable: true })
  desActHosp!: string | null;

  @Column({ name: 'des_sub_act_hosp', type: 'text', nullable: true })
  desSubActHosp!: string | null;

  @Column({ name: 'cod_turno_deseado', type: 'text' })
  codTurnoDeseado!: string;

  @Column({ name: 'des_turno_deseado', type: 'text', nullable: true })
  desTurnoDeseado!: string | null;

  @Column({
    name: 'enabled',
    type: 'integer',
    transformer: BOOLEAN_INT_TRANSFORMER,
  })
  enabled!: boolean;

  @Column({ name: 'available_signature', type: 'text', nullable: true })
  availableSignature!: string | null;

  @Column({ name: 'availability_json', type: 'text', nullable: true })
  availabilityJson!: string | null;

  @Column({ name: 'last_checked_at', type: 'text', nullable: true })
  lastCheckedAt!: string | null;

  @Column({ name: 'last_status', type: 'text', nullable: true })
  lastStatus!: WatchLastStatus | null;

  @Column({ name: 'last_error', type: 'text', nullable: true })
  lastError!: string | null;

  @Column({ name: 'last_available_at', type: 'text', nullable: true })
  lastAvailableAt!: string | null;

  @Column({ name: 'last_notified_at', type: 'text', nullable: true })
  lastNotifiedAt!: string | null;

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
}
