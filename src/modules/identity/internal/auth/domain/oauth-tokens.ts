import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { DomainError } from '../../../../../shared/errors/index.js';

export const OAUTH_TOKEN_ISSUER = 'nuzulna-backend';
export const OAUTH_NONCE_AUDIENCE = 'oauth_nonce';
export const OAUTH_SIGNUP_TICKET_AUDIENCE = 'oauth_signup';
export const OAUTH_NONCE_TTL_SECONDS = 300;
const CLOCK_SKEW_SECONDS = 60;

export interface OAuthSignupTicketPayload {
  readonly provider: 'google';
  readonly sub: string;
  readonly email: string;
  readonly name?: string | undefined;
  readonly picture?: string | undefined;
}

export interface IssuedOAuthNonce {
  readonly nonce: string;
  readonly expiresAt: Date;
}

export interface IssuedOAuthSignupTicket {
  readonly ticket: string;
  readonly expiresAt: Date;
}

const JwtHeaderSchema = z.object({
  alg: z.literal('HS256'),
  typ: z.string().optional(),
});

const BaseClaimsSchema = z.object({
  iss: z.string(),
  aud: z.string(),
  iat: z.number().int(),
  exp: z.number().int(),
});

const NonceClaimsSchema = BaseClaimsSchema.extend({
  jti: z.string().min(1),
});

const SignupTicketClaimsSchema = BaseClaimsSchema.extend({
  provider: z.literal('google'),
  sub: z.string().min(1).max(128),
  email: z.string().email(),
  name: z.string().min(1).optional(),
  picture: z.string().url().optional(),
});

/** Signs a short-lived stateless OAuth nonce JWT bound to this backend. */
export function issueOAuthNonce(
  secret: string,
  now: Date = new Date(),
): IssuedOAuthNonce {
  const nowSec = Math.floor(now.getTime() / 1000);
  const expSec = nowSec + OAUTH_NONCE_TTL_SECONDS;
  const nonce = signHs256Jwt(
    {
      iss: OAUTH_TOKEN_ISSUER,
      aud: OAUTH_NONCE_AUDIENCE,
      jti: randomBytes(16).toString('hex'),
      iat: nowSec,
      exp: expSec,
    },
    secret,
  );

  return {
    nonce,
    expiresAt: new Date(expSec * 1000),
  };
}

/** Verifies an OAuth nonce JWT issued by this backend. */
export function verifyOAuthNonce(
  nonce: string,
  secret: string,
  now: Date = new Date(),
): { readonly jti: string } {
  const rawPayload = verifyHs256Jwt(nonce, secret, () =>
    DomainError.unauthorized(
      'INVALID_PROVIDER_TOKEN',
      'Invalid or expired OAuth nonce.',
    ),
  );

  const parsed = NonceClaimsSchema.safeParse(rawPayload);
  const nowSec = Math.floor(now.getTime() / 1000);
  if (
    !parsed.success ||
    parsed.data.iss !== OAUTH_TOKEN_ISSUER ||
    parsed.data.aud !== OAUTH_NONCE_AUDIENCE ||
    parsed.data.exp <= nowSec ||
    parsed.data.iat > nowSec + CLOCK_SKEW_SECONDS
  ) {
    throw DomainError.unauthorized(
      'INVALID_PROVIDER_TOKEN',
      'Invalid or expired OAuth nonce.',
    );
  }

  return { jti: parsed.data.jti };
}

/** Signs a short-lived stateless OAuth signup ticket JWT after provider verification. */
export function issueOAuthSignupTicket(
  payload: OAuthSignupTicketPayload,
  secret: string,
  ttlMinutes: number,
  now: Date = new Date(),
): IssuedOAuthSignupTicket {
  const nowSec = Math.floor(now.getTime() / 1000);
  const expSec = nowSec + ttlMinutes * 60;
  const claims: Record<string, unknown> = {
    iss: OAUTH_TOKEN_ISSUER,
    aud: OAUTH_SIGNUP_TICKET_AUDIENCE,
    provider: payload.provider,
    sub: payload.sub,
    email: payload.email,
    iat: nowSec,
    exp: expSec,
  };
  if (payload.name) {
    claims.name = payload.name;
  }
  if (payload.picture) {
    claims.picture = payload.picture;
  }

  return {
    ticket: signHs256Jwt(claims, secret),
    expiresAt: new Date(expSec * 1000),
  };
}

/** Verifies an OAuth signup ticket JWT and returns its normalized claims. */
export function verifyOAuthSignupTicket(
  ticket: string,
  secret: string,
  now: Date = new Date(),
): OAuthSignupTicketPayload {
  const rawPayload = verifyHs256Jwt(ticket, secret, () =>
    DomainError.unauthorized(
      'INVALID_OR_EXPIRED_OAUTH_TICKET',
      'OAuth signup ticket is invalid or has expired.',
    ),
  );

  const parsed = SignupTicketClaimsSchema.safeParse(rawPayload);
  const nowSec = Math.floor(now.getTime() / 1000);
  if (
    !parsed.success ||
    parsed.data.iss !== OAUTH_TOKEN_ISSUER ||
    parsed.data.aud !== OAUTH_SIGNUP_TICKET_AUDIENCE ||
    parsed.data.exp <= nowSec ||
    parsed.data.iat > nowSec + CLOCK_SKEW_SECONDS
  ) {
    throw DomainError.unauthorized(
      'INVALID_OR_EXPIRED_OAUTH_TICKET',
      'OAuth signup ticket is invalid or has expired.',
    );
  }

  return {
    provider: parsed.data.provider,
    sub: parsed.data.sub,
    email: parsed.data.email,
    name: parsed.data.name,
    picture: parsed.data.picture,
  };
}

function signHs256Jwt(
  payload: Record<string, unknown>,
  secret: string,
): string {
  const headerSegment = encodeBase64UrlJson({ alg: 'HS256', typ: 'JWT' });
  const payloadSegment = encodeBase64UrlJson(payload);
  const signingInput = `${headerSegment}.${payloadSegment}`;
  const signature = createHmac('sha256', secret)
    .update(signingInput)
    .digest('base64url');
  return `${signingInput}.${signature}`;
}

function verifyHs256Jwt(
  token: string,
  secret: string,
  createError: () => DomainError,
): unknown {
  if (!token || typeof token !== 'string') {
    throw createError();
  }

  const segments = token.split('.');
  if (segments.length !== 3) {
    throw createError();
  }

  const [headerSegment, payloadSegment, signatureSegment] = segments;
  if (!headerSegment || !payloadSegment || !signatureSegment) {
    throw createError();
  }

  let rawHeader: unknown;
  let rawPayload: unknown;
  try {
    rawHeader = decodeBase64UrlJson(headerSegment);
    rawPayload = decodeBase64UrlJson(payloadSegment);
  } catch {
    throw createError();
  }

  if (!JwtHeaderSchema.safeParse(rawHeader).success) {
    throw createError();
  }

  const expectedSignature = createHmac('sha256', secret)
    .update(`${headerSegment}.${payloadSegment}`)
    .digest('base64url');

  const actualBuf = Buffer.from(signatureSegment, 'utf8');
  const expectedBuf = Buffer.from(expectedSignature, 'utf8');
  if (
    actualBuf.length !== expectedBuf.length ||
    !timingSafeEqual(actualBuf, expectedBuf)
  ) {
    throw createError();
  }

  return rawPayload;
}

function encodeBase64UrlJson(value: Record<string, unknown>): string {
  return Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
}

function decodeBase64UrlJson(segment: string): unknown {
  return JSON.parse(Buffer.from(segment, 'base64url').toString('utf8'));
}
