import 'dotenv/config';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { basename, extname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { v2 as cloudinary } from 'cloudinary';
import { Client } from 'pg';
import { createRng, randInt } from './egypt-national-id.mjs';

const DEFAULT_PANORAMAS_DIR = 'database/seeds/Panorma';
const DEFAULT_COUNT = 25;
const DEFAULT_ROOMS_MIN = 3;
const DEFAULT_ROOMS_MAX = 6;
const DEFAULT_DRAFT_RATIO = 0.1;
const CLOUDINARY_CONCURRENCY = 8;
const CLOUDINARY_MAX_RETRIES = 3;
const MIN_ASPECT_RATIO = 1.9;
const MAX_ASPECT_RATIO = 2.1;
const DB_CHUNK_SIZE = 500;
const NODE_ID_RE = /^[a-zA-Z0-9_-]{1,100}$/;

function chunked(items, size = DB_CHUNK_SIZE) {
  const out = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
}

function parseCliArgs() {
  const { values } = parseArgs({
    options: {
      'panoramas-dir': { type: 'string', default: DEFAULT_PANORAMAS_DIR },
      count: { type: 'string', default: String(DEFAULT_COUNT) },
      percentage: { type: 'string' },
      'apartment-ids': { type: 'string' },
      'rooms-min': { type: 'string', default: String(DEFAULT_ROOMS_MIN) },
      'rooms-max': { type: 'string', default: String(DEFAULT_ROOMS_MAX) },
      'draft-ratio': { type: 'string', default: String(DEFAULT_DRAFT_RATIO) },
      'upload-mode': { type: 'string', default: 'auto' },
      'include-all': { type: 'boolean', default: false },
      replace: { type: 'boolean', default: false },
      seed: { type: 'string' },
      'skip-cloudinary': { type: 'boolean', default: false },
      'dry-run': { type: 'boolean', default: false },
    },
    strict: true,
  });

  const count = Math.max(1, Number.parseInt(values.count, 10) || DEFAULT_COUNT);
  const percentage =
    values.percentage !== undefined
      ? Math.max(0.1, Math.min(100, Number.parseFloat(values.percentage) || 0))
      : null;

  const apartmentIds = values['apartment-ids']
    ? values['apartment-ids']
        .split(',')
        .map((s) => s.trim())
        .filter((s) => /^\d+$/.test(s))
    : null;

  const roomsMin = Math.max(
    1,
    Math.min(12, Number.parseInt(values['rooms-min'], 10) || DEFAULT_ROOMS_MIN),
  );
  const roomsMax = Math.max(
    roomsMin,
    Math.min(12, Number.parseInt(values['rooms-max'], 10) || DEFAULT_ROOMS_MAX),
  );
  const draftRatio = Math.max(
    0,
    Math.min(1, Number.parseFloat(values['draft-ratio']) || DEFAULT_DRAFT_RATIO),
  );
  const rawUploadMode = String(values['upload-mode'] || 'auto').toLowerCase();
  if (!['auto', 'pool', 'per-apartment'].includes(rawUploadMode)) {
    throw new Error(
      `Invalid --upload-mode "${values['upload-mode']}". Expected auto, pool, or per-apartment.`,
    );
  }
  const seed =
    values.seed !== undefined && values.seed !== ''
      ? Number.parseInt(values.seed, 10) || Date.now()
      : null;

  return {
    panoramasDir: values['panoramas-dir'],
    count,
    percentage,
    apartmentIds,
    roomsMin,
    roomsMax,
    draftRatio,
    uploadMode: rawUploadMode,
    includeAll: values['include-all'],
    replace: values.replace,
    seed,
    skipCloudinary: values['skip-cloudinary'],
    dryRun: values['dry-run'],
  };
}

/**
 * Reads (width, height) directly from a WebP RIFF container (VP8X, VP8, or VP8L).
 * @param {string} filePath
 * @returns {{ width: number, height: number } | null}
 */
export function readWebpDimensions(filePath) {
  const buf = readFileSync(filePath);
  if (
    buf.length < 30 ||
    buf.toString('ascii', 0, 4) !== 'RIFF' ||
    buf.toString('ascii', 8, 12) !== 'WEBP'
  ) {
    return null;
  }

  let offset = 12;
  while (offset + 8 <= buf.length) {
    const chunkType = buf.toString('ascii', offset, offset + 4);
    const chunkSize = buf.readUInt32LE(offset + 4);
    const dataStart = offset + 8;

    if (chunkType === 'VP8X' && dataStart + 10 <= buf.length) {
      const width = 1 + buf.readUIntLE(dataStart + 4, 3);
      const height = 1 + buf.readUIntLE(dataStart + 7, 3);
      return { width, height };
    }

    if (chunkType === 'VP8 ' && dataStart + 10 <= buf.length) {
      const width = buf.readUInt16LE(dataStart + 6) & 0x3fff;
      const height = buf.readUInt16LE(dataStart + 8) & 0x3fff;
      return { width, height };
    }

    if (chunkType === 'VP8L' && dataStart + 5 <= buf.length) {
      const bits = buf.readUInt32LE(dataStart + 1);
      const width = (bits & 0x3fff) + 1;
      const height = ((bits >> 14) & 0x3fff) + 1;
      return { width, height };
    }

    offset = dataStart + chunkSize + (chunkSize % 2);
  }

  return null;
}

const CATEGORY_ORDER = [
  ['bathroom', ['bathroom', 'en_suite']],
  ['bedroom', ['bedroom']],
  ['kitchen', ['kitchen']],
  ['hallway', ['hallway', 'corridor', 'vestibule', 'entrance']],
  ['balcony', ['balcony', 'veranda', 'patio', 'deck']],
  ['study', ['study', 'reading', 'home_office', 'office']],
  ['loft', ['loft', 'attic', 'duplex']],
  ['studio', ['studio']],
  ['unfurnished', ['unfurnished', 'empty']],
  ['living', ['living', 'lounge', 'glasshouse', 'house_']],
];

function classifyPanoramaCategory(stem) {
  const lower = stem.toLowerCase();
  for (const [category, keywords] of CATEGORY_ORDER) {
    if (keywords.some((kw) => lower.includes(kw))) {
      return category;
    }
  }
  return 'living';
}

function titleCase(str) {
  return str
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');
}

function formatPanoramaLabel(stem, category) {
  const cleaned = stem
    .toLowerCase()
    .replace(
      /^(apartment|balcony|bathroom|bedroom|hallway|home_office|house|kitchen|living_room|living|loft|room|studio|study)_/,
      '',
    )
    .replace(/_/g, ' ')
    .trim();

  const prettyDetail = titleCase(cleaned);
  const categoryLabel = {
    living: 'Living Room',
    bedroom: 'Bedroom',
    kitchen: 'Kitchen',
    bathroom: 'Bathroom',
    hallway: 'Hallway',
    balcony: 'Balcony',
    study: 'Study Room',
    loft: 'Loft',
    studio: 'Studio',
    unfurnished: 'Room',
  }[category] ?? 'Room';

  let label = prettyDetail ? `${prettyDetail} ${categoryLabel}` : categoryLabel;
  if (category === 'living' && prettyDetail.toLowerCase().includes('lounge')) {
    label = prettyDetail;
  } else if (category === 'living' && prettyDetail.toLowerCase().includes('room')) {
    label = prettyDetail;
  } else if (category === 'bedroom' && prettyDetail.toLowerCase().includes('room')) {
    label = prettyDetail;
  } else if (category === 'bedroom' && prettyDetail.toLowerCase().includes('suite')) {
    label = `${prettyDetail} Bedroom`;
  } else if (category === 'hallway' && prettyDetail.toLowerCase().includes('hall')) {
    label = prettyDetail;
  } else if (category === 'study' && prettyDetail.toLowerCase().includes('room')) {
    label = prettyDetail;
  } else if (category === 'balcony' && (prettyDetail.toLowerCase().includes('deck') || prettyDetail.toLowerCase().includes('patio'))) {
    label = prettyDetail;
  }

  label = label.trim().slice(0, 40);
  if (label.length < 2) return categoryLabel;
  return label;
}

/**
 * Loads and validates all 2:1 equirectangular WebP panoramas in `panoramasDir`.
 */
export function loadPanoramaCatalog(panoramasDir) {
  const root = resolve(panoramasDir);
  if (!existsSync(root)) {
    throw new Error(`Panoramas directory not found: ${root}`);
  }

  const files = readdirSync(root)
    .filter((name) => name.toLowerCase().endsWith('.webp'))
    .sort();

  const valid = [];
  const rejected = [];

  for (const name of files) {
    const filePath = join(root, name);
    const dims = readWebpDimensions(filePath);
    if (!dims || dims.width <= 0 || dims.height <= 0) {
      rejected.push({ file: name, reason: 'Unreadable WebP dimensions' });
      continue;
    }
    const ratio = dims.width / dims.height;
    if (ratio < MIN_ASPECT_RATIO || ratio > MAX_ASPECT_RATIO) {
      rejected.push({
        file: name,
        reason: `Aspect ratio ${ratio.toFixed(2)} outside [${MIN_ASPECT_RATIO}, ${MAX_ASPECT_RATIO}]`,
      });
      continue;
    }

    const stem = basename(name, extname(name));
    const slug = stem.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
    const category = classifyPanoramaCategory(stem);
    const label = formatPanoramaLabel(stem, category);

    valid.push({
      file: name,
      slug,
      category,
      label,
      filePath,
      width: dims.width,
      height: dims.height,
    });
  }

  return { root, valid, rejected };
}

function shuffleInPlace(arr, rng) {
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function pickFromBucket(buckets, category, usedSlugs, rng) {
  const list = buckets.get(category);
  if (!list || list.length === 0) return null;
  const unused = list.filter((p) => !usedSlugs.has(p.slug));
  const pool = unused.length > 0 ? unused : list;
  const chosen = pool[Math.floor(rng() * pool.length)];
  usedSlugs.add(chosen.slug);
  return chosen;
}

/**
 * Selects rooms suited to an apartment's furnishing, bedroom count, and bathroom count.
 */
function selectRoomsForApartment(apt, buckets, allPanos, targetCount, rng) {
  const chosen = [];
  const usedSlugs = new Set();

  if (!apt.furnished) {
    const u1 = pickFromBucket(buckets, 'unfurnished', usedSlugs, rng);
    if (u1) chosen.push(u1);
    const hall = pickFromBucket(buckets, 'hallway', usedSlugs, rng);
    if (hall && chosen.length < targetCount) chosen.push(hall);
  }

  if (apt.bedroom_count === 1 && apt.furnished) {
    const studio = pickFromBucket(buckets, 'studio', usedSlugs, rng);
    if (studio) chosen.push(studio);
  }

  // Always prefer a hub/living room first if we don't already have a studio/living room
  if (!chosen.some((c) => c.category === 'living' || c.category === 'studio')) {
    const living = pickFromBucket(buckets, 'living', usedSlugs, rng);
    if (living) chosen.push(living);
  }

  // Optional entrance hallway as hub
  if (chosen.length < targetCount && rng() > 0.35) {
    const hall = pickFromBucket(buckets, 'hallway', usedSlugs, rng);
    if (hall) chosen.unshift(hall);
  }

  // Bedrooms (up to bedroom_count, capped sensibly)
  const bedroomsWanted = Math.max(1, Math.min(apt.bedroom_count || 1, 2));
  for (let b = 0; b < bedroomsWanted && chosen.length < targetCount; b += 1) {
    if (!apt.furnished && b > 0) break;
    const br = pickFromBucket(buckets, 'bedroom', usedSlugs, rng);
    if (br) chosen.push(br);
  }

  // Kitchen
  if (chosen.length < targetCount) {
    const k = pickFromBucket(buckets, 'kitchen', usedSlugs, rng);
    if (k) chosen.push(k);
  }

  // Bathrooms (up to bathroom_count, capped at 2)
  const bathsWanted = Math.max(1, Math.min(apt.bathroom_count || 1, 2));
  for (let b = 0; b < bathsWanted && chosen.length < targetCount; b += 1) {
    const ba = pickFromBucket(buckets, 'bathroom', usedSlugs, rng);
    if (ba) chosen.push(ba);
  }

  // Fill remaining slots with balcony, study, loft, or any unused room
  const extrasOrder = shuffleInPlace(['balcony', 'study', 'loft', 'living', 'bedroom'], rng);
  for (const cat of extrasOrder) {
    if (chosen.length >= targetCount) break;
    const item = pickFromBucket(buckets, cat, usedSlugs, rng);
    if (item) chosen.push(item);
  }

  const fallbackPool = shuffleInPlace([...allPanos], rng);
  for (const item of fallbackPool) {
    if (chosen.length >= targetCount) break;
    if (!usedSlugs.has(item.slug)) {
      usedSlugs.add(item.slug);
      chosen.push(item);
    }
  }

  return chosen.slice(0, targetCount);
}

/**
 * Builds a connected, bidirectional tour graph matching TourNodeSchema & validateTourGraph.
 * Hub room (index 0: hallway/living/studio) connects directly to every other room,
 * and adjacent secondary rooms link linearly for natural walkthrough navigation.
 */
function buildTourGraphNodes(selectedPanos) {
  const nodes = selectedPanos.map((pano, idx) => {
    const nodeId = `${pano.slug}_${idx + 1}`.slice(0, 100);
    return {
      id: nodeId,
      name: pano.label.slice(0, 40),
      width: pano.width,
      height: pano.height,
      initial_view: {
        yaw: (idx * 45) % 360,
        pitch: 0,
      },
      links: [],
      _pano: pano,
    };
  });

  if (nodes.length >= 2) {
    const hub = nodes[0];
    const spokeCount = nodes.length - 1;

    for (let i = 1; i < nodes.length; i += 1) {
      const target = nodes[i];
      const spokeYaw = Math.round(((i - 1) * (360 / spokeCount)) % 360);
      const returnYaw = (spokeYaw + 180) % 360;
      hub.links.push({
        node_id: target.id,
        yaw: spokeYaw,
        pitch: -4,
      });
      target.links.push({
        node_id: hub.id,
        yaw: returnYaw,
        pitch: -4,
      });
    }

    // Add gentle ring/walkthrough links between consecutive secondary rooms
    if (nodes.length >= 4) {
      for (let i = 1; i < nodes.length - 1; i += 1) {
        const cur = nodes[i];
        const next = nodes[i + 1];
        if (!cur.links.some((l) => l.node_id === next.id)) {
          cur.links.push({ node_id: next.id, yaw: 75, pitch: -3 });
        }
        if (!next.links.some((l) => l.node_id === cur.id)) {
          next.links.push({ node_id: cur.id, yaw: 255, pitch: -3 });
        }
      }
    }
  }

  return nodes;
}

/**
 * Mirrors backend validateTourGraph() and TourNodeSchema checks.
 */
export function validateTourPlan(status, startNode, nodes) {
  const errors = [];
  const ids = new Set();

  for (const node of nodes) {
    if (!NODE_ID_RE.test(node.id)) {
      errors.push(`Invalid node_id "${node.id}"`);
    }
    if (ids.has(node.id)) {
      errors.push(`Duplicate node_id "${node.id}"`);
    }
    ids.add(node.id);
    if (!node.name || node.name.trim().length < 2 || node.name.length > 40) {
      errors.push(`Invalid node name "${node.name}"`);
    }
    const ratio = node.width / node.height;
    if (ratio < MIN_ASPECT_RATIO || ratio > MAX_ASPECT_RATIO) {
      errors.push(`Invalid aspect ratio for "${node.id}": ${ratio.toFixed(2)}`);
    }
  }

  if (startNode !== null && !ids.has(startNode)) {
    errors.push(`start_node "${startNode}" missing from nodes`);
  }

  for (const node of nodes) {
    for (const link of node.links) {
      if (link.node_id === node.id) {
        errors.push(`Self-link on "${node.id}"`);
      }
      if (!ids.has(link.node_id)) {
        errors.push(`Broken link from "${node.id}" to "${link.node_id}"`);
      }
      if (link.yaw < 0 || link.yaw > 360 || link.pitch < -90 || link.pitch > 90) {
        errors.push(`Invalid link angle on "${node.id}"`);
      }
    }
  }

  if (status === 'published') {
    if (nodes.length === 0) errors.push('Published tour has 0 nodes');
    if (startNode === null) errors.push('Published tour missing start_node');
    if (startNode !== null && ids.has(startNode)) {
      const byId = new Map(nodes.map((n) => [n.id, n]));
      const visited = new Set([startNode]);
      const queue = [startNode];
      while (queue.length > 0) {
        const cur = byId.get(queue.shift());
        if (!cur) continue;
        for (const link of cur.links) {
          if (!visited.has(link.node_id) && byId.has(link.node_id)) {
            visited.add(link.node_id);
            queue.push(link.node_id);
          }
        }
      }
      const unreachable = nodes.filter((n) => !visited.has(n.id)).map((n) => n.id);
      if (unreachable.length > 0) {
        errors.push(`Unreachable nodes: ${unreachable.join(', ')}`);
      }
    }
  }

  return errors;
}

function deriveCloudinaryThumbUrl(secureUrl, transform = 'w_640,h_320,c_fill,q_75') {
  const marker = '/upload/';
  const idx = secureUrl.indexOf(marker);
  if (idx === -1) return secureUrl;
  return `${secureUrl.slice(0, idx + marker.length)}${transform}/${secureUrl.slice(idx + marker.length)}`;
}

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

  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, () => next()),
  );
  return results;
}

async function uploadPanoramaWithRetry(filePath, folder, publicId, overwrite) {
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
        panorama_url: res.secure_url,
        panorama_public_id: res.public_id,
        thumbnail_url: deriveCloudinaryThumbUrl(res.secure_url),
        thumbnail_public_id: null,
      };
    } catch (error) {
      lastError = error;
      const delayMs = 500 * 2 ** (attempt - 1);
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
  throw lastError;
}

async function fetchEligibleApartments(client, opts, rng) {
  const conditions = [];
  const params = [];

  if (!opts.includeAll) {
    conditions.push(
      `EXISTS (SELECT 1 FROM listings l WHERE l.apartment_id = a.id AND l.listing_status = 'published')`,
    );
  }
  if (!opts.replace) {
    conditions.push(
      `NOT EXISTS (SELECT 1 FROM apartment_tours t WHERE t.apartment_id = a.id)`,
    );
  }
  if (opts.apartmentIds && opts.apartmentIds.length > 0) {
    params.push(opts.apartmentIds);
    conditions.push(`a.id = ANY($${params.length}::bigint[])`);
  }

  const whereClause =
    conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const sql = `
    SELECT a.id, a.bedroom_count, a.bathroom_count, a.furnished, a.city, a.neighborhood
    FROM apartments a
    ${whereClause}
    ORDER BY a.id ASC
  `;
  const res = await client.query(sql, params);
  let rows = res.rows;

  if (opts.apartmentIds && opts.apartmentIds.length > 0) {
    return rows;
  }

  shuffleInPlace(rows, rng);
  const targetCount =
    opts.percentage !== null
      ? Math.max(1, Math.round((rows.length * opts.percentage) / 100))
      : opts.count;

  return rows.slice(0, Math.min(targetCount, rows.length));
}

function buildSimulatedApartments(count) {
  return Array.from({ length: count }, (_, i) => ({
    id: String(i + 1),
    bedroom_count: (i % 4) + 1,
    bathroom_count: i % 3 === 0 ? 2 : 1,
    furnished: i % 5 !== 0,
    city: ['Cairo', 'Giza', 'Alexandria'][i % 3],
    neighborhood: ['Maadi', 'Dokki', 'Smouha', 'New Cairo'][i % 4],
  }));
}

async function main() {
  const opts = parseCliArgs();
  const rng = opts.seed !== null ? createRng(opts.seed) : Math.random;

  const { root, valid: panoramas, rejected } = loadPanoramaCatalog(opts.panoramasDir);
  if (rejected.length > 0) {
    console.warn(`Skipped ${rejected.length} invalid panorama files:`, rejected);
  }
  if (panoramas.length === 0) {
    throw new Error(`No valid 2:1 equirectangular .webp panoramas found in ${root}`);
  }

  const buckets = new Map();
  for (const p of panoramas) {
    const arr = buckets.get(p.category) ?? [];
    arr.push(p);
    buckets.set(p.category, arr);
  }
  const categoryCounts = Object.fromEntries(
    [...buckets.entries()].map(([k, v]) => [k, v.length]),
  );
  console.log(
    `Loaded ${panoramas.length} valid 2:1 panoramas from ${root}:`,
    categoryCounts,
  );

  const connectionString = process.env.DATABASE_URL;
  let client = null;
  let apartments = [];

  if (connectionString) {
    client = new Client({ connectionString, connectionTimeoutMillis: 30000 });
    await client.connect();
    try {
      apartments = await fetchEligibleApartments(client, opts, rng);
    } catch (err) {
      await client.end().catch(() => {});
      if (opts.dryRun) {
        console.warn(
          `Dry-run DB query skipped (${err?.message ?? err}); simulating ${opts.count} apartments.`,
        );
        apartments = buildSimulatedApartments(opts.count);
        client = null;
      } else {
        throw err;
      }
    }
  } else if (opts.dryRun) {
    console.log(`DATABASE_URL not set; simulating ${opts.count} apartments for --dry-run.`);
    apartments = buildSimulatedApartments(opts.count);
  } else {
    throw new Error('DATABASE_URL is required (or pass --dry-run).');
  }

  try {
    if (apartments.length === 0) {
      console.log('No eligible apartments matched the selection criteria. Nothing to do.');
      return;
    }

    const effectiveUploadMode =
      opts.uploadMode === 'auto'
        ? apartments.length <= 10
          ? 'per-apartment'
          : 'pool'
        : opts.uploadMode;

    // Plan tour graphs for every selected apartment
    const plans = [];
    const referencedPanos = new Map();
    let totalNodes = 0;

    for (let i = 0; i < apartments.length; i += 1) {
      const apt = apartments[i];
      const maxForApt = Math.min(opts.roomsMax, panoramas.length);
      const minForApt = Math.min(opts.roomsMin, maxForApt);
      const roomCount = randInt(rng, minForApt, maxForApt);
      const selectedPanos = selectRoomsForApartment(
        apt,
        buckets,
        panoramas,
        roomCount,
        rng,
      );
      const nodes = buildTourGraphNodes(selectedPanos);
      const status =
        apartments.length >= 3 && rng() < opts.draftRatio ? 'draft' : 'published';
      const startNode = nodes[0]?.id ?? null;

      const validationErrors = validateTourPlan(status, startNode, nodes);
      if (validationErrors.length > 0) {
        throw new Error(
          `Invalid generated tour for apartment ${apt.id}: ${validationErrors.join('; ')}`,
        );
      }

      for (const n of nodes) {
        referencedPanos.set(n._pano.slug, n._pano);
      }
      totalNodes += nodes.length;
      plans.push({
        apartment: apt,
        status,
        start_node: startNode,
        nodes,
      });
    }

    const samplePlan = plans[0];
    console.log('\n=== PANORAMA TOUR PLAN ===');
    console.log({
      selected_apartments: plans.length,
      published_tours: plans.filter((p) => p.status === 'published').length,
      draft_tours: plans.filter((p) => p.status === 'draft').length,
      total_room_nodes: totalNodes,
      unique_panoramas_used: referencedPanos.size,
      upload_mode: effectiveUploadMode,
      replace_existing: opts.replace,
      sample_apartment: samplePlan.apartment,
      sample_tour_nodes: samplePlan.nodes.map((n) => ({
        id: n.id,
        name: n.name,
        category: n._pano.category,
        links: n.links.map((l) => l.node_id),
      })),
    });

    if (opts.dryRun) {
      console.log('\nDry run passed — all generated tour graphs are valid & BFS-reachable.');
      return;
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

    const tStart = Date.now();
    const assetRows = [];
    const tourRows = [];

    if (useCloudinary && effectiveUploadMode === 'pool') {
      console.log(
        `Uploading ${referencedPanos.size} unique panoramas to shared Cloudinary pool (${baseFolder}/seed-pool/tours)...`,
      );
      const uploadedBySlug = new Map();
      await runWithConcurrency(
        [...referencedPanos.values()],
        CLOUDINARY_CONCURRENCY,
        async (pano) => {
          const uploaded = await uploadPanoramaWithRetry(
            pano.filePath,
            `${baseFolder}/seed-pool/tours`,
            `pano_${pano.slug}`,
            false,
          );
          uploadedBySlug.set(pano.slug, uploaded);
        },
      );

      for (const plan of plans) {
        const finalNodes = [];
        for (const n of plan.nodes) {
          const up = uploadedBySlug.get(n._pano.slug);
          assetRows.push({
            apartment_id: plan.apartment.id,
            node_id: n.id,
            panorama_url: up.panorama_url,
            panorama_public_id: up.panorama_public_id,
            thumbnail_url: up.thumbnail_url,
            thumbnail_public_id: up.thumbnail_public_id,
            width: n.width,
            height: n.height,
          });
          finalNodes.push({
            id: n.id,
            name: n.name,
            panorama: up.panorama_url,
            thumbnail: up.thumbnail_url,
            width: n.width,
            height: n.height,
            initial_view: n.initial_view,
            links: n.links,
          });
        }
        tourRows.push({
          apartment_id: plan.apartment.id,
          status: plan.status,
          start_node: plan.start_node,
          nodes: JSON.stringify(finalNodes),
        });
      }
    } else {
      const jobs = [];
      for (const plan of plans) {
        for (const n of plan.nodes) {
          jobs.push({ apartment_id: plan.apartment.id, node: n });
        }
      }
      console.log(
        `Processing ${jobs.length} tour panorama nodes (${useCloudinary ? 'per-apartment Cloudinary upload' : 'placeholder URLs'})...`,
      );
      const uploadedAssets = await runWithConcurrency(
        jobs,
        CLOUDINARY_CONCURRENCY,
        async (job) => {
          const folder = `${baseFolder}/apartments/${job.apartment_id}/tour`;
          const publicId = `pano_${job.node.id}`;
          if (useCloudinary) {
            const up = await uploadPanoramaWithRetry(
              job.node._pano.filePath,
              folder,
              publicId,
              true,
            );
            return {
              apartment_id: job.apartment_id,
              node_id: job.node.id,
              ...up,
              width: job.node.width,
              height: job.node.height,
            };
          }
          const url = `https://res.cloudinary.com/demo/image/upload/v1/${folder}/${publicId}.webp`;
          return {
            apartment_id: job.apartment_id,
            node_id: job.node.id,
            panorama_url: url,
            panorama_public_id: `${folder}/${publicId}`,
            thumbnail_url: deriveCloudinaryThumbUrl(url),
            thumbnail_public_id: null,
            width: job.node.width,
            height: job.node.height,
          };
        },
      );

      const assetLookup = new Map();
      for (const a of uploadedAssets) {
        assetRows.push(a);
        assetLookup.set(`${a.apartment_id}:${a.node_id}`, a);
      }

      for (const plan of plans) {
        const finalNodes = plan.nodes.map((n) => {
          const a = assetLookup.get(`${plan.apartment.id}:${n.id}`);
          return {
            id: n.id,
            name: n.name,
            panorama: a.panorama_url,
            thumbnail: a.thumbnail_url,
            width: n.width,
            height: n.height,
            initial_view: n.initial_view,
            links: n.links,
          };
        });
        tourRows.push({
          apartment_id: plan.apartment.id,
          status: plan.status,
          start_node: plan.start_node,
          nodes: JSON.stringify(finalNodes),
        });
      }
    }

    await client.query('BEGIN');
    if (opts.replace) {
      const aptIdsToReplace = tourRows.map((t) => t.apartment_id);
      for (const batch of chunked(aptIdsToReplace, DB_CHUNK_SIZE)) {
        await client.query(
          `DELETE FROM apartment_tour_assets WHERE apartment_id = ANY($1::bigint[])`,
          [batch],
        );
      }
    }

    for (const batch of chunked(assetRows, DB_CHUNK_SIZE)) {
      await client.query(
        `INSERT INTO apartment_tour_assets (
           apartment_id, node_id, panorama_url, panorama_public_id,
           thumbnail_url, thumbnail_public_id, width, height
         )
         SELECT * FROM UNNEST(
           $1::bigint[], $2::varchar[], $3::text[], $4::text[],
           $5::text[], $6::text[], $7::int[], $8::int[]
         )
         ON CONFLICT (apartment_id, node_id) DO UPDATE SET
           panorama_url = EXCLUDED.panorama_url,
           panorama_public_id = EXCLUDED.panorama_public_id,
           thumbnail_url = EXCLUDED.thumbnail_url,
           thumbnail_public_id = EXCLUDED.thumbnail_public_id,
           width = EXCLUDED.width,
           height = EXCLUDED.height`,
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

    for (const batch of chunked(tourRows, DB_CHUNK_SIZE)) {
      await client.query(
        `INSERT INTO apartment_tours (apartment_id, status, start_node, nodes)
         SELECT apt_id, st::tour_status, sn, nd::jsonb
         FROM UNNEST($1::bigint[], $2::text[], $3::varchar[], $4::text[])
           AS t(apt_id, st, sn, nd)
         ON CONFLICT (apartment_id) DO UPDATE SET
           status = EXCLUDED.status,
           start_node = EXCLUDED.start_node,
           nodes = EXCLUDED.nodes,
           updated_at = now()`,
        [
          batch.map((t) => t.apartment_id),
          batch.map((t) => t.status),
          batch.map((t) => t.start_node),
          batch.map((t) => t.nodes),
        ],
      );
    }

    await client.query('COMMIT');
    console.log(
      `\nSeeded ${tourRows.length} apartment virtual tours (${assetRows.length} assets) in ${((Date.now() - tStart) / 1000).toFixed(2)}s.`,
    );
  } catch (error) {
    if (client) {
      await client.query('ROLLBACK').catch(() => {});
    }
    throw error;
  } finally {
    if (client) {
      await client.end().catch(() => {});
    }
  }
}

const isEntrypoint =
  process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (isEntrypoint) {
  main().catch((err) => {
    console.error('Panorama tour seed failed:', err);
    process.exitCode = 1;
  });
}
