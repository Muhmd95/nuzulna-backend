export type PublicContractStatus =
  'active' | 'cancelled' | 'completed' | 'deleted';

export interface PublicContractReviewContext {
  readonly contractId: string;
  readonly status: PublicContractStatus;
  readonly tenantUserId: string;
  readonly landlordId: string;
  readonly listingId: string;
  readonly apartmentId: string;
  readonly plannedStart: string;
  readonly plannedEnd: string;
}
