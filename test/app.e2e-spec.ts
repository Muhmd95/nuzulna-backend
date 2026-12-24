import { Controller, Get, type INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { Throttle } from '../src/platform/rate-limit/rate-limit.decorators.js';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { vi } from 'vitest';
import { AppModule } from './../src/app.module.js';
import { ManagementRepository } from '../src/modules/admin/internal/management/management.repository.js';
import { DashboardRepository } from '../src/modules/admin/internal/dashboard/dashboard.repository.js';
import { AuthenticationRepository } from '../src/modules/identity/internal/auth/auth.repository.js';
import { hashPassword } from '../src/modules/identity/internal/auth/domain/auth-crypto.js';
import { UsersRepository } from '../src/modules/identity/internal/users/users.repository.js';
import { AssignmentsRepository } from '../src/modules/operations/internal/assignments/assignments.repository.js';
import { SchedulesRepository } from '../src/modules/operations/internal/schedules/schedules.repository.js';
import { InventoryRepository } from '../src/modules/properties/internal/inventory/inventory.repository.js';
import { ContractsRepository } from '../src/modules/rentals/internal/contracts/contracts.repository.js';
import { PeopleReviewsRepository } from '../src/modules/reviews/internal/people-reviews/people-reviews.repository.js';
import { PropertyReviewsRepository } from '../src/modules/reviews/internal/property-reviews/property-reviews.repository.js';
import {
  CurrentUser,
  Public,
} from '../src/modules/identity/public/auth.decorators.js';
import type { AuthenticatedUser } from '../src/modules/identity/public/auth.types.js';
import { Prisma } from '../src/generated/prisma/client.js';
import { CloudinaryService } from '../src/platform/cloudinary/cloudinary.service.js';
import { configureHttp } from '../src/platform/http/configure-http.js';
import { PrismaService } from '../src/platform/database/prisma.service.js';
import { DomainError } from '../src/shared/errors/index.js';

@Controller('test-auth-guard')
class TestAuthGuardController {
  @Get('protected')
  getProtected(@CurrentUser() user: AuthenticatedUser) {
    return user;
  }

  @Public()
  @Get('open')
  getOpen() {
    return { open: true };
  }
}

@Throttle({
  short: { ttl: 10_000, limit: 2 },
  default: { ttl: 60_000, limit: 2 },
})
@Controller('test-rate-limit')
class TestRateLimitController {
  @Public()
  @Get('open')
  getOpen() {
    return { ok: true };
  }

  @Get('protected')
  getProtected(@CurrentUser() user: AuthenticatedUser) {
    return { userId: user.userId };
  }
}

describe('AppController (e2e)', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    configureHttp(app);
    await app.init();
  });

  it('GET /api/v1/health boots all modules and reports liveness', () => {
    return request(app.getHttpServer())
      .get('/api/v1/health')
      .expect(200)
      .expect({ name: 'nuzulna-backend', status: 'ok' });
  });

  it('propagates x-request-id header across request lifecycle', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/health')
      .set('x-request-id', 'test-req-12345')
      .expect(200);

    expect(res.headers['x-request-id']).toBe('test-req-12345');
  });

  it('generates a uuid x-request-id header when none is provided', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/health')
      .expect(200);

    expect(res.headers['x-request-id']).toBeDefined();
    expect(res.headers['x-request-id']).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );
  });

  it('does not expose unimplemented rental operations', () => {
    return request(app.getHttpServer())
      .post('/api/v1/rentals/contracts')
      .send({})
      .expect(404);
  });

  it('validates POST /api/v1/auth/register via ZodValidationPipe and GlobalExceptionFilter', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        user_name: 'ab',
        email: 'not-an-email',
        password: '123',
      })
      .expect(400);

    expect(res.headers['x-request-id']).toBeDefined();
    expect(res.body).toMatchObject({
      statusCode: 400,
      errorCode: 'VALIDATION_ERROR',
      message: 'Validation failed',
      path: '/api/v1/auth/register',
    });
    expect(res.body.details).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: 'user_name' }),
        expect.objectContaining({ field: 'email' }),
        expect.objectContaining({ field: 'national_id' }),
        expect.objectContaining({ field: 'password' }),
      ]),
    );
  });

  it('rejects POST /api/v1/auth/refresh and /logout without session credentials via GlobalExceptionFilter', async () => {
    const refreshRes = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .expect(401);

    expect(refreshRes.headers['x-request-id']).toBeDefined();
    expect(refreshRes.body).toMatchObject({
      statusCode: 401,
      errorCode: 'INVALID_OR_EXPIRED_SESSION',
      path: '/api/v1/auth/refresh',
    });

    const logoutRes = await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .expect(401);

    expect(logoutRes.headers['x-request-id']).toBeDefined();
    expect(logoutRes.body).toMatchObject({
      statusCode: 401,
      errorCode: 'INVALID_OR_EXPIRED_SESSION',
      path: '/api/v1/auth/logout',
    });
  });

  it('allows credentialed CORS requests from configured frontend origin', async () => {
    const res = await request(app.getHttpServer())
      .options('/api/v1/auth/login')
      .set('Origin', 'http://localhost:5173')
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'Content-Type,Authorization')
      .expect(204);

    expect(res.headers['access-control-allow-origin']).toBe(
      'http://localhost:5173',
    );
    expect(res.headers['access-control-allow-credentials']).toBe('true');
  });

  it('clears stale cookies on POST /api/v1/auth/logout even when returning 401', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('Cookie', 'session_id=not-a-uuid; refresh_token=stale-token')
      .expect(401);

    expect(res.body).toMatchObject({
      statusCode: 401,
      errorCode: 'INVALID_OR_EXPIRED_SESSION',
    });
    const setCookie = res.headers['set-cookie'];
    expect(Array.isArray(setCookie)).toBe(true);
    if (Array.isArray(setCookie)) {
      const joined = setCookie.join(';');
      expect(joined).toContain('session_id=;');
      expect(joined).toContain('refresh_token=;');
      expect(joined).toContain('Path=/api/v1/auth');
    }
  });

  afterEach(async () => {
    await app.close();
  });
});

describe('JwtAuthGuard (e2e)', () => {
  let app: INestApplication<App>;
  let jwtService: JwtService;

  beforeEach(async () => {
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [TestAuthGuardController],
    }).compile();

    app = moduleFixture.createNestApplication();
    configureHttp(app);
    await app.init();
    jwtService = app.get(JwtService);
  });

  afterEach(async () => {
    await app.close();
  });

  it('rejects protected routes without Authorization header with 401 MISSING_ACCESS_TOKEN', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/test-auth-guard/protected')
      .expect(401);

    expect(res.headers['x-request-id']).toBeDefined();
    expect(res.body).toMatchObject({
      statusCode: 401,
      errorCode: 'MISSING_ACCESS_TOKEN',
      path: '/api/v1/test-auth-guard/protected',
    });
  });

  it('rejects malformed or invalid Bearer tokens with 401', async () => {
    const malformedRes = await request(app.getHttpServer())
      .get('/api/v1/test-auth-guard/protected')
      .set('Authorization', 'Basic abc')
      .expect(401);

    expect(malformedRes.body).toMatchObject({
      statusCode: 401,
      errorCode: 'INVALID_ACCESS_TOKEN',
    });

    const invalidRes = await request(app.getHttpServer())
      .get('/api/v1/test-auth-guard/protected')
      .set('Authorization', 'Bearer not.a.valid.jwt')
      .expect(401);

    expect(invalidRes.body).toMatchObject({
      statusCode: 401,
      errorCode: 'INVALID_OR_EXPIRED_ACCESS_TOKEN',
    });
  });

  it('allows protected routes with a valid JWT and injects @CurrentUser()', async () => {
    const sessionId = '11111111-1111-4111-8111-111111111111';
    const token = await jwtService.signAsync({
      sub: '42',
      user_id: '42',
      session_id: sessionId,
      roles: ['landlord'],
    });

    const res = await request(app.getHttpServer())
      .get('/api/v1/test-auth-guard/protected')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(res.body).toEqual({
      userId: '42',
      sessionId,
      roleType: 'landlord',
      roles: ['landlord'],
    });
  });

  it('allows @Public() routes without an Authorization header', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/test-auth-guard/open')
      .expect(200)
      .expect({ open: true });
  });
});

describe('Rate Limiting (e2e)', () => {
  let app: INestApplication<App>;
  let jwtService: JwtService;
  let prevRateLimitEnabled: string | undefined;

  beforeEach(async () => {
    prevRateLimitEnabled = process.env.RATE_LIMIT_ENABLED;
    process.env.RATE_LIMIT_ENABLED = 'true';

    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [TestRateLimitController],
    }).compile();

    app = moduleFixture.createNestApplication();
    configureHttp(app);
    await app.init();
    jwtService = app.get(JwtService);
  });

  afterEach(async () => {
    await app.close();

    if (prevRateLimitEnabled === undefined) {
      delete process.env.RATE_LIMIT_ENABLED;
    } else {
      process.env.RATE_LIMIT_ENABLED = prevRateLimitEnabled;
    }
  });

  it('enforces IP rate limit on @Public() routes and returns 429 RATE_LIMIT_EXCEEDED with Retry-After', async () => {
    const firstRes = await request(app.getHttpServer())
      .get('/api/v1/test-rate-limit/open')
      .expect(200);
    expect(firstRes.headers['x-ratelimit-limit']).toBe('2');
    await request(app.getHttpServer())
      .get('/api/v1/test-rate-limit/open')
      .expect(200);

    const blockedRes = await request(app.getHttpServer())
      .get('/api/v1/test-rate-limit/open')
      .expect(429);

    expect(
      blockedRes.headers['retry-after-short'] ??
        blockedRes.headers['retry-after'],
    ).toBeDefined();
    expect(blockedRes.body).toMatchObject({
      statusCode: 429,
      errorCode: 'RATE_LIMIT_EXCEEDED',
      message: 'Too many requests. Please try again later.',
      details: null,
      path: '/api/v1/test-rate-limit/open',
    });
  });

  it('tracks authenticated requests per userId after JwtAuthGuard', async () => {
    const tokenUser100 = await jwtService.signAsync({
      sub: '100',
      user_id: '100',
      session_id: '11111111-1111-4111-8111-111111111111',
      roles: ['standard'],
    });
    const tokenUser200 = await jwtService.signAsync({
      sub: '200',
      user_id: '200',
      session_id: '22222222-2222-4222-8222-222222222222',
      roles: ['standard'],
    });

    await request(app.getHttpServer())
      .get('/api/v1/test-rate-limit/protected')
      .set('Authorization', `Bearer ${tokenUser100}`)
      .expect(200);
    await request(app.getHttpServer())
      .get('/api/v1/test-rate-limit/protected')
      .set('Authorization', `Bearer ${tokenUser100}`)
      .expect(200);

    const blockedUser100 = await request(app.getHttpServer())
      .get('/api/v1/test-rate-limit/protected')
      .set('Authorization', `Bearer ${tokenUser100}`)
      .expect(429);
    expect(blockedUser100.body).toMatchObject({
      statusCode: 429,
      errorCode: 'RATE_LIMIT_EXCEEDED',
    });

    await request(app.getHttpServer())
      .get('/api/v1/test-rate-limit/protected')
      .set('Authorization', `Bearer ${tokenUser200}`)
      .expect(200)
      .expect({ userId: '200' });
  });

  it('skips rate limiting on GET /api/v1/health', async () => {
    for (let i = 0; i < 5; i += 1) {
      await request(app.getHttpServer())
        .get('/api/v1/health')
        .expect(200)
        .expect({ name: 'nuzulna-backend', status: 'ok' });
    }
  });
});

describe('Me Sessions (e2e)', () => {
  let app: INestApplication<App>;
  let jwtService: JwtService;
  const findActiveUserSessionsMock = vi.fn();
  const revokeUserSessionByIdMock = vi.fn();
  const revokeAllUserSessionsMock = vi.fn();

  beforeEach(async () => {
    findActiveUserSessionsMock.mockReset();
    revokeUserSessionByIdMock.mockReset();
    revokeAllUserSessionsMock.mockReset();

    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(AuthenticationRepository)
      .useValue({
        findActiveUserSessions: findActiveUserSessionsMock,
        revokeUserSessionById: revokeUserSessionByIdMock,
        revokeAllUserSessions: revokeAllUserSessionsMock,
      })
      .compile();

    app = moduleFixture.createNestApplication();
    configureHttp(app);
    await app.init();
    jwtService = app.get(JwtService);
  });

  afterEach(async () => {
    await app.close();
  });

  it('rejects /api/v1/me/sessions routes without a valid Bearer token', async () => {
    await request(app.getHttpServer()).get('/api/v1/me/sessions').expect(401);
    await request(app.getHttpServer())
      .delete('/api/v1/me/sessions/11111111-1111-4111-8111-111111111111')
      .expect(401);
    await request(app.getHttpServer())
      .delete('/api/v1/me/sessions')
      .expect(401);
  });

  it('lists active sessions and flags is_current from the JWT session_id', async () => {
    const currentSessionId = '11111111-1111-4111-8111-111111111111';
    const otherSessionId = '22222222-2222-4222-8222-222222222222';
    findActiveUserSessionsMock.mockResolvedValue([
      {
        session_id: currentSessionId,
        user_agent: 'Mozilla/5.0',
        ip_address: '127.0.0.1',
        expires_at: new Date('2026-12-30T10:00:00.000Z'),
        created_at: new Date('2026-12-01T10:00:00.000Z'),
      },
      {
        session_id: otherSessionId,
        user_agent: null,
        ip_address: null,
        expires_at: new Date('2026-12-29T10:00:00.000Z'),
        created_at: new Date('2026-11-30T10:00:00.000Z'),
      },
    ]);

    const token = await jwtService.signAsync({
      sub: '42',
      user_id: '42',
      session_id: currentSessionId,
      roles: ['standard'],
    });

    const res = await request(app.getHttpServer())
      .get('/api/v1/me/sessions')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(findActiveUserSessionsMock).toHaveBeenCalledWith(42n);
    expect(res.body).toEqual({
      sessions: [
        {
          session_id: currentSessionId,
          user_agent: 'Mozilla/5.0',
          ip_address: '127.0.0.1',
          is_current: true,
          expires_at: '2026-12-30T10:00:00.000Z',
          created_at: '2026-12-01T10:00:00.000Z',
        },
        {
          session_id: otherSessionId,
          user_agent: null,
          ip_address: null,
          is_current: false,
          expires_at: '2026-12-29T10:00:00.000Z',
          created_at: '2026-11-30T10:00:00.000Z',
        },
      ],
    });
  });

  it('validates sessionId UUID, maps 404 SESSION_NOT_FOUND, and revokes specific/all sessions', async () => {
    const currentSessionId = '11111111-1111-4111-8111-111111111111';
    const otherSessionId = '22222222-2222-4222-8222-222222222222';
    const token = await jwtService.signAsync({
      sub: '42',
      user_id: '42',
      session_id: currentSessionId,
      roles: ['standard'],
    });

    const invalidParamRes = await request(app.getHttpServer())
      .delete('/api/v1/me/sessions/not-a-uuid')
      .set('Authorization', `Bearer ${token}`)
      .expect(400);
    expect(invalidParamRes.body).toMatchObject({
      statusCode: 400,
      errorCode: 'VALIDATION_ERROR',
    });

    revokeUserSessionByIdMock.mockRejectedValueOnce(
      DomainError.notFound('SESSION_NOT_FOUND', 'Active session not found.'),
    );
    const notFoundRes = await request(app.getHttpServer())
      .delete(`/api/v1/me/sessions/${otherSessionId}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(404);
    expect(notFoundRes.body).toMatchObject({
      statusCode: 404,
      errorCode: 'SESSION_NOT_FOUND',
    });

    revokeUserSessionByIdMock.mockResolvedValueOnce(undefined);
    const revokeOtherRes = await request(app.getHttpServer())
      .delete(`/api/v1/me/sessions/${otherSessionId}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(204);
    expect(revokeOtherRes.headers['set-cookie']).toBeUndefined();

    revokeUserSessionByIdMock.mockResolvedValueOnce(undefined);
    const revokeCurrentRes = await request(app.getHttpServer())
      .delete(`/api/v1/me/sessions/${currentSessionId}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(204);
    const revokeCurrentCookies = revokeCurrentRes.headers['set-cookie'];
    expect(
      Array.isArray(revokeCurrentCookies)
        ? revokeCurrentCookies.join(';')
        : (revokeCurrentCookies ?? ''),
    ).toContain('session_id=;');

    revokeAllUserSessionsMock.mockResolvedValueOnce(2);
    const revokeAllRes = await request(app.getHttpServer())
      .delete('/api/v1/me/sessions')
      .set('Authorization', `Bearer ${token}`)
      .expect(204);
    expect(revokeAllUserSessionsMock).toHaveBeenCalledWith(42n);
    const revokeAllCookies = revokeAllRes.headers['set-cookie'];
    expect(
      Array.isArray(revokeAllCookies)
        ? revokeAllCookies.join(';')
        : (revokeAllCookies ?? ''),
    ).toContain('refresh_token=;');
  });
});

describe('Change Password (e2e)', () => {
  let app: INestApplication<App>;
  let jwtService: JwtService;
  const findPasswordCredentialsByUserIdMock = vi.fn();
  const updateUserPasswordHashMock = vi.fn();

  beforeEach(async () => {
    findPasswordCredentialsByUserIdMock.mockReset();
    updateUserPasswordHashMock.mockReset();

    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(AuthenticationRepository)
      .useValue({
        findPasswordCredentialsByUserId: findPasswordCredentialsByUserIdMock,
        updateUserPasswordHash: updateUserPasswordHashMock,
      })
      .compile();

    app = moduleFixture.createNestApplication();
    configureHttp(app);
    await app.init();
    jwtService = app.get(JwtService);
  });

  afterEach(async () => {
    await app.close();
  });

  it('rejects unauthenticated POST /api/v1/auth/change-password with 401 MISSING_ACCESS_TOKEN', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/change-password')
      .send({
        current_password: 'OldPassword123!',
        new_password: 'NewPassword456!',
      })
      .expect(401);

    expect(res.body).toMatchObject({
      statusCode: 401,
      errorCode: 'MISSING_ACCESS_TOKEN',
    });
  });

  it('rejects invalid payloads (weak or identical new_password) with 400 VALIDATION_ERROR', async () => {
    const token = await jwtService.signAsync({
      sub: '42',
      user_id: '42',
      session_id: '11111111-1111-4111-8111-111111111111',
      roles: ['standard'],
    });

    const identicalRes = await request(app.getHttpServer())
      .post('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${token}`)
      .send({
        current_password: 'SamePassword123!',
        new_password: 'SamePassword123!',
      })
      .expect(400);

    expect(identicalRes.body).toMatchObject({
      statusCode: 400,
      errorCode: 'VALIDATION_ERROR',
    });

    const weakRes = await request(app.getHttpServer())
      .post('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${token}`)
      .send({
        current_password: 'OldPassword123!',
        new_password: 'short',
      })
      .expect(400);

    expect(weakRes.body).toMatchObject({
      statusCode: 400,
      errorCode: 'VALIDATION_ERROR',
    });
  });

  it('rejects wrong current_password with 401 INVALID_CURRENT_PASSWORD', async () => {
    const currentHash = await hashPassword('OldPassword123!');
    findPasswordCredentialsByUserIdMock.mockResolvedValueOnce({
      user_id: 42n,
      account_status: 'active',
      user_credentials: { password_hash: currentHash },
    });

    const token = await jwtService.signAsync({
      sub: '42',
      user_id: '42',
      session_id: '11111111-1111-4111-8111-111111111111',
      roles: ['standard'],
    });

    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${token}`)
      .send({
        current_password: 'WrongPassword123!',
        new_password: 'NewPassword456!',
      })
      .expect(401);

    expect(res.body).toMatchObject({
      statusCode: 401,
      errorCode: 'INVALID_CURRENT_PASSWORD',
    });
    expect(updateUserPasswordHashMock).not.toHaveBeenCalled();
  });

  it('changes password, clears session cookies, and passes expectedPasswordHash', async () => {
    const currentHash = await hashPassword('OldPassword123!');
    findPasswordCredentialsByUserIdMock.mockResolvedValueOnce({
      user_id: 42n,
      account_status: 'active',
      user_credentials: { password_hash: currentHash },
    });
    updateUserPasswordHashMock.mockResolvedValueOnce(undefined);

    const token = await jwtService.signAsync({
      sub: '42',
      user_id: '42',
      session_id: '11111111-1111-4111-8111-111111111111',
      roles: ['standard'],
    });

    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${token}`)
      .send({
        current_password: 'OldPassword123!',
        new_password: 'NewPassword456!',
      })
      .expect(204);

    expect(updateUserPasswordHashMock).toHaveBeenCalledTimes(1);
    const updateArg = updateUserPasswordHashMock.mock.calls[0]?.[0] as {
      userId: bigint;
      expectedPasswordHash: string;
      newPasswordHash: string;
      changedAt: Date;
    };
    expect(updateArg.userId).toBe(42n);
    expect(updateArg.expectedPasswordHash).toBe(currentHash);
    expect(updateArg.newPasswordHash).toMatch(/^\$argon2id\$/);

    const setCookie = res.headers['set-cookie'];
    expect(Array.isArray(setCookie)).toBe(true);
    if (Array.isArray(setCookie)) {
      const joined = setCookie.join(';');
      expect(joined).toContain('session_id=;');
      expect(joined).toContain('refresh_token=;');
      expect(joined).toContain('Path=/api/v1/auth');
    }
  });

  it('propagates 409 PASSWORD_CHANGE_CONFLICT on concurrent password/status change', async () => {
    const currentHash = await hashPassword('OldPassword123!');
    findPasswordCredentialsByUserIdMock.mockResolvedValueOnce({
      user_id: 42n,
      account_status: 'active',
      user_credentials: { password_hash: currentHash },
    });
    updateUserPasswordHashMock.mockRejectedValueOnce(
      DomainError.conflict(
        'PASSWORD_CHANGE_CONFLICT',
        'Password could not be changed because the account state or credentials changed. Please try again.',
      ),
    );

    const token = await jwtService.signAsync({
      sub: '42',
      user_id: '42',
      session_id: '11111111-1111-4111-8111-111111111111',
      roles: ['standard'],
    });

    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${token}`)
      .send({
        current_password: 'OldPassword123!',
        new_password: 'NewPassword456!',
      })
      .expect(409);

    expect(res.body).toMatchObject({
      statusCode: 409,
      errorCode: 'PASSWORD_CHANGE_CONFLICT',
    });
  });
});

describe('Me Profile (e2e)', () => {
  let app: INestApplication<App>;
  let jwtService: JwtService;
  const findProfileByUserIdMock = vi.fn();
  const upsertProfileMock = vi.fn();
  const updateProfileMock = vi.fn();
  const updateHousemateStatusMock = vi.fn();
  const findLandlordByUserIdMock = vi.fn();

  const profile = {
    user_id: 42n,
    display_name: 'Nour',
    first_name: null,
    second_name: null,
    about: null,
    location: null,
    is_public: true,
    profile_picture_url: null,
    open_to_housemates: false,
    ok_with_smoking: null,
    ok_with_pets: null,
    ok_with_guests: null,
    ok_with_late_hours: null,
    workplace: null,
    rating_value: null,
    created_at: new Date('2026-12-01T10:00:00.000Z'),
    updated_at: new Date('2026-12-02T10:00:00.000Z'),
    phone_number: null,
    profile_languages: [],
  };

  beforeEach(async () => {
    findProfileByUserIdMock.mockReset();
    upsertProfileMock.mockReset();
    updateProfileMock.mockReset();
    updateHousemateStatusMock.mockReset();
    findLandlordByUserIdMock.mockReset();

    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(UsersRepository)
      .useValue({
        findProfileByUserId: findProfileByUserIdMock,
        upsertProfile: upsertProfileMock,
        updateProfile: updateProfileMock,
        updateHousemateStatus: updateHousemateStatusMock,
        findLandlordByUserId: findLandlordByUserIdMock,
      })
      .compile();

    app = moduleFixture.createNestApplication();
    configureHttp(app);
    await app.init();
    jwtService = app.get(JwtService);
  });

  afterEach(async () => {
    await app.close();
  });

  async function accessToken(roles: string[] = ['standard']): Promise<string> {
    return jwtService.signAsync({
      sub: '42',
      user_id: '42',
      session_id: '11111111-1111-4111-8111-111111111111',
      roles,
    });
  }

  it('requires a Bearer token for profile routes', async () => {
    await request(app.getHttpServer()).get('/api/v1/me/profile').expect(401);
    await request(app.getHttpServer())
      .patch('/api/v1/me/profile/housemate')
      .send({ open_to_housemates: true })
      .expect(401);
    await request(app.getHttpServer()).get('/api/v1/me/landlord').expect(401);
  });

  it('returns the profile for the authenticated user', async () => {
    findProfileByUserIdMock.mockResolvedValue(profile);

    const res = await request(app.getHttpServer())
      .get('/api/v1/me/profile')
      .set('Authorization', `Bearer ${await accessToken()}`)
      .expect(200);

    expect(findProfileByUserIdMock).toHaveBeenCalledWith(42n);
    expect(res.body).toMatchObject({
      user_id: '42',
      display_name: 'Nour',
      profile_languages: [],
    });
  });

  it('maps a missing profile to 404 PROFILE_NOT_FOUND', async () => {
    findProfileByUserIdMock.mockResolvedValue(null);

    const res = await request(app.getHttpServer())
      .get('/api/v1/me/profile')
      .set('Authorization', `Bearer ${await accessToken()}`)
      .expect(404);

    expect(res.body).toMatchObject({
      statusCode: 404,
      errorCode: 'PROFILE_NOT_FOUND',
    });
  });

  it('validates PUT /me/profile through ZodValidationPipe', async () => {
    const res = await request(app.getHttpServer())
      .put('/api/v1/me/profile')
      .set('Authorization', `Bearer ${await accessToken()}`)
      .send({})
      .expect(400);

    expect(res.body).toMatchObject({
      statusCode: 400,
      errorCode: 'VALIDATION_ERROR',
    });
  });

  it('sets open_to_housemates explicitly on PATCH /me/profile/housemate', async () => {
    updateHousemateStatusMock.mockResolvedValue({
      ...profile,
      open_to_housemates: true,
    });

    const res = await request(app.getHttpServer())
      .patch('/api/v1/me/profile/housemate')
      .set('Authorization', `Bearer ${await accessToken()}`)
      .send({ open_to_housemates: true })
      .expect(200);

    expect(updateHousemateStatusMock).toHaveBeenCalledWith({
      userId: 42n,
      openToHousemates: true,
    });
    expect(res.body).toMatchObject({
      user_id: '42',
      open_to_housemates: true,
    });
  });

  it('validates GET /me/landlord role and response', async () => {
    findLandlordByUserIdMock.mockResolvedValueOnce(null);
    await request(app.getHttpServer())
      .get('/api/v1/me/landlord')
      .set('Authorization', `Bearer ${await accessToken(['standard'])}`)
      .expect(403);

    findLandlordByUserIdMock.mockResolvedValueOnce({
      landlord_id: 42n,
      owner_type: 'individual',
      business_name: null,
      business_phone: '01000000000',
      registration_no: null,
      about: null,
      created_at: new Date('2026-12-01T10:00:00.000Z'),
      updated_at: new Date('2026-12-02T10:00:00.000Z'),
    });
    const landlordRes = await request(app.getHttpServer())
      .get('/api/v1/me/landlord')
      .set('Authorization', `Bearer ${await accessToken(['landlord'])}`)
      .expect(200);
    expect(landlordRes.body).toMatchObject({
      landlord_id: '42',
      owner_type: 'individual',
      business_phone: '01000000000',
    });
  });
});

describe('Discovery Matching (e2e)', () => {
  let app: INestApplication<App>;
  let jwtService: JwtService;
  const findProfileForMatchingMock = vi.fn();
  const findPublicPeopleKeysetMock = vi.fn();

  beforeEach(async () => {
    findProfileForMatchingMock.mockReset();
    findPublicPeopleKeysetMock.mockReset();

    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(UsersRepository)
      .useValue({
        findProfileForMatching: findProfileForMatchingMock,
        findPublicPeopleKeyset: findPublicPeopleKeysetMock,
      })
      .compile();

    app = moduleFixture.createNestApplication();
    configureHttp(app);
    await app.init();
    jwtService = app.get(JwtService);
  });

  afterEach(async () => {
    await app.close();
  });

  async function accessToken(): Promise<string> {
    return jwtService.signAsync({
      sub: '42',
      user_id: '42',
      session_id: '11111111-1111-4111-8111-111111111111',
      roles: ['standard'],
    });
  }

  it('requires Bearer auth and validates query parameters on GET /api/v1/discovery/matching', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/discovery/matching')
      .expect(401);

    const token = await accessToken();
    await request(app.getHttpServer())
      .get('/api/v1/discovery/matching?limit=99')
      .set('Authorization', `Bearer ${token}`)
      .expect(400);

    await request(app.getHttpServer())
      .get('/api/v1/discovery/matching?min_rating=4.5&max_rating=2')
      .set('Authorization', `Bearer ${token}`)
      .expect(400);

    await request(app.getHttpServer())
      .get(
        '/api/v1/discovery/matching?after_rating=4.5&after_created_at=2026-12-01T10:00:00.000Z&after_id=88',
      )
      .set('Authorization', `Bearer ${token}`)
      .expect(400);

    findProfileForMatchingMock.mockResolvedValueOnce(null);
    findPublicPeopleKeysetMock.mockResolvedValueOnce({
      items: [],
      hasMore: false,
    });
    await request(app.getHttpServer())
      .get(
        '/api/v1/discovery/matching?min_rating=3.5&max_rating=5&sort_by=rating&sort_dir=desc',
      )
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    expect(findPublicPeopleKeysetMock).toHaveBeenLastCalledWith(
      expect.objectContaining({
        excludeUserId: 42n,
        minRating: 3.5,
        maxRating: 5,
        sortBy: 'rating',
        sortDir: 'desc',
        limit: 20,
      }),
    );

    await request(app.getHttpServer())
      .get('/api/v1/users/housemates')
      .set('Authorization', `Bearer ${token}`)
      .expect(404);
  });

  it('searches public profiles and computes compatibility scores via IdentityFacade', async () => {
    const ts = new Date('2026-12-01T10:00:00.000Z');
    findProfileForMatchingMock.mockResolvedValue({
      user_id: 42n,
      display_name: 'Nour',
      first_name: 'Nour',
      second_name: null,
      about: null,
      location: 'Cairo',
      is_public: true,
      profile_picture_url: null,
      open_to_housemates: true,
      ok_with_smoking: false,
      ok_with_pets: true,
      ok_with_guests: null,
      ok_with_late_hours: null,
      workplace: 'Cairo University',
      rating_value: null,
      preferences: {},
      created_at: ts,
      updated_at: ts,
      profile_languages: [{ language: 'arabic' }],
    });
    findPublicPeopleKeysetMock.mockResolvedValue({
      items: [
        {
          user_id: 88n,
          display_name: 'Salma',
          first_name: 'Salma',
          second_name: null,
          about: 'Student',
          location: 'Maadi, Cairo',
          is_public: true,
          profile_picture_url: null,
          open_to_housemates: true,
          ok_with_smoking: false,
          ok_with_pets: true,
          ok_with_guests: true,
          ok_with_late_hours: false,
          workplace: 'Cairo University',
          rating_value: new Prisma.Decimal('4.50'),
          preferences: {},
          created_at: ts,
          updated_at: ts,
          profile_languages: [{ language: 'arabic' }],
        },
      ],
      hasMore: false,
    });

    const res = await request(app.getHttpServer())
      .get(
        '/api/v1/discovery/matching?open_to_housemates=true&ok_with_pets=true&q=Cairo&limit=10',
      )
      .set('Authorization', `Bearer ${await accessToken()}`)
      .expect(200);

    expect(findPublicPeopleKeysetMock).toHaveBeenCalledWith({
      excludeUserId: 42n,
      openToHousemates: true,
      okWithPets: true,
      query: 'Cairo',
      limit: 10,
    });
    expect(res.body).toMatchObject({
      items: [
        {
          user_id: '88',
          display_name: 'Salma',
          compatibility_score: 100,
          matched_preferences: [
            'ok_with_smoking',
            'ok_with_pets',
            'language',
            'location',
            'workplace',
          ],
        },
      ],
      next_cursor: null,
      has_more: false,
    });
  });
});

describe('Admin API & RolesGuard (e2e)', () => {
  let app: INestApplication<App>;
  let jwtService: JwtService;
  const createStaffMock = vi.fn();
  const findStaffMock = vi.fn();
  const createModeratorMock = vi.fn();
  const createAdminMock = vi.fn();
  const updateUserStatusMock = vi.fn();
  const prismaFindUserMock = vi.fn();

  beforeEach(async () => {
    createStaffMock.mockReset();
    findStaffMock.mockReset();
    createModeratorMock.mockReset();
    createAdminMock.mockReset();
    updateUserStatusMock.mockReset();
    prismaFindUserMock.mockReset();
    prismaFindUserMock.mockImplementation(
      ({ where }: { where: { user_id: bigint } }) => {
        if (where.user_id === 20n) {
          return Promise.resolve({
            role_type: 'moderator',
            account_status: 'active',
            admins: null,
            moderators: { moderator_id: 20n },
            staff: null,
          });
        }
        return Promise.resolve({
          role_type: 'admin',
          account_status: 'active',
          admins: { admin_id: where.user_id },
          moderators: null,
          staff: null,
        });
      },
    );

    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue({
        users: { findUnique: prismaFindUserMock },
      })
      .overrideProvider(ManagementRepository)
      .useValue({
        createStaff: createStaffMock,
        findStaff: findStaffMock,
        createModerator: createModeratorMock,
        createAdmin: createAdminMock,
        updateUserStatus: updateUserStatusMock,
      })
      .compile();

    app = moduleFixture.createNestApplication();
    configureHttp(app);
    await app.init();
    jwtService = app.get(JwtService);
  });

  afterEach(async () => {
    await app.close();
  });

  async function tokenFor(
    role: 'standard' | 'moderator' | 'admin',
    userId = '1',
  ): Promise<string> {
    return jwtService.signAsync({
      sub: userId,
      user_id: userId,
      session_id: '11111111-1111-4111-8111-111111111111',
      roles: [role],
    });
  }

  it('rejects unauthenticated and non-admin callers on /api/v1/admin/* with 401/403', async () => {
    await request(app.getHttpServer()).get('/api/v1/admin/users').expect(401);

    const standardRes = await request(app.getHttpServer())
      .get('/api/v1/admin/users')
      .set('Authorization', `Bearer ${await tokenFor('standard', '42')}`)
      .expect(403);
    expect(standardRes.body).toMatchObject({
      statusCode: 403,
      errorCode: 'INSUFFICIENT_ROLE',
    });

    await request(app.getHttpServer())
      .post('/api/v1/admin/staff')
      .set('Authorization', `Bearer ${await tokenFor('moderator', '20')}`)
      .send({})
      .expect(403);
  });

  it('blocks moderators from GET /api/v1/admin/staff (admin-only HR view)', async () => {
    findStaffMock.mockResolvedValue({ items: [], hasMore: false });

    const modRes = await request(app.getHttpServer())
      .get('/api/v1/admin/staff')
      .set('Authorization', `Bearer ${await tokenFor('moderator', '20')}`)
      .expect(403);
    expect(modRes.body).toMatchObject({
      statusCode: 403,
      errorCode: 'INSUFFICIENT_ROLE',
    });

    const adminRes = await request(app.getHttpServer())
      .get('/api/v1/admin/staff')
      .set('Authorization', `Bearer ${await tokenFor('admin', '1')}`)
      .expect(200);
    expect(adminRes.body).toEqual({
      items: [],
      next_cursor: null,
      has_more: false,
    });
  });

  it('creates staff, moderator, and admin accounts under /api/v1/admin/*', async () => {
    const adminToken = await tokenFor('admin', '1');

    createStaffMock.mockResolvedValue({
      staff_id: 10n,
      job_title: 'Inspector',
      salary: 8000,
      hire_date: new Date('2026-12-01T00:00:00.000Z'),
      working_hours: 40,
      status: 'active',
      staff_type: 'field',
      updated_at: new Date('2026-12-01T10:00:00.000Z'),
      users: {
        user_name: 'staff_1',
        email: 'staff1@nuzulna.test',
        account_status: 'active',
        created_at: new Date('2026-12-01T10:00:00.000Z'),
      },
    });

    const staffRes = await request(app.getHttpServer())
      .post('/api/v1/admin/staff')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        user_name: 'staff_1',
        email: 'staff1@nuzulna.test',
        password: 'StrongPassword123!',
        national_id: '30101010101234',
        job_title: 'Inspector',
        salary: 8000,
        hire_date: '2026-12-01',
        working_hours: 40,
      })
      .expect(201);

    expect(staffRes.body).toMatchObject({
      staff_id: '10',
      user_name: 'staff_1',
      account_status: 'active',
      staff_type: 'field',
      hire_date: '2026-12-01',
    });

    createModeratorMock.mockResolvedValue({
      moderator_id: 11n,
      can_assign_staff: true,
      can_verify_apartments: true,
      can_moderate_reviews: true,
      can_moderate_listings: true,
      can_manage_users: true,
      updated_at: new Date('2026-12-01T10:00:00.000Z'),
      users: {
        user_name: 'mod_1',
        email: 'mod1@nuzulna.test',
        phone_number: null,
        account_status: 'active',
        created_at: new Date('2026-12-01T10:00:00.000Z'),
      },
    });

    const modRes = await request(app.getHttpServer())
      .post('/api/v1/admin/moderators')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        user_name: 'mod_1',
        email: 'mod1@nuzulna.test',
        password: 'StrongPassword123!',
        national_id: '30101010101224',
      })
      .expect(201);

    expect(modRes.body).toMatchObject({
      moderator_id: '11',
      user_name: 'mod_1',
      can_assign_staff: true,
    });
    expect(modRes.body.scope).toBeUndefined();

    createAdminMock.mockResolvedValue({
      admin_id: 12n,
      updated_at: new Date('2026-12-01T10:00:00.000Z'),
      users: {
        user_name: 'admin_2',
        email: 'admin2@nuzulna.test',
        phone_number: null,
        account_status: 'active',
        created_at: new Date('2026-12-01T10:00:00.000Z'),
      },
    });

    const adminRes = await request(app.getHttpServer())
      .post('/api/v1/admin/admins')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        user_name: 'admin_2',
        email: 'admin2@nuzulna.test',
        password: 'StrongPassword123!',
        national_id: '29505050101234',
      })
      .expect(201);

    expect(adminRes.body).toMatchObject({
      admin_id: '12',
      user_name: 'admin_2',
      account_status: 'active',
    });
  });

  it('prevents an admin from suspending themselves with 409 CONFLICT', async () => {
    const adminToken = await tokenFor('admin', '1');

    const res = await request(app.getHttpServer())
      .patch('/api/v1/admin/users/1/status')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ account_status: 'suspended' })
      .expect(409);

    expect(res.body).toMatchObject({
      statusCode: 409,
      errorCode: 'CANNOT_RESTRICT_OWN_ADMIN_ACCOUNT',
    });
    expect(updateUserStatusMock).not.toHaveBeenCalled();
  });

  it('rejects a demoted or suspended admin in DB even when JWT still claims admin', async () => {
    const adminToken = await tokenFor('admin', '1');
    prismaFindUserMock.mockResolvedValueOnce({
      role_type: 'standard',
      account_status: 'active',
      admins: null,
      moderators: null,
      staff: null,
    });

    const demotedRes = await request(app.getHttpServer())
      .get('/api/v1/admin/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(403);
    expect(demotedRes.body).toMatchObject({
      statusCode: 403,
      errorCode: 'INSUFFICIENT_ROLE',
    });

    prismaFindUserMock.mockResolvedValueOnce({
      role_type: 'admin',
      account_status: 'suspended',
      admins: { admin_id: 1n },
      moderators: null,
      staff: null,
    });

    const suspendedRes = await request(app.getHttpServer())
      .get('/api/v1/admin/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(403);
    expect(suspendedRes.body).toMatchObject({
      statusCode: 403,
      errorCode: 'ACCOUNT_UNAVAILABLE',
    });
  });
});

describe('Operations API (e2e)', () => {
  let app: INestApplication<App>;
  let jwtService: JwtService;
  const getModeratorDashboardDataMock = vi.fn();
  const getStaffDashboardDataMock = vi.fn();
  const findAssignmentsMock = vi.fn();
  const transitionAssignmentByStaffMock = vi.fn();
  const findStaffDirectoryMock = vi.fn();
  const findStaffByIdMock = vi.fn();
  const findStaffScheduleMock = vi.fn();

  beforeEach(async () => {
    getModeratorDashboardDataMock.mockReset();
    getStaffDashboardDataMock.mockReset();
    findAssignmentsMock.mockReset();
    transitionAssignmentByStaffMock.mockReset();
    findStaffDirectoryMock.mockReset();
    findStaffByIdMock.mockReset();
    findStaffScheduleMock.mockReset();

    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue({
        users: {
          findUnique: ({ where }: { where: { user_id: bigint } }) => {
            if (where.user_id === 20n) {
              return Promise.resolve({
                role_type: 'moderator',
                account_status: 'active',
                admins: null,
                moderators: { moderator_id: 20n },
                staff: null,
              });
            }
            if (where.user_id === 18n) {
              return Promise.resolve({
                role_type: 'staff',
                account_status: 'active',
                admins: null,
                moderators: null,
                staff: { staff_id: 18n, status: 'active' },
              });
            }
            return Promise.resolve({
              role_type: 'admin',
              account_status: 'active',
              admins: { admin_id: where.user_id },
              moderators: null,
              staff: null,
            });
          },
        },
      })
      .overrideProvider(AssignmentsRepository)
      .useValue({
        getModeratorDashboardData: getModeratorDashboardDataMock,
        getStaffDashboardData: getStaffDashboardDataMock,
        findAssignments: findAssignmentsMock,
        transitionAssignmentByStaff: transitionAssignmentByStaffMock,
      })
      .overrideProvider(SchedulesRepository)
      .useValue({
        findStaffDirectory: findStaffDirectoryMock,
        findStaffById: findStaffByIdMock,
        findStaffSchedule: findStaffScheduleMock,
      })
      .compile();

    app = moduleFixture.createNestApplication();
    configureHttp(app);
    await app.init();
    jwtService = app.get(JwtService);
  });

  afterEach(async () => {
    await app.close();
  });

  async function tokenFor(
    role: 'moderator' | 'staff' | 'admin',
    userId: string,
  ): Promise<string> {
    return jwtService.signAsync({
      sub: userId,
      user_id: userId,
      session_id: '11111111-1111-4111-8111-111111111111',
      roles: [role],
    });
  }

  it('restricts moderator dispatch endpoints strictly to moderators (blocks admin and staff)', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/operations/dashboard')
      .expect(401);

    const adminRes = await request(app.getHttpServer())
      .get('/api/v1/operations/dashboard')
      .set('Authorization', `Bearer ${await tokenFor('admin', '1')}`)
      .expect(403);
    expect(adminRes.body.errorCode).toBe('INSUFFICIENT_ROLE');

    const staffRes = await request(app.getHttpServer())
      .get('/api/v1/operations/dashboard')
      .set('Authorization', `Bearer ${await tokenFor('staff', '18')}`)
      .expect(403);
    expect(staffRes.body.errorCode).toBe('INSUFFICIENT_ROLE');
  });

  it('serves moderator dashboard and staff directory', async () => {
    const modToken = await tokenFor('moderator', '20');

    getModeratorDashboardDataMock.mockResolvedValue({
      activeTasksCount: 1,
      activeTasksPreview: [],
      activeStaffCounts: { total: 2, field: 1, office: 1 },
      activeStaffPreview: [],
    });

    const dashRes = await request(app.getHttpServer())
      .get('/api/v1/operations/dashboard')
      .set('Authorization', `Bearer ${modToken}`)
      .expect(200);
    expect(dashRes.body).toEqual({
      active_tasks_count: 1,
      active_tasks_preview: [],
      active_staff_counts: { total: 2, field: 1, office: 1 },
      active_staff_preview: [],
    });

    findStaffDirectoryMock.mockResolvedValue({ items: [], hasMore: false });
    await request(app.getHttpServer())
      .get('/api/v1/operations/staff?concern_code=verification')
      .set('Authorization', `Bearer ${modToken}`)
      .expect(200);
  });

  it('allows staff to list their queue and accept assigned tasks', async () => {
    const staffToken = await tokenFor('staff', '18');
    const now = new Date('2026-12-10T18:00:00.000Z');

    findAssignmentsMock.mockResolvedValue({ items: [], hasMore: false });
    await request(app.getHttpServer())
      .get('/api/v1/operations/me/assignments')
      .set('Authorization', `Bearer ${staffToken}`)
      .expect(200);

    transitionAssignmentByStaffMock.mockResolvedValue({
      assignment_id: 45n,
      concern_code: 'verification',
      work_status: 'accepted',
      priority: 'high',
      staff_id: 18n,
      assigned_by_mod_id: 20n,
      scheduled_start: null,
      scheduled_end: null,
      due_at: null,
      assigned_at: now,
      accepted_at: now,
      started_at: null,
      completed_at: null,
      closed_at: null,
      closure_reason: null,
      notes: null,
      outcome_summary: null,
      row_version: 2,
      created_at: now,
      updated_at: now,
      staff: {
        staff_type: 'field',
        users: {
          user_name: 'karim_h',
          profiles: { display_name: 'Karim Hassan' },
        },
      },
    });

    const acceptRes = await request(app.getHttpServer())
      .post('/api/v1/operations/assignments/45/accept')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ row_version: 1 })
      .expect(200);

    expect(acceptRes.body).toMatchObject({
      assignment_id: '45',
      work_status: 'accepted',
      row_version: 2,
    });
  });

  it('serves staff me/dashboard, me/schedule, moderator staff/:staffId, and restricts staff/:staffId/schedule to moderators', async () => {
    const staffToken = await tokenFor('staff', '18');
    const modToken = await tokenFor('moderator', '20');
    const now = new Date('2026-12-11T10:00:00.000Z');

    getStaffDashboardDataMock.mockResolvedValue({
      staff: {
        staff_id: 18n,
        user_name: 'karim_h',
        display_name: 'Karim Hassan',
        job_title: 'Field Inspector',
        staff_type: 'field',
        working_hours: 40,
        staff_status: 'active',
      },
      counts: {
        assigned: 1,
        accepted: 2,
        in_progress: 0,
        completed_today: 3,
      },
      pendingAcceptancePreview: [],
      upcomingSchedulePreview: [],
    });

    const dashRes = await request(app.getHttpServer())
      .get('/api/v1/operations/me/dashboard')
      .set('Authorization', `Bearer ${staffToken}`)
      .expect(200);
    expect(dashRes.body).toMatchObject({
      staff: { staff_id: '18', staff_type: 'field' },
      counts: { assigned: 1, accepted: 2, in_progress: 0, completed_today: 3 },
    });

    await request(app.getHttpServer())
      .get('/api/v1/operations/me/dashboard')
      .set('Authorization', `Bearer ${modToken}`)
      .expect(403);

    findStaffScheduleMock.mockResolvedValue({
      staff: {
        staff_id: 18n,
        display_name: 'Karim Hassan',
        user_name: 'karim_h',
        staff_type: 'field',
        working_hours: 40,
        staff_status: 'active',
      },
      slots: [],
    });

    await request(app.getHttpServer())
      .get(
        '/api/v1/operations/me/schedule?from=2026-12-11T00:00:00.000Z&to=2026-12-12T00:00:00.000Z',
      )
      .set('Authorization', `Bearer ${staffToken}`)
      .expect(200);

    await request(app.getHttpServer())
      .get(
        '/api/v1/operations/staff/18/schedule?from=2026-12-11T00:00:00.000Z&to=2026-12-12T00:00:00.000Z',
      )
      .set('Authorization', `Bearer ${staffToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .get(
        '/api/v1/operations/staff/18/schedule?from=2026-12-11T00:00:00.000Z&to=2026-12-12T00:00:00.000Z',
      )
      .set('Authorization', `Bearer ${modToken}`)
      .expect(200);

    findStaffByIdMock.mockResolvedValue({
      staff_id: 18n,
      user_name: 'karim_h',
      email: 'karim@nuzulna.test',
      phone_number: null,
      display_name: 'Karim Hassan',
      profile_picture_url: null,
      job_title: 'Field Inspector',
      staff_type: 'field',
      working_hours: 40,
      staff_status: 'active',
      account_status: 'active',
      active_assignments_count: 1,
      in_progress_count: 0,
      completed_today_count: 3,
      created_at: now,
    });

    const staffDetailRes = await request(app.getHttpServer())
      .get('/api/v1/operations/staff/18')
      .set('Authorization', `Bearer ${modToken}`)
      .expect(200);
    expect(staffDetailRes.body).toMatchObject({
      staff_id: '18',
      staff_type: 'field',
    });

    await request(app.getHttpServer())
      .get('/api/v1/operations/staff/18')
      .set('Authorization', `Bearer ${staffToken}`)
      .expect(403);
  });
});

describe('Properties Inventory (e2e)', () => {
  let app: INestApplication<App>;
  let jwtService: JwtService;
  const prismaFindUserMock = vi.fn();
  const findAmenitiesMock = vi.fn();
  const createAmenityMock = vi.fn();
  const createApartmentMock = vi.fn();
  const findApartmentAccessInfoMock = vi.fn();
  const countApartmentRoomsMock = vi.fn();
  const updateApartmentMock = vi.fn();
  const hasActiveListingForRoomMock = vi.fn();
  const deleteRoomMock = vi.fn();
  const updateApartmentAmenityMock = vi.fn();
  const findNextApartmentPhotoDisplayOrderMock = vi.fn();
  const createApartmentPhotosMock = vi.fn();
  const uploadImagesMock = vi.fn();

  beforeEach(async () => {
    prismaFindUserMock.mockReset();
    findAmenitiesMock.mockReset();
    createAmenityMock.mockReset();
    createApartmentMock.mockReset();
    findApartmentAccessInfoMock.mockReset();
    countApartmentRoomsMock.mockReset();
    updateApartmentMock.mockReset();
    hasActiveListingForRoomMock.mockReset();
    deleteRoomMock.mockReset();
    updateApartmentAmenityMock.mockReset();
    findNextApartmentPhotoDisplayOrderMock.mockReset();
    createApartmentPhotosMock.mockReset();
    uploadImagesMock.mockReset();

    prismaFindUserMock.mockResolvedValue({
      role_type: 'admin',
      account_status: 'active',
      admins: { admin_id: 1n },
      moderators: null,
      staff: null,
    });

    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue({
        users: { findUnique: prismaFindUserMock },
      })
      .overrideProvider(CloudinaryService)
      .useValue({
        uploadImages: uploadImagesMock,
        deleteImage: vi.fn(),
        deleteImages: vi.fn(),
      })
      .overrideProvider(InventoryRepository)
      .useValue({
        findAmenities: findAmenitiesMock,
        createAmenity: createAmenityMock,
        createApartment: createApartmentMock,
        findApartmentAccessInfo: findApartmentAccessInfoMock,
        countApartmentRooms: countApartmentRoomsMock,
        updateApartment: updateApartmentMock,
        hasActiveListingForRoom: hasActiveListingForRoomMock,
        deleteRoom: deleteRoomMock,
        updateApartmentAmenity: updateApartmentAmenityMock,
        findNextApartmentPhotoDisplayOrder:
          findNextApartmentPhotoDisplayOrderMock,
        createApartmentPhotos: createApartmentPhotosMock,
      })
      .compile();

    app = moduleFixture.createNestApplication();
    configureHttp(app);
    await app.init();
    jwtService = app.get(JwtService);
  });

  afterEach(async () => {
    await app.close();
  });

  async function tokenFor(
    role: 'standard' | 'landlord' | 'admin',
    userId: string,
  ): Promise<string> {
    return jwtService.signAsync({
      sub: userId,
      user_id: userId,
      session_id: '11111111-1111-4111-8111-111111111111',
      roles: [role],
    });
  }

  it('allows public GET /api/v1/amenities and enforces RolesGuard on POST /api/v1/admin/amenities', async () => {
    const ts = new Date('2026-12-01T10:00:00.000Z');
    findAmenitiesMock.mockResolvedValue({
      items: [
        {
          id: 1n,
          name: 'Wi-Fi',
          category: 'connectivity',
          created_at: ts,
          updated_at: ts,
        },
      ],
      nextCursor: null,
    });

    const publicRes = await request(app.getHttpServer())
      .get('/api/v1/amenities')
      .expect(200);
    expect(publicRes.body).toEqual({
      items: [
        {
          amenity_id: '1',
          name: 'Wi-Fi',
          category: 'connectivity',
          created_at: '2026-12-01T10:00:00.000Z',
          updated_at: '2026-12-01T10:00:00.000Z',
        },
      ],
      next_cursor: null,
      has_more: false,
    });

    await request(app.getHttpServer())
      .post('/api/v1/admin/amenities')
      .send({ name: 'AC' })
      .expect(401);

    const landlordToken = await tokenFor('landlord', '10');
    const forbiddenRes = await request(app.getHttpServer())
      .post('/api/v1/admin/amenities')
      .set('Authorization', `Bearer ${landlordToken}`)
      .send({ name: 'AC' })
      .expect(403);
    expect(forbiddenRes.body).toMatchObject({
      statusCode: 403,
      errorCode: 'INSUFFICIENT_ROLE',
    });

    const adminToken = await tokenFor('admin', '1');
    createAmenityMock.mockResolvedValue({
      id: 2n,
      name: 'AC',
      category: 'comfort',
      created_at: ts,
      updated_at: ts,
    });
    const createdRes = await request(app.getHttpServer())
      .post('/api/v1/admin/amenities')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: 'AC', category: 'comfort' })
      .expect(201);
    expect(createdRes.body).toMatchObject({
      amenity_id: '2',
      name: 'AC',
      category: 'comfort',
    });
  });

  it('validates apartment creation, enforces 422 on room/bedroom guards, and supports PATCH amenity + multipart photo upload', async () => {
    const landlordToken = await tokenFor('landlord', '10');
    const standardToken = await tokenFor('standard', '42');
    const ts = new Date('2026-12-01T10:00:00.000Z');

    await request(app.getHttpServer())
      .post('/api/v1/apartments')
      .set('Authorization', `Bearer ${standardToken}`)
      .send({})
      .expect(403);

    await request(app.getHttpServer())
      .post('/api/v1/apartments')
      .set('Authorization', `Bearer ${landlordToken}`)
      .send({
        neighborhood: 'Maadi',
        city: 'Cairo',
        street_address: '12 Nile St',
        latitude: 120,
        longitude: 31.2357,
        floor_number: 3,
        total_area_m2: 100,
      })
      .expect(400);

    createApartmentMock.mockResolvedValue({
      id: 50n,
      landlord_id: 10n,
      neighborhood: 'Maadi',
      city: 'Cairo',
      street_address: '12 Nile St',
      latitude: new Prisma.Decimal('30.04440000'),
      longitude: new Prisma.Decimal('31.23570000'),
      floor_number: 3,
      total_area_m2: new Prisma.Decimal('100.00'),
      bedroom_count: 2,
      bathroom_count: 1,
      furnished: true,
      rating: null,
      created_at: ts,
      updated_at: ts,
    });

    const createdApt = await request(app.getHttpServer())
      .post('/api/v1/apartments')
      .set('Authorization', `Bearer ${landlordToken}`)
      .send({
        neighborhood: 'Maadi',
        city: 'Cairo',
        street_address: '12 Nile St',
        latitude: 30.0444,
        longitude: 31.2357,
        floor_number: 3,
        total_area_m2: 100,
        bedroom_count: 2,
      })
      .expect(201);
    expect(createdApt.body).toMatchObject({
      apartment_id: '50',
      landlord_id: '10',
      rating: null,
    });

    findApartmentAccessInfoMock.mockResolvedValue({
      id: 50n,
      landlord_id: 10n,
    });
    hasActiveListingForRoomMock.mockResolvedValueOnce(true);

    const roomBlocked = await request(app.getHttpServer())
      .delete('/api/v1/apartments/50/rooms/1')
      .set('Authorization', `Bearer ${landlordToken}`)
      .expect(422);
    expect(roomBlocked.body).toMatchObject({
      statusCode: 422,
      errorCode: 'ROOM_HAS_ACTIVE_LISTING',
    });

    updateApartmentAmenityMock.mockResolvedValue({
      apartment_id: 50n,
      amenity_id: 2n,
      quantity: 3,
      amenities: { id: 2n, name: 'AC', category: 'comfort' },
    });
    const patchedAmenity = await request(app.getHttpServer())
      .patch('/api/v1/apartments/50/amenities/2')
      .set('Authorization', `Bearer ${landlordToken}`)
      .send({ quantity: 3 })
      .expect(200);
    expect(patchedAmenity.body).toEqual({
      apartment_id: '50',
      amenity_id: '2',
      name: 'AC',
      category: 'comfort',
      quantity: 3,
    });

    findNextApartmentPhotoDisplayOrderMock.mockResolvedValue(0);
    uploadImagesMock.mockResolvedValue([
      {
        public_id: 'nuzulna/apartments/50/apt_1',
        url: 'https://cdn.example/apt_1.webp',
        width: 800,
        height: 600,
        format: 'webp',
        bytes: 1200,
      },
    ]);
    createApartmentPhotosMock.mockResolvedValue([
      {
        id: 8n,
        apartment_id: 50n,
        photo_url: 'https://cdn.example/apt_1.webp',
        public_id: 'nuzulna/apartments/50/apt_1',
        caption: 'Living room',
        display_order: 0,
        created_at: ts,
        updated_at: ts,
      },
    ]);

    const uploadedPhotos = await request(app.getHttpServer())
      .post('/api/v1/apartments/50/photos')
      .set('Authorization', `Bearer ${landlordToken}`)
      .field('caption', 'Living room')
      .attach('files', Buffer.from('fake-jpeg'), {
        filename: 'living.jpg',
        contentType: 'image/jpeg',
      })
      .expect(201);
    expect(uploadedPhotos.body).toMatchObject({
      items: [
        {
          photo_id: '8',
          apartment_id: '50',
          photo_url: 'https://cdn.example/apt_1.webp',
          caption: 'Living room',
          display_order: 0,
        },
      ],
    });
  });
});

describe('Reviews API (e2e)', () => {
  let app: INestApplication<App>;
  let jwtService: JwtService;

  const prismaFindUserMock = vi.fn();
  const apartmentExistsMock = vi.fn();
  const findPublicUserSummariesMock = vi.fn();
  const getContractReviewContextMock = vi.fn();
  const hasOverlappingCompletedContractMock = vi.fn();

  const createPropertyReviewMock = vi.fn();
  const findPropertyReviewByIdMock = vi.fn();
  const findApartmentPropertyReviewsKeysetMock = vi.fn();
  const findMyPropertyReviewsKeysetMock = vi.fn();
  const findModerationPropertyReviewsKeysetMock = vi.fn();
  const updatePropertyReviewMock = vi.fn();
  const deletePropertyReviewMock = vi.fn();
  const getApartmentRatingSummaryMock = vi.fn();

  const createPersonReviewMock = vi.fn();
  const findPersonReviewByIdMock = vi.fn();
  const findUserPersonReviewsKeysetMock = vi.fn();
  const findMyPersonReviewsKeysetMock = vi.fn();
  const findModerationPersonReviewsKeysetMock = vi.fn();
  const updatePersonReviewMock = vi.fn();
  const deletePersonReviewMock = vi.fn();
  const getUserRatingSummaryMock = vi.fn();

  const ts = new Date('2026-12-15T10:00:00.000Z');
  const samplePropertyReview = {
    review_id: 101n,
    contract_id: 500n,
    rating: new Prisma.Decimal('4.5'),
    comment: 'Clean and quiet apartment',
    condition_rating: 5,
    accuracy_rating: 4,
    cleanliness_rating: 5,
    noise_rating: 4,
    created_at: ts,
    updated_at: ts,
    contracts: {
      rental_applications: {
        user_id: 42n,
        listing_id: 77n,
        listings: {
          apartment_id: 50n,
        },
      },
    },
  };

  const samplePersonReview = {
    review_id: 201n,
    reviewed_user_id: 88n,
    contract_id: 500n,
    rating: new Prisma.Decimal('4.5'),
    comment: 'Respectful housemate',
    communication_rating: 5,
    respect_rating: 5,
    cleanliness_rating: 4,
    rules_adherence_rating: 4,
    created_at: ts,
    updated_at: ts,
    contracts: {
      rental_applications: {
        user_id: 42n,
        listings: {
          apartment_id: 50n,
        },
      },
    },
  };

  const sampleContractContext = {
    id: 500n,
    status: 'completed' as const,
    planned_start: new Date('2026-09-01T00:00:00.000Z'),
    planned_end: new Date('2026-12-01T00:00:00.000Z'),
    rental_applications: {
      user_id: 42n,
      listing_id: 77n,
      listings: {
        apartment_id: 50n,
        apartments: {
          landlord_id: 10n,
        },
      },
    },
  };

  beforeEach(async () => {
    vi.clearAllMocks();

    prismaFindUserMock.mockImplementation(
      ({ where }: { where: { user_id: bigint } }) => {
        if (where.user_id === 20n) {
          return Promise.resolve({
            role_type: 'moderator',
            account_status: 'active',
            admins: null,
            moderators: { moderator_id: 20n },
            staff: null,
          });
        }
        return Promise.resolve({
          role_type: 'admin',
          account_status: 'active',
          admins: { admin_id: where.user_id },
          moderators: null,
          staff: null,
        });
      },
    );

    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue({
        users: { findUnique: prismaFindUserMock },
      })
      .overrideProvider(InventoryRepository)
      .useValue({
        apartmentExists: apartmentExistsMock,
      })
      .overrideProvider(UsersRepository)
      .useValue({
        findPublicUserSummaries: findPublicUserSummariesMock,
      })
      .overrideProvider(ContractsRepository)
      .useValue({
        getContractReviewContext: getContractReviewContextMock,
        hasOverlappingCompletedContract: hasOverlappingCompletedContractMock,
      })
      .overrideProvider(PropertyReviewsRepository)
      .useValue({
        createPropertyReview: createPropertyReviewMock,
        findPropertyReviewById: findPropertyReviewByIdMock,
        findApartmentPropertyReviewsKeyset:
          findApartmentPropertyReviewsKeysetMock,
        findMyPropertyReviewsKeyset: findMyPropertyReviewsKeysetMock,
        findModerationPropertyReviewsKeyset:
          findModerationPropertyReviewsKeysetMock,
        updatePropertyReview: updatePropertyReviewMock,
        deletePropertyReview: deletePropertyReviewMock,
        getApartmentRatingSummary: getApartmentRatingSummaryMock,
      })
      .overrideProvider(PeopleReviewsRepository)
      .useValue({
        createPersonReview: createPersonReviewMock,
        findPersonReviewById: findPersonReviewByIdMock,
        findUserPersonReviewsKeyset: findUserPersonReviewsKeysetMock,
        findMyPersonReviewsKeyset: findMyPersonReviewsKeysetMock,
        findModerationPersonReviewsKeyset:
          findModerationPersonReviewsKeysetMock,
        updatePersonReview: updatePersonReviewMock,
        deletePersonReview: deletePersonReviewMock,
        getUserRatingSummary: getUserRatingSummaryMock,
      })
      .compile();

    app = moduleFixture.createNestApplication();
    configureHttp(app);
    await app.init();
    jwtService = app.get(JwtService);
  });

  afterEach(async () => {
    await app.close();
  });

  async function tokenFor(
    role: 'standard' | 'landlord' | 'moderator' | 'admin',
    userId: string,
  ): Promise<string> {
    return jwtService.signAsync({
      sub: userId,
      user_id: userId,
      session_id: '11111111-1111-4111-8111-111111111111',
      roles: [role],
    });
  }

  it('serves @Public() property and people review reads and maps missing targets to 404', async () => {
    apartmentExistsMock.mockResolvedValueOnce(true);
    findApartmentPropertyReviewsKeysetMock.mockResolvedValueOnce({
      items: [samplePropertyReview],
      nextCursor: null,
    });
    findPublicUserSummariesMock.mockResolvedValueOnce([
      {
        user_id: 42n,
        user_name: 'nour',
        profiles: {
          display_name: 'Nour',
          profile_picture_url: null,
          rating_value: null,
        },
      },
    ]);

    const propListRes = await request(app.getHttpServer())
      .get('/api/v1/reviews/property-reviews/apartments/50')
      .expect(200);
    expect(propListRes.body).toMatchObject({
      items: [
        {
          review_id: '101',
          apartment_id: '50',
          rating: 4.5,
          author: { user_id: '42', display_name: 'Nour' },
        },
      ],
      next_cursor: null,
      has_more: false,
    });

    apartmentExistsMock.mockResolvedValueOnce(false);
    const missingAptRes = await request(app.getHttpServer())
      .get('/api/v1/reviews/property-reviews/apartments/999/summary')
      .expect(404);
    expect(missingAptRes.body.errorCode).toBe('APARTMENT_NOT_FOUND');

    apartmentExistsMock.mockResolvedValueOnce(true);
    getApartmentRatingSummaryMock.mockResolvedValueOnce({
      average_rating: 4.5,
      review_count: 1,
      averages: { condition: 5, accuracy: 4, cleanliness: 5, noise: 4 },
    });
    const aptSummaryRes = await request(app.getHttpServer())
      .get('/api/v1/reviews/property-reviews/apartments/50/summary')
      .expect(200);
    expect(aptSummaryRes.body).toEqual({
      apartment_id: '50',
      average_rating: 4.5,
      review_count: 1,
      averages: { condition: 5, accuracy: 4, cleanliness: 5, noise: 4 },
    });

    findPropertyReviewByIdMock.mockResolvedValueOnce(null);
    const missingPropReviewRes = await request(app.getHttpServer())
      .get('/api/v1/reviews/property-reviews/999')
      .expect(404);
    expect(missingPropReviewRes.body.errorCode).toBe(
      'PROPERTY_REVIEW_NOT_FOUND',
    );

    findPublicUserSummariesMock.mockResolvedValueOnce([
      {
        user_id: 88n,
        user_name: 'salma',
        profiles: {
          display_name: 'Salma',
          profile_picture_url: null,
          rating_value: null,
        },
      },
    ]);
    getUserRatingSummaryMock.mockResolvedValueOnce({
      user_id: 88n,
      average_rating: new Prisma.Decimal('4.50'),
      review_count: 1,
      communication: 5,
      respect: 5,
      cleanliness: 4,
      rules_adherence: 4,
    });
    const userSummaryRes = await request(app.getHttpServer())
      .get('/api/v1/reviews/people-reviews/users/88/summary')
      .expect(200);
    expect(userSummaryRes.body).toEqual({
      user_id: '88',
      average_rating: 4.5,
      review_count: 1,
      averages: {
        communication: 5,
        respect: 5,
        cleanliness: 4,
        rules_adherence: 4,
      },
    });

    findPublicUserSummariesMock.mockResolvedValueOnce([]);
    const missingUserRes = await request(app.getHttpServer())
      .get('/api/v1/reviews/people-reviews/users/999')
      .expect(404);
    expect(missingUserRes.body.errorCode).toBe('USER_NOT_FOUND');

    findPersonReviewByIdMock.mockResolvedValueOnce(samplePersonReview);
    findPublicUserSummariesMock.mockResolvedValueOnce([
      {
        user_id: 42n,
        user_name: 'nour',
        profiles: {
          display_name: 'Nour',
          profile_picture_url: null,
          rating_value: null,
        },
      },
      {
        user_id: 88n,
        user_name: 'salma',
        profiles: {
          display_name: 'Salma',
          profile_picture_url: null,
          rating_value: null,
        },
      },
    ]);
    const personDetailRes = await request(app.getHttpServer())
      .get('/api/v1/reviews/people-reviews/201')
      .expect(200);
    expect(personDetailRes.body).toMatchObject({
      review_id: '201',
      reviewed_user_id: '88',
      author: { user_id: '42', display_name: 'Nour' },
      reviewed_user: { user_id: '88', display_name: 'Salma' },
    });
  });

  it('enforces JwtAuthGuard, RolesGuard, static route precedence, and Zod validation on review routes', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/reviews/property-reviews')
      .send({})
      .expect(401);
    await request(app.getHttpServer())
      .get('/api/v1/reviews/property-reviews/me')
      .expect(401);
    await request(app.getHttpServer())
      .get('/api/v1/reviews/property-reviews/moderation')
      .expect(401);
    await request(app.getHttpServer())
      .post('/api/v1/reviews/people-reviews')
      .send({})
      .expect(401);
    await request(app.getHttpServer())
      .get('/api/v1/reviews/people-reviews/me')
      .expect(401);
    await request(app.getHttpServer())
      .get('/api/v1/reviews/people-reviews/moderation')
      .expect(401);

    const standardToken = await tokenFor('standard', '42');
    const landlordToken = await tokenFor('landlord', '10');
    const modToken = await tokenFor('moderator', '20');

    await request(app.getHttpServer())
      .post('/api/v1/reviews/property-reviews')
      .set('Authorization', `Bearer ${landlordToken}`)
      .send({})
      .expect(403);
    await request(app.getHttpServer())
      .post('/api/v1/reviews/people-reviews')
      .set('Authorization', `Bearer ${landlordToken}`)
      .send({})
      .expect(403);
    await request(app.getHttpServer())
      .get('/api/v1/reviews/property-reviews/moderation')
      .set('Authorization', `Bearer ${standardToken}`)
      .expect(403);
    await request(app.getHttpServer())
      .get('/api/v1/reviews/people-reviews/moderation')
      .set('Authorization', `Bearer ${standardToken}`)
      .expect(403);

    findMyPropertyReviewsKeysetMock.mockResolvedValueOnce({
      items: [],
      nextCursor: null,
    });
    await request(app.getHttpServer())
      .get('/api/v1/reviews/property-reviews/me')
      .set('Authorization', `Bearer ${standardToken}`)
      .expect(200);

    findMyPersonReviewsKeysetMock.mockResolvedValueOnce({
      items: [],
      nextCursor: null,
    });
    await request(app.getHttpServer())
      .get('/api/v1/reviews/people-reviews/me')
      .set('Authorization', `Bearer ${standardToken}`)
      .expect(200);

    findModerationPropertyReviewsKeysetMock.mockResolvedValueOnce({
      items: [],
      nextCursor: null,
    });
    await request(app.getHttpServer())
      .get('/api/v1/reviews/property-reviews/moderation')
      .set('Authorization', `Bearer ${modToken}`)
      .expect(200);

    findModerationPersonReviewsKeysetMock.mockResolvedValueOnce({
      items: [],
      nextCursor: null,
    });
    await request(app.getHttpServer())
      .get('/api/v1/reviews/people-reviews/moderation')
      .set('Authorization', `Bearer ${modToken}`)
      .expect(200);

    const invalidPropCreateRes = await request(app.getHttpServer())
      .post('/api/v1/reviews/property-reviews')
      .set('Authorization', `Bearer ${standardToken}`)
      .send({
        contract_id: '500',
        condition_rating: 6,
        accuracy_rating: 4,
        cleanliness_rating: 4,
        noise_rating: 4,
      })
      .expect(400);
    expect(invalidPropCreateRes.body.errorCode).toBe('VALIDATION_ERROR');

    const invalidCursorRes = await request(app.getHttpServer())
      .get(
        '/api/v1/reviews/property-reviews/apartments/50?after_created_at=2026-12-01T00:00:00.000Z',
      )
      .expect(400);
    expect(invalidCursorRes.body.errorCode).toBe('VALIDATION_ERROR');

    const invalidModRangeRes = await request(app.getHttpServer())
      .get(
        '/api/v1/reviews/property-reviews/moderation?min_rating=4&max_rating=2',
      )
      .set('Authorization', `Bearer ${modToken}`)
      .expect(400);
    expect(invalidModRangeRes.body.errorCode).toBe('VALIDATION_ERROR');

    const invalidEmptyPatchRes = await request(app.getHttpServer())
      .patch('/api/v1/reviews/people-reviews/201')
      .set('Authorization', `Bearer ${standardToken}`)
      .send({})
      .expect(400);
    expect(invalidEmptyPatchRes.body.errorCode).toBe('VALIDATION_ERROR');

    const invalidParamRes = await request(app.getHttpServer())
      .get('/api/v1/reviews/people-reviews/users/not-an-id')
      .expect(400);
    expect(invalidParamRes.body.errorCode).toBe('VALIDATION_ERROR');
  });

  it('handles property review create, DomainError mapping, update, and 204 delete', async () => {
    const standardToken = await tokenFor('standard', '42');
    const otherStandardToken = await tokenFor('standard', '99');
    const modToken = await tokenFor('moderator', '20');

    getContractReviewContextMock.mockResolvedValueOnce(null);
    const missingContractRes = await request(app.getHttpServer())
      .post('/api/v1/reviews/property-reviews')
      .set('Authorization', `Bearer ${standardToken}`)
      .send({
        contract_id: '500',
        condition_rating: 5,
        accuracy_rating: 4,
        cleanliness_rating: 5,
        noise_rating: 4,
      })
      .expect(404);
    expect(missingContractRes.body.errorCode).toBe('CONTRACT_NOT_FOUND');

    getContractReviewContextMock.mockResolvedValueOnce({
      ...sampleContractContext,
      status: 'active' as const,
    });
    const activeContractRes = await request(app.getHttpServer())
      .post('/api/v1/reviews/property-reviews')
      .set('Authorization', `Bearer ${standardToken}`)
      .send({
        contract_id: '500',
        condition_rating: 5,
        accuracy_rating: 4,
        cleanliness_rating: 5,
        noise_rating: 4,
      })
      .expect(422);
    expect(activeContractRes.body.errorCode).toBe('CONTRACT_NOT_COMPLETED');

    getContractReviewContextMock.mockResolvedValueOnce(sampleContractContext);
    createPropertyReviewMock.mockRejectedValueOnce(
      DomainError.conflict(
        'PROPERTY_REVIEW_ALREADY_EXISTS',
        'A property review already exists for this contract.',
      ),
    );
    const dupRes = await request(app.getHttpServer())
      .post('/api/v1/reviews/property-reviews')
      .set('Authorization', `Bearer ${standardToken}`)
      .send({
        contract_id: '500',
        condition_rating: 5,
        accuracy_rating: 4,
        cleanliness_rating: 5,
        noise_rating: 4,
      })
      .expect(409);
    expect(dupRes.body.errorCode).toBe('PROPERTY_REVIEW_ALREADY_EXISTS');

    getContractReviewContextMock.mockResolvedValueOnce(sampleContractContext);
    createPropertyReviewMock.mockResolvedValueOnce(samplePropertyReview);
    findPublicUserSummariesMock.mockResolvedValueOnce([]);
    const createdRes = await request(app.getHttpServer())
      .post('/api/v1/reviews/property-reviews')
      .set('Authorization', `Bearer ${standardToken}`)
      .send({
        contract_id: '500',
        condition_rating: 5,
        accuracy_rating: 4,
        cleanliness_rating: 5,
        noise_rating: 4,
        comment: 'Clean and quiet apartment',
      })
      .expect(201);
    expect(createdRes.body).toMatchObject({
      review_id: '101',
      contract_id: '500',
      rating: 4.5,
    });

    findPropertyReviewByIdMock.mockResolvedValueOnce(samplePropertyReview);
    const forbiddenPatchRes = await request(app.getHttpServer())
      .patch('/api/v1/reviews/property-reviews/101')
      .set('Authorization', `Bearer ${otherStandardToken}`)
      .send({ comment: 'Trying to hijack' })
      .expect(403);
    expect(forbiddenPatchRes.body.errorCode).toBe('REVIEW_ACCESS_DENIED');

    findPropertyReviewByIdMock.mockResolvedValueOnce(samplePropertyReview);
    updatePropertyReviewMock.mockResolvedValueOnce({
      ...samplePropertyReview,
      noise_rating: 5,
      rating: new Prisma.Decimal('4.8'),
    });
    findPublicUserSummariesMock.mockResolvedValueOnce([]);
    const patchedRes = await request(app.getHttpServer())
      .patch('/api/v1/reviews/property-reviews/101')
      .set('Authorization', `Bearer ${standardToken}`)
      .send({ noise_rating: 5 })
      .expect(200);
    expect(patchedRes.body).toMatchObject({
      review_id: '101',
      noise_rating: 5,
      rating: 4.8,
    });

    findPropertyReviewByIdMock.mockResolvedValueOnce(samplePropertyReview);
    deletePropertyReviewMock.mockResolvedValueOnce(undefined);
    await request(app.getHttpServer())
      .delete('/api/v1/reviews/property-reviews/101')
      .set('Authorization', `Bearer ${standardToken}`)
      .expect(204);

    findPropertyReviewByIdMock.mockResolvedValueOnce(samplePropertyReview);
    deletePropertyReviewMock.mockResolvedValueOnce(undefined);
    await request(app.getHttpServer())
      .delete('/api/v1/reviews/property-reviews/101')
      .set('Authorization', `Bearer ${modToken}`)
      .expect(204);
  });

  it('handles person review create (self-review & overlap gates), DomainError mapping, update, and 204 delete', async () => {
    const standardToken = await tokenFor('standard', '42');
    const adminToken = await tokenFor('admin', '1');

    const selfReviewRes = await request(app.getHttpServer())
      .post('/api/v1/reviews/people-reviews')
      .set('Authorization', `Bearer ${standardToken}`)
      .send({
        contract_id: '500',
        reviewed_user_id: '42',
        communication_rating: 5,
        respect_rating: 5,
        cleanliness_rating: 5,
        rules_adherence_rating: 5,
      })
      .expect(422);
    expect(selfReviewRes.body.errorCode).toBe('SELF_REVIEW_FORBIDDEN');

    getContractReviewContextMock.mockResolvedValue(sampleContractContext);
    hasOverlappingCompletedContractMock.mockResolvedValueOnce(false);
    const noOverlapRes = await request(app.getHttpServer())
      .post('/api/v1/reviews/people-reviews')
      .set('Authorization', `Bearer ${standardToken}`)
      .send({
        contract_id: '500',
        reviewed_user_id: '88',
        communication_rating: 5,
        respect_rating: 5,
        cleanliness_rating: 4,
        rules_adherence_rating: 4,
      })
      .expect(422);
    expect(noOverlapRes.body.errorCode).toBe('NO_OVERLAPPING_COMPLETED_STAY');

    hasOverlappingCompletedContractMock.mockResolvedValueOnce(true);
    createPersonReviewMock.mockRejectedValueOnce(
      DomainError.conflict(
        'PERSON_REVIEW_ALREADY_EXISTS',
        'A review for this co-tenant and contract already exists.',
      ),
    );
    const dupPersonRes = await request(app.getHttpServer())
      .post('/api/v1/reviews/people-reviews')
      .set('Authorization', `Bearer ${standardToken}`)
      .send({
        contract_id: '500',
        reviewed_user_id: '88',
        communication_rating: 5,
        respect_rating: 5,
        cleanliness_rating: 4,
        rules_adherence_rating: 4,
      })
      .expect(409);
    expect(dupPersonRes.body.errorCode).toBe('PERSON_REVIEW_ALREADY_EXISTS');

    hasOverlappingCompletedContractMock.mockResolvedValueOnce(true);
    createPersonReviewMock.mockResolvedValueOnce(samplePersonReview);
    findPublicUserSummariesMock.mockResolvedValueOnce([]);
    const createdPersonRes = await request(app.getHttpServer())
      .post('/api/v1/reviews/people-reviews')
      .set('Authorization', `Bearer ${standardToken}`)
      .send({
        contract_id: '500',
        reviewed_user_id: '88',
        communication_rating: 5,
        respect_rating: 5,
        cleanliness_rating: 4,
        rules_adherence_rating: 4,
        comment: 'Respectful housemate',
      })
      .expect(201);
    expect(createdPersonRes.body).toMatchObject({
      review_id: '201',
      reviewed_user_id: '88',
      rating: 4.5,
    });

    findPersonReviewByIdMock.mockResolvedValueOnce(samplePersonReview);
    updatePersonReviewMock.mockResolvedValueOnce({
      ...samplePersonReview,
      comment: null,
    });
    findPublicUserSummariesMock.mockResolvedValueOnce([]);
    const patchedPersonRes = await request(app.getHttpServer())
      .patch('/api/v1/reviews/people-reviews/201')
      .set('Authorization', `Bearer ${standardToken}`)
      .send({ comment: null })
      .expect(200);
    expect(patchedPersonRes.body).toMatchObject({
      review_id: '201',
      comment: null,
    });

    findPersonReviewByIdMock.mockResolvedValueOnce(samplePersonReview);
    deletePersonReviewMock.mockResolvedValueOnce(undefined);
    await request(app.getHttpServer())
      .delete('/api/v1/reviews/people-reviews/201')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(204);
  });
});

describe('Admin Dashboard & Reports (e2e)', () => {
  let app: INestApplication<App>;
  let jwtService: JwtService;
  const getDashboardStatsSnapshotMock = vi.fn();
  const getPropertiesByCityReportMock = vi.fn();
  const getStaffPerformanceReportMock = vi.fn();
  const getLandlordRevenueReportMock = vi.fn();
  const prismaFindUserMock = vi.fn();

  beforeEach(async () => {
    getDashboardStatsSnapshotMock.mockReset();
    getPropertiesByCityReportMock.mockReset();
    getStaffPerformanceReportMock.mockReset();
    getLandlordRevenueReportMock.mockReset();
    prismaFindUserMock.mockReset();

    prismaFindUserMock.mockImplementation(
      ({ where }: { where: { user_id: bigint } }) => {
        if (where.user_id === 20n) {
          return Promise.resolve({
            role_type: 'moderator',
            account_status: 'active',
            admins: null,
            moderators: { moderator_id: 20n },
            staff: null,
          });
        }
        return Promise.resolve({
          role_type: 'admin',
          account_status: 'active',
          admins: { admin_id: where.user_id },
          moderators: null,
          staff: null,
        });
      },
    );

    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue({
        users: { findUnique: prismaFindUserMock },
      })
      .overrideProvider(DashboardRepository)
      .useValue({
        getDashboardStatsSnapshot: getDashboardStatsSnapshotMock,
        getPropertiesByCityReport: getPropertiesByCityReportMock,
        getStaffPerformanceReport: getStaffPerformanceReportMock,
        getLandlordRevenueReport: getLandlordRevenueReportMock,
      })
      .compile();

    app = moduleFixture.createNestApplication();
    configureHttp(app);
    await app.init();
    jwtService = moduleFixture.get(JwtService);
  });

  afterEach(async () => {
    await app.close();
  });

  it('enforces admin-only access, validates query params, and serves dashboard stats and 3 reports', async () => {
    const adminToken = await jwtService.signAsync({
      sub: '1',
      user_id: '1',
      session_id: '11111111-1111-4111-8111-111111111111',
      roles: ['admin'],
    });
    const modToken = await jwtService.signAsync({
      sub: '20',
      user_id: '20',
      session_id: '22222222-2222-4222-8222-222222222222',
      roles: ['moderator'],
    });

    await request(app.getHttpServer())
      .get('/api/v1/admin/dashboard/stats')
      .expect(401);

    await request(app.getHttpServer())
      .get('/api/v1/admin/dashboard/stats')
      .set('Authorization', `Bearer ${modToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .get('/api/v1/admin/reports/properties-by-city?limit=51')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(400);

    getDashboardStatsSnapshotMock.mockResolvedValueOnce({
      kpis: {
        generated_at: new Date('2026-12-17T12:00:00.000Z'),
        users_total: 12,
        users_standard: 6,
        users_landlord: 3,
        users_staff: 1,
        users_moderator: 1,
        users_admin: 1,
        users_new_last_7_days: 2,
        landlords_new_last_7_days: 1,
        users_locked: 0,
        verifications_total: 3,
        verifications_pending: 1,
        verifications_assigned: 0,
        verifications_completed: 2,
        verifications_cancelled: 0,
        listings_total: 4,
        listings_published: 3,
        listings_paused: 1,
        listings_archived: 0,
        listings_rent_min: 3500,
        listings_rent_max: 7000,
        listings_rent_avg: 5000,
        apartments_total: 3,
        apartments_new_last_7_days: 1,
        apartments_rated_count: 2,
        apartments_rating_avg: 4.5,
        apartments_rating_min: 4.0,
        apartments_rating_max: 5.0,
        contracts_active: 2,
        contracts_ending_this_month: 1,
        rent_due_this_month: 9500,
        contracts_rent_min: 4500,
        contracts_rent_max: 5000,
        contracts_rent_avg: 4750,
        property_reviews_total: 2,
        property_reviews_avg_rating: 4.5,
        property_reviews_min_rating: 4.0,
        property_reviews_max_rating: 5.0,
        person_reviews_total: 1,
        person_reviews_avg_rating: 4.8,
        person_reviews_min_rating: 4.8,
        person_reviews_max_rating: 4.8,
        assignments_total: 5,
        assignments_assigned: 1,
        assignments_accepted: 0,
        assignments_in_progress: 1,
        assignments_completed: 3,
        assignments_declined: 0,
        assignments_no_show: 0,
        assignments_cancelled: 0,
      },
      signupsByDay: [{ signup_date: '2026-12-17', signup_count: 2 }],
      topApartments: [],
      topTenants: [],
      newestMembers: [],
      oldestPendingVerifications: [],
      lockedUsers: [],
    });

    const statsRes = await request(app.getHttpServer())
      .get('/api/v1/admin/dashboard/stats')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(statsRes.body).toMatchObject({
      timezone: 'Africa/Cairo',
      users: { total: 12, locked: 0 },
      rentals: { active_contracts: 2, rent_due_this_month: 9500 },
    });

    getPropertiesByCityReportMock.mockResolvedValueOnce([
      {
        city: 'Cairo',
        neighborhood: 'Maadi',
        apartments_count: 2,
        published_listings_count: 2,
        active_contracts_count: 1,
        min_rent: 4000,
        avg_rent: 4500,
        max_rent: 5000,
        avg_rating: 4.5,
      },
    ]);
    const cityRes = await request(app.getHttpServer())
      .get(
        '/api/v1/admin/reports/properties-by-city?sort_by=avg_rent&sort_dir=asc',
      )
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(cityRes.body.items).toHaveLength(1);

    getStaffPerformanceReportMock.mockResolvedValueOnce([]);
    await request(app.getHttpServer())
      .get('/api/v1/admin/reports/staff-performance?staff_type=field')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    getLandlordRevenueReportMock.mockResolvedValueOnce([]);
    await request(app.getHttpServer())
      .get('/api/v1/admin/reports/landlord-revenue?owner_type=agency')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
  });
});
