import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AdminModule } from './internal/admin/admin.module.js';
import { AuthenticationModule } from './internal/auth/auth.module.js';
import { JwtAuthGuard } from './internal/auth/jwt-auth.guard.js';
import { UsersModule } from './internal/users/users.module.js';
import { IdentityFacade } from './identity.facade.js';

@Module({
  imports: [AuthenticationModule, UsersModule, AdminModule],
  providers: [
    IdentityFacade,
    // Register JwtAuthGuard globally so every endpoint requires a valid Bearer token unless marked `@Public()`.
    {
      provide: APP_GUARD,
      useExisting: JwtAuthGuard,
    },
  ],
  exports: [IdentityFacade],
})
export class IdentityModule {}
