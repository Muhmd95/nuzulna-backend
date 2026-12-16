import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../../../../identity/public/auth.types.js';
import type {
  ApplicationDecisionNoteDto,
  AssignApplicationDto,
  CreateApplicationDto,
  ListLandlordApplicationsQueryDto,
  ListModerationApplicationsQueryDto,
  ListMyApplicationsQueryDto,
  ListStaffApplicationsQueryDto,
  StaffApproveApplicationDto,
} from '../dto/rental-applications.dto.js';
import { RentalApplicationsController } from '../rental-applications.controller.js';
import type { RentalApplicationsService } from '../rental-applications.service.js';

const APPLICANT: AuthenticatedUser = {
  userId: '10',
  sessionId: '11111111-1111-4111-8111-111111111111',
  roleType: 'standard',
  roles: ['standard'],
};

const LANDLORD: AuthenticatedUser = {
  userId: '20',
  sessionId: '22222222-2222-4222-8222-222222222222',
  roleType: 'landlord',
  roles: ['landlord'],
};

const MODERATOR: AuthenticatedUser = {
  userId: '2',
  sessionId: '33333333-3333-4333-8333-333333333333',
  roleType: 'moderator',
  roles: ['moderator'],
};

const STAFF: AuthenticatedUser = {
  userId: '30',
  sessionId: '44444444-4444-4444-8444-444444444444',
  roleType: 'staff',
  roles: ['staff'],
};

function createSut() {
  const serviceMock = {
    submitApplication: vi.fn(),
    listMyApplications: vi.fn(),
    getApplicationById: vi.fn(),
    withdrawApplication: vi.fn(),
    listLandlordApplications: vi.fn(),
    landlordApprove: vi.fn(),
    landlordRefuse: vi.fn(),
    listModerationApplications: vi.fn(),
    assignApplication: vi.fn(),
    listStaffApplications: vi.fn(),
    staffApprove: vi.fn(),
    staffRefuse: vi.fn(),
  };

  return {
    controller: new RentalApplicationsController(
      serviceMock as unknown as RentalApplicationsService,
    ),
    serviceMock,
  };
}

describe('RentalApplicationsController', () => {
  it('delegates applicant endpoints to RentalApplicationsService', async () => {
    const { controller, serviceMock } = createSut();
    const createDto = { listing_id: '50' } as CreateApplicationDto;
    const myQuery = { limit: 20 } as ListMyApplicationsQueryDto;
    const noteDto = { note: 'Changed plans' } as ApplicationDecisionNoteDto;

    await controller.submitApplication(APPLICANT, createDto);
    await controller.listMyApplications(APPLICANT, myQuery);
    await controller.getApplicationById(APPLICANT, { applicationId: '77' });
    await controller.withdrawApplication(
      APPLICANT,
      { applicationId: '77' },
      noteDto,
    );

    expect(serviceMock.submitApplication).toHaveBeenCalledWith(
      APPLICANT,
      createDto,
    );
    expect(serviceMock.listMyApplications).toHaveBeenCalledWith(
      APPLICANT,
      myQuery,
    );
    expect(serviceMock.getApplicationById).toHaveBeenCalledWith(
      APPLICANT,
      '77',
    );
    expect(serviceMock.withdrawApplication).toHaveBeenCalledWith(
      APPLICANT,
      '77',
      noteDto,
    );
  });

  it('delegates landlord and moderation endpoints to RentalApplicationsService', async () => {
    const { controller, serviceMock } = createSut();
    const landlordQuery = { limit: 20 } as ListLandlordApplicationsQueryDto;
    const modQuery = { limit: 20 } as ListModerationApplicationsQueryDto;
    const noteDto = { note: 'Looks good' } as ApplicationDecisionNoteDto;
    const assignDto = {
      staff_id: '30',
      priority: 'normal',
    } as AssignApplicationDto;

    await controller.listLandlordApplications(LANDLORD, landlordQuery);
    await controller.landlordApprove(
      LANDLORD,
      { applicationId: '77' },
      noteDto,
    );
    await controller.landlordRefuse(LANDLORD, { applicationId: '77' }, noteDto);
    await controller.listModerationApplications(modQuery);
    await controller.assignApplication(
      MODERATOR,
      { applicationId: '77' },
      assignDto,
    );

    expect(serviceMock.listLandlordApplications).toHaveBeenCalledWith(
      LANDLORD,
      landlordQuery,
    );
    expect(serviceMock.landlordApprove).toHaveBeenCalledWith(
      LANDLORD,
      '77',
      noteDto,
    );
    expect(serviceMock.landlordRefuse).toHaveBeenCalledWith(
      LANDLORD,
      '77',
      noteDto,
    );
    expect(serviceMock.listModerationApplications).toHaveBeenCalledWith(
      modQuery,
    );
    expect(serviceMock.assignApplication).toHaveBeenCalledWith(
      MODERATOR,
      '77',
      assignDto,
    );
  });

  it('delegates staff queue and final decision endpoints to RentalApplicationsService', async () => {
    const { controller, serviceMock } = createSut();
    const staffQuery = { limit: 20 } as ListStaffApplicationsQueryDto;
    const approveDto = { agreed_rent: 12000 } as StaffApproveApplicationDto;
    const refuseDto = { note: 'Missing ID' } as ApplicationDecisionNoteDto;

    await controller.listStaffApplications(STAFF, staffQuery);
    await controller.staffApprove(STAFF, { applicationId: '77' }, approveDto);
    await controller.staffRefuse(STAFF, { applicationId: '77' }, refuseDto);

    expect(serviceMock.listStaffApplications).toHaveBeenCalledWith(
      STAFF,
      staffQuery,
    );
    expect(serviceMock.staffApprove).toHaveBeenCalledWith(
      STAFF,
      '77',
      approveDto,
    );
    expect(serviceMock.staffRefuse).toHaveBeenCalledWith(
      STAFF,
      '77',
      refuseDto,
    );
  });
});
