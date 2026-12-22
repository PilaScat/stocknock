export const MIGRATIONS: readonly string[] = [
  `
  CREATE TABLE store_state (
    store TEXT PRIMARY KEY,
    build_id TEXT,
    build_read_at INTEGER,
    started_at INTEGER,
    next_at INTEGER NOT NULL DEFAULT 0,
    refusals INTEGER NOT NULL DEFAULT 0,
    last_read_at INTEGER,
    last_error TEXT,
    catalog_read_at INTEGER
  ) STRICT;

  CREATE TABLE pages (
    store TEXT NOT NULL,
    path TEXT NOT NULL,
    etag TEXT,
    parser INTEGER NOT NULL,
    read_at INTEGER NOT NULL,
    PRIMARY KEY (store, path)
  ) STRICT;

  CREATE TABLE catalog (
    store TEXT NOT NULL,
    sku TEXT NOT NULL,
    product_slug TEXT NOT NULL,
    variant_slug TEXT NOT NULL,
    title TEXT NOT NULL,
    variant TEXT,
    image_url TEXT,
    currency TEXT,
    price INTEGER,
    surcharge INTEGER NOT NULL DEFAULT 0,
    regular_price INTEGER,
    quantity_discount INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL,
    restock_on TEXT,
    seen_at INTEGER NOT NULL,
    search_text TEXT NOT NULL,
    PRIMARY KEY (store, sku)
  ) STRICT;

  CREATE TABLE listings (
    store TEXT NOT NULL,
    path TEXT NOT NULL,
    sku TEXT NOT NULL,
    PRIMARY KEY (store, path, sku)
  ) STRICT;
  CREATE INDEX listings_by_sku ON listings (store, sku);

  CREATE TABLE availability_history (
    store TEXT NOT NULL,
    sku TEXT NOT NULL,
    at INTEGER NOT NULL,
    status TEXT NOT NULL,
    PRIMARY KEY (store, sku, at)
  ) STRICT;

  CREATE TABLE tax_rates (
    store TEXT NOT NULL,
    country TEXT NOT NULL,
    rate REAL NOT NULL,
    read_at INTEGER NOT NULL,
    PRIMARY KEY (store, country)
  ) STRICT;
  `,
];
