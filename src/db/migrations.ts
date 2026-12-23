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
    problem TEXT,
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
    display_sku TEXT NOT NULL,
    product_slug TEXT NOT NULL,
    variant_slug TEXT NOT NULL,
    variant_id TEXT,
    title TEXT NOT NULL,
    variant TEXT,
    image_url TEXT,
    currency TEXT,
    price INTEGER,
    surcharge INTEGER NOT NULL DEFAULT 0,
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
  `
  CREATE TABLE settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  ) STRICT;

  CREATE TABLE orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    store TEXT NOT NULL,
    state TEXT NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'purchased', 'archived')),
    vat INTEGER NOT NULL,
    country TEXT,
    alerts TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    purchase TEXT,
    snapshot TEXT
  ) STRICT;

  CREATE TABLE order_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id INTEGER NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    optional INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX items_by_order ON order_items (order_id);

  CREATE TABLE item_choices (
    item_id INTEGER NOT NULL REFERENCES order_items (id) ON DELETE CASCADE,
    rank INTEGER NOT NULL,
    sku TEXT NOT NULL,
    multiplier INTEGER NOT NULL CHECK (multiplier > 0),
    PRIMARY KEY (item_id, rank),
    UNIQUE (item_id, sku)
  ) STRICT;

  CREATE TABLE destinations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    kind TEXT NOT NULL CHECK (kind IN ('apprise', 'device')),
    address TEXT NOT NULL
  ) STRICT;

  CREATE TABLE order_destinations (
    order_id INTEGER NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
    destination_id INTEGER NOT NULL REFERENCES destinations (id) ON DELETE CASCADE,
    PRIMARY KEY (order_id, destination_id)
  ) STRICT;

  CREATE TABLE outbox (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    destination_id INTEGER NOT NULL REFERENCES destinations (id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    path TEXT,
    created_at INTEGER NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    next_at INTEGER NOT NULL,
    problem TEXT,
    last_error TEXT
  ) STRICT;
  CREATE INDEX outbox_by_destination ON outbox (destination_id, id);
  `,
  `
  CREATE TABLE admin (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    password TEXT NOT NULL,
    user_handle BLOB NOT NULL
  ) STRICT;

  CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY,
    expires_at INTEGER NOT NULL
  ) STRICT;

  CREATE TABLE passkeys (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    credential_id TEXT NOT NULL UNIQUE,
    public_key BLOB NOT NULL,
    counter INTEGER NOT NULL,
    transports TEXT NOT NULL,
    origin TEXT NOT NULL,
    name TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    used_at INTEGER
  ) STRICT;
  `,
  `
  ALTER TABLE orders ADD COLUMN part_of INTEGER REFERENCES orders (id) ON DELETE SET NULL;
  CREATE INDEX orders_by_whole ON orders (part_of);
  `,
  `
  ALTER TABLE store_state ADD COLUMN failing_since INTEGER;
  ALTER TABLE store_state ADD COLUMN failed_rounds INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE store_state ADD COLUMN told_at INTEGER;
  `,
  `
  CREATE TABLE price_history (
    store TEXT NOT NULL,
    sku TEXT NOT NULL,
    at INTEGER NOT NULL,
    price INTEGER NOT NULL,
    PRIMARY KEY (store, sku, at)
  ) STRICT;
  INSERT INTO price_history (store, sku, at, price) SELECT store, sku, unixepoch() * 1000, price + surcharge FROM catalog WHERE price IS NOT NULL;
  `,
  `
  CREATE TABLE shared_pages (
    order_id INTEGER PRIMARY KEY REFERENCES orders (id) ON DELETE CASCADE,
    token TEXT NOT NULL UNIQUE,
    prices TEXT NOT NULL CHECK (prices IN ('none', 'net', 'gross'))
  ) STRICT;
  `,
  `
  CREATE TABLE new_shared_pages (
    order_id INTEGER PRIMARY KEY REFERENCES orders (id) ON DELETE CASCADE,
    token TEXT NOT NULL UNIQUE,
    prices TEXT NOT NULL CHECK (prices IN ('none', 'net', 'gross', 'both'))
  ) STRICT;
  INSERT INTO new_shared_pages (order_id, token, prices) SELECT order_id, token, prices FROM shared_pages;
  DROP TABLE shared_pages;
  ALTER TABLE new_shared_pages RENAME TO shared_pages;
  `,
];
