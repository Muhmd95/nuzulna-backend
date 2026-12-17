import { describe, expect, it } from 'vitest';
import {
  ApplicationIdParamSchema,
  AssignViewingSchema,
  CreateViewingRequestSchema,
  ListLandlordViewingsQuerySchema,
  ListModerationViewingsQuerySchema,
  ListMyViewingsQuerySchema,
  ListStaffViewingsQuerySchema,
  RecordViewingOutcomeSchema,
  RequestIdParamSchema,
  ScheduleViewingSchema,
  ViewingDecisionNoteSchema,
} from './viewings.dto.js';

describe('viewings.dto', () => {
  it('validates param DTOs as positive BigInt strings', () => {
    expect(ApplicationIdParamSchema.parse({ applicationId: '77' })).toEqual({
      applicationId: '77',
    });
    expect(RequestIdParamSchema.parse({ requestId: '101' })).toEqual({
      requestId: '101',
    });

    expect(
      ApplicationIdParamSchema.safeParse({ applicationId: '0' }).success,
    ).toBe(false);
    expect(RequestIdParamSchema.safeParse({ requestId: 'abc' }).success).toBe(
      false,
    );
  });

  it('validates CreateViewingRequestSchema and ViewingDecisionNoteSchema', () => {
    expect(
      CreateViewingRequestSchema.parse({
        requested_time: '2027-02-01T10:00:00.000Z',
        note: 'Afternoon works best',
      }),
    ).toEqual({
      requested_time: '2027-02-01T10:00:00.000Z',
      note: 'Afternoon works best',
    });

    expect(
      CreateViewingRequestSchema.safeParse({
        requested_time: 'not-a-date',
      }).success,
    ).toBe(false);

    expect(
      ViewingDecisionNoteSchema.parse({ note: 'Confirmed by landlord' }),
    ).toEqual({
      note: 'Confirmed by landlord',
    });
  });

  it('validates ScheduleViewingSchema requires scheduled_end > scheduled_start', () => {
    expect(
      ScheduleViewingSchema.parse({
        scheduled_start: '2027-02-02T10:00:00.000Z',
        scheduled_end: '2027-02-02T11:00:00.000Z',
      }),
    ).toEqual({
      scheduled_start: '2027-02-02T10:00:00.000Z',
      scheduled_end: '2027-02-02T11:00:00.000Z',
    });

    const bad = ScheduleViewingSchema.safeParse({
      scheduled_start: '2027-02-02T11:00:00.000Z',
      scheduled_end: '2027-02-02T11:00:00.000Z',
    });
    expect(bad.success).toBe(false);
  });

  it('validates AssignViewingSchema and RecordViewingOutcomeSchema', () => {
    expect(
      AssignViewingSchema.parse({
        staff_id: '30',
        notes: 'Bring keys',
      }),
    ).toEqual({
      staff_id: '30',
      priority: 'normal',
      notes: 'Bring keys',
    });

    expect(
      RecordViewingOutcomeSchema.parse({
        outcome: 'no_show',
        note: 'Applicant did not arrive',
      }),
    ).toEqual({
      outcome: 'no_show',
      note: 'Applicant did not arrive',
    });

    expect(
      RecordViewingOutcomeSchema.safeParse({
        outcome: 'invalid_outcome',
      }).success,
    ).toBe(false);
  });

  it('validates query DTOs, keyset pairs, and moderation status restriction', () => {
    expect(ListMyViewingsQuerySchema.parse({})).toEqual({ limit: 20 });
    expect(ListLandlordViewingsQuerySchema.parse({ listing_id: '50' })).toEqual(
      {
        listing_id: '50',
        limit: 20,
      },
    );
    expect(
      ListStaffViewingsQuerySchema.parse({ status: 'approved', limit: '10' }),
    ).toEqual({
      status: 'approved',
      limit: 10,
    });

    expect(
      ListModerationViewingsQuerySchema.parse({
        status: 'landlord_approved',
        unassigned: 'true',
      }),
    ).toEqual({
      status: 'landlord_approved',
      unassigned: true,
      limit: 20,
    });

    expect(
      ListModerationViewingsQuerySchema.safeParse({
        status: 'pending',
      }).success,
    ).toBe(false);

    expect(
      ListMyViewingsQuerySchema.safeParse({
        after_created_at: '2027-01-01T00:00:00.000Z',
      }).success,
    ).toBe(false);
  });
});
