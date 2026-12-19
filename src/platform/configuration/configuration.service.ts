import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { EnvConfig } from './env.schema.js';

@Injectable()
export class ConfigurationService {
  constructor(
    @Inject(ConfigService)
    private readonly configService: ConfigService<EnvConfig, true>,
  ) {}
  // this makes T only be a type of the keys of the EnvConfig then returns the type of the value of this key
  get<T extends keyof EnvConfig>(key: T): EnvConfig[T] {
    // defines a generic function for the config
    return this.configService.get(key, { infer: true }); // infer enables autoamtic type inference to auto complete
  }

  get nodeEnv(): EnvConfig['NODE_ENV'] {
    // creates a getter
    return this.get('NODE_ENV'); // this uses the generic function defined above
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

  get dbPoolMax(): EnvConfig['DB_POOL_MAX'] {
    return this.get('DB_POOL_MAX');
  }

  get dbPoolIdleTimeoutMs(): EnvConfig['DB_POOL_IDLE_TIMEOUT_MS'] {
    return this.get('DB_POOL_IDLE_TIMEOUT_MS');
  }

  get dbPoolConnectionTimeoutMs(): EnvConfig['DB_POOL_CONNECTION_TIMEOUT_MS'] {
    return this.get('DB_POOL_CONNECTION_TIMEOUT_MS');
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

  get verificationOtpTtlMinutes(): EnvConfig['VERIFICATION_OTP_TTL_MINUTES'] {
    return this.get('VERIFICATION_OTP_TTL_MINUTES');
  }

  get jwtSecret(): EnvConfig['JWT_SECRET'] {
    return this.get('JWT_SECRET');
  }

  get jwtAccessTtlMinutes(): EnvConfig['JWT_ACCESS_TTL_MINUTES'] {
    return this.get('JWT_ACCESS_TTL_MINUTES');
  }

  get sessionTtlDays(): EnvConfig['SESSION_TTL_DAYS'] {
    return this.get('SESSION_TTL_DAYS');
  }

  get loginMaxFailedAttempts(): EnvConfig['LOGIN_MAX_FAILED_ATTEMPTS'] {
    return this.get('LOGIN_MAX_FAILED_ATTEMPTS');
  }

  get loginLockMinutes(): EnvConfig['LOGIN_LOCK_MINUTES'] {
    return this.get('LOGIN_LOCK_MINUTES');
  }

  get googleClientIds(): EnvConfig['GOOGLE_CLIENT_IDS'] {
    return this.get('GOOGLE_CLIENT_IDS');
  }

  get isGoogleOAuthConfigured(): boolean {
    return this.googleClientIds.length > 0;
  }

  get oauthTicketSecret(): EnvConfig['OAUTH_TICKET_SECRET'] {
    return this.get('OAUTH_TICKET_SECRET');
  }

  get oauthTicketTtlMinutes(): EnvConfig['OAUTH_TICKET_TTL_MINUTES'] {
    return this.get('OAUTH_TICKET_TTL_MINUTES');
  }

  get pendingAccountTtlDays(): EnvConfig['PENDING_ACCOUNT_TTL_DAYS'] {
    return this.get('PENDING_ACCOUNT_TTL_DAYS');
  }

  get cronSecret(): EnvConfig['CRON_SECRET'] {
    return this.get('CRON_SECRET');
  }

  get frontendUrl(): EnvConfig['FRONTEND_URL'] {
    return this.get('FRONTEND_URL');
  }

  get cloudinaryCloudName(): EnvConfig['CLOUDINARY_CLOUD_NAME'] {
    return this.get('CLOUDINARY_CLOUD_NAME');
  }

  get cloudinaryApiKey(): EnvConfig['CLOUDINARY_API_KEY'] {
    return this.get('CLOUDINARY_API_KEY');
  }

  get cloudinaryApiSecret(): EnvConfig['CLOUDINARY_API_SECRET'] {
    return this.get('CLOUDINARY_API_SECRET');
  }

  get cloudinaryBaseFolder(): EnvConfig['CLOUDINARY_BASE_FOLDER'] {
    return this.get('CLOUDINARY_BASE_FOLDER');
  }

  get uploadMaxFileSizeMb(): EnvConfig['UPLOAD_MAX_FILE_SIZE_MB'] {
    return this.get('UPLOAD_MAX_FILE_SIZE_MB');
  }

  get uploadMaxFileSizeBytes(): number {
    return this.uploadMaxFileSizeMb * 1024 * 1024;
  }

  get isCloudinaryConfigured(): boolean {
    return Boolean(
      this.cloudinaryCloudName &&
      this.cloudinaryApiKey &&
      this.cloudinaryApiSecret,
    );
  }

  get mailHost(): EnvConfig['MAIL_HOST'] {
    return this.get('MAIL_HOST');
  }

  get mailPort(): EnvConfig['MAIL_PORT'] {
    return this.get('MAIL_PORT');
  }

  get mailSecure(): EnvConfig['MAIL_SECURE'] {
    return this.get('MAIL_SECURE');
  }

  get mailUser(): EnvConfig['MAIL_USER'] {
    return this.get('MAIL_USER');
  }

  get mailPass(): EnvConfig['MAIL_PASS'] {
    return this.get('MAIL_PASS');
  }

  get mailFrom(): EnvConfig['MAIL_FROM'] {
    return this.get('MAIL_FROM');
  }

  get isMailerConfigured(): boolean {
    return Boolean(this.mailHost);
  }

  get ablyApiKey(): EnvConfig['ABLY_API_KEY'] {
    return this.get('ABLY_API_KEY');
  }

  get ablyChannelPrefix(): EnvConfig['ABLY_CHANNEL_PREFIX'] {
    return this.get('ABLY_CHANNEL_PREFIX');
  }

  get ablyTokenTtlSeconds(): EnvConfig['ABLY_TOKEN_TTL_SECONDS'] {
    return this.get('ABLY_TOKEN_TTL_SECONDS');
  }

  get ablyTokenTtlMs(): number {
    return this.ablyTokenTtlSeconds * 1000;
  }

  get isAblyConfigured(): boolean {
    return Boolean(this.ablyApiKey);
  }

  get rateLimitEnabled(): boolean {
    return this.get('RATE_LIMIT_ENABLED') ?? !this.isTest;
  }

  get rateLimitTtlSeconds(): EnvConfig['RATE_LIMIT_TTL_SECONDS'] {
    return this.get('RATE_LIMIT_TTL_SECONDS');
  }

  get rateLimitTtlMs(): number {
    return this.rateLimitTtlSeconds * 1000;
  }

  get rateLimitLimit(): EnvConfig['RATE_LIMIT_LIMIT'] {
    return this.get('RATE_LIMIT_LIMIT');
  }

  get rateLimitShortTtlSeconds(): EnvConfig['RATE_LIMIT_SHORT_TTL_SECONDS'] {
    return this.get('RATE_LIMIT_SHORT_TTL_SECONDS');
  }

  get rateLimitShortTtlMs(): number {
    return this.rateLimitShortTtlSeconds * 1000;
  }

  get rateLimitShortLimit(): EnvConfig['RATE_LIMIT_SHORT_LIMIT'] {
    return this.get('RATE_LIMIT_SHORT_LIMIT');
  }

  get trustProxy(): EnvConfig['TRUST_PROXY'] {
    return this.get('TRUST_PROXY');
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
