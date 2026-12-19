export type DomainErrorCategory =
  | 'NOT_FOUND'
  | 'VALIDATION'
  | 'UNPROCESSABLE'
  | 'CONFLICT'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'INTERNAL'
  | 'SERVICE_UNAVAILABLE';
  | 'SERVICE_UNAVAILABLE'
  | 'INTERNAL';

export interface DomainErrorPayload {
  readonly code: string;
  readonly message: string;
  readonly category: DomainErrorCategory;
  readonly metadata?: Record<string, unknown> | undefined;
  readonly cause?: unknown;
}

/**
 * Framework-agnostic base domain error class.
 *
 * Designed to be thrown from application and domain services without coupling
 * business logic to HTTP or any specific web framework (no `@nestjs/*` imports).
 */
export class DomainError extends Error {
  readonly code: string;
  readonly category: DomainErrorCategory;
  readonly metadata?: Record<string, unknown> | undefined;

  constructor(payload: DomainErrorPayload) {
    super(
      payload.message,
      payload.cause !== undefined ? { cause: payload.cause } : undefined,
    );
    this.name = this.constructor.name;
    this.code = payload.code;
    this.category = payload.category;
    this.metadata = payload.metadata;

    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, this.constructor);
    }
  }

  static notFound(
    code: string,
    message: string,
    metadata?: Record<string, unknown>,
  ): DomainError {
    return new DomainError({ code, message, category: 'NOT_FOUND', metadata });
  }

  static validation(
    code: string,
    message: string,
    metadata?: Record<string, unknown>,
  ): DomainError {
    return new DomainError({ code, message, category: 'VALIDATION', metadata });
  }

  static unprocessable(
    code: string,
    message: string,
    metadata?: Record<string, unknown>,
  ): DomainError {
    return new DomainError({
      code,
      message,
      category: 'UNPROCESSABLE',
      metadata,
    });
  }

  static conflict(
    code: string,
    message: string,
    metadata?: Record<string, unknown>,
  ): DomainError {
    return new DomainError({ code, message, category: 'CONFLICT', metadata });
  }

  static unauthorized(
    code: string,
    message: string,
    metadata?: Record<string, unknown>,
  ): DomainError {
    return new DomainError({
      code,
      message,
      category: 'UNAUTHORIZED',
      metadata,
    });
  }

  static forbidden(
    code: string,
    message: string,
    metadata?: Record<string, unknown>,
  ): DomainError {
    return new DomainError({ code, message, category: 'FORBIDDEN', metadata });
  }

  static serviceUnavailable(
    code: string,
    message: string,
    metadata?: Record<string, unknown>,
  ): DomainError {
    return new DomainError({
      code,
      message,
      category: 'SERVICE_UNAVAILABLE',
      metadata,
    });
  }

  static internal(
    code: string,
    message: string,
    metadata?: Record<string, unknown>,
  ): DomainError {
    return new DomainError({ code, message, category: 'INTERNAL', metadata });
  }

  static serviceUnavailable(
    code: string,
    message: string,
    metadata?: Record<string, unknown>,
  ): DomainError {
    return new DomainError({
      code,
      message,
      category: 'SERVICE_UNAVAILABLE',
      metadata,
    });
  }
}
