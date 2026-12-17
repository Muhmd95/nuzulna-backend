import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../../../../identity/public/auth.types.js';
import { ToursController } from '../tours.controller.js';
import type { ToursService } from '../tours.service.js';

const USER: AuthenticatedUser = {
  userId: '10',
  sessionId: '00000000-0000-4000-8000-000000000001',
  roleType: 'landlord',
  roles: ['landlord'],
};

describe('ToursController', () => {
  it('delegates all 5 endpoints to ToursService', async () => {
    const service = {
      getPublicTour: vi.fn().mockResolvedValue({ apartment_id: '5' }),
      getEditorTour: vi.fn().mockResolvedValue({ apartment_id: '5' }),
      saveTour: vi.fn().mockResolvedValue({ apartment_id: '5' }),
      uploadPanorama: vi.fn().mockResolvedValue({ node_id: 'living' }),
      deletePanorama: vi.fn().mockResolvedValue(undefined),
    };

    const controller = new ToursController(service as unknown as ToursService);

    await controller.getPublicTour({ apartmentId: '5' });
    expect(service.getPublicTour).toHaveBeenCalledWith('5');

    await controller.getEditorTour(USER, { apartmentId: '5' });
    expect(service.getEditorTour).toHaveBeenCalledWith(USER, '5');

    const saveBody = { status: 'draft' as const, start_node: null, nodes: [] };
    await controller.saveTour(USER, { apartmentId: '5' }, saveBody);
    expect(service.saveTour).toHaveBeenCalledWith(USER, '5', saveBody);

    await controller.uploadPanorama(USER, { apartmentId: '5' }, undefined, {
      node_id: 'living',
    });
    expect(service.uploadPanorama).toHaveBeenCalledWith(USER, '5', undefined, {
      node_id: 'living',
    });

    await controller.deletePanorama(USER, {
      apartmentId: '5',
      nodeId: 'living',
    });
    expect(service.deletePanorama).toHaveBeenCalledWith(USER, '5', 'living');
  });
});
