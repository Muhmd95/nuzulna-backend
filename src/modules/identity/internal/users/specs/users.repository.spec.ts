import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../../../../../platform/database/prisma.service.js';
import { UsersRepository } from '../users.repository.js';
import type { ProfileRecord } from '../users.types.js';

function profileRecord(overrides: Partial<ProfileRecord> = {}): ProfileRecord {
  return {
    user_id: 42n,
    display_name: 'Nour',
    first_name: null,
    second_name: null,
    about: null,
    location: null,
    is_public: true,
    profile_picture_url: null,
    open_to_housemates: false,
    workplace: null,
    ok_with_smoking: true,
    ok_with_pets: true,
    ok_with_guests: true,
    ok_with_late_hours: true,
    rating_value: null,
    created_at: new Date('2026-12-01T10:00:00.000Z'),
    updated_at: new Date('2026-12-02T10:00:00.000Z'),
    profile_languages: [],
    ...overrides,
  };
}

function createSut() {
  const profiles = {
    findUnique: vi.fn(),
    update: vi.fn(),
    upsert: vi.fn(),
  };
  const tx = {
    profiles: {
      update: vi.fn(),
    },
    $queryRaw: vi.fn(),
  };
  const transaction = vi.fn(async (fn: (client: unknown) => Promise<unknown>) =>
    fn(tx),
  );
  const prisma = {
    profiles,
    $transaction: transaction,
  } as unknown as PrismaService;

  return { repository: new UsersRepository(prisma), profiles, tx };
}

describe('UsersRepository', () => {
  it('finds a profile with languages ordered by language', async () => {
    const { repository, profiles } = createSut();
    const record = profileRecord();
    profiles.findUnique.mockResolvedValue(record);

    await expect(repository.findProfileByUserId(42n)).resolves.toBe(record);
    expect(profiles.findUnique).toHaveBeenCalledWith({
      where: { user_id: 42n },
      select: expect.objectContaining({
        display_name: true,
        profile_languages: {
          select: { language: true },
          orderBy: { language: 'asc' },
        },
      }),
    });
  });

  it('maps a unique violation to a conflict DomainError', async () => {
    const { repository, profiles } = createSut();
    profiles.findUnique.mockRejectedValue({ code: 'P2002' });

    await expect(repository.findProfileByUserId(42n)).rejects.toMatchObject({
      code: 'PROFILE_CONFLICT',
      category: 'CONFLICT',
    });
  });

  it('maps a check violation to a validation DomainError', async () => {
    const { repository, profiles } = createSut();
    profiles.findUnique.mockRejectedValue({
      meta: { driverAdapterError: { cause: { originalCode: '23514' } } },
    });

    await expect(repository.findProfileByUserId(42n)).rejects.toMatchObject({
      code: 'PROFILE_CONSTRAINT_VIOLATION',
      category: 'VALIDATION',
    });
  });

  it('upserts the profile and replaces languages in one nested write', async () => {
    const { repository, profiles } = createSut();
    const record = profileRecord({
      profile_languages: [{ language: 'english' }, { language: 'arabic' }],
    });
    profiles.upsert.mockResolvedValue(record);

    const result = await repository.upsertProfile({
      userId: 42n,
      displayName: 'Nour',
      firstName: null,
      secondName: null,
      about: null,
      location: null,
      workplace: null,
      isPublic: true,
      okWithSmoking: true,
      okWithPets: true,
      okWithGuests: true,
      okWithLateHours: true,
      languages: ['english', 'arabic'],
    });

    expect(result).toBe(record);
    expect(profiles.upsert).toHaveBeenCalledWith({
      where: { user_id: 42n },
      create: expect.objectContaining({
        user_id: 42n,
        display_name: 'Nour',
        profile_languages: {
          create: [{ language: 'english' }, { language: 'arabic' }],
        },
      }),
      update: expect.objectContaining({
        display_name: 'Nour',
        first_name: null,
        profile_languages: {
          deleteMany: {},
          create: [{ language: 'english' }, { language: 'arabic' }],
        },
      }),
      select: expect.objectContaining({
        display_name: true,
        profile_languages: {
          select: { language: true },
          orderBy: { language: 'asc' },
        },
      }),
    });
  });

  it('maps a missing profile on PATCH to PROFILE_NOT_FOUND', async () => {
    const { repository, profiles } = createSut();
    profiles.update.mockRejectedValue({ code: 'P2025' });

    await expect(
      repository.updateProfile({ userId: 42n, displayName: 'Nour' }),
    ).rejects.toMatchObject({
      code: 'PROFILE_NOT_FOUND',
      category: 'NOT_FOUND',
    });
    expect(profiles.update).toHaveBeenCalledWith({
      where: { user_id: 42n },
      data: { display_name: 'Nour' },
      select: expect.objectContaining({ display_name: true }),
    });
  });

  

  it('clears the picture only when one is stored', async () => {
    const { repository, profiles } = createSut();
    profiles.findUnique.mockResolvedValue({
      profile_picture_url: 'https://cdn.example/a.webp',
      profile_picture_public_id: 'profiles/42/a',
    });

    await expect(repository.clearProfilePicture(42n)).resolves.toEqual({
      previous_public_id: 'profiles/42/a',
      previous_url: 'https://cdn.example/a.webp',
    });
    expect(profiles.update).toHaveBeenCalledWith({
      where: { user_id: 42n },
      data: {
        profile_picture_url: null,
        profile_picture_public_id: null,
      },
    });
  });
});
