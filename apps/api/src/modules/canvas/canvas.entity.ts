import { Entity, Column, PrimaryGeneratedColumn, CreateDateColumn, UpdateDateColumn, DeleteDateColumn, Index, ManyToOne, JoinColumn } from 'typeorm';
import { UserEntity } from '../user/user.entity';

@Entity({ name: 'canvas' })
@Index('IDX_canvas_category', ['category'])
@Index(['userId', 'projectId', 'canvasId'], { unique: true })
export class CanvasEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ nullable: false })
  userId: number;

  @ManyToOne(() => UserEntity, (user) => user.canvas)
  @JoinColumn({ name: 'userId' })
  user: UserEntity;

  @Column({ nullable: false })
  projectId: number;

  @Column({ type: 'varchar', length: 64, nullable: false })
  canvasId: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  title: string;

  @Column({ type: 'longtext', nullable: true })
  content: string;

  @Column({ type: 'varchar', length: 500, nullable: true })
  contentUrl: string;

  @Column({ type: 'varchar', length: 500, nullable: true })
  snapshotUrl: string;

  @Column({ type: 'text', nullable: true })
  description: string;

  @Column({ type: 'varchar', length: 500, nullable: true })
  workUrl: string;

  @Column({ type: 'simple-array', nullable: true })
  tags: string[];

  @Column({ type: 'varchar', length: 50, nullable: true, comment: '一级分类: video, image, text, music, workflow' })
  category: string;

  @Column({ type: 'int', default: 1, nullable: true })
  version: number;

  @Column({ type: 'tinyint', default: 0, nullable: true })
  shareActive: number;

  @Column({ type: 'varchar', length: 128, nullable: true })
  shareId: string;

  @Column({ type: 'varchar', length: 500, nullable: true })
  shareUrl: string;

  @Column({ type: 'int', nullable: true })
  teamId: number;

  @Column({ type: 'int', nullable: true })
  canvasProjectId: number;

  @Column({ type: 'tinyint', default: 0, nullable: true })
  teamShareActive: number;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;

  @DeleteDateColumn({ name: 'deletedAt', nullable: true })
  deletedAt: Date;
}
