import { DEFAULT_SITE_NAME } from '@/common/constants/site.constant';
import { GlobalConfigService } from './../globalConfig/globalConfig.service';
import { UserStatusEnum, UserStatusErrMsg, DEFAULT_AVATAR } from './../../common/constants/user.constant';
import { MailerService } from '../mailer/mailer.service';
import { VerifycationEntity } from './../verification/verifycation.entity';
import { VerificationService } from './../verification/verification.service';
import { Injectable, HttpException, HttpStatus, Global } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource, UpdateResult, Not, Like, In, MoreThan } from 'typeorm';
import { UserRegisterDto } from '../auth/dto/authRegister.dto';
import { createHash, randomBytes } from 'crypto';
import { UserEntity } from './user.entity';
import * as bcrypt from 'bcryptjs';
import { VerificationEnum } from '@/common/constants/verification.constant';
import { UserBalanceService } from '../userBalance/userBalance.service';
import { UpdateUserDto } from './dto/updateUser.dto';
import { Request, Response } from 'express';
import {
  createRandomCode,
  formatCreateOrUpdateDate,
  generateRandomString,
  getClientIp,
  maskEmail,
  maskIpAddress,
} from '@/common/utils';
import { UserRechargeDto } from './dto/userRecharge.dto';
import { RechargeType } from '@/common/constants/balance.constant';
import { QueryAllUserDto } from './dto/queryAllUser.dto';
import { UpdateUserStatusDto } from './dto/updateUserStatus.dto';
import { ResetUserPassDto } from './dto/resetUserPass.dto';
import { ConfigEntity } from '../globalConfig/config.entity';
import { WhiteListEntity } from '../chatgpt/whiteList.entity';
import { UserRegisterByPhoneDto } from '../auth/dto/userRegisterByPhone.dto';
import { RetrieveUserDto } from './dto/retrieve.dto';
import { CramiPackageEntity } from '../crami/cramiPackage.entity';

@Injectable()
export class UserService {
  constructor(
    @InjectRepository(UserEntity)
    private readonly userEntity: Repository<UserEntity>,
    @InjectRepository(WhiteListEntity)
    private readonly whiteListEntity: Repository<WhiteListEntity>,
    private readonly connection: DataSource,
    private readonly verificationService: VerificationService,
    private readonly mailerService: MailerService,
    private readonly userBalanceService: UserBalanceService,
    private readonly globalConfigService: GlobalConfigService,
    @InjectRepository(ConfigEntity)
    private readonly configEntity: Repository<ConfigEntity>,
    @InjectRepository(CramiPackageEntity)
    private readonly cramiPackageEntity: Repository<CramiPackageEntity>,
  ) { }

  /* create and verify */
  async createUserAndVerifycation(user: UserRegisterDto, req: Request): Promise<UserEntity> {
    const email = user.email.trim().toLowerCase();
    const { username, password, invitedBy } = user;
    if (invitedBy && !(await this.userEntity.findOne({ where: { inviteCode: invitedBy } }))) {
      throw new HttpException('无效的邀请码', HttpStatus.BAD_REQUEST);
    }
    const existing = await this.userEntity.findOne({ where: [{ username }, { email }] });
    if (existing && (existing.email.toLowerCase() !== email || existing.status !== UserStatusEnum.PENDING)) {
      throw new HttpException('用户名或者邮箱已被注册', HttpStatus.BAD_REQUEST);
    }
    const settings = await this.globalConfigService.getConfigs(['isVerifyEmail']);
    const needsVerification = String(settings ?? '1') !== '0';
    if (existing && !needsVerification) throw new HttpException('请先完成待处理的账号验证', HttpStatus.CONFLICT);
    const passwordHash = await bcrypt.hash(password, 10);
    const account = existing || await this.userEntity.save({
      username: !username || username === email ? `用户${createRandomCode()}` : username,
      email, invitedBy, client: 'web', password: needsVerification ? null : passwordHash,
      status: needsVerification ? UserStatusEnum.PENDING : UserStatusEnum.ACTIVE, registerIp: getClientIp(req),
      avatar: DEFAULT_AVATAR,
    });
    if (needsVerification) await this.sendLocalEmailProof(account, req, passwordHash);
    else await this.rewardRegistration(account);
    return account;
  }

  async rewardRegistration(account: UserEntity) {
    const inviter = account.invitedBy ? await this.qureyUserInfoByInviteCode(account.invitedBy) : null;
    await this.userBalanceService.addBalanceToNewUser(account.id, inviter?.id);
  }

  async sendLocalEmailProof(account: UserEntity, req: Request, passwordHash?: string) {
    const cfg = await this.globalConfigService.getConfigs(['registerVerifyExpir', 'registerBaseUrl', 'registerVerifyEmailFrom', 'registerVerifyEmailTitle', 'registerVerifyEmailDesc']);
    const ttl = Math.max(60, Math.min(3600, Number(cfg.registerVerifyExpir) || 1800));
    const proof = await this.verificationService.createVerification(account, VerificationEnum.Registration, ttl);
    await this.verificationService.bindEmailBrowser(req, proof.id, ttl, passwordHash, account.sessionVersion || 0, account.status === UserStatusEnum.PENDING);
    await this.mailerService.sendRegistrationProof({
      to: account.email, subject: `来自${cfg.registerVerifyEmailFrom || DEFAULT_SITE_NAME}的邮箱验证`,
      context: { ...cfg, baseUrl: cfg.registerBaseUrl, code: proof.code, id: proof.id },
    });
  }

  async getSuper() {
    const user = await this.userEntity.findOne({ where: { role: 'super' } });
    return user;
  }

  /* 账号密码登录 */
  async verifyUserCredentials(user): Promise<UserEntity> {
    const { username, password, uid = 0, phone } = user;
    let u = null;

    /* 使用账户 ID 与密码登录 */
    if (uid > 0) {
      u = await this.userEntity.findOne({ where: { id: uid } });
      if (!u) {
        throw new HttpException('当前账户不存在！', HttpStatus.BAD_REQUEST);
      }
      if (!u.password || !bcrypt.compareSync(password, u.password)) {
        throw new HttpException('当前密码错误！', HttpStatus.BAD_REQUEST);
      }
    }

    /* 邮箱登录的 */
    if (username && password) {
      const where: any = [{ username }, { email: username }];
      u = await this.userEntity.findOne({ where: where });
      if (!u) {
        throw new HttpException('当前账户不存在！', HttpStatus.BAD_REQUEST);
      }
      if (!u.password || !bcrypt.compareSync(password, u.password)) {
        throw new HttpException('当前密码错误！', HttpStatus.BAD_REQUEST);
      }
    }

    /* 手机号登录的 */
    if (phone && password) {
      const where: any = [{ phone }];
      u = await this.userEntity.findOne({ where: where });
      if (!u) {
        throw new HttpException('当前账户不存在！', HttpStatus.BAD_REQUEST);
      }
      if (!u.password || !bcrypt.compareSync(password, u.password)) {
        throw new HttpException('当前密码错误！', HttpStatus.BAD_REQUEST);
      }
    }

    if (!u) {
      throw new HttpException('当前账户不存在！', HttpStatus.BAD_REQUEST);
    }
    if (u.status !== UserStatusEnum.ACTIVE && u.status !== UserStatusEnum.PENDING) {
      throw new HttpException(UserStatusErrMsg[u.status], HttpStatus.BAD_REQUEST);
    }

    return u;
  }

  async verifyUserPassword(userId, password) {
    const u = await this.userEntity.findOne({ where: { id: userId } });
    return bcrypt.compareSync(password, u.password);
  }

  async updateUserStatus(id: number, status: UserStatusEnum) {
    const u: UpdateResult = await this.userEntity.update({ id }, { status });
    return u.affected > 0;
  }

  async getUserStatus(id: number): Promise<number> {
    const u: UserEntity = await this.userEntity.findOne({ where: { id } });
    return u.status;
  }

  async queryUserInfoById(id: number): Promise<UserEntity> {
    return await this.userEntity.findOne({ where: { id } });
  }

  async queryOneUserInfo(userId: number): Promise<UserEntity> {
    return await this.userEntity.findOne({ where: { id: userId } });
  }

  /* 检查用户状态 */
  async checkUserStatus(user) {
    const { id: userId } = user;
    const u = await this.userEntity.findOne({ where: { id: userId } });
    if (!u) {
      throw new HttpException('当前用户信息失效、请重新登录！', HttpStatus.UNAUTHORIZED);
    }
    if (u.status === UserStatusEnum.BLACKLISTED) {
      throw new HttpException('您的账户已被永久加入黑名单、如有疑问、请联系管理员！', HttpStatus.BAD_REQUEST);
    }
    if (u.status === UserStatusEnum.LOCKED) {
      throw new HttpException('您的账户已被封禁、如有疑问、请联系管理员！', HttpStatus.BAD_REQUEST);
    }
  }

  // /logo.svg is the placeholder stored on accounts without an uploaded avatar.
  private async applyDefaultAvatar(profiles: { avatar?: string }[]) {
    const defaults = profiles.filter(profile => !profile.avatar?.trim() || profile.avatar === DEFAULT_AVATAR);
    if (!defaults.length) return;
    const configured = await this.globalConfigService.getConfigs(['userDefautlAvatar']);
    const avatar = configured?.trim() || DEFAULT_AVATAR;
    for (const profile of defaults) profile.avatar = avatar;
  }

  /* 获取用户基础信息 */
  async getUserInfo(userId: number) {
    const userInfo: any = await this.userEntity.findOne({
      where: { id: userId },
      select: { username: true, avatar: true, role: true, email: true, sign: true, inviteCode: true, openId: true, consecutiveDays: true, phone: true, password: true, status: true },
    });
    if (!userInfo) {
      throw new HttpException('当前用户信息失效、请重新登录！', HttpStatus.UNAUTHORIZED);
    }
    const { openId, password, ...profile } = userInfo;
    await this.applyDefaultAvatar([profile]);
    const userBalance = await this.userBalanceService.queryUserBalance(userId);
    return {
      userInfo: {
        ...profile,
        canUseWechatJsapiPay: typeof openId === 'string' && !!openId.trim(),
        pwdIsNull: password == null,
      },
      userBalance: { ...userBalance },
    };
  }

  /* 获取用户信息 */
  async getUserById(id: number) {
    return await this.userEntity.findOne({ where: { id } });
  }

  /* 修改用户信息 */
  async updateInfo(body: UpdateUserDto, req: Request) {
    const { id } = req.user;

    const u = await this.userEntity.findOne({ where: { id } });
    if (!u) {
      throw new HttpException('当前用户不存在！', HttpStatus.BAD_REQUEST);
    }
    if (body.username && u.username === body.username) {
      throw new HttpException('没有变更，无需更改！', HttpStatus.BAD_REQUEST);
    }

    if (body.username) {
      const u = await this.userEntity.findOne({ where: { username: body.username, id: Not(id) } });
      if (u) {
        throw new HttpException('用户名已存在！', HttpStatus.BAD_REQUEST);
      }
    }
    const changes: UpdateUserDto = {};
    if (body.username !== undefined) changes.username = body.username;
    if (body.avatar !== undefined) changes.avatar = body.avatar;
    if (!Object.keys(changes).length) throw new HttpException('没有可修改的资料', HttpStatus.BAD_REQUEST);
    const r = await this.userEntity.update({ id }, changes);
    if (r.affected <= 0) {
      throw new HttpException('修改用户信息失败！', HttpStatus.BAD_REQUEST);
    }
    return '修改用户信息成功！';
  }

  /* 修改用户密码 */
  async updateUserPassword(userId: number, password: string) {
    const hashedPassword = bcrypt.hashSync(password, 10);
    const r = await this.userEntity.update({ id: userId }, { password: hashedPassword });
    if (r.affected <= 0) {
      throw new HttpException('修改密码失败、请重新试试吧。', HttpStatus.BAD_REQUEST);
    }
  }

  /* 生成用户邀请码  */
  async genInviteCode(req: Request) {
    const { id } = req.user;
    const u = await this.userEntity.findOne({ where: { id } });
    if (!u || u.inviteCode) {
      throw new HttpException('已生成过邀请码、请勿重复生成', HttpStatus.BAD_REQUEST);
    }
    const inviteCode = generateRandomString();
    const user = await this.userEntity.findOne({ where: { inviteCode } });
    if (user) {
      throw new HttpException('生成邀请码失败，请重新试一次吧！', HttpStatus.BAD_REQUEST);
    }
    const r = await this.userEntity.update({ id }, { inviteCode });
    if (r.affected <= 0) {
      throw new HttpException('生成邀请码失败，请重新试一次吧！', HttpStatus.BAD_REQUEST);
    }
    return inviteCode;
  }

  /* 获取我得邀请记录 */
  async getInviteRecord(req, query) {
    try {
      const { id } = req.user;
      const { page = 1, size = 10 } = query;
      const u = await this.userEntity.findOne({ where: { id } });
      const { inviteCode } = u;
      if (!inviteCode) return [];
      const [rows, count] = await this.userEntity.findAndCount({
        where: {
          invitedBy: inviteCode,
        },
        order: { id: 'DESC' },
        select: { username: true, email: true, createdAt: true, status: true, avatar: true },
        take: size,
        skip: (page - 1) * size,
      });
      formatCreateOrUpdateDate(rows).map((t) => {
        t.email = maskEmail(t.email);
        return t;
      });
      return { rows, count };
    } catch (error) {
      console.log('error: ', error);
      throw new HttpException('获取邀请记录失败！', HttpStatus.BAD_REQUEST);
    }
  }

  /* 邀请链接被点击 */
  async inviteLink(code) {
    const u = await this.userEntity.findOne({ where: { inviteCode: code } });
    if (!u) return 1;
    const { inviteLinkCount = 0 } = u;
    const res = await this.userEntity.update({ inviteCode: code }, { inviteLinkCount: inviteLinkCount + 1 });
    if (res.affected) {
      return 1;
    } else {
      return 0;
    }
  }

  /* 通过邀请码查询邀请人信息 */
  async qureyUserInfoByInviteCode(inviteCode: string): Promise<UserEntity> {
    return await this.userEntity.findOne({ where: { inviteCode } });
  }

  /* 给用户充值 */
  async userRecharge(body: UserRechargeDto) {
    const { userId, model3Count = 0, model4Count = 0, drawMjCount = 0 } = body;
    await this.userBalanceService.addBalanceToUser(userId, { model3Count, model4Count, drawMjCount });
    const res = await this.userBalanceService.saveRecordRechargeLog({
      userId,
      rechargeType: RechargeType.ADMIN_GIFT,
      model3Count,
      model4Count,
      drawMjCount,
      extent: '',
    });
    return res;
  }

  /* 查询所有用户 */
  async queryAll(query: QueryAllUserDto, req: Request) {
    const { page = 1, size = 10, username, email, status, keyword, phone } = query;
    let where = {};
    username && Object.assign(where, { username: Like(`%${username}%`) });
    email && Object.assign(where, { email: Like(`%${email}%`) });
    phone && Object.assign(where, { phone: Like(`%${phone}%`) });
    status && Object.assign(where, { status });
    if (keyword) {
      where = [{ username: Like(`%${keyword}%`) }, { email: Like(`%${keyword}%`) }, { phone: Like(`%${keyword}%`) }];
    }
    const [rows, count] = await this.userEntity.findAndCount({
      skip: (page - 1) * size,
      where,
      take: size,
      order: { createdAt: 'DESC' },
      cache: true,
      select: { username: true, avatar: true, inviteCode: true, role: true, sign: true, status: true, id: true, email: true, createdAt: true, lastLoginIp: true, phone: true },
    });
    await this.applyDefaultAvatar(rows);
    const ids = rows.map((t) => t.id);
    const data = await this.userBalanceService.queryUserBalanceByIds(ids);
    rows.forEach((user: any) => (user.balanceInfo = data.find((t) => t.userId === user.id)));
    if (req.user.role !== 'super') {
      for (const user of rows) {
        user.email = maskEmail(user.email);
        user.lastLoginIp = user.lastLoginIp?.includes(':') ? '***' : maskIpAddress(user.lastLoginIp);
        const phone = user.phone?.trim();
        user.phone = phone ? `***${phone.length > 4 ? phone.slice(-4) : ''}` : '';
      }
    }
    return { rows, count };
  }

  /* 查询单个用户详情 */
  async queryOne({ id }) {
    return await this.userEntity.findOne({ where: { id }, select: { username: true, avatar: true, inviteCode: true, role: true, sign: true, status: true } });
  }

  /* 修改用户状态 */
  async updateStatus(body: UpdateUserStatusDto) {
    const { id, status } = body;
    const n = await this.userEntity.findOne({ where: { id } });
    if (!n) {
      throw new HttpException('用户不存在！', HttpStatus.BAD_REQUEST);
    }
    if (n.role === 'super') {
      throw new HttpException('超级管理员不可被操作！', HttpStatus.BAD_REQUEST);
    }

    if (n.status === UserStatusEnum.PENDING) {
      throw new HttpException('未激活用户不可手动变更状态！', HttpStatus.BAD_REQUEST);
    }
    if (n.role === 'super') {
      throw new HttpException('超级管理员不可被操作！', HttpStatus.BAD_REQUEST);
    }
    if (status === UserStatusEnum.PENDING) {
      throw new HttpException('不可将用户置为未激活状态！', HttpStatus.BAD_REQUEST);
    }
    const r = await this.userEntity.update({ id }, { status, sessionVersion: () => 'sessionVersion + 1' });
    if (r.affected <= 0) {
      throw new HttpException('修改用户状态失败！', HttpStatus.BAD_REQUEST);
    }
    return '修改用户状态成功！';
  }

  /* 重置用户密码 */
  async resetUserPass(body: ResetUserPassDto) {
    const { id } = body;
    const u = await this.userEntity.findOne({ where: { id } });
    if (!u) {
      throw new HttpException('用户不存在！', HttpStatus.BAD_REQUEST);
    }
    const resetToken = randomBytes(32).toString('hex');
    const resetDigest = createHash('sha256').update(resetToken).digest('hex');
    const expiresIn = 900;
    await this.userEntity.update({ id }, { password: null, resetDigest, resetExpiresAt: new Date(Date.now() + expiresIn * 1000), sessionVersion: () => 'sessionVersion + 1' });
    return { userId: id, resetToken, expiresIn };
  }

  async completePasswordReset(userId: number, resetToken: string, password: string) {
    if (!Number.isSafeInteger(userId) || userId < 1 || !/^[a-f0-9]{64}$/.test(resetToken || '') || typeof password !== 'string' || password.length < 6 || password.length > 30) {
      throw new HttpException('重设凭据无效', HttpStatus.BAD_REQUEST);
    }
    const resetDigest = createHash('sha256').update(resetToken).digest('hex');
    const result = await this.userEntity.update({ id: userId, resetDigest, resetExpiresAt: MoreThan(new Date()), status: UserStatusEnum.ACTIVE },
      { password: await bcrypt.hash(password, 10), resetDigest: null, resetExpiresAt: null, sessionVersion: () => 'sessionVersion + 1' });
    if (result.affected !== 1) throw new HttpException('重设凭据已失效', HttpStatus.BAD_REQUEST);
    return '密码修改成功';
  }

  /* 记录登录ip */
  async savaLoginIp(userId: number, ip: string) {
    return await this.userEntity.update({ id: userId }, { lastLoginIp: ip });
  }

  /* 微信 JSAPI 支付只读取当前付款账户留存的标识。 */
  async getOpenIdByUserId(userId: number): Promise<string | undefined> {
    if (!Number.isSafeInteger(userId) || userId <= 0) return undefined;
    const user = await this.userEntity.findOne({ where: { id: userId }, select: { openId: true } });
    return user?.openId?.trim() || undefined;
  }

  /* 校验手机号注册 */
  async verifyUserRegisterByPhone(params: UserRegisterByPhoneDto) {
    const { username, password, phone, phoneCode } = params;
    const user = await this.userEntity.findOne({ where: [{ username }, { phone }] });
    if (user && user.username === username) {
      throw new HttpException('用户名已存在、请更换用户名！', HttpStatus.BAD_REQUEST);
    }
    if (user && user.phone === phone) {
      throw new HttpException('当前手机号已注册、请勿重复注册！', HttpStatus.BAD_REQUEST);
    }
  }

  /* 校验手机号存在 */
  async verifyUserByPhone({ phone }: { phone: string }) {
    if (!phone) return null;
    return this.userEntity.findOne({ where: { phone } });
  }

  async createPhoneUser(input: Pick<UserEntity, 'username' | 'password' | 'phone' | 'invitedBy' | 'email' | 'avatar' | 'status'>) {
    const { username, password, phone, invitedBy, email, avatar, status } = input;
    return this.userEntity.save({ username, password, phone, invitedBy, email, avatar, status });
  }

  /* 获取注册默认赠送的 model3Count 和 model4Count 值（包含优先注册赠送） */
  private async getRegisterDefaultCounts(userId: number): Promise<{ model3Count: number; model4Count: number }> {
    const configs = await this.configEntity.find({
      where: {
        configKey: In([
          'registerSendStatus',
          'registerSendModel3Count',
          'registerSendModel4Count',
          'firstRegisterSendStatus',
          'firstRegisterSendRank',
          'firstRregisterSendModel3Count',
          'firstRregisterSendModel4Count',
        ]),
      },
    });
    const configMap = configs.reduce((acc, cur) => {
      acc[cur.configKey] = Number(cur.configVal) || 0;
      return acc;
    }, {} as Record<string, number>);

    let model3Count = 0;
    let model4Count = 0;

    if (configMap['registerSendStatus'] === 1) {
      model3Count += configMap['registerSendModel3Count'] || 0;
      model4Count += configMap['registerSendModel4Count'] || 0;
    }

    if (
      configMap['registerSendStatus'] === 1 &&
      configMap['firstRegisterSendStatus'] === 1 &&
      userId <= (configMap['firstRegisterSendRank'] || 0)
    ) {
      model3Count += configMap['firstRregisterSendModel3Count'] || 0;
      model4Count += configMap['firstRregisterSendModel4Count'] || 0;
    }

    return { model3Count, model4Count };
  }

  /* 批量导入用户（管理端，Excel/CSV 方式） */
  async batchImportUsers(users: Array<{ name: string; email: string; password: string; phone?: string; drawMjCount: number }>, packageId?: number) {
    const results: Array<{ email: string; success: boolean; reason?: string; username?: string }> = [];

    // 如果指定了套餐，预先查询套餐信息
    let pkgInfo = null;
    if (packageId) {
      pkgInfo = await this.cramiPackageEntity.findOne({ where: { id: packageId, status: 1 } });
      if (!pkgInfo) {
        throw new HttpException('指定的套餐不存在或未启用！', HttpStatus.BAD_REQUEST);
      }
    }

    for (const item of users) {
      const { name, email, password, phone, drawMjCount } = item;
      try {
        // 检查邮箱是否已存在
        const existing = await this.userEntity.findOne({ where: { email } });
        if (existing) {
          results.push({ email, success: false, reason: '邮箱已存在' });
          continue;
        }
        // 检查手机号是否已存在
        if (phone) {
          const phoneExisting = await this.userEntity.findOne({ where: { phone } });
          if (phoneExisting) {
            results.push({ email, success: false, reason: `手机号 ${phone} 已存在` });
            continue;
          }
        }
        const hashedPassword = bcrypt.hashSync(password, 10);
        const newUser = await this.userEntity.save({
          username: name,
          email,
          password: hashedPassword,
          avatar: DEFAULT_AVATAR,
          phone: phone || null,
          status: UserStatusEnum.ACTIVE,
          client: 'admin_batch_import',
        });

        // 根据 userId 动态获取该用户应得的基础与高级模型赠送额度
        const { model3Count, model4Count } = await this.getRegisterDefaultCounts(newUser.id);

        // 创建基础余额记录并赠送额度
        await this.userBalanceService.createBaseUserBalance(newUser.id);
        await this.userBalanceService.addBalanceToUser(newUser.id, { model3Count, model4Count, drawMjCount });
        await this.userBalanceService.saveRecordRechargeLog({
          userId: newUser.id,
          rechargeType: RechargeType.ADMIN_GIFT,
          model3Count,
          model4Count,
          drawMjCount,
        });

        // 如果指定了套餐，为用户开通套餐
        if (pkgInfo) {
          const { days, model3Count: pkgM3, model4Count: pkgM4, drawMjCount: pkgDraw } = pkgInfo;
          await this.userBalanceService.addBalanceToUser(
            newUser.id,
            { model3Count: pkgM3, model4Count: pkgM4, drawMjCount: pkgDraw, packageId },
            days,
          );
          await this.userBalanceService.saveRecordRechargeLog({
            userId: newUser.id,
            rechargeType: RechargeType.PACKAGE_GIFT,
            model3Count: pkgM3,
            model4Count: pkgM4,
            drawMjCount: pkgDraw,
            pkgName: pkgInfo.name,
            days,
          });
        }

        results.push({ email, success: true, username: name });
      } catch (error) {
        results.push({ email, success: false, reason: error?.message || '创建失败' });
      }
    }

    const successCount = results.filter((r) => r.success).length;
    const failCount = results.length - successCount;
    return { successCount, failCount, results };
  }

  /* 批量生成账号（管理端，按前缀规则）*/
  async batchGenerateUsers(prefix: string, count: number, password: string, drawMjCount: number, packageId?: number) {
    const hashedPassword = bcrypt.hashSync(password, 10);
    const generated: Array<{ username: string; email: string; password: string }> = [];
    const errors: Array<{ username: string; reason: string }> = [];

    // 如果指定了套餐，预先查询套餐信息
    let pkgInfo = null;
    if (packageId) {
      pkgInfo = await this.cramiPackageEntity.findOne({ where: { id: packageId, status: 1 } });
      if (!pkgInfo) {
        throw new HttpException('指定的套餐不存在或未启用！', HttpStatus.BAD_REQUEST);
      }
    }

    // 查找该前缀下已有的最大编号，从下一个开始
    const existingUsers = await this.userEntity.find({
      where: { username: Like(`${prefix}%`) },
      select: { username: true },
    });
    let startIndex = 1;
    if (existingUsers.length > 0) {
      const numbers = existingUsers
        .map((u) => {
          const suffix = u.username.replace(prefix, '');
          return parseInt(suffix, 10);
        })
        .filter((n) => !isNaN(n));
      if (numbers.length > 0) {
        startIndex = Math.max(...numbers) + 1;
      }
    }

    for (let i = startIndex; i < startIndex + count; i++) {
      const index = String(i).padStart(3, '0');
      const username = `${prefix}${index}`;
      const email = `${username}@openflower.local`;
      try {
        // 检查是否已存在
        const existing = await this.userEntity.findOne({ where: [{ username }, { email }] });
        if (existing) {
          errors.push({ username, reason: '用户名或邮箱已存在' });
          continue;
        }
        const newUser = await this.userEntity.save({
          username,
          email,
          password: hashedPassword,
          avatar: DEFAULT_AVATAR,
          status: UserStatusEnum.ACTIVE,
          client: 'admin_batch_generate',
        });

        const { model3Count, model4Count } = await this.getRegisterDefaultCounts(newUser.id);

        await this.userBalanceService.createBaseUserBalance(newUser.id);
        await this.userBalanceService.addBalanceToUser(newUser.id, { model3Count, model4Count, drawMjCount });
        await this.userBalanceService.saveRecordRechargeLog({
          userId: newUser.id,
          rechargeType: RechargeType.ADMIN_GIFT,
          model3Count,
          model4Count,
          drawMjCount,
        });

        // 如果指定了套餐，为用户开通套餐
        if (pkgInfo) {
          const { days, model3Count: pkgM3, model4Count: pkgM4, drawMjCount: pkgDraw } = pkgInfo;
          await this.userBalanceService.addBalanceToUser(
            newUser.id,
            { model3Count: pkgM3, model4Count: pkgM4, drawMjCount: pkgDraw, packageId },
            days,
          );
          await this.userBalanceService.saveRecordRechargeLog({
            userId: newUser.id,
            rechargeType: RechargeType.PACKAGE_GIFT,
            model3Count: pkgM3,
            model4Count: pkgM4,
            drawMjCount: pkgDraw,
            pkgName: pkgInfo.name,
            days,
          });
        }

        generated.push({ username, email, password });
      } catch (error) {
        errors.push({ username, reason: error?.message || '创建失败' });
      }
    }

    return {
      successCount: generated.length,
      failCount: errors.length,
      generated,
      errors,
    };
  }
}
