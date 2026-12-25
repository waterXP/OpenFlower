import { Entity, PrimaryGeneratedColumn, Column, Index, CreateDateColumn } from 'typeorm';

@Entity('canvas_snapshots')
@Index('IDX_canvas_snapshots_canvas_createdAt', ['canvasId', 'createdAt'])
export class CanvasSnapshotEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Index('idx_canvas_snapshots_canvas')
  @Column({ type: 'varchar', length: 128 })
  canvasId: string;

  @Column({ type: 'longblob' })
  state: Buffer;

  @Column({ type: 'varchar', length: 16, default: 'none' })
  stateEncoding: string;

  @Column({ type: 'longblob', nullable: true })
  stateVector: Buffer | null;

  @Column({ type: 'varchar', length: 16, nullable: true })
  stateVectorEncoding: string | null;

  @Column({ type: 'int', nullable: true })
  lastUpdateId: number | null;

  @CreateDateColumn()
  createdAt: Date;
}
