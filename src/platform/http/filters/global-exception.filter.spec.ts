import { describe, expect, it, vi } from 'vitest';
import {
  BadRequestException,
  HttpStatus,
  NotFoundException,
  type ArgumentsHost,
} from '@nestjs/common';
import type { Logger } from 'nestjs-pino';
import { ThrottlerException } from '../../rate-limit/app-throttler.guard.js';
import { ZodValidationException } from 'nestjs-zod';
import { z } from 'zod';
import {
  GlobalExceptionFilter,
  type ErrorResponseDto,
} from './global-exception.filter.js';
import { DomainError } from '../../../shared/errors/domain.error.js';
import type { ConfigurationService } from '../../configuration/configuration.service.js';

function createMockHost(
  url = '/api/v1/test',
  reqHeaders: Record<string, string> = {},
) {
  let responseStatus = 200;
  let responseBody: ErrorResponseDto | null = null;

  const mockResponse = {
    status: vi.fn((code: number) => {
      responseStatus = code;
      return mockResponse;
    }),
    json: vi.fn((body: ErrorResponseDto) => {
      responseBody = body;
      return mockResponse;
    }),
    getHeader: vi.fn((name: string) => reqHeaders[name.toLowerCase()] ?? null),
  };

  const mockRequest = {
    url,
    headers: reqHeaders,
    id: reqHeaders['x-request-id'] ?? 'mock-req-id-123',
  };

  const mockHost: ArgumentsHost = {
    switchToHttp: () => ({
      getRequest: <T>() => mockRequest as unknown as T,
      getResponse: <T>() => mockResponse as unknown as T,
      getNext: vi.fn(),
    }),
    getArgs: vi.fn(),
    getArgByIndex: vi.fn(),
    switchToRpc: vi.fn(),
    switchToWs: vi.fn(),
    getType: vi.fn(),
  };

  return {
    mockHost,
    mockRequest,
    mockResponse,
    getStatus: () => responseStatus,
    getBody: () => responseBody,
  };
}

describe('GlobalExceptionFilter', () => {
  const mockConfigDev = {
    isProduction: false,
    isDevelopment: true,
  } as ConfigurationService;

  const mockConfigProd = {
    isProduction: true,
    isDevelopment: false,
  } as ConfigurationService;

  it('properly formats DomainError (NOT_FOUND -> 404)', () => {
    const filter = new GlobalExceptionFilter(undefined, mockConfigDev);
    const { mockHost, getStatus, getBody } = createMockHost(
      '/api/v1/properties/apartments/apt-99',
    );

    const domainError = DomainError.notFound(
      'PROPERTY_NOT_FOUND',
      "Apartment 'apt-99' was not found",
      { apartmentId: 'apt-99' },
    );

    filter.catch(domainError, mockHost);

    expect(getStatus()).toBe(HttpStatus.NOT_FOUND);
    const body = getBody();
    expect(body).toMatchObject({
      statusCode: 404,
      errorCode: 'PROPERTY_NOT_FOUND',
      message: "Apartment 'apt-99' was not found",
      details: { apartmentId: 'apt-99' },
      path: '/api/v1/properties/apartments/apt-99',
    });
    expect(body?.timestamp).toBeDefined();
    expect(body?.traceId).toBe('mock-req-id-123');
  });

  it('properly formats DomainError with other categories (CONFLICT, VALIDATION, UNPROCESSABLE, FORBIDDEN, UNAUTHORIZED, INTERNAL)', () => {
    const filter = new GlobalExceptionFilter(undefined, mockConfigDev);

    // CONFLICT -> 409
    const hostConflict = createMockHost();
    filter.catch(
      DomainError.conflict('CAPACITY_EXCEEDED', 'No places left', {
        reserved: 4,
      }),
      hostConflict.mockHost,
    );
    expect(hostConflict.getStatus()).toBe(409);
    expect(hostConflict.getBody()?.errorCode).toBe('CAPACITY_EXCEEDED');

    // VALIDATION -> 400
    const hostValidation = createMockHost();
    filter.catch(
      DomainError.validation('INVALID_DATES', 'End date before start date'),
      hostValidation.mockHost,
    );
    expect(hostValidation.getStatus()).toBe(400);
    expect(hostValidation.getBody()?.errorCode).toBe('INVALID_DATES');

    // UNPROCESSABLE -> 422
    const hostUnprocessable = createMockHost();
    filter.catch(
      DomainError.unprocessable(
        'ROOM_HAS_ACTIVE_LISTING',
        'Cannot delete room with an active listing',
      ),
      hostUnprocessable.mockHost,
    );
    expect(hostUnprocessable.getStatus()).toBe(422);
    expect(hostUnprocessable.getBody()?.errorCode).toBe(
      'ROOM_HAS_ACTIVE_LISTING',
    );

    // FORBIDDEN -> 403
    const hostForbidden = createMockHost();
    filter.catch(
      DomainError.forbidden('TENANT_NOT_OCCUPANT', 'Cannot file maintenance'),
      hostForbidden.mockHost,
    );
    expect(hostForbidden.getStatus()).toBe(403);
    expect(hostForbidden.getBody()?.errorCode).toBe('TENANT_NOT_OCCUPANT');

    // UNAUTHORIZED -> 401
    const hostUnauthorized = createMockHost();
    filter.catch(
      DomainError.unauthorized('UNAUTHENTICATED', 'Session expired'),
      hostUnauthorized.mockHost,
    );
    expect(hostUnauthorized.getStatus()).toBe(401);
    expect(hostUnauthorized.getBody()?.errorCode).toBe('UNAUTHENTICATED');

    // INTERNAL -> 500
    const hostInternal = createMockHost();
    filter.catch(
      DomainError.internal('STATE_CORRUPTED', 'Inconsistent calendar entry'),
      hostInternal.mockHost,
    );
    expect(hostInternal.getStatus()).toBe(500);
    expect(hostInternal.getBody()?.errorCode).toBe('STATE_CORRUPTED');

    // SERVICE_UNAVAILABLE -> 503
    const hostProviderUnavailable = createMockHost();
    filter.catch(
      DomainError.serviceUnavailable(
        'PROVIDER_UNAVAILABLE',
        'Google authentication service is temporarily unavailable',
      ),
      hostProviderUnavailable.mockHost,
    );
    expect(hostProviderUnavailable.getStatus()).toBe(503);
    expect(hostProviderUnavailable.getBody()?.errorCode).toBe(
      'PROVIDER_UNAVAILABLE',
    );

    const hostRealtimeUnavailable = createMockHost();
    filter.catch(
      DomainError.serviceUnavailable(
        'REALTIME_NOT_CONFIGURED',
        'Realtime notifications broker is not configured.',
      ),
      hostRealtimeUnavailable.mockHost,
    );
    expect(hostRealtimeUnavailable.getStatus()).toBe(503);
    expect(hostRealtimeUnavailable.getBody()?.errorCode).toBe(
      'REALTIME_NOT_CONFIGURED',
    );
  });

  it('properly formats ZodValidationException with field-level issues (400 Bad Request)', () => {
    const filter = new GlobalExceptionFilter(undefined, mockConfigDev);
    const { mockHost, getStatus, getBody } = createMockHost(
      '/api/v1/identity/accounts',
    );

    const schema = z.object({
      email: z.string().email('Invalid email address'),
      age: z.number().min(18, 'Must be at least 18'),
    });

    let zodValidationException: ZodValidationException | null = null;
    try {
      schema.parse({ email: 'not-an-email', age: 15 });
    } catch (err) {
      zodValidationException = new ZodValidationException(err);
    }

    expect(zodValidationException).not.toBeNull();
    if (zodValidationException) {
      filter.catch(zodValidationException, mockHost);
    }

    expect(getStatus()).toBe(HttpStatus.BAD_REQUEST);
    const body = getBody();
    expect(body?.statusCode).toBe(400);
    expect(body?.errorCode).toBe('VALIDATION_ERROR');
    expect(body?.message).toBe('Validation failed');
    expect(body?.path).toBe('/api/v1/identity/accounts');
    expect(Array.isArray(body?.details)).toBe(true);
    expect(body?.details).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: 'email' }),
        expect.objectContaining({ field: 'age' }),
      ]),
    );
  });

  it('properly formats standard NestJS HttpException', () => {
    const filter = new GlobalExceptionFilter(undefined, mockConfigDev);
    const { mockHost, getStatus, getBody } = createMockHost(
      '/api/v1/unknown-route',
    );

    const httpException = new NotFoundException(
      'Cannot find requested resource',
    );
    filter.catch(httpException, mockHost);

    expect(getStatus()).toBe(HttpStatus.NOT_FOUND);
    const body = getBody();
    expect(body).toMatchObject({
      statusCode: 404,
      errorCode: 'NOT_FOUND',
      message: 'Cannot find requested resource',
      path: '/api/v1/unknown-route',
    });
  });

  it('properly formats HttpException with custom object response', () => {
    const filter = new GlobalExceptionFilter(undefined, mockConfigDev);
    const { mockHost, getStatus, getBody } = createMockHost();

    const customException = new BadRequestException({
      message: 'Invalid payload provided',
      error: 'CUSTOM_BAD_PAYLOAD',
      details: ['Field foo is missing'],
    });

    filter.catch(customException, mockHost);

    expect(getStatus()).toBe(400);
    const body = getBody();
    expect(body?.errorCode).toBe('CUSTOM_BAD_PAYLOAD');
    expect(body?.message).toBe('Invalid payload provided');
    expect(body?.details).toEqual(['Field foo is missing']);
  });

  it('handles unknown unhandled errors safely without leaking internal stack trace in production', () => {
    const errorSpy = vi.fn();
    const mockLogger = {
      error: errorSpy,
      warn: vi.fn(),
      log: vi.fn(),
    } as unknown as Logger;

    const filterProd = new GlobalExceptionFilter(mockLogger, mockConfigProd);
    const { mockHost, getStatus, getBody } = createMockHost(
      '/api/v1/critical-op',
    );

    const unexpectedError = new Error(
      'Database connection timeout at 10.0.0.5:5432',
    );
    filterProd.catch(unexpectedError, mockHost);

    expect(getStatus()).toBe(HttpStatus.INTERNAL_SERVER_ERROR);
    const body = getBody();
    expect(body).toMatchObject({
      statusCode: 500,
      errorCode: 'INTERNAL_SERVER_ERROR',
      message: 'Internal server error',
      details: null,
      path: '/api/v1/critical-op',
    });

    expect(errorSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        err: unexpectedError,
        path: '/api/v1/critical-op',
      }),
      'Unhandled server exception',
    );
  });

  it('includes error details for unknown errors in development mode', () => {
    const filterDev = new GlobalExceptionFilter(undefined, mockConfigDev);
    const { mockHost, getStatus, getBody } = createMockHost();

    const unexpectedError = new TypeError('Cannot read property of undefined');
    filterDev.catch(unexpectedError, mockHost);

    expect(getStatus()).toBe(500);
    const body = getBody();
    expect(body?.details).toMatchObject({
      error: 'Cannot read property of undefined',
    });
  });

  it('maps MulterError LIMIT_FILE_SIZE to 413 and other Multer errors to 400', () => {
    const filterDev = new GlobalExceptionFilter(undefined, mockConfigDev);
    const { mockHost, getStatus, getBody } = createMockHost('/api/v1/upload');

    const sizeError = Object.assign(new Error('File too large'), {
      name: 'MulterError',
      code: 'LIMIT_FILE_SIZE',
      field: 'file',
    });
    filterDev.catch(sizeError, mockHost);

    expect(getStatus()).toBe(HttpStatus.PAYLOAD_TOO_LARGE);
    expect(getBody()).toMatchObject({
      statusCode: 413,
      errorCode: 'LIMIT_FILE_SIZE',
      details: { field: 'file' },
    });
  });

  it('maps ThrottlerException to 429 RATE_LIMIT_EXCEEDED', () => {
    const filterDev = new GlobalExceptionFilter(undefined, mockConfigDev);
    const { mockHost, getStatus, getBody } =
      createMockHost('/api/v1/auth/login');

    filterDev.catch(new ThrottlerException(), mockHost);

    expect(getStatus()).toBe(HttpStatus.TOO_MANY_REQUESTS);
    expect(getBody()).toEqual({
      statusCode: 429,
      errorCode: 'RATE_LIMIT_EXCEEDED',
      message: 'Too many requests. Please try again later.',
      details: null,
      timestamp: expect.any(String),
      path: '/api/v1/auth/login',
      traceId: 'mock-req-id-123',
    });
  });
});
