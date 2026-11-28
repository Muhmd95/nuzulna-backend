import { Module } from '@nestjs/common';
import { AuthenticationController } from './authentication.controller.js';
import { AuthenticationService } from './authentication.service.js';
import { AuthenticationRepository } from './authentication.repository.js';
import {
  DevVerificationEmailAdapter,
  VERIFICATION_EMAIL_PORT,
} from './ports/verification-email.port.js';

@Module({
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
