import { randomUUID } from 'node:crypto';
import { Global, Module } from '@nestjs/common';
import { LoggerModule } from 'nestjs-pino';
import { trace } from '@opentelemetry/api';
import { ConfigurationService } from '../configuration/configuration.service.js';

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
                  translateTime: 'SYS:standard',
                  ignore: 'pid,hostname,traceId',
                  messageFormat: '{if traceId}[{traceId}] {end}{msg}',
                },
              }
            : undefined;

        return {
          pinoHttp: {
            level: isTest ? 'silent' : config.logLevel,
            ...(transport ? { transport } : {}),
            genReqId: (req, res) => {
              const existingId =
                req.headers['x-request-id'] || req.headers['x-correlation-id'];
              const id = existingId ? String(existingId) : randomUUID();
              res.setHeader('x-request-id', id);
              return id;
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

              return {
                traceId,
                ...(spanId ? { spanId } : {}),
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
                'req.body.password',
                'req.body.new_password',
                'req.body.current_password',
                'req.body.token',
                'req.body.refresh_token',
                'req.body.otp',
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
