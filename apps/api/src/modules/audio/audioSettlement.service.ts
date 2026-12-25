import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { LessThan, Raw, Repository } from 'typeorm';
import { AudioGenerationEntity } from './audioGeneration.entity';
import { BalanceLogEntity } from '../userBalance/balanceLog.entity';
import { UserBalanceEntity } from '../userBalance/userBalance.entity';

const REFUND_BUCKETS = new Set([
  'memberModel3Count', 'model3Count', 'memberModel4Count', 'model4Count', 'memberDrawMjCount', 'drawMjCount',
]);
const CHARGE_KEYS = {
  model3: { member: 'memberModel3Count', base: 'model3Count', tokens: 'useModel3Token', count: 'useModel3Count' },
  model4: { member: 'memberModel4Count', base: 'model4Count', tokens: 'useModel4Token', count: 'useModel4Count' },
  mjDraw: { member: 'memberDrawMjCount', base: 'drawMjCount', tokens: 'useDrawMjToken', count: undefined },
};

/** Refund failed audio operations from their original ledger, independent of the user's current API-key mode. */
@Injectable()
export class AudioSettlementService implements OnModuleInit, OnModuleDestroy {
  private readonly refunds = new Map<number, Promise<number>>();
  private readonly charges = new Map<number, Promise<number>>();
  private timer: ReturnType<typeof setInterval>;
  private recovering = false;
  private recoveryCursor = 0;

  constructor(@InjectRepository(AudioGenerationEntity) private readonly generations: Repository<AudioGenerationEntity>) {}

  onModuleInit() {
    this.timer = setInterval(() => { void this.recoverPending().catch(() => {}); }, 10000);
    this.timer.unref?.();
    void this.recoverPending().catch(() => {});
  }

  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  /** Call only for platform billing after storing price, integralType and billingRelatedId on a pending generation. */
  charge(generationId: number): Promise<number> {
    if (!Number.isSafeInteger(generationId) || generationId <= 0) return Promise.reject(new Error('无效的音频扣费任务 ID'));
    const ongoing = this.charges.get(generationId);
    if (ongoing) return ongoing;
    const work = this.chargeInTransaction(generationId).finally(() => this.charges.delete(generationId));
    this.charges.set(generationId, work);
    return work;
  }

  private async chargeInTransaction(generationId: number): Promise<number> {
    return this.generations.manager.transaction(async manager => {
      const generation = await manager.findOne(AudioGenerationEntity, {
        where: { id: generationId, status: 1 }, lock: { mode: 'pessimistic_write' },
      });
      if (!generation) throw new Error('音频扣费任务不存在或已结束');
      const metadata = { ...(generation.requestMetadata || {}) };
      if (metadata.charged === true) return 0;
      const price = Number(metadata.price);
      if (!Number.isSafeInteger(price) || price < 0 || price > 2147483647) throw new Error('音频积分价格必须为有效非负整数');
      const keys = CHARGE_KEYS[String(metadata.integralType)];
      if (!keys) throw new Error('音频积分余额类型无效');
      const owner = Number(generation.userId);
      const relatedId = String(metadata.billingRelatedId || '');
      const music = String(generation.mode) === 'music';
      if (!Number.isSafeInteger(owner) || owner <= 0 || relatedId !== `${music ? 'audio_music' : 'audio'}_${generationId}`) throw new Error('音频扣费账户或关联 ID 无效');
      if (!price) return 0;
      const balance = await manager.findOne(UserBalanceEntity, { where: { userId: owner }, lock: { mode: 'pessimistic_write' } });
      if (!balance) throw new Error('缺失当前用户账户记录');
      const member = Number(balance[keys.member] || 0), base = Number(balance[keys.base] || 0);
      if (![member, base].every(value => Number.isSafeInteger(value) && value >= 0)) throw new Error('音频积分余额无效');
      if ((balance.packageId ? member + base : base) < price) throw new Error('可用积分不足');
      const memberAmount = balance.packageId ? Math.min(member, price) : 0;
      const baseAmount = price - memberAmount;
      const changes = [
        ...(memberAmount ? [{ balanceType: keys.member, amount: memberAmount }] : []),
        ...(baseAmount ? [{ balanceType: keys.base, amount: baseAmount }] : []),
      ];
      const patch: any = { [keys.tokens]: Number(balance[keys.tokens] || 0) + price };
      if (keys.count) patch[keys.count] = Number(balance[keys.count] || 0) + 1;
      for (const change of changes) patch[change.balanceType] = Number(balance[change.balanceType] || 0) - change.amount;
      const updated = await manager.update(UserBalanceEntity, { id: balance.id, userId: owner }, patch);
      if (updated.affected !== 1) throw new Error('音频扣费账户不存在或不唯一');
      for (const change of changes) {
        await manager.save(BalanceLogEntity, {
          userId: owner, type: music ? 'MUSIC' : 'AUDIO', amount: -change.amount, balanceType: change.balanceType,
          remark: music ? '音乐工具积分消费' : '音频积分消费', operatorId: owner, relatedId, model: generation.model,
        });
      }
      const settled = await manager.update(AudioGenerationEntity, { id: generationId, userId: owner, status: 1 }, {
        requestMetadata: { ...metadata, charged: true, refundPending: false } as any,
      });
      if (settled.affected !== 1) throw new Error('音频扣费状态保存失败');
      return price;
    });
  }

  refundFailed(generationId: number): Promise<number> {
    if (!Number.isSafeInteger(generationId) || generationId <= 0) return Promise.reject(new Error('无效的音频退款任务 ID'));
    const ongoing = this.refunds.get(generationId);
    if (ongoing) return ongoing;
    const work = this.refundInTransaction(generationId).finally(() => this.refunds.delete(generationId));
    this.refunds.set(generationId, work);
    return work;
  }

  private async refundInTransaction(generationId: number): Promise<number> {
    return this.generations.manager.transaction(async manager => {
      // A database lock serializes workers and nodes; balance changes, ledger and settlement status commit together.
      const generation = await manager.findOne(AudioGenerationEntity, {
        where: { id: generationId, status: 3 }, lock: { mode: 'pessimistic_write' },
      });
      if (!generation) return 0;
      const metadata = { ...(generation.requestMetadata || {}) };
      if (metadata.charged !== true || metadata.refundPending !== true) return 0;
      const relatedId = String(metadata.billingRelatedId || '');
      const expected = String(generation.mode) === 'music' ? `audio_music_${generationId}` : `audio_${generationId}`;
      if (relatedId !== expected) throw new Error('音频退款关联 ID 与任务不一致');
      const owner = Number(generation.userId);
      if (!Number.isSafeInteger(owner) || owner <= 0) throw new Error('音频退款账户无效');
      const refunded = await manager.find(BalanceLogEntity, { where: { userId: owner, relatedId, type: 'REFUND' } });
      if (refunded.some(log => Number(log.amount) > 0)) {
        await manager.update(AudioGenerationEntity, { id: generationId, userId: owner, status: 3 }, {
          requestMetadata: { ...metadata, refundPending: false, refunded: true } as any,
        });
        return 0;
      }
      const debits = await manager.find(BalanceLogEntity, {
        where: { userId: owner, relatedId, amount: LessThan(0) }, order: { id: 'ASC' },
      });
      // A debit ledger may not yet be visible after a partial producer failure. Leave it retryable.
      if (!debits.length) return 0;
      const amounts = new Map<string, number>();
      for (const debit of debits) {
        const bucket = String(debit.balanceType || '');
        const amount = -Number(debit.amount);
        if (!REFUND_BUCKETS.has(bucket) || !Number.isSafeInteger(amount) || amount <= 0) throw new Error('音频扣费流水包含无效余额类型或数量');
        const total = (amounts.get(bucket) || 0) + amount;
        if (!Number.isSafeInteger(total)) throw new Error('音频退款数量超出允许范围');
        amounts.set(bucket, total);
      }
      let totalRefund = 0;
      for (const [balanceType, amount] of amounts) {
        const increment = await manager.increment(UserBalanceEntity, { userId: owner }, balanceType, amount);
        if (increment.affected !== 1) throw new Error('音频退款账户不存在或不唯一');
        await manager.save(BalanceLogEntity, {
          userId: owner, type: 'REFUND', amount, balanceType,
          remark: '音频任务失败退费', operatorId: owner, relatedId, model: generation.model,
        });
        totalRefund += amount;
      }
      await manager.update(AudioGenerationEntity, { id: generationId, userId: owner, status: 3 }, {
        requestMetadata: { ...metadata, refundPending: false, refunded: true, refundedAmount: totalRefund } as any,
      });
      return totalRefund;
    });
  }

  private async recoverPending() {
    if (this.recovering) return;
    this.recovering = true;
    try {
      await this.recoverOrphans();
      const pending = await this.generations.createQueryBuilder('generation')
        .where('generation.status = :status', { status: 3 })
        .andWhere("JSON_UNQUOTE(JSON_EXTRACT(generation.requestMetadata, '$.refundPending')) = :refundPending", { refundPending: 'true' })
        .andWhere('generation.id > :cursor', { cursor: this.recoveryCursor })
        .orderBy('generation.id', 'ASC').take(50).getMany();
      if (!pending.length) { this.recoveryCursor = 0; return; }
      this.recoveryCursor = pending[pending.length - 1].id;
      for (let index = 0; index < pending.length; index += 5) {
        await Promise.all(pending.slice(index, index + 5).map(generation => this.refundFailed(generation.id).catch(() => 0)));
      }
    } finally { this.recovering = false; }
  }

  private async recoverOrphans() {
    const rows = await this.generations.createQueryBuilder('orphan')
      .where('orphan.status = :status', { status: 1 })
      .andWhere('orphan.createdAt < DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 15 MINUTE)')
      .andWhere("(orphan.upstreamId IS NULL OR orphan.upstreamId = '')")
      .orderBy('orphan.id', 'ASC').take(50).getMany();
    for (let index = 0; index < rows.length; index += 5) {
      await Promise.all(rows.slice(index, index + 5).map(async row => {
        try {
          const failed = await this.generations.manager.transaction(async manager => {
            // createdAt uses the database clock; compare it with that same clock even after acquiring the lock.
            // Application parsing can shift DATETIME values when the configured connection timezone differs.
            const generation = await manager.findOne(AudioGenerationEntity, {
              where: { id: row.id, status: 1, createdAt: Raw(alias => `${alias} < DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 15 MINUTE)`) },
              lock: { mode: 'pessimistic_write' },
            });
            if (!generation || generation.upstreamId) return false;
            const metadata = { ...(generation.requestMetadata || {}) };
            const result = await manager.update(AudioGenerationEntity, { id: generation.id, userId: generation.userId, status: 1 }, {
              status: 3, errorMessage: '音频服务中断或处理超时，任务已结束；已扣平台积分将自动退回。',
              requestMetadata: { ...metadata, refundPending: metadata.charged === true } as any,
            });
            return result.affected === 1;
          });
          if (failed) await this.refundFailed(row.id);
        } catch { /* A failed update or refund keeps its durable state for the next recovery pass. */ }
      }));
    }
  }
}
