import { Inject, Injectable } from '@nestjs/common';
import { Logger } from 'nestjs-pino';
import type { PublicListingCatalogItem } from '../../../properties/public/properties.types.js';
import {
  SearchListingItemDto,
  SearchListingsResponseDto,
  type SearchListingsQueryDto,
} from './dto/search.dto.js';
import { SearchRepository } from './search.repository.js';
import type { SearchListingsInput } from './search.types.js';

/** Searches published property listings through `SearchRepository` / `PropertiesFacade`. */
@Injectable()
export class SearchService {
  constructor(
    @Inject(SearchRepository)
    private readonly repository: SearchRepository,
    @Inject(Logger)
    private readonly logger: Logger,
  ) {}

  async searchListings(
    query: SearchListingsQueryDto,
  ): Promise<SearchListingsResponseDto> {
    const input: SearchListingsInput = {
      limit: query.limit,
      ...(query.city !== undefined ? { city: query.city } : {}),
      ...(query.neighborhood !== undefined
        ? { neighborhood: query.neighborhood }
        : {}),
      ...(query.rental_mode !== undefined
        ? { rentalMode: query.rental_mode }
        : {}),
      ...(query.payment_frequency !== undefined
        ? { paymentFrequency: query.payment_frequency }
        : {}),
      ...(query.min_rent !== undefined ? { minRent: query.min_rent } : {}),
      ...(query.max_rent !== undefined ? { maxRent: query.max_rent } : {}),
      ...(query.furnished !== undefined ? { furnished: query.furnished } : {}),
      ...(query.amenity_ids !== undefined
        ? { amenityIds: query.amenity_ids }
        : {}),
      ...(query.has_private_bathroom !== undefined
        ? { hasPrivateBathroom: query.has_private_bathroom }
        : {}),
      ...(query.min_bedrooms !== undefined
        ? { minBedrooms: query.min_bedrooms }
        : {}),
      ...(query.min_bathrooms !== undefined
        ? { minBathrooms: query.min_bathrooms }
        : {}),
      ...(query.min_rating !== undefined
        ? { minRating: query.min_rating }
        : {}),
      ...(query.max_rating !== undefined
        ? { maxRating: query.max_rating }
        : {}),
      ...(query.sort_by !== undefined ? { sortBy: query.sort_by } : {}),
      ...(query.sort_dir !== undefined ? { sortDir: query.sort_dir } : {}),
      ...(query.q !== undefined ? { query: query.q } : {}),
      ...(query.after_published_at !== undefined
        ? { afterPublishedAt: query.after_published_at }
        : {}),
      ...(query.after_id !== undefined ? { afterId: query.after_id } : {}),
      ...(query.after_rating !== undefined
        ? { afterRating: query.after_rating }
        : {}),
    };

    const page = await this.repository.searchPublicListingsKeyset(input);
    const items = page.items.map(toSearchListingResponse);

    this.logger.log(
      {
        returnedCount: items.length,
        hasMore: page.nextCursor !== null,
      },
      'Searched published listings',
    );

    return SearchListingsResponseDto.create({
      items,
      next_cursor: page.nextCursor
        ? {
            after_published_at: page.nextCursor.afterPublishedAt,
            after_id: page.nextCursor.afterId,
            ...(page.nextCursor.afterRating !== undefined
              ? { after_rating: page.nextCursor.afterRating }
              : {}),
          }
        : null,
      has_more: page.nextCursor !== null,
    } satisfies SearchListingsResponseDto);
  }
}

function toSearchListingResponse(
  item: PublicListingCatalogItem,
): SearchListingItemDto {
  return SearchListingItemDto.create({
    listing_id: item.listingId,
    apartment_id: item.apartmentId,
    room_number: item.roomNumber,
    title: item.title,
    rental_mode: item.rentalMode,
    description: item.description,
    rent: item.rent,
    deposit: item.deposit,
    payment_frequency: item.paymentFrequency,
    rules: item.rules,
    listing_status: item.listingStatus,
    published_at: item.publishedAt,
    paused_at: item.pausedAt,
    created_at: item.createdAt,
    updated_at: item.updatedAt,
    apartment: {
      apartment_id: item.apartment.apartmentId,
      neighborhood: item.apartment.neighborhood,
      city: item.apartment.city,
      floor_number: item.apartment.floorNumber,
      total_area_m2: item.apartment.totalAreaM2,
      bedroom_count: item.apartment.bedroomCount,
      bathroom_count: item.apartment.bathroomCount,
      furnished: item.apartment.furnished,
      rating: item.apartment.rating,
      photos: item.apartment.photos.map((photo) => ({
        photo_id: photo.photoId,
        apartment_id: photo.apartmentId,
        photo_url: photo.photoUrl,
        caption: photo.caption,
        display_order: photo.displayOrder,
        created_at: photo.createdAt,
        updated_at: photo.updatedAt,
      })),
    },
    room: item.room
      ? {
          apartment_id: item.room.apartmentId,
          room_number: item.room.roomNumber,
          capacity: item.room.capacity,
          area_m2: item.room.areaM2,
          has_private_bathroom: item.room.hasPrivateBathroom,
          furnished: item.room.furnished,
          description: item.room.description,
          created_at: item.room.createdAt,
          updated_at: item.room.updatedAt,
        }
      : null,
  } satisfies SearchListingItemDto);
}
