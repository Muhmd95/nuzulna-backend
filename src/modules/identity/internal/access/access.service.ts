import { Inject, Injectable } from '@nestjs/common';
import { AccessRepository } from './access.repository.js';

/** Role, ownership, and assignment checks. Feature owners must enforce their own resource-specific permissions. */
@Injectable()
export class AccessService {
  constructor(
    @Inject(AccessRepository) private readonly repository: AccessRepository,
  ) {}
}
