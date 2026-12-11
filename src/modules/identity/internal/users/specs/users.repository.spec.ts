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
    users: { phone_number: null },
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
  const prisma = {
    profiles,
    landlords,
  } as unknown as PrismaService;

  return { repository: new UsersRepository(prisma), profiles, landlords };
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

  it('queries public housemates excluding caller with keyset cursor and filters', async () => {
    const { repository, profiles } = createSut();
    const first = profileRecord({ user_id: 10n });
    const second = profileRecord({ user_id: 9n });
    profiles.findMany.mockResolvedValue([first, second]);

    const cursorDate = new Date('2026-12-05T00:00:00.000Z');
    const result = await repository.findHousemates({
      excludeUserId: 42n,
      okWithSmoking: false,
      language: 'arabic',
      location: 'Maadi',
      afterCreatedAt: cursorDate,
      afterUserId: 20n,
      limit: 1,
    });

    expect(result).toEqual({ items: [first], hasMore: true });
    expect(profiles.findMany).toHaveBeenCalledWith({
      where: {
        is_public: true,
        open_to_housemates: true,
        user_id: { not: 42n },
        users: { account_status: 'active' },
        ok_with_smoking: false,
        profile_languages: { some: { language: 'arabic' } },
        location: { contains: 'Maadi', mode: 'insensitive' },
        OR: [
          { created_at: { lt: cursorDate } },
          { created_at: cursorDate, user_id: { lt: 20n } },
        ],
      },
      orderBy: [{ created_at: 'desc' }, { user_id: 'desc' }],
      take: 2,
      select: expect.objectContaining({ display_name: true }),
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
});
