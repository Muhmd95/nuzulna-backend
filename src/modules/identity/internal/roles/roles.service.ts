import { Inject, Injectable } from '@nestjs/common';
import { RolesRepository } from './roles.repository.js';

/** Disjoint role management: user, student, admin, staff, landlord. All are subrelations of the main user. */
@Injectable()
export class RolesService {
  constructor(
    @Inject(RolesRepository) private readonly repository: RolesRepository,
  ) {}
}
