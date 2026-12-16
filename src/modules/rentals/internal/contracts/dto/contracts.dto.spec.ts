import { describe, expect, it } from 'vitest';
import {
  BigIntIdStringSchema,
  CancelContractSchema,
  CheckAvailabilityQuerySchema,
  CompleteContractSchema,
  ContractIdParamSchema,
  ListContractEventsQuerySchema,
  ListContractsQuerySchema,
  ListMyContractsQuerySchema,
  ListingIdParamSchema,
} from './contracts.dto.js';

describe('Contracts DTO schemas', () => {
  it('validates positive integer ID params', () => {
    expect(BigIntIdStringSchema.safeParse('42').success).toBe(true);
    expect(BigIntIdStringSchema.safeParse(' 15 ').data).toBe('15');
    expect(BigIntIdStringSchema.safeParse('0').success).toBe(false);
    expect(BigIntIdStringSchema.safeParse('-1').success).toBe(false);
    expect(BigIntIdStringSchema.safeParse('abc').success).toBe(false);

    expect(ListingIdParamSchema.safeParse({ listingId: '12' }).success).toBe(
      true,
    );
    expect(ContractIdParamSchema.safeParse({ contractId: '99' }).success).toBe(
      true,
    );
  });

  it('validates CheckAvailabilityQuerySchema date ordering', () => {
    expect(
      CheckAvailabilityQuerySchema.safeParse({
        start: '2027-01-01T00:00:00.000Z',
        end: '2027-06-01T00:00:00.000Z',
      }).success,
    ).toBe(true);

    expect(
      CheckAvailabilityQuerySchema.safeParse({
        start: '2027-06-01T00:00:00.000Z',
        end: '2027-06-01T00:00:00.000Z',
      }).success,
    ).toBe(false);

    expect(
      CheckAvailabilityQuerySchema.safeParse({
        start: '2027-06-01T00:00:00.000Z',
        end: '2027-01-01T00:00:00.000Z',
      }).success,
    ).toBe(false);
  });

  it('validates keyset cursor pairs, status scopes, and bounds on contract queries', () => {
    expect(ListMyContractsQuerySchema.safeParse({}).data).toMatchObject({
      limit: 20,
    });

    expect(
      ListMyContractsQuerySchema.safeParse({
        status: 'deleted',
      }).success,
    ).toBe(false);

    expect(
      ListMyContractsQuerySchema.safeParse({
        after_created_at: '2027-01-01T00:00:00.000Z',
      }).success,
    ).toBe(false);

    expect(
      ListContractsQuerySchema.safeParse({
        status: 'deleted',
        apartment_id: '5',
        listing_id: '12',
        tenant_user_id: '30',
        after_created_at: '2027-01-01T00:00:00.000Z',
        after_id: '42',
        limit: '10',
      }),
    ).toMatchObject({
      success: true,
      data: {
        status: 'deleted',
        apartment_id: '5',
        listing_id: '12',
        tenant_user_id: '30',
        limit: 10,
      },
    });

    expect(
      ListContractEventsQuerySchema.safeParse({
        after_event_id: '9',
      }).success,
    ).toBe(false);

    expect(
      ListContractEventsQuerySchema.safeParse({
        after_event_time: '2027-01-01T00:00:00.000Z',
        after_event_id: '9',
        limit: '50',
      }),
    ).toMatchObject({
      success: true,
      data: {
        after_event_time: '2027-01-01T00:00:00.000Z',
        after_event_id: '9',
        limit: 50,
      },
    });
  });

  it('validates CompleteContractSchema and CancelContractSchema notes', () => {
    expect(CompleteContractSchema.safeParse({}).success).toBe(true);
    expect(CompleteContractSchema.safeParse({ note: '   ' }).success).toBe(
      false,
    );
    expect(
      CompleteContractSchema.safeParse({ note: 'Keys returned cleanly' })
        .success,
    ).toBe(true);

    expect(CancelContractSchema.safeParse({}).success).toBe(false);
    expect(CancelContractSchema.safeParse({ note: '   ' }).success).toBe(false);
    expect(
      CancelContractSchema.safeParse({ note: 'Mutual early termination' })
        .success,
    ).toBe(true);
  });
});
