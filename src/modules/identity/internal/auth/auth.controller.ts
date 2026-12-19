import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiExtraModels,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
  getSchemaPath,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import {
  ThrottleAuthMutation,
  ThrottleAuthRefresh,
  ThrottleEmailAction,
  ThrottleStrictAuth,
} from '../../../../platform/rate-limit/rate-limit.decorators.js';
import { CurrentUser, Public } from '../../public/auth.decorators.js';
import type { AuthenticatedUser } from '../../public/auth.types.js';
import { AuthenticationService } from './auth.service.js';
import type {
  ClearSessionCookieOptions,
  IssuedLoginSession,
} from './auth.types.js';
import {
  parseCookies,
  REFRESH_TOKEN_COOKIE_NAME,
  SESSION_ID_COOKIE_NAME,
} from './domain/auth-crypto.js';
import {
  ChangePasswordDto,
  CompleteOAuthSignupDto,
  ForgotPasswordDto,
  GoogleOAuthAuthenticatedResponseDto,
  GoogleOAuthSignInDto,
  type GoogleOAuthSignInResponse,
  GoogleOAuthSignupRequiredResponseDto,
  ListOAuthAccountsResponseDto,
  ListSessionsResponseDto,
  LoginDto,
  LoginResponseDto,
  OAuthNonceResponseDto,
  OptionalSessionBodySchema,
  PurgePendingUsersResponseDto,
  RefreshResponseDto,
  RegisterDto,
  RegisterLandlordDto,
  RegisterLandlordResponseDto,
  RegisterResponseDto,
  ResendOtpDto,
  ResetPasswordDto,
  SessionCredentialsDto,
  SessionIdParamDto,
  VerifyEmailDto,
  VerifyEmailResponseDto,
} from './dto/auth.dto.js';

@ApiTags('Identity - Authentication')
@Controller()
export class AuthenticationController {
  constructor(
    @Inject(AuthenticationService)
    private readonly service: AuthenticationService,
  ) {}

  @Public()
  @ThrottleAuthMutation()
  @Post('auth/register')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Register a new standard user with email and password',
  })
  @ApiResponse({
    status: HttpStatus.CREATED,
    type: RegisterResponseDto,
    description: 'User registered; email verification pending',
  })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'Request validation failed',
  })
  @ApiResponse({
    status: HttpStatus.CONFLICT,
    description: 'Email or username already exists',
  })
  async register(@Body() dto: RegisterDto): Promise<RegisterResponseDto> {
    return this.service.register(dto);
  }

  @Public()
  @ThrottleAuthMutation()
  @Post('auth/register/landlord')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary:
      'Register a new landlord user with email, password, and landlord profile',
  })
  @ApiResponse({
    status: HttpStatus.CREATED,
    type: RegisterLandlordResponseDto,
    description: 'Landlord registered; email verification pending',
  })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'Request validation failed',
  })
  @ApiResponse({
    status: HttpStatus.CONFLICT,
    description: 'Email, username, or registration number already exists',
  })
  async registerLandlord(
    @Body() dto: RegisterLandlordDto,
  ): Promise<RegisterLandlordResponseDto> {
    return this.service.registerLandlord(dto);
  }

  @Public()
  @ThrottleAuthMutation()
  @Post('auth/verify-email')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Verify a user email with the OTP sent to their email',
  })
  @ApiResponse({
    status: HttpStatus.OK,
    type: VerifyEmailResponseDto,
    description:
      'Email verified; user authenticated with JWT access token and HttpOnly session_id and refresh_token cookies',
  })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'Request validation failed',
  })
  @ApiResponse({
    status: HttpStatus.UNAUTHORIZED,
    description: 'Invalid or expired OTP',
  })
  async verifyEmail(
    @Body() dto: VerifyEmailDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<VerifyEmailResponseDto> {
    const result = await this.service.verifyEmail(dto, {
      userAgent: req.get('user-agent'),
      ipAddress: req.ip,
    });

    this.attachSessionCookies(res, result.session);
    return result.response;
  }

  @Public()
  @ThrottleStrictAuth()
  @Post('auth/login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Authenticate a user with email and password',
  })
  @ApiResponse({
    status: HttpStatus.OK,
    type: LoginResponseDto,
    description:
      'User authenticated with JWT access token and HttpOnly session_id and refresh_token cookies',
  })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'Request validation failed',
  })
  @ApiResponse({
    status: HttpStatus.UNAUTHORIZED,
    description: 'Invalid email or password',
  })
  @ApiResponse({
    status: HttpStatus.FORBIDDEN,
    description: 'Email not verified, account locked, or account unavailable',
  })
  async login(
    @Body() dto: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<LoginResponseDto> {
    const result = await this.service.login(dto, {
      userAgent: req.get('user-agent'),
      ipAddress: req.ip,
    });

    this.attachSessionCookies(res, result.session);
    return result.response;
  }

  @Public()
  @ThrottleAuthMutation()
  @Get('auth/oauth/nonce')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Issue a short-lived signed nonce for Google OAuth Sign-In',
  })
  @ApiResponse({
    status: HttpStatus.OK,
    type: OAuthNonceResponseDto,
    description: 'Signed OAuth nonce JWT and expiration timestamp',
  })
  getOAuthNonce(): OAuthNonceResponseDto {
    return this.service.issueOAuthNonce();
  }

  @Public()
  @ThrottleStrictAuth()
  @Post('auth/oauth/google')
  @HttpCode(HttpStatus.OK)
  @ApiExtraModels(
    GoogleOAuthAuthenticatedResponseDto,
    GoogleOAuthSignupRequiredResponseDto,
  )
  @ApiOperation({
    summary: 'Sign in or initiate signup using a Google ID token',
  })
  @ApiResponse({
    status: HttpStatus.OK,
    schema: {
      oneOf: [
        { $ref: getSchemaPath(GoogleOAuthAuthenticatedResponseDto) },
        { $ref: getSchemaPath(GoogleOAuthSignupRequiredResponseDto) },
      ],
    },
    description:
      'Returns authenticated with session cookies, or signup_required with a short-lived signup ticket',
  })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'Request validation failed',
  })
  @ApiResponse({
    status: HttpStatus.UNAUTHORIZED,
    description: 'Invalid or expired Google ID token or nonce',
  })
  @ApiResponse({
    status: HttpStatus.FORBIDDEN,
    description: 'Account unavailable or email not verified',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Google OAuth provider is not configured',
  })
  @ApiResponse({
    status: HttpStatus.CONFLICT,
    description: 'A different Google account is already linked to this user',
  })
  @ApiResponse({
    status: HttpStatus.SERVICE_UNAVAILABLE,
    description: 'Google authentication service is temporarily unavailable',
  })
  async signInWithGoogle(
    @Body() dto: GoogleOAuthSignInDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<GoogleOAuthSignInResponse> {
    const result = await this.service.signInWithGoogle(dto, {
      userAgent: req.get('user-agent'),
      ipAddress: req.ip,
    });

    if (result.session) {
      this.attachSessionCookies(res, result.session);
    }

    return result.response;
  }

  @Public()
  @ThrottleAuthMutation()
  @Post('auth/oauth/complete-signup')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary:
      'Complete Google OAuth registration by supplying username, national ID, and optional landlord details',
  })
  @ApiResponse({
    status: HttpStatus.CREATED,
    type: GoogleOAuthAuthenticatedResponseDto,
    description:
      'Account and profile created; user authenticated with JWT access token and HttpOnly session cookies',
  })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'Request validation failed',
  })
  @ApiResponse({
    status: HttpStatus.UNAUTHORIZED,
    description: 'OAuth signup ticket is invalid or has expired',
  })
  @ApiResponse({
    status: HttpStatus.CONFLICT,
    description:
      'Email, username, national ID, registration number, or Google identity already exists',
  })
  async completeOAuthSignup(
    @Body() dto: CompleteOAuthSignupDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<GoogleOAuthAuthenticatedResponseDto> {
    const result = await this.service.completeOAuthSignup(dto, {
      userAgent: req.get('user-agent'),
      ipAddress: req.ip,
    });

    this.attachSessionCookies(res, result.session);
    return result.response;
  }

  @Public()
  @ThrottleEmailAction()
  @Post('auth/resend-otp')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary:
      'Invalidate previous verification OTPs and send a new OTP to the user email',
  })
  @ApiResponse({
    status: HttpStatus.NO_CONTENT,
    description: 'New verification OTP sent',
  })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'Request validation failed',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'No account found with this email',
  })
  @ApiResponse({
    status: HttpStatus.CONFLICT,
    description: 'Account is already verified or not awaiting verification',
  })
  async resendOtp(@Body() dto: ResendOtpDto): Promise<void> {
    await this.service.resendOtp(dto);
  }

  @Public()
  @ThrottleEmailAction()
  @Post('auth/forgot-password')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Send a password reset link if an eligible account exists',
  })
  @ApiResponse({
    status: HttpStatus.NO_CONTENT,
    description: 'Password reset request processed',
  })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'Request validation failed',
  })
  async forgotPassword(@Body() dto: ForgotPasswordDto): Promise<void> {
    await this.service.requestPasswordReset(dto);
  }

  @Public()
  @ThrottleAuthMutation()
  @Post('auth/reset-password')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Reset user password using the reset token from the email link',
  })
  @ApiResponse({
    status: HttpStatus.NO_CONTENT,
    description:
      'Password reset, active sessions revoked, and authentication cookies cleared',
  })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'Request validation failed',
  })
  @ApiResponse({
    status: HttpStatus.UNAUTHORIZED,
    description: 'Invalid or expired reset token',
  })
  @ApiResponse({
    status: HttpStatus.FORBIDDEN,
    description: 'Password reset is not available for this account',
  })
  async resetPassword(
    @Body() dto: ResetPasswordDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    const clearOptions = await this.service.resetPassword(dto);
    this.clearSessionCookies(res, clearOptions);
  }

  // Uses HttpOnly refresh/session credentials rather than a short-lived Bearer access token.
  @Public()
  @ThrottleAuthRefresh()
  @Post('auth/refresh')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Rotate the refresh token and issue a new JWT access token',
    description:
      'Browser clients send the HttpOnly session_id and refresh_token cookies (credentials included) with an empty body. Non-browser clients may pass session credentials in the JSON body.',
  })
  @ApiBody({
    type: SessionCredentialsDto,
    required: false,
    description:
      'Optional fallback for non-browser clients; browsers authenticate via HttpOnly cookies.',
  })
  @ApiResponse({
    status: HttpStatus.OK,
    type: RefreshResponseDto,
    description:
      'Session refreshed with JWT access token and rotated HttpOnly session_id and refresh_token cookies',
  })
  @ApiResponse({
    status: HttpStatus.UNAUTHORIZED,
    description: 'Missing, invalid, revoked, or expired session',
  })
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<RefreshResponseDto> {
    const credentials = this.extractSessionCredentials(req);
    const result = await this.service.refreshSession({
      ...credentials,
      userAgent: req.get('user-agent'),
      ipAddress: req.ip,
    });

    this.attachSessionCookies(res, result.session);
    return result.response;
  }

  // Uses HttpOnly refresh/session credentials so expired access tokens can still revoke sessions and clear cookies.
  @Public()
  @Post('auth/logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Revoke the active session and clear authentication cookies',
    description:
      'Browser clients send the HttpOnly session_id and refresh_token cookies (credentials included) with an empty body. Clears authentication cookies even if the session is already expired or revoked.',
  })
  @ApiBody({
    type: SessionCredentialsDto,
    required: false,
    description:
      'Optional fallback for non-browser clients; browsers authenticate via HttpOnly cookies.',
  })
  @ApiResponse({
    status: HttpStatus.NO_CONTENT,
    description: 'Session revoked and authentication cookies cleared',
  })
  @ApiResponse({
    status: HttpStatus.UNAUTHORIZED,
    description: 'Missing, invalid, revoked, or expired session',
  })
  async logout(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    const credentials = this.extractSessionCredentials(req);
    try {
      const clearOptions = await this.service.logout(credentials);
      this.clearSessionCookies(res, clearOptions);
    } catch (error: unknown) {
      if (this.hasSessionCookies(req)) {
        this.clearSessionCookies(
          res,
          this.service.getClearSessionCookieOptions(),
        );
      }
      throw error;
    }
  }

  @Get('me/sessions')
  @HttpCode(HttpStatus.OK)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary: 'List all active sessions for the authenticated user',
  })
  @ApiResponse({
    status: HttpStatus.OK,
    type: ListSessionsResponseDto,
    description:
      'Active non-revoked sessions for the authenticated user ordered newest first',
  })
  @ApiResponse({
    status: HttpStatus.UNAUTHORIZED,
    description: 'Missing, invalid, or expired Bearer access token',
  })
  async listMySessions(
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<ListSessionsResponseDto> {
    return this.service.listActiveSessions(user);
  }

  @Delete('me/sessions/:sessionId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary:
      'Revoke a specific active session belonging to the authenticated user',
    description:
      'Revokes the specified active session. Clears HttpOnly authentication cookies if the target session matches the caller current session.',
  })
  @ApiParam({
    name: 'sessionId',
    format: 'uuid',
    description: 'Target session UUID to revoke',
  })
  @ApiResponse({
    status: HttpStatus.NO_CONTENT,
    description: 'Session revoked',
  })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'Invalid sessionId UUID format',
  })
  @ApiResponse({
    status: HttpStatus.UNAUTHORIZED,
    description: 'Missing, invalid, or expired Bearer access token',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Active session not found for this user',
  })
  async revokeMySession(
    @CurrentUser() user: AuthenticatedUser,
    @Param() params: SessionIdParamDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    const result = await this.service.revokeOwnSessionById({
      userId: user.userId,
      currentSessionId: user.sessionId,
      targetSessionId: params.sessionId,
    });
    if (result.revokedCurrentSession && result.clearCookieOptions) {
      this.clearSessionCookies(res, result.clearCookieOptions);
    }
  }

  @Delete('me/sessions')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary: 'Revoke all active sessions for the authenticated user',
    description:
      'Logs the user out of all devices and clears HttpOnly authentication cookies on the current response.',
  })
  @ApiResponse({
    status: HttpStatus.NO_CONTENT,
    description:
      'All active sessions revoked and authentication cookies cleared',
  })
  @ApiResponse({
    status: HttpStatus.UNAUTHORIZED,
    description: 'Missing, invalid, or expired Bearer access token',
  })
  async revokeAllMySessions(
    @CurrentUser() user: AuthenticatedUser,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    const clearOptions = await this.service.revokeAllOwnSessions(user.userId);
    this.clearSessionCookies(res, clearOptions);
  }

  @ApiBearerAuth('bearer')
  @Get('me/oauth-accounts')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'List OAuth accounts linked to the authenticated user',
  })
  @ApiResponse({
    status: HttpStatus.OK,
    type: ListOAuthAccountsResponseDto,
    description: 'Linked OAuth accounts',
  })
  async listLinkedOAuthAccounts(
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<ListOAuthAccountsResponseDto> {
    return this.service.listLinkedOAuthAccounts(user);
  }

  @ApiBearerAuth('bearer')
  @ThrottleAuthMutation()
  @Post('me/oauth-accounts/google')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Link a Google account to the authenticated user',
    description:
      'Requires a recent login (auth_time within the last 10 minutes). Idempotent if already linked to the same user.',
  })
  @ApiResponse({
    status: HttpStatus.OK,
    type: ListOAuthAccountsResponseDto,
    description: 'Updated list of linked OAuth accounts',
  })
  @ApiResponse({
    status: HttpStatus.UNAUTHORIZED,
    description: 'Invalid or expired Google ID token or nonce',
  })
  @ApiResponse({
    status: HttpStatus.FORBIDDEN,
    description: 'Recent re-authentication required (REAUTH_REQUIRED)',
  })
  @ApiResponse({
    status: HttpStatus.CONFLICT,
    description:
      'Google identity already linked to another user, or another Google account is already linked',
  })
  async linkGoogleAccount(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: GoogleOAuthSignInDto,
  ): Promise<ListOAuthAccountsResponseDto> {
    return this.service.linkGoogleAccount(user, dto);
  }

  @ApiBearerAuth('bearer')
  @ThrottleAuthMutation()
  @Delete('me/oauth-accounts/google')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Unlink Google from the authenticated user',
    description:
      'Refused if Google is the last remaining sign-in method on the account.',
  })
  @ApiResponse({
    status: HttpStatus.NO_CONTENT,
    description: 'Google account unlinked',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Google is not linked to this account',
  })
  @ApiResponse({
    status: HttpStatus.CONFLICT,
    description: 'Cannot unlink the last remaining sign-in method',
  })
  async unlinkGoogleAccount(
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<void> {
    await this.service.unlinkGoogleAccount(user);
  }

  @Public()
  @Get('internal/cron/purge-pending-users')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Purge stale pending_verification accounts (Vercel Cron)',
    description:
      'Protected by Bearer CRON_SECRET. Intended to be invoked daily by Vercel Cron.',
  })
  @ApiResponse({
    status: HttpStatus.OK,
    type: PurgePendingUsersResponseDto,
    description: 'Purge completed',
  })
  @ApiResponse({
    status: HttpStatus.UNAUTHORIZED,
    description: 'Missing or invalid CRON_SECRET bearer token',
  })
  async purgePendingUsersCron(
    @Req() req: Request,
  ): Promise<PurgePendingUsersResponseDto> {
    return this.service.runPurgePendingUsersCron(req.get('authorization'));
  }

  @ThrottleAuthMutation()
  @Post('auth/change-password')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiBearerAuth('JWT-auth')
  @ApiOperation({
    summary: 'Change current user password',
    description:
      'Verifies the current password, updates the stored password hash, revokes all active sessions via database trigger, and clears auth cookies.',
  })
  @ApiBody({ type: ChangePasswordDto })
  @ApiResponse({
    status: HttpStatus.NO_CONTENT,
    description: 'Password changed and all active sessions revoked',
  })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description:
      'Validation failed (e.g. weak or identical new password) or password login unavailable',
  })
  @ApiResponse({
    status: HttpStatus.UNAUTHORIZED,
    description:
      'Missing/invalid Bearer access token or incorrect current password',
  })
  @ApiResponse({
    status: HttpStatus.FORBIDDEN,
    description: 'Account is suspended, deleted, or unavailable',
  })
  @ApiResponse({
    status: HttpStatus.CONFLICT,
    description:
      'Account state or credentials changed concurrently; please retry',
  })
  async changePassword(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: ChangePasswordDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    const clearOptions = await this.service.changePassword(user, dto);
    this.clearSessionCookies(res, clearOptions);
  }

  private hasSessionCookies(req: Request): boolean {
    const cookies = parseCookies(req.get('cookie'));
    return Boolean(
      cookies[REFRESH_TOKEN_COOKIE_NAME] || cookies[SESSION_ID_COOKIE_NAME],
    );
  }

  private extractSessionCredentials(req: Request): {
    readonly refreshToken?: string | undefined;
    readonly sessionId?: string | undefined;
  } {
    const cookies = parseCookies(req.get('cookie'));
    const bodyInput: unknown = req.body ?? {};
    const parsedBody = OptionalSessionBodySchema.safeParse(bodyInput);
    const body = parsedBody.success ? parsedBody.data : {};

    return {
      refreshToken: cookies[REFRESH_TOKEN_COOKIE_NAME] ?? body.refresh_token,
      sessionId: cookies[SESSION_ID_COOKIE_NAME] ?? body.session_id,
    };
  }

  private attachSessionCookies(
    res: Response,
    session: IssuedLoginSession,
  ): void {
    res.cookie(
      SESSION_ID_COOKIE_NAME,
      session.sessionId,
      session.cookieOptions,
    );
    res.cookie(
      REFRESH_TOKEN_COOKIE_NAME,
      session.refreshToken,
      session.cookieOptions,
    );
  }

  private clearSessionCookies(
    res: Response,
    clearOptions: ClearSessionCookieOptions,
  ): void {
    res.clearCookie(SESSION_ID_COOKIE_NAME, clearOptions);
    res.clearCookie(REFRESH_TOKEN_COOKIE_NAME, clearOptions);
  }
}
