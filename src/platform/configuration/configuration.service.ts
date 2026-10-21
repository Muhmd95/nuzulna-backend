import { Injectable } from '@nestjs/common';
import { validateEnvironment } from './environment.validation.js';

@Injectable()
export class ConfigurationService {
  readonly environment = validateEnvironment(process.env);
}
