import { Module } from '@nestjs/common';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { ConfigurationModule } from './platform/configuration/configuration.module.js';
import { DatabaseModule } from './platform/database/database.module.js';
import { PlatformHttpModule } from './platform/http/http.module.js';
import { IdentityModule } from './modules/identity/identity.module.js';
import { PropertiesModule } from './modules/properties/properties.module.js';
import { DiscoveryModule } from './modules/discovery/discovery.module.js';
import { ViewingsModule } from './modules/viewings/viewings.module.js';
import { RentalsModule } from './modules/rentals/rentals.module.js';
import { ReviewsModule } from './modules/reviews/reviews.module.js';

@Module({
  imports: [
    ConfigurationModule,
    DatabaseModule,
    PlatformHttpModule,
    IdentityModule,
    PropertiesModule,
    DiscoveryModule,
    ViewingsModule,
    RentalsModule,
    ReviewsModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
