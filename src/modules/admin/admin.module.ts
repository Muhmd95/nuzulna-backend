import { Module } from '@nestjs/common';
import { ManagementModule } from './internal/management/management.module.js';

/** Top-level back-office module for super-admin user/role management and future dashboards. */
@Module({
  imports: [ManagementModule],
})
export class AdminModule {}
