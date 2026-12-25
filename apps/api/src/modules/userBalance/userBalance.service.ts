import { hasKmBillingContext } from '../auth/km-billing';
import { kmContext, kmMediaContext } from '../auth/km-models';
import { SalesRecordsEntity } from '../sales/salesRecords.entity';
import { OrderEntity } from '../order/order.entity';
import Decimal from 'decimal.js';
import { GlobalConfigService } from './../globalConfig/globalConfig.service';
import { InjectRepository } from '@nestjs/typeorm';
import { BalanceEntity } from './balance.entity';
import { HttpException, HttpStatus, Injectable, Logger } from '@nestjs/common';
import { Between, EntityManager, In, LessThan, Repository } from 'typeorm';
import { RechargeType } from '@/common/constants/balance.constant';
import { AccountLogEntity } from './accountLog.entity';
import { Request } from 'express';
import { createRandomUid, hideString } from '@/common/utils';
import { ConfigEntity } from '../globalConfig/config.entity';
import { CramiPackageEntity } from '../crami/cramiPackage.entity';
import { UserBalanceEntity } from './userBalance.entity';
// import * as dayjs from 'dayjs';
import dayjs, { formatCreateOrUpdateDate, formatDate } from '@/common/utils/date';
import { UserEntity } from '../user/user.entity';
import { SalesUsersEntity } from '../sales/salesUsers.entity';
import { SalesService } from '../sales/sales.service';
import { WhiteListEntity } from '../chatgpt/whiteList.entity';
import { ChatLogEntity } from '../chatLog/chatLog.entity';
import { ChatGroupEntity } from '../chatGroup/chatGroup.entity';
import { MidjourneyEntity } from '../midjourney/midjourney.entity';
import { BalanceLogEntity } from './balanceLog.entity';
import { createSafeLogger } from '@/common/utils/safeLogger';
import { ModelsellCredentialService } from '../modelsell/modelsell-credential.service';
import { ModelsellExecutionContext } from '../modelsell/modelsell-context';

const balanceLogger = createSafeLogger('UserBalance');

interface LogInfo {
  userId: number;
  rechargeType: number;
  model3Count?: number;
  model4Count?: number;
  drawMjCount?: number;
  days?: number;
  pkgName?: string;
  extent?: string;
}

interface UserBalanceInfo {
  model3Count?: number;
  model4Count?: number;
  drawMjCount?: number;
}

interface BalanceKeys {
  memberKey: string;
  baseKey: string;
  useKey: string;
}

interface BalanceChange {
  balanceType: string;
  amount: number;
}

const BALANCE_CHANGE_KEYS = new Set([
  'memberModel3Count',
  'model3Count',
  'memberModel4Count',
  'model4Count',
  'memberDrawMjCount',
  'drawMjCount',
]);

@Injectable()
export class UserBalanceService {
  constructor(
    @InjectRepository(BalanceEntity)
    private readonly balanceEntity: Repository<BalanceEntity>,
    @InjectRepository(UserBalanceEntity)
    private readonly userBalanceEntity: Repository<UserBalanceEntity>,
    @InjectRepository(AccountLogEntity)
    private readonly accountLogEntity: Repository<AccountLogEntity>,
    @InjectRepository(CramiPackageEntity)
    private readonly cramiPackageEntity: Repository<CramiPackageEntity>,
    @InjectRepository(ConfigEntity)
    private readonly configEntity: Repository<ConfigEntity>,
    @InjectRepository(UserEntity)
    private readonly userEntity: Repository<UserEntity>,
    @InjectRepository(SalesUsersEntity)
    private readonly salesUsersEntity: Repository<SalesUsersEntity>,
    @InjectRepository(WhiteListEntity)
    private readonly whiteListEntity: Repository<WhiteListEntity>,
    @InjectRepository(ChatGroupEntity)
    private readonly chatGroupEntity: Repository<ChatGroupEntity>,
    @InjectRepository(ChatLogEntity)
    private readonly chatLogEntity: Repository<ChatLogEntity>,
    @InjectRepository(MidjourneyEntity)
    private readonly midjourneyEntity: Repository<MidjourneyEntity>,
    @InjectRepository(BalanceLogEntity)
    private readonly balanceLogEntity: Repository<BalanceLogEntity>,
    private readonly salesService: SalesService,
    private readonly globalConfigService: GlobalConfigService,
    private readonly modelsellCredentialService: ModelsellCredentialService,
    private readonly modelsellContext: ModelsellExecutionContext,
  ) { }

  private async lockAccount(manager: EntityManager, userId: number) {
    const owner = await manager.findOne(UserEntity, { where: { id: userId }, select: { id: true }, lock: { mode: 'pessimistic_write' } });
    if (!owner) throw new HttpException('账户不存在', HttpStatus.BAD_REQUEST);
  }

  private getBalanceKeys(type: string): BalanceKeys {
    if (type === 'model3') return { memberKey: 'memberModel3Count', baseKey: 'model3Count', useKey: 'useModel3Token' };
    if (type === 'model4') return { memberKey: 'memberModel4Count', baseKey: 'model4Count', useKey: 'useModel4Token' };
    if (type === 'mjDraw') return { memberKey: 'memberDrawMjCount', baseKey: 'drawMjCount', useKey: 'useDrawMjToken' };
    throw new HttpException('无法确定余额类型，操作失败！', HttpStatus.BAD_REQUEST);
  }

  private buildDeductionPlan(balance: any, deductionType: string, amount: number): BalanceChange[] {
    const { memberKey, baseKey } = this.getBalanceKeys(deductionType);
    const cost = Number(amount);
    const memberBalance = Number(balance[memberKey] || 0);
    const baseBalance = Number(balance[baseKey] || 0);
    if (!Number.isFinite(cost) || cost <= 0) {
      throw new HttpException('扣费金额异常！', HttpStatus.BAD_REQUEST);
    }
    if (balance.packageId) {
      const totalAvailable = memberBalance + baseBalance;
      if (totalAvailable < cost) {
        throw new HttpException('可用积分不足', HttpStatus.PAYMENT_REQUIRED);
      }
      const memberAmount = Math.min(memberBalance, cost);
      const baseAmount = cost - memberAmount;
      return [
        memberAmount > 0 ? { balanceType: memberKey, amount: memberAmount } : null,
        baseAmount > 0 ? { balanceType: baseKey, amount: baseAmount } : null,
      ].filter(Boolean) as BalanceChange[];
    }
    if (baseBalance < cost) {
      throw new HttpException('可用积分不足', HttpStatus.PAYMENT_REQUIRED);
    }
    return [{ balanceType: baseKey, amount: cost }];
  }

  private buildRemarkAndLogType(deductionType: string, details: any = {}, operatorId?: number, userId?: number) {
    let remark = '消费使用';
    let logType = deductionType;
    if (details) {
      const modelName = details.model || details.modelName || '未知模型';
      const lowerModelName = String(modelName).toLowerCase();

      if (details.logType) {
        logType = details.logType;
      } else if (details.appId) {
        logType = 'AGENT';
      } else if (['suno', 'chirp', 'music'].some((k) => lowerModelName.includes(k))) {
        logType = 'MUSIC';
      } else if (['midjourney', 'dall-e', 'mj', 'flux', 'seedream', 'qwen-image', 'gpt-image', 'nano-banana', 'kontext'].some((k) => lowerModelName.includes(k))) {
        logType = 'PAINT';
      } else if (['luma', 'runway', 'video', 'keling', 'pika', 'sora', 'veo', 'seedance', 'wan', 'vidu', 'minimax', 'hailuo', 'happyhorse'].some((k) => lowerModelName.includes(k))) {
        logType = 'VIDEO';
      } else {
        logType = 'CHAT';
      }

      let remarkPrefix = '';
      if (details.canvasId) {
        remarkPrefix = `【画布:${details.canvasName || '未命名'}】`;
      } else if (details.appId) {
        remarkPrefix = `【应用:${details.appName || '未命名'}】`;
      } else {
        const typePrefix: Record<string, string> = { PAINT: '【绘图】', VIDEO: '【视频】', MUSIC: '【音乐】', CHAT: '【对话】', AGENT: '【应用】' };
        remarkPrefix = typePrefix[logType] || '【对话】';
      }

      const operatorSuffix = operatorId && operatorId !== userId ? ' (团队成员操作)' : '';
      remark = details.remark || `${remarkPrefix}${modelName}${operatorSuffix}`;
      if (details.remark && operatorSuffix) {
        remark = `${remark}${operatorSuffix}`;
      }
    }
    return { remark, logType };
  }

  private async applyBalanceIncrements(manager: EntityManager, userId: number, changes: BalanceChange[]) {
    const patch = changes.reduce((acc, item) => {
      acc[item.balanceType] = () => `COALESCE(${item.balanceType}, 0) + ${Number(item.amount)}`;
      return acc;
    }, {});
    const wallet = await manager.findOne(UserBalanceEntity, { where: { userId }, select: { id: true } });
    if (!wallet) throw new HttpException('缺失付款账户', HttpStatus.CONFLICT);
    const result = await manager.update(UserBalanceEntity, wallet.id, patch);
    if (result.affected === 0) {
      throw new HttpException('余额更新失败！', HttpStatus.BAD_REQUEST);
    }
  }

  private sumBalanceChanges(changes: BalanceChange[]): BalanceChange[] {
    const totals = new Map<string, number>();
    for (const item of changes) {
      if (!BALANCE_CHANGE_KEYS.has(item.balanceType)) {
        throw new HttpException('无法确定余额类型，操作失败！', HttpStatus.BAD_REQUEST);
      }
      const amount = Number(item.amount);
      if (!Number.isFinite(amount) || amount <= 0) {
        throw new HttpException('余额变动金额异常！', HttpStatus.BAD_REQUEST);
      }
      totals.set(item.balanceType, (totals.get(item.balanceType) || 0) + amount);
    }
    return Array.from(totals.entries()).map(([balanceType, amount]) => ({ balanceType, amount }));
  }

  /* 新注册用户赠送消费 */
  async addBalanceToNewUser(userId: number, invitedId: number) {
    try {
      return await this.userBalanceEntity.manager.transaction(async manager => {
        for (const id of [...new Set([userId, invitedId].filter(Boolean))].sort((a, b) => a - b)) await this.lockAccount(manager, id);
        if (await manager.findOne(AccountLogEntity, { where: { userId, rechargeType: RechargeType.REG_GIFT } })) return;
        // TODO 直接从globalConfig中获取配置
        const registerConfigs = await manager.find(ConfigEntity, {
          where: {
            configKey: In([
              'registerSendStatus', // 开启注册赠送
              'registerSendModel3Count', // 注册赠送模型3聊天次数
              'registerSendModel4Count', // 注册赠送模型4聊天次数
              'registerSendDrawMjCount', // 注册赠送MJ绘画次数
              'firstRegisterSendStatus', // 开启优先注册赠送
              'firstRegisterSendRank', // 优先注册赠送名次
              'firstRregisterSendModel3Count', // 优先注册赠送模型3聊天次数
              'firstRregisterSendModel4Count', // 优先注册赠送模型4聊天次数
              'firstRregisterSendDrawMjCount', // 优先注册赠送MJ绘画次数
              'inviteSendStatus', // 开启邀请赠送
              'inviteGiveSendModel3Count', // 邀请赠送模型3聊天次数
              'inviteGiveSendModel4Count', // 邀请赠送模型4聊天次数
              'inviteGiveSendDrawMjCount', // 邀请赠送MJ绘画次数
              'invitedGuestSendModel3Count', // 被邀请人赠送模型3聊天次数
              'invitedGuestSendDrawMjCount', // 被邀请人赠送模型4聊天次数
              'invitedGuestSendModel4Count', // 被邀请人赠送MJ绘画次数
            ]),
          },
        });
        const configMap: any = registerConfigs.reduce((pre, cur: any) => {
          const num = Number(cur.configVal);
          const n = Number.isInteger(num) && num > 0 ? num : 0;
          pre[cur.configKey] = n;
          return pre;
        }, {});
        let model3Count = 0;
        let model4Count = 0;
        let drawMjCount = 0;

        /* 开启注册增送 */
        if (configMap.registerSendStatus === 1) {
          model3Count = model3Count + configMap.registerSendModel3Count;
          model4Count = model4Count + configMap.registerSendModel4Count;
          drawMjCount = drawMjCount + configMap.registerSendDrawMjCount;
        }

        /* 开启优先注册赠送并且在赠送范围内 */
        if (configMap.registerSendStatus === 1 && configMap.firstRegisterSendStatus === 1 && userId <= configMap.firstRegisterSendRank) {
          model3Count = model3Count + configMap.firstRregisterSendModel3Count;
          model4Count = model4Count + configMap.firstRregisterSendModel4Count;
          drawMjCount = drawMjCount + configMap.firstRregisterSendDrawMjCount;
        }

        /* 受邀人注册赠送日志 */
        await this.saveRecordRechargeLog({ userId, rechargeType: RechargeType.REG_GIFT, model3Count, drawMjCount, model4Count });
        /* 如果有被邀请人 */
        if (invitedId && invitedId !== userId) {
          /* 如果开启邀请赠送 */
          if (Number(configMap.inviteSendStatus) === 1) {
            /* 被邀请人赠送 10次余额+1次绘画  */
            model3Count = model3Count + Number(configMap.invitedGuestSendModel3Count);
            model4Count = model4Count + Number(configMap.invitedGuestSendModel4Count);
            drawMjCount = drawMjCount + Number(configMap.invitedGuestSendDrawMjCount);
            /* 受邀人填写验证码的赠送 */
            await this.saveRecordRechargeLog({
              userId,
              rechargeType: RechargeType.INVITE_GIFT,
              model3Count: configMap.invitedGuestSendModel3Count,
              model4Count: configMap.invitedGuestSendModel4Count,
              drawMjCount: configMap.invitedGuestSendDrawMjCount,
            }, manager);

            /* 邀请人赠送30次余额加3次绘画  充值 */
            await this.addBalanceToUser(invitedId, {
              model3Count: configMap.inviteGiveSendModel3Count,
              model4Count: configMap.inviteGiveSendModel4Count,
              drawMjCount: configMap.inviteGiveSendDrawMjCount,
            }, -1, manager);
            /* 邀请人充值日志 */
            await this.saveRecordRechargeLog({
              userId: invitedId,
              rechargeType: RechargeType.REFER_GIFT,
              model3Count: configMap.inviteGiveSendModel3Count,
              model4Count: configMap.inviteGiveSendModel4Count,
              drawMjCount: configMap.inviteGiveSendDrawMjCount,
            }, manager);
          }
        }
        /* 受邀人初次注册 一次领取所有额度 */
        await this.addBalanceToUser(userId, { model3Count, model4Count, drawMjCount }, -1, manager);
      });
    } catch (error) {
      console.log('error: ', error);
      throw new HttpException('注册赠送失败,请联系管理员！', HttpStatus.BAD_REQUEST);
    }
  }

  /* 检查余额 */
  async validateBalance(req, type, amount) {
    return this.validateBalanceForUser(Number(req.user.id), type, amount);
  }

  async validateBalanceForUser(userId: number, type: string, amount: number) {
    await this.activateModelsellOwner(userId);
    if (this.modelsellContext.shouldSkipPlatformBilling(userId)) return { billingSource: 'modelsell_byok', skipped: true } as any;
    const { memberKey, baseKey } = this.getBalanceKeys(type);
    const info = await this.userBalanceEntity.findOne({ where: { userId } }) || await this.createBaseUserBalance(userId);
    if (!info) throw new HttpException('查询当前用户余额失败！', HttpStatus.BAD_REQUEST);
    const available = Number(info[baseKey] || 0) + (info.packageId ? Number(info[memberKey] || 0) : 0);
    if (available < amount) throw new HttpException('可用积分不足', HttpStatus.PAYMENT_REQUIRED);
    return info;
  }

  async prepareBillingOwner(userId: number): Promise<boolean> {
    await this.activateModelsellOwner(userId);
    return this.modelsellContext.shouldSkipPlatformBilling(userId);
  }

  /* 消费  UseAmount是使用的token */
  async deductFromBalance(userId, deductionType = 'mjDraw', amount, UseAmount = 0, extraParams: { operatorId?: number; details?: any } = {}) {
    await this.activateModelsellOwner(Number(userId));
    if (this.modelsellContext.shouldSkipPlatformBilling(Number(userId))) return;
    balanceLogger.debug('deduct_started', { userId, deductionType, amount, useAmount: UseAmount });

    await this.userBalanceEntity.manager.transaction(async manager => {
      await this.lockAccount(manager, Number(userId));
      const b = await manager.findOne(UserBalanceEntity, { where: { userId } });
      balanceLogger.debug('deduct_balance_loaded', {
        userId,
        packageId: b?.packageId,
        memberModel3Count: b?.memberModel3Count,
        memberModel4Count: b?.memberModel4Count,
        memberDrawMjCount: b?.memberDrawMjCount,
        model3Count: b?.model3Count,
        model4Count: b?.model4Count,
        drawMjCount: b?.drawMjCount,
      });
      if (!b) {
        throw new HttpException('缺失当前用户账户记录！', HttpStatus.BAD_REQUEST);
      }
      const { useKey } = this.getBalanceKeys(deductionType);
      const deductionPlan = this.buildDeductionPlan(b, deductionType, Number(amount));
      b[useKey] = b[useKey] || 0;

      /* 记录修改使用的token */
      const updateBalance = deductionPlan.reduce((acc, item) => {
        acc[item.balanceType] = Number(b[item.balanceType] || 0) - Number(item.amount);
        return acc;
      }, { [useKey]: Number(b[useKey]) + Number(UseAmount) });
      balanceLogger.debug('deduct_update', { userId, updateBalance });
      /* 记录修改使用的次数 mj不需要 */
      useKey === 'useModel3Token' && (updateBalance['useModel3Count'] = (b['useModel3Count'] || 0) + 1);
      useKey === 'useModel4Token' && (updateBalance['useModel4Count'] = (b['useModel4Count'] || 0) + 1);

      try {
        const result = await manager.update(UserBalanceEntity, b.id, updateBalance);
        if (result.affected === 0) {
          throw new HttpException('消费余额失败！', HttpStatus.BAD_REQUEST);
        }

        const { operatorId, details } = extraParams;
        const { remark, logType } = this.buildRemarkAndLogType(deductionType, details, operatorId, userId);
        for (const item of deductionPlan) {
          await manager.save(BalanceLogEntity, {
            userId,
            type: logType,
            amount: -item.amount,
            balanceType: item.balanceType,
            remark,
            operatorId: operatorId || userId,
            relatedId: details?.relatedId || details?.canvasId || details?.appId || null,
            relatedName: details?.relatedName || details?.canvasName || details?.appName || null,
            canvasId: details?.canvasId || null,
            model: details?.model || details?.modelName || null,
          });
        }

        balanceLogger.debug('deduct_completed', { userId, amount, plan: deductionPlan });
      } catch (error) {
        balanceLogger.error('deduct_failed', error, { userId, deductionType, amount, useAmount: UseAmount });
        throw new HttpException('消费余额失败！', HttpStatus.BAD_REQUEST);
      }
    });
  }

  /* 查询用户余额 */
  async queryUserBalance(userId: number) {
    if (hasKmBillingContext()) return {};
    try {
      const res: any = await this.userBalanceEntity.findOne({
        where: { userId },
        select: { packageId: true, model3Count: true, model4Count: true, drawMjCount: true, memberModel3Count: true, memberModel4Count: true, memberDrawMjCount: true, useModel3Count: true, useModel4Count: true, useModel3Token: true, useModel4Token: true, useDrawMjToken: true, expirationTime: true },
      });
      if (!res) {
        const user = await this.createBaseUserBalance(userId);
        if (user) {
          return await this.queryUserBalance(userId);
        } else {
          throw new HttpException('查询当前用户余额失败！', HttpStatus.BAD_REQUEST);
        }
      }
      res.sumModel3Count = res.packageId ? res.model3Count + res.memberModel3Count : res.model3Count;
      res.sumModel4Count = res.packageId ? res.model4Count + res.memberModel4Count : res.model4Count;
      res.sumDrawMjCount = res.packageId ? res.drawMjCount + res.memberDrawMjCount : res.drawMjCount;
      res.expirationTime = res.expirationTime ? formatDate(res.expirationTime, 'YYYY-MM-DD') : null;
      return res;
    } catch (error) {
      console.log('error: ', error);
    }
  }

  /* 记录充值日志 */
  async saveRecordRechargeLog(logInfo: LogInfo, manager?: EntityManager) {
    const { userId, rechargeType, model3Count, model4Count, drawMjCount, days = -1, pkgName = '', extent = '' } = logInfo;
    if (!userId) {
      throw new HttpException('当前用户不存在,记录充值日志异常', HttpStatus.BAD_REQUEST);
    }
    const uid = createRandomUid();
    return (manager?.getRepository(AccountLogEntity) || this.accountLogEntity).save({ userId, rechargeType, model3Count, model4Count, drawMjCount, days, extent, uid, pkgName });
  }

  /* 创建一条基础的用户余额记录 */
  async createBaseUserBalance(userId: number, userBalanceInfo: UserBalanceInfo = {}) {
    return this.userBalanceEntity.manager.transaction(async manager => {
      await this.lockAccount(manager, userId);
      const existing = await manager.findOne(UserBalanceEntity, { where: { userId } });
      if (existing) return existing;
      const { model3Count = 0, model4Count = 0, drawMjCount = 0 } = userBalanceInfo;
      return manager.save(UserBalanceEntity, { userId, model3Count, model4Count, drawMjCount });
    });
  }

  /* 给用户增加固定次数额度 */
  async addBalanceToUser(userId, balance, days = -1, manager?: EntityManager) {
    if (!manager) return this.userBalanceEntity.manager.transaction(tx => this.addBalanceToUser(userId, balance, days, tx));
    await this.lockAccount(manager, userId);
    try {
      const userBalanceInfo = await manager.findOne(UserBalanceEntity, { where: { userId } })
        || await manager.save(UserBalanceEntity, { userId, model3Count: 0, model4Count: 0, drawMjCount: 0 });
      if (!userBalanceInfo) {
        throw new HttpException('查询用户账户信息失败！', HttpStatus.BAD_REQUEST);
      }
      const { model3Count, model4Count, drawMjCount, memberModel3Count, memberModel4Count, memberDrawMjCount } = userBalanceInfo;
      let params = {};
      /* 是否充值会员套餐 大于0的时间天数都属于套餐 */
      if (days > 0) {
        const { packageId } = balance;
        if (!packageId) {
          throw new HttpException('缺失当前套餐ID、充值失败！', HttpStatus.BAD_REQUEST);
        }
        const pkgInfo = balance.weight != null ? { weight: balance.weight } : await manager.findOne(CramiPackageEntity, { where: { id: packageId } });
        if (!pkgInfo) {
          throw new HttpException('当前套餐不存在！', HttpStatus.BAD_REQUEST);
        }
        const { weight } = pkgInfo; // 套餐的权重 = 会员等级
        /* 如果不是会员那么则直接充值进入并修改会员信息为会员身份 */
        if (!userBalanceInfo.packageId) {
          params = {
            memberModel3Count: balance.model3Count,
            memberModel4Count: balance.model4Count,
            memberDrawMjCount: balance.drawMjCount,
            expirationTime: dayjs()
              .add(days > 0 ? days : 0, 'day')
              .format('YYYY-MM-DD HH:mm:ss'),
            packageId: packageId,
          };
        } else {
          /* 我当前使用的套餐信息 */
          const curPackageInfo = await manager.findOne(CramiPackageEntity, { where: { id: userBalanceInfo.packageId } });
          /* 如果是会员则  充值更高或当前等级的套餐会进行时间覆盖充值余额叠加  充值低等级套餐只会叠加次数 不更新到期时间 */
          /* pkgLevel： 我当前的套餐等级 weight： 充值套餐的等级高于或等于当前套餐 则叠加时间并合并额度 */
          if (weight >= curPackageInfo.weight) {
            params = {
              memberModel3Count: memberModel3Count + balance.model3Count,
              memberModel4Count: memberModel4Count + balance.model4Count,
              memberDrawMjCount: memberDrawMjCount + balance.drawMjCount,
              expirationTime: dayjs(userBalanceInfo.expirationTime)
                .add(days > 0 ? days : 0, 'day')
                .format('YYYY-MM-DD HH:mm:ss'),
              packageId: packageId,
            };
          }
          /* 如果充值套餐小于当前套餐等级 只叠加次数 不延长时间 也不变更会员等级 */
          if (weight < curPackageInfo.weight) {
            params = {
              memberModel3Count: memberModel3Count + balance.model3Count,
              memberModel4Count: memberModel4Count + balance.model4Count,
              memberDrawMjCount: memberDrawMjCount + balance.drawMjCount,
            };
          }
        }
      }
      /* 充值不限时卡直接叠加 */
      if (days <= 0) {
        params = {
          model3Count: Number(model3Count || 0) + Number(balance.model3Count || 0),
          model4Count: Number(model4Count || 0) + Number(balance.model4Count || 0),
          drawMjCount: Number(drawMjCount || 0) + Number(balance.drawMjCount || 0),
        };
      }
      const result = await manager.update(UserBalanceEntity, userBalanceInfo.id, params);
      if (result.affected === 0) {
        throw new HttpException(`${userId}充值失败`, HttpStatus.BAD_REQUEST);
      }
    } catch (error) {
      console.log('error: ', error);
      throw new HttpException('用户充值失败！', HttpStatus.BAD_REQUEST);
    }
  }

  /* 支付成功给用户充值套餐 */
  async addBalanceToOrder(order: OrderEntity, manager: EntityManager) {
    const { userId, goodsId, count } = order;
    let snapshot = order.entitlement;
    if (!snapshot) {
      // Historical orders predate snapshots. A subsequently edited package requires reconciliation.
      const pkg = await manager.findOne(CramiPackageEntity, { where: { id: goodsId } });
      if (!pkg || !pkg.updatedAt || new Date(pkg.updatedAt) > new Date(order.createdAt)) {
        throw new HttpException('历史订单套餐发生变更，请核对权益', HttpStatus.CONFLICT);
      }
      snapshot = { ...pkg, merchant: '' };
    }
    if (!Number.isSafeInteger(count) || count < 1 || count > 999) throw new HttpException('订单数量异常', HttpStatus.CONFLICT);
    const { weight, name: pkgName } = snapshot;
    const amounts = [snapshot.model3Count, snapshot.model4Count, snapshot.drawMjCount].map(value => Number(value || 0) * count);
    const days = snapshot.days > 0 ? snapshot.days * count : -1;
    if (!amounts.every(value => Number.isSafeInteger(value) && value >= 0 && value <= 2147483647) || !Number.isSafeInteger(days)) {
      throw new HttpException('订单权益异常', HttpStatus.CONFLICT);
    }
    const [model3Count, model4Count, drawMjCount] = amounts;
    await this.addBalanceToUser(userId, { model3Count, model4Count, drawMjCount, packageId: goodsId, weight }, days, manager);
    await this.saveRecordRechargeLog({ userId, rechargeType: RechargeType.SCAN_PAY, model3Count, model4Count, drawMjCount, pkgName, days, extent: order.orderId }, manager);
    const buyer = await manager.findOne(UserEntity, { where: { id: userId }, select: { invitedBy: true } });
    if (!buyer?.invitedBy) return;
    const inviter = await manager.findOne(UserEntity, { where: { inviteCode: buyer.invitedBy }, select: { id: true } });
    if (!inviter || inviter.id === userId) return;
    await this.lockAccount(manager, inviter.id);
    let account = await manager.findOne(SalesUsersEntity, { where: { userId: inviter.id }, lock: { mode: 'pessimistic_write' } });
    if (!account) {
      const defaults = await this.globalConfigService.getConfigs(['salesBaseRatio', 'salesBaseTitle']);
      account = await manager.save(SalesUsersEntity, { userId: inviter.id, performanceRatio: Number(defaults.salesBaseRatio ?? 10),
        salesOutletName: defaults.salesBaseTitle || '新秀分销商', totalAmount: 0, distributionBalance: 0 });
    }
    const commission = new Decimal(order.total).times(account.performanceRatio).div(100).toDecimalPlaces(2);
    if (commission.isNegative() || commission.gt(order.total)) throw new HttpException('分销比例异常', HttpStatus.CONFLICT);
    await manager.save(SalesRecordsEntity, {
      inviterUserId: inviter.id, inviteeUserId: userId, orderId: String(order.id), orderPrice: order.total,
      commissionPercentage: account.performanceRatio, commissionAmount: commission.toNumber(),
    });
    await manager.update(SalesUsersEntity, account.id, {
      totalAmount: new Decimal(account.totalAmount).plus(commission).toNumber(),
      distributionBalance: new Decimal(account.distributionBalance).plus(commission).toNumber(),
    });
  }

  /* 查询用户充值日志 */
  async getRechargeLog(req: Request, params) {
    const { page = 1, size = 20 } = params;
    const { id } = req.user;
    const [rows, count] = await this.accountLogEntity.findAndCount({
      where: { userId: id },
      order: { id: 'DESC' },
      skip: (page - 1) * size,
      take: size,
    });
    rows.forEach((item: any) => {
      item.expireDateCn = item.days > 0 ? `${item.days}天` : '永久';
    });
    return { rows: formatCreateOrUpdateDate(rows), count };
  }

  /* 管理端查询用户账户变更记录 */
  async getAccountLog(req, params) {
    try {
      const { page = 1, size = 10, userId, rechargeType, packageId } = params;
      const { role } = req.user;
      const where: any = {};
      rechargeType && (where.rechargeType = rechargeType);
      where.userId = userId || LessThan(100000);
      packageId && (where.packageId = { $like: `%${packageId}%` });
      const [rows, count] = await this.accountLogEntity.findAndCount({
        where,
        order: { id: 'DESC' },
        skip: (page - 1) * size,
        take: size,
      });
      const userIds = rows.map((item: any) => item.userId);
      const userInfo = await this.userEntity.find({ where: { id: In(userIds) } });
      rows.forEach((item: any) => {
        const user = userInfo.find((user: any) => user.id === item.userId);
        item.username = user?.username;
        item.email = user?.email;
        item.phone = user?.phone;
        item.status = user?.status;
        item.avatar = user?.avatar;
      });
      if (role !== 'super') {
        rows.forEach((item: any) => {
          item.email = item.email ? hideString(item.email) : '';
          item.phone = item.phone ? hideString(item.phone) : '';
        });
      }
      return { rows, count };
    } catch (error) {
      console.log('error: ', error);
      throw new HttpException('查询用户账户失败！', HttpStatus.BAD_REQUEST);
    }
  }

  /* 通过用户id批量查询用户 */
  async queryUserBalanceByIds(ids: number[]) {
    return await this.userBalanceEntity.find({ where: { userId: In(ids) } });
  }

  //退费接口
  async refundToBalance(userId, deductionType, amount, UseAmount = 0) {
    if (hasKmBillingContext() || this.modelsellContext.shouldSkipPlatformBilling(Number(userId))) return;
    this.getBalanceKeys(deductionType);
    if (!Number.isSafeInteger(Number(amount)) || Number(amount) <= 0) throw new HttpException('退费金额异常', HttpStatus.BAD_REQUEST);
    await this.userBalanceEntity.manager.transaction(async manager => {
      await this.lockAccount(manager, Number(userId));
      const b = await manager.findOne(UserBalanceEntity, { where: { userId } });
      if (!b) {
        throw new HttpException('缺失当前用户账户记录！', HttpStatus.BAD_REQUEST);
      }
      /* 如果是会员 */
      const memberKey =
        deductionType === 'model3'
          ? 'memberModel3Count'
          : deductionType === 'model4'
            ? 'memberModel4Count'
            : deductionType === 'mjDraw'
              ? 'memberDrawMjCount'
              : null;
      /* 如果不是会员 */
      const baseKey =
        deductionType === 'model3' ? 'model3Count' : deductionType === 'model4' ? 'model4Count' : deductionType === 'mjDraw' ? 'drawMjCount' : null;
      /* 记录需要扣费的key */
      const updateKey = b.packageId && b[memberKey] < amount ? baseKey : b.packageId ? memberKey : baseKey;
      /* 记录修改使用的token */
      const updateBalance = {
        [updateKey]: Number(b[updateKey]) + Number(amount), // 将金额加回
      };

      const result = await manager.update(UserBalanceEntity, b.id, updateBalance);
      await this.saveRecordRechargeLog({
        userId,
        rechargeType: RechargeType.DRAW_FAIL_REFUND,
        model3Count: 0,
        drawMjCount: amount,
        days: -1,
        model4Count: 0,
      }, manager);
      if (result.affected === 0) {
        throw new HttpException('退费失败！', HttpStatus.BAD_REQUEST);
      }
    });
  }

  /**
   * 基于业务关联ID (relatedId) 精确退费
   * 通过 relatedId 反查扣费流水，获取实际扣除的金额并原样退回
   * @param userId 用户ID
   * @param relatedId 业务关联ID (如 luma_video.id)
   * @returns 退费金额，如果未找到流水则返回 0
   */
  private async relatedPayer(userId: number, relatedId: string): Promise<number | undefined> {
    // A team operator may initiate a refund for its billing owner.
    const debits = await this.balanceLogEntity.find({
      where: [
        { relatedId, userId, amount: LessThan(0) },
        { relatedId, operatorId: userId, amount: LessThan(0) },
      ],
      select: { userId: true },
    });
    const payers = new Set(debits.map(row => row.userId));
    if (payers.size > 1) throw new HttpException('流水所属账户不一致', HttpStatus.CONFLICT);
    return debits[0]?.userId;
  }

  async refundByRelatedId(userId: number, relatedId: string | number): Promise<number> {
    if (hasKmBillingContext() || this.modelsellContext.shouldSkipPlatformBilling(userId)) return 0;
    const rid = String(relatedId);
    const payer = await this.relatedPayer(userId, rid);
    if (!payer) return 0;
    return this.userBalanceEntity.manager.transaction(async manager => {
      await this.lockAccount(manager, payer);
      const rows = await manager.find(BalanceLogEntity, { where: { userId: payer, relatedId: rid }, order: { id: 'ASC' } });
      if (rows.some(row => row.type === 'REFUND')) return 0;
      const changes = this.sumBalanceChanges(rows.filter(row => Number(row.amount) < 0)
        .map(row => ({ balanceType: row.balanceType, amount: -Number(row.amount) })));
      if (!changes.length) return 0;
      await this.applyBalanceIncrements(manager, payer, changes);
      for (const change of changes) {
        await manager.save(BalanceLogEntity, { ...change, userId: payer, type: 'REFUND', remark: '任务失败退费', operatorId: userId, relatedId: rid });
      }
      return changes.reduce((sum, item) => sum + item.amount, 0);
    });
  }

  async settleTokenBilling(userId: number, relatedId: string, realCost: number): Promise<void> {
    if (hasKmBillingContext() || this.modelsellContext.shouldSkipPlatformBilling(userId)) return;
    if (!Number.isSafeInteger(realCost) || realCost < 0 || realCost > 2147483647) throw new HttpException('实耗无效', HttpStatus.BAD_REQUEST);
    const payer = await this.relatedPayer(userId, relatedId);
    if (!payer) return;
    await this.userBalanceEntity.manager.transaction(async manager => {
      await this.lockAccount(manager, payer);
      const rows = await manager.find(BalanceLogEntity, { where: { userId: payer, relatedId }, order: { id: 'ASC' } });
      if (rows.some(row => row.type === 'REFUND' || row.type === 'SETTLEMENT')) return;
      const debits = rows.filter(row => Number(row.amount) < 0);
      if (!debits.length) return;
      const balance = await manager.findOne(UserBalanceEntity, { where: { userId: payer } });
      if (!balance) throw new HttpException('缺失付款账户', HttpStatus.CONFLICT);
      const changes = this.sumBalanceChanges(debits.map(row => ({ balanceType: row.balanceType, amount: -Number(row.amount) })));
      let difference = realCost - changes.reduce((sum, item) => sum + item.amount, 0);
      if (difference < 0) {
        // Release the last bucket used first, preserving the original funding split.
        for (const row of [...debits].reverse()) {
          const released = Math.min(-difference, -Number(row.amount));
          if (!released) break;
          await this.applyBalanceIncrements(manager, payer, [{ balanceType: row.balanceType, amount: released }]);
          await manager.update(BalanceLogEntity, row.id, { amount: Number(row.amount) + released });
          difference += released;
        }
      } else if (difference > 0) {
        const type = debits[0].balanceType.toLowerCase();
        const keys = this.getBalanceKeys(type.includes('model3') ? 'model3' : type.includes('model4') ? 'model4' : 'mjDraw');
        if (!changes.every(item => [keys.memberKey, keys.baseKey].includes(item.balanceType))) throw new HttpException('预扣积分类型不一致', HttpStatus.CONFLICT);
        const member = balance.packageId ? Math.min(difference, Math.max(0, Number(balance[keys.memberKey] || 0))) : 0;
        // Usage has already been delivered. Carry any outstanding cost in the base balance.
        for (const [bucket, extra] of [[keys.memberKey, member], [keys.baseKey, difference - member]] as [string, number][]) {
          if (!extra) continue;
          await manager.update(UserBalanceEntity, balance.id, { [bucket]: Number(balance[bucket] || 0) - extra });
          await manager.save(BalanceLogEntity, { userId: payer, type: debits[0].type, relatedId, balanceType: bucket, amount: -extra, operatorId: userId, remark: '任务实耗补扣' });
        }
      }
      await manager.save(BalanceLogEntity, { userId: payer, type: 'SETTLEMENT', amount: 0, relatedId, operatorId: userId, remark: '任务实耗已结算' });
    });
  }

  private async activateModelsellOwner(userId: number): Promise<void> {
    const session = kmContext.getStore();
    const media = kmMediaContext.getStore();
    const current = this.modelsellContext.current();
    // KM media jobs keep their authorized billing owner even after leaving the HTTP request.
    if (session || media) {
      if (media?.ownerUserId !== userId || current?.ownerUserId !== userId || (session && session.owner !== userId)) {
        throw new HttpException('当前任务缺少有效的计费凭证', HttpStatus.FORBIDDEN);
      }
      return;
    }
    if (!Number.isFinite(userId) || userId <= 0) return;
    if (current?.ownerUserId === userId) return;
    this.modelsellContext.enter(await this.modelsellCredentialService.resolveEnabled(userId));
  }

  /**
   * 历史数据回填：从 remark 中解析画布名，关联 canvas 表回填 balance_log.canvasId
   * 仅需执行一次，由管理员调用
   */
  async backfillCanvasId(): Promise<{ updated: number; skipped: number }> {
    const logs = await this.balanceLogEntity
      .createQueryBuilder('bl')
      .where('bl.canvasId IS NULL')
      .andWhere("bl.remark LIKE '%画布%'")
      .select(['bl.id', 'bl.remark', 'bl.userId'])
      .getMany();

    Logger.log(`backfillCanvasId: 找到 ${logs.length} 条待回填记录`, 'UserBalanceService');

    let updated = 0;
    let skipped = 0;

    for (const log of logs) {
      try {
        // 兼容两种旧格式：【画布:名称】 和 [画布: 名称]
        const match =
          log.remark?.match(/【画布[:：]([^】]+)】/) ||
          log.remark?.match(/\[画布[：:]\s*([^\]]+)\]/);
        if (!match) { skipped++; continue; }
        const canvasName = match[1].trim();

        // 在该用户的 canvas 表中查找匹配的画布（含软删除的也查，避免遗漏）
        const canvas: any[] = await this.balanceLogEntity.manager.query(
          `SELECT canvasId FROM canvas WHERE title = ? AND userId = ? LIMIT 1`,
          [canvasName, log.userId],
        );
        if (!canvas?.length || !canvas[0]?.canvasId) { skipped++; continue; }

        await this.balanceLogEntity.update({ id: (log as any).id }, { canvasId: canvas[0].canvasId });
        updated++;
      } catch {
        skipped++;
      }
    }

    Logger.log(`backfillCanvasId 完成: 更新=${updated}, 跳过=${skipped}`, 'UserBalanceService');
    return { updated, skipped };
  }

  /* V1.5升级将旧版本余额并入到新表 */
  async upgradeBalance() {
    const users = await this.userEntity.find();
    if (!users.length) return;
    const upgradeStatus = await this.globalConfigService.getConfigs(['upgradeStatus']);
    if (!upgradeStatus) {
      await this.globalConfigService.setConfig({ settings: [{ configKey: 'upgradeStatus', configVal: '1' }] });
    } else {
      throw new HttpException('您已经升级过了、请勿重复操作！', HttpStatus.BAD_REQUEST);
    }
    users.forEach((user: any) => {
      const { id } = user;
      this.balanceEntity.findOne({ where: { userId: id } }).then((res) => {
        if (!res) return;
        this.writeOldBalanceToNewTable(id, res);
      });
    });
  }

  /* 将旧的数据整合写入新表 */
  async writeOldBalanceToNewTable(userId, balanceInfo) {
    const { balance = 0, usesLeft = 0, paintCount = 0, useTokens = 0, useChats = 0, usePaints = 0 } = balanceInfo;
    /* 查询Model4的使用情况 */
    const model4Info = await this.whiteListEntity.findOne({ where: { userId } });
    const newBalanceInfo = {
      userId,
      model3Count: Number(usesLeft),
      model4Count: model4Info?.count || 0,
      drawMjCount: Number(balance),
      useModel3Count: Number(useChats),
      useModel4Count: model4Info?.useCount || 0,
      useDrawMjCount: Number(usePaints),
      useModel3Token: Number(useTokens),
      useModel4Token: 0,
      useDrawMjToken: 0,
    };
    const userBalanceInfo = await this.userBalanceEntity.findOne({ where: { userId } });
    if (userBalanceInfo) {
      Logger.debug(`用户${userId}账户信息已经存在、迁移无效`, 'BalanceService');
    } else {
      this.userBalanceEntity
        .save(newBalanceInfo)
        .then((res) => {
          Logger.debug(`用户${userId}旧账户信息迁移成功`, 'BalanceService');
        })
        .catch((error) => {
          console.log('error: ', error);
          Logger.debug(`用户${userId}旧账户信息迁移失败`, 'BalanceService');
        });
    }
  }

  /* 算力使用汇总 (按项目/画布/操作人) */
  async getUsageSummary(req, params) {
    const { groupBy, period, operatorName, page = 1, size = 20 } = params;
    if (!['project', 'canvas', 'operator'].includes(groupBy)) {
      throw new HttpException('groupBy 参数无效', HttpStatus.BAD_REQUEST);
    }
    const userId = Number(req.user.id);
    const range = this.periodToDateRange(period);

    let operatorIds: number[] | null = null;
    if (operatorName) {
      const matchingUsers = await this.userEntity
        .createQueryBuilder('user')
        .where('user.username LIKE :name', { name: `%${operatorName}%` })
        .select(['user.id'])
        .getMany();
      operatorIds = matchingUsers.map((u) => u.id);
      if (operatorIds.length === 0) {
        return { rows: [], total: 0, summary: { totalCallCount: 0, totalAmount: 0 } };
      }
    }

    const pageNum = Number(page);
    const sizeNum = Number(size);

    if (groupBy === 'project') return this.summaryByProject(userId, range, operatorIds, pageNum, sizeNum);
    if (groupBy === 'canvas') return this.summaryByCanvas(userId, range, operatorIds, pageNum, sizeNum);
    return this.summaryByOperator(userId, range, operatorIds, pageNum, sizeNum);
  }

  private applySummaryFilters(qb: any, userId: number, range: { start: Date; end: Date } | null, operatorIds: number[] | null) {
    qb.where('bl.userId = :userId', { userId });
    if (range) {
      qb.andWhere('bl.createdAt BETWEEN :start AND :end', { start: range.start, end: range.end });
    }
    if (operatorIds && operatorIds.length) {
      qb.andWhere('bl.operatorId IN (:...operatorIds)', { operatorIds });
    }
    return qb;
  }

  private buildSummaryResult(allGroups: any[], pageRows: any[], rowMapper: (r: any) => any) {
    const total = allGroups.length;
    const totalCallCount = allGroups.reduce((s, r) => s + Number(r.callCount || 0), 0);
    const totalAmount = allGroups.reduce((s, r) => s + Number(r.totalAmount || 0), 0);
    return {
      rows: pageRows.map(rowMapper),
      total,
      summary: { totalCallCount, totalAmount },
    };
  }

  private async summaryByProject(userId: number, range: any, operatorIds: number[] | null, page: number, size: number) {
    // 查询有明确项目归属的消费（通过 canvasId → canvas → canvas_project 关联）
    const qb = this.balanceLogEntity
      .createQueryBuilder('bl')
      .leftJoin('canvas', 'c', 'c.canvasId = bl.canvasId AND c.deletedAt IS NULL')
      .leftJoin('canvas_project', 'cp', 'cp.id = c.canvasProjectId AND cp.deletedAt IS NULL');
    this.applySummaryFilters(qb, userId, range, operatorIds);
    qb.select('cp.id', 'key')
      .addSelect('cp.name', 'name')
      .addSelect('COUNT(*)', 'callCount')
      .addSelect('SUM(ABS(bl.amount))', 'totalAmount')
      .addSelect('MAX(bl.createdAt)', 'latestTime')
      .groupBy('cp.id')
      .addGroupBy('cp.name')
      .orderBy('latestTime', 'DESC');

    const allGroups = await qb.clone().getRawMany();

    // 将 cp.id 为 NULL 的行归为"未归类"
    const classified: any[] = [];
    let uncategorized = { key: '__uncategorized__', name: '未归类', callCount: 0, totalAmount: 0, latestTime: new Date(0) };
    for (const r of allGroups) {
      if (r.key) {
        classified.push(r);
      } else {
        uncategorized.callCount += Number(r.callCount || 0);
        uncategorized.totalAmount += Number(r.totalAmount || 0);
        const rTime = new Date(r.latestTime || 0);
        if (rTime > uncategorized.latestTime) {
          uncategorized.latestTime = rTime;
        }
      }
    }
    const merged = uncategorized.callCount > 0 ? [...classified, uncategorized] : classified;
    merged.sort((a, b) => new Date(b.latestTime || 0).getTime() - new Date(a.latestTime || 0).getTime());

    // 分页（在应用层分页，因为含兜底合并行）
    const total = merged.length;
    const totalCallCount = merged.reduce((s, r) => s + Number(r.callCount || 0), 0);
    const totalAmount = merged.reduce((s, r) => s + Number(r.totalAmount || 0), 0);
    const pageRows = merged.slice((page - 1) * size, page * size);

    return {
      rows: pageRows.map((r) => ({
        key: r.key,
        name: r.name || '未归类',
        callCount: Number(r.callCount),
        totalAmount: Number(r.totalAmount),
      })),
      total,
      summary: { totalCallCount, totalAmount },
    };
  }

  private async summaryByCanvas(userId: number, range: any, operatorIds: number[] | null, page: number, size: number) {
    // 查询有明确画布归属的消费
    const qb = this.balanceLogEntity
      .createQueryBuilder('bl')
      .leftJoin('canvas', 'c', 'c.canvasId = bl.canvasId AND c.deletedAt IS NULL')
      .leftJoin('canvas_project', 'cp', 'cp.id = c.canvasProjectId AND cp.deletedAt IS NULL');
    this.applySummaryFilters(qb, userId, range, operatorIds);
    qb.select('bl.canvasId', 'key')
      .addSelect('c.title', 'name')
      .addSelect('cp.name', 'extra')
      .addSelect('COUNT(*)', 'callCount')
      .addSelect('SUM(ABS(bl.amount))', 'totalAmount')
      .addSelect('MAX(bl.createdAt)', 'latestTime')
      .groupBy('bl.canvasId')
      .addGroupBy('c.title')
      .addGroupBy('cp.name')
      .orderBy('latestTime', 'DESC');

    const allGroups = await qb.clone().getRawMany();

    // 将 canvasId 为 NULL 的行归为"未归类"
    const classified: any[] = [];
    let uncategorized = { key: '__uncategorized__', name: '未归类', extra: '', callCount: 0, totalAmount: 0, latestTime: new Date(0) };
    for (const r of allGroups) {
      if (r.key) {
        classified.push(r);
      } else {
        uncategorized.callCount += Number(r.callCount || 0);
        uncategorized.totalAmount += Number(r.totalAmount || 0);
        const rTime = new Date(r.latestTime || 0);
        if (rTime > uncategorized.latestTime) {
          uncategorized.latestTime = rTime;
        }
      }
    }
    const merged = uncategorized.callCount > 0 ? [...classified, uncategorized] : classified;
    merged.sort((a, b) => new Date(b.latestTime || 0).getTime() - new Date(a.latestTime || 0).getTime());

    const total = merged.length;
    const totalCallCount = merged.reduce((s, r) => s + Number(r.callCount || 0), 0);
    const totalAmount = merged.reduce((s, r) => s + Number(r.totalAmount || 0), 0);
    const pageRows = merged.slice((page - 1) * size, page * size);

    return {
      rows: pageRows.map((r) => ({
        key: r.key,
        name: r.name || '未归类',
        extra: r.extra || '',
        callCount: Number(r.callCount),
        totalAmount: Number(r.totalAmount),
      })),
      total,
      summary: { totalCallCount, totalAmount },
    };
  }

  private async summaryByOperator(userId: number, range: any, operatorIds: number[] | null, page: number, size: number) {
    const qb = this.balanceLogEntity
      .createQueryBuilder('bl')
      .leftJoin(UserEntity, 'u', 'u.id = bl.operatorId');
    this.applySummaryFilters(qb, userId, range, operatorIds);
    qb.select('bl.operatorId', 'key')
      .addSelect('u.username', 'name')
      .addSelect('COUNT(*)', 'callCount')
      .addSelect('SUM(ABS(bl.amount))', 'totalAmount')
      .addSelect('MAX(bl.createdAt)', 'latestTime')
      .groupBy('bl.operatorId')
      .addGroupBy('u.username')
      .orderBy('latestTime', 'DESC');

    const allGroups = await qb.clone().getRawMany();
    qb.offset((page - 1) * size).limit(size);
    const pageRows = await qb.getRawMany();

    return this.buildSummaryResult(allGroups, pageRows, (r) => ({
      key: r.key,
      name: r.name || (r.key ? `用户#${r.key}` : '系统'),
      callCount: Number(r.callCount),
      totalAmount: Number(r.totalAmount),
    }));
  }

  /* 周期 -> 时间区间 (null 表示不限制) */
  private periodToDateRange(period?: string): { start: Date; end: Date } | null {
    if (!period || period === 'all') return null;
    const end = new Date();
    const start = new Date();
    switch (period) {
      case 'today':
        start.setHours(0, 0, 0, 0);
        break;
      case 'week': {
        const day = start.getDay() || 7; // 周日=0 → 7，周一为一周第一天
        start.setDate(start.getDate() - day + 1);
        start.setHours(0, 0, 0, 0);
        break;
      }
      case 'month':
        start.setDate(1);
        start.setHours(0, 0, 0, 0);
        break;
      default:
        return null;
    }
    return { start, end };
  }

  /* 查询算力使用流水 */
  async getUsageLog(req, params) {
    const { page = 1, size = 20, operatorName, period } = params;
    const { id } = req.user;
    Logger.debug(`getUsageLog userId: ${id}, page: ${page}, size: ${size}, operatorName: ${operatorName}, period: ${period}`, 'UserBalanceService');

    const where: any = { userId: Number(id) };

    // If filtering by operatorName, first find matching user IDs
    if (operatorName) {
      const matchingUsers = await this.userEntity
        .createQueryBuilder('user')
        .where('user.username LIKE :name', { name: `%${operatorName}%` })
        .select(['user.id'])
        .getMany();
      const matchingIds = matchingUsers.map((u) => u.id);
      if (matchingIds.length === 0) {
        return { rows: [], count: 0 };
      }
      where.operatorId = In(matchingIds);
    }

    const range = this.periodToDateRange(period);
    if (range) {
      where.createdAt = Between(range.start, range.end);
    }

    // 分页查询明细数据
    const [rows, count] = await this.balanceLogEntity.findAndCount({
      where,
      order: { createdAt: 'DESC' },
      skip: (page - 1) * size,
      take: size,
    });

    // Collect unique operatorIds to fetch usernames
    const operatorIds = [...new Set(rows.map((r) => r.operatorId).filter(Boolean))];
    const operators = operatorIds.length
      ? await this.userEntity.find({ where: { id: In(operatorIds) }, select: { id: true, username: true } })
      : [];

    const formatted = rows.map((r) => {
      const op = operators.find((u) => u.id === r.operatorId);
      return {
        ...r,
        operatorName: op?.username || '',
      };
    });

    // 同时计算全局汇总数据（不分页，与汇总维度 summary 格式一致）
    const summaryAgg = await this.balanceLogEntity
      .createQueryBuilder('bl')
      .where(where)
      .select('COUNT(*)', 'totalCallCount')
      .addSelect('SUM(ABS(bl.amount))', 'totalAmount')
      .getRawOne();
    const summary = {
      totalCallCount: Number(summaryAgg?.totalCallCount || 0),
      totalAmount: Number(summaryAgg?.totalAmount || 0),
    };

    Logger.debug(`getUsageLog result count: ${count}`, 'UserBalanceService');
    return { rows: formatCreateOrUpdateDate(formatted, 'YYYY-MM-DDTHH:mm:ss'), count, summary };
  }

  /* 导出算力使用流水 (不分页) */
  async exportUsageLog(req, params) {
    const { operatorName, period, mode, groupBy } = params;
    const { id } = req.user;

    // summary 模式：直接复用汇总查询，不分页
    if (mode === 'summary') {
      const summaryRes = await this.getUsageSummary(req, {
        groupBy,
        period,
        operatorName,
        page: 1,
        size: 100000,
      });
      return summaryRes.rows;
    }

    const where: any = { userId: Number(id) };

    if (operatorName) {
      const matchingUsers = await this.userEntity
        .createQueryBuilder('user')
        .where('user.username LIKE :name', { name: `%${operatorName}%` })
        .select(['user.id'])
        .getMany();
      const matchingIds = matchingUsers.map((u) => u.id);
      if (matchingIds.length === 0) {
        return [];
      }
      where.operatorId = In(matchingIds);
    }

    const range = this.periodToDateRange(period);
    if (range) {
      where.createdAt = Between(range.start, range.end);
    }

    const rows = await this.balanceLogEntity.find({
      where,
      order: { createdAt: 'DESC' },
      take: 10000, // safety limit
    });

    const operatorIds = [...new Set(rows.map((r) => r.operatorId).filter(Boolean))];
    const operators = operatorIds.length
      ? await this.userEntity.find({ where: { id: In(operatorIds) }, select: { id: true, username: true } })
      : [];

    return rows.map((r) => {
      const op = operators.find((u) => u.id === r.operatorId);
      return {
        ...r,
        operatorName: op?.username || '',
      };
    });
  }

  /* 管理端查询算力使用流水 */
  async getAdminUsageLog(req, params) {
    const { page = 1, size = 20, userId } = params;
    const where: any = {};
    if (userId) where.userId = Number(userId);

    const [rows, count] = await this.balanceLogEntity.findAndCount({
      where,
      order: { createdAt: 'DESC' },
      skip: (page - 1) * size,
      take: size,
    });

    // Fetch user info
    const userIds = [...new Set(rows.map((r) => r.userId))];
    const users = userIds.length ? await this.userEntity.find({ where: { id: In(userIds) }, select: { id: true, username: true, avatar: true, email: true } }) : [];

    const formatted = rows.map((r) => {
      const u = users.find((x) => x.id === r.userId);
      return {
        ...r,
        username: u?.username,
        avatar: u?.avatar,
        email: u?.email,
      };
    });

    return { rows: formatCreateOrUpdateDate(formatted, 'YYYY-MM-DDTHH:mm:ss'), count };
  }
}
