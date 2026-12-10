import { describe, expect, it } from 'vitest';
import {
  ApartmentIdParamSchema,
  BigIntIdStringSchema,
  CreateAmenitySchema,
  CreateApartmentSchema,
  CreateRoomSchema,
  KeysetPaginationQuerySchema,
  ListApartmentsQuerySchema,
  ReorderApartmentPhotosSchema,
  ReplaceApartmentAmenitiesSchema,
  RoomParamsSchema,
  UpdateAmenitySchema,
  UpdateApartmentAmenitySchema,
  UpdateApartmentSchema,
  UpdateRoomSchema,
  UploadApartmentPhotosBodySchema,
} from './inventory.dto.js';

describe('Inventory DTO schemas', () => {
  describe('BigIntIdStringSchema & param schemas', () => {
    it('accepts positive integer strings and rejects zero, negative, or non-numeric values', () => {
      expect(BigIntIdStringSchema.safeParse('42').success).toBe(true);
      expect(BigIntIdStringSchema.safeParse(' 15 ').data).toBe('15');
      expect(BigIntIdStringSchema.safeParse('0').success).toBe(false);
      expect(BigIntIdStringSchema.safeParse('-1').success).toBe(false);
      expect(BigIntIdStringSchema.safeParse('abc').success).toBe(false);

      expect(
        ApartmentIdParamSchema.safeParse({ apartmentId: '10' }).success,
      ).toBe(true);
      expect(
        RoomParamsSchema.safeParse({ apartmentId: '10', roomNumber: '2' }),
      ).toMatchObject({
        success: true,
        data: { apartmentId: '10', roomNumber: 2 },
      });
      expect(
        RoomParamsSchema.safeParse({ apartmentId: '10', roomNumber: '0' })
          .success,
      ).toBe(false);
    });
  });

  describe('KeysetPaginationQuerySchema & ListApartmentsQuerySchema', () => {
    it('requires after_created_at and after_id together and defaults limit to 25', () => {
      const defaults = KeysetPaginationQuerySchema.safeParse({});
      expect(defaults).toMatchObject({ success: true, data: { limit: 25 } });

      expect(
        KeysetPaginationQuerySchema.safeParse({
          after_created_at: '2026-12-01T10:00:00.000Z',
        }).success,
      ).toBe(false);

      expect(
        KeysetPaginationQuerySchema.safeParse({
          after_id: '5',
        }).success,
      ).toBe(false);

      expect(
        KeysetPaginationQuerySchema.safeParse({
          after_created_at: '2026-12-01T10:00:00.000Z',
          after_id: '5',
          limit: '50',
        }),
      ).toMatchObject({
        success: true,
        data: {
          after_created_at: '2026-12-01T10:00:00.000Z',
          after_id: '5',
          limit: 50,
        },
      });
    });

    it('parses boolean furnished filter strictly and validates created_from <= created_to', () => {
      const valid = ListApartmentsQuerySchema.safeParse({
        furnished: 'false',
        created_from: '2026-12-01T00:00:00.000Z',
        created_to: '2026-12-10T00:00:00.000Z',
      });
      expect(valid).toMatchObject({
        success: true,
        data: { furnished: false },
      });

      expect(
        ListApartmentsQuerySchema.safeParse({ furnished: 'yes' }).success,
      ).toBe(false);

      expect(
        ListApartmentsQuerySchema.safeParse({
          created_from: '2026-12-10T00:00:00.000Z',
          created_to: '2026-12-01T00:00:00.000Z',
        }).success,
      ).toBe(false);
    });
  });

  describe('Amenity, Apartment & Room DTOs', () => {
    it('applies defaults on CreateApartmentSchema without injecting defaults on UpdateApartmentSchema', () => {
      const created = CreateApartmentSchema.safeParse({
        neighborhood: ' Maadi ',
        city: ' Cairo ',
        street_address: ' 12 Nile St ',
        latitude: 30.0444,
        longitude: 31.2357,
        floor_number: 3,
        total_area_m2: 120.5,
      });
      expect(created).toMatchObject({
        success: true,
        data: {
          neighborhood: 'Maadi',
          city: 'Cairo',
          street_address: '12 Nile St',
          bedroom_count: 0,
          bathroom_count: 1,
          furnished: true,
        },
      });

      const updated = UpdateApartmentSchema.safeParse({ city: 'Giza' });
      expect(updated).toEqual({ success: true, data: { city: 'Giza' } });
      expect(UpdateApartmentSchema.safeParse({}).success).toBe(false);
      expect(
        CreateApartmentSchema.safeParse({
          neighborhood: 'Maadi',
          city: 'Cairo',
          street_address: '12 Nile St',
          latitude: 95,
          longitude: 31.2357,
          floor_number: 3,
          total_area_m2: 120.5,
        }).success,
      ).toBe(false);
    });

    it('validates amenity and room creation/update rules', () => {
      expect(
        CreateAmenitySchema.safeParse({
          name: '  Wi-Fi  ',
          category: ' tech ',
        }),
      ).toMatchObject({
        success: true,
        data: { name: 'Wi-Fi', category: 'tech' },
      });
      expect(UpdateAmenitySchema.safeParse({}).success).toBe(false);

      expect(CreateRoomSchema.safeParse({ room_number: 1 })).toMatchObject({
        success: true,
        data: { room_number: 1, has_private_bathroom: false, furnished: true },
      });
      expect(UpdateRoomSchema.safeParse({}).success).toBe(false);
      expect(UpdateRoomSchema.safeParse({ area_m2: null }).success).toBe(true);
    });
  });

  describe('Apartment amenities & photo DTOs', () => {
    it('rejects duplicate amenity_id or photo_id entries and invalid quantities', () => {
      expect(
        ReplaceApartmentAmenitiesSchema.safeParse({
          items: [
            { amenity_id: '1', quantity: 2 },
            { amenity_id: '1', quantity: 3 },
          ],
        }).success,
      ).toBe(false);

      expect(
        UpdateApartmentAmenitySchema.safeParse({ quantity: 0 }).success,
      ).toBe(false);

      expect(
        ReorderApartmentPhotosSchema.safeParse({
          items: [
            { photo_id: '5', display_order: 0 },
            { photo_id: '5', display_order: 1 },
          ],
        }).success,
      ).toBe(false);

      expect(
        UploadApartmentPhotosBodySchema.safeParse({
          caption: ' Living room ',
          display_order: '2',
        }),
      ).toMatchObject({
        success: true,
        data: { caption: 'Living room', display_order: 2 },
      });
    });
  });
});
