import { describe, expect, it, vi } from 'vitest';
import type { Logger } from 'nestjs-pino';
import { Prisma } from '../../../../../generated/prisma/client.js';
import type { CloudinaryService } from '../../../../../platform/cloudinary/cloudinary.service.js';
import type { MulterUploadedFile } from '../../../../../platform/cloudinary/cloudinary.types.js';
import { DomainError } from '../../../../../shared/errors/index.js';
import type { AuthenticatedUser } from '../../../../identity/public/auth.types.js';
import type { InventoryRepository } from '../inventory.repository.js';
import { InventoryService } from '../inventory.service.js';
import type { ApartmentRecord } from '../inventory.types.js';

const LANDLORD: AuthenticatedUser = {
  userId: '10',
  sessionId: '11111111-1111-4111-8111-111111111111',
  roleType: 'landlord',
  roles: ['landlord'],
};

const OTHER_LANDLORD: AuthenticatedUser = {
  userId: '99',
  sessionId: '22222222-2222-4222-8222-222222222222',
  roleType: 'landlord',
  roles: ['landlord'],
};

const ADMIN: AuthenticatedUser = {
  userId: '1',
  sessionId: '33333333-3333-4333-8333-333333333333',
  roleType: 'admin',
  roles: ['admin'],
};

const STAFF: AuthenticatedUser = {
  userId: '2',
  sessionId: '44444444-4444-4444-8444-444444444444',
  roleType: 'staff',
  roles: ['staff'],
};

const FILE: MulterUploadedFile = {
  fieldname: 'files',
  originalname: 'room.jpg',
  encoding: '7bit',
  mimetype: 'image/jpeg',
  size: 3,
  buffer: Buffer.from('abc'),
};

function apartmentRecord(
  overrides: Partial<ApartmentRecord> = {},
): ApartmentRecord {
  const ts = new Date('2026-12-01T10:00:00.000Z');
  return {
    id: 50n,
    landlord_id: 10n,
    neighborhood: 'Maadi',
    city: 'Cairo',
    street_address: '12 Nile St',
    latitude: new Prisma.Decimal('30.04440000'),
    longitude: new Prisma.Decimal('31.23570000'),
    floor_number: 3,
    total_area_m2: new Prisma.Decimal('120.50'),
    bedroom_count: 2,
    bathroom_count: 1,
    furnished: true,
    rating: new Prisma.Decimal('4.50'),
    created_at: ts,
    updated_at: ts,
    ...overrides,
  };
}

function createSut() {
  const repositoryMock = {
    findAmenities: vi.fn(),
    findAmenityById: vi.fn(),
    createAmenity: vi.fn(),
    updateAmenity: vi.fn(),
    deleteAmenity: vi.fn(),
    createApartment: vi.fn(),
    findLandlordApartmentsKeyset: vi.fn(),
    findAllApartmentsKeyset: vi.fn(),
    findApartmentAccessInfo: vi.fn(),
    apartmentExists: vi.fn(),
    findApartmentDetailById: vi.fn(),
    countApartmentRooms: vi.fn(),
    updateApartment: vi.fn(),
    deleteApartment: vi.fn(),
    findRoomsByApartmentId: vi.fn(),
    findRoomByKey: vi.fn(),
    createRoom: vi.fn(),
    updateRoom: vi.fn(),
    hasActiveListingForRoom: vi.fn(),
    deleteRoom: vi.fn(),
    findApartmentAmenities: vi.fn(),
    replaceApartmentAmenities: vi.fn(),
    upsertApartmentAmenity: vi.fn(),
    updateApartmentAmenity: vi.fn(),
    deleteApartmentAmenity: vi.fn(),
    findApartmentPhotos: vi.fn(),
    findNextApartmentPhotoDisplayOrder: vi.fn(),
    createApartmentPhotos: vi.fn(),
    reorderApartmentPhotos: vi.fn(),
    updateApartmentPhoto: vi.fn(),
    deleteApartmentPhoto: vi.fn(),
  };
  const cloudinaryMock = {
    uploadImages: vi.fn(),
    deleteImage: vi.fn(),
    deleteImages: vi.fn(),
  };
  const log = vi.fn();
  const warn = vi.fn();
  const logger = { log, warn } as unknown as Logger;

  const service = new InventoryService(
    repositoryMock as unknown as InventoryRepository,
    cloudinaryMock as unknown as CloudinaryService,
    logger,
  );

  return { service, repositoryMock, cloudinaryMock, log, warn };
}

describe('InventoryService', () => {
  it('enforces admin role on catalog mutations and maps amenity responses', async () => {
    const { service, repositoryMock } = createSut();
    const ts = new Date('2026-12-01T10:00:00.000Z');
    repositoryMock.createAmenity.mockResolvedValue({
      id: 7n,
      name: 'Wi-Fi',
      category: 'connectivity',
      created_at: ts,
      updated_at: ts,
    });

    await expect(
      service.createAmenity(LANDLORD, { name: 'Wi-Fi' }),
    ).rejects.toMatchObject({
      code: 'INSUFFICIENT_ROLE',
      category: 'FORBIDDEN',
    });

    const created = await service.createAmenity(ADMIN, {
      name: 'Wi-Fi',
      category: 'connectivity',
    });
    expect(created).toEqual({
      amenity_id: '7',
      name: 'Wi-Fi',
      category: 'connectivity',
      created_at: '2026-12-01T10:00:00.000Z',
      updated_at: '2026-12-01T10:00:00.000Z',
    });
  });

  it('creates apartments for landlords and converts Decimal/BigInt fields cleanly', async () => {
    const { service, repositoryMock } = createSut();
    repositoryMock.createApartment.mockResolvedValue(apartmentRecord());

    const result = await service.createApartment(LANDLORD, {
      neighborhood: 'Maadi',
      city: 'Cairo',
      street_address: '12 Nile St',
      latitude: 30.0444,
      longitude: 31.2357,
      floor_number: 3,
      total_area_m2: 120.5,
      bedroom_count: 2,
      bathroom_count: 1,
      furnished: true,
    });

    expect(result).toMatchObject({
      apartment_id: '50',
      landlord_id: '10',
      latitude: 30.0444,
      longitude: 31.2357,
      total_area_m2: 120.5,
      rating: 4.5,
    });
  });

  it('enforces apartment ownership on writes, allows staff reads, and blocks lowering bedroom_count below existing rooms', async () => {
    const { service, repositoryMock } = createSut();
    repositoryMock.findApartmentAccessInfo.mockResolvedValue({
      id: 50n,
      landlord_id: 10n,
    });

    await expect(
      service.updateApartment(OTHER_LANDLORD, '50', { city: 'Giza' }),
    ).rejects.toMatchObject({
      code: 'APARTMENT_ACCESS_DENIED',
      category: 'FORBIDDEN',
    });

    await expect(service.deleteApartment(STAFF, '50')).rejects.toMatchObject({
      code: 'APARTMENT_ACCESS_DENIED',
      category: 'FORBIDDEN',
    });

    repositoryMock.countApartmentRooms.mockResolvedValue(3);
    await expect(
      service.updateApartment(LANDLORD, '50', { bedroom_count: 2 }),
    ).rejects.toMatchObject({
      code: 'BEDROOM_COUNT_BELOW_EXISTING_ROOMS',
      category: 'UNPROCESSABLE',
    });
  });

  it('blocks deleting a room targeted by an active listing with 422 UNPROCESSABLE', async () => {
    const { service, repositoryMock } = createSut();
    repositoryMock.findApartmentAccessInfo.mockResolvedValue({
      id: 50n,
      landlord_id: 10n,
    });
    repositoryMock.hasActiveListingForRoom.mockResolvedValue(true);

    await expect(service.deleteRoom(LANDLORD, '50', 1)).rejects.toMatchObject({
      code: 'ROOM_HAS_ACTIVE_LISTING',
      category: 'UNPROCESSABLE',
    });
    expect(repositoryMock.deleteRoom).not.toHaveBeenCalled();
  });

  it('uploads apartment photos to Cloudinary, rolls back on DB error, and cleans up best-effort on delete', async () => {
    const { service, repositoryMock, cloudinaryMock, warn } = createSut();
    repositoryMock.findApartmentAccessInfo.mockResolvedValue({
      id: 50n,
      landlord_id: 10n,
    });
    repositoryMock.findNextApartmentPhotoDisplayOrder.mockResolvedValue(2);
    cloudinaryMock.uploadImages.mockResolvedValue([
      {
        public_id: 'nuzulna/apartments/50/apt_1',
        url: 'https://cdn.example/apt_1.webp',
        width: 800,
        height: 600,
        format: 'webp',
        bytes: 1234,
      },
    ]);
    repositoryMock.createApartmentPhotos.mockRejectedValueOnce(
      new Error('DB write failed'),
    );
    cloudinaryMock.deleteImage.mockResolvedValue({
      public_id: 'nuzulna/apartments/50/apt_1',
      deleted: true,
      result: 'ok',
    });

    await expect(
      service.uploadApartmentPhotos(LANDLORD, '50', [FILE], {}),
    ).rejects.toThrow('DB write failed');
    expect(cloudinaryMock.deleteImage).toHaveBeenCalledWith({
      publicId: 'nuzulna/apartments/50/apt_1',
      invalidate: true,
    });

    repositoryMock.deleteApartmentPhoto.mockResolvedValue({
      id: 8n,
      public_id: 'nuzulna/apartments/50/apt_1',
    });
    cloudinaryMock.deleteImage.mockRejectedValueOnce(new Error('CDN timeout'));

    await expect(
      service.deleteApartmentPhoto(LANDLORD, '50', '8'),
    ).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalled();
  });

  it('cleans up photo and tour assets in batches when deleting an apartment', async () => {
    const { service, repositoryMock, cloudinaryMock, warn } = createSut();
    repositoryMock.findApartmentAccessInfo.mockResolvedValue({
      id: 50n,
      landlord_id: 10n,
    });

    // 1. 101 unique assets (plus a duplicate and blank) -> chunked into [100, 1]
    const manyIds = Array.from(
      { length: 101 },
      (_, idx) => `nuzulna/apartments/50/img_${idx + 1}`,
    );
    repositoryMock.deleteApartment.mockResolvedValueOnce({
      public_ids: [...manyIds, manyIds[0]!, '   '],
    });
    cloudinaryMock.deleteImages.mockResolvedValueOnce({ items: [] });
    cloudinaryMock.deleteImage.mockResolvedValueOnce({
      public_id: manyIds[100]!,
      deleted: true,
      result: 'ok',
    });

    await expect(
      service.deleteApartment(LANDLORD, '50'),
    ).resolves.toBeUndefined();
    expect(cloudinaryMock.deleteImages).toHaveBeenCalledTimes(1);
    expect(cloudinaryMock.deleteImages).toHaveBeenCalledWith(
      manyIds.slice(0, 100),
      { invalidate: true },
    );
    expect(cloudinaryMock.deleteImage).toHaveBeenCalledWith({
      publicId: manyIds[100],
      invalidate: true,
    });

    // 2. Best-effort cleanup: Cloudinary failure after DB delete logs warning without failing
    repositoryMock.deleteApartment.mockResolvedValueOnce({
      public_ids: [
        'nuzulna/apartments/50/apt_1',
        'nuzulna/apartments/50/tour/pano_1',
      ],
    });
    cloudinaryMock.deleteImages.mockRejectedValueOnce(new Error('CDN timeout'));

    await expect(
      service.deleteApartment(LANDLORD, '50'),
    ).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalled();

    // 3. Conflict / failure during DB delete must NOT clean up Cloudinary assets
    vi.clearAllMocks();
    repositoryMock.findApartmentAccessInfo.mockResolvedValue({
      id: 50n,
      landlord_id: 10n,
    });
    repositoryMock.deleteApartment.mockRejectedValueOnce(
      DomainError.conflict(
        'RESOURCE_HAS_ACTIVE_CONTRACTS',
        'Cannot delete apartment while contracts exist.',
      ),
    );

    await expect(service.deleteApartment(LANDLORD, '50')).rejects.toMatchObject(
      {
        code: 'RESOURCE_HAS_ACTIVE_CONTRACTS',
        category: 'CONFLICT',
      },
    );
    expect(cloudinaryMock.deleteImage).not.toHaveBeenCalled();
    expect(cloudinaryMock.deleteImages).not.toHaveBeenCalled();
  });

  it('verifies landlord apartment ownership for PropertiesFacade', async () => {
    const { service, repositoryMock } = createSut();

    repositoryMock.findApartmentAccessInfo
      .mockResolvedValueOnce({ id: 50n, landlord_id: 10n })
      .mockResolvedValueOnce({ id: 50n, landlord_id: 10n })
      .mockResolvedValueOnce(null);

    await expect(
      service.verifyLandlordOwnsApartmentForFacade('10', '50'),
    ).resolves.toBe(true);
    await expect(
      service.verifyLandlordOwnsApartmentForFacade('99', '50'),
    ).resolves.toBe(false);
    await expect(
      service.verifyLandlordOwnsApartmentForFacade('10', '999'),
    ).resolves.toBe(false);
    await expect(
      service.verifyLandlordOwnsApartmentForFacade('abc', '50'),
    ).rejects.toMatchObject({
      code: 'INVALID_ID',
      category: 'VALIDATION',
    });
  });

  it('verifies apartment existence and validates apartmentId for PropertiesFacade', async () => {
    const { service, repositoryMock } = createSut();

    repositoryMock.apartmentExists
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false);

    await expect(service.verifyApartmentExistsForFacade('50')).resolves.toBe(
      true,
    );
    expect(repositoryMock.apartmentExists).toHaveBeenCalledWith(50n);

    await expect(service.verifyApartmentExistsForFacade('999')).resolves.toBe(
      false,
    );
    expect(repositoryMock.apartmentExists).toHaveBeenCalledWith(999n);

    await expect(
      service.verifyApartmentExistsForFacade('0'),
    ).rejects.toMatchObject({
      code: 'INVALID_ID',
      category: 'VALIDATION',
    });
    await expect(
      service.verifyApartmentExistsForFacade('abc'),
    ).rejects.toMatchObject({
      code: 'INVALID_ID',
      category: 'VALIDATION',
    });
    expect(repositoryMock.apartmentExists).toHaveBeenCalledTimes(2);
  });
});
