import { describe, expect, it, vi } from 'vitest';
import { AuthenticationController } from '../authentication.controller.js';
import type { AuthenticationService } from '../authentication.service.js';

describe('AuthenticationController', () => {
  it('delegates register to AuthenticationService', async () => {
    const expected = {
      user_id: '1',
      user_name: 'mohamed95',
      email: 'mohamed@example.com',
      role_type: 'standard' as const,
      account_status: 'pending_verification' as const,
      created_at: '2026-11-28T09:45:00.000Z',
    };
    const registerMock = vi.fn().mockResolvedValue(expected);
    const service = {
      register: registerMock,
    } as unknown as AuthenticationService;
    const controller = new AuthenticationController(service);

    const payload = {
      user_name: 'mohamed95',
      email: 'mohamed@example.com',
      password: 'Password123!',
    };

    await expect(controller.register(payload)).resolves.toEqual(expected);
    expect(registerMock).toHaveBeenCalledWith(payload);
  });
});
