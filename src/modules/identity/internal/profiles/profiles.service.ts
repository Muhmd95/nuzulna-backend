import { Inject, Injectable } from '@nestjs/common';
import { ProfilesRepository } from './profiles.repository.js';

/** Public/private profile fields and student information. Adopt profile visibility rules first. */
@Injectable()
export class ProfilesService {
  constructor(
    @Inject(ProfilesRepository) private readonly repository: ProfilesRepository,
  ) {}
}
