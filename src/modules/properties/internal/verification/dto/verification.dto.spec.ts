import { describe, expect, it } from 'vitest';
import {
  ApartmentIdParamSchema,
  AssignVerificationSchema,
  BigIntIdStringSchema,
  CancelVerificationRequestSchema,
  CreateVerificationRequestSchema,
  ListApartmentVerificationRequestsQuerySchema,
  ListModerationVerificationRequestsQuerySchema,
  ListStaffVerificationRequestsQuerySchema,
  RejectVerificationRequestSchema,
  RequestIdParamSchema,
  VerifyApartmentSchema,
} from './verification.dto.js';

describe('Verification DTO schemas', () => {
  it('validates positive integer ID string params', () => {
    expect(BigIntIdStringSchema.safeParse('42').success).toBe(true);
    expect(BigIntIdStringSchema.safeParse(' 15 ').data).toBe('15');
    expect(BigIntIdStringSchema.safeParse('0').success).toBe(false);
    expect(BigIntIdStringSchema.safeParse('-1').success).toBe(false);
    expect(BigIntIdStringSchema.safeParse('abc').success).toBe(false);

    expect(
      ApartmentIdParamSchema.safeParse({ apartmentId: '12' }).success,
    ).toBe(true);
    expect(RequestIdParamSchema.safeParse({ requestId: '99' }).success).toBe(
      true,
    );
  });

  it('validates CreateVerificationRequestSchema, CancelVerificationRequestSchema, VerifyApartmentSchema, and RejectVerificationRequestSchema', () => {
    expect(CreateVerificationRequestSchema.safeParse({}).success).toBe(true);
    expect(
      CreateVerificationRequestSchema.safeParse({
        requested_date: '2026-12-15T10:00:00.000Z',
        notes: 'Call concierge on arrival',
      }).success,
    ).toBe(true);
    expect(
      CreateVerificationRequestSchema.safeParse({
        requested_date: 'not-a-date',
      }).success,
    ).toBe(false);
    expect(
      CreateVerificationRequestSchema.safeParse({
        notes: '   ',
      }).success,
    ).toBe(false);

    expect(CancelVerificationRequestSchema.safeParse({}).success).toBe(true);
    expect(
      CancelVerificationRequestSchema.safeParse({
        cancel_reason: 'Renovating bathroom first',
      }).success,
    ).toBe(true);

    expect(VerifyApartmentSchema.safeParse({}).success).toBe(true);
    expect(
      VerifyApartmentSchema.safeParse({
        findings: 'All rooms and amenities match inventory',
        verification_date: '2026-12-12T11:00:00.000Z',
      }).success,
    ).toBe(true);

    expect(RejectVerificationRequestSchema.safeParse({}).success).toBe(false);
    expect(
      RejectVerificationRequestSchema.safeParse({ reason: '   ' }).success,
    ).toBe(false);
    expect(
      RejectVerificationRequestSchema.safeParse({
        reason: 'Photos do not match apartment address',
      }).success,
    ).toBe(true);
  });

  it('defaults priority and validates schedule windows on AssignVerificationSchema', () => {
    const minimal = AssignVerificationSchema.safeParse({
      staff_id: '18',
    });
    expect(minimal).toMatchObject({
      success: true,
      data: {
        staff_id: '18',
        priority: 'normal',
      },
    });

    expect(
      AssignVerificationSchema.safeParse({
        staff_id: '18',
        priority: 'high',
        scheduled_start: '2026-12-12T10:00:00.000Z',
        scheduled_end: '2026-12-12T11:30:00.000Z',
        due_at: '2026-12-12T16:00:00.000Z',
        notes: 'Check bedroom count',
      }).success,
    ).toBe(true);

    expect(
      AssignVerificationSchema.safeParse({
        staff_id: '18',
        scheduled_start: '2026-12-12T12:00:00.000Z',
        scheduled_end: '2026-12-12T11:00:00.000Z',
      }).success,
    ).toBe(false);
  });

  it('validates keyset cursor pairs, date ranges, and bounds on verification query DTOs', () => {
    expect(
      ListApartmentVerificationRequestsQuerySchema.safeParse({}).data,
    ).toMatchObject({ limit: 20 });

    expect(
      ListApartmentVerificationRequestsQuerySchema.safeParse({
        after_created_at: '2026-12-01T10:00:00.000Z',
      }).success,
    ).toBe(false);

    expect(
      ListStaffVerificationRequestsQuerySchema.safeParse({
        after_id: '7',
      }).success,
    ).toBe(false);

    expect(
      ListModerationVerificationRequestsQuerySchema.safeParse({
        created_from: '2026-12-10T00:00:00.000Z',
        created_to: '2026-12-01T00:00:00.000Z',
      }).success,
    ).toBe(false);

    const validMod = ListModerationVerificationRequestsQuerySchema.safeParse({
      status: 'pending',
      apartment_id: '50',
      created_from: '2026-12-01T00:00:00.000Z',
      created_to: '2026-12-10T00:00:00.000Z',
      after_created_at: '2026-12-05T10:00:00.000Z',
      after_id: '42',
      limit: '10',
    });
    expect(validMod).toMatchObject({
      success: true,
      data: {
        status: 'pending',
        apartment_id: '50',
        limit: 10,
      },
    });
  });
});
