import { VerifyCodeDto } from './../verification/dto/verifyCode.dto';
import { UserLoginDto } from './dto/authLogin.dto';
import { Controller, Post, UseGuards, Body, Get, Header, HttpStatus, Query, Render, Res, Req } from '@nestjs/common';
import { SessionOnlyAuthGuard } from '@/common/auth/jwtAuth.guard';
import {
  publicTurnstileConfig, renderSsoVerification, RequireTurnstile, TURNSTILE_CHALLENGE_HEADER, TurnstileGuard,
} from './turnstile.guard';
import { GoogleAuthGuard, GoogleOAuthCallback } from './google-auth.guard';
import { AuthService } from './auth.service';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { UserRegisterDto } from './dto/authRegister.dto';
import { Request, Response } from 'express';
import { UpdatePasswordDto } from './dto/updatePassword.dto';
import { UpdateUserPhoneDto } from './dto/updatePassByOther.dto';
import { SendPhoneCodeDto } from './dto/sendPhoneCode.dto';
import { UserRegisterByPhoneDto } from './dto/userRegisterByPhone.dto';
import { LoginByPhoneDto } from './dto/loginByPhone.dt';
import { LoginByPhoneVerifyDto } from './dto/LoginByPhoneVerify.dt';
import { AdminLoginDto } from './dto/adminLogin.dto';
import { ModelsellSsoService } from './modelsell-sso.service';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private authService: AuthService,
    private readonly modelsellSsoService: ModelsellSsoService,
    private readonly turnstileGuard: TurnstileGuard,
  ) {}

  @Get('turnstile/config')
  @Header('Cache-Control', 'no-store')
  turnstileConfig() {
    return publicTurnstileConfig();
  }

  @Get('modelsell/start')
  async modelsellVerification(@Req() req: Request, @Res() res: Response, @Query('redirect') redirect?: string) {
    res.setHeader('Cache-Control', 'no-store');
    const canonicalStart = this.modelsellSsoService.canonicalStartRedirect(req.headers.host, redirect);
    if (canonicalStart) return res.redirect(302, canonicalStart);
    if (await this.turnstileGuard.requiresVerification('sso_modelsell', req)) {
      return this.renderOAuthChallenge(res, 'sso_modelsell');
    }
    return this.redirectToModelsell(res, redirect);
  }

  @Post('modelsell/start')
  @RequireTurnstile('sso_modelsell')
  async startModelsellSso(@Req() req: Request, @Res() res: Response, @Query('redirect') redirect?: string) {
    res.setHeader('Cache-Control', 'no-store');
    const canonicalStart = this.modelsellSsoService.canonicalStartRedirect(req.headers.host, redirect);
    if (canonicalStart) return res.redirect(303, canonicalStart);
    return this.redirectToModelsell(res, redirect);
  }

  private renderOAuthChallenge(res: Response, action: 'sso_modelsell' | 'sso_google') {
    res.status(HttpStatus.FORBIDDEN);
    res.setHeader(TURNSTILE_CHALLENGE_HEADER, 'turnstile');
    return renderSsoVerification(res, action);
  }

  private async redirectToModelsell(res: Response, redirect?: string) {
    const start = await this.modelsellSsoService.start(redirect);
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.cookie('modelsell_sso_state', start.browserBinding, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/api/auth/modelsell',
      maxAge: 5 * 60 * 1000,
    });
    return res.redirect(302, start.authorizeUrl);
  }

  @Post('modelsell/exchange')
  async exchangeModelsellSso(@Body() body: { code: string; state: string }, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    res.setHeader('Cache-Control', 'no-store');
    res.clearCookie('modelsell_sso_state', { path: '/api/auth/modelsell' });
    return this.modelsellSsoService.exchange(body.code, body.state, this.readCookie(req, 'modelsell_sso_state'), this.readBearerToken(req));
  }

  @Post('modelsell/embed/exchange')
  @RequireTurnstile('sso_embed')
  async exchangeEmbeddedModelsellSso(
    @Body() body: { code: string; siteOrigin: string; redirect?: string; callbackUrl?: string },
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.setHeader('Cache-Control', 'no-store');
    return this.modelsellSsoService.exchangeEmbedded(body.code, body.siteOrigin, body.redirect, body.callbackUrl, this.readBearerToken(req));
  }

  @Post('modelsell/consent')
  async confirmModelsellConsent(
    @Body() body: { consentToken: string; consent: boolean },
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    res.setHeader('Cache-Control', 'no-store');
    return this.modelsellSsoService.confirmConsent(body.consentToken, body.consent, req);
  }

  private readBearerToken(req: Request): string {
    return /^Bearer\s+(\S+)$/i.exec(String(req.headers.authorization || ''))?.[1] || '';
  }

  private readCookie(req: Request, name: string): string {
    const cookies = String(req.headers.cookie || '').split(';');
    for (const cookie of cookies) {
      const [key, ...value] = cookie.trim().split('=');
      if (key === name) return decodeURIComponent(value.join('='));
    }
    return '';
  }

  @Post('register')
  @RequireTurnstile('register')
  @ApiOperation({ summary: '用户注册' })
  async register(@Body() body: UserRegisterDto, @Req() req: Request) {
    return await this.authService.register(body, req);
  }

  @Post('registerByPhone')
  @RequireTurnstile('register')
  @ApiOperation({ summary: '用户通过手机号注册' })
  async registerByPhone(@Body() body: UserRegisterByPhoneDto, @Req() req: Request) {
    return await this.authService.registerByPhone(body, req);
  }

  @Post('km/logout')
  @UseGuards(SessionOnlyAuthGuard)
  async logoutKm(@Req() req: Request) {
    const claims = req.user as { km?: boolean; jti?: string };
    if (claims.km) await this.authService.km.revoke(claims.jti);
    return true;
  }

  @Post('km/start')
  @Header('Cache-Control', 'no-store')
  @RequireTurnstile('login')
  startKm(@Req() req: Request) {
    return this.authService.km.start(req.headers.origin);
  }

  @Post('km/login')
  @Header('Cache-Control', 'no-store')
  @RequireTurnstile('login')
  loginKm(@Body() body: unknown, @Req() req: Request) {
    return this.authService.loginKm(body, req);
  }

  @Post('login')
  @RequireTurnstile('login')
  @ApiOperation({ summary: '用户登录' })
  async login(@Body() body: UserLoginDto, @Req() req: Request) {
    return this.authService.login(body, req);
  }

  @Post('loginByPhone')
  @RequireTurnstile('login')
  @ApiOperation({ summary: '用户手机号登录' })
  async loginByPhone(@Body() body: LoginByPhoneDto, @Req() req: Request) {
    return this.authService.loginByPhone(body, req);
  }

  @Post('LoginByPhoneVerify')
  @RequireTurnstile('login')
  @ApiOperation({ summary: '验证码登录' })
  async LoginByPhoneVerify(@Body() body: LoginByPhoneVerifyDto, @Req() req: Request) {
    return this.authService.LoginByPhoneVerify(body, req);
  }

  @Post('activateByInviteCode')
  @ApiOperation({ summary: '邀请码激活' })
  @UseGuards(SessionOnlyAuthGuard)
  @ApiBearerAuth()
  async activateByInviteCode(@Body() body: { code: string }, @Req() req: Request) {
    const userId = (req as any).user.id;
    return this.authService.activateByInviteCode(userId, body.code);
  }

  @Post('complete-password-reset')
  async completePasswordReset(@Body() body: { userId: number; resetToken: string; password: string }) {
    return this.authService.completePasswordReset(body);
  }

  @Post('verify-local-email')
  @UseGuards(SessionOnlyAuthGuard)
  async verifyLocalEmail(@Req() req: Request, @Body('password') password: string) {
    return this.authService.verifyLocalEmail(req, password);
  }

  @Post('updatePassword')
  @ApiOperation({ summary: '用户更改密码' })
  @UseGuards(SessionOnlyAuthGuard)
  @ApiBearerAuth()
  async updatePassword(@Req() req: Request, @Body() body: UpdatePasswordDto) {
    return this.authService.updatePassword(req, body);
  }

  @Post('updatePassByOther')
  @ApiOperation({ summary: '用户更改密码' })
  @UseGuards(SessionOnlyAuthGuard)
  @ApiBearerAuth()
  async updatePassByOther(@Req() req: Request, @Body() body: UpdatePasswordDto) {
    return this.authService.updatePassByOther(req, body);
  }

  @Post('updateUserPhone')
  @ApiOperation({ summary: '用户更改手机号' })
  @UseGuards(SessionOnlyAuthGuard)
  @ApiBearerAuth()
  async updateUserPhone(@Req() req: Request, @Body() body: UpdateUserPhoneDto) {
    return this.authService.updateUserPhone(req, body);
  }

  @Get('getInfo')
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({ summary: '获取用户个人信息' })
  @UseGuards(SessionOnlyAuthGuard)
  @ApiBearerAuth()
  async getInfo(@Req() req: Request) {
    return this.authService.getInfo(req);
  }

  @Get('activateAccount')
  @ApiOperation({ summary: '账户激活' })
  async activateAccount(@Query() parmas: VerifyCodeDto, @Res() res: Response) {
    return this.authService.activateAccount(parmas, res);
  }

  @Get('registerSuccess')
  @ApiOperation({ summary: '注册成功页面' })
  @Render('registerSuccess')
  async registerSuccess(@Query() parmas) {
    const { username, id, email, teamName, registerSuccessEmailTitle, registerSuccessEmailTeamName, registerSuccessEmaileAppend } = parmas;
    return { username, id, email, teamName, registerSuccessEmailTitle, registerSuccessEmailTeamName, registerSuccessEmaileAppend };
  }

  @Get('registerError')
  @ApiOperation({ summary: '注册失败页面' })
  @Render('registerError')
  async registerError(@Query() parmas) {
    const { message, teamName, registerFailEmailTitle, registerFailEmailTeamName } = parmas;
    return { message, teamName, registerFailEmailTitle, registerFailEmailTeamName };
  }

  @Post('captcha')
  @ApiOperation({ summary: '获取一个图形验证码' })
  async captcha(@Body() parmas) {
    return this.authService.captcha(parmas);
  }

  @Post('send-bind-phone-code')
  @UseGuards(SessionOnlyAuthGuard)
  sendBindPhoneCode(@Req() req: Request, @Body() body: SendPhoneCodeDto) {
    return this.authService.sendPhoneCode(body, req, req.user.id);
  }

  @Post('sendPhoneCode')
  @RequireTurnstile('sms_code')
  @ApiOperation({ summary: '发送手机验证码' })
  async sendPhoneCode(@Body() parmas: SendPhoneCodeDto, @Req() req: Request) {
    return this.authService.sendPhoneCode(parmas, req);
  }

  @Post('google/session')
  async exchangeGoogleSession(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const handle = this.readCookie(req, 'openflower_google_signin');
    res.clearCookie('openflower_google_signin', { path: '/api/auth/google/session' });
    res.setHeader('Cache-Control', 'no-store');
    return this.authService.exchangeGoogleSession(handle);
  }

  @Get('google')
  @UseGuards(GoogleAuthGuard)
  googleVerification(@Res() res: Response) {
    return this.renderOAuthChallenge(res, 'sso_google');
  }

  @Post('google')
  @RequireTurnstile('sso_google', GoogleAuthGuard)
  async googleAuth(@Req() req) {}

  @Get('google/callback')
  @UseGuards(GoogleAuthGuard)
  @GoogleOAuthCallback()
  async googleAuthRedirect(@Req() req, @Res() res) {
    return this.authService.googleLogin(req, res);
  }
}
