import type { Prisma } from '../../../../generated/prisma/client.js';
import type {
  landlord_owner_type,
  languages,
} from '../../../../generated/prisma/enums.js';

/** Selected `profiles` row with its normalized spoken languages. */
export interface ProfileRecord {
  readonly user_id: bigint;
  readonly display_name: string;
  readonly first_name: string | null;
  readonly second_name: string | null;
  readonly about: string | null;
  readonly location: string | null;
  readonly is_public: boolean;
  readonly profile_picture_url: string | null;
  readonly open_to_housemates: boolean;
  readonly ok_with_smoking: boolean | null;
  readonly ok_with_pets: boolean | null;
  readonly ok_with_guests: boolean | null;
  readonly ok_with_late_hours: boolean | null;
  readonly workplace: string | null;
  readonly rating_value: Prisma.Decimal | null;
  readonly created_at: Date;
  readonly updated_at: Date;
  readonly profile_languages: readonly { readonly language: languages }[];
  readonly phone_number: string | null;
}

/** Full profile save used by `PUT /me/profile`. */
export interface UpsertProfileInput {
  readonly userId: bigint;
  readonly displayName: string;
  readonly firstName: string | null;
  readonly secondName: string | null;
  readonly about: string | null;
  readonly location: string | null;
  readonly workplace: string | null;
  readonly isPublic: boolean;
  readonly okWithSmoking: boolean | null;
  readonly okWithPets: boolean | null;
  readonly okWithGuests: boolean | null;
  readonly okWithLateHours: boolean | null;
  readonly phoneNumber?: string | null | undefined;
  readonly languages: readonly languages[];
}

/** Partial profile update used by `PATCH /me/profile`. */
export interface UpdateProfileInput {
  readonly userId: bigint;
  readonly displayName?: string | undefined;
  readonly firstName?: string | null | undefined;
  readonly secondName?: string | null | undefined;
  readonly about?: string | null | undefined;
  readonly location?: string | null | undefined;
  readonly workplace?: string | null | undefined;
  readonly isPublic?: boolean | undefined;
  readonly okWithSmoking?: boolean | null | undefined;
  readonly okWithPets?: boolean | null | undefined;
  readonly okWithGuests?: boolean | null | undefined;
  readonly okWithLateHours?: boolean | null | undefined;
  readonly phoneNumber?: string | null | undefined;
  readonly languages?: readonly languages[] | undefined;
}

export interface UpdateHousemateStatusInput {
  readonly userId: bigint;
  readonly openToHousemates: boolean;
}

export interface ListHousematesInput {
  readonly excludeUserId: bigint;
  readonly okWithSmoking?: boolean | undefined;
  readonly okWithPets?: boolean | undefined;
  readonly okWithGuests?: boolean | undefined;
  readonly okWithLateHours?: boolean | undefined;
  readonly language?: languages | undefined;
  readonly location?: string | undefined;
  readonly afterCreatedAt?: Date | undefined;
  readonly afterUserId?: bigint | undefined;
  readonly limit: number;
}

export interface HousematesPageRecord {
  readonly items: readonly ProfileRecord[];
  readonly hasMore: boolean;
}

export interface LandlordProfileRecord {
  readonly landlord_id: bigint;
  readonly owner_type: landlord_owner_type;
  readonly business_name: string | null;
  readonly business_phone: string;
  readonly registration_no: string | null;
  readonly about: string | null;
  readonly created_at: Date;
  readonly updated_at: Date;
}

export interface ReplaceProfilePictureInput {
  readonly userId: bigint;
  readonly url: string;
  readonly publicId: string;
}

export interface ProfilePictureChangeRecord {
  readonly previous_public_id: string | null;
  readonly previous_url: string | null;
  readonly profile_picture_url: string | null;
  readonly profile_picture_public_id: string | null;
  readonly updated_at: Date;
}

export interface ClearProfilePictureRecord {
  readonly previous_public_id: string | null;
  readonly previous_url: string | null;
}

export interface MatchProfileRecord {
  readonly user_id: bigint;
  readonly display_name: string;
  readonly first_name: string | null;
  readonly second_name: string | null;
  readonly about: string | null;
  readonly location: string | null;
  readonly is_public: boolean;
  readonly profile_picture_url: string | null;
  readonly open_to_housemates: boolean;
  readonly ok_with_smoking: boolean | null;
  readonly ok_with_pets: boolean | null;
  readonly ok_with_guests: boolean | null;
  readonly ok_with_late_hours: boolean | null;
  readonly workplace: string | null;
  readonly rating_value: Prisma.Decimal | null;
  readonly preferences: Prisma.JsonValue;
  readonly created_at: Date;
  readonly updated_at: Date;
  readonly profile_languages: readonly { readonly language: languages }[];
}

export interface FindPublicPeopleRepoInput {
  readonly excludeUserId: bigint;
  readonly openToHousemates?: boolean | undefined;
  readonly okWithSmoking?: boolean | undefined;
  readonly okWithPets?: boolean | undefined;
  readonly okWithGuests?: boolean | undefined;
  readonly okWithLateHours?: boolean | undefined;
  readonly language?: languages | undefined;
  readonly location?: string | undefined;
  readonly workplace?: string | undefined;
  readonly query?: string | undefined;
  readonly afterCreatedAt?: Date | undefined;
  readonly afterUserId?: bigint | undefined;
  readonly limit: number;
}

export interface PublicPeoplePageRecord {
  readonly items: readonly MatchProfileRecord[];
  readonly hasMore: boolean;
}

export interface PublicUserSummaryRecord {
  readonly user_id: bigint;
  readonly user_name: string;
  readonly profiles: {
    readonly display_name: string;
    readonly profile_picture_url: string | null;
    readonly rating_value: Prisma.Decimal | null;
  } | null;
}
