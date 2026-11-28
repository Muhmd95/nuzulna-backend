import { DomainError } from '../../shared/errors/index.js';

export interface UniqueConstraintRule {
  readonly patterns: readonly string[];
  readonly code: string;
  readonly message: string;
  readonly field?: string | undefined;
}

export interface PersistenceErrorMapping {
  readonly code: string;
  readonly message: string;
}

export interface NotFoundErrorMapping extends PersistenceErrorMapping {
  readonly unauthorized?: boolean | undefined;
}

export interface PersistenceErrorPolicy {
  readonly uniqueConstraints?: readonly UniqueConstraintRule[] | undefined;
  readonly fallbackUnique?: PersistenceErrorMapping | undefined;
  readonly notFound?: NotFoundErrorMapping | undefined;
  readonly foreignKey?: PersistenceErrorMapping | undefined;
  readonly checkViolation?: PersistenceErrorMapping | undefined;
}

interface DriverAdapterCause {
  readonly code?: string;
  readonly constraint?: string;
  readonly detail?: string;
  readonly originalCode?: string;
  readonly originalMessage?: string;
}

interface PersistenceErrorShape {
  readonly code?: string;
  readonly message?: string;
  readonly meta?: {
    readonly target?: unknown;
    readonly code?: string;
    readonly driverAdapterError?: {
      readonly cause?: DriverAdapterCause;
    };
  };
}

/**
 * Maps Prisma and `@prisma/adapter-pg` PostgreSQL constraint/not-found errors
 * into framework-agnostic `DomainError` instances according to a slice policy.
 */
export function mapPrismaPersistenceError(
  error: unknown,
  policy: PersistenceErrorPolicy,
): never {
  if (error instanceof DomainError) {
    throw error;
  }

  const ctx = extractPersistenceContext(error);
  if (!ctx) {
    throw error;
  }

  if (ctx.prismaCode === 'P2002' || ctx.pgCode === '23505') {
    for (const rule of policy.uniqueConstraints ?? []) {
      if (rule.patterns.some((pattern) => ctx.contextText.includes(pattern))) {
        throw DomainError.conflict(
          rule.code,
          rule.message,
          rule.field !== undefined ? { field: rule.field } : undefined,
        );
      }
    }

    if (policy.fallbackUnique) {
      throw DomainError.conflict(
        policy.fallbackUnique.code,
        policy.fallbackUnique.message,
      );
    }
  }

  if (ctx.prismaCode === 'P2025' && policy.notFound) {
    if (policy.notFound.unauthorized) {
      throw DomainError.unauthorized(
        policy.notFound.code,
        policy.notFound.message,
      );
    }
    throw DomainError.notFound(policy.notFound.code, policy.notFound.message);
  }

  if (
    (ctx.prismaCode === 'P2003' || ctx.pgCode === '23503') &&
    policy.foreignKey
  ) {
    throw DomainError.notFound(
      policy.foreignKey.code,
      policy.foreignKey.message,
    );
  }

  if (ctx.pgCode === '23514' && policy.checkViolation) {
    throw DomainError.validation(
      policy.checkViolation.code,
      policy.checkViolation.message,
    );
  }

  throw error;
}

function extractPersistenceContext(error: unknown): {
  prismaCode: string | undefined;
  pgCode: string | undefined;
  contextText: string;
} | null {
  if (typeof error !== 'object' || error === null) {
    return null;
  }

  const err = error as PersistenceErrorShape;
  const driverCause = err.meta?.driverAdapterError?.cause;
  const pgCode =
    driverCause?.originalCode ?? driverCause?.code ?? err.meta?.code;
  const contextText = [
    stringifyUnknown(err.meta?.target),
    driverCause?.constraint ?? '',
    driverCause?.detail ?? '',
    driverCause?.originalMessage ?? '',
    err.message ?? '',
  ]
    .join(' ')
    .toLowerCase();

  return { prismaCode: err.code, pgCode, contextText };
}

function stringifyUnknown(value: unknown): string {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(String).join(',');
  return '';
}
