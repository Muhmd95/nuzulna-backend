import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { EnvConfig } from './env.schema.js';

@Injectable()
export class ConfigurationService {
  constructor(
    @Inject(ConfigService)
    private readonly configService: ConfigService<EnvConfig, true>,
  ) {}

  get<T extends keyof EnvConfig>(key: T): EnvConfig[T] {
    return this.configService.get(key, { infer: true });
  }

  get nodeEnv(): EnvConfig['NODE_ENV'] {
    return this.get('NODE_ENV');
  }

  get port(): EnvConfig['PORT'] {
    return this.get('PORT');
  }

  get host(): string {
    return this.get('HOST');
  }

  get databaseUrl(): EnvConfig['DATABASE_URL'] {
    return this.get('DATABASE_URL');
  }

  get logLevel(): EnvConfig['LOG_LEVEL'] {
    return this.get('LOG_LEVEL');
  }

  get otelServiceName(): EnvConfig['OTEL_SERVICE_NAME'] {
    return this.get('OTEL_SERVICE_NAME');
  }

  get otelExporterOtlpEndpoint(): EnvConfig['OTEL_EXPORTER_OTLP_ENDPOINT'] {
    return this.get('OTEL_EXPORTER_OTLP_ENDPOINT');
  }

  get isProduction(): boolean {
    return this.nodeEnv === 'production';
  }

  get isDevelopment(): boolean {
    return this.nodeEnv === 'development';
  }

  get isTest(): boolean {
    return this.nodeEnv === 'test';
  }

  get environment() {
    return {
      nodeEnv: this.nodeEnv,
      host: this.host,
      port: this.port,
    };
  }
}
