import { approvedCredentialTarget } from '@/common/utils/approvedCredentialTarget';
import { savePrivateAudio } from '@/modules/audio/privateMedia';
import { downloadPublicContent, downloadPublicMedia } from '@/common/utils/publicHttpTarget';
import { attachmentType, maxAttachmentBytes } from '@/common/utils/attachmentPolicy';
import { HttpException, HttpStatus, Injectable, OnModuleInit } from '@nestjs/common';
import * as TENCENTCOS from 'cos-nodejs-sdk-v5';
import * as ALIOSS from 'ali-oss';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import cosConfig from '@/config/cos';
import { deploymentOss } from '@/config/deployment-oss';
import axios from 'axios';
import * as streamToBuffer from 'stream-to-buffer';
import { createRandomUid, removeSpecialCharacters } from '@/common/utils';
import { GlobalConfigService } from '../globalConfig/globalConfig.service';
import * as FormData from 'form-data';
import { isUndefined } from '@nestjs/common/utils/shared.utils';
import * as fs from 'fs';
import { randomUUID, createHmac } from 'crypto';
import * as NodePath from 'path';
import WishUtils from '@/common/utils/wishUtils';
import * as https from 'https';
import { createSafeLogger } from '@/common/utils/safeLogger';

const uploadLogger = createSafeLogger('Upload');

@Injectable()
export class UploadService implements OnModuleInit {
  constructor(private readonly globalConfigService: GlobalConfigService) {}

  private tencentCos: any;
  private readonly oss = deploymentOss();

  private get ossClientOptions() {
    if (!this.oss) return {};
    if (this.oss.internal) return { authorizationV4: true, internal: true };
    return {
      authorizationV4: true,
      ...(this.oss.origin ? { endpoint: this.oss.origin, cname: true } : {}),
    };
  }

  private async ossMediaUrl(url: string) {
    // The SDK may return an internal endpoint. Only persist browser-facing URLs.
    const origin = this.oss
      ? this.oss.cdnOrigin || this.oss.origin || `https://${this.oss.bucket}.${this.oss.region}.aliyuncs.com`
      : await this.globalConfigService.getConfigs(['aliOssAcceleratedDomain']);
    if (typeof origin !== 'string' || !origin.trim()) return url;
    const host = /^https?:\/\//.test(origin.trim()) ? origin.trim() : `https://${origin.trim()}`;
    return url.replace(/^https?:\/\/[^/\s]+/, () => host);
  }

  private get ossAclHeaders() {
    // Managed buckets decide access at the bucket/CDN layer. Preserve legacy DB configurations.
    return this.oss ? {} : { 'x-oss-object-acl': 'public-read' };
  }

  onModuleInit() {}

  private buildUniqueName() {
    return `${Date.now().toString(36)}-${createRandomUid()}-${randomUUID().split('-')[0]}`;
  }

  private getCleanExtFromFilename(name?: string) {
    if (!name) return '';
    try {
      const decoded = decodeURIComponent(String(name));
      const base = decoded.split(/[?#&]/)[0];
      return NodePath.extname(base).toLowerCase();
    } catch {
      const base = String(name).split(/[?#&]/)[0];
      return NodePath.extname(base).toLowerCase();
    }
  }

  private getCleanExtFromUrl(url?: string) {
    if (!url) return '';
    try {
      const u = new URL(String(url));
      const pathname = decodeURIComponent(u.pathname || '');
      const last = pathname.split('/').filter(Boolean).pop() || '';
      const clean = last.split(/[?#&]/)[0];
      const ext = NodePath.extname(clean).toLowerCase();
      return ext;
    } catch {
      try {
        const decoded = decodeURIComponent(String(url));
        const base = decoded.split(/[?#]/)[0];
        const last = base.split('/').pop() || '';
        const clean = last.split('&')[0];
        return NodePath.extname(clean).toLowerCase();
      } catch {
        return '';
      }
    }
  }

  private normalizeFilenameFromUrl(url?: string, filenameHint?: string, defaultExt = '.bin') {
    const extFromUrl = this.getCleanExtFromUrl(url);
    const extFromHint = this.getCleanExtFromFilename(filenameHint);
    let ext = extFromHint || extFromUrl || '';
    if (ext && !ext.startsWith('.')) ext = `.${ext}`;
    if (!ext) ext = defaultExt;
    return `${this.buildUniqueName()}${ext}`;
  }

  /**
   * @description:上传本地文件
   */
  async uploadLocalFile({ fileName, filePath }: { filePath: string; fileName: string }) {
    // 先检查本地文件是否存在
    const fileBuffer = fs.readFileSync(filePath);
    if (!fileBuffer) {
      throw new HttpException('文件不存在', HttpStatus.BAD_REQUEST);
    }
    // 获取文件后缀名
    const extname = NodePath.extname(fileName);
    const storageStatus = await this.globalConfigService.getConfigs(['storageStatus']);
    const storageType = (await this.globalConfigService.getConfigs(['storageType'])) as
      | // 腾讯
      'tencent'
      // 阿里
      | 'ali'
      // 图床
      | 'chevereto'
      // Cloudflare R2
      | 'r2'
      // 本地
      | 'local';
    if (storageStatus == '0') {
      throw new HttpException('请先前往后台配置上传图片的方式', HttpStatus.BAD_REQUEST);
    }
    const localhostLink = await this.globalConfigService.getConfigs(['localhostLink']);
    const localProxyLink = await this.globalConfigService.getConfigs(['localProxyLink']);
    const serverPath = localProxyLink || localhostLink;
    const localDocPath = `${serverPath ? serverPath : ''}/service_file/${fileName}`;
    switch (storageType) {
      case 'local':
        // 如果是本地直接返回
        return localDocPath;
      default: {
        if (process.env.WISH_ISDEV == 'true') {
          return localDocPath;
        }
        // 读取本地文件file
        const fileObj: {
          filename: string;
          buffer: Buffer;
          size: number;
        } = {
          filename: fileName + extname,
          buffer: fileBuffer,
          size: fileBuffer.length,
        };
        try {
          //node 删除本地文件
          const ossPath = await this.uploadFile(fileObj);
          fs.unlinkSync(filePath);
          return ossPath;
        } catch (error) {
          uploadLogger.error('local_file_upload_failed', error, { filename: fileName, filePath });
          return localDocPath;
        }
      }
    }
  }

  /**
   * @description:上传本地doc文件 传入名字 和路径
   */
  async uploadLocalDocFile({ filename, filePath }) {
    const storageStatus = await this.globalConfigService.getConfigs(['storageStatus']);
    const storageType = (await this.globalConfigService.getConfigs(['storageType'])) as
      | // 腾讯
      'tencent'
      // 阿里
      | 'ali'
      // 图床
      | 'chevereto'
      // Cloudflare R2
      | 'r2'
      // 本地
      | 'local';
    if (storageStatus == '0') {
      throw new HttpException('请先前往后台配置上传图片的方式', HttpStatus.BAD_REQUEST);
    }

    const localhostLink = await this.globalConfigService.getConfigs(['localhostLink']);
    const localProxyLink = await this.globalConfigService.getConfigs(['localProxyLink']);
    const serverPath = localProxyLink || localhostLink;
    const localDocPath = `${serverPath ? serverPath : ''}/service_file/${filename}`;
    switch (storageType) {
      case 'local':
        // 如果是本地直接返回
        return localDocPath;
      default: {
        if (process.env.WISH_ISDEV == 'true') {
          return localDocPath;
        }
        // 读取本地文件file
        const file = fs.readFileSync(filePath);
        const fileObj: {
          filename: string;
          buffer: Buffer;
          size: number;
        } = {
          filename: filename.split('_')[0] + '.docx',
          buffer: file,
          size: file.length,
        };
        try {
          //node 删除本地文件
          const ossPath = await this.uploadFile(fileObj);
          fs.unlinkSync(filePath);
          return ossPath;
        } catch (error) {
          uploadLogger.error('local_doc_upload_failed', error, { filename, filePath });
          return localDocPath;
        }
      }
    }
  }

  async uploadFile(file: any, storageDir?: string) {
    const storageStatus = await this.globalConfigService.getConfigs(['storageStatus']);
    const storageType = (await this.globalConfigService.getConfigs(['storageType'])) as
      | // 腾讯
      'tencent'
      // 阿里
      | 'ali'
      // 图床
      | 'chevereto'
      // Cloudflare R2
      | 'r2'
      // 本地
      | 'local';
    if (storageStatus == '0') {
      throw new HttpException('请先前往后台配置上传图片的方式', HttpStatus.BAD_REQUEST);
    }
    const isFileUpload = file && typeof file === 'object' && Buffer.isBuffer(file.buffer);
    uploadLogger.debug('upload_route', { storageType, mode: isFileUpload ? 'file' : 'url', dir: storageDir });
    // 获取文件后缀名
    if (!isFileUpload) {
      // 链接 上传
      const filename = this.normalizeFilenameFromUrl(file, undefined, '.bin');
      // 随机名称
      switch (storageType) {
        case 'local':
          return this.uploadFileByLocal({ url: file });
        case 'tencent':
          return this.uploadFileByTencentCosFromUrl({ filename, url: file, dir: storageDir });
        case 'ali':
          return this.uploadFileByAliOssFromUrl({ filename, url: file, dir: storageDir });
        case 'chevereto':
          return this.uploadFileByCheveretoFromUrl({ filename, url: file, dir: storageDir });
        case 'r2':
          return this.uploadFileByR2FromUrl({ filename, url: file, dir: storageDir });
      }
    } else {
      // file对象上传
      const {
        filename: name,
        buffer,
        dir = 'ai',
        mimetype,
      } = file as {
        filename: string;
        buffer: Buffer;
        dir: string;
        mimetype: string;
      };
      const fileTyle = mimetype ? mimetype?.split('/')[1] : '';
      // 获取文件后缀名
      const extname = NodePath.extname(file.originalname || name)
        ?.split('_')[0]
        ?.split('?')[0];
      const filename = `${name?.split('.')[0] || ''}${createRandomUid() + new Date().getTime()}${extname}`;

      switch (storageType) {
        case 'tencent': {
          return this.uploadFileByTencentCos({ filename, buffer, dir, fileTyle });
        }
        case 'ali': {
          return await this.uploadFileByAliOss({ filename, buffer, dir, fileTyle });
        }
        case 'chevereto': {
          const { filename, buffer: fromBuffer, dir } = file;
          return await this.uploadFileByChevereto({ filename, buffer: fromBuffer.toString('base64'), dir, fileTyle });
        }
        case 'r2': {
          return this.uploadFileByR2({ filename, buffer, dir, contentType: mimetype });
        }
        case 'local': {
          return await this.uploadFileByLocal({ file });
        }
        default: {
          return this.uploadFileByTencentCos({ filename, buffer, dir, fileTyle });
        }
      }
    }
  }

  async getUploadType() {
    const storageStatus = await this.globalConfigService.getConfigs(['storageStatus']);
    const storageType = await this.globalConfigService.getConfigs(['storageType']);
    if (storageStatus !== '0' && ['tencent', 'ali', 'chevereto', 'r2', 'local'].includes(storageType)) {
      return storageType;
    }
    const {
      tencentCosStatus = 0,
      aliOssStatus = 0,
      cheveretoStatus = 0,
      r2Status = 0,
      localStatus = 0,
    } = await this.globalConfigService.getConfigs(['tencentCosStatus', 'aliOssStatus', 'cheveretoStatus', 'r2Status', 'localStatus']);
    if (Number(r2Status)) {
      return 'r2';
    }
    if (Number(tencentCosStatus)) {
      return 'tencent';
    }
    if (Number(aliOssStatus)) {
      return 'ali';
    }
    if (Number(cheveretoStatus)) {
      return 'chevereto';
    }
    if (Number(localStatus)) {
      return 'local';
    }
  }

  async requireImageStorage() {
    const storageStatus = await this.globalConfigService.getConfigs(['storageStatus']);
    const storageType = await this.getUploadType();
    if (storageStatus === '0' || !storageType) {
      throw new HttpException('图片存储未配置或已关闭，请在后台存储设置中启用', HttpStatus.BAD_REQUEST);
    }
    if (storageType === 'local') {
      const { localProxyLink, localhostLink } = await this.globalConfigService.getConfigs(['localProxyLink', 'localhostLink']);
      const base = localProxyLink || localhostLink;
      if (!URL.canParse(base) || !['http:', 'https:'].includes(new URL(base).protocol)) {
        throw new HttpException('本地存储缺少有效的访问域名，请检查后台存储设置', HttpStatus.BAD_REQUEST);
      }
      const dir = WishUtils.getLocalStoragePath();
      try {
        await fs.promises.mkdir(dir, { recursive: true });
        await fs.promises.access(dir, fs.constants.W_OK);
      } catch {
        throw new HttpException('本地存储目录不可写，请检查目录权限', HttpStatus.SERVICE_UNAVAILABLE);
      }
    }
    return storageType;
  }

  async uploadBufferByConfiguredStorage({
    ownerId,
    filename,
    buffer,
    dir = 'aigc',
    contentType,
  }: {
    ownerId?: number;
    filename: string;
    buffer: Buffer;
    dir?: string;
    contentType?: string;
  }): Promise<{ storageType: string; url: string }> {
    if (dir === 'audio') return savePrivateAudio(ownerId, filename, buffer);
    const storageType = await this.requireImageStorage();

    const fileTyle = contentType?.split('/')[1] || NodePath.extname(filename).replace('.', '') || 'png';
    let url: string;
    switch (storageType) {
      case 'r2':
        url = await this.uploadFileByR2({ filename, buffer, dir, contentType });
        break;
      case 'ali':
        url = (await this.uploadFileByAliOss({ filename, buffer, dir, fileTyle })) as string;
        break;
      case 'tencent':
        url = (await this.uploadFileByTencentCos({ filename, buffer, dir, fileTyle })) as string;
        break;
      case 'chevereto':
        url = await this.uploadFileByChevereto({ filename, buffer: buffer.toString('base64'), dir, fileTyle });
        break;
      case 'local':
        url = await this.uploadBufferByLocal({ filename, buffer });
        break;
      default:
        throw new HttpException(`不支持的存储类型: ${storageType}`, HttpStatus.BAD_REQUEST);
    }
    return { storageType, url };
  }

  async uploadRenderedVideo(ownerId: number, filename: string, path: string) {
    if (await this.requireImageStorage() === 'local') {
      const url = await this.saveLocal(filename, dest => fs.promises.copyFile(path, dest, fs.constants.COPYFILE_EXCL));
      return { storageType: 'local', url };
    }
    return this.uploadBufferByConfiguredStorage({
      ownerId, filename, buffer: await fs.promises.readFile(path), dir: 'video', contentType: 'video/mp4',
    });
  }

  private uploadBufferByLocal({ filename, buffer }: { filename: string; buffer: Buffer }) {
    return this.saveLocal(filename, dest => fs.promises.writeFile(dest, buffer));
  }

  private async saveLocal(filename: string, write: (dest: string) => Promise<void>) {
    const storagePath = WishUtils.getLocalStoragePath();
    if (!fs.existsSync(storagePath)) fs.mkdirSync(storagePath, { recursive: true });
    const safeFilename = NodePath.basename(filename);
    await write(NodePath.join(storagePath, safeFilename));
    const localhostLink = await this.globalConfigService.getConfigs(['localhostLink']);
    const localProxyLink = await this.globalConfigService.getConfigs(['localProxyLink']);
    return `${localProxyLink || localhostLink}/service_file/${encodeURIComponent(safeFilename)}`;
  }

  async uploadFileFromUrl({ filename, url, dir = 'mj' }) {
    dir = process.env.ISDEV ? 'mjdev' : dir;
    const normalizedFilename = this.normalizeFilenameFromUrl(url, filename, '.bin');
    const storageStatus = await this.globalConfigService.getConfigs(['storageStatus']);
    const storageType = await this.globalConfigService.getConfigs(['storageType']);
    if (storageStatus !== '0') {
      switch (storageType) {
        case 'r2':
          return this.uploadFileByR2FromUrl({ filename: normalizedFilename, url, dir });
        case 'tencent':
          return this.uploadFileByTencentCosFromUrl({ filename: normalizedFilename, url, dir });
        case 'ali':
          return this.uploadFileByAliOssFromUrl({ filename: normalizedFilename, url, dir });
        case 'chevereto':
          return this.uploadFileByCheveretoFromUrl({ filename: normalizedFilename, url, dir });
      }
    }
    const {
      tencentCosStatus = 0,
      aliOssStatus = 0,
      cheveretoStatus = 0,
      r2Status = 0,
      localStatus = 0,
    } = await this.globalConfigService.getConfigs(['tencentCosStatus', 'aliOssStatus', 'cheveretoStatus', 'r2Status', 'localStatus']);
    if (!Number(tencentCosStatus) && !Number(aliOssStatus) && !Number(cheveretoStatus) && !Number(r2Status) && !Number(localStatus)) {
      throw new HttpException('请先前往后台配置上传图片的方式', HttpStatus.BAD_REQUEST);
    }
    if (Number(r2Status)) {
      return this.uploadFileByR2FromUrl({ filename: normalizedFilename, url, dir });
    }
    if (Number(tencentCosStatus)) {
      return this.uploadFileByTencentCosFromUrl({ filename: normalizedFilename, url, dir });
    }
    if (Number(aliOssStatus)) {
      const res = await this.uploadFileByAliOssFromUrl({ filename: normalizedFilename, url, dir });
      return res;
    }
    if (Number(cheveretoStatus)) {
      return await this.uploadFileByCheveretoFromUrl({ filename: normalizedFilename, url, dir });
    }

    if (Number(localStatus)) {
      const path = require('path');
      const ext = path.extname(normalizedFilename).toLowerCase();
      const finalName = ext ? normalizedFilename : `${this.buildUniqueName()}.bin`;
      try {
        const storageDir = WishUtils.getLocalStoragePath();
        if (!fs.existsSync(storageDir)) {
          fs.mkdirSync(storageDir, { recursive: true });
        }
        const targetFile = path.join(storageDir, finalName);
        await fs.promises.writeFile(targetFile, await this.getBufferFromUrl(url));
        const localhostLink = await this.globalConfigService.getConfigs(['localhostLink']);
        const localProxyLink = await this.globalConfigService.getConfigs(['localProxyLink']);
        const base = localProxyLink || localhostLink;
        return `${base}/service_file/${finalName}`;
      } catch (error) {
        uploadLogger.error('failed', error, { provider: 'local', dir, url });
        throw new HttpException('下载图片失败[local]', HttpStatus.BAD_REQUEST);
      }
    }
  }

  private normalizeR2PublicDomain(publicDomain: string) {
    const domain = String(publicDomain || '')
      .trim()
      .replace(/\/+$/, '');
    if (!domain) {
      throw new HttpException('请配置 Cloudflare R2 公开访问域名', HttpStatus.BAD_REQUEST);
    }
    return /^https?:\/\//i.test(domain) ? domain : `https://${domain}`;
  }

  private buildR2ObjectUrl(publicDomain: string, key: string) {
    const encodedKey = key
      .split('/')
      .map((part) => encodeURIComponent(part))
      .join('/');
    return `${this.normalizeR2PublicDomain(publicDomain)}/${encodedKey}`;
  }

  private sanitizeUploadDir(dir?: string) {
    const sanitized = String(dir || 'uploads')
      .split('/')
      .map((part) => part.replace(/[^a-zA-Z0-9_-]/g, ''))
      .filter(Boolean)
      .join('/');
    return sanitized || 'uploads';
  }

  private buildDirectUploadKey(filename?: string, dir?: string) {
    const ext = this.getCleanExtFromFilename(filename).replace(/[^a-zA-Z0-9.]/g, '').slice(0, 12);
    return `${this.sanitizeUploadDir(dir)}/${this.buildUniqueName()}${ext}`;
  }

  async getDirectUploadSession({
    filename,
    size,
    dir = 'uploads',
    expireSeconds = 300,
  }: {
    filename?: string;
    contentType?: string;
    size?: number;
    dir?: string;
    expireSeconds?: number;
  }) {
    const storageStatus = await this.globalConfigService.getConfigs(['storageStatus']);
    const storageType = await this.getUploadType();
    if (storageStatus === '0' || !storageType) {
      throw new HttpException('请先前往后台配置上传文件的方式', HttpStatus.BAD_REQUEST);
    }
    if (!['r2', 'ali', 'tencent'].includes(storageType)) {
      return { mode: 'proxy', storageType };
    }

    const normalizedContentType = attachmentType(filename);
    // Older clients without a trustworthy size can still use authenticated multipart upload.
    if (!Number.isSafeInteger(size) || size <= 0) return { mode: 'proxy', storageType };
    if (size > maxAttachmentBytes) throw new HttpException('文件超出大小限制', HttpStatus.PAYLOAD_TOO_LARGE);
    const expiresIn = Number.isFinite(expireSeconds) ? Math.max(60, Math.min(900, expireSeconds)) : 300;
    const key = this.buildDirectUploadKey(filename, dir);

    if (storageType === 'r2') {
      const { client, bucket, publicDomain } = await this.createR2Client();
      try {
        const uploadUrl = await getSignedUrl(
          client,
          new PutObjectCommand({ Bucket: bucket, Key: key, ContentType: normalizedContentType, ContentLength: size }),
          { expiresIn, signableHeaders: new Set(['content-type', 'content-length']) },
        );
        return {
          mode: 'direct',
          storageType,
          method: 'PUT',
          uploadUrl,
          publicUrl: this.buildR2ObjectUrl(publicDomain, key),
          headers: { 'Content-Type': normalizedContentType },
          expiresIn,
        };
      } finally {
        client.destroy();
      }
    }

    if (storageType === 'ali') {
      const policy = await this.getAliOssPostPolicy(key, normalizedContentType, size, expiresIn);
      const acceleratedDomain = await this.globalConfigService.getConfigs(['aliOssAcceleratedDomain']);
      const publicBase = acceleratedDomain
        ? this.normalizeR2PublicDomain(String(acceleratedDomain))
        : String(policy.host).replace(/\/+$/, '');
      return {
        mode: 'direct',
        storageType,
        method: 'POST',
        uploadUrl: policy.host,
        publicUrl: `${publicBase}/${key.split('/').map(encodeURIComponent).join('/')}`,
        fields: {
          key,
          'Content-Type': normalizedContentType,
          policy: policy.policy,
          ...policy.fields,
          success_action_status: '200',
        },
        expiresIn,
      };
    }

    const { Bucket, Region, SecretId, SecretKey, acceleratedDomain } = await this.getUploadConfig('tencent');
    if (!Bucket || !Region || !SecretId || !SecretKey) {
      throw new HttpException('腾讯云 COS 配置不完整', HttpStatus.BAD_REQUEST);
    }
    const client = new TENCENTCOS({ SecretId, SecretKey });
    const uploadUrl = await new Promise<string>((resolve, reject) => {
      client.getObjectUrl(
        {
          Bucket: removeSpecialCharacters(Bucket),
          Region: removeSpecialCharacters(Region),
          Key: key,
          Method: 'PUT',
          Headers: { 'Content-Type': normalizedContentType, 'Content-Length': String(size) },
          Sign: true,
          Expires: expiresIn,
          Protocol: 'https:',
        },
        (error, data) => (error ? reject(error) : resolve(data.Url)),
      );
    });
    const publicBase = acceleratedDomain
      ? this.normalizeR2PublicDomain(String(acceleratedDomain))
      : `https://${removeSpecialCharacters(Bucket)}.cos.${removeSpecialCharacters(Region)}.myqcloud.com`;
    return {
      mode: 'direct',
      storageType,
      method: 'PUT',
      uploadUrl,
      publicUrl: `${publicBase}/${key.split('/').map(encodeURIComponent).join('/')}`,
      headers: { 'Content-Type': normalizedContentType },
      expiresIn,
    };
  }

  private async createR2Client() {
    const { accountId, accessKeyId, secretAccessKey, bucket, publicDomain } = await this.getUploadConfig('r2');
    if (!accountId || !accessKeyId || !secretAccessKey || !bucket || !publicDomain) {
      throw new HttpException('Cloudflare R2 配置不完整', HttpStatus.BAD_REQUEST);
    }
    if (!/^[a-f0-9]{32}$/i.test(String(accountId).trim())) throw new HttpException('R2 账户编号无效', HttpStatus.BAD_REQUEST);
    const client = new S3Client({
      region: 'auto',
      endpoint: `https://${String(accountId).trim()}.r2.cloudflarestorage.com`,
      credentials: {
        accessKeyId: String(accessKeyId).trim(),
        secretAccessKey: String(secretAccessKey).trim(),
      },
    });
    return { client, bucket: String(bucket).trim(), publicDomain: String(publicDomain).trim() };
  }

  async uploadFileByR2({ filename, buffer, dir = 'ai', contentType }: { filename: string; buffer: Buffer; dir?: string; contentType?: string }) {
    const { client, bucket, publicDomain } = await this.createR2Client();
    const key = `${String(dir || 'ai').replace(/^\/+|\/+$/g, '')}/${filename || `${createRandomUid()}.bin`}`;
    try {
      uploadLogger.debug('started', { provider: 'r2', dir, filename });
      await client.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: key,
          Body: buffer,
          ...(contentType ? { ContentType: contentType } : {}),
        }),
      );
      const url = this.buildR2ObjectUrl(publicDomain, key);
      uploadLogger.debug('completed', { provider: 'r2', dir, filename, url });
      return url;
    } catch (error) {
      uploadLogger.error('failed', error, { provider: 'r2', dir, filename });
      throw new HttpException('上传文件失败[Cloudflare R2]', HttpStatus.BAD_REQUEST);
    } finally {
      client.destroy();
    }
  }

  async uploadFileByR2FromUrl({ filename, url, dir = 'aigc' }: { filename: string; url: string; dir?: string }) {
    try {
      const { buffer, contentType } = await downloadPublicContent(url, 80 * 1024 * 1024, 60000);
      return await this.uploadFileByR2({ filename, buffer, dir, contentType });
    } catch (error) {
      if (error instanceof HttpException) throw error;
      uploadLogger.error('failed', error, { provider: 'r2', dir, url, filename });
      throw new HttpException('下载并上传文件失败[Cloudflare R2]', HttpStatus.BAD_REQUEST);
    }
  }

  /*本体上传*/
  async uploadFileByLocal({
    file,
    url,
  }: {
    file?: any;
    // url 通过url保存
    // file 通过文件保存
    url?: string;
  }) {
    const filePath = WishUtils.getLocalStoragePath();
    // 通过url上传
    if (url) {
      const fileName = this.normalizeFilenameFromUrl(url, undefined, '.bin');
      await fs.promises.writeFile(NodePath.join(filePath, fileName), await this.getBufferFromUrl(url));
      try {
        uploadLogger.debug('started', { provider: 'local', url, filename: fileName });
        const localhostLink = await this.globalConfigService.getConfigs(['localhostLink']);
        return new Promise((resolve, reject) => {
          const localUrl = `${localhostLink}/service_file/${fileName}`;
          uploadLogger.debug('completed', { provider: 'local', url: localUrl, filename: fileName });
          resolve(localUrl);
        });
      } catch (error) {
        uploadLogger.error('failed', error, { provider: 'local', url, filename: fileName });
        throw new HttpException('上传图片失败[local]', HttpStatus.BAD_REQUEST);
      }
    }
    // 通过文件上传
    if (file) {
      // 获取文件后缀名
      const extname = NodePath.extname(file.originalname);
      // 随机名称
      const fileName = `${createRandomUid() + new Date().getTime()}${extname}`;
      // 把file存入本地
      await fs.writeFileSync(`${filePath}/${fileName}`, file.buffer);
      try {
        uploadLogger.debug('started', { provider: 'local', filename: fileName });
        const localhostLink = await this.globalConfigService.getConfigs(['localhostLink']);
        const localProxyLink = await this.globalConfigService.getConfigs(['localProxyLink']);
        return new Promise(async (resolve, reject) => {
          const localUrl = `${localProxyLink || localhostLink}/service_file/${fileName}`;
          uploadLogger.debug('completed', { provider: 'local', url: localUrl, filename: fileName });
          resolve(localUrl);
        });
      } catch (error) {
        uploadLogger.error('failed', error, { provider: 'local', filename: fileName });
        throw new HttpException('上传图片失败[local]', HttpStatus.BAD_REQUEST);
      }
    }
  }

  /* 通过腾讯云上传图片 */
  async uploadFileByTencentCos({ filename, buffer, dir, fileTyle }) {
    const { Bucket, Region, SecretId, SecretKey } = await this.getUploadConfig('tencent');
    this.tencentCos = new TENCENTCOS({ SecretId, SecretKey, FileParallelLimit: 10 });
    try {
      return new Promise(async (resolve, reject) => {
        const type = fileTyle || 'png';
        this.tencentCos.putObject(
          {
            Bucket: removeSpecialCharacters(Bucket),
            Region: removeSpecialCharacters(Region),
            Key: `${dir}/${filename || `${createRandomUid()}.${fileTyle}`}`,
            StorageClass: 'STANDARD',
            Body: buffer,
          },
          async (err, data) => {
            if (err) {
              uploadLogger.error('failed', err, { provider: 'tencent', dir, filename, raw: err });
              return reject(err);
            }
            let locationUrl = data.Location.replace(/^(http:\/\/|https:\/\/|\/\/|)(.*)/, 'https://$2');
            const { acceleratedDomain } = await this.getUploadConfig('tencent');
            if (acceleratedDomain) {
              locationUrl = locationUrl.replace(/^(https:\/\/[^/]+)(\/.*)$/, `https://${acceleratedDomain}$2`);
              uploadLogger.debug('accelerated_domain_applied', { provider: 'tencent', url: locationUrl });
            }
            return resolve(locationUrl);
          },
        );
      });
    } catch (error) {
      uploadLogger.error('failed', error, { provider: 'tencent', dir, filename });
      throw new HttpException('上传图片失败[ten]', HttpStatus.BAD_REQUEST);
    }
  }

  // 腾讯云审核图片
  async checkImageByTencentCos(url: string): Promise<boolean> {
    const { Bucket, Region, SecretId, SecretKey } = await this.getUploadConfig('tencent');
    this.tencentCos = new TENCENTCOS({ SecretId, SecretKey });
    return new Promise((resolve, reject) => {
      this.tencentCos.request(
        {
          Bucket: removeSpecialCharacters(Bucket),
          Region: removeSpecialCharacters(Region),
          Method: 'GET',
          key: createRandomUid() + '.png',
          Query: {
            'ci-process': 'sensitive-content-recognition', // * 固定值，必须
            // 'biz-type': 'Porn', // * 审核类型，非必须    审核类型，可选 Porn（涉黄）、Terrorist（涉暴恐）、Politics（涉政）、Ads（广告）四种，多种识别类型通过逗号分隔，例如 Porn,Ads 表示对文件进行涉黄及广告审核
            'detect-url': url, // * 审核任意公网可访问的图片链接，非必须
            // interval: 5, // * 审核 GIF 动图时，每隔interval帧截取一帧，非必须
            // 'max-frames': 5, // * 审核 GIF 动图时，最大截帧数，非必须
            'large-image-detect': '1', // * 是否需要压缩图片后再核，非必须
            // dataid: '123', // * 自定义图片标识，非必须
          },
        },
        function (err, data) {
          if (err) {
            uploadLogger.error('audit_failed', err, { provider: 'tencent', url, raw: err });
          } else {
            uploadLogger.debug('audit_completed', { provider: 'tencent', url, raw: data });

            let is = true;
            const { AdsInfo, PoliticsInfo, PornInfo, TerrorismInfo } = data.RecognitionResult;
            if (AdsInfo && AdsInfo.Code != 0) {
              is = false;
            }
            if (PoliticsInfo && PoliticsInfo.Code != 0) {
              is = false;
            }
            if (PornInfo && PornInfo.Code != 0) {
              is = false;
            }
            if (TerrorismInfo && TerrorismInfo.Code != 0) {
              is = false;
            }

            resolve(is);
          }
        },
      );
    });
  }

  /* 腾讯云通过url上传mj图片 */
  async uploadFileByTencentCosFromUrl({ filename, url, dir = 'dir' }: { filename: string; url: string; dir?: string }) {
    try {
      const buffer = await this.getBufferFromUrl(url);
      return await this.uploadFileByTencentCos({ filename, buffer, dir, fileTyle: '' });
    } catch (error) {
      uploadLogger.error('failed', error, { provider: 'tencent', dir, url });
      throw new HttpException('上传图片失败[ten][url]', HttpStatus.BAD_REQUEST);
    }
  }

  /* 通过阿里云上传图片 */
  async uploadFileByAliOss({ filename, buffer, dir, fileTyle = 'png' }) {
    const { region, bucket, accessKeyId, accessKeySecret } = await this.getUploadConfig('ali');
    const client = new ALIOSS({
      region: removeSpecialCharacters(region),
      ...this.ossClientOptions,
      accessKeyId,
      accessKeySecret,
      bucket: removeSpecialCharacters(bucket),
      secure: true,
      timeout: 180000,
      agent: new (require('https').Agent)({ keepAlive: true, maxSockets: 50 }),
    });
    try {
      uploadLogger.debug('started', { provider: 'ali', dir, filename });
      const key = `${dir}/${filename || `${createRandomUid()}.${fileTyle}`}`;
      const result = await client.put(key, buffer, { headers: this.ossAclHeaders });
      const url = await this.ossMediaUrl(result.url);
      uploadLogger.debug('completed', { provider: 'ali', dir, filename, url });
      return url;
    } catch (error) {
      uploadLogger.error('failed', error, { provider: 'ali', dir, filename });
      throw new HttpException('上传图片失败[ali]', HttpStatus.BAD_REQUEST);
    }
  }

  /* 阿里云通过url上传mj图片 */
  async uploadFileByAliOssFromUrl({ filename, url, dir }: { filename: string; url: string; dir?: string }) {
    const { region, bucket, accessKeyId, accessKeySecret } = await this.getUploadConfig('ali');
    const client = new ALIOSS({
      region,
      ...this.ossClientOptions,
      accessKeyId,
      accessKeySecret,
      bucket,
      secure: true,
      timeout: 300000,
      agent: new (require('https').Agent)({ keepAlive: true, maxSockets: 50 }),
    });
    const temporary = await fs.promises.mkdtemp(NodePath.join(require('os').tmpdir(), 'openflower-media-'));
    const tmpFile = NodePath.join(temporary, 'upload');
    try {
      const key = `${dir || 'aigc'}/${filename}`;
      const downloadStart = Date.now();
      await fs.promises.writeFile(tmpFile, await this.getBufferFromUrl(url), { mode: 0o600, flag: 'wx' });
      const downloadMs = Date.now() - downloadStart;
      uploadLogger.debug('downloaded', { provider: 'ali', dir, url, costMs: downloadMs });
      const stat = fs.statSync(tmpFile);
      const size = stat.size || 0;
      let checkpoint: any = undefined;
      const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
      const putSimple = async () => {
        const start = Date.now();
        const res = await client.put(key, tmpFile, {
          headers: { 'x-oss-storage-class': 'Standard', ...this.ossAclHeaders, 'x-oss-forbid-overwrite': 'true' },
        });
        const cost = Date.now() - start;
        uploadLogger.debug('completed', { provider: 'ali', dir, filename, mode: 'simple', costMs: cost });
        return res;
      };
      const putMultipart = async (parallel: number, partSize: number) => {
        const start = Date.now();
        const res = await client.multipartUpload(key, tmpFile, {
          parallel,
          partSize,
          checkpoint,
          headers: this.ossAclHeaders,
          progress: (p: number, cpt: any) => {
            checkpoint = cpt;
          },
        });
        const cost = Date.now() - start;
        uploadLogger.debug('completed', { provider: 'ali', dir, filename, mode: 'multipart', costMs: cost, parallel, partSize });
        return res;
      };
      const withRetry = async (exec: () => Promise<any>, adjust?: (err: any, attempt: number) => void, tries = 3) => {
        let lastErr: any = null;
        for (let i = 0; i < tries; i++) {
          try {
            return await exec();
          } catch (e: any) {
            lastErr = e;
            uploadLogger.warn('retrying', { provider: 'ali', dir, filename, attempt: i + 1, reason: e?.message || e });
            if (adjust) adjust(e, i);
            const backoff = Math.min(16000, 1000 * Math.pow(2, i));
            await wait(backoff);
          }
        }
        throw lastErr;
      };
      let result: any = null;
      if (size > 20 * 1024 * 1024) {
        let parallel = 8;
        let partSz = 10 * 1024 * 1024;
        result = await withRetry(
          async () => putMultipart(parallel, partSz),
          (err, attempt) => {
            const name = String(err?.name || err?.message || '').toLowerCase();
            if (name.includes('timeout')) {
              parallel = Math.max(4, parallel - 2);
              partSz = Math.max(6 * 1024 * 1024, partSz - 2 * 1024 * 1024);
            }
          },
          4,
        );
      } else {
        result = await withRetry(async () => putSimple(), undefined, 3);
      }
      const defaultHost = this.oss?.origin || `https://${removeSpecialCharacters(bucket)}.${removeSpecialCharacters(region)}.aliyuncs.com`;
      return await this.ossMediaUrl(result?.url || `${defaultHost}/${key}`);
    } catch (error) {
      uploadLogger.error('failed', error, { provider: 'ali', dir, url, filename });
      throw new HttpException('上传图片失败[ALI][url]', HttpStatus.BAD_REQUEST);
    } finally {
      await fs.promises.rm(temporary, { recursive: true, force: true });
    }
  }

  /* 通过三方图床上传图片 */
  async uploadFileByChevereto({ filename = '', buffer, dir = 'ai', fileTyle = 'png' }) {
    const { key, uploadPath } = await this.getUploadConfig('chevereto');
    const url = approvedCredentialTarget(uploadPath, 'chevereto');
    const formData = new FormData();
    formData.append('source', buffer);
    formData.append('key', key);
    try {
      const res = await axios.post(url, formData, {
        headers: { 'X-API-Key': key }, maxRedirects: 0, timeout: 60000,
      });
      if (res?.status === 200) {
        return res.data.image.url;
      } else {
        uploadLogger.error('failed', new Error(res?.data?.error?.message || 'Chevereto upload failed'), {
          provider: 'chevereto',
          dir,
          filename,
          code: res?.data?.code,
          raw: res?.data,
        });
      }
    } catch (error) {
      uploadLogger.error('failed', error, { provider: 'chevereto', dir, filename });
      throw new HttpException(`上传图片失败[Chevereto|buffer] --> ${error.response?.data.error.message}`, HttpStatus.BAD_REQUEST);
    }
  }

  /* 通过Url直接上传到图床 */
  async uploadFileByCheveretoFromUrl({ filename, url, dir }: { filename: string; url: string; dir?: string }) {
    try {
      const buffer = await this.getBufferFromUrl(url);
      return await this.uploadFileByChevereto({ filename, buffer, dir: dir || 'aigc' });
    } catch (error) {
      uploadLogger.error('failed', error, { provider: 'chevereto', dir, url, filename });
      throw new HttpException(error.response, HttpStatus.BAD_REQUEST);
    }
  }

  /* 获取cos上传配置 */
  async getUploadConfig(type) {
    if (type === 'ali') {
      if (this.oss) {
        const { region, bucket, accessKeyId, accessKeySecret } = this.oss;
        return { region, bucket, accessKeyId, accessKeySecret };
      }
      const {
        aliOssRegion: region,
        aliOssBucket: bucket,
        aliOssAccessKeyId: accessKeyId,
        aliOssAccessKeySecret: accessKeySecret,
      } = await this.globalConfigService.getConfigs(['aliOssRegion', 'aliOssBucket', 'aliOssAccessKeyId', 'aliOssAccessKeySecret']);

      return { region, bucket, accessKeyId, accessKeySecret };
    }
    if (type === 'tencent') {
      const {
        cosBucket: Bucket,
        cosRegion: Region,
        cosSecretId: SecretId,
        cosSecretKey: SecretKey,
        tencentCosAcceleratedDomain: acceleratedDomain,
      } = await this.globalConfigService.getConfigs(['cosBucket', 'cosRegion', 'cosSecretId', 'cosSecretKey', 'tencentCosAcceleratedDomain']);
      return { Bucket, Region, SecretId, SecretKey, acceleratedDomain };
    }
    if (type === 'chevereto') {
      const { cheveretoKey: key, cheveretoUploadPath: uploadPath } = await this.globalConfigService.getConfigs([
        'cheveretoKey',
        'cheveretoUploadPath',
      ]);
      return { key, uploadPath };
    }
    if (type === 'r2') {
      const {
        r2AccountId: accountId,
        r2AccessKeyId: accessKeyId,
        r2SecretAccessKey: secretAccessKey,
        r2Bucket: bucket,
        r2PublicDomain: publicDomain,
      } = await this.globalConfigService.getConfigs(['r2AccountId', 'r2AccessKeyId', 'r2SecretAccessKey', 'r2Bucket', 'r2PublicDomain']);
      return { accountId, accessKeyId, secretAccessKey, bucket, publicDomain };
    }
  }

  private async getAliOssPostPolicy(key: string, contentType: string, size: number, expireSeconds: number) {
    const { region, bucket, accessKeyId, accessKeySecret } = await this.getUploadConfig('ali');
    const host = this.oss?.origin || `https://${removeSpecialCharacters(bucket)}.${removeSpecialCharacters(region)}.aliyuncs.com`;
    const now = new Date();
    const expiration = new Date(now.getTime() + expireSeconds * 1000).toISOString();
    const conditions = [
      ['eq', '$key', key],
      ['eq', '$Content-Type', contentType],
      ['content-length-range', size, size],
    ];
    if (this.oss) {
      const date = now.toISOString().replace(/[-:]|\.\d{3}/g, '');
      const fields = {
        'x-oss-signature-version': 'OSS4-HMAC-SHA256',
        'x-oss-credential': `${accessKeyId}/${date.slice(0, 8)}/${region.slice(4)}/oss/aliyun_v4_request`,
        'x-oss-date': date,
      };
      const policyObj = {
        expiration,
        conditions: [...conditions, { bucket }, { success_action_status: '200' }, ...Object.entries(fields).map(([k, v]) => ({ [k]: v }))],
      };
      const client = new ALIOSS({ region, bucket, accessKeyId, accessKeySecret, secure: true, authorizationV4: true });
      const policy = Buffer.from(JSON.stringify(policyObj)).toString('base64');
      return { host, policy, fields: { ...fields, 'x-oss-signature': client.signPostObjectPolicyV4(policyObj, now) } };
    }
    const policyObj = { expiration, conditions };
    const policy = Buffer.from(JSON.stringify(policyObj)).toString('base64');
    const signature = createHmac('sha1', accessKeySecret).update(policy).digest('base64');
    return { host, policy, fields: { OSSAccessKeyId: accessKeyId, signature } };
  }

  /* 将MJ图片地址转为buffer */
  async getBufferFromUrl(url: string) {
    return downloadPublicMedia(url, 80 * 1024 * 1024, 60000);
  }
}
