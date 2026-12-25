import { ModelsellExecutionContext } from '../modelsell/modelsell-context';
import { kmContext, kmMediaContext } from '../auth/km-models';
import { AccountLogEntity } from './accountLog.entity';
import { BalanceLogEntity } from './balanceLog.entity';
import { UserBalanceEntity } from './userBalance.entity';
import { UserEntity } from '../user/user.entity';
import { HttpException } from '@nestjs/common';
import { UserBalanceService } from './userBalance.service';

type BalanceRow = Record<string, any>;

function createRepo<T extends object>(overrides: Partial<Record<string, jest.Mock>> = {}) {
  return {
    findOne: jest.fn(),
    find: jest.fn(),
    update: jest.fn(),
    save: jest.fn(),
    count: jest.fn(),
    findAndCount: jest.fn(),
    createQueryBuilder: jest.fn(),
    manager: { query: jest.fn() },
    ...overrides,
  } as any;
}

function createBalanceRepo(initial: BalanceRow) {
  const state = { ...initial };
  return {
    state,
    repo: createRepo({
      findOne: jest.fn(async () => ({ ...state })),
      update: jest.fn(async (_where, patch) => {
        for (const [key, value] of Object.entries(patch)) {
          if (typeof value === 'function') {
            const expression = String(value());
            const delta = Number(expression.match(/\+\s*(-?\d+(?:\.\d+)?)/)?.[1] || 0);
            state[key] = Number(state[key] || 0) + delta;
          } else {
            state[key] = value;
          }
        }
        return { affected: 1 };
      }),
      save: jest.fn(async (data) => {
        Object.assign(state, data);
        return { ...state };
      }),
    }),
  };
}

function createService(balanceRepo: any, balanceLogRepo: any, accountLogRepo = createRepo(), modelsell: any = {}) {
  const repos = new Map<any, any>([[UserBalanceEntity, balanceRepo], [BalanceLogEntity, balanceLogRepo], [AccountLogEntity, accountLogRepo],
    [UserEntity, createRepo({ findOne: jest.fn(async () => ({ id: 1 })) })]]);
  const manager = {
    findOne: (entity, query) => repos.get(entity).findOne(query),
    find: (entity, query) => repos.get(entity).find(query),
    save: (entity, data) => repos.get(entity).save(data),
    update: (entity, where, patch) => repos.get(entity).update(where, patch),
    getRepository: (entity) => repos.get(entity),
  };
  balanceRepo.manager.transaction = async work => work(manager);
  const modelsellCredentialService = modelsell.credentialService || { resolveEnabled: jest.fn().mockResolvedValue(null) };
  const modelsellContext = modelsell.context || { current: jest.fn(), enter: jest.fn(), shouldSkipPlatformBilling: jest.fn().mockReturnValue(false) };
  return new UserBalanceService(
    createRepo(),
    balanceRepo,
    accountLogRepo,
    createRepo(),
    createRepo({
      findOne: jest.fn(async () => ({ configVal: '---' })),
    }),
    createRepo(),
    createRepo(),
    createRepo(),
    createRepo(),
    createRepo(),
    createRepo(),
    balanceLogRepo,
    {} as any,
    {} as any,
    modelsellCredentialService as any,
    modelsellContext as any,
  );
}

describe('UserBalanceService accounting', () => {
  it('does not read or mutate platform balances for Modelsell BYOK', async () => {
    const balance = createBalanceRepo({ userId: 9, packageId: 0, drawMjCount: 100 });
    const balanceLogRepo = createRepo();
    const context = {
      current: jest.fn().mockReturnValue({ ownerUserId: 9 }),
      enter: jest.fn(),
      shouldSkipPlatformBilling: jest.fn().mockReturnValue(true),
    };
    const service = createService(balance.repo, balanceLogRepo, createRepo(), { context });

    await service.validateBalanceForUser(9, 'mjDraw', 10);
    await service.deductFromBalance(9, 'mjDraw', 10, 10);

    expect(balance.repo.findOne).not.toHaveBeenCalled();
    expect(balance.repo.update).not.toHaveBeenCalled();
    expect(balanceLogRepo.save).not.toHaveBeenCalled();
  });

  it('deducts non-member mjDraw from drawMjCount and writes one ledger row', async () => {
    const balance = createBalanceRepo({ userId: 1, packageId: 0, drawMjCount: 100, memberDrawMjCount: 0, useDrawMjToken: 0 });
    const balanceLogRepo = createRepo({ save: jest.fn(async (row) => row) });
    const service = createService(balance.repo, balanceLogRepo);

    await service.deductFromBalance(1, 'mjDraw', 10, 10, { details: { relatedId: 'task_1', model: 'deepseek-v4-flash' } });

    expect(balance.state.drawMjCount).toBe(90);
    expect(balanceLogRepo.save).toHaveBeenCalledWith(expect.objectContaining({ amount: -10, balanceType: 'drawMjCount', relatedId: 'task_1' }));
  });

  it('deducts member mjDraw from memberDrawMjCount first', async () => {
    const balance = createBalanceRepo({ userId: 2, packageId: 7, drawMjCount: 100, memberDrawMjCount: 50, useDrawMjToken: 0 });
    const balanceLogRepo = createRepo({ save: jest.fn(async (row) => row) });
    const service = createService(balance.repo, balanceLogRepo);

    await service.deductFromBalance(2, 'mjDraw', 10, 10, { details: { relatedId: 'task_2', model: 'gpt-image-2' } });

    expect(balance.state.memberDrawMjCount).toBe(40);
    expect(balance.state.drawMjCount).toBe(100);
    expect(balanceLogRepo.save).toHaveBeenCalledWith(expect.objectContaining({ amount: -10, balanceType: 'memberDrawMjCount' }));
  });

  it('splits member mjDraw deduction across member and base balances when needed', async () => {
    const balance = createBalanceRepo({ userId: 3, packageId: 7, drawMjCount: 100, memberDrawMjCount: 3, useDrawMjToken: 0 });
    const balanceLogRepo = createRepo({ save: jest.fn(async (row) => row) });
    const service = createService(balance.repo, balanceLogRepo);

    await service.deductFromBalance(3, 'mjDraw', 10, 10, { details: { relatedId: 'task_3', model: 'nano-banana' } });

    expect(balance.state.memberDrawMjCount).toBe(0);
    expect(balance.state.drawMjCount).toBe(93);
    expect(balanceLogRepo.save).toHaveBeenCalledTimes(2);
    expect(balanceLogRepo.save).toHaveBeenNthCalledWith(1, expect.objectContaining({ amount: -3, balanceType: 'memberDrawMjCount', relatedId: 'task_3' }));
    expect(balanceLogRepo.save).toHaveBeenNthCalledWith(2, expect.objectContaining({ amount: -7, balanceType: 'drawMjCount', relatedId: 'task_3' }));
  });

  it('refunds split deductions back to the original balance fields and prevents duplicate refunds', async () => {
    const balance = createBalanceRepo({ userId: 4, packageId: 7, drawMjCount: 93, memberDrawMjCount: 0 });
    const existingLogs = [
      { id: 1, userId: 4, relatedId: 'task_4', amount: -3, balanceType: 'memberDrawMjCount', type: 'PAINT' },
      { id: 2, userId: 4, relatedId: 'task_4', amount: -7, balanceType: 'drawMjCount', type: 'PAINT' },
    ];
    const balanceLogRepo = createRepo({
      find: jest.fn(async (query) => {
        if (query?.where?.type === 'REFUND') return [];
        return existingLogs;
      }),
      save: jest.fn(async (row) => row),
    });
    const service = createService(balance.repo, balanceLogRepo);

    const refunded = await service.refundByRelatedId(4, 'task_4');

    expect(refunded).toBe(10);
    expect(balance.state.memberDrawMjCount).toBe(3);
    expect(balance.state.drawMjCount).toBe(100);
    expect(balanceLogRepo.save).toHaveBeenCalledWith(expect.objectContaining({ type: 'REFUND', amount: 3, balanceType: 'memberDrawMjCount' }));
    expect(balanceLogRepo.save).toHaveBeenCalledWith(expect.objectContaining({ type: 'REFUND', amount: 7, balanceType: 'drawMjCount' }));

    balanceLogRepo.find.mockImplementation(async (query) => {
      if (!Array.isArray(query.where)) return [...existingLogs, { id: 3, userId: 4, relatedId: 'task_4', amount: 10, type: 'REFUND' }];
      return existingLogs;
    });

    const secondRefund = await service.refundByRelatedId(4, 'task_4');

    expect(secondRefund).toBe(0);
    expect(balance.state.memberDrawMjCount).toBe(3);
    expect(balance.state.drawMjCount).toBe(100);
  });

  it('refunds multiple logs for the same balance field as a summed amount', async () => {
    const balance = createBalanceRepo({ userId: 6, packageId: 0, drawMjCount: 80 });
    const existingLogs = [
      { id: 1, userId: 6, relatedId: 'task_6', amount: -5, balanceType: 'drawMjCount', type: 'CHAT' },
      { id: 2, userId: 6, relatedId: 'task_6', amount: -15, balanceType: 'drawMjCount', type: 'CHAT' },
    ];
    const balanceLogRepo = createRepo({
      find: jest.fn(async (query) => {
        if (query?.where?.type === 'REFUND') return [];
        return existingLogs;
      }),
      save: jest.fn(async (row) => row),
    });
    const service = createService(balance.repo, balanceLogRepo);

    const refunded = await service.refundByRelatedId(6, 'task_6');

    expect(refunded).toBe(20);
    expect(balance.state.drawMjCount).toBe(100);
    expect(balanceLogRepo.save).toHaveBeenCalledWith(expect.objectContaining({ type: 'REFUND', amount: 20, balanceType: 'drawMjCount' }));
  });

  it('settles the sum of split precharges and releases a difference to the original bucket', async () => {
    const balance = createBalanceRepo({ id: 9, userId: 9, packageId: 1, memberDrawMjCount: 0, drawMjCount: 22 });
    const debits = [
      { id: 1, userId: 9, operatorId: 9, relatedId: 'video_2', amount: -3, type: 'VIDEO', balanceType: 'memberDrawMjCount' },
      { id: 2, userId: 9, operatorId: 9, relatedId: 'video_2', amount: -8, type: 'VIDEO', balanceType: 'drawMjCount' },
    ];
    const ledger = createRepo({ find: jest.fn(async () => debits) });
    const service = createService(balance.repo, ledger);
    await service.settleTokenBilling(9, 'video_2', 6);
    expect(balance.state.drawMjCount).toBe(27);
    expect(balance.state.memberDrawMjCount).toBe(0);
    expect(ledger.update).toHaveBeenCalledWith(2, { amount: -3 });
    expect(ledger.save).toHaveBeenCalledWith(expect.objectContaining({ type: 'SETTLEMENT', amount: 0 }));
  });

  it('throws and writes no ledger rows when total balance is insufficient', async () => {
    const balance = createBalanceRepo({ userId: 5, packageId: 7, drawMjCount: 2, memberDrawMjCount: 3, useDrawMjToken: 0 });
    const balanceLogRepo = createRepo({ save: jest.fn(async (row) => row) });
    const service = createService(balance.repo, balanceLogRepo);

    await expect(service.deductFromBalance(5, 'mjDraw', 10, 10)).rejects.toBeInstanceOf(HttpException);

    expect(balance.state.memberDrawMjCount).toBe(3);
    expect(balance.state.drawMjCount).toBe(2);
    expect(balanceLogRepo.save).not.toHaveBeenCalled();
  });

  it('records legacy refunds without a fake 30 day validity period', async () => {
    const balance = createBalanceRepo({ userId: 7, packageId: 0, drawMjCount: 90 });
    const accountLogRepo = createRepo({ save: jest.fn(async (row) => row) });
    const service = createService(balance.repo, createRepo(), accountLogRepo);

    await service.refundToBalance(7, 'mjDraw', 10);

    expect(balance.state.drawMjCount).toBe(100);
    expect(accountLogRepo.save).toHaveBeenCalledWith(expect.objectContaining({ userId: 7, drawMjCount: 10, days: -1 }));
  });

  /* --- 以下为 model3 / model4 分档行为的回归基线 ---
     原有用例全部使用 mjDraw，未覆盖 model3/model4 与二者在使用量统计上的差异。
     这些用例锁定当前行为，供后续把计费档位从 model3/model4 二分改为
     按模型配置分档时做对照。 */

  it('deducts non-member model3 and bumps both token and call counters', async () => {
    const balance = createBalanceRepo({ userId: 11, packageId: 0, model3Count: 100, memberModel3Count: 0, useModel3Token: 0 });
    const balanceLogRepo = createRepo({ save: jest.fn(async (row) => row) });
    const service = createService(balance.repo, balanceLogRepo);

    await service.deductFromBalance(11, 'model3', 10, 250, { details: { relatedId: 'chat_11' } });

    expect(balance.state.model3Count).toBe(90);
    expect(balance.state.useModel3Token).toBe(250);
    expect(balance.state.useModel3Count).toBe(1);
    expect(balanceLogRepo.save).toHaveBeenCalledWith(expect.objectContaining({ amount: -10, balanceType: 'model3Count' }));
  });

  it('deducts non-member model4 and bumps the model4 counters only', async () => {
    const balance = createBalanceRepo({ userId: 12, packageId: 0, model4Count: 80, memberModel4Count: 0, useModel4Token: 0 });
    const balanceLogRepo = createRepo({ save: jest.fn(async (row) => row) });
    const service = createService(balance.repo, balanceLogRepo);

    await service.deductFromBalance(12, 'model4', 5, 700, { details: { relatedId: 'chat_12' } });

    expect(balance.state.model4Count).toBe(75);
    expect(balance.state.useModel4Token).toBe(700);
    expect(balance.state.useModel4Count).toBe(1);
    expect(balance.state.useModel3Count).toBeUndefined();
  });

  it('does not bump call counters for mjDraw', async () => {
    const balance = createBalanceRepo({ userId: 13, packageId: 0, drawMjCount: 50, memberDrawMjCount: 0, useDrawMjToken: 0 });
    const balanceLogRepo = createRepo({ save: jest.fn(async (row) => row) });
    const service = createService(balance.repo, balanceLogRepo);

    await service.deductFromBalance(13, 'mjDraw', 4, 4, { details: { relatedId: 'mj_13' } });

    expect(balance.state.useDrawMjToken).toBe(4);
    expect(balance.state.useModel3Count).toBeUndefined();
    expect(balance.state.useModel4Count).toBeUndefined();
  });

  it('splits member model4 deduction across member and base balances', async () => {
    const balance = createBalanceRepo({ userId: 14, packageId: 7, model4Count: 100, memberModel4Count: 3, useModel4Token: 0 });
    const balanceLogRepo = createRepo({ save: jest.fn(async (row) => row) });
    const service = createService(balance.repo, balanceLogRepo);

    await service.deductFromBalance(14, 'model4', 10, 10, { details: { relatedId: 'chat_14' } });

    expect(balance.state.memberModel4Count).toBe(0);
    expect(balance.state.model4Count).toBe(93);
    expect(balanceLogRepo.save).toHaveBeenCalledTimes(2);
    expect(balanceLogRepo.save).toHaveBeenNthCalledWith(1, expect.objectContaining({ amount: -3, balanceType: 'memberModel4Count' }));
    expect(balanceLogRepo.save).toHaveBeenNthCalledWith(2, expect.objectContaining({ amount: -7, balanceType: 'model4Count' }));
  });

  it('falls back entirely to the base balance when a member has no member quota left', async () => {
    const balance = createBalanceRepo({ userId: 15, packageId: 7, model3Count: 40, memberModel3Count: 0, useModel3Token: 0 });
    const balanceLogRepo = createRepo({ save: jest.fn(async (row) => row) });
    const service = createService(balance.repo, balanceLogRepo);

    await service.deductFromBalance(15, 'model3', 6, 6, { details: { relatedId: 'chat_15' } });

    expect(balance.state.model3Count).toBe(34);
    expect(balanceLogRepo.save).toHaveBeenCalledTimes(1);
    expect(balanceLogRepo.save).toHaveBeenCalledWith(expect.objectContaining({ balanceType: 'model3Count' }));
  });

  it('rejects a non-member deduction when the base balance alone is insufficient', async () => {
    const balance = createBalanceRepo({ userId: 16, packageId: 0, model3Count: 2, memberModel3Count: 999, useModel3Token: 0 });
    const balanceLogRepo = createRepo({ save: jest.fn(async (row) => row) });
    const service = createService(balance.repo, balanceLogRepo);

    /* 非会员不看会员额度，即便 memberModel3Count 充足也必须失败 */
    await expect(service.deductFromBalance(16, 'model3', 10, 10, {})).rejects.toBeInstanceOf(HttpException);
    expect(balance.state.model3Count).toBe(2);
    expect(balanceLogRepo.save).not.toHaveBeenCalled();
  });

  it('rejects an unknown deduction type', async () => {
    const balance = createBalanceRepo({ userId: 17, packageId: 0, model3Count: 100 });
    const balanceLogRepo = createRepo({ save: jest.fn(async (row) => row) });
    const service = createService(balance.repo, balanceLogRepo);

    await expect(service.deductFromBalance(17, 'model5' as any, 1, 1, {})).rejects.toBeInstanceOf(HttpException);
    expect(balanceLogRepo.save).not.toHaveBeenCalled();
  });

  it('rejects non-positive or non-numeric deduction amounts', async () => {
    const balance = createBalanceRepo({ userId: 18, packageId: 0, model3Count: 100, useModel3Token: 0 });
    const balanceLogRepo = createRepo({ save: jest.fn(async (row) => row) });
    const service = createService(balance.repo, balanceLogRepo);

    await expect(service.deductFromBalance(18, 'model3', 0, 0, {})).rejects.toBeInstanceOf(HttpException);
    await expect(service.deductFromBalance(18, 'model3', -5, 0, {})).rejects.toBeInstanceOf(HttpException);
    await expect(service.deductFromBalance(18, 'model3', 'abc' as any, 0, {})).rejects.toBeInstanceOf(HttpException);
    expect(balance.state.model3Count).toBe(100);
    expect(balanceLogRepo.save).not.toHaveBeenCalled();
  });
});

it('reports local credit failures without marketing and distinguishes missing billing settings', async () => {
  const { repo } = createBalanceRepo({ userId: 7, packageId: 0, drawMjCount: 5 });
  const service = createService(repo, createRepo());
  await expect(service.validateBalanceForUser(7, 'mjDraw', 6)).rejects.toMatchObject({ status: 402, message: '可用积分不足' });
  await expect(service.validateBalance({ user: { id: 7 } }, 'mjDraw', 6)).rejects.toMatchObject({ status: 402, message: '可用积分不足' });
  await expect(service.validateBalanceForUser(7, '', 1)).rejects.toMatchObject({ status: 400 });
});

it('does not load or initialize local credits when reading a KM session', async () => {
  const { repo } = createBalanceRepo({ userId: 7, packageId: 0, drawMjCount: 15 });
  const service = createService(repo, createRepo());
  await kmContext.run({ owner: 7 } as any, async () => {
    expect(await service.queryUserBalance(7)).toEqual({});
    expect(repo.findOne).not.toHaveBeenCalled();
    await expect(service.validateBalanceForUser(7, 'mjDraw', 1)).rejects.toMatchObject({ status: 403 });
    await expect(service.deductFromBalance(7, 'mjDraw', 1)).rejects.toMatchObject({ status: 403 });
    await service.refundToBalance(7, 'mjDraw', 1);
    expect(await service.refundByRelatedId(7, 'video_12')).toBe(0);
    await service.settleTokenBilling(7, 'video_12', 3);
    expect(repo.findOne).not.toHaveBeenCalled();
    expect(repo.update).not.toHaveBeenCalled();
  });
});

it('keeps an authorized KM media job off local billing and rejects mismatched owners', async () => {
  const { repo } = createBalanceRepo({ userId: 7, drawMjCount: 0 });
  const context = new ModelsellExecutionContext();
  const service = createService(repo, createRepo(), createRepo(), { context });
  const credential = { ownerUserId: 7, binding: 'job' } as any;
  await kmMediaContext.run(credential, () => context.run(credential, async () => {
    expect(await service.prepareBillingOwner(7)).toBe(true);
    await service.validateBalanceForUser(7, 'mjDraw', 1);
    await service.deductFromBalance(7, 'mjDraw', 1);
    await expect(service.prepareBillingOwner(8)).rejects.toMatchObject({ status: 403 });
  }));
  expect(repo.findOne).not.toHaveBeenCalled();
  expect(repo.update).not.toHaveBeenCalled();
});
