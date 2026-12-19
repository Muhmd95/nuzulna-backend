import 'dotenv/config';
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join, resolve, extname, basename } from 'node:path';
import { pathToFileURL } from 'node:url';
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
  WORKPLACES,
  createRng,
  generateEgyptianNationalId,
  generateEgyptianPhone,
  pick,
  randInt,
} from './egypt-national-id.mjs';
import { normalizeEgyptApartments, parseCsv } from './egypt-districts.mjs';

const DEFAULT_USERS = 10000;
const DEFAULT_LIMIT = 2000;
const DEFAULT_PHOTOS_PER_APT = 4;
const DEFAULT_TOUR_APARTMENTS = 0;
const CLOUDINARY_CONCURRENCY = 16;
const CLOUDINARY_MAX_RETRIES = 3;
const DB_CHUNK_SIZE = 1000;
const TRIGGER_CHUNK_SIZE = 500;

function chunked(items, size = DB_CHUNK_SIZE) {
  const chunks = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

function deriveCloudinaryThumbUrl(secureUrl, transform = 'w_640,h_320,c_fill,q_75') {
  const marker = '/upload/';
  const idx = secureUrl.indexOf(marker);
  if (idx === -1) return secureUrl;
  return `${secureUrl.slice(0, idx + marker.length)}${transform}/${secureUrl.slice(idx + marker.length)}`;
}

async function queryReturningChunked(client, items, chunkSize, runChunk) {
  const allRows = [];
  for (const batch of chunked(items, chunkSize)) {
    if (batch.length === 0) continue;
    const res = await runChunk(batch);
    if (res?.rows?.length) {
      for (const row of res.rows) {
        allRows.push(row);
      }
    }
  }
  return allRows;
}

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
      users: { type: 'string', default: String(DEFAULT_USERS) },
      limit: { type: 'string', default: String(DEFAULT_LIMIT) },
      'photos-per-apartment': {
        type: 'string',
        default: String(DEFAULT_PHOTOS_PER_APT),
      },
      'tour-apartments': {
        type: 'string',
        default: String(DEFAULT_TOUR_APARTMENTS),
      },
      'unique-uploads': { type: 'boolean', default: false },
      'dry-run': { type: 'boolean', default: false },
      'skip-cloudinary': { type: 'boolean', default: false },
      reset: { type: 'boolean', default: false },
      'confirm-reset': { type: 'boolean', default: false },
      seed: { type: 'string', default: '20261217' },
    },
    strict: true,
  });

  const userCount = Math.max(
    50,
    Math.min(200000, Number.parseInt(values.users, 10) || DEFAULT_USERS),
  );
  const limit = Math.max(
    1,
    Math.min(100000, Number.parseInt(values.limit, 10) || DEFAULT_LIMIT),
  );
  const photosPerApartment = Math.max(
    1,
    Math.min(
      8,
      Number.parseInt(values['photos-per-apartment'], 10) ||
        DEFAULT_PHOTOS_PER_APT,
    ),
  );
  const parsedTours = Number.parseInt(values['tour-apartments'], 10);
  const tourApartments = Math.max(
    0,
    Math.min(
      500,
      Number.isNaN(parsedTours) ? DEFAULT_TOUR_APARTMENTS : parsedTours,
    ),
  );
  const seed = Number.parseInt(values.seed, 10) || 20261217;

  return {
    csvPath: values.csv ?? process.env.SEED_CSV_PATH,
    imagesDir: values['images-dir'] ?? process.env.SEED_IMAGES_DIR,
    avatarsDir: values['avatars-dir'] ?? process.env.SEED_AVATARS_DIR,
    toursDir: values['tours-dir'] ?? process.env.SEED_TOURS_DIR,
    userCount,
    limit,
    photosPerApartment,
    tourApartments,
    uniqueUploads: values['unique-uploads'],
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
        else if (lower.includes('kitchen') || lower.includes('dining') || lower.includes('dinning'))
          pool.kitchen.push(full);
        else if (lower.includes('living') || lower.includes('lounge') || lower.includes('salon'))
          pool.living.push(full);
      }
    }
  }
  walk(root);
  return pool;
}

/**
 * Selects N photo descriptors (living, bedroom, bathroom, kitchen) for a single apartment.
 */
function selectPhotosForApartment(pool, aptIndex, count) {
  const allFallback = [
    ...pool.living,
    ...pool.bedroom,
    ...pool.bathroom,
    ...pool.kitchen,
  ];

  const plan = [
    { category: 'living', caption: 'Living room' },
    { category: 'bedroom', caption: 'Bedroom' },
    { category: 'bathroom', caption: 'Bathroom' },
    { category: 'kitchen', caption: 'Kitchen' },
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
      category: slot.category,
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
 * Loads prepared 2:1 equirectangular 360 tour panoramas from manifest.json,
 * or falls back to reading a flat directory of .webp panoramas (e.g. database/seeds/Panorma/).
 * @param {string | undefined} toursDir
 */
function loadTourPool(toursDir) {
  if (!toursDir || !existsSync(toursDir)) {
    return [];
  }
  const root = resolve(toursDir);
  const manifestFile = join(root, 'manifest.json');
  if (existsSync(manifestFile)) {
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

  return readdirSync(root)
    .filter((name) => name.toLowerCase().endsWith('.webp'))
    .sort()
    .map((name) => {
      const slug = basename(name, extname(name))
        .replace(/[^a-zA-Z0-9_-]/g, '_')
        .slice(0, 80);
      const label = basename(name, extname(name))
        .replace(/[_-]+/g, ' ')
        .replace(/\b\w/g, (ch) => ch.toUpperCase())
        .trim()
        .slice(0, 40);
      const fullPath = join(root, name);
      return {
        slug,
        label: label.length >= 2 ? label : 'Room',
        panoramaPath: fullPath,
        thumbnailPath: null,
        width: 4096,
        height: 2048,
      };
    });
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
 * Generates deterministic Egyptian user accounts proportionally across all Nuzulna roles.
 * At default targetUsers = 10,000:
 * 10 admins, 150 moderators, 350 staff (245 field + 105 office),
 * 1,000 landlords (200 agencies + 800 individuals), 8,490 standard users.
 */
export function buildSyntheticUsers(rng, passwordHash, targetUsers = DEFAULT_USERS) {
  const safeTarget = Math.max(50, Math.floor(targetUsers));
  const adminCount = Math.max(2, Math.min(25, Math.round(safeTarget * 0.001)));
  const moderatorCount = Math.max(5, Math.round(safeTarget * 0.015));
  const staffCount = Math.max(10, Math.round(safeTarget * 0.035));
  const fieldStaffCount = Math.max(1, Math.round(staffCount * 0.7));
  const landlordCount = Math.max(20, Math.round(safeTarget * 0.1));
  const agencyCount = Math.max(1, Math.round(landlordCount * 0.2));
  const standardCount = Math.max(
    20,
    safeTarget - adminCount - moderatorCount - staffCount - landlordCount,
  );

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
    const month = ((seq * 5) % 12) + 1;
    const day = ((seq * 11) % 28) + 1;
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
      languages: seq % 3 === 0 ? ['arabic'] : ['arabic', 'english'],
    });
    return users[users.length - 1];
  };

  const modCities = [
    'New Cairo, Cairo',
    'Dokki, Giza',
    'Smouha, Alexandria',
    'Maadi, Cairo',
    'Sheikh Zayed, Giza',
    'Heliopolis, Cairo',
    'Nasr City, Cairo',
  ];

  // Admins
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
  for (let i = 2; i < adminCount; i += 1) {
    const gender = i % 2 === 0 ? 'male' : 'female';
    const first = pick(rng, gender === 'male' ? MALE_FIRST_NAMES : FEMALE_FIRST_NAMES);
    const last = pick(rng, LAST_NAMES);
    pushUser({
      role_type: 'admin',
      user_name: `nuzulna_admin_${i + 1}`,
      email: `admin${i + 1}@nuzulna.eg`,
      first_name: first,
      second_name: last,
      display_name: `${first} ${last} (Admin)`,
      gender,
      year: 1986 + (i % 10),
      location: modCities[i % modCities.length],
      workplace: 'Nuzulna HQ',
      about: 'Platform administrator overseeing regional operations and quality controls.',
    });
  }

  // Moderators
  for (let i = 0; i < moderatorCount; i += 1) {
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
      year: 1988 + (i % 12),
      location: modCities[i % modCities.length],
      workplace: 'Nuzulna Moderation Desk',
      about: 'Operational moderator overseeing property verifications and staff dispatch.',
    });
  }

  // Staff (70% field + 30% office)
  const staffMeta = [];
  for (let i = 0; i < staffCount; i += 1) {
    const gender = i % 2 === 0 ? 'male' : 'female';
    const first = pick(rng, gender === 'male' ? MALE_FIRST_NAMES : FEMALE_FIRST_NAMES);
    const last = pick(rng, LAST_NAMES);
    const staffType = i < fieldStaffCount ? 'field' : 'office';
    const hireYear = 2024 + (i % 3);
    const hireMonth = String((i % 12) + 1).padStart(2, '0');
    const hireDay = String((i % 27) + 1).padStart(2, '0');
    const u = pushUser({
      role_type: 'staff',
      user_name: `staff_${staffType}_${i + 1}`,
      email: `staff${i + 1}@nuzulna.eg`,
      first_name: first,
      second_name: last,
      display_name: `${first} ${last}`,
      gender,
      year: 1990 + (i % 11),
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
      salary: staffType === 'field' ? 12500 + (i % 12) * 500 : 14000 + (i % 12) * 500,
      hire_date: `${hireYear}-${hireMonth}-${hireDay}`,
      working_hours: 40,
      status: 'active',
    });
  }

  // Landlords (20% agencies + 80% individuals)
  const landlordMeta = [];
  for (let i = 0; i < landlordCount; i += 1) {
    const isAgency = i < agencyCount;
    const gender = i % 2 === 0 ? 'male' : 'female';
    const first = pick(rng, gender === 'male' ? MALE_FIRST_NAMES : FEMALE_FIRST_NAMES);
    const last = pick(rng, LAST_NAMES);
    const baseAgency = LANDLORD_AGENCIES[i % LANDLORD_AGENCIES.length];
    const branchNo = Math.floor(i / LANDLORD_AGENCIES.length) + 1;
    const agencyName = isAgency
      ? `${baseAgency}${branchNo > 1 ? ` Branch ${branchNo}` : ''}`.slice(0, 150)
      : null;
    const u = pushUser({
      role_type: 'landlord',
      user_name: `landlord_eg_${i + 1}`,
      email: `landlord${i + 1}@nuzulna.eg`,
      first_name: first,
      second_name: last,
      display_name: agencyName ?? `${first} ${last}`,
      gender,
      year: 1968 + (i % 28),
      location: modCities[i % modCities.length],
      workplace: agencyName ?? 'Independent Property Owner',
      about: isAgency
        ? `${agencyName} manages verified residential apartments across Greater Cairo and Alexandria.`
        : 'Independent Egyptian landlord offering verified furnished and unfurnished apartments.',
    });
    landlordMeta.push({
      user: u,
      owner_type: isAgency ? 'agency' : 'individual',
      business_name: agencyName,
      business_phone: generateEgyptianPhone(50_000_000 + i),
      registration_no: isAgency ? `EG-REG-${20260000 + i}` : null,
      about: u.about,
    });
  }

  // Standard Users (students & young professionals)
  const standardCities = [
    'Maadi, Cairo',
    'New Cairo, Cairo',
    'Dokki, Giza',
    'Sheikh Zayed, Giza',
    'Nasr City, Cairo',
    'Smouha, Alexandria',
    'Heliopolis, Cairo',
    'Mohandessin, Giza',
    '6th of October, Giza',
    'El Rehab, Cairo',
  ];
  for (let i = 0; i < standardCount; i += 1) {
    const gender = i % 2 === 0 ? 'male' : 'female';
    const first = pick(rng, gender === 'male' ? MALE_FIRST_NAMES : FEMALE_FIRST_NAMES);
    const last = pick(rng, LAST_NAMES);
    const birthYear = 1990 + (i % 16); // 1990..2005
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

async function uploadToCloudinaryWithRetry(
  filePath,
  folder,
  publicId,
  overwrite = true,
) {
  let lastError;
  for (let attempt = 1; attempt <= CLOUDINARY_MAX_RETRIES; attempt += 1) {
    try {
      const res = await cloudinary.uploader.upload(filePath, {
        folder,
        public_id: publicId,
        resource_type: 'image',
        type: 'upload',
        overwrite,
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
  if (rng() > 0.72) picked.add('Dishwasher');
  if (rng() > 0.55) picked.add('High-Speed Fiber');
  if (rng() > 0.78) picked.add('Gym Access');
  if (apt.furnished && rng() > 0.4) picked.add('Furnished Kitchen');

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
      notifications,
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
  const { users, staffMeta, landlordMeta } = buildSyntheticUsers(
    rng,
    sharedPasswordHash,
    opts.userCount,
  );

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
    const stdCount = users.filter((u) => u.role_type === 'standard').length;
    const estPosts = Math.max(
      40,
      Math.floor(Math.max(stdCount * 0.45, normalizedApts.length * 0.5)),
    );
    const estCompletedApts = Math.floor(estPublishedApts * 0.4);
    const estActiveContracts = Math.floor(estPublishedApts * 0.25);
    const estNotifications =
      verifiedAptCount +
      estPosts * 2 +
      estCompletedApts * 2 +
      estActiveContracts * 2;
    console.log('\n=== DRY RUN SUMMARY ===');
    console.log({
      users: users.length,
      admins: users.filter((u) => u.role_type === 'admin').length,
      moderators: users.filter((u) => u.role_type === 'moderator').length,
      staff: staffMeta.length,
      landlords: landlordMeta.length,
      standard_users: stdCount,
      amenities: AMENITIES_CATALOG.length,
      apartments: normalizedApts.length,
      verified_apartments: verifiedAptCount,
      open_verification_queue: unverifiedQueueCount,
      rooms: plannedRooms.length,
      listings: plannedListings.length,
      estimated_housing_posts: estPosts,
      estimated_completed_stay_apts: estCompletedApts,
      estimated_active_contracts: estActiveContracts,
      estimated_notifications: estNotifications,
      planned_photos: normalizedApts.length * opts.photosPerApartment,
      planned_avatars: users.length,
      unique_room_photo_pool: totalPoolImages,
      unique_avatar_pool: totalAvatarImages,
      upload_mode: opts.uniqueUploads ? 'unique-per-entity' : 'shared-pool',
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

    // 1. Batch-insert Users, Profiles, Languages, Credentials, Subtypes (chunked for 10k+ scale)
    const userRows = await queryReturningChunked(
      client,
      users,
      DB_CHUNK_SIZE,
      (batch) =>
        client.query(
          `INSERT INTO users (
             user_name, email, email_verified_at, national_id, gender, birth_date, role_type, account_status
           )
           SELECT u_name, em, now(), nid, g::gender_type, bd::date, rt::user_role_type, ast::account_status
           FROM UNNEST($1::citext[], $2::citext[], $3::varchar[], $4::text[], $5::text[], $6::text[], $7::text[])
             AS t(u_name, em, nid, g, bd, rt, ast)
           RETURNING user_id, user_name`,
          [
            batch.map((u) => u.user_name),
            batch.map((u) => u.email),
            batch.map((u) => u.national_id),
            batch.map((u) => u.gender),
            batch.map((u) => u.birth_date),
            batch.map((u) => u.role_type),
            batch.map((u) => u.account_status),
          ],
        ),
    );

    const userIdByUsername = new Map();
    for (const row of userRows) {
      userIdByUsername.set(row.user_name, row.user_id);
    }

    for (const batch of chunked(users, DB_CHUNK_SIZE)) {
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
          batch.map((u) => userIdByUsername.get(u.user_name)),
          batch.map((u) => u.display_name),
          batch.map((u) => u.first_name),
          batch.map((u) => u.second_name),
          batch.map((u) => u.about),
          batch.map((u) => u.location),
          batch.map((u) => u.open_to_housemates),
          batch.map((u) => u.workplace),
          batch.map((u) => u.ok_with_smoking),
          batch.map((u) => u.ok_with_pets),
          batch.map((u) => u.ok_with_guests),
          batch.map((u) => u.ok_with_late_hours),
          batch.map((u) => u.phone_number),
        ],
      );
    }

    const langPairs = [];
    for (const u of users) {
      const uid = userIdByUsername.get(u.user_name);
      for (const lang of u.languages) {
        langPairs.push({ uid, lang });
      }
    }
    for (const batch of chunked(langPairs, DB_CHUNK_SIZE * 2)) {
      await client.query(
        `INSERT INTO profile_languages (user_id, language)
         SELECT uid, lang::languages FROM UNNEST($1::bigint[], $2::text[]) AS t(uid, lang)`,
        [batch.map((x) => x.uid), batch.map((x) => x.lang)],
      );
    }

    for (const batch of chunked(users, DB_CHUNK_SIZE)) {
      await client.query(
        `INSERT INTO user_credentials (user_id, password_hash)
         SELECT * FROM UNNEST($1::bigint[], $2::varchar[])`,
        [
          batch.map((u) => userIdByUsername.get(u.user_name)),
          batch.map((u) => u.password_hash),
        ],
      );
    }

    const adminIds = users
      .filter((x) => x.role_type === 'admin')
      .map((x) => userIdByUsername.get(x.user_name));
    for (const batch of chunked(adminIds, DB_CHUNK_SIZE)) {
      await client.query(
        `INSERT INTO admins (admin_id) SELECT * FROM UNNEST($1::bigint[])`,
        [batch],
      );
    }

    const moderatorIds = users
      .filter((x) => x.role_type === 'moderator')
      .map((x) => userIdByUsername.get(x.user_name));
    for (const batch of chunked(moderatorIds, DB_CHUNK_SIZE)) {
      await client.query(
        `INSERT INTO moderators (moderator_id) SELECT * FROM UNNEST($1::bigint[])`,
        [batch],
      );
    }

    const fieldStaffIds = [];
    const officeStaffIds = [];
    const staffRecords = [];
    for (const s of staffMeta) {
      const sid = userIdByUsername.get(s.user.user_name);
      if (s.staff_type === 'field') fieldStaffIds.push(sid);
      else officeStaffIds.push(sid);
      staffRecords.push({ sid, ...s });
    }
    for (const batch of chunked(staffRecords, DB_CHUNK_SIZE)) {
      await client.query(
        `INSERT INTO staff (staff_id, job_title, salary, hire_date, working_hours, status, staff_type)
         SELECT sid, jt, sal, hd::date, wh, st::staff_status, stp::staff_type
         FROM UNNEST($1::bigint[], $2::varchar[], $3::int[], $4::text[], $5::int[], $6::text[], $7::text[])
           AS t(sid, jt, sal, hd, wh, st, stp)`,
        [
          batch.map((s) => s.sid),
          batch.map((s) => s.job_title),
          batch.map((s) => s.salary),
          batch.map((s) => s.hire_date),
          batch.map((s) => s.working_hours),
          batch.map((s) => s.status),
          batch.map((s) => s.staff_type),
        ],
      );
    }

    const landlordIds = landlordMeta.map((l) => userIdByUsername.get(l.user.user_name));
    const landlordRecords = landlordMeta.map((l, idx) => ({ lid: landlordIds[idx], ...l }));
    for (const batch of chunked(landlordRecords, DB_CHUNK_SIZE)) {
      await client.query(
        `INSERT INTO landlords (landlord_id, owner_type, business_name, business_phone, registration_no, about)
         SELECT lid, ot::landlord_owner_type, bn, bp, rn, ab
         FROM UNNEST($1::bigint[], $2::text[], $3::varchar[], $4::varchar[], $5::varchar[], $6::text[])
           AS t(lid, ot, bn, bp, rn, ab)`,
        [
          batch.map((l) => l.lid),
          batch.map((l) => l.owner_type),
          batch.map((l) => l.business_name),
          batch.map((l) => l.business_phone),
          batch.map((l) => l.registration_no),
          batch.map((l) => l.about),
        ],
      );
    }

    const standardUserIds = users
      .filter((x) => x.role_type === 'standard')
      .map((x) => userIdByUsername.get(x.user_name));

    // 2. Amenities catalog
    const amRes = await client.query(
      `INSERT INTO amenities (name, category)
       SELECT * FROM UNNEST($1::varchar[], $2::varchar[])
       ON CONFLICT (name) DO UPDATE SET category = EXCLUDED.category
       RETURNING id, name`,
      [AMENITIES_CATALOG.map((a) => a.name), AMENITIES_CATALOG.map((a) => a.category)],
    );
    const amenityIdByName = new Map(amRes.rows.map((r) => [r.name, r.id]));

    // 3. Batch-insert Apartments & Apartment Amenities (chunked)
    const apartmentOwnerIds = normalizedApts.map((_, i) => landlordIds[i % landlordIds.length]);
    const aptItems = normalizedApts.map((a, i) => ({
      ...a,
      owner_id: apartmentOwnerIds[i],
    }));
    const aptRows = await queryReturningChunked(
      client,
      aptItems,
      DB_CHUNK_SIZE,
      (batch) =>
        client.query(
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
            batch.map((a) => a.owner_id),
            batch.map((a) => a.neighborhood),
            batch.map((a) => a.city),
            batch.map((a) => a.street_address),
            batch.map((a) => a.latitude),
            batch.map((a) => a.longitude),
            batch.map((a) => a.floor_number),
            batch.map((a) => a.total_area_m2),
            batch.map((a) => a.bedroom_count),
            batch.map((a) => a.bathroom_count),
            batch.map((a) => a.furnished),
          ],
        ),
    );
    const apartmentIds = aptRows.map((r) => r.id);

    const aaRowsAll = [];
    for (let i = 0; i < normalizedApts.length; i += 1) {
      const amRows = buildAmenitiesForApartment(rng, normalizedApts[i], amenityIdByName);
      for (const am of amRows) {
        aaRowsAll.push({
          apartment_id: apartmentIds[i],
          amenity_id: am.amenity_id,
          quantity: am.quantity,
        });
      }
    }
    for (const batch of chunked(aaRowsAll, DB_CHUNK_SIZE * 2)) {
      await client.query(
        `INSERT INTO apartment_amenities (apartment_id, amenity_id, quantity)
         SELECT * FROM UNNEST($1::bigint[], $2::bigint[], $3::int[])`,
        [
          batch.map((r) => r.apartment_id),
          batch.map((r) => r.amenity_id),
          batch.map((r) => r.quantity),
        ],
      );
    }

    // Commit core entities before Cloudinary uploads so DB transaction stays short on Neon
    await client.query('COMMIT');
    console.log(
      `Inserted ${apartmentIds.length} apartments and ${users.length} users in ${((Date.now() - tDb1) / 1000).toFixed(2)}s.`,
    );
    const tUploadStart = Date.now();

    // 4. Upload Photos & Avatars to Cloudinary (pool mode by default; --unique-uploads for per-entity)
    const photoJobs = [];
    for (let i = 0; i < apartmentIds.length; i += 1) {
      const aptId = apartmentIds[i];
      const selected = selectPhotosForApartment(imagePool, i, opts.photosPerApartment);
      for (const item of selected) {
        photoJobs.push({
          apartment_id: aptId,
          display_order: item.display_order,
          category: item.category,
          caption: item.caption,
          filePath: item.filePath,
        });
      }
    }

    const avatarJobs = [];
    if (totalAvatarImages > 0 || opts.skipCloudinary) {
      for (let i = 0; i < users.length; i += 1) {
        const userId = userIdByUsername.get(users[i].user_name);
        const filePath = selectAvatarForUser(avatarPool, i);
        if (useCloudinary && !filePath) continue;
        avatarJobs.push({ user_id: userId, filePath });
      }
    }

    let uploadedPhotos = [];
    let uploadedAvatars = [];
    let uniqueRoomUploadsCount = 0;
    let uniqueAvatarUploadsCount = 0;

    if (useCloudinary && !opts.uniqueUploads) {
      // Shared pool mode: upload each unique local file ONCE to seed-pool/
      // and store public_id = NULL on apartment_photos / profiles so app-level deletes
      // never destroy shared pool assets belonging to other records.
      const uniqueRoomFiles = new Map(); // filePath -> { folder, publicId }
      for (const job of photoJobs) {
        if (!job.filePath || uniqueRoomFiles.has(job.filePath)) continue;
        const idx = uniqueRoomFiles.size;
        const stem = basename(job.filePath, extname(job.filePath))
          .replace(/[^a-zA-Z0-9_-]/g, '_')
          .slice(0, 48);
        uniqueRoomFiles.set(job.filePath, {
          folder: `${baseFolder}/seed-pool/rooms`,
          publicId: `${job.category}_${stem || idx}`,
        });
      }
      uniqueRoomUploadsCount = uniqueRoomFiles.size;
      console.log(
        `Uploading ${uniqueRoomFiles.size} unique room photos to shared Cloudinary pool (reused across ${photoJobs.length} apartment_photos rows)...`,
      );
      const roomUrlByPath = new Map();
      await runWithConcurrency(
        [...uniqueRoomFiles.entries()],
        CLOUDINARY_CONCURRENCY,
        async ([filePath, meta]) => {
          const uploaded = await uploadToCloudinaryWithRetry(
            filePath,
            meta.folder,
            meta.publicId,
            false,
          );
          roomUrlByPath.set(filePath, uploaded.photo_url);
        },
      );
      uploadedPhotos = photoJobs.map((job) => ({
        apartment_id: job.apartment_id,
        photo_url: roomUrlByPath.get(job.filePath),
        public_id: null,
        caption: job.caption,
        display_order: job.display_order,
      }));

      const uniqueAvatarFiles = new Map();
      for (const job of avatarJobs) {
        if (!job.filePath || uniqueAvatarFiles.has(job.filePath)) continue;
        const idx = uniqueAvatarFiles.size;
        const stem = basename(job.filePath, extname(job.filePath))
          .replace(/[^a-zA-Z0-9_-]/g, '_')
          .slice(0, 48);
        uniqueAvatarFiles.set(job.filePath, {
          folder: `${baseFolder}/seed-pool/avatars`,
          publicId: stem || `cat_${String(idx).padStart(4, '0')}`,
        });
      }
      uniqueAvatarUploadsCount = uniqueAvatarFiles.size;
      if (uniqueAvatarFiles.size > 0) {
        console.log(
          `Uploading ${uniqueAvatarFiles.size} unique cat avatars to shared Cloudinary pool (reused across ${avatarJobs.length} profiles)...`,
        );
        const avatarUrlByPath = new Map();
        await runWithConcurrency(
          [...uniqueAvatarFiles.entries()],
          CLOUDINARY_CONCURRENCY,
          async ([filePath, meta]) => {
            const uploaded = await uploadToCloudinaryWithRetry(
              filePath,
              meta.folder,
              meta.publicId,
              false,
            );
            avatarUrlByPath.set(filePath, uploaded.photo_url);
          },
        );
        uploadedAvatars = avatarJobs.map((job) => ({
          user_id: job.user_id,
          profile_picture_url: avatarUrlByPath.get(job.filePath),
          profile_picture_public_id: null,
        }));
      }
    } else {
      console.log(
        `Processing ${photoJobs.length} apartment photos (${useCloudinary ? 'uploading uniquely per apartment to Cloudinary' : 'placeholder URLs'})...`,
      );
      uploadedPhotos = await runWithConcurrency(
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
              true,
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
            public_id: opts.uniqueUploads ? pid : null,
            caption: job.caption,
            display_order: job.display_order,
          };
        },
      );

      if (avatarJobs.length > 0) {
        console.log(
          `Processing ${avatarJobs.length} profile avatars (${useCloudinary ? 'uploading uniquely per user to Cloudinary' : 'placeholder URLs'})...`,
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
                true,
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
              profile_picture_public_id: opts.uniqueUploads ? pid : null,
            };
          },
        );
      }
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
            slug: cleanSlug || 'room',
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
      if (useCloudinary && !opts.uniqueUploads) {
        const uniqueTourPanos = new Map();
        for (const job of tourNodeJobs) {
          if (!job.panoramaPath || uniqueTourPanos.has(job.panoramaPath)) continue;
          uniqueTourPanos.set(job.panoramaPath, {
            slug: job.slug,
            thumbnailPath: job.thumbnailPath,
          });
        }
        console.log(
          `Uploading ${uniqueTourPanos.size} unique 360° panoramas to shared Cloudinary pool (reused across ${tourNodeJobs.length} tour nodes)...`,
        );
        const tourAssetByPath = new Map();
        await runWithConcurrency(
          [...uniqueTourPanos.entries()],
          CLOUDINARY_CONCURRENCY,
          async ([panoramaPath, meta]) => {
            const folder = `${baseFolder}/seed-pool/tours`;
            const panoPublicId = `pano_${meta.slug}`;
            const panoUp = await uploadToCloudinaryWithRetry(
              panoramaPath,
              folder,
              panoPublicId,
              false,
            );
            let thumbnailUrl = deriveCloudinaryThumbUrl(panoUp.photo_url);
            let thumbnailPublicId = null;
            if (meta.thumbnailPath) {
              const thumbUp = await uploadToCloudinaryWithRetry(
                meta.thumbnailPath,
                folder,
                `pano_thumb_${meta.slug}`,
                false,
              );
              thumbnailUrl = thumbUp.photo_url;
              thumbnailPublicId = thumbUp.public_id;
            }
            tourAssetByPath.set(panoramaPath, {
              panorama_url: panoUp.photo_url,
              panorama_public_id: panoUp.public_id,
              thumbnail_url: thumbnailUrl,
              thumbnail_public_id: thumbnailPublicId,
            });
          },
        );
        uploadedTourAssets = tourNodeJobs.map((job) => {
          const uploaded = tourAssetByPath.get(job.panoramaPath);
          return {
            apartment_id: job.apartment_id,
            node_id: job.node_id,
            panorama_url: uploaded.panorama_url,
            panorama_public_id: uploaded.panorama_public_id,
            thumbnail_url: uploaded.thumbnail_url,
            thumbnail_public_id: uploaded.thumbnail_public_id,
            width: job.width,
            height: job.height,
          };
        });
      } else {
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

            if (useCloudinary && job.panoramaPath) {
              const panoUp = await uploadToCloudinaryWithRetry(
                job.panoramaPath,
                folder,
                panoPublicId,
                true,
              );
              let thumbnailUrl = deriveCloudinaryThumbUrl(panoUp.photo_url);
              let thumbnailPublicId = null;
              if (job.thumbnailPath) {
                const thumbUp = await uploadToCloudinaryWithRetry(
                  job.thumbnailPath,
                  folder,
                  thumbPublicId,
                  true,
                );
                thumbnailUrl = thumbUp.photo_url;
                thumbnailPublicId = thumbUp.public_id;
              }
              return {
                apartment_id: job.apartment_id,
                node_id: job.node_id,
                panorama_url: panoUp.photo_url,
                panorama_public_id: panoUp.public_id,
                thumbnail_url: thumbnailUrl,
                thumbnail_public_id: thumbnailPublicId,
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
    }

    console.log(
      `Cloudinary uploads finished in ${((Date.now() - tUploadStart) / 1000).toFixed(2)}s.`,
    );
    const tDb2 = Date.now();
    await client.query('BEGIN');

    if (uploadedAvatars.length > 0) {
      for (const batch of chunked(uploadedAvatars, DB_CHUNK_SIZE)) {
        await client.query(
          `UPDATE profiles p
           SET profile_picture_url = v.url,
               profile_picture_public_id = v.pid
           FROM UNNEST($1::bigint[], $2::text[], $3::text[]) AS v(uid, url, pid)
           WHERE p.user_id = v.uid`,
          [
            batch.map((a) => a.user_id),
            batch.map((a) => a.profile_picture_url),
            batch.map((a) => a.profile_picture_public_id),
          ],
        );
      }
    }

    for (const batch of chunked(uploadedPhotos, DB_CHUNK_SIZE)) {
      await client.query(
        `INSERT INTO apartment_photos (apartment_id, photo_url, public_id, caption, display_order)
         SELECT * FROM UNNEST($1::bigint[], $2::text[], $3::text[], $4::varchar[], $5::int[])`,
        [
          batch.map((b) => b.apartment_id),
          batch.map((b) => b.photo_url),
          batch.map((b) => b.public_id),
          batch.map((b) => b.caption),
          batch.map((b) => b.display_order),
        ],
      );
    }

    const tourPlans = [];
    if (uploadedTourAssets.length > 0) {
      for (const batch of chunked(uploadedTourAssets, DB_CHUNK_SIZE)) {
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
            batch.map((a) => a.apartment_id),
            batch.map((a) => a.node_id),
            batch.map((a) => a.panorama_url),
            batch.map((a) => a.panorama_public_id),
            batch.map((a) => a.thumbnail_url),
            batch.map((a) => a.thumbnail_public_id),
            batch.map((a) => a.width),
            batch.map((a) => a.height),
          ],
        );
      }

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

      for (const batch of chunked(tourPlans, DB_CHUNK_SIZE)) {
        await client.query(
          `INSERT INTO apartment_tours (apartment_id, status, start_node, nodes)
           SELECT apt_id, st::tour_status, sn, nd::jsonb
           FROM UNNEST($1::bigint[], $2::text[], $3::varchar[], $4::text[])
             AS t(apt_id, st, sn, nd)`,
          [
            batch.map((t) => t.apartment_id),
            batch.map((t) => t.status),
            batch.map((t) => t.start_node),
            batch.map((t) => JSON.stringify(t.nodes)),
          ],
        );
      }
    }

    // 5. Batch-insert Verifications (completed for verifiedAptCount; open pending/assigned for unverifiedQueueCount)
    const verItems = Array.from({ length: verifiedAptCount }, (_, i) => ({
      aptId: apartmentIds[i],
      landlordId: apartmentOwnerIds[i],
      daysAgo: 40 + (i % 150),
      staffId: fieldStaffIds[i % fieldStaffIds.length],
      modId: moderatorIds[i % moderatorIds.length],
    }));

    const verAssignRows = await queryReturningChunked(
      client,
      verItems,
      DB_CHUNK_SIZE,
      (batch) =>
        client.query(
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
          [
            batch.map((x) => x.daysAgo),
            batch.map((x) => x.staffId),
            batch.map((x) => x.modId),
          ],
        ),
    );
    verItems.forEach((x, idx) => {
      x.assignmentId = verAssignRows[idx].assignment_id;
    });

    for (const batch of chunked(verItems, DB_CHUNK_SIZE)) {
      await client.query(
        `INSERT INTO assignment_events (assignment_id, event_type, from_status, to_status, occurred_at, actor_user_id, note)
         SELECT aid, 'created'::assignment_event_type, NULL, 'assigned'::assignment_work_status,
                now() - make_interval(days => d) - interval '1 day', mid, 'Dispatched field inspector'
         FROM UNNEST($1::bigint[], $2::int[], $3::bigint[]) AS t(aid, d, mid)
         UNION ALL
         SELECT aid, 'completed'::assignment_event_type, 'in_progress'::assignment_work_status, 'completed'::assignment_work_status,
                now() - make_interval(days => d) + interval '45 minutes', sid, 'Inspection verified'
         FROM UNNEST($1::bigint[], $2::int[], $4::bigint[]) AS t(aid, d, sid)`,
        [
          batch.map((x) => x.assignmentId),
          batch.map((x) => x.daysAgo),
          batch.map((x) => x.modId),
          batch.map((x) => x.staffId),
        ],
      );
    }

    const vrCompletedRows = await queryReturningChunked(
      client,
      verItems,
      DB_CHUNK_SIZE,
      (batch) =>
        client.query(
          `INSERT INTO verification_requests (apartment_id, assignment_id, status, requested_date, notes)
           SELECT apt_id, aid, 'completed'::verification_request_status,
                  now() - make_interval(days => d), 'Standard landlord verification request'
           FROM UNNEST($1::bigint[], $2::bigint[], $3::int[]) AS t(apt_id, aid, d)
           RETURNING id`,
          [
            batch.map((x) => x.aptId),
            batch.map((x) => x.assignmentId),
            batch.map((x) => x.daysAgo),
          ],
        ),
    );
    verItems.forEach((x, idx) => {
      x.requestId = vrCompletedRows[idx].id;
    });

    for (const batch of chunked(verItems, DB_CHUNK_SIZE)) {
      await client.query(
        `INSERT INTO apartment_verifications (request_id, verification_date, result, findings)
         SELECT rid, now() - make_interval(days => d) + interval '45 minutes',
                'passed'::verification_result, 'All rooms, locks, appliances, and meter readings verified.'
         FROM UNNEST($1::bigint[], $2::int[]) AS t(rid, d)`,
        [batch.map((x) => x.requestId), batch.map((x) => x.daysAgo)],
      );
    }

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

    // 6. Batch-insert Rooms & Listings (chunked)
    if (plannedRooms.length > 0) {
      for (const batch of chunked(plannedRooms, DB_CHUNK_SIZE)) {
        await client.query(
          `INSERT INTO rooms (apartment_id, room_number, capacity, area_m2, has_private_bathroom, furnished, description)
           SELECT apt_id, rn, 1, area, hpb, furn, descr
           FROM UNNEST($1::bigint[], $2::int[], $3::numeric[], $4::boolean[], $5::boolean[], $6::text[])
             AS t(apt_id, rn, area, hpb, furn, descr)`,
          [
            batch.map((r) => apartmentIds[r.aptIdx]),
            batch.map((r) => r.room_number),
            batch.map((r) => r.area_m2),
            batch.map((r) => r.has_private_bathroom),
            batch.map((r) => r.furnished),
            batch.map((r) => r.description),
          ],
        );
      }
    }

    const plannedListingsWithDates = plannedListings.map((l, i) => ({
      ...l,
      apartment_id: apartmentIds[l.aptIdx],
      published_at:
        l.listing_status === 'published'
          ? new Date(Date.now() - (1 + (i % 60)) * 86400_000).toISOString()
          : null,
      paused_at:
        l.listing_status !== 'published' ? new Date().toISOString() : null,
    }));
    const lstRows = await queryReturningChunked(
      client,
      plannedListingsWithDates,
      DB_CHUNK_SIZE,
      (batch) =>
        client.query(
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
            batch.map((l) => l.apartment_id),
            batch.map((l) => l.room_number),
            batch.map((l) => l.title),
            batch.map((l) => l.rental_mode),
            batch.map((l) => l.description),
            batch.map((l) => l.rent),
            batch.map((l) => l.deposit),
            batch.map((l) => l.payment_frequency),
            batch.map((l) => l.rules),
            batch.map((l) => l.listing_status),
            batch.map((l) => l.published_at),
            batch.map((l) => l.paused_at),
          ],
        ),
    );

    const listingRecords = plannedListings.map((l, i) => ({
      id: lstRows[i].id,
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

    // Pre-index published listings by city:rental_mode to avoid O(N * M) scans at scale
    const listingsByCityMode = new Map();
    for (const l of publishedListings) {
      const key = `${l.city}:${l.rental_mode}`;
      const bucket = listingsByCityMode.get(key) ?? [];
      bucket.push(l);
      listingsByCityMode.set(key, bucket);
    }

    // 7. Batch-insert Discovery: housing_wanted_posts & accommodation_proposals (chunked)
    const postsCount = Math.max(
      40,
      Math.floor(Math.max(standardUserIds.length * 0.45, normalizedApts.length * 0.5)),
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
        title: `${HOUSING_POST_TITLES[i % HOUSING_POST_TITLES.length]} (${refListing.neighborhood})`.slice(0, 200),
        city: refListing.city,
        neighborhood: refListing.neighborhood,
        desired_rental_mode: refListing.rental_mode,
        budget_min: Math.round((refListing.rent * 0.75) / 100) * 100,
        budget_max: Math.round((refListing.rent * 1.2) / 100) * 100,
        body: `Seeking a ${refListing.rental_mode === 'rooms' ? 'private room' : 'whole apartment'} in ${refListing.neighborhood}, ${refListing.city}. Clean, non-smoker, reliable payments.`,
        status,
      });
    }
    const postRows = await queryReturningChunked(
      client,
      postPlans,
      DB_CHUNK_SIZE,
      (batch) =>
        client.query(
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
            batch.map((p) => p.authorId),
            batch.map((p) => p.title),
            batch.map((p) => p.city),
            batch.map((p) => p.neighborhood),
            batch.map((p) => p.desired_rental_mode),
            batch.map((p) => p.budget_min),
            batch.map((p) => p.budget_max),
            batch.map((p) => p.body),
            batch.map((p) => p.status),
          ],
        ),
    );
    const openPosts = postPlans
      .map((p, i) => ({ ...p, id: postRows[i].id }))
      .filter((p) => p.status === 'open');

    const proposalPairs = new Set();
    const propPlans = [];
    for (const post of openPosts) {
      const matching = listingsByCityMode.get(`${post.city}:${post.desired_rental_mode}`);
      const candidates = matching && matching.length > 0 ? matching : publishedListings;
      for (let k = 0; k < Math.min(3, candidates.length); k += 1) {
        const listing = candidates[(propPlans.length + k * 5) % candidates.length];
        const key = `${post.id}:${listing.id}`;
        if (proposalPairs.has(key)) continue;
        proposalPairs.add(key);

        propPlans.push({
          post_id: post.id,
          author_user_id: post.authorId,
          landlord_id: listing.landlord_id,
          listing_id: listing.id,
          message: `We have a verified ${listing.rental_mode === 'rooms' ? 'private room' : 'apartment'} available in ${listing.neighborhood} matching your dates.`,
          status: propPlans.length % 9 === 8 ? 'withdrawn' : 'submitted',
        });
      }
    }
    if (propPlans.length > 0) {
      const propRows = await queryReturningChunked(
        client,
        propPlans,
        DB_CHUNK_SIZE,
        (batch) =>
          client.query(
            `INSERT INTO accommodation_proposals (post_id, landlord_id, listing_id, message, status)
             SELECT pid, lid, lst, msg, st::proposal_status
             FROM UNNEST($1::bigint[], $2::bigint[], $3::bigint[], $4::text[], $5::text[]) AS t(pid, lid, lst, msg, st)
             RETURNING id`,
            [
              batch.map((p) => p.post_id),
              batch.map((p) => p.landlord_id),
              batch.map((p) => p.listing_id),
              batch.map((p) => p.message),
              batch.map((p) => p.status),
            ],
          ),
      );
      propPlans.forEach((p, idx) => {
        p.id = propRows[idx].id;
      });
    }
    const proposalCount = propPlans.length;

    // 8. Batch-insert Rentals, Viewings, Contracts (multi-wave historical + active), Extensions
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
      completedEnd + Math.floor(distinctApts.length * 0.25),
    );
    for (let a = 0; a < completedEnd; a += 1) {
      const aptListings = distinctApts[a];
      const listingsToUse =
        aptListings.length >= 2
          ? aptListings.slice(0, Math.min(3, aptListings.length))
          : aptListings.slice(0, 1);

      // Wave 1 (recent completed stay: -210..-30 days ago)
      const wave1Tenants = new Set();
      for (let k = 0; k < listingsToUse.length; k += 1) {
        let tIdx = (staySeq * 3 + k) % standardUserIds.length;
        while (wave1Tenants.has(standardUserIds[tIdx])) {
          tIdx = (tIdx + 1) % standardUserIds.length;
        }
        const tenantId = standardUserIds[tIdx];
        wave1Tenants.add(tenantId);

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
          wave: 1,
        });
        staySeq += 1;
      }

      // Wave 2 (earlier historical completed stay on 35% of completed apartments)
      if (a % 20 < 7) {
        const wave2Tenants = new Set(wave1Tenants);
        for (let k = 0; k < listingsToUse.length; k += 1) {
          let tIdx = (staySeq * 7 + k + 13) % standardUserIds.length;
          while (wave2Tenants.has(standardUserIds[tIdx])) {
            tIdx = (tIdx + 1) % standardUserIds.length;
          }
          const tenantId = standardUserIds[tIdx];
          wave2Tenants.add(tenantId);

          plannedStays.push({
            listing: listingsToUse[k],
            tenantId,
            appStaffId: officeStaffIds[staySeq % officeStaffIds.length],
            viewStaffId: fieldStaffIds[staySeq % fieldStaffIds.length],
            modId: moderatorIds[staySeq % moderatorIds.length],
            startOffsetDays: -400 + (a % 3) * 10,
            endOffsetDays: -220 + (a % 3) * 10,
            contractStatus: 'completed',
            isSharedApt: aptListings.length >= 2,
            wave: 2,
          });
          staySeq += 1;
        }
      }
    }

    // Active stays: for rooms-mode apartments, safely occupy up to 2 distinct rooms
    for (let a = completedEnd; a < activeEnd; a += 1) {
      const aptListings = distinctApts[a];
      const activeToUse =
        aptListings.length >= 2 ? aptListings.slice(0, 2) : aptListings.slice(0, 1);
      const usedActiveTenants = new Set();
      for (let k = 0; k < activeToUse.length; k += 1) {
        let tIdx = (staySeq * 5 + k) % standardUserIds.length;
        while (usedActiveTenants.has(standardUserIds[tIdx])) {
          tIdx = (tIdx + 1) % standardUserIds.length;
        }
        const tenantId = standardUserIds[tIdx];
        usedActiveTenants.add(tenantId);

        plannedStays.push({
          listing: activeToUse[k],
          tenantId,
          appStaffId: officeStaffIds[staySeq % officeStaffIds.length],
          viewStaffId: fieldStaffIds[staySeq % fieldStaffIds.length],
          modId: moderatorIds[staySeq % moderatorIds.length],
          startOffsetDays: -25,
          endOffsetDays: 155,
          contractStatus: 'active',
          isSharedApt: false,
          wave: 0,
        });
        staySeq += 1;
      }
    }

    const appAssignRows = await queryReturningChunked(
      client,
      plannedStays,
      DB_CHUNK_SIZE,
      (batch) =>
        client.query(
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
            batch.map((s) => s.startOffsetDays),
            batch.map((s) => s.appStaffId),
            batch.map((s) => s.modId),
          ],
        ),
    );
    const stayAppAssignIds = appAssignRows.map((r) => r.assignment_id);

    const stayAppEventItems = plannedStays.map((s, idx) => ({
      aid: stayAppAssignIds[idx],
      d: s.startOffsetDays,
      mid: s.modId,
      sid: s.appStaffId,
    }));
    for (const batch of chunked(stayAppEventItems, DB_CHUNK_SIZE)) {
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
          batch.map((x) => x.aid),
          batch.map((x) => x.d),
          batch.map((x) => x.mid),
          batch.map((x) => x.sid),
        ],
      );
    }

    const stayAppItems = plannedStays.map((s, idx) => ({
      aid: stayAppAssignIds[idx],
      uid: s.tenantId,
      lid: s.listing.id,
      sd: s.startOffsetDays,
      ed: s.endOffsetDays,
    }));
    const stayAppRows = await queryReturningChunked(
      client,
      stayAppItems,
      DB_CHUNK_SIZE,
      (batch) =>
        client.query(
          `INSERT INTO rental_applications (
             assignment_id, user_id, status, listing_id, requested_start, requested_end, note
           )
           SELECT aid, uid, 'approved'::rental_application_status, lid,
                  now() + make_interval(days => sd), now() + make_interval(days => ed),
                  'Verified applicant ready to move in on planned start date.'
           FROM UNNEST($1::bigint[], $2::bigint[], $3::bigint[], $4::int[], $5::int[]) AS t(aid, uid, lid, sd, ed)
           RETURNING id`,
          [
            batch.map((x) => x.aid),
            batch.map((x) => x.uid),
            batch.map((x) => x.lid),
            batch.map((x) => x.sd),
            batch.map((x) => x.ed),
          ],
        ),
    );
    const stayAppIds = stayAppRows.map((r) => r.id);

    const viewAssignRows = await queryReturningChunked(
      client,
      plannedStays,
      DB_CHUNK_SIZE,
      (batch) =>
        client.query(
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
            batch.map((s) => s.startOffsetDays),
            batch.map((s) => s.viewStaffId),
            batch.map((s) => s.modId),
          ],
        ),
    );
    const stayViewAssignIds = viewAssignRows.map((r) => r.assignment_id);

    const stayViewEventItems = plannedStays.map((s, idx) => ({
      aid: stayViewAssignIds[idx],
      d: s.startOffsetDays,
      mid: s.modId,
      sid: s.viewStaffId,
    }));
    for (const batch of chunked(stayViewEventItems, DB_CHUNK_SIZE)) {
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
          batch.map((x) => x.aid),
          batch.map((x) => x.d),
          batch.map((x) => x.mid),
          batch.map((x) => x.sid),
        ],
      );
    }

    const vrStayItems = plannedStays.map((s, idx) => ({
      aid: stayViewAssignIds[idx],
      raid: stayAppIds[idx],
      d: s.startOffsetDays,
    }));
    const vrStayRows = await queryReturningChunked(
      client,
      vrStayItems,
      DB_CHUNK_SIZE,
      (batch) =>
        client.query(
          `INSERT INTO viewing_requests (assignment_id, status, rental_application_id, requested_time, note)
           SELECT aid, 'approved'::viewing_request_status, raid, now() + make_interval(days => d) - interval '10 days', 'Morning slot preferred'
           FROM UNNEST($1::bigint[], $2::bigint[], $3::int[]) AS t(aid, raid, d)
           RETURNING id`,
          [
            batch.map((x) => x.aid),
            batch.map((x) => x.raid),
            batch.map((x) => x.d),
          ],
        ),
    );
    const stayViewingRequestIds = vrStayRows.map((r) => r.id);

    const viewApptItems = stayViewingRequestIds.map((rid, idx) => ({
      rid,
      d: plannedStays[idx].startOffsetDays,
    }));
    for (const batch of chunked(viewApptItems, DB_CHUNK_SIZE)) {
      await client.query(
        `INSERT INTO viewing_appointments (request_id, scheduled_start, scheduled_end, outcome, note)
         SELECT rid,
                now() + make_interval(days => d) - interval '10 days',
                now() + make_interval(days => d) - interval '10 days' + interval '45 minutes',
                'completed'::appointment_outcome, 'Viewing completed on schedule'
         FROM UNNEST($1::bigint[], $2::int[]) AS t(rid, d)`,
        [batch.map((x) => x.rid), batch.map((x) => x.d)],
      );
    }

    const defaultTerms = JSON.stringify({
      currency: 'EGP',
      payment_frequency: 'monthly',
      utilities_included: ['water', 'internet'],
      notice_period_days: 30,
    });
    const contractItems = plannedStays.map((s, idx) => ({
      st: s.contractStatus,
      raid: stayAppIds[idx],
      sd: s.startOffsetDays,
      ed: s.endOffsetDays,
      dep: s.listing.deposit,
      rnt: s.listing.rent,
      appStaffId: s.appStaffId,
      landlordId: s.listing.landlord_id,
    }));
    const contractRows = await queryReturningChunked(
      client,
      contractItems,
      TRIGGER_CHUNK_SIZE,
      (batch) =>
        client.query(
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
            batch.map((x) => x.st),
            batch.map((x) => x.raid),
            batch.map((x) => x.sd),
            batch.map((x) => x.ed),
            batch.map((x) => x.dep),
            batch.map((x) => x.rnt),
            batch.map(() => defaultTerms),
          ],
        ),
    );
    const stayContractIds = contractRows.map((r) => r.id);

    const contractEventItems = contractItems.map((x, idx) => ({
      cid: stayContractIds[idx],
      sd: x.sd,
      sid: x.appStaffId,
      lid: x.landlordId,
    }));
    for (const batch of chunked(contractEventItems, DB_CHUNK_SIZE)) {
      await client.query(
        `INSERT INTO contract_events (contract_id, event_type, event_time, note, actor_user_id)
         SELECT cid, 'created'::contract_event_type, now() + make_interval(days => sd) - interval '3 days', 'Contract drafted', sid
         FROM UNNEST($1::bigint[], $2::int[], $3::bigint[]) AS t(cid, sd, sid)
         UNION ALL
         SELECT cid, 'approved'::contract_event_type, now() + make_interval(days => sd) - interval '2 days', 'Confirmed by landlord & tenant', lid
         FROM UNNEST($1::bigint[], $2::int[], $4::bigint[]) AS t(cid, sd, lid)`,
        [
          batch.map((x) => x.cid),
          batch.map((x) => x.sd),
          batch.map((x) => x.sid),
          batch.map((x) => x.lid),
        ],
      );
    }

    const completedIndices = [];
    const completedContracts = [];
    const activeContracts = [];
    const completedByRoomApt = new Map();
    for (let i = 0; i < plannedStays.length; i += 1) {
      const st = plannedStays[i];
      const rec = {
        contractId: stayContractIds[i],
        applicationId: stayAppIds[i],
        viewingRequestId: stayViewingRequestIds[i],
        tenantId: st.tenantId,
        listing: st.listing,
        wave: st.wave,
      };
      if (st.contractStatus === 'completed') {
        completedIndices.push(i);
        completedContracts.push(rec);
        if (st.isSharedApt) {
          const waveKey = `${st.listing.apartment_id}:${st.wave}`;
          const arr = completedByRoomApt.get(waveKey) ?? [];
          arr.push(rec);
          completedByRoomApt.set(waveKey, arr);
        }
      } else {
        activeContracts.push(rec);
      }
    }

    if (completedIndices.length > 0) {
      for (const batch of chunked(completedIndices, DB_CHUNK_SIZE)) {
        await client.query(
          `INSERT INTO contract_events (contract_id, event_type, event_time, note, actor_user_id)
           SELECT cid, 'completed'::contract_event_type, now() + make_interval(days => ed), 'Stay completed cleanly', sid
           FROM UNNEST($1::bigint[], $2::int[], $3::bigint[]) AS t(cid, ed, sid)`,
          [
            batch.map((i) => stayContractIds[i]),
            batch.map((i) => plannedStays[i].endOffsetDays),
            batch.map((i) => plannedStays[i].appStaffId),
          ],
        );
      }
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

      for (const batch of chunked(extPlans, DB_CHUNK_SIZE)) {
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
            batch.map((p) => p.assignWorkStatus),
            batch.map((p) => p.staffId),
            batch.map((p) => p.modId),
          ],
        );
        const extAssignIds = extAssignRes.rows.map((r) => r.assignment_id);

        await client.query(
          `INSERT INTO assignment_events (assignment_id, event_type, from_status, to_status, actor_user_id, note)
           SELECT aid, 'created'::assignment_event_type, NULL, 'assigned'::assignment_work_status, mid, 'Extension review assigned'
           FROM UNNEST($1::bigint[], $2::bigint[]) AS t(aid, mid)`,
          [extAssignIds, batch.map((p) => p.modId)],
        );

        await client.query(
          `INSERT INTO extension_requests (contract_id, requested_end, status, note, assignment_id)
           SELECT cid, now() + interval '245 days', st::extension_request_status, 'Tenant requested 3-month lease extension.', aid
           FROM UNNEST($1::bigint[], $2::text[], $3::bigint[]) AS t(cid, st, aid)`,
          [
            batch.map((p) => p.contractId),
            batch.map((p) => p.status),
            extAssignIds,
          ],
        );
      }
    }

    // Seed open/pending/refused rental applications + viewing requests scaled with users & remaining listings
    const openListingPool = distinctApts.slice(activeEnd).flat();
    const targetOpenApps = Math.min(
      Math.floor(standardUserIds.length * 0.25),
      openListingPool.length * 3,
    );
    const openAppPlans = [];
    let openCursor = 0;
    while (openAppPlans.length < targetOpenApps && openCursor < targetOpenApps * 3 && openListingPool.length > 0) {
      const listing = openListingPool[openCursor % openListingPool.length];
      const tenantId = standardUserIds[(openCursor * 7 + 19) % standardUserIds.length];
      const pairKey = `${tenantId}:${listing.id}`;
      openCursor += 1;
      if (openUserListingPairs.has(pairKey)) continue;
      openUserListingPairs.add(pairKey);

      const modBucket = openAppPlans.length % 5;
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
        staffId: fieldStaffIds[openAppPlans.length % fieldStaffIds.length],
        modId: moderatorIds[openAppPlans.length % moderatorIds.length],
      });
    }

    if (openAppPlans.length > 0) {
      const openAppRows = await queryReturningChunked(
        client,
        openAppPlans,
        DB_CHUNK_SIZE,
        (batch) =>
          client.query(
            `INSERT INTO rental_applications (
               user_id, status, listing_id, requested_start, requested_end, note
             )
             SELECT uid, st::rental_application_status, lid,
                    now() + interval '10 days', now() + interval '190 days',
                    'Interested in moving in early next month.'
             FROM UNNEST($1::bigint[], $2::text[], $3::bigint[]) AS t(uid, st, lid)
             RETURNING id`,
            [
              batch.map((p) => p.tenantId),
              batch.map((p) => p.appStatus),
              batch.map((p) => p.listingId),
            ],
          ),
      );
      openAppPlans.forEach((p, idx) => {
        p.applicationId = openAppRows[idx].id;
      });

      const withAssign = openAppPlans.filter((p) => p.workStatus !== null);
      if (withAssign.length > 0) {
        const openViewAssignRows = await queryReturningChunked(
          client,
          withAssign,
          DB_CHUNK_SIZE,
          (batch) =>
            client.query(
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
                batch.map((p) => p.workStatus),
                batch.map((p) => p.staffId),
                batch.map((p) => p.modId),
              ],
            ),
        );
        withAssign.forEach((p, idx) => {
          p.assignmentId = openViewAssignRows[idx].assignment_id;
        });

        for (const batch of chunked(withAssign, DB_CHUNK_SIZE)) {
          await client.query(
            `INSERT INTO assignment_events (assignment_id, event_type, from_status, to_status, actor_user_id, note)
             SELECT aid, 'created'::assignment_event_type, NULL, 'assigned'::assignment_work_status, mid, 'Viewing assigned'
             FROM UNNEST($1::bigint[], $2::bigint[]) AS t(aid, mid)`,
            [
              batch.map((p) => p.assignmentId),
              batch.map((p) => p.modId),
            ],
          );
        }
      }

      const openVrRows = await queryReturningChunked(
        client,
        openAppPlans,
        DB_CHUNK_SIZE,
        (batch) =>
          client.query(
            `INSERT INTO viewing_requests (assignment_id, status, rental_application_id, requested_time, note)
             SELECT aid, st::viewing_request_status, raid, now() + interval '2 days', 'Would like to inspect appliances and internet speed.'
             FROM UNNEST($1::bigint[], $2::text[], $3::bigint[]) AS t(aid, st, raid)
             RETURNING id`,
            [
              batch.map((p) => p.assignmentId ?? null),
              batch.map((p) => p.vrStatus),
              batch.map((p) => p.applicationId),
            ],
          ),
      );
      openAppPlans.forEach((p, idx) => {
        p.viewingRequestId = openVrRows[idx].id;
      });

      const approvedViewings = openAppPlans.filter((p) => p.vrStatus === 'approved');
      if (approvedViewings.length > 0) {
        for (const batch of chunked(approvedViewings, DB_CHUNK_SIZE)) {
          await client.query(
            `INSERT INTO viewing_appointments (request_id, scheduled_start, scheduled_end, outcome, note)
             SELECT rid, now() + interval '2 days', now() + interval '2 days 1 hour', NULL, 'Confirmed with landlord & field agent'
             FROM UNNEST($1::bigint[]) AS t(rid)`,
            [batch.map((p) => p.viewingRequestId)],
          );
        }
      }
    }

    // 9. Batch-insert Property Reviews & Person Reviews (triggers automatically sync apartments.rating & profiles.rating_value)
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
        landlordId: c.listing.landlord_id,
        rating: Number(((cond + acc + clean + noise) / 4).toFixed(1)),
        comment: PROPERTY_REVIEW_COMMENTS[i % PROPERTY_REVIEW_COMMENTS.length],
        cond,
        acc,
        clean,
        noise,
      });
    }
    if (propRevRows.length > 0) {
      const insertedPropReviews = await queryReturningChunked(
        client,
        propRevRows,
        TRIGGER_CHUNK_SIZE,
        (batch) =>
          client.query(
            `INSERT INTO property_reviews (
               contract_id, rating, comment, condition_rating, accuracy_rating, cleanliness_rating, noise_rating
             )
             SELECT * FROM UNNEST(
               $1::bigint[], $2::numeric[], $3::text[], $4::smallint[], $5::smallint[], $6::smallint[], $7::smallint[]
             )
             RETURNING review_id`,
            [
              batch.map((r) => r.contractId),
              batch.map((r) => r.rating),
              batch.map((r) => r.comment),
              batch.map((r) => r.cond),
              batch.map((r) => r.acc),
              batch.map((r) => r.clean),
              batch.map((r) => r.noise),
            ],
          ),
      );
      propRevRows.forEach((r, idx) => {
        r.reviewId = insertedPropReviews[idx].review_id;
      });
    }
    const propertyReviewsCount = propRevRows.length;

    const personRevRows = [];
    const personRevPairs = new Set();
    let personPairSeq = 0;
    for (const stays of completedByRoomApt.values()) {
      if (stays.length < 2) continue;
      for (let i = 0; i < stays.length; i += 1) {
        for (let j = 0; j < stays.length; j += 1) {
          if (i === j) continue;
          const reviewerStay = stays[i];
          const targetStay = stays[j];
          if (reviewerStay.tenantId === targetStay.tenantId) continue;
          const pairKey = `${targetStay.tenantId}:${reviewerStay.contractId}`;
          if (personRevPairs.has(pairKey)) continue;
          personRevPairs.add(pairKey);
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
      const insertedPersonReviews = await queryReturningChunked(
        client,
        personRevRows,
        TRIGGER_CHUNK_SIZE,
        (batch) =>
          client.query(
            `INSERT INTO person_reviews (
               reviewed_user_id, contract_id, rating, comment,
               communication_rating, respect_rating, cleanliness_rating, rules_adherence_rating
             )
             SELECT * FROM UNNEST(
               $1::bigint[], $2::bigint[], $3::numeric[], $4::text[],
               $5::smallint[], $6::smallint[], $7::smallint[], $8::smallint[]
             )
             RETURNING review_id`,
            [
              batch.map((r) => r.reviewedUserId),
              batch.map((r) => r.contractId),
              batch.map((r) => r.rating),
              batch.map((r) => r.comment),
              batch.map((r) => r.comm),
              batch.map((r) => r.resp),
              batch.map((r) => r.clean),
              batch.map((r) => r.rules),
            ],
          ),
      );
      personRevRows.forEach((r, idx) => {
        r.reviewId = insertedPersonReviews[idx].review_id;
      });
    }
    const personReviewsCount = personRevRows.length;

    // 10. Batch-insert realistic Notifications linked to seeded entities (~60% read / ~40% unread)
    const notificationRows = [];
    let notifSeq = 0;
    const pushNotif = (userId, type, title, body, relatedType, relatedId, daysAgo) => {
      if (!userId || !relatedId) return;
      const isRead = notifSeq % 5 < 3; // 60% read, 40% unread
      notifSeq += 1;
      notificationRows.push({
        user_id: userId,
        notification_type: type,
        title: title.slice(0, 200),
        body,
        related_type: relatedType,
        related_id: relatedId,
        created_days_ago: Math.max(0, daysAgo),
        is_read: isRead,
      });
    };

    for (const v of verItems) {
      pushNotif(
        v.landlordId,
        'verification_approved',
        'Property verification approved',
        'Your apartment passed field inspection and is ready to be listed on Nuzulna.',
        'verification_request',
        v.requestId,
        v.daysAgo,
      );
    }

    for (let i = 0; i < verItems.length; i += 2) {
      const v = verItems[i];
      pushNotif(
        v.staffId,
        'assignment_updated',
        'Verification assignment closed',
        'Your field verification assignment has been marked completed.',
        'staff_assignment',
        v.assignmentId,
        v.daysAgo,
      );
    }

    for (let i = 0; i < propPlans.length; i += 1) {
      const p = propPlans[i];
      if (p.status !== 'submitted') continue;
      pushNotif(
        p.author_user_id,
        'proposal_created',
        'New housing proposal received',
        'A landlord submitted a verified property matching your housing-wanted post.',
        'accommodation_proposal',
        p.id,
        i % 25,
      );
    }

    for (const c of activeContracts) {
      pushNotif(
        c.tenantId,
        'contract_confirmed',
        'Rental contract confirmed',
        `Your lease in ${c.listing.neighborhood}, ${c.listing.city} is now active.`,
        'contract',
        c.contractId,
        25,
      );
      pushNotif(
        c.listing.landlord_id,
        'contract_confirmed',
        'Tenant contract activated',
        `A tenant signed and confirmed the lease for your unit in ${c.listing.neighborhood}.`,
        'contract',
        c.contractId,
        25,
      );
    }

    for (const c of completedContracts) {
      pushNotif(
        c.tenantId,
        'contract_completed',
        'Stay completed',
        `Your stay in ${c.listing.neighborhood} has concluded. Thank you for renting with Nuzulna.`,
        'contract',
        c.contractId,
        30,
      );
      pushNotif(
        c.tenantId,
        'review_unlocked',
        'Leave a review for your stay',
        `Reviews are now open for your completed contract in ${c.listing.neighborhood}.`,
        'contract',
        c.contractId,
        29,
      );
    }

    for (let i = 0; i < openAppPlans.length; i += 1) {
      const a = openAppPlans[i];
      if (a.vrStatus !== 'approved') continue;
      pushNotif(
        a.tenantId,
        'viewing_scheduled',
        'Viewing appointment scheduled',
        'Your upcoming apartment viewing has been confirmed with our field staff.',
        'viewing_request',
        a.viewingRequestId,
        i % 7,
      );
    }

    for (const r of propRevRows) {
      pushNotif(
        r.landlordId,
        'property_review_received',
        'New property review received',
        `A past tenant rated your apartment ${r.rating}/5.`,
        'property_review',
        r.reviewId,
        15,
      );
    }

    for (const r of personRevRows) {
      pushNotif(
        r.reviewedUserId,
        'person_review_received',
        'New housemate review received',
        `A former flatmate left you a ${r.rating}/5 rating.`,
        'person_review',
        r.reviewId,
        15,
      );
    }

    for (const batch of chunked(notificationRows, DB_CHUNK_SIZE)) {
      await client.query(
        `INSERT INTO notifications (
           user_id, notification_type, title, body, related_type, related_id, created_at, read_at
         )
         SELECT uid, nt::notification_type, tit, bd, rt::notification_related_type, rid,
                now() - make_interval(days => d),
                CASE WHEN is_rd THEN now() - make_interval(days => GREATEST(0, d - 1)) ELSE NULL END
         FROM UNNEST(
           $1::bigint[], $2::text[], $3::varchar[], $4::text[],
           $5::text[], $6::bigint[], $7::int[], $8::boolean[]
         ) AS t(uid, nt, tit, bd, rt, rid, d, is_rd)`,
        [
          batch.map((n) => n.user_id),
          batch.map((n) => n.notification_type),
          batch.map((n) => n.title),
          batch.map((n) => n.body),
          batch.map((n) => n.related_type),
          batch.map((n) => n.related_id),
          batch.map((n) => n.created_days_ago),
          batch.map((n) => n.is_read),
        ],
      );
    }

    await client.query('COMMIT');
    console.log(
      `Remaining relational seed + triggers finished in ${((Date.now() - tDb2) / 1000).toFixed(2)}s.`,
    );

    console.log('\n=== SEED COMPLETED SUCCESSFULLY ===');
    console.log({
      users: users.length,
      apartments: apartmentIds.length,
      apartment_photos: uploadedPhotos.length,
      unique_room_uploads: opts.uniqueUploads ? uploadedPhotos.length : uniqueRoomUploadsCount,
      profile_avatars: uploadedAvatars.length,
      unique_avatar_uploads: opts.uniqueUploads ? uploadedAvatars.length : uniqueAvatarUploadsCount,
      upload_mode: opts.uniqueUploads ? 'unique-per-entity' : 'shared-pool',
      apartment_tours: tourPlans.length,
      apartment_tour_assets: uploadedTourAssets.length,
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
      notifications: notificationRows.length,
      demo_login_password: demoPassword,
    });
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    await client.end();
  }
}

const isEntrypoint =
  process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (isEntrypoint) {
  main().catch((err) => {
    console.error('Seed failed:', err);
    process.exitCode = 1;
  });
}
