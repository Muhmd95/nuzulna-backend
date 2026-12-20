export interface MailAttachment {
  readonly filename: string;
  readonly content: Buffer;
  readonly cid: string;
  readonly contentType: string;
  readonly contentDisposition: 'inline';
}

export interface SendMailInput {
  readonly to: string;
  readonly subject: string;
  readonly text: string;
  readonly html?: string | undefined;
  readonly attachments?: readonly MailAttachment[] | undefined;
}
