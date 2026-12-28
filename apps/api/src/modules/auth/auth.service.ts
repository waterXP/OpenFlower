import { KmGateway } from './km-gateway';
import { orderedKmModels } from './km-models';
import { ModelDisplayConfigEntity } from '../modelDisplayConfig/modelDisplayConfig.entity';
import { AudioModelEntity } from '../audio/audioModel.entity';
import { IsNull } from 'typeorm';
import { randomUUID, randomBytes, randomInt } from 'crypto';
import { LoginByPhoneDto } from './dto/loginByPhone.dt';
import { LoginByPhoneVerifyDto } from './dto/LoginByPhoneVerify.dt';
import { GlobalConfigService } from '@/modules/globalConfig/globalConfig.service';
import { VerifycationEntity } from './../verification/verifycation.entity';
import { VerificationEnum } from '@/common/constants/verification.constant';
import { VerificationService } from './../verification/verification.service';
import { VerifyCodeDto } from './../verification/dto/verifyCode.dto';
import { UserLoginDto } from './dto/authLogin.dto';
import { UserEntity } from './../user/user.entity';
import { Injectable, HttpException, HttpStatus, Logger, OnModuleInit } from '@nestjs/common';
import { Request, Response } from 'express';
import { JwtService } from '@nestjs/jwt';
import { compareSync } from 'bcryptjs';
import { UserService } from '../user/user.service';
import { UserRegisterDto } from './dto/authRegister.dto';
import { MailerService } from '../mailer/mailer.service';
import { UserStatusEnum, UserStatusErrMsg, DEFAULT_AVATAR } from '@/common/constants/user.constant';
import { UserBalanceService } from '../userBalance/userBalance.service';
import { UpdatePasswordDto } from './dto/updatePassword.dto';
import { ConfigEntity } from '../globalConfig/config.entity';
import { In, Repository } from 'typeorm';
import { InjectRepository } from '@nestjs/typeorm';
import { createRandomCode, createRandomUid, getClientIp, isExpired } from '@/common/utils';
import { VerificationUseStatusEnum } from '@/common/constants/status.constant';
import * as os from 'os';
import { RedisCacheService } from '../redisCache/redisCache.service';
import { type UpdateUserPhoneDto } from './dto/updatePassByOther.dto';
import * as svgCaptcha from 'svg-captcha';
import { SendPhoneCodeDto } from './dto/sendPhoneCode.dto';
import { UserRegisterByPhoneDto } from './dto/userRegisterByPhone.dto';
import * as bcrypt from 'bcryptjs';
import { AdminLoginDto } from './dto/adminLogin.dto';
import { ActivationCodeService } from '../activationCode/activationCode.service';
import * as CaptchaClient from '@alicloud/captcha20230305';
import * as OpenapiClient from '@alicloud/openapi-client';

type RequestWithUser = Request & {
  user: Express.User & {
    firstName?: string;
    lastName?: string;
    picture?: string;
  };
};

@Injectable()
export class AuthService {
  private ipAddress: string;

  constructor(
    @InjectRepository(ConfigEntity)
    private readonly configEntity: Repository<ConfigEntity>,
    @InjectRepository(UserEntity)
    private readonly userEntity: Repository<UserEntity>,
    private userService: UserService,
    private jwtService: JwtService,
    private mailerService: MailerService,
    private readonly verificationService: VerificationService,
    private readonly userBalanceService: UserBalanceService,
    private readonly redisCacheService: RedisCacheService,
    private readonly globalConfigService: GlobalConfigService,
    private readonly activationCodeService: ActivationCodeService,
  ) {}

  async onModuleInit() {
    this.getIp();
  }

  async register(body: UserRegisterDto, req: Request) {
    await this.verificationService.verifyCaptcha(body);
    const user: UserEntity = await this.userService.createUserAndVerifycation(body, req);
    const { username, email, client, id } = user;
    const res: any = { username, email, id };
    client && (res.client = client);
    return res;
  }

  // TODO 通过手机号注册
  async registerByPhone(body: UserRegisterByPhoneDto, req: Request) {
    await this.consumePhoneCode(body.phone, body.phoneCode);
    return this.createVerifiedPhoneAccount(body, req);
  }

  private async createVerifiedPhoneAccount(body: UserRegisterByPhoneDto, req: Request) {
    const { username, password, phone, invitedBy } = body;
    await this.userService.verifyUserRegisterByPhone(body);
    /* 创建用户 */
    const email = `${createRandomUid()}@openflower.local`;
    let finalUsername = username;
    if (!username || username === phone) {
      finalUsername = `用户${createRandomCode()}`;
    }
    const newUser: any = { username: finalUsername, password, phone, invitedBy, email, status: UserStatusEnum.ACTIVE };
    newUser.avatar = DEFAULT_AVATAR;
    const hashedPassword = bcrypt.hashSync(password, 10);
    newUser.password = hashedPassword;
    const u = await this.userService.createPhoneUser(newUser);
    /* 如果有邀请人 给与充值奖励 */
    let inviteUser: UserEntity;
    if (invitedBy) {
      inviteUser = await this.userService.qureyUserInfoByInviteCode(invitedBy);
    }
    await this.userBalanceService.addBalanceToNewUser(u.id, inviteUser?.id);
    return;
  }

  async login(user: UserLoginDto, req: Request): Promise<string> {
    const verified = await this.userService.verifyUserCredentials(user);
    return this.issueVerifiedSession(verified, req);
  }

  async loginByPhone(body: LoginByPhoneDto, req: Request): Promise<string> {
    const verified = await this.userService.verifyUserCredentials(body);
    return this.issueVerifiedSession(verified, req, verified.phone);
  }

  async LoginByPhoneVerify(body: LoginByPhoneVerifyDto, req: Request): Promise<string> {
    const { phone, phoneCode, invitedBy } = body;
    await this.consumePhoneCode(phone, phoneCode);
    // 尝试验证用户信息
    let u: UserEntity = await this.userService.verifyUserByPhone({ phone });

    if (!u) {
      // 用户不存在，进行注册
      const username = phone;
      const password = createRandomUid(); // Generate a random password
      await this.createVerifiedPhoneAccount({ username, password, phone, phoneCode, invitedBy }, req);
      u = await this.userService.verifyUserByPhone({ phone });
    }


    return this.issueVerifiedSession(u, req, u.phone);
  }

  get km() {
    return new KmGateway(this.redisCacheService.getClient());
  }

  async loginKm(body: unknown, req: Request) {
    const gateway = this.km;
    const result = await gateway.login(body);
    if ('ticket' in result) return result;
    const { session } = result;
    const kmSubject = gateway.subject(session.user);
    const find = () => this.userEntity.findOne({ where: { kmSubject } });
    let user = await find();
    if (!user) {
      // Keep local recovery identities separate from unverified upstream contact details.
      user = this.userEntity.create({
        kmSubject, username: Array.from(session.user.displayName || '用户').slice(0, 12).join(''),
        email: 'km-' + kmSubject.slice(0, 40) + '@km.invalid',
        password: await bcrypt.hash(randomBytes(32).toString('hex'), 10),
        avatar: DEFAULT_AVATAR, status: UserStatusEnum.ACTIVE, client: 'km', role: 'user',
        inviteCode: String(createRandomCode()), registerIp: getClientIp(req), lastLoginIp: getClientIp(req),
      });
      try {
        await this.userEntity.save(user);
      } catch (error) {
        user = await find();
        if (!user) throw error;
      }
    }
    const jti = randomUUID();
    await gateway.save(jti, session);
    return { token: await this.issueVerifiedSession(user, req, undefined, jti) };
  }

  private async issueVerifiedSession(user: UserEntity, req: Request, phone?: string, kmSession?: string): Promise<string> {
    const { id, username, email, role, client, status } = user;
    if (status !== UserStatusEnum.ACTIVE && status !== UserStatusEnum.PENDING) {
      throw new HttpException(UserStatusErrMsg[status], HttpStatus.BAD_REQUEST);
    }
    await this.userService.savaLoginIp(id, getClientIp(req));
    const token = this.jwtService.sign({ jti: kmSession || randomUUID(), ...(kmSession && { km: true }), sv: user.sessionVersion || 0, ...(status === UserStatusEnum.PENDING ? { purpose: 'activation' } : {}), username, id, email, role, client, ...(phone && { phone }) });
    await this.redisCacheService.saveToken(id, token);
    return token;
  }

  async getInfo(req: Request) {
    const start = Date.now();
    const { id } = (req as unknown as RequestWithUser).user;
    const result = await this.userService.getUserInfo(id);
    const totalMs = Date.now() - start;
    if (totalMs > 300) {
      Logger.warn(`auth_get_info_slow userId=${id} totalMs=${totalMs}`, 'AuthService');
    }
    const claims = req.user as { km?: boolean; jti?: string };
    if (claims.km) {
      const km = await this.km.read(claims.jti);
      if (km.models.length) {
        const where = { model: In([...new Set(km.models.flatMap(item => [item.id, item.localModel]))]) };
        const select = { model: true, displayName: true, enabled: true, visible: true };
        const [overrides, audioOverrides] = await Promise.all([
          this.userEntity.manager.find(ModelDisplayConfigEntity, { select: { ...select, scene: true }, where }),
          this.userEntity.manager.find(AudioModelEntity, { select: { ...select, mode: true }, where }),
        ]);
        km.models = orderedKmModels(km.models, overrides, audioOverrides);
      }
      return { ...result, userInfo: { ...result.userInfo, id, km, username: result.userInfo.username || km.displayName, email: km.email, phone: km.mobile } };
    }
    return result;
  }

  async activateAccount(params: VerifyCodeDto, res: Response) {
    const emailConfigs = await this.configEntity.find({
      where: {
        configKey: In([
          'registerSuccessEmailTitle',
          'registerSuccessEmailTeamName',
          'registerSuccessEmaileAppend',
          'registerFailEmailTitle',
          'registerFailEmailTeamName',
        ]),
      },
    });
    const configMap: any = emailConfigs.reduce((pre, cur: any) => {
      pre[cur.configKey] = cur.configVal;
      return pre;
    }, {});
    try {
      const { account, registering } = await this.verificationService.completeLocalEmail(params, res.req);
      const { username, email, id } = account;
      if (registering) await this.userService.rewardRegistration(account);
      res.redirect(
        `/api/auth/registerSuccess?id=${id.toString().padStart(4, '0')}&username=${username}&email=${email}&registerSuccessEmailTitle=${
          configMap.registerSuccessEmailTitle
        }&registerSuccessEmailTeamName=${configMap.registerSuccessEmailTeamName}&registerSuccessEmaileAppend=${
          configMap.registerSuccessEmaileAppend
        }`,
      );
    } catch (error) {
      Logger.error(`激活账户失败: error:${JSON.stringify(error)}`, 'AuthService');
      const message = error.response;
      res.redirect(
        `/api/auth/registerError?message=${message}&registerFailEmailTitle=${configMap.registerFailEmailTitle}&registerFailEmailTeamName=${configMap.registerFailEmailTeamName}`,
      );
    }
  }

  /* 激活码激活 */
  async activateByInviteCode(userId: number, code: string) {
    if (!code) {
      throw new HttpException('请输入有效的激活码', HttpStatus.BAD_REQUEST);
    }

    // Check if user is already active
    const status: number = await this.userService.getUserStatus(userId);
    if (status === UserStatusEnum.ACTIVE) {
      return '账户已激活';
    }

    if (status !== UserStatusEnum.PENDING) throw new HttpException('账号当前无法激活', HttpStatus.FORBIDDEN);
    // 调用新激活码服务进行验证和使用
    return await this.activationCodeService.useActivationCode(code, userId);
  }
  async verifyLocalEmail(req: Request, password: string) {
    const account = await this.userEntity.findOneByOrFail({ id: req.user.id });
    if (account.status !== UserStatusEnum.ACTIVE) throw new HttpException('账号当前无法核验邮箱', HttpStatus.FORBIDDEN);
    if (account.emailVerifiedAt) return '邮箱已完成验证';
    if (typeof password !== 'string' || password.length < 6 || password.length > 30) throw new HttpException('请设置 6 到 30 位的新密码', HttpStatus.BAD_REQUEST);
    await this.userService.sendLocalEmailProof(account, req, await bcrypt.hash(password, 10));
    return '验证邮件已发送，请在当前浏览器中完成验证';
  }

  completePasswordReset(body: { userId: number; resetToken: string; password: string }) {
    return this.userService.completePasswordReset(Number(body.userId), body.resetToken, body.password);
  }

  private async passwordOwner(req: Request, oldPassword: string) {
    const account = await this.userEntity.findOneBy({ id: req.user.id, status: UserStatusEnum.ACTIVE });
    if (!account?.password || !oldPassword || !(await bcrypt.compare(oldPassword, account.password))) {
      throw new HttpException('当前密码验证失败', HttpStatus.FORBIDDEN);
    }
    return account;
  }

  async updatePassword(req: Request, body: UpdatePasswordDto) {
    const account = await this.passwordOwner(req, body.oldPassword);
    const changed = await this.userEntity.update({ id: account.id, password: account.password, sessionVersion: account.sessionVersion },
      { password: await bcrypt.hash(body.password, 10), resetDigest: null, resetExpiresAt: null, sessionVersion: () => 'sessionVersion + 1' });
    if (changed.affected !== 1) throw new HttpException('请重新登录后重试', HttpStatus.CONFLICT);
    return '密码修改成功，请重新登录';
  }

  updatePassByOther(req: Request, body: UpdatePasswordDto) {
    return this.updatePassword(req, body);
  }

  async updateUserPhone(req: Request, body: UpdateUserPhoneDto) {
    const account = await this.passwordOwner(req, body.oldPassword);
    await this.consumePhoneCode(body.phone, body.phoneCode, account.id);
    const other = await this.userEntity.findOneBy({ phone: body.phone });
    if (other && other.id !== account.id) throw new HttpException('手机号已被使用', HttpStatus.CONFLICT);
    const changed = await this.userEntity.update({ id: account.id, password: account.password, sessionVersion: account.sessionVersion },
      { phone: body.phone, sessionVersion: () => 'sessionVersion + 1' });
    if (changed.affected !== 1) throw new HttpException('请重新登录后重试', HttpStatus.CONFLICT);
    return '手机号修改成功，请重新登录';
  }

  getIp() {
    let ipAddress: string;
    const interfaces = os.networkInterfaces();
    Object.keys(interfaces).forEach((interfaceName) => {
      const interfaceInfo = interfaces[interfaceName];
      for (let i = 0; i < interfaceInfo.length; i++) {
        const alias = interfaceInfo[i];
        if (alias.family === 'IPv4' && alias.address !== '127.0.0.1' && !alias.internal) {
          ipAddress = alias.address;
          break;
        }
      }
    });
    this.ipAddress = ipAddress;
  }

  async captcha(params?: { color?: unknown }) {
    const nameSpace = await this.globalConfigService.getNamespace();
    const requestedColor = params?.color;
    const color = typeof requestedColor === 'string' && /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(requestedColor)
      ? requestedColor : '#fff';
    const captcha = svgCaptcha.createMathExpr({ background: color, height: 34, width: 120, noise: 3 });
    const text = captcha.text;
    const randomId = createRandomUid();
    const key = `${nameSpace}:CAPTCHA:${randomId}`;
    await this.redisCacheService.set({ key, val: captcha.text }, 5 * 60);
    return {
      svgCode: captcha.data,
      code: randomId,
    };
  }

  /* 发送验证码 */
  async sendPhoneCode(body: SendPhoneCodeDto, req?: Request, bindingUserId?: number) {
    const { phone, captchaVerifyParam } = body;
    const nameSpace = await this.globalConfigService.getNamespace();
    const key = this.phoneChallengeKey(nameSpace, phone, bindingUserId);

    const ttl = await this.redisCacheService.ttl(key);
    if (ttl && ttl > 0) {
      throw new HttpException(`${ttl}秒内不得重复发送短信！`, HttpStatus.BAD_REQUEST);
    }

    await this.checkSmsCaptchaAttemptRateLimit(nameSpace, phone);
    const phoneCaptchaStatus = await this.globalConfigService.getConfigs(['phoneCaptchaStatus']);
    if (Number(phoneCaptchaStatus) === 0) {
      Logger.warn('短信滑块验证已关闭，跳过滑块校验', 'AuthService');
    } else {
      await this.verifyAliyunCaptcha(captchaVerifyParam);
    }

    const code = this.generateSmsCode();
    const messageInfo = { phone, code };
    const { yidunSmsStatus, aliPhoneStatus, smsBaoStatus } = await this.globalConfigService.getConfigs(['yidunSmsStatus', 'aliPhoneStatus', 'smsBaoStatus']);
    if (Number(yidunSmsStatus) === 1) {
      // 网易易盾短信
      await this.verificationService.sendYidunPhoneCode(messageInfo);
    } else if (Number(aliPhoneStatus) === 1) {
      //阿里云短信
      await this.verificationService.sendPhoneCode(messageInfo);
    } else if (Number(smsBaoStatus) === 1) {
      //短信宝短信
      await this.verificationService.sendSMS(messageInfo);
    } else {
      throw new HttpException('短信服务未开启，请联系管理员！', HttpStatus.BAD_REQUEST);
    }
    /* 记录发送的验证码是什么 */
    await this.redisCacheService.set({ key, val: code }, 1 * 60);
    return '验证码发送成功、请填写验证码完成注册！';
  }

  private async verifyAliyunCaptcha(captchaVerifyParam?: string) {
    if (!captchaVerifyParam) {
      throw new HttpException('请先完成滑块验证！', HttpStatus.BAD_REQUEST);
    }

    const accessKeyId = process.env.ALIYUN_CAPTCHA_ACCESS_KEY_ID;
    const accessKeySecret = process.env.ALIYUN_CAPTCHA_ACCESS_KEY_SECRET;
    const endpoint = process.env.ALIYUN_CAPTCHA_ENDPOINT || 'captcha.cn-shanghai.aliyuncs.com';
    const sceneId = process.env.ALIYUN_CAPTCHA_SCENE_ID?.trim();

    if (!accessKeyId || !accessKeySecret || !sceneId) {
      Logger.error('阿里云验证码配置缺失', 'AuthService');
      throw new HttpException('滑块验证服务未配置，请联系管理员！', HttpStatus.INTERNAL_SERVER_ERROR);
    }

    try {
      const config = new (OpenapiClient as any).Config({
        accessKeyId,
        accessKeySecret,
      });
      config.endpoint = endpoint;

      const client = new (CaptchaClient as any).default(config as any);
      const request = new (CaptchaClient as any).VerifyIntelligentCaptchaRequest({
        captchaVerifyParam,
        sceneId,
      });

      const response = await client.verifyIntelligentCaptcha(request);
      const result = response?.body?.result;
      if (!result?.verifyResult) {
        Logger.warn(`阿里云滑块验证未通过: ${result?.verifyCode || 'unknown'}`, 'AuthService');
        throw new HttpException('滑块验证未通过，请重试！', HttpStatus.BAD_REQUEST);
      }
    } catch (error) {
      if (error instanceof HttpException) throw error;
      Logger.error(`阿里云滑块验证异常: ${error?.message || error}`, 'AuthService');
      throw new HttpException('滑块验证服务异常，请稍后重试！', HttpStatus.BAD_REQUEST);
    }
  }

  private async checkSmsCaptchaAttemptRateLimit(nameSpace: string, phone?: string) {
    const checks = [
      { key: `${nameSpace}:SMS_CAPTCHA_ATTEMPT:PHONE:${phone}:1M`, ttl: 60, limit: 10, message: '该手机号验证请求过于频繁，请稍后再试！' },
    ];

    for (const check of checks) {
      const count = await this.incrWithExpire(check.key, check.ttl);
      if (count > check.limit) {
        throw new HttpException(check.message, HttpStatus.TOO_MANY_REQUESTS);
      }
    }
  }

  private async incrWithExpire(key: string, ttl: number) {
    const client = this.redisCacheService.getClient();
    const count = await client.incr(key);
    if (count === 1) {
      await client.expire(key, ttl);
    }
    return count;
  }

  private phoneChallengeKey(namespace: string, phone: string, bindingUserId?: number) {
    return bindingUserId ? `${namespace}:PHONEBIND:${bindingUserId}:${phone}` : `${namespace}:PHONECODE:${phone}`;
  }

  private async consumePhoneCode(phone: string, code: string, bindingUserId?: number) {
    if (!/^1\d{10}$/.test(phone || '') || !/^\d{6}$/.test(code || '')) throw new HttpException('验证码无效', HttpStatus.BAD_REQUEST);
    const namespace = await this.globalConfigService.getNamespace();
    const key = this.phoneChallengeKey(namespace, phone, bindingUserId);
    const accepted = await this.redisCacheService.getClient().eval(
      `local expected = redis.call('GET', KEYS[1])
       if not expected then return 0 end
       if expected == ARGV[1] then redis.call('DEL', KEYS[1], KEYS[2]); return 1 end
       local attempts = redis.call('INCR', KEYS[2])
       if attempts == 1 then redis.call('EXPIRE', KEYS[2], 60) end
       if attempts >= 5 then redis.call('DEL', KEYS[1]) end
       return 0`, { keys: [key, key + ':attempts'], arguments: [code] });
    if (Number(accepted) !== 1) throw new HttpException('验证码错误或已过期', HttpStatus.BAD_REQUEST);
  }

  private generateSmsCode(): string {
    return String(randomInt(100000, 1000000));
  }

  async exchangeGoogleSession(handle: string) {
    if (!/^[a-f0-9]{64}$/.test(handle || '')) throw new HttpException('登录交换已过期', HttpStatus.UNAUTHORIZED);
    const token = await this.redisCacheService.getClient().getDel(`google-signin:turnstile:${handle}`);
    if (typeof token !== 'string' || !token) throw new HttpException('登录交换已过期', HttpStatus.UNAUTHORIZED);
    return token;
  }

  async googleLogin(req: any, res: Response) {
    const clientHome = process.env.CLIENT_HOME_PATH || 'http://localhost:3002';

    if (!req.user) {
      return res.redirect(`${clientHome}/login?error=NoUser`);
    }

    const { subject, email, firstName, lastName, picture } = req.user;

    try {
      // 1. 查找现有用户
      if (typeof subject !== 'string' || !subject || subject.length > 255) throw new HttpException('Google 身份无效', HttpStatus.UNAUTHORIZED);
      let user = await this.userEntity.findOne({ where: { googleSubject: subject } });
      if (!user) {
        const match = await this.userEntity.findOne({ where: { email } });
        if (match) {
          if (!match.emailVerifiedAt || match.googleSubject || match.status !== UserStatusEnum.ACTIVE) {
            throw new HttpException('请先登录原账号并验证本地邮箱，再关联 Google', HttpStatus.CONFLICT);
          }
          const linked = await this.userEntity.update({ id: match.id, googleSubject: IsNull(), sessionVersion: match.sessionVersion }, { googleSubject: subject });
          if (linked.affected !== 1) throw new HttpException('请重新登录', HttpStatus.CONFLICT);
          user = match;
        }
      }

      if (!user) {
        // 2. 如果不存在，自动注册
        // username 限制 12 位
        let username = `${firstName || ''}${lastName || ''}`.trim();
        // 简单处理：如果名字过长或为空，使用随机名
        // 这里的 username 实际上没有唯一性约束，但为了用户体验和数据库长度限制(12)，做一下截断或随机
        if (!username || username.length > 8) {
          // 留点余地
          username = `G-${createRandomCode()}`;
        }

        // 确保不超过12位
        username = username.substring(0, 12);

        const password = createRandomUid();
        const inviteCode = createRandomCode();

        user = new UserEntity();
        user.username = username;
        user.email = email;
        user.googleSubject = subject;
        user.emailVerifiedAt = new Date();
        user.password = bcrypt.hashSync(password, 10);
        user.avatar = picture || DEFAULT_AVATAR;
        user.status = UserStatusEnum.ACTIVE;
        user.client = 'google';
        user.role = 'user';
        user.inviteCode = String(inviteCode);
        user.registerIp = getClientIp(req);
        user.lastLoginIp = getClientIp(req);

        await this.userEntity.save(user);
        await this.userBalanceService.createBaseUserBalance(user.id);
      }

      // 3. 生成 Token
      const token = await this.issueVerifiedSession(user, req);

      const handle = randomBytes(32).toString('hex');
      await this.redisCacheService.getClient().set(`google-signin:turnstile:${handle}`, token, { EX: 60 });
      res.cookie('openflower_google_signin', handle, {
        httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax',
        path: '/api/auth/google/session', maxAge: 60000,
      });
      res.setHeader('Cache-Control', 'no-store');
      return res.redirect(`${clientHome}/?googleSignIn=1`);
    } catch (error) {
      Logger.error('Google Login Error', error);
      return res.redirect(`${clientHome}/login?error=ServerError`);
    }
  }
}
