import { AudioSettlementService } from './audioSettlement.service';
import { AudioGenerationEntity } from './audioGeneration.entity';
import { BalanceLogEntity } from '../userBalance/balanceLog.entity';
import { UserBalanceEntity } from '../userBalance/userBalance.entity';

function harness(logs: any[] = [
  { id: 1, userId: 7, relatedId: 'audio_19', type: 'AUDIO', amount: -2, balanceType: 'memberDrawMjCount' },
  { id: 2, userId: 7, relatedId: 'audio_19', type: 'AUDIO', amount: -3, balanceType: 'drawMjCount' },
]) {
  let state: any = {
    generation: { id: 19, userId: 7, status: 3, mode: 'tts', model: 'qwen3-tts-flash', requestMetadata: { charged: true, refundPending: true, billingRelatedId: 'audio_19', custom: 'keep' } },
    balances: { memberDrawMjCount: 1, drawMjCount: 4 }, logs, dbExpired: false,
  };
  let failAt = '';
  const manager: any = {
    findOne: jest.fn(async (entity, options) => {
      if (entity !== AudioGenerationEntity || state.generation.id !== options.where.id || state.generation.status !== options.where.status) return null;
      // Emulate the SQL expiry predicate with database state, independent of parsed JS timestamps.
      if (options.where.createdAt) {
        expect(options.where.createdAt.type).toBe('raw');
        expect(options.where.createdAt.getSql('createdAt')).toBe('createdAt < DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 15 MINUTE)');
        if (!state.dbExpired) return null;
      }
      return structuredClone(state.generation);
    }),
    find: jest.fn(async (entity, options) => {
      expect(entity).toBe(BalanceLogEntity);
      return state.logs.filter(log => log.userId === options.where.userId && log.relatedId === options.where.relatedId && (options.where.type ? log.type === options.where.type : log.amount < 0));
    }),
    increment: jest.fn(async (entity, where, key, amount) => { expect(entity).toBe(UserBalanceEntity); expect(where).toEqual({ userId: 7 }); state.balances[key] = Number(state.balances[key] || 0) + amount; if (failAt === 'increment') throw new Error('increment interrupted'); return { affected: 1 }; }),
    save: jest.fn(async (entity, log) => { expect(entity).toBe(BalanceLogEntity); state.logs.push(log); if (failAt === 'log') throw new Error('ledger interrupted'); return log; }),
    update: jest.fn(async (entity, where, patch) => { expect(entity).toBe(AudioGenerationEntity); expect(where.userId).toBe(7); Object.assign(state.generation, patch); if (failAt === 'settlement') throw new Error('settlement interrupted'); return { affected: 1 }; }),
  };
  let queue = Promise.resolve();
  const transaction = jest.fn((callback: any) => {
    const work = queue.then(async () => {
      const snapshot = structuredClone(state);
      try { return await callback(manager); } catch (error) { state = snapshot; throw error; }
    });
    queue = work.then(() => undefined, () => undefined);
    return work;
  });
  const repo: any = { manager: { transaction } };
  return { service: new AudioSettlementService(repo), repo, manager, state: () => state, fail: (value: string) => { failAt = value; } };
}

describe('audio refund settlement', () => {
  it('refunds original membership and purchased buckets in one locked transaction', async () => {
    const h = harness();
    expect(await h.service.refundFailed(19)).toBe(5);
    expect(h.manager.findOne).toHaveBeenCalledWith(AudioGenerationEntity, { where: { id: 19, status: 3 }, lock: { mode: 'pessimistic_write' } });
    expect(h.state().balances).toEqual({ memberDrawMjCount: 3, drawMjCount: 7 });
    expect(h.state().logs.filter(log => log.type === 'REFUND')).toEqual(expect.arrayContaining([
      expect.objectContaining({ userId: 7, relatedId: 'audio_19', balanceType: 'memberDrawMjCount', amount: 2 }),
      expect.objectContaining({ userId: 7, relatedId: 'audio_19', balanceType: 'drawMjCount', amount: 3 }),
    ]));
    expect(h.state().generation.requestMetadata).toMatchObject({ custom: 'keep', refunded: true, refundPending: false, refundedAmount: 5 });
  });

  it('coalesces same-process concurrent calls and remains idempotent across workers', async () => {
    const h = harness();
    const another = new AudioSettlementService(h.repo);
    const first = h.service.refundFailed(19), same = h.service.refundFailed(19);
    expect(first).toBe(same);
    expect(await Promise.all([first, same, another.refundFailed(19)])).toEqual([5, 5, 0]);
    expect(await another.refundFailed(19)).toBe(0);
    expect(h.state().balances).toEqual({ memberDrawMjCount: 3, drawMjCount: 7 });
    expect(h.state().logs.filter(log => log.type === 'REFUND')).toHaveLength(2);
  });

  it('recognizes prior owner-scoped refunds without increasing balance again', async () => {
    const h = harness([{ userId: 7, relatedId: 'audio_19', type: 'REFUND', amount: 5, balanceType: 'drawMjCount' }]);
    expect(await h.service.refundFailed(19)).toBe(0);
    expect(h.manager.increment).not.toHaveBeenCalled();
    expect(h.state().generation.requestMetadata).toMatchObject({ refundPending: false, refunded: true });
  });

  it('uses the original music billing identity for failed Suno operations', async () => {
    const h = harness([{ userId: 7, relatedId: 'audio_music_19', type: 'AUDIO', amount: -3, balanceType: 'model4Count' }]);
    h.state().generation.mode = 'music';
    h.state().generation.requestMetadata.billingRelatedId = 'audio_music_19';
    expect(await h.service.refundFailed(19)).toBe(3);
    expect(h.state().balances.model4Count).toBe(3);
    expect(h.state().logs).toContainEqual(expect.objectContaining({ type: 'REFUND', relatedId: 'audio_music_19', amount: 3, balanceType: 'model4Count' }));
  });

  it.each(['increment', 'log', 'settlement'])('rolls back all changes if %s fails, then retries exactly once', async failure => {
    const h = harness();
    h.fail(failure);
    await expect(h.service.refundFailed(19)).rejects.toThrow('interrupted');
    expect(h.state().balances).toEqual({ memberDrawMjCount: 1, drawMjCount: 4 });
    expect(h.state().logs.filter(log => log.type === 'REFUND')).toHaveLength(0);
    expect(h.state().generation.requestMetadata.refundPending).toBe(true);
    h.fail('');
    expect(await h.service.refundFailed(19)).toBe(5);
    expect(await h.service.refundFailed(19)).toBe(0);
    expect(h.state().balances).toEqual({ memberDrawMjCount: 3, drawMjCount: 7 });
  });

  it('keeps absent debit logs retryable and never finds another owner ledger', async () => {
    const h = harness([{ userId: 8, relatedId: 'audio_19', type: 'AUDIO', amount: -50, balanceType: 'drawMjCount' }]);
    expect(await h.service.refundFailed(19)).toBe(0);
    expect(h.state().generation.requestMetadata.refundPending).toBe(true);
    expect(h.manager.increment).not.toHaveBeenCalled();
    h.state().logs.push({ userId: 7, relatedId: 'audio_19', type: 'AUDIO', amount: -2, balanceType: 'drawMjCount' });
    expect(await h.service.refundFailed(19)).toBe(2);
  });

  it('rejects unknown buckets and mismatched task identities without committing a partial refund', async () => {
    const h = harness([{ userId: 7, relatedId: 'audio_19', type: 'AUDIO', amount: -1, balanceType: 'packageId' }]);
    await expect(h.service.refundFailed(19)).rejects.toThrow('无效余额类型');
    expect(h.manager.increment).not.toHaveBeenCalled();
    expect(h.state().generation.requestMetadata.refundPending).toBe(true);
    h.state().generation.requestMetadata.billingRelatedId = 'audio_20';
    await expect(h.service.refundFailed(19)).rejects.toThrow('关联 ID');
  });

  it('recovers pending failures without letting older missing ledgers starve later tasks', async () => {
    const h = harness([]);
    const builder: any = { where: jest.fn().mockReturnThis(), andWhere: jest.fn().mockReturnThis(), orderBy: jest.fn().mockReturnThis(), take: jest.fn().mockReturnThis(), getMany: jest.fn().mockResolvedValueOnce([{ id: 19 }]).mockResolvedValueOnce([{ id: 20 }]).mockResolvedValueOnce([]) };
    const orphans = { ...builder, getMany: jest.fn().mockResolvedValue([]) };
    h.repo.createQueryBuilder = jest.fn(alias => alias === 'orphan' ? orphans : builder);
    await (h.service as any).recoverPending();
    await (h.service as any).recoverPending();
    await (h.service as any).recoverPending();
    expect(builder.andWhere.mock.calls).toEqual(expect.arrayContaining([
      ['generation.id > :cursor', { cursor: 0 }], ['generation.id > :cursor', { cursor: 19 }], ['generation.id > :cursor', { cursor: 20 }],
    ]));
    expect((h.service as any).recoveryCursor).toBe(0);
  });

  it('recovers a stale charged task without an upstream ID and refunds its original buckets', async () => {
    const h = harness();
    h.state().generation.status = 1;
    h.state().dbExpired = true;
    h.state().generation.createdAt = new Date(Date.now() - 20 * 60 * 1000);
    const builder: any = { where: jest.fn().mockReturnThis(), andWhere: jest.fn().mockReturnThis(), orderBy: jest.fn().mockReturnThis(), take: jest.fn().mockReturnThis(), getMany: jest.fn().mockResolvedValue([{ id: 19 }]) };
    h.repo.createQueryBuilder = jest.fn().mockReturnValue(builder);
    await (h.service as any).recoverOrphans();
    expect(h.state().generation.status).toBe(3);
    expect(h.state().generation.errorMessage).toContain('服务中断或处理超时');
    expect(h.state().generation.requestMetadata).toMatchObject({ refunded: true, refundPending: false });
    expect(h.state().balances).toEqual({ memberDrawMjCount: 3, drawMjCount: 7 });
    expect(builder.take).toHaveBeenCalledWith(50);
  });

  it('ends stale own-key tasks without creating a platform refund', async () => {
    const h = harness([]);
    Object.assign(h.state().generation, { status: 1, createdAt: new Date(Date.now() - 20 * 60 * 1000) });
    h.state().dbExpired = true;
    h.state().generation.requestMetadata.charged = false;
    const builder: any = { where: jest.fn().mockReturnThis(), andWhere: jest.fn().mockReturnThis(), orderBy: jest.fn().mockReturnThis(), take: jest.fn().mockReturnThis(), getMany: jest.fn().mockResolvedValue([{ id: 19 }]) };
    h.repo.createQueryBuilder = jest.fn().mockReturnValue(builder);
    await (h.service as any).recoverOrphans();
    expect(h.state().generation.status).toBe(3);
    expect(h.state().generation.requestMetadata.refundPending).toBe(false);
    expect(h.manager.increment).not.toHaveBeenCalled();
  });

  it.each(['upstream', 'recent', 'ended'])('rereads the locked task and preserves %s tasks even if a scan is stale', async kind => {
    const h = harness();
    Object.assign(h.state().generation, { status: 1, createdAt: new Date(Date.now() - 20 * 60 * 1000) });
    h.state().dbExpired = kind !== 'recent';
    if (kind === 'upstream') h.state().generation.upstreamId = 'valid-async-provider-task';
    if (kind === 'recent') h.state().generation.createdAt = new Date('1970-01-01T00:00:00Z');
    if (kind === 'ended') h.state().generation.status = 2;
    const builder: any = { where: jest.fn().mockReturnThis(), andWhere: jest.fn().mockReturnThis(), orderBy: jest.fn().mockReturnThis(), take: jest.fn().mockReturnThis(), getMany: jest.fn().mockResolvedValue([{ id: 19 }]) };
    h.repo.createQueryBuilder = jest.fn().mockReturnValue(builder);
    const before = structuredClone(h.state());
    await (h.service as any).recoverOrphans();
    expect(h.state()).toEqual(before);
    expect(h.manager.update).not.toHaveBeenCalled();
    expect(h.manager.increment).not.toHaveBeenCalled();
  });

  it.each([
    { dbExpired: false, appClock: '2040-01-01T00:00:00Z', parsedCreatedAt: '2026-10-07T06:00:42Z', expectedStatus: 1 },
    { dbExpired: true, appClock: '2000-01-01T00:00:00Z', parsedCreatedAt: '2040-01-01T00:00:00Z', expectedStatus: 3 },
  ])('uses database expiry when app clock and parsed dates disagree (expired=$dbExpired)', async scenario => {
    const h = harness();
    Object.assign(h.state().generation, { status: 1, createdAt: new Date(scenario.parsedCreatedAt) });
    h.state().dbExpired = scenario.dbExpired;
    const builder: any = { where: jest.fn().mockReturnThis(), andWhere: jest.fn().mockReturnThis(), orderBy: jest.fn().mockReturnThis(), take: jest.fn().mockReturnThis(), getMany: jest.fn().mockResolvedValue([{ id: 19 }]) };
    h.repo.createQueryBuilder = jest.fn().mockReturnValue(builder);
    const appClock = jest.spyOn(Date, 'now').mockReturnValue(new Date(scenario.appClock).getTime());
    try { await (h.service as any).recoverOrphans(); } finally { appClock.mockRestore(); }
    expect(builder.andWhere).toHaveBeenCalledWith('orphan.createdAt < DATE_SUB(CURRENT_TIMESTAMP, INTERVAL 15 MINUTE)');
    expect(builder.andWhere.mock.calls.every(([sql]) => !sql.includes(':cutoff'))).toBe(true);
    expect(h.state().generation.status).toBe(scenario.expectedStatus);
    if (scenario.dbExpired) {
      expect(h.state().generation.requestMetadata.refunded).toBe(true);
      expect(h.state().balances).toEqual({ memberDrawMjCount: 3, drawMjCount: 7 });
    } else {
      expect(h.manager.update).not.toHaveBeenCalled();
      expect(h.manager.increment).not.toHaveBeenCalled();
    }
  });
});

function chargeHarness(integralType = 'mjDraw') {
  let state: any = {
    generation: { id: 19, userId: 7, status: 1, mode: 'tts', model: 'qwen3-tts-flash', requestMetadata: { price: 5, integralType, charged: false, billingRelatedId: 'audio_19', custom: 'keep' } },
    balance: { id: 41, userId: 7, packageId: 1, memberDrawMjCount: 2, drawMjCount: 4, memberModel3Count: 2, model3Count: 4, memberModel4Count: 2, model4Count: 4, useDrawMjToken: 0, useModel3Token: 0, useModel4Token: 0, useModel3Count: 0, useModel4Count: 0 },
    logs: [],
  };
  let failAt = '', ledgerWrites = 0;
  const manager: any = {
    findOne: jest.fn(async (entity, options) => {
      expect(options.lock).toEqual({ mode: 'pessimistic_write' });
      if (entity === AudioGenerationEntity) return state.generation.status === options.where.status && state.generation.id === options.where.id ? structuredClone(state.generation) : null;
      expect(entity).toBe(UserBalanceEntity); expect(options.where).toEqual({ userId: 7 });
      return structuredClone(state.balance);
    }),
    update: jest.fn(async (entity, where, patch) => {
      expect(where.userId).toBe(7);
      if (entity === UserBalanceEntity) { expect(where.id).toBe(41); Object.assign(state.balance, patch); if (failAt === 'balance') throw new Error('charge interrupted'); }
      else { expect(entity).toBe(AudioGenerationEntity); Object.assign(state.generation, patch); if (failAt === 'metadata') throw new Error('charge interrupted'); }
      return { affected: 1 };
    }),
    save: jest.fn(async (entity, log) => {
      expect(entity).toBe(BalanceLogEntity); ledgerWrites++; state.logs.push(log);
      if (failAt === `ledger${ledgerWrites}`) throw new Error('charge interrupted');
      return log;
    }),
  };
  let queue = Promise.resolve();
  const transaction = jest.fn((callback: any) => {
    const work = queue.then(async () => {
      const snapshot = structuredClone(state); ledgerWrites = 0;
      try { return await callback(manager); } catch (error) { state = snapshot; throw error; }
    });
    queue = work.then(() => undefined, () => undefined);
    return work;
  });
  const repo: any = { manager: { transaction } };
  return { service: new AudioSettlementService(repo), repo, manager, state: () => state, fail: (value: string) => { failAt = value; } };
}

describe('audio atomic platform charge', () => {
  it.each([
    ['mjDraw', 'memberDrawMjCount', 'drawMjCount', 'useDrawMjToken', undefined],
    ['model3', 'memberModel3Count', 'model3Count', 'useModel3Token', 'useModel3Count'],
    ['model4', 'memberModel4Count', 'model4Count', 'useModel4Token', 'useModel4Count'],
  ])('charges %s membership first and persists its original bucket ledger and counters', async (type, member, base, tokens, count) => {
    const h = chargeHarness(type);
    expect(await h.service.charge(19)).toBe(5);
    expect(h.state().balance[member]).toBe(0);
    expect(h.state().balance[base]).toBe(1);
    expect(h.state().balance[tokens]).toBe(5);
    if (count) expect(h.state().balance[count]).toBe(1);
    expect(h.state().logs).toEqual([
      expect.objectContaining({ userId: 7, relatedId: 'audio_19', type: 'AUDIO', balanceType: member, amount: -2 }),
      expect.objectContaining({ userId: 7, relatedId: 'audio_19', type: 'AUDIO', balanceType: base, amount: -3 }),
    ]);
    expect(h.state().generation.requestMetadata).toMatchObject({ custom: 'keep', charged: true, refundPending: false, price: 5 });
  });

  it('uses only purchased balance without an active membership package', async () => {
    const h = chargeHarness();
    h.state().balance.packageId = 0;
    h.state().generation.requestMetadata.price = 3;
    expect(await h.service.charge(19)).toBe(3);
    expect(h.state().balance.memberDrawMjCount).toBe(2);
    expect(h.state().balance.drawMjCount).toBe(1);
    expect(h.state().logs).toHaveLength(1);
  });

  it('coalesces callers and database workers without a second debit', async () => {
    const h = chargeHarness();
    const another = new AudioSettlementService(h.repo);
    const first = h.service.charge(19), same = h.service.charge(19);
    expect(first).toBe(same);
    expect(await Promise.all([first, same, another.charge(19)])).toEqual([5, 5, 0]);
    expect(await another.charge(19)).toBe(0);
    expect(h.state().logs).toHaveLength(2);
    expect(h.state().balance.useDrawMjToken).toBe(5);
  });

  it.each(['balance', 'ledger1', 'ledger2', 'metadata'])('rolls back balances, both debit logs and charged flag if %s fails, then retries', async point => {
    const h = chargeHarness(); const before = structuredClone(h.state()); h.fail(point);
    await expect(h.service.charge(19)).rejects.toThrow('interrupted');
    expect(h.state()).toEqual(before);
    h.fail(''); expect(await h.service.charge(19)).toBe(5);
    expect(h.state().logs).toHaveLength(2);
    expect(h.state().generation.requestMetadata.charged).toBe(true);
  });

  it('rejects insufficient balance, fractional prices, wrong identities and ended tasks before any debit', async () => {
    const h = chargeHarness(); const before = structuredClone(h.state());
    h.state().generation.requestMetadata.price = 7;
    await expect(h.service.charge(19)).rejects.toThrow('可用积分不足');
    h.state().generation.requestMetadata.price = 2.5;
    await expect(h.service.charge(19)).rejects.toThrow('非负整数');
    h.state().generation.requestMetadata.price = 5;
    h.state().generation.requestMetadata.billingRelatedId = 'audio_20';
    await expect(h.service.charge(19)).rejects.toThrow('关联 ID');
    h.state().generation.status = 2;
    await expect(h.service.charge(19)).rejects.toThrow('已结束');
    expect(h.state().balance).toEqual(before.balance);
    expect(h.manager.save).not.toHaveBeenCalled();
  });

  it('records music debit logs using the music task identity and does not charge a free operation', async () => {
    const h = chargeHarness();
    h.state().generation.mode = 'music';
    h.state().generation.requestMetadata.billingRelatedId = 'audio_music_19';
    expect(await h.service.charge(19)).toBe(5);
    expect(h.state().logs).toEqual(expect.arrayContaining([expect.objectContaining({ type: 'MUSIC', relatedId: 'audio_music_19' })]));
    const free = chargeHarness(); free.state().generation.requestMetadata.price = 0;
    expect(await free.service.charge(19)).toBe(0);
    expect(free.manager.save).not.toHaveBeenCalled();
    expect(free.manager.update).not.toHaveBeenCalled();
  });
});
