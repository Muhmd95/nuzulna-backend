import 'dotenv/config';
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join, resolve, extname } from 'node:path';
import { parseArgs } from 'node:util';
import * as argon2 from 'argon2';
import { v2 as cloudinary } from 'cloudinary';
import { Client } from 'pg';
import {
  AMENITIES_CATALOG,
  FEMALE_FIRST_NAMES,
  LANDLORD_AGENCIES,
  LAST_NAMES,
  MALE_FIRST_NAMES,
  UNIVERSITIES_SEED,
  WORKPLACES,
  createRng,
  generateEgyptianNationalId,
  generateEgyptianPhone,
  pick,
  randInt,
} from './egypt-national-id.mjs';
import { normalizeEgyptApartments, parseCsv } from './egypt-districts.mjs';

const DEFAULT_LIMIT = 300;
const DEFAULT_PHOTOS_PER_APT = 3;
const DEFAULT_TOUR_APARTMENTS = 4;
const CLOUDINARY_CONCURRENCY = 12;
const CLOUDINARY_MAX_RETRIES = 3;

const PROPERTY_REVIEW_COMMENTS = [
  'Very clean apartment and matches all photos accurately. Quiet building and responsive staff.',
  'Great location near public transport and cafes. Air conditioning and Wi-Fi worked reliably.',
  'Well-maintained unit with good natural lighting. Check-in through Nuzulna staff was smooth.',
  'Comfortable stay overall. Furniture is modern and the neighborhood feels safe at night.',
  'Spacious rooms and clean kitchen appliances. Slight street noise during rush hour, otherwise great.',
  'Everything was as described during the viewing. Would gladly rent through Nuzulna again.',
];

const PERSON_REVIEW_COMMENTS = [
  'Very respectful housemate, kept shared kitchen and living spaces tidy.',
  'Quiet during study hours and always communicated ahead before inviting guests.',
  'Easygoing and reliable with shared utilities and building schedules.',
  'Friendly, clean, and respectful of late-hour quiet rules.',
];

const HOUSING_POST_TITLES = [
  'Looking for a quiet private room near metro',
  'Furnished 2BR apartment needed for university semester',
  'Seeking tidy flatmate or private room in shared apartment',
  'Long-term furnished studio or 1BR in Cairo/Giza',
  'Clean private bedroom with A/C and fast Wi-Fi',
  'Apartment near campus for two friends starting next month',
];

function parseCliArgs() {
  const { values } = parseArgs({
    options: {
      csv: { type: 'string' },
      'images-dir': { type: 'string' },
      'avatars-dir': { type: 'string' },
      'tours-dir': { type: 'string' },
      limit: { type: 'string', default: String(DEFAULT_LIMIT) },
      'photos-per-apartment': {
        type: 'string',
        default: String(DEFAULT_PHOTOS_PER_APT),
      },
      'tour-apartments': {
        type: 'string',
        default: String(DEFAULT_TOUR_APARTMENTS),
      },
      'dry-run': { type: 'boolean', default: false },
      'skip-cloudinary': { type: 'boolean', default: false },
      reset: { type: 'boolean', default: false },
      'confirm-reset': { type: 'boolean', default: false },
      seed: { type: 'string', default: '20261217' },
    },
    strict: true,
  });

  const limit = Math.max(
    1,
    Math.min(2000, Number.parseInt(values.limit, 10) || DEFAULT_LIMIT),
  );
  const photosPerApartment = Math.max(
    1,
    Math.min(
      5,
      Number.parseInt(values['photos-per-apartment'], 10) ||
        DEFAULT_PHOTOS_PER_APT,
    ),
  );
  const tourApartments = Math.max(
    0,
    Math.min(
      10,
      Number.parseInt(values['tour-apartments'], 10) ||
        DEFAULT_TOUR_APARTMENTS,
    ),
  );
  const seed = Number.parseInt(values.seed, 10) || 20261217;

  return {
    csvPath: values.csv ?? process.env.SEED_CSV_PATH,
    imagesDir: values['images-dir'] ?? process.env.SEED_IMAGES_DIR,
    avatarsDir: values['avatars-dir'] ?? process.env.SEED_AVATARS_DIR,
    toursDir: values['tours-dir'] ?? process.env.SEED_TOURS_DIR,
    limit,
    photosPerApartment,
    tourApartments,
    dryRun: values['dry-run'],
    skipCloudinary: values['skip-cloudinary'],
    reset: values.reset,
    confirmReset: values['confirm-reset'],
    seed,
  };
}

/**
 * Loads prepared image manifest (preferred) or walks raw image directories.
 * @param {string | undefined} imagesDir
 */
function loadImagePool(imagesDir) {
  /** @type {Record<string, string[]>} */
  const pool = {
    living: [],
    bedroom: [],
    bathroom: [],
  };

  if (!imagesDir || !existsSync(imagesDir)) {
    return pool;
  }

  const root = resolve(imagesDir);
  const manifestFile = join(root, 'manifest.json');
  if (existsSync(manifestFile)) {
    const manifest = JSON.parse(readFileSync(manifestFile, 'utf8'));
    for (const key of Object.keys(pool)) {
      if (Array.isArray(manifest[key])) {
        pool[key] = manifest[key]
          .map((rel) => join(root, rel))
          .filter((p) => existsSync(p));
      }
    }
    return pool;
  }

  // Fallback: walk directory tree if prepare-images.py was not run
  const validExt = new Set(['.webp', '.jpg', '.jpeg', '.png']);
  /** @param {string} dir */
  function walk(dir) {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      const st = statSync(full);
      if (st.isDirectory()) {
        walk(full);
      } else if (validExt.has(extname(entry).toLowerCase())) {
        const lower = full.toLowerCase();
        if (lower.includes('bed')) pool.bedroom.push(full);
        else if (lower.includes('bath')) pool.bathroom.push(full);
        else if (lower.includes('living') || lower.includes('lounge') || lower.includes('salon'))
          pool.living.push(full);
      }
    }
  }
  walk(root);
  return pool;
}

/**
 * Selects N photo descriptors (living, bedroom, bathroom) for a single apartment.
 */
function selectPhotosForApartment(pool, aptIndex, count) {
  const allFallback = [
    ...pool.living,
    ...pool.bedroom,
    ...pool.bathroom,
  ];

  const plan = [
    { category: 'living', caption: 'Living room' },
    { category: 'bedroom', caption: 'Bedroom' },
    { category: 'bathroom', caption: 'Bathroom' },
  ];

  const chosen = [];
  for (let i = 0; i < count; i += 1) {
    const slot = plan[i % plan.length];
    const bucket = pool[slot.category];
    let filePath = null;
    if (bucket && bucket.length > 0) {
      filePath = bucket[(aptIndex + Math.floor(i / plan.length)) % bucket.length];
    } else if (allFallback.length > 0) {
      filePath = allFallback[(aptIndex * count + i) % allFallback.length];
    }
    chosen.push({
      display_order: i,
      caption: slot.caption,
      filePath,
    });
  }
  return chosen;
}

/**
 * Loads prepared cat avatar manifest (preferred) or walks raw avatar directories.
 * @param {string | undefined} avatarsDir
 */
function loadAvatarPool(avatarsDir) {
  /** @type {{ cats: string[] }} */
  const pool = { cats: [] };
  if (!avatarsDir || !existsSync(avatarsDir)) {
    return pool;
  }

  const root = resolve(avatarsDir);
  const manifestFile = join(root, 'manifest.json');
  if (existsSync(manifestFile)) {
    const manifest = JSON.parse(readFileSync(manifestFile, 'utf8'));
    if (Array.isArray(manifest.cats)) {
      pool.cats = manifest.cats
        .map((rel) => join(root, rel))
        .filter((p) => existsSync(p));
    }
    return pool;
  }

  const validExt = new Set(['.webp', '.jpg', '.jpeg', '.png']);
  /** @param {string} dir */
  function walk(dir) {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      const st = statSync(full);
      if (st.isDirectory()) {
        walk(full);
      } else if (validExt.has(extname(entry).toLowerCase())) {
        pool.cats.push(full);
      }
    }
  }
  walk(root);
  return pool;
}

function selectAvatarForUser(pool, userIndex) {
  if (pool.cats.length === 0) {
    return null;
  }
  return pool.cats[userIndex % pool.cats.length];
}

/**
 * Loads prepared 2:1 equirectangular 360 tour panoramas from manifest.json.
 * @param {string | undefined} toursDir
 */
function loadTourPool(toursDir) {
  if (!toursDir || !existsSync(toursDir)) {
    return [];
  }
  const root = resolve(toursDir);
  const manifestFile = join(root, 'manifest.json');
  if (!existsSync(manifestFile)) {
    return [];
  }
  const manifest = JSON.parse(readFileSync(manifestFile, 'utf8'));
  if (!Array.isArray(manifest.panoramas)) {
    return [];
  }
  return manifest.panoramas
    .map((p) => ({
      slug: String(p.slug || 'room'),
      label: String(p.label || 'Room').slice(0, 40),
      panoramaPath: join(root, String(p.panorama)),
      thumbnailPath: join(root, String(p.thumbnail)),
      width: Number(p.width) || 2048,
      height: Number(p.height) || 1024,
    }))
    .filter((p) => existsSync(p.panoramaPath) && existsSync(p.thumbnailPath));
}

function buildFallbackSyntheticEgyptRows(count) {
  const cities = [
    { city: 'Cairo', region: 'New Cairo', area: 145, beds: 3, baths: 2, rent: 24000 },
    { city: 'Cairo', region: 'Maadi', area: 130, beds: 2, baths: 2, rent: 22000 },
    { city: 'Cairo', region: 'Zamalek', area: 165, beds: 3, baths: 2, rent: 38000 },
    { city: 'Cairo', region: 'Nasr City', area: 115, beds: 2, baths: 1, rent: 13500 },
    { city: 'Cairo', region: 'Heliopolis', area: 140, beds: 3, baths: 2, rent: 19500 },
    { city: 'Giza', region: 'Dokki', area: 120, beds: 2, baths: 1, rent: 18000 },
    { city: 'Giza', region: 'Mohandessin', area: 150, beds: 3, baths: 2, rent: 23000 },
    { city: 'Giza', region: 'Sheikh Zayed', area: 160, beds: 3, baths: 2, rent: 26000 },
    { city: 'Giza', region: '6th of October', area: 110, beds: 2, baths: 1, rent: 11500 },
    { city: 'Alexandria', region: 'Smouha', area: 125, beds: 2, baths: 2, rent: 14000 },
    { city: 'Alexandria', region: 'Gleem', area: 155, beds: 3, baths: 2, rent: 21000 },
  ];

  const rows = [];
  for (let i = 0; i < count; i += 1) {
    const tpl = cities[i % cities.length];
    rows.push({
      type: i % 9 === 0 ? 'Studio' : 'Apartment',
      city: tpl.city,
      region: tpl.region,
      size: String(tpl.area + ((i * 7) % 35)),
      bedrooms: String(i % 9 === 0 ? 1 : tpl.beds),
      bathrooms: String(tpl.baths),
      floor: String((i % 10) + 1),
      furnished: i % 6 === 0 ? 'No' : 'Yes',
      for_rent: 'Yes',
      price: String(tpl.rent + ((i * 500) % 6000)),
      amenities: 'wifi, air conditioning, elevator, balcony, washing machine',
    });
  }
  return rows;
}

/**
 * Generates deterministic Egyptian user accounts across all Nuzulna roles:
 * 2 admins, 25 moderators, 50 staff (35 field + 15 office), 100 landlords, 250 standard users.
 */
function buildSyntheticUsers(rng, passwordHash) {
  const users = [];
  let seq = 1;

  const pushUser = ({
    role_type,
    user_name,
    email,
    first_name,
    second_name,
    display_name,
    gender,
    year,
    location,
    workplace,
    about,
    open_to_housemates = false,
  }) => {
    const month = ((seq * 3) % 12) + 1;
    const day = ((seq * 7) % 28) + 1;
    const national_id = generateEgyptianNationalId({
      index: seq,
      year,
      month,
      day,
      gender,
    });
    const birth_date = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const phone_number = generateEgyptianPhone(seq);
    seq += 1;

    users.push({
      user_name,
      email,
      national_id,
      gender,
      birth_date,
      role_type,
      account_status: 'active',
      password_hash: passwordHash,
      display_name,
      first_name,
      second_name,
      phone_number,
      location,
      workplace,
      about,
      open_to_housemates,
      ok_with_smoking: role_type === 'standard' ? rng() > 0.72 : null,
      ok_with_pets: role_type === 'standard' ? rng() > 0.65 : null,
      ok_with_guests: role_type === 'standard' ? rng() > 0.4 : null,
      ok_with_late_hours: role_type === 'standard' ? rng() > 0.55 : null,
      languages:
        seq % 3 === 0 ? ['arabic'] : ['arabic', 'english'],
    });
    return users[users.length - 1];
  };

  // 2 Admins
  pushUser({
    role_type: 'admin',
    user_name: 'nuzulna_admin',
    email: 'admin@nuzulna.eg',
    first_name: 'Karim',
    second_name: 'El-Masry',
    display_name: 'Karim El-Masry (Admin)',
    gender: 'male',
    year: 1991,
    location: 'New Cairo, Cairo',
    workplace: 'Nuzulna HQ',
    about: 'Platform administrator managing operations, staff, and quality gates.',
  });
  pushUser({
    role_type: 'admin',
    user_name: 'nuzulna_admin_2',
    email: 'admin2@nuzulna.eg',
    first_name: 'Nour',
    second_name: 'El-Sayed',
    display_name: 'Nour El-Sayed (Admin)',
    gender: 'female',
    year: 1993,
    location: 'Maadi, Cairo',
    workplace: 'Nuzulna HQ',
    about: 'Co-administrator overseeing trust & safety, moderation, and platform analytics.',
  });

  // 25 Moderators
  const modCities = ['New Cairo, Cairo', 'Dokki, Giza', 'Smouha, Alexandria', 'Maadi, Cairo', 'Sheikh Zayed, Giza'];
  for (let i = 0; i < 25; i += 1) {
    const gender = i % 2 === 0 ? 'female' : 'male';
    const first = pick(rng, gender === 'male' ? MALE_FIRST_NAMES : FEMALE_FIRST_NAMES);
    const last = pick(rng, LAST_NAMES);
    pushUser({
      role_type: 'moderator',
      user_name: `mod_egypt_${i + 1}`,
      email: `moderator${i + 1}@nuzulna.eg`,
      first_name: first,
      second_name: last,
      display_name: `${first} ${last}`,
      gender,
      year: 1990 + (i % 9),
      location: modCities[i % modCities.length],
      workplace: 'Nuzulna Moderation Desk',
      about: 'Operational moderator overseeing property verifications and staff dispatch.',
    });
  }

  // 50 Staff (35 field + 15 office)
  const staffMeta = [];
  for (let i = 0; i < 50; i += 1) {
    const gender = i % 2 === 0 ? 'male' : 'female';
    const first = pick(rng, gender === 'male' ? MALE_FIRST_NAMES : FEMALE_FIRST_NAMES);
    const last = pick(rng, LAST_NAMES);
    const staffType = i < 35 ? 'field' : 'office';
    const u = pushUser({
      role_type: 'staff',
      user_name: `staff_${staffType}_${i + 1}`,
      email: `staff${i + 1}@nuzulna.eg`,
      first_name: first,
      second_name: last,
      display_name: `${first} ${last}`,
      gender,
      year: 1992 + (i % 8),
      location: modCities[i % modCities.length],
      workplace: 'Nuzulna Field Operations',
      about:
        staffType === 'field'
          ? 'Field inspector handling on-site apartment verifications and accompanied viewings.'
          : 'Operations coordinator managing rental applications and extensions.',
    });
    staffMeta.push({
      user: u,
      staff_type: staffType,
      job_title:
        staffType === 'field'
          ? 'Field Inspection Specialist'
          : 'Tenancy Operations Coordinator',
      salary: staffType === 'field' ? 12500 + (i % 10) * 500 : 14000 + (i % 10) * 500,
      hire_date: `2025-0${(i % 8) + 1}-15`,
      working_hours: 40,
      status: 'active',
    });
  }

  // 100 Landlords (20 agencies + 80 individuals)
  const landlordMeta = [];
  for (let i = 0; i < 100; i += 1) {
    const isAgency = i < 20;
    const gender = i % 2 === 0 ? 'male' : 'female';
    const first = pick(rng, gender === 'male' ? MALE_FIRST_NAMES : FEMALE_FIRST_NAMES);
    const last = pick(rng, LAST_NAMES);
    const baseAgency = LANDLORD_AGENCIES[i % LANDLORD_AGENCIES.length];
    const branchSuffix = i >= LANDLORD_AGENCIES.length ? ` Branch ${Math.floor(i / LANDLORD_AGENCIES.length) + 1}` : '';
    const agencyName = isAgency ? `${baseAgency}${branchSuffix}` : null;
    const u = pushUser({
      role_type: 'landlord',
      user_name: `landlord_eg_${i + 1}`,
      email: `landlord${i + 1}@nuzulna.eg`,
      first_name: first,
      second_name: last,
      display_name: agencyName ?? `${first} ${last}`,
      gender,
      year: 1974 + (i % 22),
      location: modCities[i % modCities.length],
      workplace: agencyName ?? 'Independent Property Owner',
      about: isAgency
        ? `${agencyName} manages verified residential apartments across Greater Cairo and Alexandria.`
        : `Independent Egyptian landlord offering verified furnished and unfurnished apartments.`,
    });
    landlordMeta.push({
      user: u,
      owner_type: isAgency ? 'agency' : 'individual',
      business_name: agencyName,
      business_phone: generateEgyptianPhone(1000 + i),
      registration_no: isAgency ? `EG-REG-${202600 + i}` : null,
      about: u.about,
    });
  }

  // 250 Standard Users (students & young professionals)
  const standardCities = [
    'Maadi, Cairo',
    'New Cairo, Cairo',
    'Dokki, Giza',
    'Sheikh Zayed, Giza',
    'Nasr City, Cairo',
    'Smouha, Alexandria',
  ];
  for (let i = 0; i < 250; i += 1) {
    const gender = i % 2 === 0 ? 'male' : 'female';
    const first = pick(rng, gender === 'male' ? MALE_FIRST_NAMES : FEMALE_FIRST_NAMES);
    const last = pick(rng, LAST_NAMES);
    const birthYear = 1995 + (i % 10); // 1995..2004
    pushUser({
      role_type: 'standard',
      user_name: `tenant_eg_${i + 1}`,
      email: `user${i + 1}@nuzulna.eg`,
      first_name: first,
      second_name: last,
      display_name: `${first} ${last}`,
      gender,
      year: birthYear,
      location: standardCities[i % standardCities.length],
      workplace: WORKPLACES[i % WORKPLACES.length],
      about: 'Looking for a verified apartment or quiet private room with compatible housemates.',
      open_to_housemates: i % 3 !== 0,
    });
  }

  return { users, staffMeta, landlordMeta };
}

/**
 * Concurrency-limited promise runner with retry/backoff.
 */
async function runWithConcurrency(items, concurrency, worker) {
  const results = new Array(items.length);
  let cursor = 0;

  async function next() {
    while (cursor < items.length) {
      const idx = cursor;
      cursor += 1;
      results[idx] = await worker(items[idx], idx);
    }
  }

  const workers = Array.from(
    { length: Math.min(concurrency, items.length) },
    () => next(),
  );
  await Promise.all(workers);
  return results;
}

async function uploadToCloudinaryWithRetry(filePath, folder, publicId) {
  let lastError;
  for (let attempt = 1; attempt <= CLOUDINARY_MAX_RETRIES; attempt += 1) {
    try {
      const res = await cloudinary.uploader.upload(filePath, {
        folder,
        public_id: publicId,
        resource_type: 'image',
        type: 'upload',
        overwrite: true,
      });
      return {
        photo_url: res.secure_url,
        public_id: res.public_id,
      };
    } catch (error) {
      lastError = error;
      const delayMs = 400 * 2 ** (attempt - 1);
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
  throw lastError;
}

function buildAmenitiesForApartment(rng, apt, amenityIdByName) {
  const picked = new Set(['Wi-Fi', 'Water Heater', 'Natural Gas']);
  if (apt.furnished) {
    picked.add('Refrigerator');
    picked.add('Washing Machine');
    picked.add('Kitchen Appliances');
  }
  if (apt.floor_number >= 3) {
    picked.add('Elevator');
  }
  if (apt.raw_amenities.includes('ac') || apt.raw_amenities.includes('air') || rng() > 0.25) {
    picked.add('Air Conditioning');
  }
  if (apt.raw_amenities.includes('balcony') || rng() > 0.4) {
    picked.add('Balcony');
  }
  if (apt.raw_amenities.includes('security') || rng() > 0.45) {
    picked.add('24/7 Security');
  }
  if (rng() > 0.5) picked.add('Study Desk');
  if (rng() > 0.55) picked.add('Microwave');
  if (rng() > 0.6) picked.add('Smart TV');
  if (rng() > 0.65) picked.add('Parking');

  const rows = [];
  for (const name of picked) {
    const amenityId = amenityIdByName.get(name);
    if (!amenityId) continue;
    const quantity =
      name === 'Air Conditioning' ? Math.max(1, Math.min(apt.bedroom_count, 3)) : 1;
    rows.push({ amenity_id: amenityId, quantity });
  }
  return rows;
}

async function deleteCloudinaryAssetsByPublicIds(publicIds) {
  if (publicIds.length === 0) return;

  console.log(`Deleting ${publicIds.length} existing Cloudinary assets by public_id...`);
  let deletedCount = 0;

  for (let i = 0; i < publicIds.length; i += 100) {
    const batch = publicIds.slice(i, i + 100);
    let lastError;
    for (let attempt = 1; attempt <= CLOUDINARY_MAX_RETRIES; attempt += 1) {
      try {
        const res = await cloudinary.api.delete_resources(batch, {
          resource_type: 'image',
          type: 'upload',
          invalidate: true,
        });
        const deletedMap = res?.deleted ?? {};
        for (const pid of batch) {
          if (deletedMap[pid] === 'deleted') {
            deletedCount += 1;
          }
        }
        lastError = null;
        break;
      } catch (error) {
        lastError = error;
        const delayMs = 400 * 2 ** (attempt - 1);
        await new Promise((r) => setTimeout(r, delayMs));
      }
    }
    if (lastError) {
      console.warn(
        `Warning: failed to delete Cloudinary batch (${batch.length} assets): ${lastError?.message ?? lastError}`,
      );
    }
  }

  console.log(`Cloudinary cleanup finished: ${deletedCount}/${publicIds.length} assets deleted.`);
}

async function runReset(client, { useCloudinary }) {
  if (useCloudinary) {
    const aptPhotosRes = await client.query(
      `SELECT DISTINCT public_id FROM apartment_photos WHERE public_id IS NOT NULL`,
    );
    const avatarRes = await client.query(
      `SELECT DISTINCT profile_picture_public_id AS public_id FROM profiles WHERE profile_picture_public_id IS NOT NULL`,
    );
    const tourPanoRes = await client.query(
      `SELECT DISTINCT panorama_public_id AS public_id FROM apartment_tour_assets WHERE panorama_public_id IS NOT NULL`,
    );
    const tourThumbRes = await client.query(
      `SELECT DISTINCT thumbnail_public_id AS public_id FROM apartment_tour_assets WHERE thumbnail_public_id IS NOT NULL`,
    );

    const allPublicIds = [
      ...new Set([
        ...aptPhotosRes.rows.map((r) => r.public_id),
        ...avatarRes.rows.map((r) => r.public_id),
        ...tourPanoRes.rows.map((r) => r.public_id),
        ...tourThumbRes.rows.map((r) => r.public_id),
      ]),
    ].filter(Boolean);

    if (allPublicIds.length > 0) {
      await deleteCloudinaryAssetsByPublicIds(allPublicIds);
    }
  }

  console.log('Resetting database tables (preserving schema & sentinel user)...');
  await client.query(`
    TRUNCATE TABLE
      person_reviews,
      property_reviews,
      extension_requests,
      contract_events,
      contracts,
      viewing_appointments,
      viewing_requests,
      rental_applications,
      accommodation_proposals,
      housing_wanted_posts,
      listings,
      apartment_verifications,
      verification_requests,
      apartment_tour_assets,
      apartment_tours,
      apartment_amenities,
      apartment_photos,
      rooms,
      apartments,
      assignment_events,
      staff_assignments,
      amenities,
      campuses,
      universities,
      landlords,
      staff,
      moderators,
      admins,
      profile_languages,
      profiles,
      user_credentials,
      oauth_accounts,
      user_sessions,
      verification_tokens,
      users
    RESTART IDENTITY CASCADE;
  `);

  await client.query(`
    INSERT INTO users (user_id, user_name, email, national_id, role_type, account_status)
    OVERRIDING SYSTEM VALUE
    VALUES (-1, 'deleted_user', 'deleted@nuzulna.invalid', '20001018800011', 'standard', 'deactivated')
    ON CONFLICT (user_id) DO NOTHING;
  `);
}

async function main() {
  const opts = parseCliArgs();
  const rng = createRng(opts.seed);

  let rawRows;
  if (opts.csvPath && existsSync(opts.csvPath)) {
    console.log(`Reading CSV dataset: ${opts.csvPath}`);
    rawRows = parseCsv(readFileSync(opts.csvPath, 'utf8'));
  } else {
    console.log(
      'No CSV file supplied or found; generating normalized Egyptian fallback dataset rows for validation/dry-run.',
    );
    rawRows = buildFallbackSyntheticEgyptRows(opts.limit * 2);
  }

  const normalizedApts = normalizeEgyptApartments(rawRows, { limit: opts.limit });
  if (normalizedApts.length === 0) {
    throw new Error('Zero valid Egyptian apartment rows remained after normalization.');
  }

  const imagePool = loadImagePool(opts.imagesDir);
  const totalPoolImages = Object.values(imagePool).reduce((acc, arr) => acc + arr.length, 0);
  if (!opts.dryRun && !opts.skipCloudinary && totalPoolImages === 0) {
    throw new Error(
      `No image files found in --images-dir (${opts.imagesDir ?? 'unset'}). Pass a valid image directory or --skip-cloudinary.`,
    );
  }
  const avatarPool = loadAvatarPool(opts.avatarsDir);
  const totalAvatarImages = avatarPool.cats.length;
  const tourPool = loadTourPool(opts.toursDir);
  console.log(
    `Normalized ${normalizedApts.length} Egyptian apartments (native rental rows: ${normalizedApts.filter((a) => a.is_native_rental).length}). Image pool files: ${totalPoolImages}. Cat avatar pool files: ${totalAvatarImages}. 360 tour panoramas: ${tourPool.length}.`,
  );

  const demoPassword = process.env.SEED_DEFAULT_PASSWORD || 'Nuzulna@2026!';
  const sharedPasswordHash = await argon2.hash(demoPassword, {
    type: argon2.argon2id,
  });
  const { users, staffMeta, landlordMeta } = buildSyntheticUsers(rng, sharedPasswordHash);

  // Split apartments: ~96% verified & listed, ~4% pending/assigned in verification queue
  const unverifiedQueueCount = Math.max(4, Math.floor(normalizedApts.length * 0.04));
  const verifiedAptCount = normalizedApts.length - unverifiedQueueCount;

  // Plan rooms & listings per verified apartment
  const plannedListings = [];
  const plannedRooms = [];
  for (let i = 0; i < verifiedAptCount; i += 1) {
    const apt = normalizedApts[i];
    const useRoomsMode = apt.bedroom_count >= 2 && i % 10 < 4; // ~40% rooms mode
    const isPaused = i % 20 === 19; // ~5% paused listings
    const status = isPaused ? 'paused' : 'published';

    if (useRoomsMode) {
      const roomAreaBase = Math.max(12, Math.round((apt.total_area_m2 * 0.55) / apt.bedroom_count));
      const roomRentBase = Math.round(
        Math.max(2200, (apt.monthly_rent * 1.15) / apt.bedroom_count) / 100,
      ) * 100;

      for (let r = 1; r <= apt.bedroom_count; r += 1) {
        const hasPrivBath = r === 1 && apt.bathroom_count >= 2;
        const roomRent = roomRentBase + (hasPrivBath ? 600 : 0);
        plannedRooms.push({
          aptIdx: i,
          room_number: r,
          area_m2: roomAreaBase + (r === 1 ? 3 : 0),
          has_private_bathroom: hasPrivBath,
          furnished: apt.furnished,
          description: `Private single-occupant bedroom #${r} in ${apt.neighborhood}, ${apt.city}${hasPrivBath ? ' with private en-suite bathroom' : ''}.`,
        });
        plannedListings.push({
          aptIdx: i,
          room_number: r,
          rental_mode: 'rooms',
          title: `Private Room #${r} in ${apt.neighborhood}, ${apt.city}`,
          description: `${apt.furnished ? 'Furnished' : 'Unfurnished'} private room (#${r} of ${apt.bedroom_count}) inside a ${Math.round(apt.total_area_m2)} m² apartment in ${apt.neighborhood}. Shared kitchen & living area.`,
          rent: roomRent,
          deposit: roomRent,
          payment_frequency: 'monthly',
          rules: 'No indoor smoking. Quiet hours 11 PM - 7 AM. Single occupant per room.',
          listing_status: status,
        });
      }
    } else {
      plannedListings.push({
        aptIdx: i,
        room_number: null,
        rental_mode: 'whole',
        title: `${apt.property_label} in ${apt.neighborhood}, ${apt.city}`,
        description: apt.description,
        rent: apt.monthly_rent,
        deposit: apt.monthly_rent * (i % 3 === 0 ? 2 : 1),
        payment_frequency: i % 8 === 0 ? 'quarterly' : 'monthly',
        rules: 'Respect building quiet hours. Standard residential lease.',
        listing_status: status,
      });
    }
  }

  if (opts.dryRun) {
    const samplePhotos = selectPhotosForApartment(imagePool, 0, opts.photosPerApartment);
    const sampleAvatar = selectAvatarForUser(avatarPool, 0);
    const estPublishedApts = Math.round(verifiedAptCount * 0.95);
    const estPosts = Math.max(
      40,
      Math.floor(Math.max(users.filter((u) => u.role_type === 'standard').length * 0.45, normalizedApts.length * 0.35)),
    );
    console.log('\n=== DRY RUN SUMMARY ===');
    console.log({
      users: users.length,
      admins: users.filter((u) => u.role_type === 'admin').length,
      moderators: users.filter((u) => u.role_type === 'moderator').length,
      staff: staffMeta.length,
      landlords: landlordMeta.length,
      standard_users: users.filter((u) => u.role_type === 'standard').length,
      universities: UNIVERSITIES_SEED.length,
      amenities: AMENITIES_CATALOG.length,
      apartments: normalizedApts.length,
      verified_apartments: verifiedAptCount,
      open_verification_queue: unverifiedQueueCount,
      rooms: plannedRooms.length,
      listings: plannedListings.length,
      estimated_housing_posts: estPosts,
      estimated_completed_stay_apts: Math.floor(estPublishedApts * 0.4),
      estimated_active_contracts: Math.floor(estPublishedApts * 0.2),
      planned_photos: normalizedApts.length * opts.photosPerApartment,
      planned_avatars: users.length,
      planned_tour_apartments: Math.min(opts.tourApartments, verifiedAptCount),
      sample_apartment: normalizedApts[0],
      sample_photos: samplePhotos,
      sample_avatar: sampleAvatar,
    });
    return;
  }

  // Validate required runtime credentials
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('DATABASE_URL is required.');
  }

  const useCloudinary = !opts.skipCloudinary;
  const baseFolder = (process.env.CLOUDINARY_BASE_FOLDER || 'nuzulna').replace(/\/+$/, '');
  if (useCloudinary) {
    const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
    const apiKey = process.env.CLOUDINARY_API_KEY;
    const apiSecret = process.env.CLOUDINARY_API_SECRET;
    if (!cloudName || !apiKey || !apiSecret) {
      throw new Error(
        'CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET are required (or pass --skip-cloudinary).',
      );
    }
    cloudinary.config({
      cloud_name: cloudName,
      api_key: apiKey,
      api_secret: apiSecret,
      secure: true,
    });
  }

  const client = new Client({
    connectionString,
    connectionTimeoutMillis: 30000,
  });

  await client.connect();
  try {
    if (opts.reset) {
      if (!opts.confirmReset) {
        throw new Error('--reset requires --confirm-reset to prevent accidental data loss.');
      }
      await runReset(client, { useCloudinary });
    } else {
      const existingCheck = await client.query(
        `SELECT COUNT(*)::int AS cnt FROM apartments`,
      );
      if (existingCheck.rows[0].cnt > 0) {
        console.log(
          `Database already contains ${existingCheck.rows[0].cnt} apartments. Skipping duplicate seed (use --reset --confirm-reset to rebuild).`,
        );
        return;
      }
    }

    await client.query('BEGIN');
    const tDb1 = Date.now();

    // 1. Batch-insert Users, Profiles, Languages, Credentials, Subtypes
    const userRes = await client.query(
      `INSERT INTO users (
         user_name, email, email_verified_at, national_id, gender, birth_date, role_type, account_status
       )
       SELECT u_name, em, now(), nid, g::gender_type, bd::date, rt::user_role_type, ast::account_status
       FROM UNNEST($1::citext[], $2::citext[], $3::varchar[], $4::text[], $5::text[], $6::text[], $7::text[])
         AS t(u_name, em, nid, g, bd, rt, ast)
       RETURNING user_id, user_name`,
      [
        users.map((u) => u.user_name),
        users.map((u) => u.email),
        users.map((u) => u.national_id),
        users.map((u) => u.gender),
        users.map((u) => u.birth_date),
        users.map((u) => u.role_type),
        users.map((u) => u.account_status),
      ],
    );

    const userIdByUsername = new Map();
    for (const row of userRes.rows) {
      userIdByUsername.set(row.user_name, row.user_id);
    }

    await client.query(
      `INSERT INTO profiles (
         user_id, display_name, first_name, second_name, about, location, is_public,
         open_to_housemates, workplace, preferences, ok_with_smoking, ok_with_pets,
         ok_with_guests, ok_with_late_hours, phone_number
       )
       SELECT uid, dn, fn, sn, ab, loc, true, oth, wp, '{}'::jsonb, sm, pt, gu, lh, ph
       FROM UNNEST(
         $1::bigint[], $2::text[], $3::varchar[], $4::varchar[], $5::text[], $6::text[],
         $7::boolean[], $8::text[], $9::boolean[], $10::boolean[], $11::boolean[], $12::boolean[], $13::varchar[]
       ) AS t(uid, dn, fn, sn, ab, loc, oth, wp, sm, pt, gu, lh, ph)`,
      [
        users.map((u) => userIdByUsername.get(u.user_name)),
        users.map((u) => u.display_name),
        users.map((u) => u.first_name),
        users.map((u) => u.second_name),
        users.map((u) => u.about),
        users.map((u) => u.location),
        users.map((u) => u.open_to_housemates),
        users.map((u) => u.workplace),
        users.map((u) => u.ok_with_smoking),
        users.map((u) => u.ok_with_pets),
        users.map((u) => u.ok_with_guests),
        users.map((u) => u.ok_with_late_hours),
        users.map((u) => u.phone_number),
      ],
    );

    const langUserIds = [];
    const langValues = [];
    for (const u of users) {
      const uid = userIdByUsername.get(u.user_name);
      for (const lang of u.languages) {
        langUserIds.push(uid);
        langValues.push(lang);
      }
    }
    await client.query(
      `INSERT INTO profile_languages (user_id, language)
       SELECT uid, lang::languages FROM UNNEST($1::bigint[], $2::text[]) AS t(uid, lang)`,
      [langUserIds, langValues],
    );

    await client.query(
      `INSERT INTO user_credentials (user_id, password_hash)
       SELECT * FROM UNNEST($1::bigint[], $2::varchar[])`,
      [
        users.map((u) => userIdByUsername.get(u.user_name)),
        users.map((u) => u.password_hash),
      ],
    );

    const adminIds = users
      .filter((x) => x.role_type === 'admin')
      .map((x) => userIdByUsername.get(x.user_name));
    await client.query(
      `INSERT INTO admins (admin_id) SELECT * FROM UNNEST($1::bigint[])`,
      [adminIds],
    );

    const moderatorIds = users
      .filter((x) => x.role_type === 'moderator')
      .map((x) => userIdByUsername.get(x.user_name));
    await client.query(
      `INSERT INTO moderators (moderator_id) SELECT * FROM UNNEST($1::bigint[])`,
      [moderatorIds],
    );

    const fieldStaffIds = [];
    const officeStaffIds = [];
    const staffIdsAll = [];
    for (const s of staffMeta) {
      const sid = userIdByUsername.get(s.user.user_name);
      staffIdsAll.push(sid);
      if (s.staff_type === 'field') fieldStaffIds.push(sid);
      else officeStaffIds.push(sid);
    }
    await client.query(
      `INSERT INTO staff (staff_id, job_title, salary, hire_date, working_hours, status, staff_type)
       SELECT sid, jt, sal, hd::date, wh, st::staff_status, stp::staff_type
       FROM UNNEST($1::bigint[], $2::varchar[], $3::int[], $4::text[], $5::int[], $6::text[], $7::text[])
         AS t(sid, jt, sal, hd, wh, st, stp)`,
      [
        staffIdsAll,
        staffMeta.map((s) => s.job_title),
        staffMeta.map((s) => s.salary),
        staffMeta.map((s) => s.hire_date),
        staffMeta.map((s) => s.working_hours),
        staffMeta.map((s) => s.status),
        staffMeta.map((s) => s.staff_type),
      ],
    );

    const landlordIds = landlordMeta.map((l) => userIdByUsername.get(l.user.user_name));
    await client.query(
      `INSERT INTO landlords (landlord_id, owner_type, business_name, business_phone, registration_no, about)
       SELECT lid, ot::landlord_owner_type, bn, bp, rn, ab
       FROM UNNEST($1::bigint[], $2::text[], $3::varchar[], $4::varchar[], $5::varchar[], $6::text[])
         AS t(lid, ot, bn, bp, rn, ab)`,
      [
        landlordIds,
        landlordMeta.map((l) => l.owner_type),
        landlordMeta.map((l) => l.business_name),
        landlordMeta.map((l) => l.business_phone),
        landlordMeta.map((l) => l.registration_no),
        landlordMeta.map((l) => l.about),
      ],
    );

    const standardUserIds = users
      .filter((x) => x.role_type === 'standard')
      .map((x) => userIdByUsername.get(x.user_name));

    // 2. Universities & Campuses
    for (const uni of UNIVERSITIES_SEED) {
      await client.query(
        `INSERT INTO universities (university_id, name, city, website)
         VALUES ($1::uuid, $2, $3, $4)
         ON CONFLICT (name) DO NOTHING`,
        [uni.university_id, uni.name, uni.city, uni.website],
      );
      for (const campus of uni.campuses) {
        await client.query(
          `INSERT INTO campuses (university_id, campus_name, street_address)
           SELECT u.university_id, $2, $3
           FROM universities u WHERE u.name = $1
           ON CONFLICT DO NOTHING`,
          [uni.name, campus.campus_name, campus.street_address],
        );
      }
    }

    // 3. Amenities catalog
    const amRes = await client.query(
      `INSERT INTO amenities (name, category)
       SELECT * FROM UNNEST($1::varchar[], $2::varchar[])
       ON CONFLICT (name) DO UPDATE SET category = EXCLUDED.category
       RETURNING id, name`,
      [AMENITIES_CATALOG.map((a) => a.name), AMENITIES_CATALOG.map((a) => a.category)],
    );
    const amenityIdByName = new Map(amRes.rows.map((r) => [r.name, r.id]));

    // 4. Batch-insert Apartments & Apartment Amenities
    const apartmentOwnerIds = normalizedApts.map((_, i) => landlordIds[i % landlordIds.length]);
    const aptRes = await client.query(
      `INSERT INTO apartments (
         landlord_id, neighborhood, city, street_address, latitude, longitude,
         floor_number, total_area_m2, bedroom_count, bathroom_count, furnished
       )
       SELECT * FROM UNNEST(
         $1::bigint[], $2::varchar[], $3::varchar[], $4::varchar[],
         $5::numeric[], $6::numeric[], $7::int[], $8::numeric[],
         $9::int[], $10::int[], $11::boolean[]
       )
       RETURNING id`,
      [
        apartmentOwnerIds,
        normalizedApts.map((a) => a.neighborhood),
        normalizedApts.map((a) => a.city),
        normalizedApts.map((a) => a.street_address),
        normalizedApts.map((a) => a.latitude),
        normalizedApts.map((a) => a.longitude),
        normalizedApts.map((a) => a.floor_number),
        normalizedApts.map((a) => a.total_area_m2),
        normalizedApts.map((a) => a.bedroom_count),
        normalizedApts.map((a) => a.bathroom_count),
        normalizedApts.map((a) => a.furnished),
      ],
    );
    const apartmentIds = aptRes.rows.map((r) => r.id);

    const aaAptIds = [];
    const aaAmenityIds = [];
    const aaQty = [];
    for (let i = 0; i < normalizedApts.length; i += 1) {
      const amRows = buildAmenitiesForApartment(rng, normalizedApts[i], amenityIdByName);
      for (const am of amRows) {
        aaAptIds.push(apartmentIds[i]);
        aaAmenityIds.push(am.amenity_id);
        aaQty.push(am.quantity);
      }
    }
    await client.query(
      `INSERT INTO apartment_amenities (apartment_id, amenity_id, quantity)
       SELECT * FROM UNNEST($1::bigint[], $2::bigint[], $3::int[])`,
      [aaAptIds, aaAmenityIds, aaQty],
    );

    // Commit core entities before Cloudinary uploads so DB transaction stays short on Neon
    await client.query('COMMIT');
    console.log(
      `Inserted ${apartmentIds.length} apartments and ${users.length} users in ${((Date.now() - tDb1) / 1000).toFixed(2)}s.`,
    );
    const tUploadStart = Date.now();

    // 5. Upload Photos to Cloudinary (outside DB txn, concurrency-limited) & persist apartment_photos
    const photoJobs = [];
    for (let i = 0; i < apartmentIds.length; i += 1) {
      const aptId = apartmentIds[i];
      const selected = selectPhotosForApartment(imagePool, i, opts.photosPerApartment);
      for (const item of selected) {
        photoJobs.push({
          apartment_id: aptId,
          display_order: item.display_order,
          caption: item.caption,
          filePath: item.filePath,
        });
      }
    }

    console.log(
      `Processing ${photoJobs.length} apartment photos (${useCloudinary ? 'uploading to Cloudinary' : 'placeholder URLs'})...`,
    );

    const uploadedPhotos = await runWithConcurrency(
      photoJobs,
      CLOUDINARY_CONCURRENCY,
      async (job) => {
        if (useCloudinary && job.filePath) {
          const folder = `${baseFolder}/apartments/${job.apartment_id}`;
          const publicId = `apt_${job.display_order}`;
          const uploaded = await uploadToCloudinaryWithRetry(
            job.filePath,
            folder,
            publicId,
          );
          return {
            apartment_id: job.apartment_id,
            photo_url: uploaded.photo_url,
            public_id: uploaded.public_id,
            caption: job.caption,
            display_order: job.display_order,
          };
        }

        const pid = `${baseFolder}/apartments/${job.apartment_id}/apt_${job.display_order}`;
        return {
          apartment_id: job.apartment_id,
          photo_url: `https://res.cloudinary.com/demo/image/upload/v1/${pid}.webp`,
          public_id: pid,
          caption: job.caption,
          display_order: job.display_order,
        };
      },
    );

    const avatarJobs = [];
    if (totalAvatarImages > 0 || opts.skipCloudinary) {
      for (let i = 0; i < users.length; i += 1) {
        const userId = userIdByUsername.get(users[i].user_name);
        const filePath = selectAvatarForUser(avatarPool, i);
        if (useCloudinary && !filePath) continue;
        avatarJobs.push({ user_id: userId, filePath });
      }
    }

    let uploadedAvatars = [];
    if (avatarJobs.length > 0) {
      console.log(
        `Processing ${avatarJobs.length} profile avatars (${useCloudinary ? 'uploading cat avatars to Cloudinary' : 'placeholder URLs'})...`,
      );
      uploadedAvatars = await runWithConcurrency(
        avatarJobs,
        CLOUDINARY_CONCURRENCY,
        async (job) => {
          if (useCloudinary && job.filePath) {
            const folder = `${baseFolder}/profiles/${job.user_id}`;
            const uploaded = await uploadToCloudinaryWithRetry(
              job.filePath,
              folder,
              'avatar_0',
            );
            return {
              user_id: job.user_id,
              profile_picture_url: uploaded.photo_url,
              profile_picture_public_id: uploaded.public_id,
            };
          }
          const pid = `${baseFolder}/profiles/${job.user_id}/avatar_0`;
          return {
            user_id: job.user_id,
            profile_picture_url: `https://res.cloudinary.com/demo/image/upload/v1/${pid}.webp`,
            profile_picture_public_id: pid,
          };
        },
      );
    }

    const tourTargetCount = Math.min(opts.tourApartments, verifiedAptCount);
    const tourNodeJobs = [];
    const tourMetaByApt = new Map();
    if (tourTargetCount > 0 && (tourPool.length >= 2 || opts.skipCloudinary)) {
      const fallbackTemplates = [
        { slug: 'living-room', label: 'Living Room', width: 2048, height: 1024 },
        { slug: 'master-bedroom', label: 'Master Bedroom', width: 2048, height: 1024 },
        { slug: 'kitchen-dining', label: 'Kitchen & Dining', width: 2048, height: 1024 },
      ];
      const nodesPerApt = tourPool.length >= 4 ? 4 : tourPool.length >= 2 ? tourPool.length : 3;

      for (let tIdx = 0; tIdx < tourTargetCount; tIdx += 1) {
        const aptId = apartmentIds[tIdx];
        const status = tourTargetCount >= 3 && tIdx === tourTargetCount - 1 ? 'draft' : 'published';
        const aptNodes = [];

        for (let r = 0; r < nodesPerApt; r += 1) {
          const tpl =
            tourPool.length >= 2
              ? tourPool[(tIdx * 3 + r) % tourPool.length]
              : fallbackTemplates[r % fallbackTemplates.length];
          const cleanSlug = String(tpl.slug || 'room')
            .replace(/[^a-zA-Z0-9_-]/g, '_')
            .slice(0, 80);
          const nodeId = `${cleanSlug || 'room'}_${r + 1}`;
          const rawName = String(tpl.label || `Room ${r + 1}`).trim();
          const name = rawName.length >= 2 ? rawName.slice(0, 40) : `Room ${r + 1}`;

          aptNodes.push({
            node_id: nodeId,
            name,
            width: tpl.width || 2048,
            height: tpl.height || 1024,
            initialYaw: (r * 60) % 360,
          });
          tourNodeJobs.push({
            apartment_id: aptId,
            node_id: nodeId,
            width: tpl.width || 2048,
            height: tpl.height || 1024,
            panoramaPath: tpl.panoramaPath || null,
            thumbnailPath: tpl.thumbnailPath || null,
          });
        }

        tourMetaByApt.set(aptId, {
          apartment_id: aptId,
          status,
          start_node: aptNodes[0].node_id,
          nodesMeta: aptNodes,
        });
      }
    }

    let uploadedTourAssets = [];
    if (tourNodeJobs.length > 0) {
      console.log(
        `Processing ${tourNodeJobs.length} 360° tour panorama nodes across ${tourMetaByApt.size} apartments (${useCloudinary ? 'uploading WebP equirectangular panoramas to Cloudinary' : 'placeholder URLs'})...`,
      );
      uploadedTourAssets = await runWithConcurrency(
        tourNodeJobs,
        CLOUDINARY_CONCURRENCY,
        async (job) => {
          const folder = `${baseFolder}/apartments/${job.apartment_id}/tour`;
          const panoPublicId = `pano_${job.node_id}`;
          const thumbPublicId = `pano_thumb_${job.node_id}`;

          if (useCloudinary && job.panoramaPath && job.thumbnailPath) {
            const [panoUp, thumbUp] = await Promise.all([
              uploadToCloudinaryWithRetry(job.panoramaPath, folder, panoPublicId),
              uploadToCloudinaryWithRetry(job.thumbnailPath, folder, thumbPublicId),
            ]);
            return {
              apartment_id: job.apartment_id,
              node_id: job.node_id,
              panorama_url: panoUp.photo_url,
              panorama_public_id: panoUp.public_id,
              thumbnail_url: thumbUp.photo_url,
              thumbnail_public_id: thumbUp.public_id,
              width: job.width,
              height: job.height,
            };
          }

          return {
            apartment_id: job.apartment_id,
            node_id: job.node_id,
            panorama_url: `https://res.cloudinary.com/demo/image/upload/v1/${folder}/${panoPublicId}.webp`,
            panorama_public_id: `${folder}/${panoPublicId}`,
            thumbnail_url: `https://res.cloudinary.com/demo/image/upload/v1/${folder}/${thumbPublicId}.webp`,
            thumbnail_public_id: `${folder}/${thumbPublicId}`,
            width: job.width,
            height: job.height,
          };
        },
      );
    }

    console.log(
      `Cloudinary uploads finished in ${((Date.now() - tUploadStart) / 1000).toFixed(2)}s.`,
    );
    const tDb2 = Date.now();
    await client.query('BEGIN');

    if (uploadedAvatars.length > 0) {
      await client.query(
        `UPDATE profiles p
         SET profile_picture_url = v.url,
             profile_picture_public_id = v.pid
         FROM UNNEST($1::bigint[], $2::text[], $3::text[]) AS v(uid, url, pid)
         WHERE p.user_id = v.uid`,
        [
          uploadedAvatars.map((a) => a.user_id),
          uploadedAvatars.map((a) => a.profile_picture_url),
          uploadedAvatars.map((a) => a.profile_picture_public_id),
        ],
      );
    }

    for (let i = 0; i < uploadedPhotos.length; i += 200) {
      const batch = uploadedPhotos.slice(i, i + 200);
      const aptIdsArr = batch.map((b) => b.apartment_id);
      const urlsArr = batch.map((b) => b.photo_url);
      const pidsArr = batch.map((b) => b.public_id);
      const capsArr = batch.map((b) => b.caption);
      const ordArr = batch.map((b) => b.display_order);

      await client.query(
        `INSERT INTO apartment_photos (apartment_id, photo_url, public_id, caption, display_order)
         SELECT * FROM UNNEST($1::bigint[], $2::text[], $3::text[], $4::varchar[], $5::int[])`,
        [aptIdsArr, urlsArr, pidsArr, capsArr, ordArr],
      );
    }

    const tourPlans = [];
    if (uploadedTourAssets.length > 0) {
      await client.query(
        `INSERT INTO apartment_tour_assets (
           apartment_id, node_id, panorama_url, panorama_public_id,
           thumbnail_url, thumbnail_public_id, width, height
         )
         SELECT * FROM UNNEST(
           $1::bigint[], $2::varchar[], $3::text[], $4::text[],
           $5::text[], $6::text[], $7::int[], $8::int[]
         )`,
        [
          uploadedTourAssets.map((a) => a.apartment_id),
          uploadedTourAssets.map((a) => a.node_id),
          uploadedTourAssets.map((a) => a.panorama_url),
          uploadedTourAssets.map((a) => a.panorama_public_id),
          uploadedTourAssets.map((a) => a.thumbnail_url),
          uploadedTourAssets.map((a) => a.thumbnail_public_id),
          uploadedTourAssets.map((a) => a.width),
          uploadedTourAssets.map((a) => a.height),
        ],
      );

      const assetsByApt = new Map();
      for (const a of uploadedTourAssets) {
        const list = assetsByApt.get(a.apartment_id) ?? [];
        list.push(a);
        assetsByApt.set(a.apartment_id, list);
      }

      for (const [aptId, meta] of tourMetaByApt.entries()) {
        const assetList = assetsByApt.get(aptId) ?? [];
        const assetByNode = new Map(assetList.map((a) => [a.node_id, a]));
        const nodes = meta.nodesMeta.map((n, r) => {
          const asset = assetByNode.get(n.node_id);
          const links = [];
          if (r > 0) {
            links.push({
              node_id: meta.nodesMeta[r - 1].node_id,
              yaw: 180,
              pitch: -5,
            });
          }
          if (r < meta.nodesMeta.length - 1) {
            links.push({
              node_id: meta.nodesMeta[r + 1].node_id,
              yaw: 25,
              pitch: -4,
            });
          }
          return {
            id: n.node_id,
            name: n.name,
            panorama: asset.panorama_url,
            thumbnail: asset.thumbnail_url,
            width: asset.width,
            height: asset.height,
            initial_view: { yaw: n.initialYaw, pitch: 0 },
            links,
          };
        });
        tourPlans.push({
          apartment_id: aptId,
          status: meta.status,
          start_node: meta.start_node,
          nodes,
        });
      }

      await client.query(
        `INSERT INTO apartment_tours (apartment_id, status, start_node, nodes)
         SELECT apt_id, st::tour_status, sn, nd::jsonb
         FROM UNNEST($1::bigint[], $2::text[], $3::varchar[], $4::text[])
           AS t(apt_id, st, sn, nd)`,
        [
          tourPlans.map((t) => t.apartment_id),
          tourPlans.map((t) => t.status),
          tourPlans.map((t) => t.start_node),
          tourPlans.map((t) => JSON.stringify(t.nodes)),
        ],
      );
    }

    // 6. Batch-insert Verifications (completed for verifiedAptCount; open pending/assigned for unverifiedQueueCount)
    const verDaysAgo = Array.from({ length: verifiedAptCount }, (_, i) => 40 + (i % 150));
    const verStaffIds = Array.from({ length: verifiedAptCount }, (_, i) => fieldStaffIds[i % fieldStaffIds.length]);
    const verModIds = Array.from({ length: verifiedAptCount }, (_, i) => moderatorIds[i % moderatorIds.length]);

    const verAssignRes = await client.query(
      `INSERT INTO staff_assignments (
         concern_code, work_status, priority, scheduled_start, scheduled_end,
         assigned_at, accepted_at, started_at, completed_at, closed_at,
         outcome_summary, staff_id, assigned_by_mod_id
       )
       SELECT
         'verification'::concern_type, 'completed'::assignment_work_status, 'normal'::assignment_priority,
         now() - make_interval(days => d),
         now() - make_interval(days => d) + interval '1 hour',
         now() - make_interval(days => d) - interval '1 day',
         now() - make_interval(days => d) - interval '20 hours',
         now() - make_interval(days => d),
         now() - make_interval(days => d) + interval '45 minutes',
         now() - make_interval(days => d) + interval '45 minutes',
         'Physical inspection passed: furnishing, utilities, and safety match listing specs.',
         sid, mid
       FROM UNNEST($1::int[], $2::bigint[], $3::bigint[]) AS t(d, sid, mid)
       RETURNING assignment_id`,
      [verDaysAgo, verStaffIds, verModIds],
    );
    const verAssignIds = verAssignRes.rows.map((r) => r.assignment_id);

    await client.query(
      `INSERT INTO assignment_events (assignment_id, event_type, from_status, to_status, occurred_at, actor_user_id, note)
       SELECT aid, 'created'::assignment_event_type, NULL, 'assigned'::assignment_work_status,
              now() - make_interval(days => d) - interval '1 day', mid, 'Dispatched field inspector'
       FROM UNNEST($1::bigint[], $2::int[], $3::bigint[]) AS t(aid, d, mid)
       UNION ALL
       SELECT aid, 'completed'::assignment_event_type, 'in_progress'::assignment_work_status, 'completed'::assignment_work_status,
              now() - make_interval(days => d) + interval '45 minutes', sid, 'Inspection verified'
       FROM UNNEST($1::bigint[], $2::int[], $4::bigint[]) AS t(aid, d, sid)`,
      [verAssignIds, verDaysAgo, verModIds, verStaffIds],
    );

    const vrCompletedRes = await client.query(
      `INSERT INTO verification_requests (apartment_id, assignment_id, status, requested_date, notes)
       SELECT apt_id, aid, 'completed'::verification_request_status,
              now() - make_interval(days => d), 'Standard landlord verification request'
       FROM UNNEST($1::bigint[], $2::bigint[], $3::int[]) AS t(apt_id, aid, d)
       RETURNING id`,
      [apartmentIds.slice(0, verifiedAptCount), verAssignIds, verDaysAgo],
    );

    await client.query(
      `INSERT INTO apartment_verifications (request_id, verification_date, result, findings)
       SELECT rid, now() - make_interval(days => d) + interval '45 minutes',
              'passed'::verification_result, 'All rooms, locks, appliances, and meter readings verified.'
       FROM UNNEST($1::bigint[], $2::int[]) AS t(rid, d)`,
      [vrCompletedRes.rows.map((r) => r.id), verDaysAgo],
    );

    // Open queue items for unverified apartments (no listings created for these) - batched via UNNEST
    const openVerAssigned = [];
    const openVerPending = [];
    const openVerStatuses = ['assigned', 'accepted', 'in_progress'];
    const openVerPriorities = ['high', 'normal', 'urgent'];
    for (let i = verifiedAptCount; i < apartmentIds.length; i += 1) {
      const aptId = apartmentIds[i];
      if (i % 2 === 0) {
        const idx = openVerAssigned.length;
        openVerAssigned.push({
          aptId,
          staffId: fieldStaffIds[i % fieldStaffIds.length],
          modId: moderatorIds[i % moderatorIds.length],
          workStatus: openVerStatuses[idx % openVerStatuses.length],
          priority: openVerPriorities[idx % openVerPriorities.length],
        });
      } else {
        openVerPending.push(aptId);
      }
    }

    if (openVerAssigned.length > 0) {
      const openVerAssignRes = await client.query(
        `INSERT INTO staff_assignments (
           concern_code, work_status, priority, scheduled_start, scheduled_end,
           due_at, accepted_at, started_at, staff_id, assigned_by_mod_id, notes
         )
         SELECT 'verification'::concern_type, ws::assignment_work_status, pr::assignment_priority,
                now() + interval '2 days', now() + interval '2 days 1 hour', now() + interval '3 days',
                CASE WHEN ws IN ('accepted', 'in_progress') THEN now() - interval '2 hours' ELSE NULL END,
                CASE WHEN ws = 'in_progress' THEN now() - interval '20 minutes' ELSE NULL END,
                sid, mid, 'Scheduled initial field verification'
         FROM UNNEST($1::text[], $2::text[], $3::bigint[], $4::bigint[]) AS t(ws, pr, sid, mid)
         RETURNING assignment_id`,
        [
          openVerAssigned.map((x) => x.workStatus),
          openVerAssigned.map((x) => x.priority),
          openVerAssigned.map((x) => x.staffId),
          openVerAssigned.map((x) => x.modId),
        ],
      );
      const openVerAssignIds = openVerAssignRes.rows.map((r) => r.assignment_id);

      await client.query(
        `INSERT INTO assignment_events (assignment_id, event_type, from_status, to_status, actor_user_id, note)
         SELECT aid, 'created'::assignment_event_type, NULL, 'assigned'::assignment_work_status, mid, 'Assigned for field verification'
         FROM UNNEST($1::bigint[], $2::bigint[]) AS t(aid, mid)`,
        [openVerAssignIds, openVerAssigned.map((x) => x.modId)],
      );

      await client.query(
        `INSERT INTO verification_requests (apartment_id, assignment_id, status, requested_date, notes)
         SELECT apt_id, aid, 'assigned'::verification_request_status, now() + interval '2 days', 'Doorman has spare keys ready.'
         FROM UNNEST($1::bigint[], $2::bigint[]) AS t(apt_id, aid)`,
        [openVerAssigned.map((x) => x.aptId), openVerAssignIds],
      );
    }

    if (openVerPending.length > 0) {
      await client.query(
        `INSERT INTO verification_requests (apartment_id, assignment_id, status, requested_date, notes)
         SELECT apt_id, NULL, 'pending'::verification_request_status, now() + interval '3 days', 'Available for morning inspection.'
         FROM UNNEST($1::bigint[]) AS t(apt_id)`,
        [openVerPending],
      );
    }

    // 7. Batch-insert Rooms & Listings
    if (plannedRooms.length > 0) {
      await client.query(
        `INSERT INTO rooms (apartment_id, room_number, capacity, area_m2, has_private_bathroom, furnished, description)
         SELECT apt_id, rn, 1, area, hpb, furn, descr
         FROM UNNEST($1::bigint[], $2::int[], $3::numeric[], $4::boolean[], $5::boolean[], $6::text[])
           AS t(apt_id, rn, area, hpb, furn, descr)`,
        [
          plannedRooms.map((r) => apartmentIds[r.aptIdx]),
          plannedRooms.map((r) => r.room_number),
          plannedRooms.map((r) => r.area_m2),
          plannedRooms.map((r) => r.has_private_bathroom),
          plannedRooms.map((r) => r.furnished),
          plannedRooms.map((r) => r.description),
        ],
      );
    }

    const lstPubAt = plannedListings.map((l, i) =>
      l.listing_status === 'published'
        ? new Date(Date.now() - (1 + (i % 60)) * 86400_000).toISOString()
        : null,
    );
    const lstPausedAt = plannedListings.map((l) =>
      l.listing_status !== 'published' ? new Date().toISOString() : null,
    );
    const lstRes = await client.query(
      `INSERT INTO listings (
         apartment_id, room_number, title, rental_mode, description,
         rent, deposit, payment_frequency, rules, listing_status, published_at, paused_at
       )
       SELECT apt_id, rn, tit, rm::rental_mode, descr, rnt, dep, pf::payment_frequency, rls, ls::listing_status, pa::timestamptz, pza::timestamptz
       FROM UNNEST(
         $1::bigint[], $2::int[], $3::varchar[], $4::text[], $5::text[],
         $6::numeric[], $7::numeric[], $8::text[], $9::text[], $10::text[], $11::text[], $12::text[]
       ) AS t(apt_id, rn, tit, rm, descr, rnt, dep, pf, rls, ls, pa, pza)
       RETURNING id`,
      [
        plannedListings.map((l) => apartmentIds[l.aptIdx]),
        plannedListings.map((l) => l.room_number),
        plannedListings.map((l) => l.title),
        plannedListings.map((l) => l.rental_mode),
        plannedListings.map((l) => l.description),
        plannedListings.map((l) => l.rent),
        plannedListings.map((l) => l.deposit),
        plannedListings.map((l) => l.payment_frequency),
        plannedListings.map((l) => l.rules),
        plannedListings.map((l) => l.listing_status),
        lstPubAt,
        lstPausedAt,
      ],
    );

    const listingRecords = plannedListings.map((l, i) => ({
      id: lstRes.rows[i].id,
      apartment_id: apartmentIds[l.aptIdx],
      landlord_id: apartmentOwnerIds[l.aptIdx],
      room_number: l.room_number,
      rental_mode: l.rental_mode,
      rent: l.rent,
      deposit: l.deposit,
      listing_status: l.listing_status,
      city: normalizedApts[l.aptIdx].city,
      neighborhood: normalizedApts[l.aptIdx].neighborhood,
    }));

    const publishedListings = listingRecords.filter((l) => l.listing_status === 'published');

    // 8. Batch-insert Discovery: housing_wanted_posts & accommodation_proposals
    const postsCount = Math.max(
      40,
      Math.floor(Math.max(standardUserIds.length * 0.45, normalizedApts.length * 0.35)),
    );
    const postPlans = [];
    for (let i = 0; i < postsCount; i += 1) {
      const authorId = standardUserIds[i % standardUserIds.length];
      const refListing = publishedListings[(i * 7) % publishedListings.length];
      const status =
        i < Math.floor(postsCount * 0.74)
          ? 'open'
          : i < Math.floor(postsCount * 0.88)
            ? 'fulfilled'
            : 'expired';
      postPlans.push({
        authorId,
        title: `${HOUSING_POST_TITLES[i % HOUSING_POST_TITLES.length]} (${refListing.neighborhood})`,
        city: refListing.city,
        neighborhood: refListing.neighborhood,
        desired_rental_mode: refListing.rental_mode,
        budget_min: Math.round((refListing.rent * 0.75) / 100) * 100,
        budget_max: Math.round((refListing.rent * 1.2) / 100) * 100,
        body: `Seeking a ${refListing.rental_mode === 'rooms' ? 'private room' : 'whole apartment'} in ${refListing.neighborhood}, ${refListing.city}. Clean, non-smoker, reliable payments.`,
        status,
      });
    }
    const postRes = await client.query(
      `INSERT INTO housing_wanted_posts (
         author_user_id, title, city, neighborhood, desired_rental_mode,
         budget_min, budget_max, desired_start, desired_end, body, status, expires_at
       )
       SELECT uid, tit, ct, nb, drm::rental_mode, bmin, bmax,
              now() + interval '14 days', now() + interval '194 days', bd, st::housing_post_status, now() + interval '30 days'
       FROM UNNEST($1::bigint[], $2::varchar[], $3::varchar[], $4::varchar[], $5::text[], $6::numeric[], $7::numeric[], $8::text[], $9::text[])
         AS t(uid, tit, ct, nb, drm, bmin, bmax, bd, st)
       RETURNING id`,
      [
        postPlans.map((p) => p.authorId),
        postPlans.map((p) => p.title),
        postPlans.map((p) => p.city),
        postPlans.map((p) => p.neighborhood),
        postPlans.map((p) => p.desired_rental_mode),
        postPlans.map((p) => p.budget_min),
        postPlans.map((p) => p.budget_max),
        postPlans.map((p) => p.body),
        postPlans.map((p) => p.status),
      ],
    );
    const openPosts = postPlans
      .map((p, i) => ({ ...p, id: postRes.rows[i].id }))
      .filter((p) => p.status === 'open');

    const proposalPairs = new Set();
    const propPlans = [];
    for (const post of openPosts) {
      const matching = publishedListings.filter(
        (l) => l.city === post.city && l.rental_mode === post.desired_rental_mode,
      );
      const candidates = matching.length > 0 ? matching : publishedListings;
      for (let k = 0; k < Math.min(3, candidates.length); k += 1) {
        const listing = candidates[(propPlans.length + k * 5) % candidates.length];
        const key = `${post.id}:${listing.id}`;
        if (proposalPairs.has(key)) continue;
        proposalPairs.add(key);

        propPlans.push({
          post_id: post.id,
          landlord_id: listing.landlord_id,
          listing_id: listing.id,
          message: `We have a verified ${listing.rental_mode === 'rooms' ? 'private room' : 'apartment'} available in ${listing.neighborhood} matching your dates.`,
          status: propPlans.length % 9 === 8 ? 'withdrawn' : 'submitted',
        });
      }
    }
    if (propPlans.length > 0) {
      await client.query(
        `INSERT INTO accommodation_proposals (post_id, landlord_id, listing_id, message, status)
         SELECT pid, lid, lst, msg, st::proposal_status
         FROM UNNEST($1::bigint[], $2::bigint[], $3::bigint[], $4::text[], $5::text[]) AS t(pid, lid, lst, msg, st)`,
        [
          propPlans.map((p) => p.post_id),
          propPlans.map((p) => p.landlord_id),
          propPlans.map((p) => p.listing_id),
          propPlans.map((p) => p.message),
          propPlans.map((p) => p.status),
        ],
      );
    }
    const proposalCount = propPlans.length;

    // 9. Batch-insert Rentals, Viewings, Contracts, Extensions
    const listingsByApt = new Map();
    for (const l of publishedListings) {
      const arr = listingsByApt.get(l.apartment_id) ?? [];
      arr.push(l);
      listingsByApt.set(l.apartment_id, arr);
    }
    const distinctApts = [...listingsByApt.values()];

    const plannedStays = [];
    let staySeq = 0;
    const completedEnd = Math.floor(distinctApts.length * 0.4);
    const activeEnd = Math.min(
      distinctApts.length,
      completedEnd + Math.floor(distinctApts.length * 0.2),
    );
    for (let a = 0; a < completedEnd; a += 1) {
      const aptListings = distinctApts[a];
      const listingsToUse =
        aptListings.length >= 2 ? aptListings.slice(0, Math.min(3, aptListings.length)) : aptListings.slice(0, 1);

      const aptUsedTenants = new Set();
      for (let k = 0; k < listingsToUse.length; k += 1) {
        let tIdx = (staySeq * 3 + k) % standardUserIds.length;
        while (aptUsedTenants.has(standardUserIds[tIdx])) {
          tIdx = (tIdx + 1) % standardUserIds.length;
        }
        const tenantId = standardUserIds[tIdx];
        aptUsedTenants.add(tenantId);

        plannedStays.push({
          listing: listingsToUse[k],
          tenantId,
          appStaffId: officeStaffIds[staySeq % officeStaffIds.length],
          viewStaffId: fieldStaffIds[staySeq % fieldStaffIds.length],
          modId: moderatorIds[staySeq % moderatorIds.length],
          startOffsetDays: -210 + (a % 3) * 10,
          endOffsetDays: -30 + (a % 3) * 10,
          contractStatus: 'completed',
          isSharedApt: aptListings.length >= 2,
        });
        staySeq += 1;
      }
    }

    for (let a = completedEnd; a < activeEnd; a += 1) {
      const listing = distinctApts[a][0];
      plannedStays.push({
        listing,
        tenantId: standardUserIds[(staySeq * 5) % standardUserIds.length],
        appStaffId: officeStaffIds[staySeq % officeStaffIds.length],
        viewStaffId: fieldStaffIds[staySeq % fieldStaffIds.length],
        modId: moderatorIds[staySeq % moderatorIds.length],
        startOffsetDays: -25,
        endOffsetDays: 155,
        contractStatus: 'active',
        isSharedApt: false,
      });
      staySeq += 1;
    }

    const appAssignRes = await client.query(
      `INSERT INTO staff_assignments (
         concern_code, work_status, priority, assigned_at, completed_at, closed_at,
         outcome_summary, staff_id, assigned_by_mod_id
       )
       SELECT 'application'::concern_type, 'completed'::assignment_work_status, 'normal'::assignment_priority,
              now() + make_interval(days => d) - interval '7 days',
              now() + make_interval(days => d) - interval '3 days',
              now() + make_interval(days => d) - interval '3 days',
              'Application verified and contract finalized.', sid, mid
       FROM UNNEST($1::int[], $2::bigint[], $3::bigint[]) AS t(d, sid, mid)
       RETURNING assignment_id`,
      [
        plannedStays.map((s) => s.startOffsetDays),
        plannedStays.map((s) => s.appStaffId),
        plannedStays.map((s) => s.modId),
      ],
    );

    const stayAppAssignIds = appAssignRes.rows.map((r) => r.assignment_id);
    await client.query(
      `INSERT INTO assignment_events (assignment_id, event_type, from_status, to_status, occurred_at, actor_user_id, note)
       SELECT aid, 'created'::assignment_event_type, NULL, 'assigned'::assignment_work_status,
              now() + make_interval(days => d) - interval '7 days', mid, 'Application review assigned'
       FROM UNNEST($1::bigint[], $2::int[], $3::bigint[]) AS t(aid, d, mid)
       UNION ALL
       SELECT aid, 'completed'::assignment_event_type, 'in_progress'::assignment_work_status, 'completed'::assignment_work_status,
              now() + make_interval(days => d) - interval '3 days', sid, 'Application approved and closed'
       FROM UNNEST($1::bigint[], $2::int[], $4::bigint[]) AS t(aid, d, sid)`,
      [
        stayAppAssignIds,
        plannedStays.map((s) => s.startOffsetDays),
        plannedStays.map((s) => s.modId),
        plannedStays.map((s) => s.appStaffId),
      ],
    );

    const appRes = await client.query(
      `INSERT INTO rental_applications (
         assignment_id, user_id, status, listing_id, requested_start, requested_end, note
       )
       SELECT aid, uid, 'approved'::rental_application_status, lid,
              now() + make_interval(days => sd), now() + make_interval(days => ed),
              'Verified applicant ready to move in on planned start date.'
       FROM UNNEST($1::bigint[], $2::bigint[], $3::bigint[], $4::int[], $5::int[]) AS t(aid, uid, lid, sd, ed)
       RETURNING id`,
      [
        appAssignRes.rows.map((r) => r.assignment_id),
        plannedStays.map((s) => s.tenantId),
        plannedStays.map((s) => s.listing.id),
        plannedStays.map((s) => s.startOffsetDays),
        plannedStays.map((s) => s.endOffsetDays),
      ],
    );
    const stayAppIds = appRes.rows.map((r) => r.id);

    const viewAssignRes = await client.query(
      `INSERT INTO staff_assignments (
         concern_code, work_status, priority, scheduled_start, scheduled_end,
         completed_at, closed_at, outcome_summary, staff_id, assigned_by_mod_id
       )
       SELECT 'viewing'::concern_type, 'completed'::assignment_work_status, 'normal'::assignment_priority,
              now() + make_interval(days => d) - interval '10 days',
              now() + make_interval(days => d) - interval '10 days' + interval '45 minutes',
              now() + make_interval(days => d) - interval '10 days' + interval '45 minutes',
              now() + make_interval(days => d) - interval '10 days' + interval '45 minutes',
              'Applicant inspected unit with field staff.', sid, mid
       FROM UNNEST($1::int[], $2::bigint[], $3::bigint[]) AS t(d, sid, mid)
       RETURNING assignment_id`,
      [
        plannedStays.map((s) => s.startOffsetDays),
        plannedStays.map((s) => s.viewStaffId),
        plannedStays.map((s) => s.modId),
      ],
    );

    const stayViewAssignIds = viewAssignRes.rows.map((r) => r.assignment_id);
    await client.query(
      `INSERT INTO assignment_events (assignment_id, event_type, from_status, to_status, occurred_at, actor_user_id, note)
       SELECT aid, 'created'::assignment_event_type, NULL, 'assigned'::assignment_work_status,
              now() + make_interval(days => d) - interval '11 days', mid, 'Field viewing assigned'
       FROM UNNEST($1::bigint[], $2::int[], $3::bigint[]) AS t(aid, d, mid)
       UNION ALL
       SELECT aid, 'completed'::assignment_event_type, 'in_progress'::assignment_work_status, 'completed'::assignment_work_status,
              now() + make_interval(days => d) - interval '10 days' + interval '45 minutes', sid, 'Viewing completed'
       FROM UNNEST($1::bigint[], $2::int[], $4::bigint[]) AS t(aid, d, sid)`,
      [
        stayViewAssignIds,
        plannedStays.map((s) => s.startOffsetDays),
        plannedStays.map((s) => s.modId),
        plannedStays.map((s) => s.viewStaffId),
      ],
    );

    const vrStayRes = await client.query(
      `INSERT INTO viewing_requests (assignment_id, status, rental_application_id, requested_time, note)
       SELECT aid, 'approved'::viewing_request_status, raid, now() + make_interval(days => d) - interval '10 days', 'Morning slot preferred'
       FROM UNNEST($1::bigint[], $2::bigint[], $3::int[]) AS t(aid, raid, d)
       RETURNING id`,
      [
        viewAssignRes.rows.map((r) => r.assignment_id),
        stayAppIds,
        plannedStays.map((s) => s.startOffsetDays),
      ],
    );

    await client.query(
      `INSERT INTO viewing_appointments (request_id, scheduled_start, scheduled_end, outcome, note)
       SELECT rid,
              now() + make_interval(days => d) - interval '10 days',
              now() + make_interval(days => d) - interval '10 days' + interval '45 minutes',
              'completed'::appointment_outcome, 'Viewing completed on schedule'
       FROM UNNEST($1::bigint[], $2::int[]) AS t(rid, d)`,
      [vrStayRes.rows.map((r) => r.id), plannedStays.map((s) => s.startOffsetDays)],
    );

    const defaultTerms = JSON.stringify({
      currency: 'EGP',
      payment_frequency: 'monthly',
      utilities_included: ['water', 'internet'],
      notice_period_days: 30,
    });
    const contractRes = await client.query(
      `INSERT INTO contracts (
         status, rental_application_id, planned_start, planned_end,
         deposit_amount, agreed_rent, confirmed_at, contract_terms
       )
       SELECT st::contract_status, raid,
              now() + make_interval(days => sd), now() + make_interval(days => ed),
              dep, rnt, now() + make_interval(days => sd) - interval '2 days', terms
       FROM UNNEST($1::text[], $2::bigint[], $3::int[], $4::int[], $5::numeric[], $6::numeric[], $7::text[])
         AS t(st, raid, sd, ed, dep, rnt, terms)
       RETURNING id`,
      [
        plannedStays.map((s) => s.contractStatus),
        stayAppIds,
        plannedStays.map((s) => s.startOffsetDays),
        plannedStays.map((s) => s.endOffsetDays),
        plannedStays.map((s) => s.listing.deposit),
        plannedStays.map((s) => s.listing.rent),
        plannedStays.map(() => defaultTerms),
      ],
    );
    const stayContractIds = contractRes.rows.map((r) => r.id);

    await client.query(
      `INSERT INTO contract_events (contract_id, event_type, event_time, note, actor_user_id)
       SELECT cid, 'created'::contract_event_type, now() + make_interval(days => sd) - interval '3 days', 'Contract drafted', sid
       FROM UNNEST($1::bigint[], $2::int[], $3::bigint[]) AS t(cid, sd, sid)
       UNION ALL
       SELECT cid, 'approved'::contract_event_type, now() + make_interval(days => sd) - interval '2 days', 'Confirmed by landlord & tenant', lid
       FROM UNNEST($1::bigint[], $2::int[], $4::bigint[]) AS t(cid, sd, lid)`,
      [
        stayContractIds,
        plannedStays.map((s) => s.startOffsetDays),
        plannedStays.map((s) => s.appStaffId),
        plannedStays.map((s) => s.listing.landlord_id),
      ],
    );

    const completedIndices = [];
    const completedContracts = [];
    const activeContracts = [];
    const completedByRoomApt = new Map();
    for (let i = 0; i < plannedStays.length; i += 1) {
      const st = plannedStays[i];
      const rec = {
        contractId: stayContractIds[i],
        applicationId: stayAppIds[i],
        tenantId: st.tenantId,
        listing: st.listing,
      };
      if (st.contractStatus === 'completed') {
        completedIndices.push(i);
        completedContracts.push(rec);
        if (st.isSharedApt) {
          const arr = completedByRoomApt.get(st.listing.apartment_id) ?? [];
          arr.push(rec);
          completedByRoomApt.set(st.listing.apartment_id, arr);
        }
      } else {
        activeContracts.push(rec);
      }
    }

    if (completedIndices.length > 0) {
      await client.query(
        `INSERT INTO contract_events (contract_id, event_type, event_time, note, actor_user_id)
         SELECT cid, 'completed'::contract_event_type, now() + make_interval(days => ed), 'Stay completed cleanly', sid
         FROM UNNEST($1::bigint[], $2::int[], $3::bigint[]) AS t(cid, ed, sid)`,
        [
          completedIndices.map((i) => stayContractIds[i]),
          completedIndices.map((i) => plannedStays[i].endOffsetDays),
          completedIndices.map((i) => plannedStays[i].appStaffId),
        ],
      );
    }

    const openUserListingPairs = new Set();

    // Seed extension requests on ~40% of active contracts (batched via UNNEST)
    const extTargetCount = Math.min(
      activeContracts.length,
      Math.max(10, Math.floor(activeContracts.length * 0.4)),
    );
    if (extTargetCount > 0) {
      const extPlans = [];
      const extStatuses = ['pending', 'landlord_approved', 'approved', 'refused', 'withdrawn'];
      for (let i = 0; i < extTargetCount; i += 1) {
        const c = activeContracts[i];
        const status = extStatuses[i % extStatuses.length];
        const assignWorkStatus =
          status === 'approved' || status === 'refused'
            ? 'completed'
            : status === 'withdrawn'
              ? 'cancelled'
              : i % 2 === 0
                ? 'assigned'
                : 'accepted';
        extPlans.push({
          contractId: c.contractId,
          status,
          assignWorkStatus,
          staffId: officeStaffIds[i % officeStaffIds.length],
          modId: moderatorIds[i % moderatorIds.length],
        });
      }

      const extAssignRes = await client.query(
        `INSERT INTO staff_assignments (
           concern_code, work_status, priority, accepted_at, completed_at, closed_at,
           staff_id, assigned_by_mod_id, notes
         )
         SELECT 'extension'::concern_type, ws::assignment_work_status, 'normal'::assignment_priority,
                CASE WHEN ws IN ('accepted', 'completed') THEN now() - interval '1 day' ELSE NULL END,
                CASE WHEN ws = 'completed' THEN now() ELSE NULL END,
                CASE WHEN ws IN ('completed', 'cancelled') THEN now() ELSE NULL END,
                sid, mid, 'Extension request review'
         FROM UNNEST($1::text[], $2::bigint[], $3::bigint[]) AS t(ws, sid, mid)
         RETURNING assignment_id`,
        [
          extPlans.map((p) => p.assignWorkStatus),
          extPlans.map((p) => p.staffId),
          extPlans.map((p) => p.modId),
        ],
      );
      const extAssignIds = extAssignRes.rows.map((r) => r.assignment_id);

      await client.query(
        `INSERT INTO assignment_events (assignment_id, event_type, from_status, to_status, actor_user_id, note)
         SELECT aid, 'created'::assignment_event_type, NULL, 'assigned'::assignment_work_status, mid, 'Extension review assigned'
         FROM UNNEST($1::bigint[], $2::bigint[]) AS t(aid, mid)`,
        [extAssignIds, extPlans.map((p) => p.modId)],
      );

      await client.query(
        `INSERT INTO extension_requests (contract_id, requested_end, status, note, assignment_id)
         SELECT cid, now() + interval '245 days', st::extension_request_status, 'Tenant requested 3-month lease extension.', aid
         FROM UNNEST($1::bigint[], $2::text[], $3::bigint[]) AS t(cid, st, aid)`,
        [
          extPlans.map((p) => p.contractId),
          extPlans.map((p) => p.status),
          extAssignIds,
        ],
      );
    }

    // Seed open/pending/cancelled rental applications + viewing requests on remaining listings (batched via UNNEST)
    const openAppsEnd = Math.min(
      distinctApts.length,
      activeEnd + Math.max(15, Math.floor(distinctApts.length * 0.12)),
    );
    const openAppPlans = [];
    for (let a = activeEnd; a < openAppsEnd; a += 1) {
      const listing = distinctApts[a][0];
      const tenantId = standardUserIds[(a * 7) % standardUserIds.length];
      const pairKey = `${tenantId}:${listing.id}`;
      if (openUserListingPairs.has(pairKey)) continue;
      openUserListingPairs.add(pairKey);

      const modBucket = a % 5;
      const appStatus =
        modBucket === 0 ? 'pending' : modBucket === 4 ? 'refused' : 'landlord_approved';
      const vrStatus = modBucket === 0 ? 'pending' : modBucket === 4 ? 'cancelled' : 'approved';
      const closedWorkStatuses = ['cancelled', 'declined', 'no_show'];
      const openWorkStatuses = ['assigned', 'accepted', 'in_progress'];
      const workStatus =
        vrStatus === 'cancelled'
          ? closedWorkStatuses[openAppPlans.length % closedWorkStatuses.length]
          : vrStatus === 'approved'
            ? openWorkStatuses[openAppPlans.length % openWorkStatuses.length]
            : null;

      openAppPlans.push({
        tenantId,
        listingId: listing.id,
        appStatus,
        vrStatus,
        workStatus,
        staffId: fieldStaffIds[a % fieldStaffIds.length],
        modId: moderatorIds[a % moderatorIds.length],
      });
    }

    if (openAppPlans.length > 0) {
      const openAppRes = await client.query(
        `INSERT INTO rental_applications (
           user_id, status, listing_id, requested_start, requested_end, note
         )
         SELECT uid, st::rental_application_status, lid,
                now() + interval '10 days', now() + interval '190 days',
                'Interested in moving in early next month.'
         FROM UNNEST($1::bigint[], $2::text[], $3::bigint[]) AS t(uid, st, lid)
         RETURNING id`,
        [
          openAppPlans.map((p) => p.tenantId),
          openAppPlans.map((p) => p.appStatus),
          openAppPlans.map((p) => p.listingId),
        ],
      );
      openAppPlans.forEach((p, idx) => {
        p.applicationId = openAppRes.rows[idx].id;
      });

      const withAssign = openAppPlans.filter((p) => p.workStatus !== null);
      if (withAssign.length > 0) {
        const openViewAssignRes = await client.query(
          `INSERT INTO staff_assignments (
             concern_code, work_status, priority, scheduled_start, scheduled_end,
             accepted_at, started_at, closed_at, staff_id, assigned_by_mod_id, notes
           )
           SELECT 'viewing'::concern_type, ws::assignment_work_status, 'normal'::assignment_priority,
                  now() + interval '2 days', now() + interval '2 days 1 hour',
                  CASE WHEN ws IN ('accepted', 'in_progress') THEN now() - interval '3 hours' ELSE NULL END,
                  CASE WHEN ws = 'in_progress' THEN now() - interval '15 minutes' ELSE NULL END,
                  CASE WHEN ws IN ('cancelled', 'declined', 'no_show') THEN now() ELSE NULL END,
                  sid, mid, 'Viewing appointment assignment'
           FROM UNNEST($1::text[], $2::bigint[], $3::bigint[]) AS t(ws, sid, mid)
           RETURNING assignment_id`,
          [
            withAssign.map((p) => p.workStatus),
            withAssign.map((p) => p.staffId),
            withAssign.map((p) => p.modId),
          ],
        );
        withAssign.forEach((p, idx) => {
          p.assignmentId = openViewAssignRes.rows[idx].assignment_id;
        });

        await client.query(
          `INSERT INTO assignment_events (assignment_id, event_type, from_status, to_status, actor_user_id, note)
           SELECT aid, 'created'::assignment_event_type, NULL, 'assigned'::assignment_work_status, mid, 'Viewing assigned'
           FROM UNNEST($1::bigint[], $2::bigint[]) AS t(aid, mid)`,
          [
            withAssign.map((p) => p.assignmentId),
            withAssign.map((p) => p.modId),
          ],
        );
      }

      const openVrRes = await client.query(
        `INSERT INTO viewing_requests (assignment_id, status, rental_application_id, requested_time, note)
         SELECT aid, st::viewing_request_status, raid, now() + interval '2 days', 'Would like to inspect appliances and internet speed.'
         FROM UNNEST($1::bigint[], $2::text[], $3::bigint[]) AS t(aid, st, raid)
         RETURNING id`,
        [
          openAppPlans.map((p) => p.assignmentId ?? null),
          openAppPlans.map((p) => p.vrStatus),
          openAppPlans.map((p) => p.applicationId),
        ],
      );
      openAppPlans.forEach((p, idx) => {
        p.viewingRequestId = openVrRes.rows[idx].id;
      });

      const approvedViewings = openAppPlans.filter((p) => p.vrStatus === 'approved');
      if (approvedViewings.length > 0) {
        await client.query(
          `INSERT INTO viewing_appointments (request_id, scheduled_start, scheduled_end, outcome, note)
           SELECT rid, now() + interval '2 days', now() + interval '2 days 1 hour', NULL, 'Confirmed with landlord & field agent'
           FROM UNNEST($1::bigint[]) AS t(rid)`,
          [approvedViewings.map((p) => p.viewingRequestId)],
        );
      }
    }

    // 10. Batch-insert Property Reviews & Person Reviews (triggers automatically sync apartments.rating & profiles.rating_value)
    const propRevRows = [];
    for (let i = 0; i < completedContracts.length; i += 1) {
      if (i % 7 === 6) continue; // leave ~14% unreviewed for variety
      const c = completedContracts[i];
      const cond = randInt(rng, 3, 5);
      const acc = randInt(rng, 4, 5);
      const clean = randInt(rng, 3, 5);
      const noise = randInt(rng, 3, 5);
      propRevRows.push({
        contractId: c.contractId,
        rating: Number(((cond + acc + clean + noise) / 4).toFixed(1)),
        comment: PROPERTY_REVIEW_COMMENTS[i % PROPERTY_REVIEW_COMMENTS.length],
        cond,
        acc,
        clean,
        noise,
      });
    }
    if (propRevRows.length > 0) {
      await client.query(
        `INSERT INTO property_reviews (
           contract_id, rating, comment, condition_rating, accuracy_rating, cleanliness_rating, noise_rating
         )
         SELECT * FROM UNNEST(
           $1::bigint[], $2::numeric[], $3::text[], $4::smallint[], $5::smallint[], $6::smallint[], $7::smallint[]
         )`,
        [
          propRevRows.map((r) => r.contractId),
          propRevRows.map((r) => r.rating),
          propRevRows.map((r) => r.comment),
          propRevRows.map((r) => r.cond),
          propRevRows.map((r) => r.acc),
          propRevRows.map((r) => r.clean),
          propRevRows.map((r) => r.noise),
        ],
      );
    }
    const propertyReviewsCount = propRevRows.length;

    const personRevRows = [];
    let personPairSeq = 0;
    for (const stays of completedByRoomApt.values()) {
      if (stays.length < 2) continue;
      for (let i = 0; i < stays.length; i += 1) {
        for (let j = 0; j < stays.length; j += 1) {
          if (i === j) continue;
          const reviewerStay = stays[i];
          const targetStay = stays[j];
          if (reviewerStay.tenantId === targetStay.tenantId) continue;
          personPairSeq += 1;
          if (personPairSeq % 7 === 6) continue; // leave ~14% unreviewed for variety

          const comm = randInt(rng, 4, 5);
          const resp = randInt(rng, 4, 5);
          const clean = randInt(rng, 3, 5);
          const rules = randInt(rng, 4, 5);
          personRevRows.push({
            reviewedUserId: targetStay.tenantId,
            contractId: reviewerStay.contractId,
            rating: Number(((comm + resp + clean + rules) / 4).toFixed(1)),
            comment: PERSON_REVIEW_COMMENTS[personRevRows.length % PERSON_REVIEW_COMMENTS.length],
            comm,
            resp,
            clean,
            rules,
          });
        }
      }
    }
    if (personRevRows.length > 0) {
      await client.query(
        `INSERT INTO person_reviews (
           reviewed_user_id, contract_id, rating, comment,
           communication_rating, respect_rating, cleanliness_rating, rules_adherence_rating
         )
         SELECT * FROM UNNEST(
           $1::bigint[], $2::bigint[], $3::numeric[], $4::text[],
           $5::smallint[], $6::smallint[], $7::smallint[], $8::smallint[]
         )`,
        [
          personRevRows.map((r) => r.reviewedUserId),
          personRevRows.map((r) => r.contractId),
          personRevRows.map((r) => r.rating),
          personRevRows.map((r) => r.comment),
          personRevRows.map((r) => r.comm),
          personRevRows.map((r) => r.resp),
          personRevRows.map((r) => r.clean),
          personRevRows.map((r) => r.rules),
        ],
      );
    }
    const personReviewsCount = personRevRows.length;

    await client.query('COMMIT');
    console.log(
      `Remaining relational seed + triggers finished in ${((Date.now() - tDb2) / 1000).toFixed(2)}s.`,
    );

    console.log('\n=== SEED COMPLETED SUCCESSFULLY ===');
    console.log({
      users: users.length,
      apartments: apartmentIds.length,
      apartment_photos: uploadedPhotos.length,
      apartment_tours: tourPlans.length,
      apartment_tour_assets: uploadedTourAssets.length,
      profile_avatars: uploadedAvatars.length,
      rooms: plannedRooms.length,
      listings: listingRecords.length,
      housing_wanted_posts: postPlans.length,
      accommodation_proposals: proposalCount,
      completed_contracts: completedContracts.length,
      active_contracts: activeContracts.length,
      extension_requests: extTargetCount,
      open_applications: openAppPlans.length,
      verification_requests: apartmentIds.length,
      property_reviews: propertyReviewsCount,
      person_reviews: personReviewsCount,
      demo_login_password: demoPassword,
    });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exitCode = 1;
});
