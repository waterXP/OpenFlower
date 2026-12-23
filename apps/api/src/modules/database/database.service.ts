import { DEFAULT_SITE_NAME } from '@/common/constants/site.constant';
import { DEFAULT_AVATAR } from '@/common/constants/user.constant';
import { Injectable, OnModuleInit, Logger, HttpException, HttpStatus } from '@nestjs/common';
import { DataSource } from 'typeorm';
import * as bcrypt from 'bcryptjs';
import { resolveAdminBootstrap } from '@/config/runtime-security';

interface UserInfo {
  username: string;
  password: string;
  status: number;
  email: string;
  sex: number;
  role: string;
}

@Injectable()
export class DatabaseService implements OnModuleInit {
  constructor(private connection: DataSource) {}
  async onModuleInit() {
    await this.checkSuperAdmin();
    await this.checkSiteBaseConfig();
  }

  /* Only create an administrator when explicit bootstrap credentials are supplied. */
  async checkSuperAdmin() {
    const user = await this.connection.query(`SELECT * FROM users WHERE role = 'super'`);
    if (!user || user.length === 0) {
      const bootstrap = resolveAdminBootstrap();
      if (!bootstrap) {
        Logger.warn('No super administrator exists. Set the OpenFlower administrator bootstrap variables to create one.', 'DatabaseService');
        return;
      }
      const username = bootstrap.email.split('@')[0];
      const superUserinfo = {
        username,
        password: bcrypt.hashSync(bootstrap.password, 10),
        status: 1,
        email: bootstrap.email,
        sex: 1,
        role: 'super',
      };
      await this.createDefaultUser(superUserinfo);
    }
  }

  /* 初始化创建 超级管理员和管理员 */
  async createDefaultUser(userInfo: UserInfo) {
    try {
      const { username, password, status, email, role } = userInfo;
      const user = await this.connection.query('INSERT INTO users (username, password, status, email, role) VALUES (?, ?, ?, ?, ?)', [
        username,
        password,
        status,
        email,
        role,
      ]);
      const userId = user.insertId;
      const balance = await this.connection.query(`INSERT INTO balance (userId, balance, usesLeft, paintCount) VALUES ('${userId}', 0, 1000, 100)`);
      Logger.log(`OpenFlower ${role} administrator initialized for ${email}. Remove the bootstrap variables.`, 'DatabaseService');
    } catch (error) {
      console.log('error: ', error);
      throw new HttpException('创建默认超级管理员失败！', HttpStatus.INTERNAL_SERVER_ERROR);
    }
  }

  /* 检测有没有网站基础配置 */
  async checkSiteBaseConfig() {
    const keys = ['siteName', 'qqNumber', 'vxNumber', 'robotAvatar', 'userDefautlAvatar'];
    const result = await this.connection.query(`
  SELECT COUNT(*) AS count FROM config WHERE \`configKey\` IN (${keys.map((k) => `'${k}'`).join(',')})
`);
    const count = parseInt(result[0].count);
    if (count === 0) {
      await this.createBaseSiteConfig();
    }
  }

  /* 创建基础的网站数据 */
  async createBaseSiteConfig() {
    try {
      const defaultConfig = [
        { configKey: 'siteName', configVal: DEFAULT_SITE_NAME, public: 1, encry: 0 },
        { configKey: 'qqNumber', configVal: '', public: 1, encry: 0 },
        { configKey: 'vxNumber', configVal: '', public: 1, encry: 0 },
        { configKey: 'robotAvatar', configVal: '', public: 1, encry: 0 },
        {
          configKey: 'userDefautlAvatar',
          configVal: DEFAULT_AVATAR,
          public: 0,
          encry: 0,
        },
        { configKey: 'baiduCode', configVal: '', public: 1, encry: 0 },
        { configKey: 'baiduSiteId', configVal: '', public: 0, encry: 0 },
        {
          configKey: 'baiduToken',
          configVal: '',
          public: 0,
          encry: 0,
        },
        { configKey: 'buyCramiAddress', configVal: '', public: 1, encry: 0 },
        { configKey: 'openaiBaseUrl', configVal: 'https://api.openai.com', public: 0, encry: 0 },
        { configKey: 'noticeInfo', configVal: '', public: 1, encry: 0 },

        { configKey: 'registerVerifyEmailTitle', configVal: `${DEFAULT_SITE_NAME} 账号验证`, public: 0, encry: 0 },
        {
          configKey: 'registerVerifyEmailDesc',
          configVal: `欢迎使用 ${DEFAULT_SITE_NAME}，请在五分钟内完成账号激活。`,
          public: 0,
          encry: 0,
        },
        { configKey: 'registerVerifyEmailFrom', configVal: DEFAULT_SITE_NAME, public: 0, encry: 0 },
        { configKey: 'registerVerifyExpir', configVal: '1800', public: 0, encry: 0 },
        { configKey: 'registerSuccessEmailTitle', configVal: `${DEFAULT_SITE_NAME} 账号激活成功`, public: 0, encry: 0 },
        { configKey: 'registerSuccessEmailTeamName', configVal: DEFAULT_SITE_NAME, public: 0, encry: 0 },
        {
          configKey: 'registerSuccessEmaileAppend',
          configVal: ',请妥善保管您的账号，我们将为您赠送50次对话额度和5次绘画额度、祝您使用愉快',
          public: 0,
          encry: 0,
        },
        { configKey: 'registerFailEmailTitle', configVal: `${DEFAULT_SITE_NAME} 账号激活失败`, public: 0, encry: 0 },
        { configKey: 'registerFailEmailTeamName', configVal: DEFAULT_SITE_NAME, public: 0, encry: 0 },
        /* 注册默认设置 */
        { configKey: 'registerSendStatus', configVal: '1', public: 1, encry: 0 },
        { configKey: 'registerSendModel3Count', configVal: '30', public: 1, encry: 0 },
        { configKey: 'registerSendModel4Count', configVal: '3', public: 1, encry: 0 },
        { configKey: 'registerSendDrawMjCount', configVal: '3', public: 1, encry: 0 },
        { configKey: 'firstRegisterSendStatus', configVal: '1', public: 1, encry: 0 },
        { configKey: 'firstRegisterSendRank', configVal: '500', public: 1, encry: 0 },
        { configKey: 'firstRregisterSendModel3Count', configVal: '20', public: 1, encry: 0 },
        { configKey: 'firstRregisterSendModel4Count', configVal: '2', public: 1, encry: 0 },
        { configKey: 'firstRregisterSendDrawMjCount', configVal: '3', public: 1, encry: 0 },
        { configKey: 'inviteSendStatus', configVal: '1', public: 1, encry: 0 },
        { configKey: 'inviteGiveSendModel3Count', configVal: '30', public: 1, encry: 0 },
        { configKey: 'inviteGiveSendModel4Count', configVal: '3', public: 1, encry: 0 },
        { configKey: 'inviteGiveSendDrawMjCount', configVal: '1', public: 1, encry: 0 },
        { configKey: 'invitedGuestSendModel3Count', configVal: '10', public: 1, encry: 0 },
        { configKey: 'invitedGuestSendModel4Count', configVal: '1', public: 1, encry: 0 },
        { configKey: 'invitedGuestSendDrawMjCount', configVal: '1', public: 1, encry: 0 },
        { configKey: 'isVerifyEmail', configVal: '1', public: 1, encry: 0 },
        { configKey: 'defaultUserConcurrencyLimit', configVal: '2', public: 1, encry: 0 },
      ];

      await this.connection.query(
        `INSERT INTO config (configKey, configVal, public, encry) VALUES ${defaultConfig.map(() => '(?, ?, ?, ?)').join(', ')}`,
        defaultConfig.flatMap(({ configKey, configVal, public: isPublic, encry }) => [configKey, configVal, isPublic, encry]),
      );
      Logger.log(`初始化网站配置信息成功、如您需要修改网站配置信息，请前往管理系统系统配置设置 ==============> 请注意查阅`, 'DatabaseService');
    } catch (error) {
      console.log('error: ', error);
      throw new HttpException('创建默认网站配置失败！', HttpStatus.INTERNAL_SERVER_ERROR);
    }
  }
}
