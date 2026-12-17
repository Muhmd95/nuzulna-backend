# Database seeds

Deterministic data and cloud dataset seeding pipelines for Nuzulna.

## 1. Deleted-user sentinel (`seed.mjs`)

`seed.mjs` ensures `users.user_id = -1` (`deleted_user`) exists in PostgreSQL:

```powershell
npm run db:seed
```

## 2. Full Egyptian Dataset Seeder (`seed-egypt-data.mjs`)

Normalizes real Egyptian apartment datasets (Cairo, Giza, Alexandria) and seeds:
- `users`, `profiles` (cat WebP avatars uploaded under `<CLOUDINARY_BASE_FOLDER>/profiles/<userId>/avatar_0`), `profile_languages`, `user_credentials`, `admins` (`2`), `moderators` (`25`), `staff` (`50`: 35 field + 15 office), `landlords` (`100`: 20 agencies + 80 individuals), plus `250` standard users (`427` total users)
- `universities`, `campuses`, `amenities`, `apartment_amenities`
- `apartments` (1–2000), `rooms`, `apartment_photos` (WebP uploaded to Cloudinary under `<CLOUDINARY_BASE_FOLDER>/apartments/<apartmentId>/apt_<order>`)
- `apartment_tours` & `apartment_tour_assets` (360° 2:1 equirectangular WebP panoramas & thumbnails uploaded under `<CLOUDINARY_BASE_FOLDER>/apartments/<apartmentId>/tour/`)
- `staff_assignments`, `assignment_events`, `verification_requests`, `apartment_verifications`
- `listings` (`whole` and `rooms` modes, `published` and `paused`)
- `housing_wanted_posts`, `accommodation_proposals`
- `rental_applications`, `viewing_requests`, `viewing_appointments`, `contracts`, `contract_events`, `extension_requests`
- `property_reviews`, `person_reviews` (trigger-syncing `apartments.rating` and `profiles.rating_value`)

### Running in GitHub Actions (Zero Local Bandwidth)

The workflow [`.github/workflows/seed-egypt-data.yml`](../../.github/workflows/seed-egypt-data.yml) runs **only** on manual `workflow_dispatch` (never on PRs or pushes).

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
node database/seeds/seed-egypt-data.mjs --dry-run --limit 300
```

Never commit real personal information or credentials into seeds.
