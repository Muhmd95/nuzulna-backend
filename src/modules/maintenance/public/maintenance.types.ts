export type MaintenanceStatus = 'submitted' | 'forwarded' | 'completed';

export interface CreateMaintenanceRequestInput {
  readonly contractId: string;
  readonly description: string;
}

export interface MaintenanceRequestSummary {
  readonly requestId: string;
  readonly contractId: string;
  readonly status: MaintenanceStatus;
  readonly description: string;
  readonly createdAt: Date;
  readonly resolvedAt?: Date;
}
