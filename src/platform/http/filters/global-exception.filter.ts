import {
  type ArgumentsHost,
  type ExceptionFilter,
  Catch,
  ConsoleLogger,
  HttpException,
  HttpStatus,
  Inject,
  Optional,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { Logger } from 'nestjs-pino';
import { ThrottlerException } from '../../rate-limit/app-throttler.guard.js';
import { trace } from '@opentelemetry/api';
import { ZodValidationException } from 'nestjs-zod';
import type { ZodError } from 'zod';
import {
  DomainError,
  type DomainErrorCategory,
} from '../../../shared/errors/domain.error.js';
import { ConfigurationService } from '../../configuration/configuration.service.js';

export interface ErrorResponseDto {
  readonly statusCode: number;
  readonly errorCode: string;
  readonly message: string;
  readonly details: unknown;
  readonly timestamp: string;
  readonly path: string;
  readonly traceId: string | null;
}

@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  private readonly fallbackLogger = new ConsoleLogger('GlobalExceptionFilter');

  constructor(
    @Optional() @Inject(Logger) private readonly logger?: Logger,
    @Optional()
    @Inject(ConfigurationService)
    private readonly config?: ConfigurationService,
  ) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp(); // this tells typescript that the exception is a http request so it can grab the request and response
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    const path = request?.url ?? '';
    const traceId = this.resolveTraceId(request, response);

    const { statusCode, errorCode, message, details } = this.normalizeException(
      exception,
      path,
      traceId,
    );

    const payload: ErrorResponseDto = {
      statusCode,
      errorCode,
      message,
      details,
      timestamp: new Date().toISOString(),
      path,
      traceId,
    };

    response.status(statusCode).json(payload);
  }

  private normalizeException(
    exception: unknown,
    path: string,
    traceId: string | null,
  ): {
    statusCode: number;
    errorCode: string;
    message: string;
    details: unknown;
  } {
    // 1. Zod Validation Error (field-level issues)
    if (exception instanceof ZodValidationException) {
      const zodError = exception.getZodError() as ZodError | undefined;
      const details =
        zodError?.issues?.map((issue) => ({
          field: issue.path.join('.'),
          message: issue.message,
          rule: issue.code,
        })) ??
        (exception.getResponse() as Record<string, unknown>)?.errors ??
        null;

      return {
        statusCode: HttpStatus.BAD_REQUEST,
        errorCode: 'VALIDATION_ERROR',
        message: 'Validation failed',
        details,
      };
    }

    // 2. Custom Framework-Agnostic Domain Error
    if (exception instanceof DomainError) {
      return {
        statusCode: this.mapDomainCategoryToStatus(exception.category),
        errorCode: exception.code,
        message: exception.message,
        details: exception.metadata ?? null,
      };
    }

    // 3. Rate Limiting (ThrottlerException extends HttpException, so match it first)
    if (exception instanceof ThrottlerException) {
      return {
        statusCode: HttpStatus.TOO_MANY_REQUESTS,
        errorCode: 'RATE_LIMIT_EXCEEDED',
        message: 'Too many requests. Please try again later.',
        details: null,
      };
    }

    // 4. Standard NestJS HttpException
    if (exception instanceof HttpException) {
      const statusCode = exception.getStatus();
      const res = exception.getResponse();
      let message = exception.message;
      let errorCode = HttpStatus[statusCode] ?? 'HTTP_EXCEPTION';
      let details: unknown = null;

      if (typeof res === 'object' && res !== null) {
        const resObj = res as Record<string, unknown>;
        if (typeof resObj.message === 'string') {
          message = resObj.message;
        } else if (Array.isArray(resObj.message)) {
          message = 'Request validation failed';
          details = resObj.message;
        }
        if (typeof resObj.error === 'string') {
          errorCode = resObj.error.toUpperCase().replace(/\s+/g, '_');
        }
        if (typeof resObj.errorCode === 'string') {
          errorCode = resObj.errorCode;
        }
        if (resObj.details !== undefined) {
          details = resObj.details;
        }
      } else if (typeof res === 'string') {
        message = res;
      }

      return {
        statusCode,
        errorCode,
        message,
        details,
      };
    }

    // 4. Direct Multer Error fallback (if raised outside Nest FileInterceptor)
    if (isMulterErrorLike(exception)) {
      const statusCode =
        exception.code === 'LIMIT_FILE_SIZE'
          ? HttpStatus.PAYLOAD_TOO_LARGE
          : HttpStatus.BAD_REQUEST;
      return {
        statusCode,
        errorCode: exception.code,
        message: exception.message,
        details: exception.field ? { field: exception.field } : null,
      };
    }

    // 5. Unknown / Unhandled Error (Safe 500 without leaking stack traces in production)
    const statusCode = HttpStatus.INTERNAL_SERVER_ERROR;
    const isProd =
      this.config?.isProduction ?? process.env.NODE_ENV === 'production';

    this.logUnhandledError(exception, path, traceId);

    return {
      statusCode,
      errorCode: 'INTERNAL_SERVER_ERROR',
      message: 'Internal server error',
      details: isProd
        ? null
        : {
            error:
              exception instanceof Error
                ? exception.message
                : String(exception),
            stack: exception instanceof Error ? exception.stack : undefined,
          },
    };
  }

  private mapDomainCategoryToStatus(category: DomainErrorCategory): number {
    switch (category) {
      case 'NOT_FOUND':
        return HttpStatus.NOT_FOUND;
      case 'VALIDATION':
        return HttpStatus.BAD_REQUEST;
      case 'UNPROCESSABLE':
        return HttpStatus.UNPROCESSABLE_ENTITY;
      case 'CONFLICT':
        return HttpStatus.CONFLICT;
      case 'UNAUTHORIZED':
        return HttpStatus.UNAUTHORIZED;
      case 'FORBIDDEN':
        return HttpStatus.FORBIDDEN;
      case 'SERVICE_UNAVAILABLE':
        return HttpStatus.SERVICE_UNAVAILABLE;
      case 'INTERNAL':
        return HttpStatus.INTERNAL_SERVER_ERROR;
      case 'SERVICE_UNAVAILABLE':
        return HttpStatus.SERVICE_UNAVAILABLE;
      default:
        return HttpStatus.INTERNAL_SERVER_ERROR;
    }
  }

  private resolveTraceId(req?: Request, res?: Response): string | null {
    const span = trace.getActiveSpan();
    const spanContext = span?.spanContext();
    if (
      spanContext?.traceId &&
      spanContext.traceId !== '00000000000000000000000000000000'
    ) {
      return spanContext.traceId;
    }

    const resHeader = res?.getHeader?.('x-request-id');
    if (resHeader) return String(resHeader);

    const reqHeader =
      req?.headers?.['x-request-id'] || req?.headers?.['x-correlation-id'];
    if (reqHeader) return String(reqHeader);

    const reqId = req?.id;
    if (typeof reqId === 'string' || typeof reqId === 'number') {
      return String(reqId);
    }

    return null;
  }

  private logUnhandledError(
    exception: unknown,
    path: string,
    traceId: string | null,
  ): void {
    const logData = {
      err: exception,
      path,
      traceId,
    };
    if (this.logger) {
      this.logger.error(logData, 'Unhandled server exception');
    } else {
      this.fallbackLogger.error(
        'Unhandled server exception',
        exception instanceof Error ? exception.stack : String(exception),
      );
    }
  }
}

function isMulterErrorLike(
  exception: unknown,
): exception is Error & { readonly code: string; readonly field?: string } {
  return (
    exception instanceof Error &&
    exception.name === 'MulterError' &&
    'code' in exception &&
    typeof exception.code === 'string'
  );
}
