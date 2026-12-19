import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../../../../../platform/database/prisma.service.js';
import { DomainError } from '../../../../../shared/errors/index.js';
import { AuthenticationRepository } from '../auth.repository.js';

describe('AuthenticationRepository', () => {
  const baseInput = {
    userName: 'mohamed95',
    nationalId: '29901011234567',
    birthDate: new Date('1999-01-01T00:00:00.000Z'),
    gender: 'female' as const,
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
        national_id: baseInput.nationalId,
        birth_date: baseInput.birthDate,
        gender: baseInput.gender,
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

  it('maps duplicate national_id driver adapter error to DomainError.conflict', async () => {
    const createMock = vi.fn().mockRejectedValue({
      code: 'P2002',
      meta: {
        driverAdapterError: {
          cause: {
            originalCode: '23505',
            constraint: 'uq_users_national_id',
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
      code: 'NATIONAL_ID_ALREADY_EXISTS',
      category: 'CONFLICT',
      metadata: { field: 'national_id' },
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

  it('rotates an active session in a single atomic query', async () => {
    const rotatedRow = {
      session_id: '11111111-1111-4111-8111-111111111111',
      user_id: '42',
      user_name: 'mohamed95',
      email: 'mohamed@example.com',
      role_type: 'standard' as const,
      account_status: 'active' as const,
      expires_at: new Date('2026-12-30T10:00:00.000Z'),
    };
    const queryRawMock = vi.fn().mockResolvedValue([rotatedRow]);
    const prisma = {
      $queryRaw: queryRawMock,
    } as unknown as PrismaService;
    const repo = new AuthenticationRepository(prisma);

    const result = await repo.rotateUserSession({
      currentRefreshTokenHash: 'a'.repeat(64),
      sessionId: rotatedRow.session_id,
      newRefreshTokenHash: 'b'.repeat(64),
      newExpiresAt: rotatedRow.expires_at,
      userAgent: 'vitest',
      ipAddress: '127.0.0.1',
    });

    expect(queryRawMock).toHaveBeenCalledTimes(1);
    expect(result).toEqual(rotatedRow);
  });

  it('throws DomainError.unauthorized when rotateUserSession matches no active session', async () => {
    const queryRawMock = vi.fn().mockResolvedValue([]);
    const prisma = {
      $queryRaw: queryRawMock,
    } as unknown as PrismaService;
    const repo = new AuthenticationRepository(prisma);

    await expect(
      repo.rotateUserSession({
        currentRefreshTokenHash: 'a'.repeat(64),
        newRefreshTokenHash: 'b'.repeat(64),
        newExpiresAt: new Date('2026-12-30T10:00:00.000Z'),
      }),
    ).rejects.toMatchObject({
      code: 'INVALID_OR_EXPIRED_SESSION',
      category: 'UNAUTHORIZED',
    });
  });

  it('revokes an active session in a single atomic query and rejects missing/expired sessions', async () => {
    const revokedRow = {
      session_id: '11111111-1111-4111-8111-111111111111',
      user_id: '42',
    };
    const queryRawMock = vi
      .fn()
      .mockResolvedValueOnce([revokedRow])
      .mockResolvedValueOnce([]);
    const prisma = {
      $queryRaw: queryRawMock,
    } as unknown as PrismaService;
    const repo = new AuthenticationRepository(prisma);

    await expect(
      repo.revokeUserSession({
        refreshTokenHash: 'a'.repeat(64),
        sessionId: revokedRow.session_id,
      }),
    ).resolves.toEqual(revokedRow);

    await expect(
      repo.revokeUserSession({
        refreshTokenHash: 'a'.repeat(64),
        sessionId: revokedRow.session_id,
      }),
    ).rejects.toMatchObject({
      code: 'INVALID_OR_EXPIRED_SESSION',
      category: 'UNAUTHORIZED',
    });
  });

  it('lists active non-revoked sessions for a user with explicit select projection', async () => {
    const activeRows = [
      {
        session_id: '11111111-1111-4111-8111-111111111111',
        user_agent: 'Mozilla/5.0',
        ip_address: '127.0.0.1',
        expires_at: new Date('2026-12-30T10:00:00.000Z'),
        created_at: new Date('2026-12-01T10:00:00.000Z'),
      },
    ];
    const findManyMock = vi.fn().mockResolvedValue(activeRows);
    const prisma = {
      user_sessions: { findMany: findManyMock },
    } as unknown as PrismaService;
    const repo = new AuthenticationRepository(prisma);

    const result = await repo.findActiveUserSessions(42n);

    expect(result).toEqual(activeRows);
    expect(findManyMock).toHaveBeenCalledWith({
      where: {
        user_id: 42n,
        revoked_at: null,
        expires_at: { gt: expect.any(Date) },
      },
      orderBy: { created_at: 'desc' },
      select: {
        session_id: true,
        user_agent: true,
        ip_address: true,
        expires_at: true,
        created_at: true,
      },
    });
  });

  it('revokes a single owned active session by ID or throws SESSION_NOT_FOUND', async () => {
    const updateManyMock = vi
      .fn()
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 0 });
    const prisma = {
      user_sessions: { updateMany: updateManyMock },
    } as unknown as PrismaService;
    const repo = new AuthenticationRepository(prisma);

    await expect(
      repo.revokeUserSessionById({
        userId: 42n,
        sessionId: '11111111-1111-4111-8111-111111111111',
      }),
    ).resolves.toBeUndefined();

    await expect(
      repo.revokeUserSessionById({
        userId: 42n,
        sessionId: '22222222-2222-4222-8222-222222222222',
      }),
    ).rejects.toMatchObject({
      code: 'SESSION_NOT_FOUND',
      category: 'NOT_FOUND',
    });
  });

  it('revokes all active sessions for a user and returns updated count', async () => {
    const updateManyMock = vi.fn().mockResolvedValue({ count: 3 });
    const prisma = {
      user_sessions: { updateMany: updateManyMock },
    } as unknown as PrismaService;
    const repo = new AuthenticationRepository(prisma);

    await expect(repo.revokeAllUserSessions(42n)).resolves.toBe(3);
    expect(updateManyMock).toHaveBeenCalledWith({
      where: {
        user_id: 42n,
        revoked_at: null,
        expires_at: { gt: expect.any(Date) },
      },
      data: {
        revoked_at: expect.any(Date),
      },
    });
  });

  it('creates user session in a single insert relying on DB trigger for credential sync', async () => {
    const expiresAt = new Date('2026-12-31T10:00:00.000Z');
    const createdAt = new Date('2026-12-16T23:00:00.000Z');
    const createdSession = {
      session_id: '11111111-1111-4111-8111-111111111111',
      user_id: 42n,
      expires_at: expiresAt,
      created_at: createdAt,
    };
    const createMock = vi.fn().mockResolvedValue(createdSession);
    const prisma = {
      user_sessions: { create: createMock },
    } as unknown as PrismaService;
    const repo = new AuthenticationRepository(prisma);

    const result = await repo.createUserSession({
      sessionId: createdSession.session_id,
      userId: 42n,
      refreshTokenHash: 'a'.repeat(64),
      expiresAt,
      userAgent: 'vitest',
      ipAddress: '127.0.0.1',
    });

    expect(result).toEqual(createdSession);
    expect(createMock).toHaveBeenCalledWith({
      data: {
        session_id: createdSession.session_id,
        user_id: 42n,
        refresh_token_hash: 'a'.repeat(64),
        expires_at: expiresAt,
        user_agent: 'vitest',
        ip_address: '127.0.0.1',
      },
      select: {
        session_id: true,
        user_id: true,
        expires_at: true,
        created_at: true,
      },
    });
  });

  it('finds password credentials by userId with explicit select', async () => {
    const findUnique = vi.fn().mockResolvedValue({
      user_id: 7n,
      account_status: 'active',
      user_credentials: { password_hash: 'hash-1' },
    });
    const prisma = {
      users: { findUnique },
    } as unknown as PrismaService;

    const repo = new AuthenticationRepository(prisma);
    const result = await repo.findPasswordCredentialsByUserId(7n);

    expect(result).toEqual({
      user_id: 7n,
      account_status: 'active',
      user_credentials: { password_hash: 'hash-1' },
    });
    expect(findUnique).toHaveBeenCalledWith({
      where: { user_id: 7n },
      select: {
        user_id: true,
        account_status: true,
        user_credentials: {
          select: {
            password_hash: true,
          },
        },
      },
    });
  });

  it('updates user_credentials password hash with optimistic lock and resets lockout counters', async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 1 });
    const prisma = {
      user_credentials: { updateMany },
    } as unknown as PrismaService;

    const changedAt = new Date('2026-12-17T18:10:00.000Z');
    const repo = new AuthenticationRepository(prisma);
    await repo.updateUserPasswordHash({
      userId: 7n,
      expectedPasswordHash: 'old-argon2-hash',
      newPasswordHash: 'new-argon2-hash',
      changedAt,
    });

    expect(updateMany).toHaveBeenCalledWith({
      where: {
        user_id: 7n,
        password_hash: 'old-argon2-hash',
        users: {
          account_status: {
            in: ['active', 'incomplete_profile'],
          },
        },
      },
      data: {
        password_hash: 'new-argon2-hash',
        password_changed_at: changedAt,
        failed_attempts: 0,
        last_failed_at: null,
        locked_until: null,
        updated_at: changedAt,
      },
    });
  });

  it('throws PASSWORD_CHANGE_CONFLICT when conditional updateMany matches zero rows', async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 0 });
    const prisma = {
      user_credentials: { updateMany },
    } as unknown as PrismaService;

    const repo = new AuthenticationRepository(prisma);

    try {
      await repo.updateUserPasswordHash({
        userId: 7n,
        expectedPasswordHash: 'old-argon2-hash',
        newPasswordHash: 'new-argon2-hash',
        changedAt: new Date('2026-12-17T18:10:00.000Z'),
      });
      expect.unreachable('Expected DomainError to be thrown');
    } catch (error) {
      expect(error).toBeInstanceOf(DomainError);
      expect((error as DomainError).code).toBe('PASSWORD_CHANGE_CONFLICT');
      expect((error as DomainError).category).toBe('CONFLICT');
    }
  });

  it('T7: issues password reset token for an active OAuth-only user and returns null for suspended user', async () => {
    const findUnique = vi.fn();
    const verificationTokenUpdateMany = vi.fn().mockResolvedValue({ count: 0 });
    const verificationTokenCreate = vi.fn().mockResolvedValue({});
    const tx = {
      users: { findUnique },
      verification_tokens: {
        updateMany: verificationTokenUpdateMany,
        create: verificationTokenCreate,
      },
    };
    const prisma = {
      $transaction: vi.fn((fn: (inner: typeof tx) => Promise<unknown>) =>
        fn(tx),
      ),
    } as unknown as PrismaService;
    const repo = new AuthenticationRepository(prisma);

    findUnique.mockResolvedValueOnce({
      user_id: 55n,
      user_name: 'oauth_only',
      email: 'oauth@gmail.com',
      account_status: 'active',
    });

    await expect(
      repo.issuePasswordResetToken({
        email: 'oauth@gmail.com',
        tokenHash: 'hash-123',
        expiresAt: new Date('2026-12-19T23:30:00.000Z'),
      }),
    ).resolves.toEqual({
      user_id: 55n,
      user_name: 'oauth_only',
      email: 'oauth@gmail.com',
    });
    expect(verificationTokenCreate).toHaveBeenCalledTimes(1);

    findUnique.mockResolvedValueOnce({
      user_id: 56n,
      user_name: 'suspended_user',
      email: 'suspended@gmail.com',
      account_status: 'suspended',
    });

    await expect(
      repo.issuePasswordResetToken({
        email: 'suspended@gmail.com',
        tokenHash: 'hash-456',
        expiresAt: new Date('2026-12-19T23:30:00.000Z'),
      }),
    ).resolves.toBeNull();
  });

  it('T7: upserts user_credentials and revokes active sessions on resetPasswordWithToken, and rejects suspended users', async () => {
    const tokenFindFirst = vi.fn().mockResolvedValue({
      token_id: '11111111-1111-4111-8111-111111111111',
      user_id: 55n,
      expires_at: new Date(Date.now() + 60_000),
      consumed_at: null,
    });
    const tokenUpdateMany = vi.fn().mockResolvedValue({ count: 1 });
    const userFindUnique = vi.fn();
    const credentialsUpsert = vi.fn().mockResolvedValue({});
    const sessionsUpdateMany = vi.fn().mockResolvedValue({ count: 2 });
    const tx = {
      verification_tokens: {
        findFirst: tokenFindFirst,
        updateMany: tokenUpdateMany,
      },
      users: { findUnique: userFindUnique },
      user_credentials: { upsert: credentialsUpsert },
      user_sessions: { updateMany: sessionsUpdateMany },
    };
    const prisma = {
      $transaction: vi.fn((fn: (inner: typeof tx) => Promise<unknown>) =>
        fn(tx),
      ),
    } as unknown as PrismaService;
    const repo = new AuthenticationRepository(prisma);

    userFindUnique.mockResolvedValueOnce({ account_status: 'active' });
    await expect(
      repo.resetPasswordWithToken({
        tokenHash: 'valid-reset-hash',
        newPasswordHash: 'new-argon2-hash',
      }),
    ).resolves.toEqual({ user_id: 55n });

    expect(credentialsUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { user_id: 55n },
        create: expect.objectContaining({
          user_id: 55n,
          password_hash: 'new-argon2-hash',
        }),
        update: expect.objectContaining({
          password_hash: 'new-argon2-hash',
          failed_attempts: 0,
          locked_until: null,
        }),
      }),
    );
    expect(sessionsUpdateMany).toHaveBeenCalledWith({
      where: { user_id: 55n, revoked_at: null },
      data: { revoked_at: expect.any(Date) },
    });

    userFindUnique.mockResolvedValueOnce({ account_status: 'suspended' });
    await expect(
      repo.resetPasswordWithToken({
        tokenHash: 'valid-reset-hash',
        newPasswordHash: 'new-argon2-hash',
      }),
    ).rejects.toMatchObject({
      code: 'PASSWORD_RESET_UNAVAILABLE',
      category: 'FORBIDDEN',
    });
  });
});
