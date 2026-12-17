import { Module } from '@nestjs/common';
import { DashboardModule } from './internal/dashboard/dashboard.module.js';
import { ManagementModule } from './internal/management/management.module.js';

/** Top-level back-office module for super-admin user/role management and dashboards. */
@Module({
  imports: [ManagementModule, DashboardModule],
})
export class AdminModule {}
