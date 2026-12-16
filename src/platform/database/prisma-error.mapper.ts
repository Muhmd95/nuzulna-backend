export type PrismaErrorKind =
  'UNIQUE' | 'FOREIGN_KEY' | 'CHECK' | 'NOT_FOUND' | 'EXCLUSION';

export interface ParsedPrismaError {
  readonly kind: PrismaErrorKind;
  readonly target: string;
}

interface RawPrismaError {
  readonly code?: string;
  readonly message?: string;
  readonly meta?: {
    readonly target?: unknown;
    readonly code?: string;
    readonly message?: string;
    readonly driverAdapterError?: {
      readonly cause?: {
        readonly code?: string;
        readonly originalCode?: string;
        readonly constraint?: string;
        readonly detail?: string;
        readonly originalMessage?: string;
      };
    };
  };
}

/** Extracts the raw message of a PostgreSQL `RAISE EXCEPTION` (`P0001`), or null otherwise. */
export function parsePgRaiseMessage(error: unknown): string | null {
  if (typeof error !== 'object' || error === null) {
    return null;
  }

  const err = error as RawPrismaError;
  const cause = err.meta?.driverAdapterError?.cause;
  const pgCode = cause?.originalCode ?? cause?.code ?? err.meta?.code;
  if (pgCode !== 'P0001') {
    return null;
  }

  const message = (
    cause?.originalMessage ??
    err.meta?.message ??
    err.message ??
    ''
  ).trim();
  return message.length > 0 ? message : null;
}

/** Extracts normalized constraint kind and target text from Prisma or `@prisma/adapter-pg` errors. */
export function parsePrismaError(error: unknown): ParsedPrismaError | null {
  if (typeof error !== 'object' || error === null) {
    return null;
  }

  const err = error as RawPrismaError;
  const cause = err.meta?.driverAdapterError?.cause;
  const pgCode = cause?.originalCode ?? cause?.code ?? err.meta?.code;

  let kind: PrismaErrorKind | null = null;
  if (err.code === 'P2002' || pgCode === '23505') {
    kind = 'UNIQUE';
  } else if (err.code === 'P2003' || pgCode === '23503') {
    kind = 'FOREIGN_KEY';
  } else if (pgCode === '23514') {
    kind = 'CHECK';
  } else if (pgCode === '23P01') {
    kind = 'EXCLUSION';
  } else if (err.code === 'P2025') {
    kind = 'NOT_FOUND';
  }

  if (!kind) {
    return null;
  }

  const metaTarget =
    typeof err.meta?.target === 'string'
      ? err.meta.target
      : Array.isArray(err.meta?.target)
        ? err.meta.target.map(String).join(',')
        : '';

  const target = [
    metaTarget,
    cause?.constraint ?? '',
    cause?.detail ?? '',
    cause?.originalMessage ?? '',
    err.message ?? '',
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  return { kind, target };
}
