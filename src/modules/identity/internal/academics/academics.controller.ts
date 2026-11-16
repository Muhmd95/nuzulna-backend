import { Controller, Inject } from '@nestjs/common';
import { AcademicsService } from './academics.service.js';

/** Academic directory and verification routes: university & campus lookup, student email OTP. */
@Controller('identity/academics')
export class AcademicsController {
  constructor(
    @Inject(AcademicsService)
    private readonly service: AcademicsService,
  ) {}
}
