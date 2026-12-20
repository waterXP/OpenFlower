import { Inject, Injectable, HttpException, HttpStatus } from '@nestjs/common';
import { RedisClientType } from 'redis';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { UserEntity } from '../user/user.entity';
import { UserStatusEnum } from '@/common/constants/user.constant';
import { decode } from 'jsonwebtoken';

@Injectable()
export class RedisCacheService {
  constructor(@Inject('REDIS_CLIENT') private redisClient: RedisClientType, @InjectDataSource() private readonly db: DataSource) {}

  getClient() {
    return this.redisClient;
  }

  async get(body: { key: string }) {
    const { key } = body;
    return await this.redisClient.get(key);
  }
  async wishGet<T>(key: string) {
    const res = await this.redisClient.get(key);
    try {
      return typeof res === 'string' ? JSON.parse(res) as T : res as T;
    } catch (error) {}
    return res as T;
  }
  async wishSet(key: string, val: any, time?: number) {
    const v = typeof val === 'string' ? val : JSON.stringify(val);
    await this.redisClient.set(key, v, time ? { EX: time } : undefined);
  }

  async set(
    body: {
      key: string;
      val: any;
    },
    time?: number,
  ) {
    try {
      const { key, val } = body;
      await this.redisClient.set(key, val, time ? { EX: time } : undefined);
      return;
    } catch (error) {
      throw new HttpException(error, HttpStatus.BAD_REQUEST);
    }
  }

  async ttl(key) {
    return await this.redisClient.ttl(key);
  }

  async del(body) {
    const { key } = body;
    await this.redisClient.del(key);
    return;
  }

  async saveToken(userId: number, token: string) {
    const claims = decode(token);
    if (!claims || typeof claims === 'string' || Number(claims.id) !== Number(userId) || !Number.isSafeInteger(claims.exp)) {
      throw new HttpException('无效的登录会话', HttpStatus.UNAUTHORIZED);
    }
    const remaining = claims.exp - Math.floor(Date.now() / 1000);
    if (remaining <= 0) throw new HttpException('登录会话已过期', HttpStatus.UNAUTHORIZED);
    await this.redisClient.set(`token:${userId}`, token, { EX: remaining });
  }

  async checkTokenAuth(token: string, req: { user: { id?: number }; path?: string; originalUrl?: string }) {
    const id = Number(req.user?.id);
    if (!token || !Number.isSafeInteger(id) || id <= 0 || await this.redisClient.get(`token:${id}`) !== token) {
      throw new HttpException('登录会话已失效，请重新登录', HttpStatus.UNAUTHORIZED);
    }
    const claims = decode(token);
    if (claims && typeof claims !== 'string' && claims.km && !await this.redisClient.exists('km:session:' + claims.jti)) {
      throw new HttpException('统一登录已过期，请重新登录', HttpStatus.UNAUTHORIZED);
    }
    const account = await this.db.getRepository(UserEntity).findOne({ where: { id }, select: { id: true, status: true, role: true, sessionVersion: true } });
    const route = String(req.originalUrl || req.path || '').split('?')[0].replace(/\/+$/, '');
    const activation = !!claims && typeof claims === 'object' && claims.purpose === 'activation'
      && account?.status === UserStatusEnum.PENDING && /^\/(?:api\/)?(?:auth\/(?:activateByInviteCode|getInfo)|activationCode\/genTaskCode)$/.test(route);
    if (!account || !claims || typeof claims === 'string' || Number(claims.id) !== id
      || Number(claims.sv || 0) !== account.sessionVersion || claims.role !== account.role
      || (!activation && (account.status !== UserStatusEnum.ACTIVE || claims.purpose === 'activation'))) {
      throw new HttpException('登录会话已失效，请重新登录', HttpStatus.UNAUTHORIZED);
    }
    return true;
  }
}
