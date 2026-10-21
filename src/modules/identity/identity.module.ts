import { Module } from '@nestjs/common';
import { AccountsModule } from './internal/accounts/accounts.module.js';
import { AuthenticationModule } from './internal/authentication/authentication.module.js';
import { ProfilesModule } from './internal/profiles/profiles.module.js';
import { AccessModule } from './internal/access/access.module.js';
import { IdentityFacade } from './identity.facade.js';

@Module({
  imports: [AccountsModule, AuthenticationModule, ProfilesModule, AccessModule],
  providers: [IdentityFacade],
  exports: [IdentityFacade],
})
export class IdentityModule {}
