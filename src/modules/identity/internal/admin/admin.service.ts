import { Inject, Injectable } from '@nestjs/common';
import { AdminRepository } from './admin.repository.js';

/** Manages staff, moderators, admins, admin user moderation, and university/campus reference data. */
@Injectable()
export class AdminService {
  constructor(
    @Inject(AdminRepository)
    private readonly repository: AdminRepository,
  ) {}
}
