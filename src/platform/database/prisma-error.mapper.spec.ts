import { describe, expect, it } from 'vitest';
import { parsePrismaError } from './prisma-error.mapper.js';

describe('parsePrismaError', () => {
  it('extracts UNIQUE kind and lowercased target from Prisma P2002 errors', () => {
    expect(
      parsePrismaError({
        code: 'P2002',
        meta: { target: ['Email'] },
      }),
    ).toEqual({
      kind: 'UNIQUE',
      target: 'email',
    });
  });

  it('extracts UNIQUE, FOREIGN_KEY, and CHECK kinds from @prisma/adapter-pg causes', () => {
    expect(
      parsePrismaError({
        meta: {
          driverAdapterError: {
            cause: {
              originalCode: '23505',
              constraint: 'UQ_Users_User_Name',
            },
          },
        },
      }),
    ).toEqual({
      kind: 'UNIQUE',
      target: 'uq_users_user_name',
    });

    expect(
      parsePrismaError({
        meta: {
          driverAdapterError: {
            cause: {
              originalCode: '23503',
              constraint: 'fk_sessions_users',
            },
          },
        },
      }),
    ).toEqual({
      kind: 'FOREIGN_KEY',
      target: 'fk_sessions_users',
    });

    expect(
      parsePrismaError({
        meta: {
          driverAdapterError: {
            cause: {
              originalCode: '23514',
              constraint: 'chk_users_username_len',
            },
          },
        },
      }),
    ).toEqual({
      kind: 'CHECK',
      target: 'chk_users_username_len',
    });

    expect(
      parsePrismaError({
        meta: {
          driverAdapterError: {
            cause: {
              originalCode: '23P01',
              constraint: 'trg_contracts_enforce_availability',
            },
          },
        },
      }),
    ).toEqual({
      kind: 'EXCLUSION',
      target: 'trg_contracts_enforce_availability',
    });
  });

  it('extracts NOT_FOUND kind from Prisma P2025 errors', () => {
    expect(
      parsePrismaError({
        code: 'P2025',
        message: 'Record to update not found.',
      }),
    ).toEqual({
      kind: 'NOT_FOUND',
      target: 'record to update not found.',
    });
  });

  it('returns null for non-object or non-constraint errors', () => {
    expect(parsePrismaError(null)).toBeNull();
    expect(parsePrismaError('boom')).toBeNull();
    expect(parsePrismaError(new Error('Connection refused'))).toBeNull();
  });
});
