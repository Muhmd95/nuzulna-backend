import { Inject, Injectable } from '@nestjs/common';
import { UsersService } from './internal/users/users.service.js';
import type {
  FindPublicPeopleInput,
  PublicMatchProfile,
  PublicPeoplePage,
  PublicUserSummary,
} from './public/identity.types.js';

/** Public module entry point for cross-module user and profile queries. */
@Injectable()
export class IdentityFacade {
  constructor(
    @Inject(UsersService)
    private readonly usersService: UsersService,
  ) {}

  async getProfileForMatching(
    userId: string,
  ): Promise<PublicMatchProfile | null> {
    return this.usersService.getProfileForMatchingForFacade(userId);
  }

  async findPublicPeopleKeyset(
    input: FindPublicPeopleInput,
  ): Promise<PublicPeoplePage> {
    return this.usersService.findPublicPeopleForFacade(input);
  }

  async getPublicUserSummaries(
    userIds: readonly string[],
  ): Promise<ReadonlyMap<string, PublicUserSummary>> {
    return this.usersService.getPublicUserSummariesForFacade(userIds);
  }
}
