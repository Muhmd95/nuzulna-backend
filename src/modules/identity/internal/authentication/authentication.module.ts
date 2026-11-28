import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { ConfigurationService } from '../../../../platform/configuration/configuration.service.js';
import { AuthenticationController } from './authentication.controller.js';
import { AuthenticationService } from './authentication.service.js';
import { AuthenticationRepository } from './authentication.repository.js';
import {
  DevVerificationEmailAdapter,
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
    {
      provide: VERIFICATION_EMAIL_PORT,
      useClass: DevVerificationEmailAdapter,
    },
  ],
  exports: [AuthenticationService],
})
export class AuthenticationModule {}
