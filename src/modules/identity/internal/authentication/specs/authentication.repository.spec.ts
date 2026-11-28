import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../../../../../platform/database/prisma.service.js';
import { DomainError } from '../../../../../shared/errors/index.js';
import { AuthenticationRepository } from '../authentication.repository.js';

describe('AuthenticationRepository', () => {
  const baseInput = {
    userName: 'mohamed95',
    email: 'mohamed@example.com',
    passwordHash: '$argon2id$v=19$m=65536,t=3,p=4$salt$hash',
    verificationTokenId: '11111111-1111-4111-8111-111111111111',
    verificationCodeHash: 'a'.repeat(64),
    verificationExpiresAt: new Date('2026-11-28T10:00:00.000Z'),
  };

  it('creates user, credentials, and verification token via Prisma nested write', async () => {
    const createdRow = {
      user_id: 42n,
      user_name: 'mohamed95',
      email: 'mohamed@example.com',
      role_type: 'standard' as const,
      account_status: 'pending_verification' as const,
      created_at: new Date('2026-11-28T09:45:00.000Z'),
    };
    const createMock = vi.fn().mockResolvedValue(createdRow);
    const prisma = {
      users: { create: createMock },
    } as unknown as PrismaService;
    const repo = new AuthenticationRepository(prisma);

    const result = await repo.createRegisteredUser(baseInput);

    expect(result).toEqual(createdRow);
    expect(createMock).toHaveBeenCalledWith({
      data: {
        user_name: baseInput.userName,
        email: baseInput.email,
        role_type: 'standard',
        account_status: 'pending_verification',
        user_credentials: {
          create: {
            password_hash: baseInput.passwordHash,
          },
        },
        verification_tokens: {
          create: {
            token_id: baseInput.verificationTokenId,
            target_email: baseInput.email,
            purpose: 'account_email',
            code_hash: baseInput.verificationCodeHash,
            expires_at: baseInput.verificationExpiresAt,
          },
        },
      },
      select: {
        user_id: true,
        user_name: true,
        email: true,
        role_type: true,
        account_status: true,
        created_at: true,
      },
    });
  });

  it('maps duplicate email P2002 error to DomainError.conflict', async () => {
    const createMock = vi.fn().mockRejectedValue({
      code: 'P2002',
      meta: { target: ['email'] },
    });
    const prisma = {
      users: { create: createMock },
    } as unknown as PrismaService;
    const repo = new AuthenticationRepository(prisma);

    await expect(repo.createRegisteredUser(baseInput)).rejects.toMatchObject({
      name: 'DomainError',
      code: 'EMAIL_ALREADY_EXISTS',
      category: 'CONFLICT',
      metadata: { field: 'email' },
    });
  });

  it('maps duplicate username driver adapter error to DomainError.conflict', async () => {
    const createMock = vi.fn().mockRejectedValue({
      code: 'P2002',
      meta: {
        driverAdapterError: {
          cause: {
            originalCode: '23505',
            constraint: 'uq_users_user_name',
          },
        },
      },
    });
    const prisma = {
      users: { create: createMock },
    } as unknown as PrismaService;
    const repo = new AuthenticationRepository(prisma);

    await expect(repo.createRegisteredUser(baseInput)).rejects.toMatchObject({
      name: 'DomainError',
      code: 'USERNAME_ALREADY_EXISTS',
      category: 'CONFLICT',
      metadata: { field: 'user_name' },
    });
  });

  it('maps PostgreSQL 23514 check constraint error to DomainError.validation', async () => {
    const createMock = vi.fn().mockRejectedValue({
      meta: {
        driverAdapterError: {
          cause: {
            originalCode: '23514',
          },
        },
      },
    });
    const prisma = {
      users: { create: createMock },
    } as unknown as PrismaService;
    const repo = new AuthenticationRepository(prisma);

    await expect(repo.createRegisteredUser(baseInput)).rejects.toBeInstanceOf(
      DomainError,
    );
  });

  it('rethrows unexpected database errors', async () => {
    const dbError = new Error('Connection refused');
    const createMock = vi.fn().mockRejectedValue(dbError);
    const prisma = {
      users: { create: createMock },
    } as unknown as PrismaService;
    const repo = new AuthenticationRepository(prisma);

    await expect(repo.createRegisteredUser(baseInput)).rejects.toBe(dbError);
  });
});
