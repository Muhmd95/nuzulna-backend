export type PublicRentalMode = 'whole' | 'rooms';
export type PublicPaymentFrequency = 'monthly' | 'quarterly' | 'annually';
export type PublicListingStatus = 'published' | 'paused' | 'archived';

export interface PublicListingSummary {
  readonly listingId: string;
  readonly apartmentId: string;
  readonly roomNumber: number | null;
  readonly rentalMode: PublicRentalMode;
  readonly rent: number;
  readonly deposit: number;
  readonly paymentFrequency: PublicPaymentFrequency;
  readonly listingStatus: PublicListingStatus;
}

export interface PublicListingViewingDetails {
  readonly listingId: string;
  readonly apartmentId: string;
  readonly landlordId: string;
  readonly roomNumber: number | null;
  readonly rentalMode: PublicRentalMode;
  readonly listingStatus: PublicListingStatus;
  readonly city: string;
  readonly neighborhood: string;
  readonly streetAddress: string;
  readonly floorNumber: number;
}
