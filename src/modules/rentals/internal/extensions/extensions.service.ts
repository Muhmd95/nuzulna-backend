import { Inject, Injectable } from '@nestjs/common';
import { ExtensionsRepository } from './extensions.repository.js';

/** Extension requests and atomic agreement/reservation amendments. Implement after the core confirmation journey. */
@Injectable()
export class ExtensionsService {
  constructor(
    @Inject(ExtensionsRepository)
    private readonly repository: ExtensionsRepository,
  ) {}
}
