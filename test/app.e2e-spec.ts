import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { configureHttp } from '../src/platform/http/configure-http.js';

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
