# Database seeds

Deterministic data and cloud dataset seeding pipelines for Nuzulna.

## 1. Deleted-user sentinel (`seed.mjs`)

`seed.mjs` ensures `users.user_id = -1` (`deleted_user`) exists in PostgreSQL:

```powershell
npm run db:seed
```

## 2. Full Egyptian Dataset Seeder (`seed-egypt-data.mjs`)

Normalizes real Egyptian apartment datasets (Cairo, Giza, Alexandria) and seeds:
- `users`, `profiles` (cat WebP avatars uploaded once into a reusable Cloudinary pool under `<CLOUDINARY_BASE_FOLDER>/seed-pool/avatars/` and shared across all profiles with `profile_picture_public_id = NULL` so app-level deletes never affect other users), `profile_languages`, `user_credentials`, and proportional role counts (at default `--users 10000`: `10` admins, `150` moderators, `350` staff [245 field + 105 office], `1,000` landlords [200 agencies + 800 individuals], and `8,490` standard users)
- `amenities`, `apartment_amenities`
- `apartments` (default `2,000`, configurable up to `100,000+`), `rooms`, `apartment_photos` (default `4` photos/apartment across living, bedroom, bathroom, and kitchen, served from `<CLOUDINARY_BASE_FOLDER>/seed-pool/rooms/`)
- `apartment_tours` & `apartment_tour_assets` (360° 2:1 equirectangular WebP panoramas & thumbnails)
- `staff_assignments`, `assignment_events`, `verification_requests`, `apartment_verifications`
- `listings` (`whole` and `rooms` modes, `published` and `paused`)
- `housing_wanted_posts`, `accommodation_proposals`
- `rental_applications`, `viewing_requests`, `viewing_appointments`, `contracts` (multi-wave historical completed stays + active stays), `contract_events`, `extension_requests`
- `property_reviews`, `person_reviews` (trigger-syncing `apartments.rating` and `profiles.rating_value`)
- `notifications` (~60% read / ~40% unread, linked to real verifications, assignments, proposals, contracts, viewings, and reviews)

Universities and campuses are intentionally **not** seeded by this script (tables remain intact in PostgreSQL).

Pass `--unique-uploads` if you explicitly want per-user / per-apartment Cloudinary uploads instead of the shared pool.

### 3. Random Apartment Panorama Tour Seeder (`seed-panorama-tours.mjs`)

Randomly picks eligible verified/published apartments from PostgreSQL, inspects local 2:1 equirectangular `.webp` panoramas (default `database/seeds/Panorma/`), builds apartment-aware connected room graphs validated via BFS reachability, uploads to Cloudinary, and upserts `apartment_tour_assets` and `apartment_tours`:

```powershell
# Preview 25 random apartments (no DB or Cloudinary writes)
npm run db:seed:tours -- --dry-run

# Seed 50 random apartments using the shared Cloudinary pool
npm run db:seed:tours -- --count 50 --rooms-min 3 --rooms-max 6

# Seed 10% of eligible apartments with deterministic seed, replacing existing tours
npm run db:seed:tours -- --percentage 10 --seed 2026 --replace

# Seed specific apartments with per-apartment uploads
npm run db:seed:tours -- --apartment-ids 12,45,88 --upload-mode per-apartment
```

Available flags: `--panoramas-dir`, `--count`, `--percentage`, `--apartment-ids`, `--rooms-min`, `--rooms-max`, `--draft-ratio`, `--upload-mode <auto|pool|per-apartment>`, `--include-all`, `--replace`, `--seed`, `--skip-cloudinary`, `--dry-run`.

### Running in GitHub Actions (Zero Local Bandwidth)

The workflow [`.github/workflows/seed-egypt-data.yml`](../../.github/workflows/seed-egypt-data.yml) runs **only** on manual `workflow_dispatch` (never on PRs or pushes). It does **not** seed 360° virtual tours (`--tour-apartments 0`) — seed those locally with `npm run db:seed:tours`.

Configure these **GitHub Repository Secrets** (`Settings → Secrets and variables → Actions`):

| Secret | Purpose |
| :--- | :--- |
| `DATABASE_URL` | Neon PostgreSQL direct connection string |
| `CLOUDINARY_CLOUD_NAME` | Cloudinary cloud name |
| `CLOUDINARY_API_KEY` | Cloudinary API key |
| `CLOUDINARY_API_SECRET` | Cloudinary API secret |
| `KAGGLE_USERNAME` | Kaggle account username |
| `KAGGLE_KEY` | Kaggle API key (`kaggle.json`) |
| `SEED_DEFAULT_PASSWORD` | *(Optional)* Shared login password for seeded demo accounts (defaults to `Nuzulna@2026!`) |

Then open **Actions → Seed Egypt Dataset (Neon + Cloudinary) → Run workflow**.

### Running Locally (Dry Run / Testing)

```powershell
npm run db:seed:egypt -- --dry-run
npm run db:seed:egypt -- --dry-run --users 25000 --limit 5000
```

Never commit real personal information or credentials into seeds.
