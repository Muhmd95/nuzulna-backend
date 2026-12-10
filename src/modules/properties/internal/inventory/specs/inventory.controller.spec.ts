import { describe, expect, it, vi } from 'vitest';
import type { MulterUploadedFile } from '../../../../../platform/cloudinary/cloudinary.types.js';
import type { AuthenticatedUser } from '../../../../identity/public/auth.types.js';
import type {
  CreateAmenityDto,
  CreateApartmentDto,
  CreateRoomDto,
  ListAmenitiesQueryDto,
  ListApartmentsQueryDto,
  ListMyApartmentsQueryDto,
  ReorderApartmentPhotosDto,
  ReplaceApartmentAmenitiesDto,
  UpdateAmenityDto,
  UpdateApartmentAmenityDto,
  UpdateApartmentDto,
  UpdateApartmentPhotoDto,
  UpdateRoomDto,
  UploadApartmentPhotosBodyDto,
  UpsertApartmentAmenityDto,
} from '../dto/inventory.dto.js';
import { InventoryController } from '../inventory.controller.js';
import type { InventoryService } from '../inventory.service.js';

const ADMIN: AuthenticatedUser = {
  userId: '1',
  sessionId: '11111111-1111-4111-8111-111111111111',
  roleType: 'admin',
  roles: ['admin'],
};

const LANDLORD: AuthenticatedUser = {
  userId: '10',
  sessionId: '22222222-2222-4222-8222-222222222222',
  roleType: 'landlord',
  roles: ['landlord'],
};

function createSut() {
  const serviceMock = {
    listAmenities: vi.fn(),
    getAmenityById: vi.fn(),
    createAmenity: vi.fn(),
    updateAmenity: vi.fn(),
    deleteAmenity: vi.fn(),
    createApartment: vi.fn(),
    listMyApartments: vi.fn(),
    listAllApartments: vi.fn(),
    getApartmentById: vi.fn(),
    updateApartment: vi.fn(),
    deleteApartment: vi.fn(),
    listRooms: vi.fn(),
    getRoomByNumber: vi.fn(),
    createRoom: vi.fn(),
    updateRoom: vi.fn(),
    deleteRoom: vi.fn(),
    listApartmentAmenities: vi.fn(),
    replaceApartmentAmenities: vi.fn(),
    upsertApartmentAmenity: vi.fn(),
    updateApartmentAmenity: vi.fn(),
    deleteApartmentAmenity: vi.fn(),
    listApartmentPhotos: vi.fn(),
    uploadApartmentPhotos: vi.fn(),
    reorderApartmentPhotos: vi.fn(),
    updateApartmentPhoto: vi.fn(),
    deleteApartmentPhoto: vi.fn(),
  };

  return {
    controller: new InventoryController(
      serviceMock as unknown as InventoryService,
    ),
    serviceMock,
  };
}

describe('InventoryController', () => {
  it('delegates amenities catalog endpoints', async () => {
    const { controller, serviceMock } = createSut();
    const listQuery = { limit: 25 } as ListAmenitiesQueryDto;
    const createDto = { name: 'Wi-Fi' } as CreateAmenityDto;
    const updateDto = { name: 'Fiber Wi-Fi' } as UpdateAmenityDto;

    await controller.listAmenities(listQuery);
    await controller.getAmenityById({ amenityId: '3' });
    await controller.createAmenity(ADMIN, createDto);
    await controller.updateAmenity(ADMIN, { amenityId: '3' }, updateDto);
    await controller.deleteAmenity(ADMIN, { amenityId: '3' });

    expect(serviceMock.listAmenities).toHaveBeenCalledWith(listQuery);
    expect(serviceMock.getAmenityById).toHaveBeenCalledWith('3');
    expect(serviceMock.createAmenity).toHaveBeenCalledWith(ADMIN, createDto);
    expect(serviceMock.updateAmenity).toHaveBeenCalledWith(
      ADMIN,
      '3',
      updateDto,
    );
    expect(serviceMock.deleteAmenity).toHaveBeenCalledWith(ADMIN, '3');
  });

  it('delegates apartment endpoints', async () => {
    const { controller, serviceMock } = createSut();
    const createDto = { city: 'Cairo' } as CreateApartmentDto;
    const myQuery = { limit: 10 } as ListMyApartmentsQueryDto;
    const allQuery = { limit: 20 } as ListApartmentsQueryDto;
    const updateDto = { city: 'Giza' } as UpdateApartmentDto;

    await controller.createApartment(LANDLORD, createDto);
    await controller.listMyApartments(LANDLORD, myQuery);
    await controller.listAllApartments(ADMIN, allQuery);
    await controller.getApartmentById(LANDLORD, { apartmentId: '50' });
    await controller.updateApartment(
      LANDLORD,
      { apartmentId: '50' },
      updateDto,
    );
    await controller.deleteApartment(LANDLORD, { apartmentId: '50' });

    expect(serviceMock.createApartment).toHaveBeenCalledWith(
      LANDLORD,
      createDto,
    );
    expect(serviceMock.listMyApartments).toHaveBeenCalledWith(
      LANDLORD,
      myQuery,
    );
    expect(serviceMock.listAllApartments).toHaveBeenCalledWith(ADMIN, allQuery);
    expect(serviceMock.getApartmentById).toHaveBeenCalledWith(LANDLORD, '50');
    expect(serviceMock.updateApartment).toHaveBeenCalledWith(
      LANDLORD,
      '50',
      updateDto,
    );
    expect(serviceMock.deleteApartment).toHaveBeenCalledWith(LANDLORD, '50');
  });

  it('delegates room, apartment amenity, and photo endpoints', async () => {
    const { controller, serviceMock } = createSut();
    const createRoomDto = { room_number: 1 } as CreateRoomDto;
    const updateRoomDto = { furnished: false } as UpdateRoomDto;
    const replaceAmenitiesDto = {
      items: [{ amenity_id: '2', quantity: 1 }],
    } as ReplaceApartmentAmenitiesDto;
    const upsertAmenityDto = { quantity: 2 } as UpsertApartmentAmenityDto;
    const updateAmenityDto = { quantity: 3 } as UpdateApartmentAmenityDto;
    const files: MulterUploadedFile[] = [];
    const uploadBody = { caption: 'Main' } as UploadApartmentPhotosBodyDto;
    const reorderDto = {
      items: [{ photo_id: '9', display_order: 0 }],
    } as ReorderApartmentPhotosDto;
    const updatePhotoDto = { caption: 'Updated' } as UpdateApartmentPhotoDto;

    await controller.listRooms(LANDLORD, { apartmentId: '50' });
    await controller.getRoomByNumber(LANDLORD, {
      apartmentId: '50',
      roomNumber: 1,
    });
    await controller.createRoom(LANDLORD, { apartmentId: '50' }, createRoomDto);
    await controller.updateRoom(
      LANDLORD,
      { apartmentId: '50', roomNumber: 1 },
      updateRoomDto,
    );
    await controller.deleteRoom(LANDLORD, { apartmentId: '50', roomNumber: 1 });

    await controller.listApartmentAmenities(LANDLORD, { apartmentId: '50' });
    await controller.replaceApartmentAmenities(
      LANDLORD,
      { apartmentId: '50' },
      replaceAmenitiesDto,
    );
    await controller.upsertApartmentAmenity(
      LANDLORD,
      { apartmentId: '50', amenityId: '2' },
      upsertAmenityDto,
    );
    await controller.updateApartmentAmenity(
      LANDLORD,
      { apartmentId: '50', amenityId: '2' },
      updateAmenityDto,
    );
    await controller.deleteApartmentAmenity(LANDLORD, {
      apartmentId: '50',
      amenityId: '2',
    });

    await controller.listApartmentPhotos(LANDLORD, { apartmentId: '50' });
    await controller.uploadApartmentPhotos(
      LANDLORD,
      { apartmentId: '50' },
      files,
      uploadBody,
    );
    await controller.reorderApartmentPhotos(
      LANDLORD,
      { apartmentId: '50' },
      reorderDto,
    );
    await controller.updateApartmentPhoto(
      LANDLORD,
      { apartmentId: '50', photoId: '9' },
      updatePhotoDto,
    );
    await controller.deleteApartmentPhoto(LANDLORD, {
      apartmentId: '50',
      photoId: '9',
    });

    expect(serviceMock.listRooms).toHaveBeenCalledWith(LANDLORD, '50');
    expect(serviceMock.getRoomByNumber).toHaveBeenCalledWith(LANDLORD, '50', 1);
    expect(serviceMock.createRoom).toHaveBeenCalledWith(
      LANDLORD,
      '50',
      createRoomDto,
    );
    expect(serviceMock.updateRoom).toHaveBeenCalledWith(
      LANDLORD,
      '50',
      1,
      updateRoomDto,
    );
    expect(serviceMock.deleteRoom).toHaveBeenCalledWith(LANDLORD, '50', 1);
    expect(serviceMock.listApartmentAmenities).toHaveBeenCalledWith(
      LANDLORD,
      '50',
    );
    expect(serviceMock.replaceApartmentAmenities).toHaveBeenCalledWith(
      LANDLORD,
      '50',
      replaceAmenitiesDto,
    );
    expect(serviceMock.upsertApartmentAmenity).toHaveBeenCalledWith(
      LANDLORD,
      '50',
      '2',
      upsertAmenityDto,
    );
    expect(serviceMock.updateApartmentAmenity).toHaveBeenCalledWith(
      LANDLORD,
      '50',
      '2',
      updateAmenityDto,
    );
    expect(serviceMock.deleteApartmentAmenity).toHaveBeenCalledWith(
      LANDLORD,
      '50',
      '2',
    );
    expect(serviceMock.listApartmentPhotos).toHaveBeenCalledWith(
      LANDLORD,
      '50',
    );
    expect(serviceMock.uploadApartmentPhotos).toHaveBeenCalledWith(
      LANDLORD,
      '50',
      files,
      uploadBody,
    );
    expect(serviceMock.reorderApartmentPhotos).toHaveBeenCalledWith(
      LANDLORD,
      '50',
      reorderDto,
    );
    expect(serviceMock.updateApartmentPhoto).toHaveBeenCalledWith(
      LANDLORD,
      '50',
      '9',
      updatePhotoDto,
    );
    expect(serviceMock.deleteApartmentPhoto).toHaveBeenCalledWith(
      LANDLORD,
      '50',
      '9',
    );
  });
});
