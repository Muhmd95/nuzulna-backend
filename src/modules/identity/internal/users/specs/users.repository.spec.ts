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
    phone_number: null,
    ...overrides,
  };
}

function createSut() {
  const profiles = {
    findUnique: vi.fn(),
    findMany: vi.fn(),
    update: vi.fn(),
    upsert: vi.fn(),
  };
  const landlords = {
    findUnique: vi.fn(),
  };
  const users = {
    findMany: vi.fn(),
  };
  const prisma = {
    profiles,
    landlords,
    users,
  } as unknown as PrismaService;

  return {
    repository: new UsersRepository(prisma),
    profiles,
    landlords,
    users,
  };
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

  it('sets open_to_housemates explicitly and maps missing profile to PROFILE_NOT_FOUND', async () => {
    const { repository, profiles } = createSut();
    const record = profileRecord({ open_to_housemates: true });
    profiles.update.mockResolvedValueOnce(record);

    await expect(
      repository.updateHousemateStatus({ userId: 42n, openToHousemates: true }),
    ).resolves.toBe(record);

    expect(profiles.update).toHaveBeenCalledWith({
      where: { user_id: 42n },
      data: { open_to_housemates: true },
      select: expect.objectContaining({
        open_to_housemates: true,
        profile_languages: {
          select: { language: true },
          orderBy: { language: 'asc' },
        },
      }),
    });

    profiles.update.mockRejectedValueOnce({ code: 'P2025' });
    await expect(
      repository.updateHousemateStatus({
        userId: 42n,
        openToHousemates: false,
      }),
    ).rejects.toMatchObject({
      code: 'PROFILE_NOT_FOUND',
      category: 'NOT_FOUND',
    });
  });

  it('finds landlord record by landlord_id with explicit projection', async () => {
    const { repository, landlords } = createSut();
    const record = {
      landlord_id: 42n,
      owner_type: 'individual' as const,
      business_name: null,
      business_phone: '01000000000',
      registration_no: null,
      about: null,
      created_at: new Date('2026-12-01T10:00:00.000Z'),
      updated_at: new Date('2026-12-02T10:00:00.000Z'),
    };
    landlords.findUnique.mockResolvedValue(record);

    await expect(repository.findLandlordByUserId(42n)).resolves.toBe(record);
    expect(landlords.findUnique).toHaveBeenCalledWith({
      where: { landlord_id: 42n },
      select: {
        landlord_id: true,
        owner_type: true,
        business_name: true,
        business_phone: true,
        registration_no: true,
        about: true,
        created_at: true,
        updated_at: true,
      },
    });
  });

  it('queries public people with combined text search and keyset cursor without overwriting OR clauses', async () => {
    const { repository, profiles } = createSut();
    const cursorDate = new Date('2026-12-05T00:00:00.000Z');
    profiles.findMany.mockResolvedValue([]);

    await expect(
      repository.findPublicPeopleKeyset({
        excludeUserId: 42n,
        query: 'Cairo',
        afterCreatedAt: cursorDate,
        afterUserId: 20n,
        limit: 10,
      }),
    ).resolves.toEqual({ items: [], hasMore: false });

    expect(profiles.findMany).toHaveBeenCalledWith({
      where: {
        AND: [
          { is_public: true },
          { user_id: { not: 42n } },
          { users: { account_status: 'active' } },
          {
            OR: [
              { display_name: { contains: 'Cairo', mode: 'insensitive' } },
              { location: { contains: 'Cairo', mode: 'insensitive' } },
              { workplace: { contains: 'Cairo', mode: 'insensitive' } },
              { about: { contains: 'Cairo', mode: 'insensitive' } },
            ],
          },
          {
            OR: [
              { created_at: { lt: cursorDate } },
              { created_at: cursorDate, user_id: { lt: 20n } },
            ],
          },
        ],
      },
      orderBy: [{ created_at: 'desc' }, { user_id: 'desc' }],
      take: 11,
      select: expect.objectContaining({ preferences: true }),
    });
  });

  it('batches active public user summaries', async () => {
    const { repository, users } = createSut();
    users.findMany.mockResolvedValue([]);

    await expect(repository.findPublicUserSummaries([])).resolves.toEqual([]);
    expect(users.findMany).not.toHaveBeenCalled();

    await repository.findPublicUserSummaries([10n, 20n]);
    expect(users.findMany).toHaveBeenCalledWith({
      where: {
        user_id: { in: [10n, 20n] },
        account_status: 'active',
      },
      select: {
        user_id: true,
        user_name: true,
        profiles: {
          select: {
            display_name: true,
            profile_picture_url: true,
            rating_value: true,
          },
        },
      },
    });
  });

  it('filters and sorts public people by rating with NULLS LAST and keyset cursor', async () => {
    const { repository, profiles } = createSut();
    const cursorDate = new Date('2026-12-05T00:00:00.000Z');
    profiles.findMany.mockResolvedValue([]);

    await repository.findPublicPeopleKeyset({
      excludeUserId: 42n,
      minRating: 0,
      maxRating: 4.5,
      sortBy: 'rating',
      sortDir: 'desc',
      afterRating: 0,
      afterCreatedAt: cursorDate,
      afterUserId: 20n,
      limit: 10,
    });

    expect(profiles.findMany).toHaveBeenLastCalledWith({
      where: {
        AND: [
          { is_public: true },
          { user_id: { not: 42n } },
          { users: { account_status: 'active' } },
          { rating_value: { gte: 0, lte: 4.5 } },
          {
            OR: [
              { rating_value: null },
              { rating_value: { lt: 0 } },
              { rating_value: 0, created_at: { lt: cursorDate } },
              {
                rating_value: 0,
                created_at: cursorDate,
                user_id: { lt: 20n },
              },
            ],
          },
        ],
      },
      orderBy: [
        { rating_value: { sort: 'desc', nulls: 'last' } },
        { created_at: 'desc' },
        { user_id: 'desc' },
      ],
      take: 11,
      select: expect.objectContaining({ rating_value: true }),
    });

    await repository.findPublicPeopleKeyset({
      excludeUserId: 42n,
      sortBy: 'rating',
      sortDir: 'asc',
      afterRating: null,
      afterCreatedAt: cursorDate,
      afterUserId: 20n,
      limit: 10,
    });

    expect(profiles.findMany).toHaveBeenLastCalledWith({
      where: {
        AND: [
          { is_public: true },
          { user_id: { not: 42n } },
          { users: { account_status: 'active' } },
          {
            AND: [
              { rating_value: null },
              {
                OR: [
                  { created_at: { lt: cursorDate } },
                  { created_at: cursorDate, user_id: { lt: 20n } },
                ],
              },
            ],
          },
        ],
      },
      orderBy: [
        { rating_value: { sort: 'asc', nulls: 'last' } },
        { created_at: 'desc' },
        { user_id: 'desc' },
      ],
      take: 11,
      select: expect.objectContaining({ rating_value: true }),
    });

    await expect(
      repository.findPublicPeopleKeyset({
        excludeUserId: 42n,
        sortBy: 'rating',
        afterCreatedAt: cursorDate,
        afterUserId: 20n,
        limit: 10,
      }),
    ).rejects.toMatchObject({ code: 'INVALID_CURSOR', category: 'VALIDATION' });
  });
});
