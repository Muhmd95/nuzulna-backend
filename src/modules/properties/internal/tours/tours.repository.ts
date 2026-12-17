import { Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '../../../../generated/prisma/client.js';
import { parsePrismaError } from '../../../../platform/database/prisma-error.mapper.js';
import { PrismaService } from '../../../../platform/database/prisma.service.js';
import { DomainError } from '../../../../shared/errors/index.js';
import type {
  ApartmentOwnerRecord,
  ApartmentTourAssetRecord,
  ApartmentTourRecord,
  CreateTourAssetInput,
  UpsertTourInput,
} from './tours.types.js';

const APARTMENT_OWNER_SELECT = {
  id: true,
  landlord_id: true,
} satisfies Prisma.apartmentsSelect;

const APARTMENT_TOUR_SELECT = {
  apartment_id: true,
  status: true,
  start_node: true,
  nodes: true,
  created_at: true,
  updated_at: true,
} satisfies Prisma.apartment_toursSelect;

const APARTMENT_TOUR_ASSET_SELECT = {
  apartment_id: true,
  node_id: true,
  panorama_url: true,
  panorama_public_id: true,
  thumbnail_url: true,
  thumbnail_public_id: true,
  width: true,
  height: true,
  created_at: true,
} satisfies Prisma.apartment_tour_assetsSelect;

@Injectable()
export class ToursRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async findApartmentOwner(
    apartmentId: bigint,
  ): Promise<ApartmentOwnerRecord | null> {
    return this.prisma.apartments.findUnique({
      where: { id: apartmentId },
      select: APARTMENT_OWNER_SELECT,
    });
  }

  async findTourByApartmentId(
    apartmentId: bigint,
  ): Promise<ApartmentTourRecord | null> {
    return this.prisma.apartment_tours.findUnique({
      where: { apartment_id: apartmentId },
      select: APARTMENT_TOUR_SELECT,
    });
  }

  async findPublishedTourByApartmentId(
    apartmentId: bigint,
  ): Promise<ApartmentTourRecord | null> {
    return this.prisma.apartment_tours.findFirst({
      where: { apartment_id: apartmentId, status: 'published' },
      select: APARTMENT_TOUR_SELECT,
    });
  }

  async upsertTour(input: UpsertTourInput): Promise<ApartmentTourRecord> {
    const now = new Date();
    const nodesJson = input.nodes as unknown as Prisma.InputJsonValue;

    try {
      return await this.prisma.apartment_tours.upsert({
        where: { apartment_id: input.apartmentId },
        create: {
          apartment_id: input.apartmentId,
          status: input.status,
          start_node: input.startNode,
          nodes: nodesJson,
          created_at: now,
          updated_at: now,
        },
        update: {
          status: input.status,
          start_node: input.startNode,
          nodes: nodesJson,
          updated_at: now,
        },
        select: APARTMENT_TOUR_SELECT,
      });
    } catch (error: unknown) {
      mapToursPersistenceError(error);
    }
  }

  async findAssetsByApartmentId(
    apartmentId: bigint,
  ): Promise<readonly ApartmentTourAssetRecord[]> {
    return this.prisma.apartment_tour_assets.findMany({
      where: { apartment_id: apartmentId },
      select: APARTMENT_TOUR_ASSET_SELECT,
      orderBy: { created_at: 'asc' },
    });
  }

  async findAssetByKey(
    apartmentId: bigint,
    nodeId: string,
  ): Promise<ApartmentTourAssetRecord | null> {
    return this.prisma.apartment_tour_assets.findUnique({
      where: {
        apartment_id_node_id: {
          apartment_id: apartmentId,
          node_id: nodeId,
        },
      },
      select: APARTMENT_TOUR_ASSET_SELECT,
    });
  }

  async upsertTourAsset(
    input: CreateTourAssetInput,
  ): Promise<ApartmentTourAssetRecord> {
    try {
      return await this.prisma.apartment_tour_assets.upsert({
        where: {
          apartment_id_node_id: {
            apartment_id: input.apartmentId,
            node_id: input.nodeId,
          },
        },
        create: {
          apartment_id: input.apartmentId,
          node_id: input.nodeId,
          panorama_url: input.panoramaUrl,
          panorama_public_id: input.panoramaPublicId,
          thumbnail_url: input.thumbnailUrl,
          thumbnail_public_id: input.thumbnailPublicId ?? null,
          width: input.width,
          height: input.height,
        },
        update: {
          panorama_url: input.panoramaUrl,
          panorama_public_id: input.panoramaPublicId,
          thumbnail_url: input.thumbnailUrl,
          thumbnail_public_id: input.thumbnailPublicId ?? null,
          width: input.width,
          height: input.height,
        },
        select: APARTMENT_TOUR_ASSET_SELECT,
      });
    } catch (error: unknown) {
      mapToursPersistenceError(error);
    }
  }

  async deleteTourAsset(apartmentId: bigint, nodeId: string): Promise<void> {
    try {
      await this.prisma.apartment_tour_assets.delete({
        where: {
          apartment_id_node_id: {
            apartment_id: apartmentId,
            node_id: nodeId,
          },
        },
      });
    } catch (error: unknown) {
      mapToursPersistenceError(error);
    }
  }
}

function mapToursPersistenceError(error: unknown): never {
  const dbError = parsePrismaError(error);
  if (!dbError) {
    throw error;
  }

  if (dbError.kind === 'NOT_FOUND') {
    throw DomainError.notFound('TOUR_ASSET_NOT_FOUND', 'Tour asset not found.');
  }

  if (dbError.kind === 'FOREIGN_KEY') {
    throw DomainError.notFound('APARTMENT_NOT_FOUND', 'Apartment not found.');
  }

  if (dbError.kind === 'CHECK') {
    throw DomainError.validation(
      'TOUR_DATA_CONSTRAINT_VIOLATION',
      'Tour data violates database constraints.',
    );
  }

  throw error;
}
