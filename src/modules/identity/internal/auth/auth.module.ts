import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { ConfigurationService } from '../../../../platform/configuration/configuration.service.js';
import { AuthenticationController } from './auth.controller.js';
import { AuthenticationService } from './auth.service.js';
import { AuthenticationRepository } from './auth.repository.js';
import { JwtAuthGuard } from './guards/jwt-auth.guard.js';
import { RolesGuard } from './guards/roles.guard.js';
import {
  GoogleOAuthIdentityVerifier,
  OAUTH_IDENTITY_VERIFIER,
} from './ports/oauth-identity-verifier.port.js';
import {
  SmtpVerificationEmailAdapter,
  VERIFICATION_EMAIL_PORT,
} from './ports/verification-email.port.js';

@Module({
  imports: [
    JwtModule.registerAsync({
      inject: [ConfigurationService],
      useFactory: (config: ConfigurationService) => ({
        secret: config.jwtSecret,
        signOptions: {
          expiresIn: config.jwtAccessTtlMinutes * 60,
        },
      }),
    }),
  ],
  controllers: [AuthenticationController],
  providers: [
    AuthenticationService,
    AuthenticationRepository,
    JwtAuthGuard,
    RolesGuard,
    {
      provide: VERIFICATION_EMAIL_PORT,
      useClass: SmtpVerificationEmailAdapter,
    },
    {
      provide: OAUTH_IDENTITY_VERIFIER,
      useClass: GoogleOAuthIdentityVerifier,
    },
  ],
  exports: [AuthenticationService, JwtAuthGuard, RolesGuard, JwtModule],
})
export class AuthenticationModule {}
