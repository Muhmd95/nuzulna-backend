import { randomUUID, timingSafeEqual } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Cron, CronExpression } from '@nestjs/schedule';
import { Logger } from 'nestjs-pino';
import { ConfigurationService } from '../../../../platform/configuration/configuration.service.js';
import { TracingService } from '../../../../platform/telemetry/tracing.service.js';
import { DomainError } from '../../../../shared/errors/index.js';
import type { AuthenticatedUser } from '../../public/auth.types.js';
import { AuthenticationRepository } from './auth.repository.js';
import type {
  ClearSessionCookieOptions,
  CompleteOAuthSignupResult,
  GoogleOAuthSignInResult,
  IssuedLoginSession,
  IssueLoginSessionInput,
  JwtAccessClaims,
  LoginCredentialsRecord,
  LoginResult,
  LogoutSessionInput,
  RefreshResult,
  RefreshSessionInput,
  RequestSessionContext,
  RevokeMySessionInput,
  RevokeMySessionResult,
  VerifyEmailResult,
} from './auth.types.js';
import {
  buildClearSessionCookieOptions,
  buildRefreshTokenCookieOptions,
  generateNumericOtp,
  generateRefreshToken,
  hashPassword,
  hashSha256Hex,
  verifyPassword,
  extractEgyptianNationalIdDetails,
} from './domain/auth-crypto.js';
import {
  issueOAuthNonce,
  issueOAuthSignupTicket,
  verifyOAuthNonce,
  verifyOAuthSignupTicket,
} from './domain/oauth-tokens.js';
import {
  AccountStatus,
  AuthProvider,
  UserRoleType,
} from './domain/identity.enums.js';
import {
  type ChangePasswordDto,
  type CompleteOAuthSignupDto,
  type ForgotPasswordDto,
  type GoogleOAuthSignInDto,
  GoogleOAuthAuthenticatedResponseDto,
  GoogleOAuthSignupRequiredResponseDto,
  ListOAuthAccountsResponseDto,
  ListSessionsResponseDto,
  type LoginDto,
  LoginResponseDto,
  OAuthNonceResponseDto,
  PurgePendingUsersResponseDto,
  RefreshResponseDto,
  type RegisterDto,
  type RegisterLandlordDto,
  RegisterLandlordResponseDto,
  RegisterResponseDto,
  type ResendOtpDto,
  type ResetPasswordDto,
  SessionCredentialsSchema,
  type VerifyEmailDto,
  VerifyEmailResponseDto,
} from './dto/auth.dto.js';
import {
  OAUTH_IDENTITY_VERIFIER,
  type OAuthIdentityVerifierPort,
} from './ports/oauth-identity-verifier.port.js';
import {
  VERIFICATION_EMAIL_PORT,
  type VerificationEmailPort,
} from './ports/verification-email.port.js';

const RECENT_AUTH_MAX_AGE_SECONDS = 10 * 60;

@Injectable()
export class AuthenticationService {
  constructor(
    @Inject(AuthenticationRepository)
    private readonly repository: AuthenticationRepository,
    @Inject(ConfigurationService)
    private readonly config: ConfigurationService,
    @Inject(TracingService)
    private readonly tracing: TracingService,
    @Inject(Logger)
    private readonly logger: Logger,
    @Inject(VERIFICATION_EMAIL_PORT)
    private readonly verificationEmail: VerificationEmailPort,
    @Inject(JwtService)
    private readonly jwtService: JwtService,
    @Inject(OAUTH_IDENTITY_VERIFIER)
    private readonly oauthVerifier: OAuthIdentityVerifierPort,
  ) {}

  async register(dto: RegisterDto): Promise<RegisterResponseDto> {
    return this.tracing.withSpan('AuthenticationService.register', async () => {
      this.tracing.setAttributes({
        'auth.flow': 'email_password_register',
        'user.role': UserRoleType.STANDARD,
      });

      const { passwordHash, otp, verificationCodeHash, verificationExpiresAt } =
        await this.prepareRegistrationCredentials(dto.password);

      const { birthDate, gender } = extractEgyptianNationalIdDetails(
        dto.national_id,
      );

      const created = await this.repository.createRegisteredUser({
        userName: dto.user_name,
        nationalId: dto.national_id,
        birthDate,
        gender,
        email: dto.email,
        passwordHash,
        verificationCodeHash,
        verificationExpiresAt,
      });

      const userId = created.user_id.toString();

      await this.verificationEmail.sendAccountVerificationOtp({
        userId,
        email: created.email,
        userName: created.user_name,
        otp,
        expiresAt: verificationExpiresAt,
      });

      this.logger.log(
        {
          userId,
          roleType: created.role_type,
          accountStatus: created.account_status,
        },
        'User registered; email verification pending',
      );

      return RegisterResponseDto.create({
        user_id: userId,
        user_name: created.user_name,
        email: created.email,
        role_type: created.role_type,
        account_status: created.account_status,
        created_at: created.created_at.toISOString(),
      } satisfies RegisterResponseDto);
    });
  }

  async registerLandlord(
    dto: RegisterLandlordDto,
  ): Promise<RegisterLandlordResponseDto> {
    return this.tracing.withSpan(
      'AuthenticationService.registerLandlord',
      async () => {
        this.tracing.setAttributes({
          'auth.flow': 'landlord_register',
          'user.role': UserRoleType.LANDLORD,
        });

        const {
          passwordHash,
          otp,
          verificationCodeHash,
          verificationExpiresAt,
        } = await this.prepareRegistrationCredentials(dto.password);

        const { birthDate, gender } = extractEgyptianNationalIdDetails(
          dto.national_id,
        );

        const created = await this.repository.createRegisteredLandlord({
          userName: dto.user_name,
          nationalId: dto.national_id,
          birthDate,
          gender,
          email: dto.email,
          passwordHash,
          verificationCodeHash,
          verificationExpiresAt,
          ownerType: dto.owner_type,
          businessName: dto.business_name,
          businessPhone: dto.business_phone,
          registrationNo: dto.registration_no,
          about: dto.about,
        });

        const userId = created.user_id.toString();
        const landlordId = created.landlord_id.toString();

        await this.verificationEmail.sendAccountVerificationOtp({
          userId,
          email: created.email,
          userName: created.user_name,
          otp,
          expiresAt: verificationExpiresAt,
        });

        this.logger.log(
          {
            userId,
            landlordId,
            roleType: created.role_type,
            accountStatus: created.account_status,
          },
          'Landlord registered; email verification pending',
        );

        return RegisterLandlordResponseDto.create({
          user_id: userId,
          landlord_id: landlordId,
          user_name: created.user_name,
          email: created.email,
          role_type: created.role_type,
          owner_type: created.owner_type,
          account_status: created.account_status,
          created_at: created.created_at.toISOString(),
        } satisfies RegisterLandlordResponseDto);
      },
    );
  }

  private async prepareRegistrationCredentials(password: string): Promise<{
    readonly passwordHash: string;
    readonly otp: string;
    readonly verificationCodeHash: string;
    readonly verificationExpiresAt: Date;
  }> {
    const passwordHash = await hashPassword(password);
    const otp = generateNumericOtp(6);
    const verificationCodeHash = hashSha256Hex(otp);
    const verificationExpiresAt = new Date(
      Date.now() + this.config.verificationOtpTtlMinutes * 60 * 1000,
    );

    return {
      passwordHash,
      otp,
      verificationCodeHash,
      verificationExpiresAt,
    };
  }

  /** Creates a DB session with a hashed 32-byte refresh token and signs a JWT access token. */
  async issueLoginSession(
    input: IssueLoginSessionInput,
  ): Promise<IssuedLoginSession> {
    const sessionId = randomUUID();
    const refreshToken = generateRefreshToken();
    const refreshTokenHash = hashSha256Hex(refreshToken);
    const sessionExpiresAt = this.computeSessionExpiresAt();

    await this.repository.createUserSession({
      sessionId,
      userId: input.userId,
      refreshTokenHash,
      expiresAt: sessionExpiresAt,
      userAgent: input.userAgent,
      ipAddress: input.ipAddress,
    });

    return this.signAccessSession({
      userId: input.userId.toString(),
      roleType: input.roleType,
      sessionId,
      refreshToken,
      sessionExpiresAt,
      authTime: Math.floor(Date.now() / 1000),
    });
  }

  async refreshSession(input: RefreshSessionInput): Promise<RefreshResult> {
    const credentials = this.validateSessionCredentials(input);
    const currentRefreshTokenHash = hashSha256Hex(credentials.refreshToken);
    const newRefreshToken = generateRefreshToken();
    const newRefreshTokenHash = hashSha256Hex(newRefreshToken);
    const sessionExpiresAt = this.computeSessionExpiresAt();

    const rotated = await this.repository.rotateUserSession({
      currentRefreshTokenHash,
      sessionId: credentials.sessionId,
      newRefreshTokenHash,
      newExpiresAt: sessionExpiresAt,
      userAgent: input.userAgent,
      ipAddress: input.ipAddress,
    });

    const session = await this.signAccessSession({
      userId: rotated.user_id,
      roleType: rotated.role_type,
      sessionId: rotated.session_id,
      refreshToken: newRefreshToken,
      sessionExpiresAt,
    });

    this.logger.log(
      {
        userId: rotated.user_id,
        sessionId: rotated.session_id,
        roleType: rotated.role_type,
      },
      'User session refreshed',
    );

    return {
      response: RefreshResponseDto.create({
        user: {
          user_id: rotated.user_id,
          user_name: rotated.user_name,
          email: rotated.email,
          role_type: rotated.role_type,
          account_status: rotated.account_status,
        },
        access_token: session.accessToken,
        refreshed_at: new Date().toISOString(),
      } satisfies RefreshResponseDto),
      session,
    };
  }

  async logout(input: LogoutSessionInput): Promise<ClearSessionCookieOptions> {
    const credentials = this.validateSessionCredentials(input);
    const refreshTokenHash = hashSha256Hex(credentials.refreshToken);

    const revoked = await this.repository.revokeUserSession({
      refreshTokenHash,
      sessionId: credentials.sessionId,
    });

    this.logger.log(
      {
        userId: revoked.user_id,
        sessionId: revoked.session_id,
      },
      'User session revoked',
    );
    return this.getClearSessionCookieOptions();
  }

  getClearSessionCookieOptions(): ClearSessionCookieOptions {
    return buildClearSessionCookieOptions(this.config.isProduction);
  }

  /** Lists active non-revoked sessions and flags whichever matches the caller access token. */
  async listActiveSessions(
    user: AuthenticatedUser,
  ): Promise<ListSessionsResponseDto> {
    const userId = parseBigIntUserId(user.userId);
    const sessions = await this.repository.findActiveUserSessions(userId);

    return ListSessionsResponseDto.create({
      sessions: sessions.map((session) => ({
        session_id: session.session_id,
        user_agent: session.user_agent,
        ip_address: session.ip_address,
        is_current: session.session_id === user.sessionId,
        expires_at: session.expires_at.toISOString(),
        created_at: session.created_at.toISOString(),
      })),
    } satisfies ListSessionsResponseDto);
  }

  /** Revokes one owned session by ID and reports whether the caller revoked their current session. */
  async revokeOwnSessionById(
    input: RevokeMySessionInput,
  ): Promise<RevokeMySessionResult> {
    const userId = parseBigIntUserId(input.userId);
    await this.repository.revokeUserSessionById({
      userId,
      sessionId: input.targetSessionId,
    });

    const revokedCurrentSession =
      input.targetSessionId === input.currentSessionId;

    this.logger.log(
      {
        userId: input.userId,
        targetSessionId: input.targetSessionId,
        revokedCurrentSession,
      },
      'User session revoked by owner',
    );

    if (revokedCurrentSession) {
      return {
        revokedCurrentSession: true,
        clearCookieOptions: this.getClearSessionCookieOptions(),
      };
    }

    return { revokedCurrentSession: false };
  }

  /** Revokes every active session belonging to the authenticated user. */
  async revokeAllOwnSessions(
    userIdRaw: string,
  ): Promise<ClearSessionCookieOptions> {
    const userId = parseBigIntUserId(userIdRaw);
    const revokedCount = await this.repository.revokeAllUserSessions(userId);

    this.logger.log(
      {
        userId: userIdRaw,
        revokedCount,
      },
      'All active user sessions revoked',
    );

    return this.getClearSessionCookieOptions();
  }

  private computeSessionExpiresAt(): Date {
    return new Date(
      Date.now() + this.config.sessionTtlDays * 24 * 60 * 60 * 1000,
    );
  }

  private async signAccessSession(input: {
    readonly userId: string;
    readonly roleType: UserRoleType;
    readonly sessionId: string;
    readonly refreshToken: string;
    readonly sessionExpiresAt: Date;
    readonly authTime?: number | undefined;
  }): Promise<IssuedLoginSession> {
    const claims: JwtAccessClaims = {
      sub: input.userId,
      user_id: input.userId,
      session_id: input.sessionId,
      roles: [input.roleType],
      ...(input.authTime !== undefined ? { auth_time: input.authTime } : {}),
    };
    const accessToken = await this.jwtService.signAsync(claims);

    return {
      accessToken,
      refreshToken: input.refreshToken,
      sessionId: input.sessionId,
      sessionExpiresAt: input.sessionExpiresAt,
      cookieOptions: buildRefreshTokenCookieOptions(
        input.sessionExpiresAt,
        this.config.isProduction,
      ),
    };
  }

  private validateSessionCredentials(input: {
    readonly refreshToken?: string | undefined;
    readonly sessionId?: string | undefined;
  }): {
    readonly refreshToken: string;
    readonly sessionId?: string | undefined;
  } {
    const parsed = SessionCredentialsSchema.safeParse({
      refresh_token: input.refreshToken,
      ...(input.sessionId !== undefined ? { session_id: input.sessionId } : {}),
    });

    if (!parsed.success) {
      throw DomainError.unauthorized(
        'INVALID_OR_EXPIRED_SESSION',
        'Your session is invalid or has expired.',
      );
    }

    return {
      refreshToken: parsed.data.refresh_token,
      sessionId: parsed.data.session_id,
    };
  }

  async verifyEmail(
    dto: VerifyEmailDto,
    context?: RequestSessionContext,
  ): Promise<VerifyEmailResult> {
    const verified = await this.repository.verifyUserEmail({
      email: dto.email,
      otp: dto.otp,
    });

    const issuedSession = await this.issueLoginSession({
      userId: verified.user_id,
      roleType: verified.role_type,
      userAgent: context?.userAgent,
      ipAddress: context?.ipAddress,
    });

    this.logger.log(
      {
        userId: verified.user_id.toString(),
        roleType: verified.role_type,
        accountStatus: verified.account_status,
      },
      'User email verified; user authenticated',
    );

    return {
      response: VerifyEmailResponseDto.create({
        user: {
          user_id: verified.user_id.toString(),
          user_name: verified.user_name,
          email: verified.email,
          role_type: verified.role_type,
          account_status: verified.account_status,
        },
        access_token: issuedSession.accessToken,
        verified_at: verified.verified_at.toISOString(),
      } satisfies VerifyEmailResponseDto),
      session: issuedSession,
    };
  }

  async resendOtp(dto: ResendOtpDto): Promise<void> {
    const otp = generateNumericOtp(6);
    const verificationCodeHash = hashSha256Hex(otp);
    const verificationExpiresAt = new Date(
      Date.now() + this.config.verificationOtpTtlMinutes * 60 * 1000,
    );

    const reissued = await this.repository.reissueVerificationOtp({
      email: dto.email,
      verificationCodeHash,
      verificationExpiresAt,
    });

    const userId = reissued.user_id.toString();

    await this.verificationEmail.sendAccountVerificationOtp({
      userId,
      email: reissued.email,
      userName: reissued.user_name,
      otp,
      expiresAt: verificationExpiresAt,
    });

    this.logger.log({ userId }, 'Verification OTP resent');
  }

  async login(
    dto: LoginDto,
    context?: RequestSessionContext,
  ): Promise<LoginResult> {
    return this.tracing.withSpan('AuthenticationService.login', async () => {
      this.tracing.setAttributes({
        'auth.flow': 'email_password_login',
      });

      const user = await this.verifyCredentials(dto.email, dto.password);

      const issuedSession = await this.issueLoginSession({
        userId: user.user_id,
        roleType: user.role_type,
        userAgent: context?.userAgent,
        ipAddress: context?.ipAddress,
      });

      this.logger.log(
        {
          userId: user.user_id.toString(),
          roleType: user.role_type,
          accountStatus: user.account_status,
        },
        'User logged in',
      );

      return {
        response: LoginResponseDto.create({
          user: {
            user_id: user.user_id.toString(),
            user_name: user.user_name,
            email: user.email,
            role_type: user.role_type,
            account_status: user.account_status,
          },
          access_token: issuedSession.accessToken,
          logged_in_at: new Date().toISOString(),
        } satisfies LoginResponseDto),
        session: issuedSession,
      };
    });
  }

  issueOAuthNonce(): OAuthNonceResponseDto {
    const issued = issueOAuthNonce(this.config.oauthTicketSecret);
    return OAuthNonceResponseDto.create({
      nonce: issued.nonce,
      expires_at: issued.expiresAt.toISOString(),
    } satisfies OAuthNonceResponseDto);
  }

  async signInWithGoogle(
    dto: GoogleOAuthSignInDto,
    context?: RequestSessionContext,
  ): Promise<GoogleOAuthSignInResult> {
    return this.tracing.withSpan(
      'AuthenticationService.signInWithGoogle',
      async () => {
        this.tracing.setAttributes({
          'auth.flow': 'google_oauth',
        });

        verifyOAuthNonce(dto.nonce, this.config.oauthTicketSecret);

        const identity = await this.oauthVerifier.verifyGoogleIdToken({
          idToken: dto.id_token,
          expectedNonce: dto.nonce,
        });

        const resolved = await this.repository.resolveGoogleOAuthIdentity({
          provider: identity.provider,
          providerAccountId: identity.providerAccountId,
          email: identity.email,
        });

        if (resolved.outcome === 'authenticated') {
          const issuedSession = await this.issueLoginSession({
            userId: resolved.user.user_id,
            roleType: resolved.user.role_type,
            userAgent: context?.userAgent,
            ipAddress: context?.ipAddress,
          });

          this.logger.log(
            {
              provider: identity.provider,
              userId: resolved.user.user_id.toString(),
              outcome: resolved.linked ? 'auto_linked_login' : 'login',
            },
            'User authenticated with Google OAuth',
          );

          return {
            response: GoogleOAuthAuthenticatedResponseDto.create({
              status: 'authenticated',
              access_token: issuedSession.accessToken,
              user: {
                user_id: resolved.user.user_id.toString(),
                user_name: resolved.user.user_name,
                email: resolved.user.email,
                role_type: resolved.user.role_type,
                account_status: resolved.user.account_status,
              },
              logged_in_at: new Date().toISOString(),
            } satisfies GoogleOAuthAuthenticatedResponseDto),
            session: issuedSession,
          };
        }

        if (resolved.purgedUserId !== undefined) {
          this.logger.warn(
            {
              provider: identity.provider,
              purgedUserId: resolved.purgedUserId.toString(),
              outcome: 'purged_squatter',
            },
            'Purged unverified pending account during verified Google sign-in',
          );
        }

        const issuedTicket = issueOAuthSignupTicket(
          {
            provider: identity.provider,
            sub: identity.providerAccountId,
            email: identity.email,
            name: identity.name,
            picture: identity.picture,
          },
          this.config.oauthTicketSecret,
          this.config.oauthTicketTtlMinutes,
        );

        this.logger.log(
          {
            provider: identity.provider,
            outcome: 'signup_required',
          },
          'Google OAuth requires signup completion',
        );

        return {
          response: GoogleOAuthSignupRequiredResponseDto.create({
            status: 'signup_required',
            signup_ticket: issuedTicket.ticket,
            expires_at: issuedTicket.expiresAt.toISOString(),
            prefill: {
              email: identity.email,
              name: identity.name ?? null,
              picture: identity.picture ?? null,
            },
          } satisfies GoogleOAuthSignupRequiredResponseDto),
        };
      },
    );
  }

  async completeOAuthSignup(
    dto: CompleteOAuthSignupDto,
    context?: RequestSessionContext,
  ): Promise<CompleteOAuthSignupResult> {
    return this.tracing.withSpan(
      'AuthenticationService.completeOAuthSignup',
      async () => {
        this.tracing.setAttributes({
          'auth.flow': 'google_oauth_complete_signup',
          'user.role': dto.role,
        });

        const ticket = verifyOAuthSignupTicket(
          dto.signup_ticket,
          this.config.oauthTicketSecret,
        );

        const { birthDate, gender } = extractEgyptianNationalIdDetails(
          dto.national_id,
        );
        const displayName = ticket.name?.trim() || dto.user_name;

        let landlordInput:
          | {
              readonly ownerType: NonNullable<
                CompleteOAuthSignupDto['owner_type']
              >;
              readonly businessName?: string | undefined;
              readonly businessPhone: string;
              readonly registrationNo?: string | undefined;
              readonly about?: string | undefined;
            }
          | undefined;

        if (dto.role === UserRoleType.LANDLORD) {
          if (!dto.owner_type || !dto.business_phone) {
            throw DomainError.validation(
              'VALIDATION_ERROR',
              'Owner type and business phone are required for landlord accounts.',
            );
          }
          landlordInput = {
            ownerType: dto.owner_type,
            businessName: dto.business_name,
            businessPhone: dto.business_phone,
            registrationNo: dto.registration_no,
            about: dto.about,
          };
        }

        const created = await this.repository.createOAuthUser({
          userName: dto.user_name,
          nationalId: dto.national_id,
          birthDate,
          gender,
          email: ticket.email,
          roleType: dto.role,
          provider: ticket.provider,
          providerAccountId: ticket.sub,
          displayName,
          profilePictureUrl: ticket.picture,
          landlord: landlordInput,
        });

        const issuedSession = await this.issueLoginSession({
          userId: created.user_id,
          roleType: created.role_type,
          userAgent: context?.userAgent,
          ipAddress: context?.ipAddress,
        });

        this.logger.log(
          {
            provider: ticket.provider,
            userId: created.user_id.toString(),
            roleType: created.role_type,
            accountStatus: created.account_status,
          },
          'User registered via Google OAuth and authenticated',
        );

        return {
          response: GoogleOAuthAuthenticatedResponseDto.create({
            status: 'authenticated',
            access_token: issuedSession.accessToken,
            user: {
              user_id: created.user_id.toString(),
              user_name: created.user_name,
              email: created.email,
              role_type: created.role_type,
              account_status: created.account_status,
            },
            logged_in_at: new Date().toISOString(),
          } satisfies GoogleOAuthAuthenticatedResponseDto),
          session: issuedSession,
        };
      },
    );
  }

  async listLinkedOAuthAccounts(
    user: AuthenticatedUser,
  ): Promise<ListOAuthAccountsResponseDto> {
    const userId = parseBigIntUserId(user.userId);
    const accounts = await this.repository.findLinkedOAuthAccounts(userId);
    return toListOAuthAccountsResponse(accounts);
  }

  async linkGoogleAccount(
    user: AuthenticatedUser,
    dto: GoogleOAuthSignInDto,
  ): Promise<ListOAuthAccountsResponseDto> {
    const nowSec = Math.floor(Date.now() / 1000);
    if (
      user.authTime === undefined ||
      nowSec - user.authTime > RECENT_AUTH_MAX_AGE_SECONDS
    ) {
      throw DomainError.forbidden(
        'REAUTH_REQUIRED',
        'Please sign in again before linking a Google account.',
      );
    }

    verifyOAuthNonce(dto.nonce, this.config.oauthTicketSecret);

    const identity = await this.oauthVerifier.verifyGoogleIdToken({
      idToken: dto.id_token,
      expectedNonce: dto.nonce,
    });

    const userId = parseBigIntUserId(user.userId);
    const accounts = await this.repository.linkOAuthAccount({
      userId,
      provider: identity.provider,
      providerAccountId: identity.providerAccountId,
      providerEmail: identity.email,
    });

    this.logger.log(
      {
        provider: identity.provider,
        userId: user.userId,
      },
      'Linked Google OAuth account',
    );

    return toListOAuthAccountsResponse(accounts);
  }

  async unlinkGoogleAccount(user: AuthenticatedUser): Promise<void> {
    const userId = parseBigIntUserId(user.userId);
    await this.repository.unlinkOAuthAccount({
      userId,
      provider: AuthProvider.GOOGLE,
    });

    this.logger.log(
      {
        provider: AuthProvider.GOOGLE,
        userId: user.userId,
      },
      'Unlinked Google OAuth account',
    );
  }

  private async verifyCredentials(
    email: string,
    password: string,
  ): Promise<LoginCredentialsRecord> {
    const user = await this.repository.findLoginCredentialsByEmail(email);
    if (!user || !user.user_credentials) {
      throw DomainError.unauthorized(
        'INVALID_CREDENTIALS',
        'Invalid email or password.',
      );
    }

    const now = new Date();
    if (
      user.user_credentials.locked_until &&
      user.user_credentials.locked_until > now
    ) {
      throw DomainError.forbidden(
        'ACCOUNT_LOCKED',
        'Account is temporarily locked due to too many failed login attempts.',
      );
    }

    const isPasswordValid = await verifyPassword(
      password,
      user.user_credentials.password_hash,
    );
    if (!isPasswordValid) {
      await this.repository.recordFailedLoginAttempt({
        userId: user.user_id,
        maxFailedAttempts: this.config.loginMaxFailedAttempts,
        lockMinutes: this.config.loginLockMinutes,
      });
      throw DomainError.unauthorized(
        'INVALID_CREDENTIALS',
        'Invalid email or password.',
      );
    }

    if (user.account_status === AccountStatus.PENDING_VERIFICATION) {
      throw DomainError.forbidden(
        'EMAIL_NOT_VERIFIED',
        'Please verify your email before logging in.',
      );
    }

    if (
      user.account_status !== AccountStatus.INCOMPLETE_PROFILE &&
      user.account_status !== AccountStatus.ACTIVE
    ) {
      throw DomainError.forbidden(
        'ACCOUNT_UNAVAILABLE',
        'This account is not allowed to sign in.',
      );
    }

    return user;
  }

  async requestPasswordReset(dto: ForgotPasswordDto): Promise<void> {
    const rawToken = generateRefreshToken();
    const tokenHash = hashSha256Hex(rawToken);
    const expiresAt = new Date(
      Date.now() + this.config.verificationOtpTtlMinutes * 60 * 1000,
    );

    const issued = await this.repository.issuePasswordResetToken({
      email: dto.email,
      tokenHash,
      expiresAt,
    });

    if (!issued) {
      return;
    }

    const userId = issued.user_id.toString();
    const frontendBase = this.config.frontendUrl.replace(/\/+$/, '');
    const resetUrl = `${frontendBase}/reset-password?token=${encodeURIComponent(rawToken)}`;

    await this.verificationEmail.sendPasswordResetLink({
      userId,
      email: issued.email,
      userName: issued.user_name,
      resetUrl,
      expiresAt,
    });

    this.logger.log({ userId }, 'Password reset link generated');
  }

  async resetPassword(
    dto: ResetPasswordDto,
  ): Promise<ClearSessionCookieOptions> {
    const tokenHash = hashSha256Hex(dto.token);
    const newPasswordHash = await hashPassword(dto.new_password);

    const result = await this.repository.resetPasswordWithToken({
      tokenHash,
      newPasswordHash,
    });

    this.logger.log(
      { userId: result.user_id.toString() },
      'User password reset; active sessions revoked',
    );
    return this.getClearSessionCookieOptions();
  }

  async changePassword(
    user: AuthenticatedUser,
    dto: ChangePasswordDto,
  ): Promise<ClearSessionCookieOptions> {
    const userId = parseBigIntUserId(user.userId);
    const record =
      await this.repository.findPasswordCredentialsByUserId(userId);

    if (
      !record ||
      (record.account_status !== AccountStatus.ACTIVE &&
        record.account_status !== AccountStatus.INCOMPLETE_PROFILE)
    ) {
      throw DomainError.forbidden(
        'ACCOUNT_UNAVAILABLE',
        'This account is not allowed to change its password.',
      );
    }

    if (!record.user_credentials) {
      throw DomainError.validation(
        'PASSWORD_LOGIN_UNAVAILABLE',
        'Password authentication is not configured for this account.',
      );
    }

    const passwordMatches = await verifyPassword(
      dto.current_password,
      record.user_credentials.password_hash,
    );
    if (!passwordMatches) {
      throw DomainError.unauthorized(
        'INVALID_CURRENT_PASSWORD',
        'Current password is incorrect.',
      );
    }

    const newPasswordHash = await hashPassword(dto.new_password);
    await this.repository.updateUserPasswordHash({
      userId,
      expectedPasswordHash: record.user_credentials.password_hash,
      newPasswordHash,
      changedAt: new Date(),
    });

    this.logger.log(
      { userId: user.userId },
      'User password changed; active sessions revoked',
    );
    return this.getClearSessionCookieOptions();
  }

  @Cron(CronExpression.EVERY_DAY_AT_3AM, {
    name: 'purge-stale-pending-accounts',
  })
  async purgeStalePendingAccounts(now: Date = new Date()): Promise<number> {
    const ttlDays = this.config.pendingAccountTtlDays;
    const cutoff = new Date(now.getTime() - ttlDays * 24 * 60 * 60 * 1000);
    const deletedCount = await this.repository.purgeStalePendingUsers(cutoff);

    if (deletedCount > 0) {
      this.logger.log(
        {
          deletedCount,
          cutoff: cutoff.toISOString(),
          ttlDays,
        },
        'Purged stale pending_verification accounts',
      );
    }

    return deletedCount;
  }

  async runPurgePendingUsersCron(
    authorizationHeader: string | undefined,
  ): Promise<PurgePendingUsersResponseDto> {
    const expectedSecret = this.config.cronSecret;
    const match = authorizationHeader
      ? /^Bearer\s+(\S+)$/i.exec(authorizationHeader.trim())
      : null;
    const providedToken = match?.[1];

    if (!expectedSecret || !providedToken) {
      throw DomainError.unauthorized(
        'INVALID_CRON_SECRET',
        'Invalid or missing cron authorization.',
      );
    }

    const actualBuf = Buffer.from(providedToken, 'utf8');
    const expectedBuf = Buffer.from(expectedSecret, 'utf8');
    if (
      actualBuf.length !== expectedBuf.length ||
      !timingSafeEqual(actualBuf, expectedBuf)
    ) {
      throw DomainError.unauthorized(
        'INVALID_CRON_SECRET',
        'Invalid or missing cron authorization.',
      );
    }

    const deletedCount = await this.purgeStalePendingAccounts();
    return PurgePendingUsersResponseDto.create({
      deleted_count: deletedCount,
    } satisfies PurgePendingUsersResponseDto);
  }
}

function toListOAuthAccountsResponse(
  accounts: readonly {
    readonly provider: AuthProvider;
    readonly provider_email: string | null;
    readonly created_at: Date;
    readonly last_used_at: Date | null;
  }[],
): ListOAuthAccountsResponseDto {
  return ListOAuthAccountsResponseDto.create({
    accounts: accounts.map((account) => ({
      provider: account.provider,
      provider_email: account.provider_email,
      linked_at: account.created_at.toISOString(),
      last_used_at: account.last_used_at
        ? account.last_used_at.toISOString()
        : null,
    })),
  } satisfies ListOAuthAccountsResponseDto);
}

function parseBigIntUserId(userId: string): bigint {
  if (!/^\d+$/.test(userId)) {
    throw DomainError.unauthorized(
      'INVALID_OR_EXPIRED_ACCESS_TOKEN',
      'Access token is invalid or has expired.',
    );
  }
  return BigInt(userId);
}
