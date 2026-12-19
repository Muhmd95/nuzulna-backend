import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ScheduleModule } from '@nestjs/schedule';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { ConfigurationModule } from './platform/configuration/configuration.module.js';
import { DatabaseModule } from './platform/database/database.module.js';
import { PlatformHttpModule } from './platform/http/http.module.js';
import { AppThrottlerGuard } from './platform/rate-limit/app-throttler.guard.js';
import { RateLimitModule } from './platform/rate-limit/rate-limit.module.js';
import { TelemetryModule } from './platform/telemetry/telemetry.module.js';
import { AppLoggerModule } from './platform/logger/logger.module.js';
import { NotificationsModule } from './platform/notifications/notifications.module.js';
import { CloudinaryModule } from './platform/cloudinary/cloudinary.module.js';
import { MailerModule } from './platform/mailer/mailer.module.js';
import {
  IdentityModule,
  JwtAuthGuard,
  RolesGuard,
} from './modules/identity/identity.module.js';
import { OperationsModule } from './modules/operations/operations.module.js';
import { PropertiesModule } from './modules/properties/properties.module.js';
import { RentalsModule } from './modules/rentals/rentals.module.js';
import { DiscoveryModule } from './modules/discovery/discovery.module.js';
import { ReviewsModule } from './modules/reviews/reviews.module.js';
import { CommunicationModule } from './modules/communication/communication.module.js';
import { MaintenanceModule } from './modules/maintenance/maintenance.module.js';
import { AdminModule } from './modules/admin/admin.module.js';

@Module({
  imports: [
    ScheduleModule.forRoot(),
    EventEmitterModule.forRoot(),
    ConfigurationModule,
    DatabaseModule,
    PlatformHttpModule,
    RateLimitModule,
    TelemetryModule,
    AppLoggerModule,
    NotificationsModule,
    CloudinaryModule,
    MailerModule,
    IdentityModule,
    OperationsModule,
    PropertiesModule,
    RentalsModule,
    DiscoveryModule,
    ReviewsModule,
    CommunicationModule,
    MaintenanceModule,
    AdminModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    // 1. Authenticate Bearer JWT (fast in-memory verify; sets `req.user` unless `@Public()`).
    {
      provide: APP_GUARD,
      useExisting: JwtAuthGuard,
    },
    // 2. Enforce rate limits (tracks by `user:<id>` or `ip:<addr>` before any DB role check).
    {
      provide: APP_GUARD,
      useExisting: AppThrottlerGuard,
    },
    // 3. Authorize `@Roles(...)` (runs live DB role checks only for non-throttled requests).
    {
      provide: APP_GUARD,
      useExisting: RolesGuard,
    },
  ],
})
export class AppModule {}
