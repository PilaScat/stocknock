import { transaction, type Database } from "../db/database.js";
import { PARSER_VERSION, type CatalogEntry } from "./pages.js";
import type { PagePath, StoreId } from "./regions.js";
import { UNLISTED } from "./status.js";

export interface CatalogItem extends Omit<CatalogEntry, "soldOutAt"> {
  store: StoreId;
  seenAt: number;
}

export function unitPrice({ price, surcharge }: Pick<CatalogEntry, "price" | "surcharge">): number | null {
  return price === null ? null : price + surcharge;
}

export interface HistoryPoint {
  at: number;
  status: string;
}

export interface PricePoint {
  at: number;
  price: number;
}

interface CatalogRow {
  store: StoreId;
  sku: string;
  display_sku: string;
  product_slug: string;
  variant_slug: string;
  variant_id: string | null;
  title: string;
  variant: string | null;
  image_url: string | null;
  currency: string | null;
  price: number | null;
  surcharge: number;
  quantity_discount: number;
  status: string;
  restock_on: string | null;
  seen_at: number;
}

function itemOf(row: CatalogRow): CatalogItem {
  return {
    store: row.store,
    sku: row.sku,
    displaySku: row.display_sku,
    productSlug: row.product_slug,
    variantSlug: row.variant_slug,
    variantId: row.variant_id,
    title: row.title,
    variant: row.variant,
    imageUrl: row.image_url,
    currency: row.currency,
    price: row.price,
    surcharge: row.surcharge,
    quantityDiscount: row.quantity_discount === 1,
    status: row.status,
    restockOn: row.restock_on,
    seenAt: row.seen_at,
  };
}

function searchTextOf(entry: CatalogEntry): string {
  return [entry.title, entry.variant ?? "", entry.sku, entry.displaySku, entry.productSlug].join(" ").toLowerCase();
}

function escapedLike(token: string): string {
  return `%${token.replace(/[\\%_]/g, (character) => `\\${character}`)}%`;
}

export class Catalog {
  readonly #db: Database;

  constructor(db: Database) {
    this.#db = db;
  }

  find(store: StoreId, sku: string): CatalogItem | null {
    const row = this.#db.prepare("SELECT * FROM catalog WHERE store = ? AND sku = ?").get(store, sku) as unknown as CatalogRow | undefined;
    return row ? itemOf(row) : null;
  }

  isEmpty(store: StoreId): boolean {
    return this.#db.prepare("SELECT 1 FROM catalog WHERE store = ? LIMIT 1").get(store) === undefined;
  }

  named(store: StoreId, name: string): CatalogItem[] {
    const bySku = this.#listed(store, "lower(sku) = lower(?)", name);
    return bySku.length > 0 ? bySku : this.#listed(store, "lower(display_sku) = lower(?)", name);
  }

  ofProduct(store: StoreId, productSlug: string): CatalogItem[] {
    return this.#listed(store, "product_slug = lower(?)", productSlug);
  }

  search(store: StoreId, query: string, limit = 50): CatalogItem[] {
    const tokens = query.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8);
    if (tokens.length === 0) return [];
    const matches = tokens.map(() => "search_text LIKE ? ESCAPE '\\'").join(" AND ");
    const rows = this.#db
      .prepare(`SELECT * FROM catalog WHERE store = ? AND status <> ? AND ${matches} ORDER BY lower(sku) <> ?, title, variant, sku LIMIT ?`)
      .all(store, UNLISTED, ...tokens.map(escapedLike), tokens.join(" "), limit) as unknown as CatalogRow[];
    return rows.map(itemOf);
  }

  history(store: StoreId, sku: string): HistoryPoint[] {
    return this.#db
      .prepare("SELECT at, status FROM availability_history WHERE store = ? AND sku = ? ORDER BY at")
      .all(store, sku)
      .map((row) => ({ at: Number(row.at), status: String(row.status) }));
  }

  priceHistory(store: StoreId, sku: string): PricePoint[] {
    return this.#db
      .prepare("SELECT at, price FROM price_history WHERE store = ? AND sku = ? ORDER BY at")
      .all(store, sku)
      .map((row) => ({ at: Number(row.at), price: Number(row.price) }));
  }

  etag(store: StoreId, path: PagePath): string | null {
    const row = this.#db.prepare("SELECT etag FROM pages WHERE store = ? AND path = ? AND parser = ?").get(store, path, PARSER_VERSION);
    return typeof row?.etag === "string" ? row.etag : null;
  }

  pageUnchanged(store: StoreId, path: PagePath, at: number): void {
    transaction(this.#db, () => {
      this.#db.prepare("UPDATE pages SET read_at = ? WHERE store = ? AND path = ?").run(at, store, path);
      this.#db
        .prepare("UPDATE catalog SET seen_at = ? WHERE store = ? AND sku IN (SELECT sku FROM listings WHERE store = ? AND path = ?)")
        .run(at, store, store, path);
    });
  }

  savePage(store: StoreId, path: PagePath, etag: string | null, entries: CatalogEntry[], at: number): void {
    transaction(this.#db, () => {
      this.#db
        .prepare("INSERT OR REPLACE INTO pages (store, path, etag, parser, read_at) VALUES (?, ?, ?, ?, ?)")
        .run(store, path, etag, PARSER_VERSION, at);
      this.#db.prepare("DELETE FROM listings WHERE store = ? AND path = ?").run(store, path);
      const list = this.#db.prepare("INSERT INTO listings (store, path, sku) VALUES (?, ?, ?)");
      for (const entry of entries) {
        list.run(store, path, entry.sku);
        this.#save(store, entry, at);
      }
    });
  }

  dropPage(store: StoreId, path: PagePath): void {
    transaction(this.#db, () => {
      this.#db.prepare("DELETE FROM listings WHERE store = ? AND path = ?").run(store, path);
      this.#db.prepare("DELETE FROM pages WHERE store = ? AND path = ?").run(store, path);
    });
  }

  pagesFor(store: StoreId, skus: readonly string[]): PagePath[] {
    const wanted = new Set(skus);
    const byPath = new Map<PagePath, Set<string>>();
    for (const row of this.#db.prepare("SELECT path, sku FROM listings WHERE store = ? ORDER BY path").all(store)) {
      const sku = String(row.sku);
      if (!wanted.has(sku)) continue;
      const path = String(row.path) as PagePath;
      byPath.set(path, (byPath.get(path) ?? new Set()).add(sku));
    }
    const chosen: PagePath[] = [];
    while (byPath.size > 0) {
      const [path, covered] = [...byPath].reduce((best, candidate) => (candidate[1].size > best[1].size ? candidate : best));
      if (covered.size === 0) break;
      chosen.push(path);
      byPath.delete(path);
      for (const rest of byPath.values()) for (const sku of covered) rest.delete(sku);
    }
    return chosen;
  }

  notReadSince(store: StoreId, paths: readonly PagePath[], at: number): PagePath[] {
    const read = new Set(this.#db.prepare("SELECT path FROM pages WHERE store = ? AND read_at >= ?").all(store, at).map(({ path }) => String(path)));
    return paths.filter((path) => !read.has(path));
  }

  withoutPage(store: StoreId): { sku: string; productSlug: string; status: string }[] {
    return this.#db
      .prepare(
        "SELECT sku, product_slug, status FROM catalog c WHERE store = ? AND NOT EXISTS (SELECT 1 FROM listings l WHERE l.store = c.store AND l.sku = c.sku)",
      )
      .all(store)
      .map((row) => ({ sku: String(row.sku), productSlug: String(row.product_slug), status: String(row.status) }));
  }

  markUnlisted(store: StoreId, sku: string, at: number): void {
    transaction(this.#db, () => {
      this.#db.prepare("UPDATE catalog SET status = ?, restock_on = NULL, seen_at = ? WHERE store = ? AND sku = ?").run(UNLISTED, at, store, sku);
      this.#remember(store, sku, UNLISTED, at);
    });
  }

  #listed(store: StoreId, condition: string, value: string): CatalogItem[] {
    const rows = this.#db.prepare(`SELECT * FROM catalog WHERE store = ? AND status <> ? AND ${condition} ORDER BY sku`).all(store, UNLISTED, value);
    return (rows as unknown as CatalogRow[]).map(itemOf);
  }

  #save(store: StoreId, entry: CatalogEntry, at: number): void {
    this.#db
      .prepare(
        `INSERT OR REPLACE INTO catalog (store, sku, display_sku, product_slug, variant_slug, variant_id, title, variant, image_url, currency, price, surcharge,
          quantity_discount, status, restock_on, seen_at, search_text) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        store,
        entry.sku,
        entry.displaySku,
        entry.productSlug,
        entry.variantSlug,
        entry.variantId,
        entry.title,
        entry.variant,
        entry.imageUrl,
        entry.currency,
        entry.price,
        entry.surcharge,
        entry.quantityDiscount ? 1 : 0,
        entry.status,
        entry.restockOn,
        at,
        searchTextOf(entry),
      );
    const since = entry.status === "SoldOut" && entry.soldOutAt !== null ? Math.min(entry.soldOutAt, at) : at;
    this.#remember(store, entry.sku, entry.status, since);
    this.#rememberPrice(store, entry.sku, unitPrice(entry), at);
  }

  #remember(store: StoreId, sku: string, status: string, since: number): void {
    const last = this.#db
      .prepare("SELECT at, status FROM availability_history WHERE store = ? AND sku = ? ORDER BY at DESC LIMIT 1")
      .get(store, sku);
    if (last?.status === status) return;
    const at = last === undefined ? since : Math.max(since, Number(last.at) + 1);
    this.#db.prepare("INSERT INTO availability_history (store, sku, at, status) VALUES (?, ?, ?, ?)").run(store, sku, at, status);
  }

  #rememberPrice(store: StoreId, sku: string, price: number | null, seenAt: number): void {
    const last = this.priceHistory(store, sku).at(-1);
    if (price === null || last?.price === price) return;
    const at = last === undefined ? seenAt : Math.max(seenAt, last.at + 1);
    this.#db.prepare("INSERT INTO price_history (store, sku, at, price) VALUES (?, ?, ?, ?)").run(store, sku, at, price);
  }
}
