import { Injectable } from '@nestjs/common';

@Injectable()
export class AppService {
  getHealth() {
    return { name: 'nuzulna-backend', status: 'ok' };
  }
}
