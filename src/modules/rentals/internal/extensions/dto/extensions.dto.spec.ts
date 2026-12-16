import { describe, expect, it } from 'vitest';
import {
  AssignExtensionSchema,
  BigIntIdStringSchema,
  ContractIdParamSchema,
  CreateExtensionSchema,
  ExtensionDecisionNoteSchema,
  ListLandlordExtensionsQuerySchema,
  ListModerationExtensionsQuerySchema,
  ListMyExtensionsQuerySchema,
  ListStaffExtensionsQuerySchema,
  RequestIdParamSchema,
} from './extensions.dto.js';

describe('Extensions DTO schemas', () => {
  it('validates positive integer ID params', () => {
    expect(BigIntIdStringSchema.safeParse('42').success).toBe(true);
    expect(BigIntIdStringSchema.safeParse('0').success).toBe(false);
    expect(ContractIdParamSchema.safeParse({ contractId: '100' }).success).toBe(
      true,
    );
    expect(RequestIdParamSchema.safeParse({ requestId: '501' }).success).toBe(
      true,
    );
  });

  it('validates CreateExtensionSchema, ExtensionDecisionNoteSchema, and AssignExtensionSchema', () => {
    expect(
      CreateExtensionSchema.safeParse({
        requested_end: '2027-09-01T00:00:00.000Z',
        note: 'Extending for summer semester',
      }).success,
    ).toBe(true);

    expect(
      CreateExtensionSchema.safeParse({
        requested_end: 'not-a-date',
      }).success,
    ).toBe(false);

    expect(
      CreateExtensionSchema.safeParse({
        requested_end: '2027-09-01T00:00:00.000Z',
        note: '   ',
      }).success,
    ).toBe(false);

    expect(ExtensionDecisionNoteSchema.safeParse({}).success).toBe(true);
    expect(ExtensionDecisionNoteSchema.safeParse({ note: '   ' }).success).toBe(
      false,
    );

    expect(AssignExtensionSchema.safeParse({ staff_id: '30' })).toMatchObject({
      success: true,
      data: { staff_id: '30', priority: 'normal' },
    });
  });

  it('validates keyset cursors, boolean coercion, and filters on extension queries', () => {
    expect(ListMyExtensionsQuerySchema.safeParse({}).data).toMatchObject({
      limit: 20,
    });

    expect(
      ListLandlordExtensionsQuerySchema.safeParse({
        after_created_at: '2027-01-01T00:00:00.000Z',
      }).success,
    ).toBe(false);

    expect(
      ListStaffExtensionsQuerySchema.safeParse({
        after_id: '501',
      }).success,
    ).toBe(false);

    expect(
      ListModerationExtensionsQuerySchema.safeParse({
        status: 'landlord_approved',
        unassigned: 'true',
        contract_id: '100',
        limit: '15',
      }),
    ).toMatchObject({
      success: true,
      data: {
        status: 'landlord_approved',
        unassigned: true,
        contract_id: '100',
        limit: 15,
      },
    });
  });
});
