import { Module } from '@nestjs/common';
import { AuthenticationModule } from './internal/auth/auth.module.js';
import { JwtAuthGuard } from './internal/auth/guards/jwt-auth.guard.js';
import { RolesGuard } from './internal/auth/guards/roles.guard.js';
import { UsersModule } from './internal/users/users.module.js';
import { IdentityFacade } from './identity.facade.js';

@Module({
  imports: [AuthenticationModule, UsersModule],
  providers: [IdentityFacade],
  exports: [IdentityFacade, AuthenticationModule],
})
export class IdentityModule {}

export { JwtAuthGuard, RolesGuard };
