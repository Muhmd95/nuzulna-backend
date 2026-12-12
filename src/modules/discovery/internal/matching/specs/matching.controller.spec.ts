import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../../../../identity/public/auth.types.js';
import type { MatchPeopleQueryDto } from '../dto/matching.dto.js';
import { MatchingController } from '../matching.controller.js';
import type { MatchingService } from '../matching.service.js';

const USER: AuthenticatedUser = {
  userId: '42',
  sessionId: '11111111-1111-4111-8111-111111111111',
  roleType: 'standard',
  roles: ['standard'],
};

describe('MatchingController', () => {
  it('delegates GET /discovery/matching to MatchingService', async () => {
    const serviceMock = {
      matchPeople: vi.fn(),
    };
    const controller = new MatchingController(
      serviceMock as unknown as MatchingService,
    );

    const query = {
      limit: 10,
      open_to_housemates: true,
      ok_with_pets: true,
    } as MatchPeopleQueryDto;
    const response = {
      items: [],
      next_cursor: null,
      has_more: false,
    };
    serviceMock.matchPeople.mockResolvedValue(response);

    await expect(controller.matchPeople(USER, query)).resolves.toBe(response);
    expect(serviceMock.matchPeople).toHaveBeenCalledWith(USER, query);
  });
});
