import { Module } from '@nestjs/common';
import { AdminModule } from './internal/admin/admin.module.js';
import { AuthenticationModule } from './internal/auth/auth.module.js';
import { UsersModule } from './internal/users/users.module.js';
import { IdentityFacade } from './identity.facade.js';

@Module({
  imports: [AuthenticationModule, UsersModule, AdminModule],
  providers: [IdentityFacade],
  exports: [IdentityFacade],
})
export class IdentityModule {}
