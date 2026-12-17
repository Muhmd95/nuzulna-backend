import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { Logger } from 'nestjs-pino';
import { CloudinaryService } from '../../../../platform/cloudinary/cloudinary.service.js';
import type { MulterUploadedFile } from '../../../../platform/cloudinary/cloudinary.types.js';
import { DomainError } from '../../../../shared/errors/index.js';
import type { AuthenticatedUser } from '../../../identity/public/auth.types.js';
import {
  removeNodeFromTourNodes,
  validatePanoramaAspectRatio,
  validateTourGraph,
} from './domain/tour-validation.js';
import {
  SaveTourDto,
  TourNodeSchema,
  TourResponseDto,
  UploadPanoramaBodyDto,
  UploadPanoramaResponseDto,
} from './dto/tours.dto.js';
import { ToursRepository } from './tours.repository.js';
import type {
  ApartmentTourAssetRecord,
  ApartmentTourRecord,
  TourNode,
} from './tours.types.js';

export interface UploadPanoramaFiles {
  readonly file?: readonly MulterUploadedFile[];
  readonly thumbnail?: readonly MulterUploadedFile[];
}

@Injectable()
export class ToursService {
  constructor(
    @Inject(ToursRepository)
    private readonly repository: ToursRepository,
    @Inject(CloudinaryService)
    private readonly cloudinary: CloudinaryService,
    @Inject(Logger)
    private readonly logger: Logger,
  ) {}

  async getPublicTour(apartmentIdRaw: string): Promise<TourResponseDto> {
    const apartmentId = parseBigIntId(apartmentIdRaw, 'apartmentId');
    const tour =
      await this.repository.findPublishedTourByApartmentId(apartmentId);

    if (!tour) {
      throw DomainError.notFound(
        'TOUR_NOT_FOUND',
        'No virtual tour for this apartment yet.',
      );
    }

    return toTourResponseDto(tour);
  }

  async getEditorTour(
    user: AuthenticatedUser,
    apartmentIdRaw: string,
  ): Promise<TourResponseDto> {
    const apartmentId = parseBigIntId(apartmentIdRaw, 'apartmentId');
    await this.assertApartmentOwnerOrAdmin(apartmentId, user);

    const tour = await this.repository.findTourByApartmentId(apartmentId);
    if (!tour) {
      throw DomainError.notFound(
        'TOUR_NOT_FOUND',
        'No virtual tour for this apartment yet.',
      );
    }

    return toTourResponseDto(tour);
  }

  async saveTour(
    user: AuthenticatedUser,
    apartmentIdRaw: string,
    dto: SaveTourDto,
  ): Promise<TourResponseDto> {
    const apartmentId = parseBigIntId(apartmentIdRaw, 'apartmentId');
    const actorId = await this.assertApartmentOwnerOrAdmin(apartmentId, user);
    const startNode = dto.start_node ?? null;

    validateTourGraph(dto.status, startNode, dto.nodes);

    if (dto.nodes.length > 0) {
      const assets = await this.repository.findAssetsByApartmentId(apartmentId);
      assertOwnedAssetUrls(dto.nodes, assets);
    }

    const saved = await this.repository.upsertTour({
      apartmentId,
      status: dto.status,
      startNode,
      nodes: dto.nodes,
    });

    this.logger.log(
      {
        actorId: actorId.toString(),
        apartmentId: apartmentIdRaw,
        status: saved.status,
        nodeCount: dto.nodes.length,
      },
      'Apartment virtual tour saved',
    );

    return toTourResponseDto(saved);
  }

  async uploadPanorama(
    user: AuthenticatedUser,
    apartmentIdRaw: string,
    files: UploadPanoramaFiles | undefined,
    dto: UploadPanoramaBodyDto,
  ): Promise<UploadPanoramaResponseDto> {
    const apartmentId = parseBigIntId(apartmentIdRaw, 'apartmentId');
    const actorId = await this.assertApartmentOwnerOrAdmin(apartmentId, user);

    const panoramaFile = files?.file?.[0];
    if (!panoramaFile) {
      throw DomainError.validation(
        'FILE_REQUIRED',
        'A panorama image file is required under the "file" field.',
      );
    }

    const folder = `apartments/${apartmentIdRaw}/tour`;
    const uploadedPano = await this.cloudinary.uploadImage(panoramaFile, {
      folder,
      publicIdPrefix: 'pano',
    });

    try {
      validatePanoramaAspectRatio(uploadedPano.width, uploadedPano.height);
    } catch (error: unknown) {
      await this.cleanupCloudinaryAssets([uploadedPano.public_id]);
      throw error;
    }

    let thumbnailUrl = uploadedPano.url;
    let thumbnailPublicId: string | null = null;

    const thumbnailFile = files?.thumbnail?.[0];
    if (thumbnailFile) {
      try {
        const uploadedThumb = await this.cloudinary.uploadImage(thumbnailFile, {
          folder,
          publicIdPrefix: 'pano_thumb',
        });
        thumbnailUrl = uploadedThumb.url;
        thumbnailPublicId = uploadedThumb.public_id;
      } catch (error: unknown) {
        await this.cleanupCloudinaryAssets([uploadedPano.public_id]);
        throw error;
      }
    }

    const nodeId =
      dto.node_id ?? `node_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    const existingAsset = await this.repository.findAssetByKey(
      apartmentId,
      nodeId,
    );

    let savedAsset: ApartmentTourAssetRecord;
    try {
      savedAsset = await this.repository.upsertTourAsset({
        apartmentId,
        nodeId,
        panoramaUrl: uploadedPano.url,
        panoramaPublicId: uploadedPano.public_id,
        thumbnailUrl,
        thumbnailPublicId,
        width: uploadedPano.width,
        height: uploadedPano.height,
      });
    } catch (error: unknown) {
      const rollbackIds = [uploadedPano.public_id];
      if (thumbnailPublicId) {
        rollbackIds.push(thumbnailPublicId);
      }
      await this.cleanupCloudinaryAssets(rollbackIds);
      throw error;
    }

    if (existingAsset) {
      const replacedIds = [existingAsset.panorama_public_id];
      if (existingAsset.thumbnail_public_id) {
        replacedIds.push(existingAsset.thumbnail_public_id);
      }
      await this.cleanupCloudinaryAssets(replacedIds);
    }

    this.logger.log(
      {
        actorId: actorId.toString(),
        apartmentId: apartmentIdRaw,
        nodeId: savedAsset.node_id,
      },
      'Virtual tour panorama uploaded',
    );

    return UploadPanoramaResponseDto.create({
      node_id: savedAsset.node_id,
      url: savedAsset.panorama_url,
      thumbnail_url: savedAsset.thumbnail_url,
      width: savedAsset.width,
      height: savedAsset.height,
    } satisfies UploadPanoramaResponseDto);
  }

  async deletePanorama(
    user: AuthenticatedUser,
    apartmentIdRaw: string,
    nodeId: string,
  ): Promise<void> {
    const apartmentId = parseBigIntId(apartmentIdRaw, 'apartmentId');
    const actorId = await this.assertApartmentOwnerOrAdmin(apartmentId, user);

    const existingAsset = await this.repository.findAssetByKey(
      apartmentId,
      nodeId,
    );
    if (!existingAsset) {
      throw DomainError.notFound(
        'TOUR_ASSET_NOT_FOUND',
        'Panorama asset not found for this apartment.',
      );
    }

    await this.repository.deleteTourAsset(apartmentId, nodeId);

    const existingTour =
      await this.repository.findTourByApartmentId(apartmentId);
    if (existingTour) {
      const currentNodes = parseTourNodes(existingTour.nodes);
      const hasNode = currentNodes.some((node) => node.id === nodeId);

      if (hasNode) {
        const updatedNodes = removeNodeFromTourNodes(currentNodes, nodeId);
        const updatedStartNode =
          existingTour.start_node === nodeId
            ? (updatedNodes[0]?.id ?? null)
            : existingTour.start_node;

        let nextStatus = existingTour.status;
        if (nextStatus === 'published') {
          try {
            validateTourGraph('published', updatedStartNode, updatedNodes);
          } catch {
            nextStatus = 'draft';
          }
        }

        await this.repository.upsertTour({
          apartmentId,
          status: nextStatus,
          startNode: updatedStartNode,
          nodes: updatedNodes,
        });
      }
    }

    const publicIdsToDelete = [existingAsset.panorama_public_id];
    if (existingAsset.thumbnail_public_id) {
      publicIdsToDelete.push(existingAsset.thumbnail_public_id);
    }
    await this.cleanupCloudinaryAssets(publicIdsToDelete);

    this.logger.log(
      {
        actorId: actorId.toString(),
        apartmentId: apartmentIdRaw,
        nodeId,
      },
      'Virtual tour panorama deleted',
    );
  }

  private async assertApartmentOwnerOrAdmin(
    apartmentId: bigint,
    user: AuthenticatedUser,
  ): Promise<bigint> {
    const actorId = parseBigIntId(user.userId, 'userId');
    const apartment = await this.repository.findApartmentOwner(apartmentId);
    if (!apartment) {
      throw DomainError.notFound('APARTMENT_NOT_FOUND', 'Apartment not found.');
    }

    const isAdmin = user.roles.includes('admin');
    if (!isAdmin && apartment.landlord_id !== actorId) {
      throw DomainError.forbidden(
        'APARTMENT_ACCESS_DENIED',
        'You do not have permission to manage this apartment tour.',
      );
    }

    return actorId;
  }

  private async cleanupCloudinaryAssets(
    publicIds: readonly string[],
  ): Promise<void> {
    if (publicIds.length === 0) {
      return;
    }

    try {
      await this.cloudinary.deleteImages(publicIds, { invalidate: true });
    } catch (error: unknown) {
      this.logger.warn(
        { err: error, publicIds },
        'Failed to clean up virtual tour assets from Cloudinary',
      );
    }
  }
}

function assertOwnedAssetUrls(
  nodes: readonly TourNode[],
  assets: readonly ApartmentTourAssetRecord[],
): void {
  const allowedUrls = new Set<string>();
  for (const asset of assets) {
    allowedUrls.add(asset.panorama_url);
    allowedUrls.add(asset.thumbnail_url);
  }

  for (const node of nodes) {
    if (!allowedUrls.has(node.panorama) || !allowedUrls.has(node.thumbnail)) {
      throw DomainError.validation(
        'TOUR_UNOWNED_ASSET_URL',
        `Room "${node.id}" references an image URL not uploaded to this apartment's tour.`,
        { nodeId: node.id },
      );
    }
  }
}

function parseBigIntId(raw: string, fieldName: string): bigint {
  try {
    const value = BigInt(raw);
    if (value <= 0n) {
      throw new Error('non-positive');
    }
    return value;
  } catch {
    throw DomainError.validation(
      'INVALID_ID',
      `${fieldName} must be a positive integer ID.`,
    );
  }
}

function parseTourNodes(raw: unknown): TourNode[] {
  const parsed = TourNodeSchema.array().safeParse(raw);
  return parsed.success ? parsed.data : [];
}

function toTourResponseDto(record: ApartmentTourRecord): TourResponseDto {
  return TourResponseDto.create({
    apartment_id: record.apartment_id.toString(),
    status: record.status,
    start_node: record.start_node,
    updated_at: record.updated_at.toISOString(),
    nodes: parseTourNodes(record.nodes).map((node) => ({
      ...node,
      links: [...node.links],
    })),
  } satisfies TourResponseDto);
}
