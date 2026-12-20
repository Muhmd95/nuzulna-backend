import type { Logger } from 'nestjs-pino';
import nodemailer from 'nodemailer';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConfigurationService } from '../configuration/configuration.service.js';
import { MailerService } from './mailer.service.js';

function createLoggerMock() {
  return {
    log: vi.fn(),
    debug: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  } as unknown as Logger;
}

describe('MailerService', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('skips SMTP transport in non-production when MAIL_HOST is not configured', async () => {
    const createTransportSpy = vi.spyOn(nodemailer, 'createTransport');
    const config = {
      isMailerConfigured: false,
      isProduction: false,
    } as unknown as ConfigurationService;
    const logger = createLoggerMock();
    const service = new MailerService(config, logger);

    await service.sendMail({
      to: 'user@example.com',
      subject: 'Test',
      text: 'Hello',
    });

    expect(createTransportSpy).not.toHaveBeenCalled();
  });

  it('throws MAILER_NOT_CONFIGURED in production when MAIL_HOST is not configured', async () => {
    const createTransportSpy = vi.spyOn(nodemailer, 'createTransport');
    const config = {
      isMailerConfigured: false,
      isProduction: true,
    } as unknown as ConfigurationService;
    const logger = createLoggerMock();
    const service = new MailerService(config, logger);

    await expect(
      service.sendMail({
        to: 'user@example.com',
        subject: 'Test',
        text: 'Hello',
      }),
    ).rejects.toMatchObject({
      code: 'MAILER_NOT_CONFIGURED',
      category: 'INTERNAL',
    });

    expect(createTransportSpy).not.toHaveBeenCalled();
  });

  it('creates an SMTP transporter and sends mail when configured', async () => {
    const sendMailMock = vi.fn().mockResolvedValue({ messageId: 'msg-1' });
    const createTransportSpy = vi
      .spyOn(nodemailer, 'createTransport')
      .mockReturnValue({
        sendMail: sendMailMock,
      } as unknown as ReturnType<typeof nodemailer.createTransport>);

    const config = {
      isMailerConfigured: true,
      isProduction: true,
      mailHost: 'smtp.example.com',
      mailPort: 587,
      mailSecure: false,
      mailUser: 'smtp-user',
      mailPass: 'smtp-pass',
      mailFrom: 'Nuzulna <no-reply@nuzulna.local>',
    } as unknown as ConfigurationService;
    const logger = createLoggerMock();
    const service = new MailerService(config, logger);

    await service.sendMail({
      to: 'user@example.com',
      subject: 'Verify your account',
      text: 'Your code is 123456',
      html: '<p>Your code is <strong>123456</strong></p>',
    });

    expect(createTransportSpy).toHaveBeenCalledWith({
      host: 'smtp.example.com',
      port: 587,
      secure: false,
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 15_000,
      auth: {
        user: 'smtp-user',
        pass: 'smtp-pass',
      },
    });
    expect(sendMailMock).toHaveBeenCalledWith({
      from: 'Nuzulna <no-reply@nuzulna.local>',
      to: 'user@example.com',
      subject: 'Verify your account',
      text: 'Your code is 123456',
      html: '<p>Your code is <strong>123456</strong></p>',
    });
  });

  it('forwards inline attachments to SMTP transport when provided', async () => {
    const sendMailMock = vi.fn().mockResolvedValue({ messageId: 'msg-2' });
    vi.spyOn(nodemailer, 'createTransport').mockReturnValue({
      sendMail: sendMailMock,
    } as unknown as ReturnType<typeof nodemailer.createTransport>);

    const config = {
      isMailerConfigured: true,
      isProduction: true,
      mailHost: 'smtp.example.com',
      mailPort: 587,
      mailSecure: false,
      mailUser: 'smtp-user',
      mailPass: 'smtp-pass',
      mailFrom: 'Nuzulna <no-reply@nuzulna.app>',
    } as unknown as ConfigurationService;
    const logger = createLoggerMock();
    const service = new MailerService(config, logger);
    const pngBuffer = Buffer.from([137, 80, 78, 71]);

    await service.sendMail({
      to: 'user@example.com',
      subject: 'Welcome to Nuzulna',
      text: 'Hello',
      html: '<img src="cid:nuzulna-logo" alt="Nuzulna" />',
      attachments: [
        {
          filename: 'logo.png',
          content: pngBuffer,
          cid: 'nuzulna-logo',
          contentType: 'image/png',
          contentDisposition: 'inline',
        },
      ],
    });

    expect(sendMailMock).toHaveBeenCalledWith({
      from: 'Nuzulna <no-reply@nuzulna.app>',
      to: 'user@example.com',
      subject: 'Welcome to Nuzulna',
      text: 'Hello',
      html: '<img src="cid:nuzulna-logo" alt="Nuzulna" />',
      attachments: [
        {
          filename: 'logo.png',
          content: pngBuffer,
          cid: 'nuzulna-logo',
          contentType: 'image/png',
          contentDisposition: 'inline',
        },
      ],
    });
  });

  it('maps SMTP send failures to DomainError.internal EMAIL_DELIVERY_FAILED', async () => {
    const sendMailMock = vi
      .fn()
      .mockRejectedValue(new Error('SMTP connection refused'));
    vi.spyOn(nodemailer, 'createTransport').mockReturnValue({
      sendMail: sendMailMock,
    } as unknown as ReturnType<typeof nodemailer.createTransport>);

    const config = {
      isMailerConfigured: true,
      isProduction: true,
      mailHost: 'smtp.example.com',
      mailPort: 587,
      mailSecure: false,
      mailUser: 'smtp-user',
      mailPass: 'smtp-pass',
      mailFrom: 'Nuzulna <no-reply@nuzulna.app>',
    } as unknown as ConfigurationService;
    const logger = createLoggerMock();
    const service = new MailerService(config, logger);

    await expect(
      service.sendMail({
        to: 'user@example.com',
        subject: 'Verify your account',
        text: 'Your code is 654321',
      }),
    ).rejects.toMatchObject({
      code: 'EMAIL_DELIVERY_FAILED',
      category: 'INTERNAL',
    });
  });
});
