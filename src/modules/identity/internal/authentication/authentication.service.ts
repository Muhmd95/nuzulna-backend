import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { Logger } from 'nestjs-pino';
import { ConfigurationService } from '../../../../platform/configuration/configuration.service.js';
import { TracingService } from '../../../../platform/telemetry/tracing.service.js';
import { AuthenticationRepository } from './authentication.repository.js';
import {
  generateNumericOtp,
  hashPassword,
  hashSha256Hex,
} from './domain/auth-crypto.js';
import { type RegisterDto, RegisterResponseDto } from './dto/register.dto.js';
import {
  VERIFICATION_EMAIL_PORT,
  type VerificationEmailPort,
} from './ports/verification-email.port.js';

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
  ) {}

  async register(dto: RegisterDto): Promise<RegisterResponseDto> {
    return this.tracing.withSpan('AuthenticationService.register', async () => {
      this.tracing.setAttributes({
        'auth.flow': 'email_password_register',
        'user.role': 'standard',
      });

      const passwordHash = await hashPassword(dto.password);
      const otp = generateNumericOtp(6);
      const verificationTokenId = randomUUID();
      const verificationCodeHash = hashSha256Hex(otp);
      const verificationExpiresAt = new Date(
        Date.now() + this.config.verificationOtpTtlMinutes * 60 * 1000,
      );

      const created = await this.repository.createRegisteredUser({
        userName: dto.user_name,
        email: dto.email,
        passwordHash,
        verificationTokenId,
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
}
