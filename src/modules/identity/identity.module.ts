import { Module } from '@nestjs/common';
import { AccountsModule } from './internal/accounts/accounts.module.js';
import { AuthenticationModule } from './internal/authentication/authentication.module.js';
import { ProfilesModule } from './internal/profiles/profiles.module.js';
import { AuthorizationModule } from './internal/authorization/authorization.module.js';
import { RolesModule } from './internal/roles/roles.module.js';
import { AcademicsModule } from './internal/academics/academics.module.js';
import { IdentityFacade } from './identity.facade.js';

@Module({
  imports: [
    AccountsModule,
    AuthenticationModule,
    ProfilesModule,
    AuthorizationModule,
    RolesModule,
    AcademicsModule,
  ],
  providers: [IdentityFacade],
  exports: [IdentityFacade],
})
export class IdentityModule {}
