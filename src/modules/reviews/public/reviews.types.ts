export interface PublicPropertyRatingAverages {
  readonly condition: number | null;
  readonly accuracy: number | null;
  readonly cleanliness: number | null;
  readonly noise: number | null;
}

export interface PublicPropertyRatingSummary {
  readonly apartmentId: string;
  readonly averageRating: number | null;
  readonly reviewCount: number;
  readonly averages: PublicPropertyRatingAverages;
}

export interface PublicUserRatingAverages {
  readonly communication: number | null;
  readonly respect: number | null;
  readonly cleanliness: number | null;
  readonly rulesAdherence: number | null;
}

export interface PublicUserRatingSummary {
  readonly userId: string;
  readonly averageRating: number | null;
  readonly reviewCount: number;
  readonly averages: PublicUserRatingAverages;
}
