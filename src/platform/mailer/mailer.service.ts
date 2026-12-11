import { Inject, Injectable } from '@nestjs/common';
import { Logger } from 'nestjs-pino';
import nodemailer, { type Transporter } from 'nodemailer';
import { ConfigurationService } from '../configuration/configuration.service.js';
import type { SendMailInput } from './mailer.types.js';

/** Simple SMTP mailer backed by Nodemailer with graceful no-op fallback when unconfigured. */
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
      this.logger.debug(
        { to: input.to, subject: input.subject },
        'Mailer skipped: MAIL_HOST is not configured',
      );
      return;
    }

    const transporter = this.getOrCreateTransporter();
    await transporter.sendMail({
      from: this.config.mailFrom,
      to: input.to,
      subject: input.subject,
      text: input.text,
      ...(input.html !== undefined ? { html: input.html } : {}),
    });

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
