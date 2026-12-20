import { KmGateway } from '@/modules/auth/km-gateway';
import { RedisCacheService } from '@/modules/redisCache/redisCache.service';
import { ExecutionContext, HttpException, HttpStatus, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import * as jwt from 'jsonwebtoken';
import { ModuleRef } from '@nestjs/core';
import { ModelsellCredentialService } from '@/modules/modelsell/modelsell-credential.service';
@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  protected readonly loadModelCredential: boolean = true;
  constructor(
    private redisCacheService: RedisCacheService,
    private readonly moduleRef: ModuleRef,
    private readonly modelsellCredentialService: ModelsellCredentialService,
  ) {
    super();
  }

  async canActivate(context) {
    const start = Date.now();
    let jwtVerifyMs = 0;
    let redisCheckMs = 0;
    if (!this.redisCacheService) {
      this.redisCacheService = this.moduleRef.get(RedisCacheService, { strict: false });
    }
    const request = context.switchToHttp().getRequest();
    const token = this.extractToken(request);
    const jwtStart = Date.now();
    request.user = this.validateToken(token);
    jwtVerifyMs = Date.now() - jwtStart;
    const redisStart = Date.now();
    await this.redisCacheService.checkTokenAuth(token, request);
    redisCheckMs = Date.now() - redisStart;
    if (request.user.km) {
      request.kmScope = { gateway: new KmGateway(this.redisCacheService.getClient()), jti: request.user.jti, owner: Number(request.user.id) };
    }
    request.modelsellCredential = this.loadModelCredential && !request.user.km
      ? await this.modelsellCredentialService.resolveEnabled(Number(request.user.id))
      : null;
    const totalMs = Date.now() - start;
    if (totalMs > 300) {
      Logger.warn(
        `auth_guard_slow url=${String(request.originalUrl || request.url || '').split('?')[0]} userId=${request.user?.id || ''} role=${request.user?.role || ''} jwtVerifyMs=${jwtVerifyMs} redisCheckMs=${redisCheckMs} totalMs=${totalMs}`,
        'JwtAuthGuard',
      );
    }
    return true;
  }

  private extractToken(request) {
    /* 只认 Authorization 头。任何客户端可控的请求头都不得作为身份来源 */
    if (!request.headers.authorization) {
      return null;
    }
    const parts = request.headers.authorization.split(' ');
    if (parts.length !== 2 || parts[0] !== 'Bearer') {
      return null;
    }
    return parts[1];
  }

  private validateToken(token) {
    try {
      return jwt.verify(token, process.env.JWT_SECRET);
    } catch (error) {
      throw new HttpException('亲爱的用户,请登录后继续操作,我们正在等您的到来！', HttpStatus.UNAUTHORIZED);
    }
  }

  handleRequest(err, user, info) {
    if (err || !user) {
      Logger.error(`error:${JSON.stringify(err)}`, 'JwtAuthGuard');
      throw err || new UnauthorizedException();
    }
    return user;
  }
}

// Credential settings must remain reachable when a saved provider fails validation.
@Injectable()
export class SessionOnlyAuthGuard extends JwtAuthGuard {
  protected readonly loadModelCredential = false;
}

// Guests can view the public catalog. Never treat an invalid session as a guest.
@Injectable()
export class OptionalCatalogGuard extends SessionOnlyAuthGuard {
  async canActivate(context: ExecutionContext) {
    if (!context.switchToHttp().getRequest().headers.authorization) return true;
    return super.canActivate(context);
  }
}
