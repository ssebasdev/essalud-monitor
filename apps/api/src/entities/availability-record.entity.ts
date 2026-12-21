import { Column, Entity, PrimaryColumn } from 'typeorm';

@Entity({ name: 'availability_records' })
export class AvailabilityRecord {
  @PrimaryColumn({ name: 'id', type: 'text' })
  id!: string;

  @Column({ name: 'user_id', type: 'text' })
  userId!: string;

  @Column({ name: 'watch_id', type: 'text' })
  watchId!: string;

  @Column({ name: 'cod_centro', type: 'text' })
  codCentro!: string;

  @Column({ name: 'signature', type: 'text' })
  signature!: string;

  @Column({ name: 'total_cupos', type: 'integer' })
  totalCupos!: number;

  @Column({ name: 'slots_json', type: 'text' })
  slotsJson!: string;

  @Column({ name: 'raw_response_json', type: 'text', nullable: true })
  rawResponseJson!: string | null;

  @Column({ name: 'detected_at', type: 'text' })
  detectedAt!: string;
}
