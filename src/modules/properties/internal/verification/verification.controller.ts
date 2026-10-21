import { Controller, Inject } from '@nestjs/common';
import { VerificationService } from './verification.service.js';

/** Route handlers are added with implemented operations and permission checks. */
@Controller('properties/verification')
export class VerificationController {
  constructor(
    @Inject(VerificationService) private readonly service: VerificationService,
  ) {}
}
