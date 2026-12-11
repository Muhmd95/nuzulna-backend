import { randomUUID } from 'node:crypto';
import { Global, Module } from '@nestjs/common';
import { LoggerModule } from 'nestjs-pino';
import { trace } from '@opentelemetry/api';
import { ConfigurationService } from '../configuration/configuration.service.js';

const SENSITIVE_LOG_KEYS = new Set([
  'password',
  'new_password',
  'current_password',
  'password_hash',
  'secret',
  'api_key',
  'authorization',
  'cookie',
  'set-cookie',
  'mail_pass',
]);

const MAX_LOG_STRING_LENGTH = 300;
const MAX_LOG_ARRAY_ITEMS = 5;
const MAX_LOG_DEPTH = 4;
const CAPTURED_RES_BODY = Symbol('CAPTURED_RES_BODY');
const RES_SEND_WRAPPED = Symbol('RES_SEND_WRAPPED');

export function sanitizeLogPayload(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) {
    return value;
  }

  if (Buffer.isBuffer(value)) {
    return '[Binary]';
  }

  if (typeof value === 'string') {
    if (value.length > MAX_LOG_STRING_LENGTH) {
      return `${value.slice(0, MAX_LOG_STRING_LENGTH)}...[truncated]`;
    }
    return value;
  }

  if (
    typeof value === 'number' ||
    typeof value === 'boolean' ||
    typeof value === 'bigint'
  ) {
    return typeof value === 'bigint' ? value.toString() : value;
  }

  if (value instanceof Date) {
    return value.toISOString();
  }

  if (depth >= MAX_LOG_DEPTH) {
    return '[MaxDepth]';
  }

  if (Array.isArray(value)) {
    const sliced = value
      .slice(0, MAX_LOG_ARRAY_ITEMS)
      .map((item) => sanitizeLogPayload(item, depth + 1));
    if (value.length > MAX_LOG_ARRAY_ITEMS) {
      sliced.push(`... (+${value.length - MAX_LOG_ARRAY_ITEMS} more)`);
    }
    return sliced;
  }

  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(
      value as Record<string, unknown>,
    )) {
      if (SENSITIVE_LOG_KEYS.has(key.toLowerCase())) {
        out[key] = '[REDACTED]';
      } else {
        out[key] = sanitizeLogPayload(entry, depth + 1);
      }
    }
    return out;
  }

  return typeof value === 'symbol' ? value.toString() : '[Unsupported]';
}

interface ExpressLikeRequest {
  id?: unknown;
  method?: string;
  url?: string;
  ip?: string;
  headers?: Record<string, unknown>;
  query?: Record<string, unknown>;
  body?: unknown;
  user?: { userId?: string; roleType?: string };
  raw?: ExpressLikeRequest;
}

interface ExpressLikeResponse {
  statusCode?: number;
  send?: (body?: unknown) => unknown;
  [CAPTURED_RES_BODY]?: unknown;
  [RES_SEND_WRAPPED]?: boolean;
  raw?: ExpressLikeResponse;
}

function attachResponseBodyCapture(res: ExpressLikeResponse): void {
  if (res[RES_SEND_WRAPPED] || typeof res.send !== 'function') {
    return;
  }
  res[RES_SEND_WRAPPED] = true;
  const originalSend = res.send.bind(res);
  res.send = (body?: unknown): unknown => {
    if (body !== undefined && !Buffer.isBuffer(body)) {
      if (typeof body === 'string') {
        const trimmed = body.trim();
        if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
          try {
            res[CAPTURED_RES_BODY] = JSON.parse(trimmed) as unknown;
          } catch {
            res[CAPTURED_RES_BODY] = body;
          }
        } else {
          res[CAPTURED_RES_BODY] = body;
        }
      } else if (typeof body === 'object') {
        res[CAPTURED_RES_BODY] = body;
      }
    }
    return originalSend(body);
  };
}

@Global()
@Module({
  imports: [
    LoggerModule.forRootAsync({
      inject: [ConfigurationService],
      useFactory: (config: ConfigurationService) => {
        const isDev = config.isDevelopment;
        const isTest = config.isTest;

        const transport =
          isDev && !isTest
            ? {
                target: 'pino-pretty',
                options: {
                  colorize: true,
                  singleLine: true,
                  translateTime: 'HH:MM:ss',
                  ignore: 'pid,hostname,traceId,spanId,responseTime,context',
                  messageFormat:
                    '{if traceId}[{traceId}{if spanId}:{spanId}{end}] {end}{if context}[{context}] {end}{msg}',
                },
              }
            : undefined;

        return {
          pinoHttp: {
            level: isTest ? 'silent' : config.logLevel,
            quietReqLogger: true,
            ...(transport ? { transport } : {}),
            genReqId: (req, res) => {
              const existingId =
                req.headers['x-request-id'] || req.headers['x-correlation-id'];
              const id = existingId ? String(existingId) : randomUUID();
              res.setHeader('x-request-id', id);
              attachResponseBodyCapture(res as unknown as ExpressLikeResponse);
              return id;
            },
            serializers: {
              req(req: ExpressLikeRequest) {
                const raw = req.raw ?? req;
                const query = raw.query;
                const hasQuery =
                  query !== undefined &&
                  typeof query === 'object' &&
                  Object.keys(query).length > 0;
                const body = raw.body;
                const hasBody =
                  body !== undefined &&
                  body !== null &&
                  (typeof body !== 'object' ||
                    Object.keys(body as Record<string, unknown>).length > 0);
                return {
                  id: req.id,
                  method: req.method,
                  url: req.url,
                  ...(raw.ip ? { ip: raw.ip } : {}),
                  ...(hasQuery ? { query: sanitizeLogPayload(query) } : {}),
                  ...(hasBody ? { body: sanitizeLogPayload(body) } : {}),
                };
              },
              res(res: ExpressLikeResponse) {
                const raw = res.raw ?? res;
                const capturedBody = raw[CAPTURED_RES_BODY];
                return {
                  statusCode: res.statusCode,
                  ...(capturedBody !== undefined
                    ? { body: sanitizeLogPayload(capturedBody) }
                    : {}),
                };
              },
            },
            customLogLevel(_req, res, err) {
              if (err || res.statusCode >= 500) {
                return 'error';
              }
              if (res.statusCode >= 400) {
                return 'warn';
              }
              return 'info';
            },
            customSuccessMessage(req, res, responseTime) {
              return `${req.method} ${req.url} -> ${res.statusCode} (${responseTime}ms)`;
            },
            customErrorMessage(req, res, err) {
              return `${req.method} ${req.url} -> ${res.statusCode} (${err.message})`;
            },
            customProps: (req) => {
              const span = trace.getActiveSpan();
              const spanContext = span?.spanContext();
              const traceId =
                spanContext?.traceId &&
                spanContext.traceId !== '00000000000000000000000000000000'
                  ? spanContext.traceId
                  : req.id;
              const spanId =
                spanContext?.spanId && spanContext.spanId !== '0000000000000000'
                  ? spanContext.spanId
                  : undefined;

              const expressReq = req as unknown as {
                raw?: ExpressLikeRequest;
              } & ExpressLikeRequest;
              const user = expressReq.raw?.user ?? expressReq.user;

              return {
                traceId,
                ...(spanId ? { spanId } : {}),
                ...(user?.userId ? { userId: user.userId } : {}),
                ...(user?.roleType ? { role: user.roleType } : {}),
              };
            },
            formatters: {
              log(object: Record<string, unknown>) {
                const span = trace.getActiveSpan();
                const spanContext = span?.spanContext();
                const traceId =
                  spanContext?.traceId &&
                  spanContext.traceId !== '00000000000000000000000000000000'
                    ? spanContext.traceId
                    : object['traceId'];
                const spanId =
                  spanContext?.spanId &&
                  spanContext.spanId !== '0000000000000000'
                    ? spanContext.spanId
                    : object['spanId'];

                return {
                  ...object,
                  ...(traceId ? { traceId } : {}),
                  ...(spanId ? { spanId } : {}),
                };
              },
            },
            redact: {
              paths: [
                'req.headers.authorization',
                'req.headers.cookie',
                'res.headers["set-cookie"]',
                'req.body.password',
                'req.body.new_password',
                'req.body.current_password',
                'req.body.api_key',
                'res.body.api_key',
              ],
              censor: '[REDACTED]',
            },
          },
        };
      },
    }),
  ],
  exports: [LoggerModule],
})
export class AppLoggerModule {}
