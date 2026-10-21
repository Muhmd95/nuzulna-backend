import { Inject, Injectable } from '@nestjs/common';
import { ViewingRequestsRepository } from './viewing-requests.repository.js';

/** Viewing request lifecycle and assigned staff. Viewings do not reserve rental capacity. */
@Injectable()
export class ViewingRequestsService {
  constructor(
    @Inject(ViewingRequestsRepository)
    private readonly repository: ViewingRequestsRepository,
  ) {}
}
