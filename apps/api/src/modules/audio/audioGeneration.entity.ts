import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { AudioMode } from './audioModel.entity';

@Entity({ name: 'audio_generation' })
@Index('idx_audio_generation_user_created', ['userId', 'createdAt'])
export class AudioGenerationEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'int', comment: '创建用户 ID' })
  userId: number;

  @Column({ type: 'varchar', length: 24 })
  mode: AudioMode | 'recording';

  @Column({ type: 'varchar', length: 128 })
  model: string;

  @Column({ type: 'longtext', comment: '合成文本' })
  text: string;

  @Column({ type: 'varchar', length: 256, nullable: true })
  voice: string;

  @Column({ type: 'varchar', length: 16, default: 'wav' })
  format: string;

  @Column({ type: 'varchar', length: 1000, nullable: true })
  audioUrl: string;

  @Column({ type: 'varchar', length: 128, nullable: true })
  upstreamId: string;

  @Column({ type: 'int', default: 1, comment: '1处理中 2成功 3失败' })
  status: number;

  @Column({ type: 'varchar', length: 1000, nullable: true })
  errorMessage: string;

  @Column({ type: 'json', nullable: true })
  usage: Record<string, any>;

  @Column({ type: 'json', nullable: true })
  requestMetadata: Record<string, any>;

  @Column({ type: 'json', nullable: true })
  resultMetadata: Record<string, any>;

  @CreateDateColumn({ type: 'datetime', precision: 6, name: 'createdAt' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'datetime', precision: 6, name: 'updatedAt' })
  updatedAt: Date;
}
