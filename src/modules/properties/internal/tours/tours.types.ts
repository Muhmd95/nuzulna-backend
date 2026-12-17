import type { Prisma } from '../../../../generated/prisma/client.js';
import type { tour_status } from '../../../../generated/prisma/enums.js';

export interface TourInitialView {
  readonly yaw: number;
  readonly pitch: number;
}

export interface TourLink {
  readonly node_id: string;
  readonly yaw: number;
  readonly pitch: number;
}

export interface TourNode {
  readonly id: string;
  readonly name: string;
  readonly panorama: string;
  readonly thumbnail: string;
  readonly width: number;
  readonly height: number;
  readonly initial_view: TourInitialView;
  readonly links: readonly TourLink[];
}

export interface ApartmentOwnerRecord {
  readonly id: bigint;
  readonly landlord_id: bigint;
}

export interface ApartmentTourRecord {
  readonly apartment_id: bigint;
  readonly status: tour_status;
  readonly start_node: string | null;
  readonly nodes: Prisma.JsonValue;
  readonly created_at: Date;
  readonly updated_at: Date;
}

export interface ApartmentTourAssetRecord {
  readonly apartment_id: bigint;
  readonly node_id: string;
  readonly panorama_url: string;
  readonly panorama_public_id: string;
  readonly thumbnail_url: string;
  readonly thumbnail_public_id: string | null;
  readonly width: number;
  readonly height: number;
  readonly created_at: Date;
}

export interface UpsertTourInput {
  readonly apartmentId: bigint;
  readonly status: tour_status;
  readonly startNode: string | null;
  readonly nodes: readonly TourNode[];
}

export interface CreateTourAssetInput {
  readonly apartmentId: bigint;
  readonly nodeId: string;
  readonly panoramaUrl: string;
  readonly panoramaPublicId: string;
  readonly thumbnailUrl: string;
  readonly thumbnailPublicId?: string | null | undefined;
  readonly width: number;
  readonly height: number;
}
