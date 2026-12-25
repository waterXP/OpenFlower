import { Column, Entity, Index } from 'typeorm';
import { BaseEntity } from 'src/common/entity/baseEntity';

@Entity({ name: 'balance_log' })
@Index('idx_balance_log_canvasId', ['canvasId'])
export class BalanceLogEntity extends BaseEntity {
  @Column({ comment: '用户ID' })
  userId: number;

  @Column({ comment: '变动类型: chat, mj, recharge, etc.', length: 50 })
  type: string;

  @Column({ comment: '变动数量 (正数为加，负数为减)', type: 'int' })
  amount: number;

  @Column({ comment: '涉及的余额类型: model3, model4, drawMj, etc.', length: 50, nullable: true })
  balanceType: string;

  @Column({ comment: '备注', nullable: true, type: 'text' })
  remark: string;

  @Column({ comment: '实际操作人ID', nullable: true, type: 'int' })
  operatorId: number;

  @Column({ comment: '关联ID(画布ID/应用ID等)', nullable: true, length: 64 })
  relatedId: string;

  @Column({ comment: '画布ID (type=CANVAS 时填写，用于汇总聚合)', nullable: true, length: 64 })
  canvasId: string;

  @Column({ comment: '关联名称快照(画布名/应用名等)', nullable: true, length: 255 })
  relatedName: string;

  @Column({ comment: '模型名称', nullable: true, length: 100 })
  model: string;
}
