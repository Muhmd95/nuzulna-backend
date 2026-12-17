CREATE TYPE tour_status AS ENUM ('draft', 'published');

CREATE TABLE apartment_tours (
    apartment_id BIGINT NOT NULL,
    status tour_status NOT NULL DEFAULT 'draft',
    start_node VARCHAR(100),
    nodes JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
    CONSTRAINT pk_apartment_tours PRIMARY KEY (apartment_id),
    CONSTRAINT fk_apartment_tours_apartment FOREIGN KEY (apartment_id) REFERENCES apartments(id) ON DELETE CASCADE ON UPDATE NO ACTION,
    CONSTRAINT chk_apartment_tours_nodes_array CHECK (jsonb_typeof(nodes) = 'array')
);

CREATE INDEX idx_apartment_tours_published ON apartment_tours (apartment_id) WHERE status = 'published';

CREATE TABLE apartment_tour_assets (
    apartment_id BIGINT NOT NULL,
    node_id VARCHAR(100) NOT NULL,
    panorama_url TEXT NOT NULL,
    panorama_public_id TEXT NOT NULL,
    thumbnail_url TEXT NOT NULL,
    thumbnail_public_id TEXT,
    width INTEGER NOT NULL,
    height INTEGER NOT NULL,
    created_at TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
    CONSTRAINT pk_apartment_tour_assets PRIMARY KEY (apartment_id, node_id),
    CONSTRAINT fk_apartment_tour_assets_apartment FOREIGN KEY (apartment_id) REFERENCES apartments(id) ON DELETE CASCADE ON UPDATE NO ACTION,
    CONSTRAINT chk_apartment_tour_assets_dimensions CHECK (width > 0 AND height > 0)
);

CREATE INDEX idx_apartment_tour_assets_apartment ON apartment_tour_assets (apartment_id);
