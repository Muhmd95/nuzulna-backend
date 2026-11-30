import { Controller, Inject } from '@nestjs/common';
import { AdminService } from './admin.service.js';

/** Back-office staff/moderator management, admin user moderation, and university directory endpoints. */
@Controller()
export class AdminController {
  constructor(
    @Inject(AdminService)
    private readonly service: AdminService,
  ) {}
}
