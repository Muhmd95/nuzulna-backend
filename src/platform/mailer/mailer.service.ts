import { Inject, Injectable } from '@nestjs/common';
import { Logger } from 'nestjs-pino';
import nodemailer, { type Transporter } from 'nodemailer';
import { DomainError } from '../../shared/errors/index.js';
import { ConfigurationService } from '../configuration/configuration.service.js';
import type { SendMailInput } from './mailer.types.js';

const SMTP_CONNECTION_TIMEOUT_MS = 10_000;
const SMTP_GREETING_TIMEOUT_MS = 10_000;
const SMTP_SOCKET_TIMEOUT_MS = 15_000;

/** Simple SMTP mailer backed by Nodemailer with graceful no-op fallback in non-production when unconfigured. */
@Injectable()
export class MailerService {
  private transporter: Transporter | null = null;

  constructor(
    @Inject(ConfigurationService)
    private readonly config: ConfigurationService,
    @Inject(Logger)
    private readonly logger: Logger,
  ) {}

  async sendMail(input: SendMailInput): Promise<void> {
    if (!this.config.isMailerConfigured) {
      if (this.config.isProduction) {
        throw DomainError.internal(
          'MAILER_NOT_CONFIGURED',
          'SMTP mailer is not configured.',
        );
      }

      this.logger.debug(
        { to: input.to, subject: input.subject },
        'Mailer skipped: MAIL_HOST is not configured',
      );
      return;
    }

    const attachments =
      input.attachments !== undefined && input.attachments.length > 0
        ? input.attachments.map((attachment) => ({
            filename: attachment.filename,
            content: attachment.content,
            cid: attachment.cid,
            contentType: attachment.contentType,
            contentDisposition: attachment.contentDisposition,
          }))
        : undefined;

    const transporter = this.getOrCreateTransporter();
    try {
      await transporter.sendMail({
        from: this.config.mailFrom,
        to: input.to,
        subject: input.subject,
        text: input.text,
        ...(input.html !== undefined ? { html: input.html } : {}),
        ...(attachments !== undefined ? { attachments } : {}),
      });
    } catch (error: unknown) {
      this.logger.error(
        { err: error, to: input.to, subject: input.subject },
        'Failed to dispatch email via SMTP',
      );
      throw DomainError.internal(
        'EMAIL_DELIVERY_FAILED',
        'Failed to deliver email.',
      );
    }

    this.logger.log(
      { to: input.to, subject: input.subject },
      'Email dispatched via SMTP',
    );
  }

  private getOrCreateTransporter(): Transporter {
    if (this.transporter) {
      return this.transporter;
    }

    const hasAuth =
      this.config.mailUser !== undefined && this.config.mailPass !== undefined;

    this.transporter = nodemailer.createTransport({
      host: this.config.mailHost,
      port: this.config.mailPort,
      secure: this.config.mailSecure,
      connectionTimeout: SMTP_CONNECTION_TIMEOUT_MS,
      greetingTimeout: SMTP_GREETING_TIMEOUT_MS,
      socketTimeout: SMTP_SOCKET_TIMEOUT_MS,
      ...(hasAuth
        ? {
            auth: {
              user: this.config.mailUser,
              pass: this.config.mailPass,
            },
          }
        : {}),
    });

    return this.transporter;
  }
}
