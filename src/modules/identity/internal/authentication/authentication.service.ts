import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Logger } from 'nestjs-pino';
import { ConfigurationService } from '../../../../platform/configuration/configuration.service.js';
import { TracingService } from '../../../../platform/telemetry/tracing.service.js';
import { AuthenticationRepository } from './authentication.repository.js';
import {
  buildRefreshTokenCookieOptions,
  generateNumericOtp,
  generateRefreshToken,
  hashPassword,
  hashSha256Hex,
  type RefreshTokenCookieOptions,
} from './domain/auth-crypto.js';
import { UserRoleType } from './domain/identity.enums.js';
import { type RegisterDto, RegisterResponseDto } from './dto/register.dto.js';
import {
  type ResendOtpDto,
  type VerifyEmailDto,
  VerifyEmailResponseDto,
} from './dto/verify.dto.js';
import {
  VERIFICATION_EMAIL_PORT,
  type VerificationEmailPort,
} from './ports/verification-email.port.js';

export interface IssueLoginSessionInput {
  readonly userId: bigint;
  readonly roleType: UserRoleType;
  readonly userAgent?: string | undefined;
  readonly ipAddress?: string | undefined;
}

export interface IssuedLoginSession {
  readonly accessToken: string;
  readonly refreshToken: string;
  readonly sessionId: string;
  readonly sessionExpiresAt: Date;
  readonly cookieOptions: RefreshTokenCookieOptions;
}

export interface JwtAccessClaims {
  readonly sub: string;
  readonly user_id: string;
  readonly roles: readonly UserRoleType[];
}

export interface VerifyEmailResult {
  readonly response: VerifyEmailResponseDto;
  readonly session: IssuedLoginSession;
}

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
  ) {}

  async register(dto: RegisterDto): Promise<RegisterResponseDto> {
    return this.tracing.withSpan('AuthenticationService.register', async () => {
      this.tracing.setAttributes({
        'auth.flow': 'email_password_register',
        'user.role': UserRoleType.STANDARD,
      });

      const passwordHash = await hashPassword(dto.password);
      const otp = generateNumericOtp(6);
      const verificationCodeHash = hashSha256Hex(otp);
      const verificationExpiresAt = new Date(
        Date.now() + this.config.verificationOtpTtlMinutes * 60 * 1000,
      );

      const created = await this.repository.createRegisteredUser({
        userName: dto.user_name,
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

  /** Creates a DB session with a hashed 32-byte refresh token and signs a JWT access token. */
  async issueLoginSession(
    input: IssueLoginSessionInput,
  ): Promise<IssuedLoginSession> {
    const sessionId = randomUUID();
    const refreshToken = generateRefreshToken();
    const refreshTokenHash = hashSha256Hex(refreshToken);
    const sessionExpiresAt = new Date(
      Date.now() + this.config.sessionTtlDays * 24 * 60 * 60 * 1000,
    );

    await this.repository.createUserSession({
      sessionId,
      userId: input.userId,
      refreshTokenHash,
      expiresAt: sessionExpiresAt,
      userAgent: input.userAgent,
      ipAddress: input.ipAddress,
    });

    const userId = input.userId.toString();
    const claims: JwtAccessClaims = {
      sub: userId,
      user_id: userId,
      roles: [input.roleType],
    };
    const accessToken = await this.jwtService.signAsync(claims);

    return {
      accessToken,
      refreshToken,
      sessionId,
      sessionExpiresAt,
      cookieOptions: buildRefreshTokenCookieOptions(
        sessionExpiresAt,
        this.config.isProduction,
      ),
    };
  }

  async verifyEmail(dto: VerifyEmailDto): Promise<VerifyEmailResult> {
    return this.tracing.withSpan(
      'AuthenticationService.verifyEmail',
      async () => {
        this.tracing.setAttributes({
          'auth.flow': 'email_verification',
        });

        const verified = await this.repository.verifyUserEmail({
          email: dto.email,
          otp: dto.otp,
        });

        const issuedSession = await this.issueLoginSession({
          userId: verified.user_id,
          roleType: verified.role_type,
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
      },
    );
  }

  async resendOtp(dto: ResendOtpDto): Promise<void> {
    return this.tracing.withSpan(
      'AuthenticationService.resendOtp',
      async () => {
        this.tracing.setAttributes({
          'auth.flow': 'email_verification_resend',
        });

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
      },
    );
  }
}
