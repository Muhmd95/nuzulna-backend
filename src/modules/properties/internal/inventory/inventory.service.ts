import { Inject, Injectable } from '@nestjs/common';
import { Logger } from 'nestjs-pino';
import type { Prisma } from '../../../../generated/prisma/client.js';
import { CloudinaryService } from '../../../../platform/cloudinary/cloudinary.service.js';
import {
  MAX_BATCH_DELETE_ASSETS,
  type MulterUploadedFile,
} from '../../../../platform/cloudinary/cloudinary.types.js';
import { DomainError } from '../../../../shared/errors/index.js';
import type {
  AuthenticatedUser,
  AuthUserRole,
} from '../../../identity/public/auth.types.js';
import {
  AmenityResponseDto,
  ApartmentAmenityResponseDto,
  ApartmentDetailResponseDto,
  ApartmentPhotoResponseDto,
  ApartmentResponseDto,
  CreateAmenityDto,
  CreateApartmentDto,
  CreateRoomDto,
  ListAmenitiesQueryDto,
  ListAmenitiesResponseDto,
  ListApartmentAmenitiesResponseDto,
  ListApartmentPhotosResponseDto,
  ListApartmentsQueryDto,
  ListApartmentsResponseDto,
  ListMyApartmentsQueryDto,
  ListRoomsResponseDto,
  ReorderApartmentPhotosDto,
  ReplaceApartmentAmenitiesDto,
  RoomResponseDto,
  UpdateAmenityDto,
  UpdateApartmentAmenityDto,
  UpdateApartmentDto,
  UpdateApartmentPhotoDto,
  UpdateRoomDto,
  UploadApartmentPhotosBodyDto,
  UpsertApartmentAmenityDto,
} from './dto/inventory.dto.js';
import { InventoryRepository } from './inventory.repository.js';
import type {
  AmenityRecord,
  ApartmentAccessMode,
  ApartmentAmenityWithCatalogRecord,
  ApartmentDetailRecord,
  ApartmentPhotoRecord,
  ApartmentRecord,
  KeysetCursorInput,
  RoomRecord,
} from './inventory.types.js';

@Injectable()
export class InventoryService {
  constructor(
    @Inject(InventoryRepository)
    private readonly repository: InventoryRepository,
    @Inject(CloudinaryService)
    private readonly cloudinary: CloudinaryService,
    @Inject(Logger)
    private readonly logger: Logger,
  ) {}

  async listAmenities(
    query: ListAmenitiesQueryDto,
  ): Promise<ListAmenitiesResponseDto> {
    const cursor = parseKeysetCursor(query);

    const page = await this.repository.findAmenities({
      name: query.name,
      category: query.category,
      cursor,
      limit: query.limit,
    });

    return ListAmenitiesResponseDto.create({
      items: page.items.map(toAmenityDto),
      next_cursor: toNextCursorDto(page.nextCursor),
      has_more: page.nextCursor !== null,
    } satisfies ListAmenitiesResponseDto);
  }

  async getAmenityById(amenityIdRaw: string): Promise<AmenityResponseDto> {
    const amenityId = parseBigIntId(amenityIdRaw, 'amenityId');
    const amenity = await this.repository.findAmenityById(amenityId);
    if (!amenity) {
      throw DomainError.notFound('AMENITY_NOT_FOUND', 'Amenity not found.');
    }
    return toAmenityDto(amenity);
  }

  async createAmenity(
    user: AuthenticatedUser,
    dto: CreateAmenityDto,
  ): Promise<AmenityResponseDto> {
    const adminId = assertRole(user, ['admin']);
    const created = await this.repository.createAmenity({
      name: dto.name,
      category: dto.category,
    });

    this.logger.log(
      { adminId: adminId.toString(), amenityId: created.id.toString() },
      'Catalog amenity created',
    );
    return toAmenityDto(created);
  }

  async updateAmenity(
    user: AuthenticatedUser,
    amenityIdRaw: string,
    dto: UpdateAmenityDto,
  ): Promise<AmenityResponseDto> {
    const adminId = assertRole(user, ['admin']);
    const amenityId = parseBigIntId(amenityIdRaw, 'amenityId');
    const updated = await this.repository.updateAmenity({
      amenityId,
      name: dto.name,
      category: dto.category,
    });

    this.logger.log(
      { adminId: adminId.toString(), amenityId: updated.id.toString() },
      'Catalog amenity updated',
    );
    return toAmenityDto(updated);
  }

  async deleteAmenity(
    user: AuthenticatedUser,
    amenityIdRaw: string,
  ): Promise<void> {
    const adminId = assertRole(user, ['admin']);
    const amenityId = parseBigIntId(amenityIdRaw, 'amenityId');
    await this.repository.deleteAmenity(amenityId);

    this.logger.log(
      { adminId: adminId.toString(), amenityId: amenityIdRaw },
      'Catalog amenity deleted',
    );
  }

  async verifyLandlordOwnsApartmentForFacade(
    landlordIdRaw: string,
    apartmentIdRaw: string,
  ): Promise<boolean> {
    const landlordId = parseBigIntId(landlordIdRaw, 'landlordId');
    const apartmentId = parseBigIntId(apartmentIdRaw, 'apartmentId');
    const apartment =
      await this.repository.findApartmentAccessInfo(apartmentId);

    return apartment !== null && apartment.landlord_id === landlordId;
  }

  async verifyApartmentExistsForFacade(
    apartmentIdRaw: string,
  ): Promise<boolean> {
    const apartmentId = parseBigIntId(apartmentIdRaw, 'apartmentId');
    return this.repository.apartmentExists(apartmentId);
  }

  // =========================================================
  // Apartments
  // =========================================================

  async createApartment(
    user: AuthenticatedUser,
    dto: CreateApartmentDto,
  ): Promise<ApartmentResponseDto> {
    const landlordId = assertRole(user, ['landlord']);
    const created = await this.repository.createApartment({
      landlordId,
      neighborhood: dto.neighborhood,
      city: dto.city,
      streetAddress: dto.street_address,
      latitude: dto.latitude,
      longitude: dto.longitude,
      floorNumber: dto.floor_number,
      totalAreaM2: dto.total_area_m2,
      bedroomCount: dto.bedroom_count,
      bathroomCount: dto.bathroom_count,
      furnished: dto.furnished,
    });

    this.logger.log(
      {
        landlordId: landlordId.toString(),
        apartmentId: created.id.toString(),
      },
      'Apartment created',
    );
    return toApartmentDto(created);
  }

  async listMyApartments(
    user: AuthenticatedUser,
    query: ListMyApartmentsQueryDto,
  ): Promise<ListApartmentsResponseDto> {
    const landlordId = assertRole(user, ['landlord']);
    const cursor = parseKeysetCursor(query);

    const page = await this.repository.findLandlordApartmentsKeyset({
      landlordId,
      city: query.city,
      neighborhood: query.neighborhood,
      furnished: query.furnished,
      cursor,
      limit: query.limit,
    });

    return ListApartmentsResponseDto.create({
      items: page.items.map(toApartmentDto),
      next_cursor: toNextCursorDto(page.nextCursor),
      has_more: page.nextCursor !== null,
    } satisfies ListApartmentsResponseDto);
  }

  async listAllApartments(
    user: AuthenticatedUser,
    query: ListApartmentsQueryDto,
  ): Promise<ListApartmentsResponseDto> {
    assertRole(user, ['staff', 'moderator', 'admin']);
    const cursor = parseKeysetCursor(query);
    const landlordId =
      query.landlord_id !== undefined
        ? parseBigIntId(query.landlord_id, 'landlord_id')
        : undefined;

    const page = await this.repository.findAllApartmentsKeyset({
      landlordId,
      city: query.city,
      neighborhood: query.neighborhood,
      furnished: query.furnished,
      createdFrom:
        query.created_from !== undefined
          ? new Date(query.created_from)
          : undefined,
      createdTo:
        query.created_to !== undefined ? new Date(query.created_to) : undefined,
      cursor,
      limit: query.limit,
    });

    return ListApartmentsResponseDto.create({
      items: page.items.map(toApartmentDto),
      next_cursor: toNextCursorDto(page.nextCursor),
      has_more: page.nextCursor !== null,
    } satisfies ListApartmentsResponseDto);
  }

  async getApartmentById(
    user: AuthenticatedUser,
    apartmentIdRaw: string,
  ): Promise<ApartmentDetailResponseDto> {
    const apartmentId = parseBigIntId(apartmentIdRaw, 'apartmentId');
    await this.assertApartmentAccess(apartmentId, user, 'read');

    const apartment =
      await this.repository.findApartmentDetailById(apartmentId);
    if (!apartment) {
      throw DomainError.notFound('APARTMENT_NOT_FOUND', 'Apartment not found.');
    }

    return toApartmentDetailDto(apartment);
  }

  async updateApartment(
    user: AuthenticatedUser,
    apartmentIdRaw: string,
    dto: UpdateApartmentDto,
  ): Promise<ApartmentResponseDto> {
    const apartmentId = parseBigIntId(apartmentIdRaw, 'apartmentId');
    const actorId = await this.assertApartmentAccess(
      apartmentId,
      user,
      'write',
    );

    if (dto.bedroom_count !== undefined) {
      const existingRoomsCount =
        await this.repository.countApartmentRooms(apartmentId);
      if (dto.bedroom_count < existingRoomsCount) {
        throw DomainError.unprocessable(
          'BEDROOM_COUNT_BELOW_EXISTING_ROOMS',
          `bedroom_count (${dto.bedroom_count}) cannot be less than existing rooms count (${existingRoomsCount}).`,
          { existing_rooms_count: existingRoomsCount },
        );
      }
    }

    const updated = await this.repository.updateApartment({
      apartmentId,
      neighborhood: dto.neighborhood,
      city: dto.city,
      streetAddress: dto.street_address,
      latitude: dto.latitude,
      longitude: dto.longitude,
      floorNumber: dto.floor_number,
      totalAreaM2: dto.total_area_m2,
      bedroomCount: dto.bedroom_count,
      bathroomCount: dto.bathroom_count,
      furnished: dto.furnished,
    });

    this.logger.log(
      { actorId: actorId.toString(), apartmentId: apartmentIdRaw },
      'Apartment updated',
    );
    return toApartmentDto(updated);
  }

  async deleteApartment(
    user: AuthenticatedUser,
    apartmentIdRaw: string,
  ): Promise<void> {
    const apartmentId = parseBigIntId(apartmentIdRaw, 'apartmentId');
    const actorId = await this.assertApartmentAccess(
      apartmentId,
      user,
      'write',
    );

    const deleted = await this.repository.deleteApartment(apartmentId);
    await this.cleanupCloudinaryAssets(deleted.public_ids);

    this.logger.log(
      {
        actorId: actorId.toString(),
        apartmentId: apartmentIdRaw,
        cleanedAssetsCount: deleted.public_ids.length,
      },
      'Apartment deleted',
    );
  }

  // =========================================================
  // Private Rooms
  // =========================================================

  async listRooms(
    user: AuthenticatedUser,
    apartmentIdRaw: string,
  ): Promise<ListRoomsResponseDto> {
    const apartmentId = parseBigIntId(apartmentIdRaw, 'apartmentId');
    await this.assertApartmentAccess(apartmentId, user, 'read');

    const rooms = await this.repository.findRoomsByApartmentId(apartmentId);

    return ListRoomsResponseDto.create({
      items: rooms.map(toRoomDto),
    } satisfies ListRoomsResponseDto);
  }

  async getRoomByNumber(
    user: AuthenticatedUser,
    apartmentIdRaw: string,
    roomNumber: number,
  ): Promise<RoomResponseDto> {
    const apartmentId = parseBigIntId(apartmentIdRaw, 'apartmentId');
    await this.assertApartmentAccess(apartmentId, user, 'read');

    const room = await this.repository.findRoomByKey({
      apartmentId,
      roomNumber,
    });
    if (!room) {
      throw DomainError.notFound('ROOM_NOT_FOUND', 'Room not found.');
    }

    return toRoomDto(room);
  }

  async createRoom(
    user: AuthenticatedUser,
    apartmentIdRaw: string,
    dto: CreateRoomDto,
  ): Promise<RoomResponseDto> {
    const apartmentId = parseBigIntId(apartmentIdRaw, 'apartmentId');
    const actorId = await this.assertApartmentAccess(
      apartmentId,
      user,
      'write',
    );

    const created = await this.repository.createRoom({
      apartmentId,
      roomNumber: dto.room_number,
      areaM2: dto.area_m2,
      hasPrivateBathroom: dto.has_private_bathroom,
      furnished: dto.furnished,
      description: dto.description,
    });

    this.logger.log(
      {
        actorId: actorId.toString(),
        apartmentId: apartmentIdRaw,
        roomNumber: dto.room_number,
      },
      'Private room created',
    );
    return toRoomDto(created);
  }

  async updateRoom(
    user: AuthenticatedUser,
    apartmentIdRaw: string,
    roomNumber: number,
    dto: UpdateRoomDto,
  ): Promise<RoomResponseDto> {
    const apartmentId = parseBigIntId(apartmentIdRaw, 'apartmentId');
    const actorId = await this.assertApartmentAccess(
      apartmentId,
      user,
      'write',
    );

    const updated = await this.repository.updateRoom({
      apartmentId,
      roomNumber,
      areaM2: dto.area_m2,
      hasPrivateBathroom: dto.has_private_bathroom,
      furnished: dto.furnished,
      description: dto.description,
    });

    this.logger.log(
      {
        actorId: actorId.toString(),
        apartmentId: apartmentIdRaw,
        roomNumber,
      },
      'Private room updated',
    );
    return toRoomDto(updated);
  }

  async deleteRoom(
    user: AuthenticatedUser,
    apartmentIdRaw: string,
    roomNumber: number,
  ): Promise<void> {
    const apartmentId = parseBigIntId(apartmentIdRaw, 'apartmentId');
    const actorId = await this.assertApartmentAccess(
      apartmentId,
      user,
      'write',
    );

    const hasActiveListing = await this.repository.hasActiveListingForRoom({
      apartmentId,
      roomNumber,
    });
    if (hasActiveListing) {
      throw DomainError.unprocessable(
        'ROOM_HAS_ACTIVE_LISTING',
        'Cannot delete a room targeted by a published or paused listing.',
      );
    }

    await this.repository.deleteRoom({ apartmentId, roomNumber });

    this.logger.log(
      {
        actorId: actorId.toString(),
        apartmentId: apartmentIdRaw,
        roomNumber,
      },
      'Private room deleted',
    );
  }

  // =========================================================
  // Apartment Amenities
  // =========================================================

  async listApartmentAmenities(
    user: AuthenticatedUser,
    apartmentIdRaw: string,
  ): Promise<ListApartmentAmenitiesResponseDto> {
    const apartmentId = parseBigIntId(apartmentIdRaw, 'apartmentId');
    await this.assertApartmentAccess(apartmentId, user, 'read');

    const rows = await this.repository.findApartmentAmenities(apartmentId);

    return ListApartmentAmenitiesResponseDto.create({
      items: rows.map(toApartmentAmenityItem),
    } satisfies ListApartmentAmenitiesResponseDto);
  }

  async replaceApartmentAmenities(
    user: AuthenticatedUser,
    apartmentIdRaw: string,
    dto: ReplaceApartmentAmenitiesDto,
  ): Promise<ListApartmentAmenitiesResponseDto> {
    const apartmentId = parseBigIntId(apartmentIdRaw, 'apartmentId');
    const actorId = await this.assertApartmentAccess(
      apartmentId,
      user,
      'write',
    );

    const rows = await this.repository.replaceApartmentAmenities({
      apartmentId,
      items: dto.items.map((item) => ({
        amenityId: parseBigIntId(item.amenity_id, 'amenity_id'),
        quantity: item.quantity,
      })),
    });

    this.logger.log(
      {
        actorId: actorId.toString(),
        apartmentId: apartmentIdRaw,
        count: rows.length,
      },
      'Apartment amenities replaced',
    );
    return ListApartmentAmenitiesResponseDto.create({
      items: rows.map(toApartmentAmenityItem),
    } satisfies ListApartmentAmenitiesResponseDto);
  }

  async upsertApartmentAmenity(
    user: AuthenticatedUser,
    apartmentIdRaw: string,
    amenityIdRaw: string,
    dto: UpsertApartmentAmenityDto,
  ): Promise<ApartmentAmenityResponseDto> {
    const apartmentId = parseBigIntId(apartmentIdRaw, 'apartmentId');
    const amenityId = parseBigIntId(amenityIdRaw, 'amenityId');
    const actorId = await this.assertApartmentAccess(
      apartmentId,
      user,
      'write',
    );

    const saved = await this.repository.upsertApartmentAmenity({
      apartmentId,
      amenityId,
      quantity: dto.quantity,
    });

    this.logger.log(
      {
        actorId: actorId.toString(),
        apartmentId: apartmentIdRaw,
        amenityId: amenityIdRaw,
        quantity: dto.quantity,
      },
      'Apartment amenity upserted',
    );
    return toApartmentAmenityResponse(saved);
  }

  async updateApartmentAmenity(
    user: AuthenticatedUser,
    apartmentIdRaw: string,
    amenityIdRaw: string,
    dto: UpdateApartmentAmenityDto,
  ): Promise<ApartmentAmenityResponseDto> {
    const apartmentId = parseBigIntId(apartmentIdRaw, 'apartmentId');
    const amenityId = parseBigIntId(amenityIdRaw, 'amenityId');
    const actorId = await this.assertApartmentAccess(
      apartmentId,
      user,
      'write',
    );

    const updated = await this.repository.updateApartmentAmenity({
      apartmentId,
      amenityId,
      quantity: dto.quantity,
    });

    this.logger.log(
      {
        actorId: actorId.toString(),
        apartmentId: apartmentIdRaw,
        amenityId: amenityIdRaw,
        quantity: dto.quantity,
      },
      'Apartment amenity quantity updated',
    );
    return toApartmentAmenityResponse(updated);
  }

  async deleteApartmentAmenity(
    user: AuthenticatedUser,
    apartmentIdRaw: string,
    amenityIdRaw: string,
  ): Promise<void> {
    const apartmentId = parseBigIntId(apartmentIdRaw, 'apartmentId');
    const amenityId = parseBigIntId(amenityIdRaw, 'amenityId');
    const actorId = await this.assertApartmentAccess(
      apartmentId,
      user,
      'write',
    );

    await this.repository.deleteApartmentAmenity({ apartmentId, amenityId });

    this.logger.log(
      {
        actorId: actorId.toString(),
        apartmentId: apartmentIdRaw,
        amenityId: amenityIdRaw,
      },
      'Apartment amenity deleted',
    );
  }

  // =========================================================
  // Apartment Photos
  // =========================================================

  async listApartmentPhotos(
    user: AuthenticatedUser,
    apartmentIdRaw: string,
  ): Promise<ListApartmentPhotosResponseDto> {
    const apartmentId = parseBigIntId(apartmentIdRaw, 'apartmentId');
    await this.assertApartmentAccess(apartmentId, user, 'read');

    const photos = await this.repository.findApartmentPhotos(apartmentId);

    return ListApartmentPhotosResponseDto.create({
      items: photos.map(toApartmentPhotoDto),
    } satisfies ListApartmentPhotosResponseDto);
  }

  async uploadApartmentPhotos(
    user: AuthenticatedUser,
    apartmentIdRaw: string,
    files: readonly MulterUploadedFile[] | undefined,
    dto: UploadApartmentPhotosBodyDto,
  ): Promise<ListApartmentPhotosResponseDto> {
    const apartmentId = parseBigIntId(apartmentIdRaw, 'apartmentId');
    const actorId = await this.assertApartmentAccess(
      apartmentId,
      user,
      'write',
    );

    const startOrder =
      dto.display_order ??
      (await this.repository.findNextApartmentPhotoDisplayOrder(apartmentId));

    const uploaded = await this.cloudinary.uploadImages(files, {
      folder: `apartments/${apartmentIdRaw}`,
      publicIdPrefix: 'apt',
    });

    let created: readonly ApartmentPhotoRecord[];
    try {
      created = await this.repository.createApartmentPhotos({
        apartmentId,
        items: uploaded.map((item, index) => ({
          photoUrl: item.url,
          publicId: item.public_id,
          caption: dto.caption,
          displayOrder: startOrder + index,
        })),
      });
    } catch (error: unknown) {
      await this.cleanupCloudinaryAssets(
        uploaded.map((item) => item.public_id),
      );
      throw error;
    }

    this.logger.log(
      {
        actorId: actorId.toString(),
        apartmentId: apartmentIdRaw,
        count: created.length,
      },
      'Apartment photos uploaded',
    );
    return ListApartmentPhotosResponseDto.create({
      items: created.map(toApartmentPhotoDto),
    } satisfies ListApartmentPhotosResponseDto);
  }

  async reorderApartmentPhotos(
    user: AuthenticatedUser,
    apartmentIdRaw: string,
    dto: ReorderApartmentPhotosDto,
  ): Promise<ListApartmentPhotosResponseDto> {
    const apartmentId = parseBigIntId(apartmentIdRaw, 'apartmentId');
    const actorId = await this.assertApartmentAccess(
      apartmentId,
      user,
      'write',
    );

    const reordered = await this.repository.reorderApartmentPhotos({
      apartmentId,
      items: dto.items.map((item) => ({
        photoId: parseBigIntId(item.photo_id, 'photo_id'),
        displayOrder: item.display_order,
      })),
    });

    this.logger.log(
      {
        actorId: actorId.toString(),
        apartmentId: apartmentIdRaw,
        count: dto.items.length,
      },
      'Apartment photos reordered',
    );
    return ListApartmentPhotosResponseDto.create({
      items: reordered.map(toApartmentPhotoDto),
    } satisfies ListApartmentPhotosResponseDto);
  }

  async updateApartmentPhoto(
    user: AuthenticatedUser,
    apartmentIdRaw: string,
    photoIdRaw: string,
    dto: UpdateApartmentPhotoDto,
  ): Promise<ApartmentPhotoResponseDto> {
    const apartmentId = parseBigIntId(apartmentIdRaw, 'apartmentId');
    const photoId = parseBigIntId(photoIdRaw, 'photoId');
    const actorId = await this.assertApartmentAccess(
      apartmentId,
      user,
      'write',
    );

    const updated = await this.repository.updateApartmentPhoto({
      apartmentId,
      photoId,
      caption: dto.caption,
      displayOrder: dto.display_order,
    });

    this.logger.log(
      {
        actorId: actorId.toString(),
        apartmentId: apartmentIdRaw,
        photoId: photoIdRaw,
      },
      'Apartment photo updated',
    );
    return toApartmentPhotoDto(updated);
  }

  async deleteApartmentPhoto(
    user: AuthenticatedUser,
    apartmentIdRaw: string,
    photoIdRaw: string,
  ): Promise<void> {
    const apartmentId = parseBigIntId(apartmentIdRaw, 'apartmentId');
    const photoId = parseBigIntId(photoIdRaw, 'photoId');
    const actorId = await this.assertApartmentAccess(
      apartmentId,
      user,
      'write',
    );

    const deleted = await this.repository.deleteApartmentPhoto({
      apartmentId,
      photoId,
    });

    if (deleted.public_id) {
      await this.cleanupCloudinaryAssets([deleted.public_id]);
    }

    this.logger.log(
      {
        actorId: actorId.toString(),
        apartmentId: apartmentIdRaw,
        photoId: photoIdRaw,
      },
      'Apartment photo deleted',
    );
  }

  private async cleanupCloudinaryAssets(
    publicIds: readonly string[],
  ): Promise<void> {
    const uniquePublicIds = Array.from(
      new Set(
        publicIds
          .map((publicId) => publicId.trim())
          .filter((publicId) => publicId.length > 0),
      ),
    );
    if (uniquePublicIds.length === 0) {
      return;
    }

    for (
      let offset = 0;
      offset < uniquePublicIds.length;
      offset += MAX_BATCH_DELETE_ASSETS
    ) {
      const batch = uniquePublicIds.slice(
        offset,
        offset + MAX_BATCH_DELETE_ASSETS,
      );
      try {
        if (batch.length === 1 && batch[0]) {
          await this.cloudinary.deleteImage({
            publicId: batch[0],
            invalidate: true,
          });
        } else {
          await this.cloudinary.deleteImages(batch, { invalidate: true });
        }
      } catch (error: unknown) {
        // The database transaction is already consistent; a remote orphan is preferable
        // to failing the HTTP request on cleanup.
        this.logger.warn(
          { err: error, publicIds: batch },
          'Failed to clean up Cloudinary apartment asset(s)',
        );
      }
    }
  }

  private async assertApartmentAccess(
    apartmentId: bigint,
    user: AuthenticatedUser,
    mode: ApartmentAccessMode,
  ): Promise<bigint> {
    const callerId = parseBigIntUserId(user.userId);
    const apartment =
      await this.repository.findApartmentAccessInfo(apartmentId);

    if (!apartment) {
      throw DomainError.notFound('APARTMENT_NOT_FOUND', 'Apartment not found.');
    }

    const isOwner = apartment.landlord_id === callerId;
    const allowedRoles: readonly AuthUserRole[] =
      mode === 'read' ? ['staff', 'moderator', 'admin'] : ['admin'];

    if (!isOwner && !hasAnyRole(user, allowedRoles)) {
      throw DomainError.forbidden(
        'APARTMENT_ACCESS_DENIED',
        'You do not have permission to access this apartment.',
      );
    }

    return callerId;
  }
}

function parseBigIntUserId(userId: string): bigint {
  return BigInt(userId);
}

function parseBigIntId(raw: string, fieldName: string): bigint {
  if (!/^[1-9]\d*$/.test(raw)) {
    throw DomainError.validation(
      'INVALID_ID',
      `${fieldName} must be a positive integer string.`,
      { field: fieldName },
    );
  }
  return BigInt(raw);
}

function hasAnyRole(
  user: AuthenticatedUser,
  allowedRoles: readonly AuthUserRole[],
): boolean {
  return (
    allowedRoles.includes(user.roleType) ||
    user.roles.some((role) => allowedRoles.includes(role))
  );
}

function assertRole(
  user: AuthenticatedUser,
  allowedRoles: readonly AuthUserRole[],
): bigint {
  const callerId = parseBigIntUserId(user.userId);

  if (!hasAnyRole(user, allowedRoles)) {
    throw DomainError.forbidden(
      'INSUFFICIENT_ROLE',
      'You do not have permission to perform this action.',
    );
  }

  return callerId;
}

function parseKeysetCursor(query: {
  readonly after_created_at?: string | undefined;
  readonly after_id?: string | undefined;
}): KeysetCursorInput | undefined {
  if (query.after_created_at === undefined || query.after_id === undefined) {
    return undefined;
  }
  return {
    afterCreatedAt: new Date(query.after_created_at),
    afterId: parseBigIntId(query.after_id, 'after_id'),
  };
}

function toNullableNumber(value: Prisma.Decimal | null): number | null {
  return value === null ? null : Number(value);
}

function toNextCursorDto(cursor: KeysetCursorInput | null): {
  readonly after_created_at: string;
  readonly after_id: string;
} | null {
  if (!cursor) {
    return null;
  }
  return {
    after_created_at: cursor.afterCreatedAt.toISOString(),
    after_id: cursor.afterId.toString(),
  };
}

function toAmenityDto(record: AmenityRecord): AmenityResponseDto {
  return AmenityResponseDto.create({
    amenity_id: record.id.toString(),
    name: record.name,
    category: record.category,
    created_at: record.created_at.toISOString(),
    updated_at: record.updated_at.toISOString(),
  } satisfies AmenityResponseDto);
}

function toApartmentDto(record: ApartmentRecord): ApartmentResponseDto {
  return ApartmentResponseDto.create({
    apartment_id: record.id.toString(),
    landlord_id: record.landlord_id.toString(),
    neighborhood: record.neighborhood,
    city: record.city,
    street_address: record.street_address,
    latitude: Number(record.latitude),
    longitude: Number(record.longitude),
    floor_number: record.floor_number,
    total_area_m2: Number(record.total_area_m2),
    bedroom_count: record.bedroom_count,
    bathroom_count: record.bathroom_count,
    furnished: record.furnished,
    rating: toNullableNumber(record.rating),
    created_at: record.created_at.toISOString(),
    updated_at: record.updated_at.toISOString(),
  } satisfies ApartmentResponseDto);
}

function toApartmentPhotoDto(
  record: ApartmentPhotoRecord,
): ApartmentPhotoResponseDto {
  return ApartmentPhotoResponseDto.create({
    photo_id: record.id.toString(),
    apartment_id: record.apartment_id.toString(),
    photo_url: record.photo_url,
    caption: record.caption,
    display_order: record.display_order,
    created_at: record.created_at.toISOString(),
    updated_at: record.updated_at.toISOString(),
  } satisfies ApartmentPhotoResponseDto);
}

function toRoomDto(record: RoomRecord): RoomResponseDto {
  return RoomResponseDto.create({
    apartment_id: record.apartment_id.toString(),
    room_number: record.room_number,
    capacity: record.capacity,
    area_m2: toNullableNumber(record.area_m2),
    has_private_bathroom: record.has_private_bathroom,
    furnished: record.furnished,
    description: record.description,
    created_at: record.created_at.toISOString(),
    updated_at: record.updated_at.toISOString(),
  } satisfies RoomResponseDto);
}

function toApartmentDetailDto(
  record: ApartmentDetailRecord,
): ApartmentDetailResponseDto {
  return ApartmentDetailResponseDto.create({
    apartment_id: record.id.toString(),
    landlord_id: record.landlord_id.toString(),
    neighborhood: record.neighborhood,
    city: record.city,
    street_address: record.street_address,
    latitude: Number(record.latitude),
    longitude: Number(record.longitude),
    floor_number: record.floor_number,
    total_area_m2: Number(record.total_area_m2),
    bedroom_count: record.bedroom_count,
    bathroom_count: record.bathroom_count,
    furnished: record.furnished,
    rating: toNullableNumber(record.rating),
    created_at: record.created_at.toISOString(),
    updated_at: record.updated_at.toISOString(),
    photos: record.apartment_photos.map(toApartmentPhotoDto),
    rooms: record.rooms.map(toRoomDto),
    amenities: record.apartment_amenities.map(toApartmentAmenityItem),
  } satisfies ApartmentDetailResponseDto);
}

function toApartmentAmenityResponse(
  record: ApartmentAmenityWithCatalogRecord,
): ApartmentAmenityResponseDto {
  return ApartmentAmenityResponseDto.create({
    apartment_id: record.apartment_id.toString(),
    ...toApartmentAmenityItem(record),
  } satisfies ApartmentAmenityResponseDto);
}

function toApartmentAmenityItem(record: ApartmentAmenityWithCatalogRecord): {
  readonly amenity_id: string;
  readonly name: string;
  readonly category: string | null;
  readonly quantity: number;
} {
  return {
    amenity_id: record.amenity_id.toString(),
    name: record.amenities.name,
    category: record.amenities.category,
    quantity: record.quantity,
  };
}
