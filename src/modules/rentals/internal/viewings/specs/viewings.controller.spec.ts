import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../../../../identity/public/auth.types.js';
import { ViewingsController } from '../viewings.controller.js';
import type { ViewingsService } from '../viewings.service.js';

const ACTOR: AuthenticatedUser = {
  userId: '10',
  sessionId: '11111111-1111-4111-8111-111111111111',
  roleType: 'standard',
  roles: ['standard'],
};

describe('ViewingsController', () => {
  it('delegates every endpoint to ViewingsService', async () => {
    const serviceMock = {
      requestViewing: vi.fn().mockResolvedValue({ request_id: '101' }),
      listMyViewings: vi
        .fn()
        .mockResolvedValue({ items: [], next_cursor: null, has_more: false }),
      getViewingById: vi.fn().mockResolvedValue({ request_id: '101' }),
      cancelViewing: vi.fn().mockResolvedValue({ request_id: '101' }),
      listLandlordViewings: vi
        .fn()
        .mockResolvedValue({ items: [], next_cursor: null, has_more: false }),
      landlordApprove: vi.fn().mockResolvedValue({ request_id: '101' }),
      landlordRefuse: vi.fn().mockResolvedValue({ request_id: '101' }),
      listModerationViewings: vi
        .fn()
        .mockResolvedValue({ items: [], next_cursor: null, has_more: false }),
      assignViewing: vi.fn().mockResolvedValue({ request_id: '101' }),
      listStaffViewings: vi
        .fn()
        .mockResolvedValue({ items: [], next_cursor: null, has_more: false }),
      scheduleViewing: vi.fn().mockResolvedValue({ request_id: '101' }),
      recordViewingOutcome: vi.fn().mockResolvedValue({ request_id: '101' }),
      staffRefuse: vi.fn().mockResolvedValue({ request_id: '101' }),
    };

    const controller = new ViewingsController(
      serviceMock as unknown as ViewingsService,
    );

    await controller.requestViewing(
      ACTOR,
      { applicationId: '77' },
      { requested_time: '2027-02-01T10:00:00.000Z' },
    );
    await controller.listMyViewings(ACTOR, { limit: 20 });
    await controller.getViewingById(ACTOR, { requestId: '101' });
    await controller.cancelViewing(ACTOR, { requestId: '101' }, { note: 'x' });
    await controller.listLandlordViewings(ACTOR, { limit: 20 });
    await controller.landlordApprove(ACTOR, { requestId: '101' }, {});
    await controller.landlordRefuse(ACTOR, { requestId: '101' }, {});
    await controller.listModerationViewings({ limit: 20 });
    await controller.assignViewing(
      ACTOR,
      { requestId: '101' },
      { staff_id: '30', priority: 'normal' },
    );
    await controller.listStaffViewings(ACTOR, { limit: 20 });
    await controller.scheduleViewing(
      ACTOR,
      { requestId: '101' },
      {
        scheduled_start: '2027-02-02T10:00:00.000Z',
        scheduled_end: '2027-02-02T11:00:00.000Z',
      },
    );
    await controller.recordViewingOutcome(
      ACTOR,
      { requestId: '101' },
      { outcome: 'completed' },
    );
    await controller.staffRefuse(ACTOR, { requestId: '101' }, {});

    expect(serviceMock.requestViewing).toHaveBeenCalledWith(ACTOR, '77', {
      requested_time: '2027-02-01T10:00:00.000Z',
    });
    expect(serviceMock.listMyViewings).toHaveBeenCalledTimes(1);
    expect(serviceMock.getViewingById).toHaveBeenCalledWith(ACTOR, '101');
    expect(serviceMock.cancelViewing).toHaveBeenCalledWith(ACTOR, '101', {
      note: 'x',
    });
    expect(serviceMock.listLandlordViewings).toHaveBeenCalledTimes(1);
    expect(serviceMock.landlordApprove).toHaveBeenCalledTimes(1);
    expect(serviceMock.landlordRefuse).toHaveBeenCalledTimes(1);
    expect(serviceMock.listModerationViewings).toHaveBeenCalledTimes(1);
    expect(serviceMock.assignViewing).toHaveBeenCalledTimes(1);
    expect(serviceMock.listStaffViewings).toHaveBeenCalledTimes(1);
    expect(serviceMock.scheduleViewing).toHaveBeenCalledTimes(1);
    expect(serviceMock.recordViewingOutcome).toHaveBeenCalledTimes(1);
    expect(serviceMock.staffRefuse).toHaveBeenCalledTimes(1);
  });
});
