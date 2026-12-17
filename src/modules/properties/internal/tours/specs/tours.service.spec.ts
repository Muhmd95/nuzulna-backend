import { describe, expect, it, vi } from 'vitest';
import type { Logger } from 'nestjs-pino';
import type { CloudinaryService } from '../../../../../platform/cloudinary/cloudinary.service.js';
import type { MulterUploadedFile } from '../../../../../platform/cloudinary/cloudinary.types.js';
import { DomainError } from '../../../../../shared/errors/index.js';
import type { AuthenticatedUser } from '../../../../identity/public/auth.types.js';
import { ToursService } from '../tours.service.js';
import type { ToursRepository } from '../tours.repository.js';

const LANDLORD_USER: AuthenticatedUser = {
  userId: '10',
  sessionId: '00000000-0000-4000-8000-000000000001',
  roleType: 'landlord',
  roles: ['landlord'],
};

const OTHER_LANDLORD: AuthenticatedUser = {
  userId: '99',
  sessionId: '00000000-0000-4000-8000-000000000002',
  roleType: 'landlord',
  roles: ['landlord'],
};

const SAMPLE_FILE: MulterUploadedFile = {
  fieldname: 'file',
  originalname: 'living.webp',
  encoding: '7bit',
  mimetype: 'image/webp',
  size: 1024,
  buffer: Buffer.from('RIFF0000WEBP'),
};

function createServiceDeps() {
  const repository = {
    findApartmentOwner: vi.fn().mockResolvedValue({ id: 5n, landlord_id: 10n }),
    findTourByApartmentId: vi.fn(),
    findPublishedTourByApartmentId: vi.fn(),
    upsertTour: vi.fn(),
    findAssetsByApartmentId: vi.fn().mockResolvedValue([]),
    findAssetByKey: vi.fn().mockResolvedValue(null),
    upsertTourAsset: vi.fn(),
    deleteTourAsset: vi.fn(),
  };

  const cloudinary = {
    uploadImage: vi.fn(),
    deleteImages: vi.fn().mockResolvedValue({ items: [] }),
  };

  const logger = {
    log: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  };

  const service = new ToursService(
    repository as unknown as ToursRepository,
    cloudinary as unknown as CloudinaryService,
    logger as unknown as Logger,
  );

  return { service, repository, cloudinary, logger };
}

describe('ToursService', () => {
  it('throws TOUR_NOT_FOUND when public tour is missing or draft', async () => {
    const { service, repository } = createServiceDeps();
    repository.findPublishedTourByApartmentId.mockResolvedValue(null);

    await expect(service.getPublicTour('5')).rejects.toMatchObject({
      code: 'TOUR_NOT_FOUND',
    } satisfies Partial<DomainError>);
  });

  it('denies editor access to non-owner landlord', async () => {
    const { service } = createServiceDeps();

    await expect(
      service.getEditorTour(OTHER_LANDLORD, '5'),
    ).rejects.toMatchObject({
      code: 'APARTMENT_ACCESS_DENIED',
    } satisfies Partial<DomainError>);
  });

  it('rejects saveTour when node URLs do not belong to apartment tour assets', async () => {
    const { service, repository } = createServiceDeps();
    repository.findAssetsByApartmentId.mockResolvedValue([]);

    await expect(
      service.saveTour(LANDLORD_USER, '5', {
        status: 'draft',
        start_node: 'living',
        nodes: [
          {
            id: 'living',
            name: 'Living Room',
            panorama: 'https://evil.example.test/pano.webp',
            thumbnail: 'https://evil.example.test/thumb.webp',
            width: 4096,
            height: 2048,
            initial_view: { yaw: 0, pitch: 0 },
            links: [],
          },
        ],
      }),
    ).rejects.toMatchObject({
      code: 'TOUR_UNOWNED_ASSET_URL',
    } satisfies Partial<DomainError>);
  });

  it('cleans up Cloudinary upload when aspect ratio is not ~2:1', async () => {
    const { service, cloudinary } = createServiceDeps();
    cloudinary.uploadImage.mockResolvedValue({
      public_id: 'nuzulna/apartments/5/tour/pano_abc',
      url: 'https://res.cloudinary.com/demo/image/upload/pano_abc.webp',
      width: 1920,
      height: 1080,
      format: 'webp',
      bytes: 1024,
    });

    await expect(
      service.uploadPanorama(LANDLORD_USER, '5', { file: [SAMPLE_FILE] }, {}),
    ).rejects.toMatchObject({
      code: 'INVALID_PANORAMA_ASPECT_RATIO',
    } satisfies Partial<DomainError>);

    expect(cloudinary.deleteImages).toHaveBeenCalledWith(
      ['nuzulna/apartments/5/tour/pano_abc'],
      { invalidate: true },
    );
  });

  it('rolls back Cloudinary uploads if DB upsert fails', async () => {
    const { service, repository, cloudinary } = createServiceDeps();
    cloudinary.uploadImage.mockResolvedValue({
      public_id: 'nuzulna/apartments/5/tour/pano_ok',
      url: 'https://res.cloudinary.com/demo/image/upload/pano_ok.webp',
      width: 4096,
      height: 2048,
      format: 'webp',
      bytes: 2048,
    });
    repository.upsertTourAsset.mockRejectedValue(new Error('DB down'));

    await expect(
      service.uploadPanorama(LANDLORD_USER, '5', { file: [SAMPLE_FILE] }, {}),
    ).rejects.toThrow('DB down');

    expect(cloudinary.deleteImages).toHaveBeenCalledWith(
      ['nuzulna/apartments/5/tour/pano_ok'],
      { invalidate: true },
    );
  });

  it('deletes panorama asset, strips node from published tour, and demotes to draft if empty', async () => {
    const { service, repository, cloudinary } = createServiceDeps();
    repository.findAssetByKey.mockResolvedValue({
      apartment_id: 5n,
      node_id: 'living',
      panorama_url: 'https://cdn.test/living.webp',
      panorama_public_id: 'nuzulna/apartments/5/tour/pano_1',
      thumbnail_url: 'https://cdn.test/living.webp',
      thumbnail_public_id: null,
      width: 4096,
      height: 2048,
      created_at: new Date(),
    });
    repository.findTourByApartmentId.mockResolvedValue({
      apartment_id: 5n,
      status: 'published',
      start_node: 'living',
      nodes: [
        {
          id: 'living',
          name: 'Living Room',
          panorama: 'https://cdn.test/living.webp',
          thumbnail: 'https://cdn.test/living.webp',
          width: 4096,
          height: 2048,
          initial_view: { yaw: 0, pitch: 0 },
          links: [],
        },
      ],
      created_at: new Date(),
      updated_at: new Date(),
    });

    await service.deletePanorama(LANDLORD_USER, '5', 'living');

    expect(repository.deleteTourAsset).toHaveBeenCalledWith(5n, 'living');
    expect(repository.upsertTour).toHaveBeenCalledWith({
      apartmentId: 5n,
      status: 'draft',
      startNode: null,
      nodes: [],
    });
    expect(cloudinary.deleteImages).toHaveBeenCalledWith(
      ['nuzulna/apartments/5/tour/pano_1'],
      { invalidate: true },
    );
  });
});
