import { randomUUID } from 'node:crypto';
import { RedisCacheService } from '../redisCache/redisCache.service';
import { kmContext, kmConnection, kmMediaContext, KmConnection } from '../auth/km-models';
import { encryptModelsellApiKey, decryptModelsellApiKey } from './modelsell-crypto';
import { HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { ModelsellCredentialService } from './modelsell-credential.service';
import { ModelsellExecutionContext } from './modelsell-context';

export const MODELSELL_JOB_OWNER_FIELD = 'modelsellOwnerUserId';
export const MODELSELL_JOB_SUPPLIER_FIELD = 'modelsellSupplierGroup';

@Injectable()
export class ModelsellJobRunner {
  constructor(
    private readonly credentialService: ModelsellCredentialService,
    private readonly context: ModelsellExecutionContext,
    private readonly cache?: RedisCacheService,
  ) {}

  // Queued work may outlive the browser session. Pin the selected account and key
  // in an expiring encrypted record, never in the job payload or public task row.
  async withKmModel<T>(owner: number, scene: 'image' | 'video', model: string, callback: () => Promise<T>): Promise<T> {
    const scope = kmContext.getStore();
    if (!scope) throw new HttpException('缺少统一登录信息', HttpStatus.UNAUTHORIZED);
    const connection = await kmConnection(scope, owner, scene, model);
    const binding = randomUUID();
    await this.cache.getClient().set('km:media:' + binding, encryptModelsellApiKey(JSON.stringify(connection)), { EX: 7200 });
    return kmMediaContext.run({ ...connection, binding }, () => this.context.run(connection, callback));
  }

  async bindVideo(id: number, binding: string) {
    await this.cache.getClient().set('km:video:' + id, binding, { EX: 7200 });
  }

  async runKmVideo<T>(id: number, owner: number, callback: () => Promise<T>) {
    const kmBinding = await this.cache.getClient().get('km:video:' + id);
    if (!kmBinding) throw new HttpException('AI-PaaS 视频任务凭证已过期', HttpStatus.FORBIDDEN);
    return this.run({ kmBinding, [MODELSELL_JOB_OWNER_FIELD]: owner }, callback);
  }

  decorate<T extends Record<string, any>>(data: T): T {
    const credential = this.context.current();
    // Credential ownership is server metadata, never caller-supplied job data.
    const cleanData = { ...data };
    delete cleanData.kmBinding;
    const km = kmMediaContext.getStore();
    if (km && credential?.ownerUserId === km.ownerUserId) Object.assign(cleanData, { kmBinding: km.binding });
    delete cleanData[MODELSELL_JOB_OWNER_FIELD];
    delete cleanData[MODELSELL_JOB_SUPPLIER_FIELD];
    return credential ? {
      ...cleanData, [MODELSELL_JOB_OWNER_FIELD]: credential.ownerUserId,
      ...(credential.supplierGroup !== undefined ? { [MODELSELL_JOB_SUPPLIER_FIELD]: credential.supplierGroup } : {}),
    } : cleanData;
  }

  assertCurrentCredential(): void {
    if (!this.context.current()) {
      throw new HttpException('请先启用自有 KEY 模式并配置 API Key；图片任务不会回退到平台', HttpStatus.BAD_GATEWAY);
    }
  }

  hasCurrentCredential(): boolean {
    return Boolean(this.context.current());
  }

  async run<T>(data: Record<string, any>, callback: () => Promise<T>): Promise<T> {
    const ownerUserId = Number(data?.[MODELSELL_JOB_OWNER_FIELD]);
    if (data?.kmBinding) {
      const raw = await this.cache.getClient().get('km:media:' + data.kmBinding);
      if (typeof raw !== 'string') throw new HttpException('AI-PaaS 任务凭证已过期', HttpStatus.FORBIDDEN);
      const connection: KmConnection = JSON.parse(decryptModelsellApiKey(raw));
      if (connection.ownerUserId !== ownerUserId) throw new HttpException('任务所属账号不匹配', HttpStatus.FORBIDDEN);
      return kmMediaContext.run({ ...connection, binding: data.kmBinding }, () => this.context.run(connection, callback));
    }
    if (!ownerUserId) return callback();
    return this.runForOwner(ownerUserId, callback, true, data[MODELSELL_JOB_SUPPLIER_FIELD]);
  }

  async runForOwner<T>(ownerUserId: number, callback: () => Promise<T>, failClosed = true, expectedGroup?: string): Promise<T> {
    const credential = await this.credentialService.resolveEnabled(ownerUserId);
    if (!credential) {
      if (!failClosed) return callback();
      throw new HttpException('自有 KEY 模式已关闭或 API Key 已删除，任务不会回退到平台', HttpStatus.BAD_GATEWAY);
    }
    if (expectedGroup !== undefined && credential.supplierGroup !== expectedGroup) {
      throw new HttpException('供应商分组已变化，请按新价格重新提交任务', HttpStatus.CONFLICT);
    }
    return this.context.run(credential, callback);
  }
}
