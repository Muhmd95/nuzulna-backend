import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AuthenticationModule } from './internal/auth/auth.module.js';
import { JwtAuthGuard } from './internal/auth/guards/jwt-auth.guard.js';
import { RolesGuard } from './internal/auth/guards/roles.guard.js';
import { UsersModule } from './internal/users/users.module.js';
import { IdentityFacade } from './identity.facade.js';

@Module({
  imports: [AuthenticationModule, UsersModule],
  providers: [
    IdentityFacade,
    // Register JwtAuthGuard globally so every endpoint requires a valid Bearer token unless marked `@Public()`.
    {
      provide: APP_GUARD,
      useExisting: JwtAuthGuard,
    },
    // Register RolesGuard globally after JwtAuthGuard to enforce `@Roles(...)` metadata.
    {
      provide: APP_GUARD,
      useExisting: RolesGuard,
    },
  ],
  exports: [IdentityFacade],
})
export class IdentityModule {}
