import { Controller, Inject } from '@nestjs/common';
import { LandlordIntakeService } from './landlord-intake.service.js';

/** Landlord intake routes: incoming applications and extension requests for owned properties. */
@Controller('rentals/landlord-intake')
export class LandlordIntakeController {
  constructor(
    @Inject(LandlordIntakeService)
    private readonly service: LandlordIntakeService,
  ) {}
}
