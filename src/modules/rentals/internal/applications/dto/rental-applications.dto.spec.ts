import { describe, expect, it } from 'vitest';
import {
  ApplicationDecisionNoteSchema,
  ApplicationIdParamSchema,
  AssignApplicationSchema,
  BigIntIdStringSchema,
  CreateApplicationSchema,
  ListLandlordApplicationsQuerySchema,
  ListModerationApplicationsQuerySchema,
  ListMyApplicationsQuerySchema,
  ListStaffApplicationsQuerySchema,
  StaffApproveApplicationSchema,
} from './rental-applications.dto.js';

describe('Rental Applications DTO schemas', () => {
  it('validates positive integer ID params', () => {
    expect(BigIntIdStringSchema.safeParse('42').success).toBe(true);
    expect(BigIntIdStringSchema.safeParse(' 15 ').data).toBe('15');
    expect(BigIntIdStringSchema.safeParse('0').success).toBe(false);
    expect(
      ApplicationIdParamSchema.safeParse({ applicationId: '77' }).success,
    ).toBe(true);
  });

  it('validates CreateApplicationSchema requested date window and note', () => {
    expect(
      CreateApplicationSchema.safeParse({
        listing_id: '50',
        requested_start: '2027-02-01T00:00:00.000Z',
        requested_end: '2027-07-01T00:00:00.000Z',
        note: 'Quiet graduate student',
      }).success,
    ).toBe(true);

    expect(
      CreateApplicationSchema.safeParse({
        listing_id: '50',
        requested_start: '2027-07-01T00:00:00.000Z',
        requested_end: '2027-02-01T00:00:00.000Z',
      }).success,
    ).toBe(false);

    expect(
      CreateApplicationSchema.safeParse({
        listing_id: '50',
        requested_start: '2027-02-01T00:00:00.000Z',
        requested_end: '2027-07-01T00:00:00.000Z',
        note: '   ',
      }).success,
    ).toBe(false);
  });

  it('validates decision note, assignment, and staff approval body schemas', () => {
    expect(ApplicationDecisionNoteSchema.safeParse({}).success).toBe(true);
    expect(
      ApplicationDecisionNoteSchema.safeParse({ note: '   ' }).success,
    ).toBe(false);

    expect(AssignApplicationSchema.safeParse({ staff_id: '18' })).toMatchObject(
      {
        success: true,
        data: { staff_id: '18', priority: 'normal' },
      },
    );

    expect(StaffApproveApplicationSchema.safeParse({}).success).toBe(true);
    expect(
      StaffApproveApplicationSchema.safeParse({
        agreed_rent: 12000,
        deposit_amount: 12000,
        planned_start: '2027-02-01T00:00:00.000Z',
        planned_end: '2027-07-01T00:00:00.000Z',
        contract_terms: 'No smoking indoors. Utilities billed monthly.',
      }).success,
    ).toBe(true);

    expect(
      StaffApproveApplicationSchema.safeParse({
        planned_start: '2027-07-01T00:00:00.000Z',
        planned_end: '2027-02-01T00:00:00.000Z',
      }).success,
    ).toBe(false);
  });

  it('validates keyset cursors, boolean coercion, and date bounds on application queries', () => {
    expect(ListMyApplicationsQuerySchema.safeParse({}).data).toMatchObject({
      limit: 20,
    });

    expect(
      ListLandlordApplicationsQuerySchema.safeParse({
        after_created_at: '2027-01-01T00:00:00.000Z',
      }).success,
    ).toBe(false);

    expect(
      ListStaffApplicationsQuerySchema.safeParse({
        after_id: '12',
      }).success,
    ).toBe(false);

    expect(
      ListModerationApplicationsQuerySchema.safeParse({
        created_from: '2027-03-01T00:00:00.000Z',
        created_to: '2027-02-01T00:00:00.000Z',
      }).success,
    ).toBe(false);

    expect(
      ListModerationApplicationsQuerySchema.safeParse({
        status: 'pending',
      }).success,
    ).toBe(false);

    expect(
      ListModerationApplicationsQuerySchema.safeParse({
        status: 'landlord_approved',
        unassigned: 'true',
        listing_id: '50',
        limit: '10',
      }),
    ).toMatchObject({
      success: true,
      data: {
        status: 'landlord_approved',
        unassigned: true,
        listing_id: '50',
        limit: 10,
      },
    });
  });
});
