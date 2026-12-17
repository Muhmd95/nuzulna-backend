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
const CLOUDINARY_CONCURRENCY = 6;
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
      limit: { type: 'string', default: String(DEFAULT_LIMIT) },
      'photos-per-apartment': {
        type: 'string',
        default: String(DEFAULT_PHOTOS_PER_APT),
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
    Math.min(1000, Number.parseInt(values.limit, 10) || DEFAULT_LIMIT),
  );
  const photosPerApartment = Math.max(
    1,
    Math.min(
      5,
      Number.parseInt(values['photos-per-apartment'], 10) ||
        DEFAULT_PHOTOS_PER_APT,
    ),
  );
  const seed = Number.parseInt(values.seed, 10) || 20261217;

  return {
    csvPath: values.csv ?? process.env.SEED_CSV_PATH,
    imagesDir: values['images-dir'] ?? process.env.SEED_IMAGES_DIR,
    avatarsDir: values['avatars-dir'] ?? process.env.SEED_AVATARS_DIR,
    limit,
    photosPerApartment,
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
    kitchen: [],
    exterior: [],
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
        else if (lower.includes('kitchen')) pool.kitchen.push(full);
        else if (lower.includes('apartment') || lower.includes('exterior'))
          pool.exterior.push(full);
        else pool.living.push(full);
      }
    }
  }
  walk(root);
  return pool;
}

/**
 * Selects N photo descriptors for a single apartment without throwing on empty buckets.
 */
function selectPhotosForApartment(pool, aptIndex, count) {
  const allFallback = [
    ...pool.living,
    ...pool.bedroom,
    ...pool.kitchen,
    ...pool.bathroom,
    ...pool.exterior,
  ];

  const plan = [
    { category: 'living', caption: 'Living & dining area' },
    { category: 'bedroom', caption: 'Primary bedroom' },
    { category: 'kitchen', caption: 'Kitchen & appliances' },
    { category: 'bathroom', caption: 'Bathroom' },
    { category: 'exterior', caption: 'Building & street view' },
  ];

  const chosen = [];
  for (let i = 0; i < count; i += 1) {
    const slot = plan[i % plan.length];
    const bucket = pool[slot.category];
    let filePath = null;
    if (bucket && bucket.length > 0) {
      filePath = bucket[(aptIndex * 3 + i) % bucket.length];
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
 * Loads prepared cat & anime avatar manifest (preferred) or walks raw avatar directories.
 * @param {string | undefined} avatarsDir
 */
function loadAvatarPool(avatarsDir) {
  /** @type {{ cats: string[], anime: string[] }} */
  const pool = { cats: [], anime: [] };
  if (!avatarsDir || !existsSync(avatarsDir)) {
    return pool;
  }

  const root = resolve(avatarsDir);
  const manifestFile = join(root, 'manifest.json');
  if (existsSync(manifestFile)) {
    const manifest = JSON.parse(readFileSync(manifestFile, 'utf8'));
    for (const key of ['cats', 'anime']) {
      if (Array.isArray(manifest[key])) {
        pool[key] = manifest[key]
          .map((rel) => join(root, rel))
          .filter((p) => existsSync(p));
      }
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
        if (full.toLowerCase().includes('cat')) pool.cats.push(full);
        else pool.anime.push(full);
      }
    }
  }
  walk(root);
  return pool;
}

function selectAvatarForUser(pool, userIndex) {
  const preferCats = userIndex % 2 === 0;
  const primary = preferCats ? pool.cats : pool.anime;
  const secondary = preferCats ? pool.anime : pool.cats;
  if (primary.length > 0) {
    return primary[Math.floor(userIndex / 2) % primary.length];
  }
  if (secondary.length > 0) {
    return secondary[userIndex % secondary.length];
  }
  return null;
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
 * 1 admin, 3 moderators, 6 staff (4 field + 2 office), 25 landlords, 40 standard users.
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

  // 1 Admin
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

  // 3 Moderators
  const modCities = ['New Cairo, Cairo', 'Dokki, Giza', 'Smouha, Alexandria'];
  for (let i = 0; i < 3; i += 1) {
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
      year: 1993 + i,
      location: modCities[i],
      workplace: 'Nuzulna Moderation Desk',
      about: 'Operational moderator overseeing property verifications and staff dispatch.',
    });
  }

  // 6 Staff (4 field + 2 office)
  const staffMeta = [];
  for (let i = 0; i < 6; i += 1) {
    const gender = i % 2 === 0 ? 'male' : 'female';
    const first = pick(rng, gender === 'male' ? MALE_FIRST_NAMES : FEMALE_FIRST_NAMES);
    const last = pick(rng, LAST_NAMES);
    const staffType = i < 4 ? 'field' : 'office';
    const u = pushUser({
      role_type: 'staff',
      user_name: `staff_${staffType}_${i + 1}`,
      email: `staff${i + 1}@nuzulna.eg`,
      first_name: first,
      second_name: last,
      display_name: `${first} ${last}`,
      gender,
      year: 1994 + (i % 5),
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
      salary: staffType === 'field' ? 12500 + i * 500 : 14000 + i * 500,
      hire_date: `2025-0${(i % 8) + 1}-15`,
      working_hours: 40,
      status: 'active',
    });
  }

  // 25 Landlords (mix of individual & agency)
  const landlordMeta = [];
  for (let i = 0; i < 25; i += 1) {
    const isAgency = i < LANDLORD_AGENCIES.length;
    const gender = i % 2 === 0 ? 'male' : 'female';
    const first = pick(rng, gender === 'male' ? MALE_FIRST_NAMES : FEMALE_FIRST_NAMES);
    const last = pick(rng, LAST_NAMES);
    const agencyName = isAgency ? LANDLORD_AGENCIES[i] : null;
    const u = pushUser({
      role_type: 'landlord',
      user_name: `landlord_eg_${i + 1}`,
      email: `landlord${i + 1}@nuzulna.eg`,
      first_name: first,
      second_name: last,
      display_name: agencyName ?? `${first} ${last}`,
      gender,
      year: 1978 + (i % 18),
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

  // 40 Standard Users (students & young professionals)
  const standardCities = [
    'Maadi, Cairo',
    'New Cairo, Cairo',
    'Dokki, Giza',
    'Sheikh Zayed, Giza',
    'Nasr City, Cairo',
    'Smouha, Alexandria',
  ];
  for (let i = 0; i < 40; i += 1) {
    const gender = i % 2 === 0 ? 'male' : 'female';
    const first = pick(rng, gender === 'male' ? MALE_FIRST_NAMES : FEMALE_FIRST_NAMES);
    const last = pick(rng, LAST_NAMES);
    const birthYear = 1996 + (i % 9); // 1996..2004 (22..30 yrs old)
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

async function runReset(client) {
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
  const totalAvatarImages = avatarPool.cats.length + avatarPool.anime.length;
  console.log(
    `Normalized ${normalizedApts.length} Egyptian apartments (native rental rows: ${normalizedApts.filter((a) => a.is_native_rental).length}). Image pool files: ${totalPoolImages}. Avatar pool files: ${totalAvatarImages} (cats: ${avatarPool.cats.length}, anime: ${avatarPool.anime.length}).`,
  );

  const demoPassword = process.env.SEED_DEFAULT_PASSWORD || 'Nuzulna@2026!';
  const sharedPasswordHash = await argon2.hash(demoPassword, {
    type: argon2.argon2id,
  });
  const { users, staffMeta, landlordMeta } = buildSyntheticUsers(rng, sharedPasswordHash);

  // Split apartments: ~96% verified & listed, ~4% pending/assigned in verification queue
  const unverifiedQueueCount = Math.min(10, Math.max(2, Math.floor(normalizedApts.length * 0.03)));
  const verifiedAptCount = normalizedApts.length - unverifiedQueueCount;

  // Plan rooms & listings per verified apartment
  const plannedListings = [];
  const plannedRooms = [];
  for (let i = 0; i < verifiedAptCount; i += 1) {
    const apt = normalizedApts[i];
    const useRoomsMode = apt.bedroom_count >= 2 && i % 10 < 3; // ~30% rooms mode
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
    console.log('\n=== DRY RUN SUMMARY ===');
    console.log({
      users: users.length,
      admins: 1,
      moderators: 3,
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
      planned_photos: normalizedApts.length * opts.photosPerApartment,
      planned_avatars: users.length,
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
      await runReset(client);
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

    // 1. Insert Users, Profiles, Languages, Credentials, Subtypes
    const userIdByUsername = new Map();
    for (const u of users) {
      const res = await client.query(
        `INSERT INTO users (
           user_name, email, email_verified_at, national_id, gender, birth_date, role_type, account_status
         ) VALUES ($1, $2, now(), $3, $4::gender_type, $5::date, $6::user_role_type, $7::account_status)
         RETURNING user_id`,
        [
          u.user_name,
          u.email,
          u.national_id,
          u.gender,
          u.birth_date,
          u.role_type,
          u.account_status,
        ],
      );
      const userId = res.rows[0].user_id;
      userIdByUsername.set(u.user_name, userId);

      await client.query(
        `INSERT INTO profiles (
           user_id, display_name, first_name, second_name, about, location, is_public,
           open_to_housemates, workplace, preferences, ok_with_smoking, ok_with_pets,
           ok_with_guests, ok_with_late_hours, phone_number
         ) VALUES ($1, $2, $3, $4, $5, $6, true, $7, $8, '{}'::jsonb, $9, $10, $11, $12, $13)`,
        [
          userId,
          u.display_name,
          u.first_name,
          u.second_name,
          u.about,
          u.location,
          u.open_to_housemates,
          u.workplace,
          u.ok_with_smoking,
          u.ok_with_pets,
          u.ok_with_guests,
          u.ok_with_late_hours,
          u.phone_number,
        ],
      );

      for (const lang of u.languages) {
        await client.query(
          `INSERT INTO profile_languages (user_id, language) VALUES ($1, $2::languages)`,
          [userId, lang],
        );
      }

      await client.query(
        `INSERT INTO user_credentials (user_id, password_hash) VALUES ($1, $2)`,
        [userId, u.password_hash],
      );
    }

    const adminUserId = userIdByUsername.get('nuzulna_admin');
    await client.query(`INSERT INTO admins (admin_id) VALUES ($1)`, [adminUserId]);

    const moderatorIds = [];
    for (const u of users.filter((x) => x.role_type === 'moderator')) {
      const modId = userIdByUsername.get(u.user_name);
      moderatorIds.push(modId);
      await client.query(`INSERT INTO moderators (moderator_id) VALUES ($1)`, [modId]);
    }

    const fieldStaffIds = [];
    const officeStaffIds = [];
    for (const s of staffMeta) {
      const sid = userIdByUsername.get(s.user.user_name);
      if (s.staff_type === 'field') fieldStaffIds.push(sid);
      else officeStaffIds.push(sid);

      await client.query(
        `INSERT INTO staff (staff_id, job_title, salary, hire_date, working_hours, status, staff_type)
         VALUES ($1, $2, $3, $4::date, $5, $6::staff_status, $7::staff_type)`,
        [sid, s.job_title, s.salary, s.hire_date, s.working_hours, s.status, s.staff_type],
      );
    }

    const landlordIds = [];
    for (const l of landlordMeta) {
      const lid = userIdByUsername.get(l.user.user_name);
      landlordIds.push(lid);
      await client.query(
        `INSERT INTO landlords (landlord_id, owner_type, business_name, business_phone, registration_no, about)
         VALUES ($1, $2::landlord_owner_type, $3, $4, $5, $6)`,
        [lid, l.owner_type, l.business_name, l.business_phone, l.registration_no, l.about],
      );
    }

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
    const amenityIdByName = new Map();
    for (const am of AMENITIES_CATALOG) {
      const res = await client.query(
        `INSERT INTO amenities (name, category)
         VALUES ($1, $2)
         ON CONFLICT (name) DO UPDATE SET category = EXCLUDED.category
         RETURNING id`,
        [am.name, am.category],
      );
      amenityIdByName.set(am.name, res.rows[0].id);
    }

    // 4. Apartments
    const apartmentIds = [];
    const apartmentOwnerIds = [];
    for (let i = 0; i < normalizedApts.length; i += 1) {
      const apt = normalizedApts[i];
      const landlordId = landlordIds[i % landlordIds.length];
      const res = await client.query(
        `INSERT INTO apartments (
           landlord_id, neighborhood, city, street_address, latitude, longitude,
           floor_number, total_area_m2, bedroom_count, bathroom_count, furnished
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         RETURNING id`,
        [
          landlordId,
          apt.neighborhood,
          apt.city,
          apt.street_address,
          apt.latitude,
          apt.longitude,
          apt.floor_number,
          apt.total_area_m2,
          apt.bedroom_count,
          apt.bathroom_count,
          apt.furnished,
        ],
      );
      const aptId = res.rows[0].id;
      apartmentIds.push(aptId);
      apartmentOwnerIds.push(landlordId);

      // Link amenities
      const amRows = buildAmenitiesForApartment(rng, apt, amenityIdByName);
      for (const am of amRows) {
        await client.query(
          `INSERT INTO apartment_amenities (apartment_id, amenity_id, quantity)
           VALUES ($1, $2, $3)`,
          [aptId, am.amenity_id, am.quantity],
        );
      }
    }

    // Commit core entities before Cloudinary uploads so DB transaction stays short on Neon
    await client.query('COMMIT');
    console.log(`Inserted ${apartmentIds.length} apartments and ${users.length} users.`);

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
        `Processing ${avatarJobs.length} profile avatars (${useCloudinary ? 'uploading cats & anime to Cloudinary' : 'placeholder URLs'})...`,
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

    // 6. Verifications (completed for verifiedAptCount; open pending/assigned for unverifiedQueueCount)
    for (let i = 0; i < verifiedAptCount; i += 1) {
      const aptId = apartmentIds[i];
      const staffId = fieldStaffIds[i % fieldStaffIds.length];
      const modId = moderatorIds[i % moderatorIds.length];
      const daysAgo = 40 + (i % 150);
      const assignRes = await client.query(
        `INSERT INTO staff_assignments (
           concern_code, work_status, priority, scheduled_start, scheduled_end,
           assigned_at, accepted_at, started_at, completed_at, closed_at,
           outcome_summary, staff_id, assigned_by_mod_id
         ) VALUES (
           'verification', 'completed', 'normal',
           now() - make_interval(days => $1),
           now() - make_interval(days => $1) + interval '1 hour',
           now() - make_interval(days => $1) - interval '1 day',
           now() - make_interval(days => $1) - interval '20 hours',
           now() - make_interval(days => $1),
           now() - make_interval(days => $1) + interval '45 minutes',
           now() - make_interval(days => $1) + interval '45 minutes',
           'Physical inspection passed: furnishing, utilities, and safety match listing specs.',
           $2, $3
         ) RETURNING assignment_id`,
        [daysAgo, staffId, modId],
      );
      const assignmentId = assignRes.rows[0].assignment_id;

      await client.query(
        `INSERT INTO assignment_events (assignment_id, event_type, from_status, to_status, occurred_at, actor_user_id, note)
         VALUES
           ($1, 'created', NULL, 'assigned', now() - make_interval(days => $2) - interval '1 day', $3, 'Dispatched field inspector'),
           ($1, 'completed', 'in_progress', 'completed', now() - make_interval(days => $2) + interval '45 minutes', $4, 'Inspection verified')`,
        [assignmentId, daysAgo, modId, staffId],
      );

      const vrRes = await client.query(
        `INSERT INTO verification_requests (apartment_id, assignment_id, status, requested_date, notes)
         VALUES ($1, $2, 'completed', now() - make_interval(days => $3), 'Standard landlord verification request')
         RETURNING id`,
        [aptId, assignmentId, daysAgo],
      );
      const reqId = vrRes.rows[0].id;

      await client.query(
        `INSERT INTO apartment_verifications (request_id, verification_date, result, findings)
         VALUES ($1, now() - make_interval(days => $2) + interval '45 minutes', 'passed', 'All rooms, locks, appliances, and meter readings verified.')`,
        [reqId, daysAgo],
      );
    }

    // Open queue items for unverified apartments (no listings created for these)
    for (let i = verifiedAptCount; i < apartmentIds.length; i += 1) {
      const aptId = apartmentIds[i];
      const isAssigned = i % 2 === 0;
      if (isAssigned) {
        const staffId = fieldStaffIds[i % fieldStaffIds.length];
        const modId = moderatorIds[i % moderatorIds.length];
        const assignRes = await client.query(
          `INSERT INTO staff_assignments (
             concern_code, work_status, priority, scheduled_start, scheduled_end,
             due_at, staff_id, assigned_by_mod_id, notes
           ) VALUES (
             'verification', 'assigned', 'high',
             now() + interval '2 days', now() + interval '2 days 1 hour',
             now() + interval '3 days', $1, $2, 'Scheduled initial field verification'
           ) RETURNING assignment_id`,
          [staffId, modId],
        );
        const assignmentId = assignRes.rows[0].assignment_id;
        await client.query(
          `INSERT INTO assignment_events (assignment_id, event_type, from_status, to_status, actor_user_id, note)
           VALUES ($1, 'created', NULL, 'assigned', $2, 'Assigned for field verification')`,
          [assignmentId, modId],
        );
        await client.query(
          `INSERT INTO verification_requests (apartment_id, assignment_id, status, requested_date, notes)
           VALUES ($1, $2, 'assigned', now() + interval '2 days', 'Doorman has spare keys ready.')`,
          [aptId, assignmentId],
        );
      } else {
        await client.query(
          `INSERT INTO verification_requests (apartment_id, assignment_id, status, requested_date, notes)
           VALUES ($1, NULL, 'pending', now() + interval '3 days', 'Available for morning inspection.')`,
          [aptId],
        );
      }
    }

    // 7. Rooms & Listings
    for (const r of plannedRooms) {
      const aptId = apartmentIds[r.aptIdx];
      await client.query(
        `INSERT INTO rooms (apartment_id, room_number, capacity, area_m2, has_private_bathroom, furnished, description)
         VALUES ($1, $2, 1, $3, $4, $5, $6)`,
        [aptId, r.room_number, r.area_m2, r.has_private_bathroom, r.furnished, r.description],
      );
    }

    const listingRecords = [];
    for (let i = 0; i < plannedListings.length; i += 1) {
      const l = plannedListings[i];
      const aptId = apartmentIds[l.aptIdx];
      const landlordId = apartmentOwnerIds[l.aptIdx];
      const aptMeta = normalizedApts[l.aptIdx];
      const isPublished = l.listing_status === 'published';
      const publishedAt = isPublished
        ? new Date(Date.now() - (1 + (i % 60)) * 86400_000).toISOString()
        : null;
      const pausedAt = !isPublished ? new Date().toISOString() : null;

      const res = await client.query(
        `INSERT INTO listings (
           apartment_id, room_number, title, rental_mode, description,
           rent, deposit, payment_frequency, rules, listing_status, published_at, paused_at
         ) VALUES (
           $1, $2, $3, $4::rental_mode, $5,
           $6, $7, $8::payment_frequency, $9, $10::listing_status, $11::timestamptz, $12::timestamptz
         ) RETURNING id`,
        [
          aptId,
          l.room_number,
          l.title,
          l.rental_mode,
          l.description,
          l.rent,
          l.deposit,
          l.payment_frequency,
          l.rules,
          l.listing_status,
          publishedAt,
          pausedAt,
        ],
      );

      listingRecords.push({
        id: res.rows[0].id,
        apartment_id: aptId,
        landlord_id: landlordId,
        room_number: l.room_number,
        rental_mode: l.rental_mode,
        rent: l.rent,
        deposit: l.deposit,
        listing_status: l.listing_status,
        city: aptMeta.city,
        neighborhood: aptMeta.neighborhood,
      });
    }

    const publishedListings = listingRecords.filter((l) => l.listing_status === 'published');

    // 8. Discovery: housing_wanted_posts & accommodation_proposals
    const openPosts = [];
    for (let i = 0; i < 35; i += 1) {
      const authorId = standardUserIds[i % standardUserIds.length];
      const refListing = publishedListings[(i * 7) % publishedListings.length];
      const status = i < 26 ? 'open' : i < 31 ? 'fulfilled' : 'expired';
      const budgetMin = Math.round((refListing.rent * 0.75) / 100) * 100;
      const budgetMax = Math.round((refListing.rent * 1.2) / 100) * 100;
      const title = `${HOUSING_POST_TITLES[i % HOUSING_POST_TITLES.length]} (${refListing.neighborhood})`;

      const res = await client.query(
        `INSERT INTO housing_wanted_posts (
           author_user_id, title, city, neighborhood, desired_rental_mode,
           budget_min, budget_max, desired_start, desired_end, body, status, expires_at
         ) VALUES (
           $1, $2, $3, $4, $5::rental_mode,
           $6, $7, now() + interval '14 days', now() + interval '194 days',
           $8, $9::housing_post_status, now() + interval '30 days'
         ) RETURNING id`,
        [
          authorId,
          title,
          refListing.city,
          refListing.neighborhood,
          refListing.rental_mode,
          budgetMin,
          budgetMax,
          `Seeking a ${refListing.rental_mode === 'rooms' ? 'private room' : 'whole apartment'} in ${refListing.neighborhood}, ${refListing.city}. Clean, non-smoker, reliable payments.`,
          status,
        ],
      );

      if (status === 'open') {
        openPosts.push({
          id: res.rows[0].id,
          city: refListing.city,
          desired_rental_mode: refListing.rental_mode,
        });
      }
    }

    // Accommodation proposals on open posts (unique on (post_id, listing_id) for non-withdrawn)
    const proposalPairs = new Set();
    let proposalCount = 0;
    for (const post of openPosts) {
      const matching = publishedListings.filter(
        (l) => l.city === post.city && l.rental_mode === post.desired_rental_mode,
      );
      const candidates = matching.length > 0 ? matching : publishedListings;
      for (let k = 0; k < Math.min(2, candidates.length); k += 1) {
        const listing = candidates[(proposalCount + k * 5) % candidates.length];
        const key = `${post.id}:${listing.id}`;
        if (proposalPairs.has(key)) continue;
        proposalPairs.add(key);

        const status = proposalCount % 9 === 8 ? 'withdrawn' : 'submitted';
        await client.query(
          `INSERT INTO accommodation_proposals (post_id, landlord_id, listing_id, message, status)
           VALUES ($1, $2, $3, $4, $5::proposal_status)`,
          [
            post.id,
            listing.landlord_id,
            listing.id,
            `We have a verified ${listing.rental_mode === 'rooms' ? 'private room' : 'apartment'} available in ${listing.neighborhood} matching your dates.`,
            status,
          ],
        );
        proposalCount += 1;
      }
    }

    // 9. Rentals, Viewings, Contracts, Extensions & Stay-Verified Reviews
    // Group published listings by apartment so active contracts strictly obey B01 mutual exclusion
    const listingsByApt = new Map();
    for (const l of publishedListings) {
      const arr = listingsByApt.get(l.apartment_id) ?? [];
      arr.push(l);
      listingsByApt.set(l.apartment_id, arr);
    }
    const distinctApts = [...listingsByApt.values()];

    // Track completed contracts per apartment for person_reviews (overlapping stays in shared 'rooms' flats)
    const completedByRoomApt = new Map();
    const completedContracts = [];
    const activeContracts = [];
    const openUserListingPairs = new Set();

    // Helper to create application + optional viewing + contract
    async function seedRentalStay({
      listing,
      tenantId,
      staffIdx,
      startOffsetDays,
      endOffsetDays,
      contractStatus,
    }) {
      const appAssignStaff = officeStaffIds[staffIdx % officeStaffIds.length];
      const viewAssignStaff = fieldStaffIds[staffIdx % fieldStaffIds.length];
      const modId = moderatorIds[staffIdx % moderatorIds.length];

      const appAssignRes = await client.query(
        `INSERT INTO staff_assignments (
           concern_code, work_status, priority, assigned_at, completed_at, closed_at,
           outcome_summary, staff_id, assigned_by_mod_id
         ) VALUES (
           'application', 'completed', 'normal',
           now() + make_interval(days => $1) - interval '7 days',
           now() + make_interval(days => $1) - interval '3 days',
           now() + make_interval(days => $1) - interval '3 days',
           'Application verified and contract finalized.', $2, $3
         ) RETURNING assignment_id`,
        [startOffsetDays, appAssignStaff, modId],
      );

      const appRes = await client.query(
        `INSERT INTO rental_applications (
           assignment_id, user_id, status, listing_id, requested_start, requested_end, note
         ) VALUES (
           $1, $2, 'approved', $3,
           now() + make_interval(days => $4),
           now() + make_interval(days => $5),
           'Verified applicant ready to move in on planned start date.'
         ) RETURNING id`,
        [appAssignRes.rows[0].assignment_id, tenantId, listing.id, startOffsetDays, endOffsetDays],
      );
      const applicationId = appRes.rows[0].id;

      // Accompanied viewing before contract start
      const viewAssignRes = await client.query(
        `INSERT INTO staff_assignments (
           concern_code, work_status, priority, scheduled_start, scheduled_end,
           completed_at, closed_at, outcome_summary, staff_id, assigned_by_mod_id
         ) VALUES (
           'viewing', 'completed', 'normal',
           now() + make_interval(days => $1) - interval '10 days',
           now() + make_interval(days => $1) - interval '10 days' + interval '45 minutes',
           now() + make_interval(days => $1) - interval '10 days' + interval '45 minutes',
           now() + make_interval(days => $1) - interval '10 days' + interval '45 minutes',
           'Applicant inspected unit with field staff.', $2, $3
         ) RETURNING assignment_id`,
        [startOffsetDays, viewAssignStaff, modId],
      );

      const vrRes = await client.query(
        `INSERT INTO viewing_requests (
           assignment_id, status, rental_application_id, requested_time, note
         ) VALUES (
           $1, 'approved', $2,
           now() + make_interval(days => $3) - interval '10 days',
           'Morning slot preferred'
         ) RETURNING id`,
        [viewAssignRes.rows[0].assignment_id, applicationId, startOffsetDays],
      );

      await client.query(
        `INSERT INTO viewing_appointments (request_id, scheduled_start, scheduled_end, outcome, note)
         VALUES (
           $1,
           now() + make_interval(days => $2) - interval '10 days',
           now() + make_interval(days => $2) - interval '10 days' + interval '45 minutes',
           'completed',
           'Viewing completed on schedule'
         )`,
        [vrRes.rows[0].id, startOffsetDays],
      );

      const contractRes = await client.query(
        `INSERT INTO contracts (
           status, rental_application_id, planned_start, planned_end,
           deposit_amount, agreed_rent, confirmed_at, contract_terms
         ) VALUES (
           $1::contract_status, $2,
           now() + make_interval(days => $3),
           now() + make_interval(days => $4),
           $5, $6,
           now() + make_interval(days => $3) - interval '2 days',
           $7
         ) RETURNING id`,
        [
          contractStatus,
          applicationId,
          startOffsetDays,
          endOffsetDays,
          listing.deposit,
          listing.rent,
          JSON.stringify({
            currency: 'EGP',
            payment_frequency: 'monthly',
            utilities_included: ['water', 'internet'],
            notice_period_days: 30,
          }),
        ],
      );
      const contractId = contractRes.rows[0].id;

      await client.query(
        `INSERT INTO contract_events (contract_id, event_type, event_time, note, actor_user_id)
         VALUES
           ($1, 'created', now() + make_interval(days => $2) - interval '3 days', 'Contract drafted', $3),
           ($1, 'approved', now() + make_interval(days => $2) - interval '2 days', 'Confirmed by landlord & tenant', $4)`,
        [contractId, startOffsetDays, appAssignStaff, listing.landlord_id],
      );

      if (contractStatus === 'completed') {
        await client.query(
          `INSERT INTO contract_events (contract_id, event_type, event_time, note, actor_user_id)
           VALUES ($1, 'completed', now() + make_interval(days => $2), 'Stay completed cleanly', $3)`,
          [contractId, endOffsetDays, appAssignStaff],
        );
      }

      return { contractId, applicationId, tenantId, listing };
    }

    // Seed ~75 completed historical contracts (spanning whole & rooms apartments)
    let staySeq = 0;
    for (let a = 0; a < Math.min(60, distinctApts.length); a += 1) {
      const aptListings = distinctApts[a];
      // For rooms-mode apartments, create 2 overlapping completed stays with DIFFERENT tenants so person_reviews are realistic!
      const listingsToUse =
        aptListings.length >= 2 ? aptListings.slice(0, 2) : aptListings.slice(0, 1);

      for (let k = 0; k < listingsToUse.length; k += 1) {
        const listing = listingsToUse[k];
        const tenantId = standardUserIds[(staySeq * 3 + k) % standardUserIds.length];
        const stayed = await seedRentalStay({
          listing,
          tenantId,
          staffIdx: staySeq,
          startOffsetDays: -210 + (a % 3) * 10,
          endOffsetDays: -30 + (a % 3) * 10,
          contractStatus: 'completed',
        });
        completedContracts.push(stayed);
        if (aptListings.length >= 2) {
          const list = completedByRoomApt.get(listing.apartment_id) ?? [];
          list.push(stayed);
          completedByRoomApt.set(listing.apartment_id, list);
        }
        staySeq += 1;
      }
    }

    // Seed ~22 active contracts on distinct apartments (indices 60..81) so no B01 overlap ever occurs
    for (let a = 60; a < Math.min(82, distinctApts.length); a += 1) {
      const aptListings = distinctApts[a];
      const listing = aptListings[0]; // at most 1 active contract per apartment -> guaranteed B01 safe
      const tenantId = standardUserIds[(staySeq * 5) % standardUserIds.length];
      const activeStay = await seedRentalStay({
        listing,
        tenantId,
        staffIdx: staySeq,
        startOffsetDays: -25,
        endOffsetDays: 155,
        contractStatus: 'active',
      });
      activeContracts.push(activeStay);
      staySeq += 1;
    }

    // Seed ~10 extension requests on active contracts
    for (let i = 0; i < Math.min(10, activeContracts.length); i += 1) {
      const c = activeContracts[i];
      const statuses = ['pending', 'landlord_approved', 'approved', 'refused'];
      const status = statuses[i % statuses.length];
      const staffId = officeStaffIds[i % officeStaffIds.length];
      const modId = moderatorIds[i % moderatorIds.length];
      const assignWorkStatus = status === 'approved' || status === 'refused' ? 'completed' : 'assigned';

      const assignRes = await client.query(
        `INSERT INTO staff_assignments (
           concern_code, work_status, priority, closed_at, staff_id, assigned_by_mod_id, notes
         ) VALUES (
           'extension', $1::assignment_work_status, 'normal',
           CASE WHEN $1::text = 'completed' THEN now() ELSE NULL END,
           $2, $3, 'Extension request review'
         ) RETURNING assignment_id`,
        [assignWorkStatus, staffId, modId],
      );

      await client.query(
        `INSERT INTO extension_requests (contract_id, requested_end, status, note, assignment_id)
         VALUES ($1, now() + interval '245 days', $2::extension_request_status, $3, $4)`,
        [
          c.contractId,
          status,
          'Tenant requested 3-month lease extension.',
          assignRes.rows[0].assignment_id,
        ],
      );
    }

    // Seed ~12 open/pending rental applications + viewing requests on remaining listings (indices 82..93)
    for (let a = 82; a < Math.min(94, distinctApts.length); a += 1) {
      const listing = distinctApts[a][0];
      const tenantId = standardUserIds[(a * 7) % standardUserIds.length];
      const pairKey = `${tenantId}:${listing.id}`;
      if (openUserListingPairs.has(pairKey)) continue;
      openUserListingPairs.add(pairKey);

      const appStatus = a % 2 === 0 ? 'pending' : 'landlord_approved';
      const appRes = await client.query(
        `INSERT INTO rental_applications (
           user_id, status, listing_id, requested_start, requested_end, note
         ) VALUES (
           $1, $2::rental_application_status, $3,
           now() + interval '10 days', now() + interval '190 days',
           'Interested in moving in early next month.'
         ) RETURNING id`,
        [tenantId, appStatus, listing.id],
      );

      const vrStatus = a % 2 === 0 ? 'pending' : 'approved';
      const staffId = fieldStaffIds[a % fieldStaffIds.length];
      const modId = moderatorIds[a % moderatorIds.length];
      let assignId = null;

      if (vrStatus === 'approved') {
        const assignRes = await client.query(
          `INSERT INTO staff_assignments (
             concern_code, work_status, priority, scheduled_start, scheduled_end, staff_id, assigned_by_mod_id
           ) VALUES (
             'viewing', 'assigned', 'normal',
             now() + interval '2 days', now() + interval '2 days 1 hour',
             $1, $2
           ) RETURNING assignment_id`,
          [staffId, modId],
        );
        assignId = assignRes.rows[0].assignment_id;
      }

      const vrRes = await client.query(
        `INSERT INTO viewing_requests (assignment_id, status, rental_application_id, requested_time, note)
         VALUES ($1, $2::viewing_request_status, $3, now() + interval '2 days', 'Would like to inspect appliances and internet speed.')
         RETURNING id`,
        [assignId, vrStatus, appRes.rows[0].id],
      );

      if (vrStatus === 'approved') {
        await client.query(
          `INSERT INTO viewing_appointments (request_id, scheduled_start, scheduled_end, outcome, note)
           VALUES ($1, now() + interval '2 days', now() + interval '2 days 1 hour', NULL, 'Confirmed with landlord & field agent')`,
          [vrRes.rows[0].id],
        );
      }
    }

    // 10. Property Reviews & Person Reviews (triggers automatically sync apartments.rating & profiles.rating_value)
    let propertyReviewsCount = 0;
    for (let i = 0; i < completedContracts.length; i += 1) {
      if (i % 5 === 4) continue; // leave ~20% unreviewed for variety
      const c = completedContracts[i];
      const cond = randInt(rng, 3, 5);
      const acc = randInt(rng, 4, 5);
      const clean = randInt(rng, 3, 5);
      const noise = randInt(rng, 3, 5);
      const avg = Number(((cond + acc + clean + noise) / 4).toFixed(1));

      await client.query(
        `INSERT INTO property_reviews (
           contract_id, rating, comment, condition_rating, accuracy_rating, cleanliness_rating, noise_rating
         ) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          c.contractId,
          avg,
          PROPERTY_REVIEW_COMMENTS[i % PROPERTY_REVIEW_COMMENTS.length],
          cond,
          acc,
          clean,
          noise,
        ],
      );
      propertyReviewsCount += 1;
    }

    let personReviewsCount = 0;
    for (const stays of completedByRoomApt.values()) {
      if (stays.length < 2) continue;
      const [firstStay, secondStay] = stays;
      if (firstStay.tenantId === secondStay.tenantId) continue; // never self-review

      for (const [reviewerStay, targetStay] of [
        [firstStay, secondStay],
        [secondStay, firstStay],
      ]) {
        const comm = randInt(rng, 4, 5);
        const resp = randInt(rng, 4, 5);
        const clean = randInt(rng, 3, 5);
        const rules = randInt(rng, 4, 5);
        const avg = Number(((comm + resp + clean + rules) / 4).toFixed(1));

        await client.query(
          `INSERT INTO person_reviews (
             reviewed_user_id, contract_id, rating, comment,
             communication_rating, respect_rating, cleanliness_rating, rules_adherence_rating
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [
            targetStay.tenantId,
            reviewerStay.contractId,
            avg,
            PERSON_REVIEW_COMMENTS[personReviewsCount % PERSON_REVIEW_COMMENTS.length],
            comm,
            resp,
            clean,
            rules,
          ],
        );
        personReviewsCount += 1;
      }
    }

    await client.query('COMMIT');

    console.log('\n=== SEED COMPLETED SUCCESSFULLY ===');
    console.log({
      users: users.length,
      apartments: apartmentIds.length,
      apartment_photos: uploadedPhotos.length,
      profile_avatars: uploadedAvatars.length,
      rooms: plannedRooms.length,
      listings: listingRecords.length,
      housing_wanted_posts: 35,
      accommodation_proposals: proposalCount,
      completed_contracts: completedContracts.length,
      active_contracts: activeContracts.length,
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
