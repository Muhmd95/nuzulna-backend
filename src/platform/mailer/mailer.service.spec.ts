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

  it('skips SMTP transport when MAIL_HOST is not configured', async () => {
    const createTransportSpy = vi.spyOn(nodemailer, 'createTransport');
    const config = {
      isMailerConfigured: false,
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

  it('creates an SMTP transporter and sends mail when configured', async () => {
    const sendMailMock = vi.fn().mockResolvedValue({ messageId: 'msg-1' });
    const createTransportSpy = vi
      .spyOn(nodemailer, 'createTransport')
      .mockReturnValue({
        sendMail: sendMailMock,
      } as unknown as ReturnType<typeof nodemailer.createTransport>);

    const config = {
      isMailerConfigured: true,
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
});
