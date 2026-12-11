-- Partial unique indexes preventing duplicate non-archived listings per whole apartment or room,
-- and keyset pagination indexes for public feed and apartment/landlord listing queries.

CREATE UNIQUE INDEX uq_listings_active_whole
  ON listings (apartment_id)
  WHERE rental_mode = 'whole' AND listing_status <> 'archived';

CREATE UNIQUE INDEX uq_listings_active_room
  ON listings (apartment_id, room_number)
  WHERE rental_mode = 'rooms' AND listing_status <> 'archived';

CREATE INDEX idx_listings_published_feed
  ON listings (published_at DESC, id DESC)
  WHERE listing_status = 'published';

CREATE INDEX idx_listings_apartment_created
  ON listings (apartment_id, created_at DESC, id DESC);
