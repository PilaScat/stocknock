import { DAY, type Clock } from "../clock.js";
import { StoreError } from "../errors.js";
import type { Logger } from "../log.js";
import type { Catalog } from "./catalog.js";
import { parseCategoryPage, parseProductPage } from "./pages.js";
import type { StoreReader } from "./reader.js";
import { CATEGORY_PATHS, isProductPath, sameProductPath, type PagePath, type StoreId } from "./regions.js";
import type { RoundReason, RoundSchedule } from "./schedule.js";
import { UNLISTED } from "./status.js";

export type RoundReport =
  | { outcome: "waiting"; at: number }
  | { outcome: "idle" }
  | { outcome: "read"; fresh: number; unchanged: number }
  | { outcome: "partial"; fresh: number; unchanged: number; unread: PagePath[] }
  | { outcome: "refused" | "unreachable"; message: string };

interface Tally {
  fresh: number;
  unchanged: number;
  unread: PagePath[];
  needed: Set<PagePath>;
  gone: Set<PagePath>;
  error: string | null;
}

export interface StoreSyncOptions {
  catalog: Catalog;
  schedule: RoundSchedule;
  reader: StoreReader;
  clock: Clock;
  log: Logger;
}

export class StoreSync {
  readonly #catalog: Catalog;
  readonly #schedule: RoundSchedule;
  readonly #reader: StoreReader;
  readonly #clock: Clock;
  readonly #log: Logger;

  constructor(options: StoreSyncOptions) {
    this.#catalog = options.catalog;
    this.#schedule = options.schedule;
    this.#reader = options.reader;
    this.#clock = options.clock;
    this.#log = options.log;
  }

  async round(store: StoreId, tracked: readonly string[], reason: RoundReason): Promise<RoundReport> {
    if (tracked.length === 0 && this.#isCatalogRead(store)) return { outcome: "idle" };
    const claim = this.#schedule.claim(store, reason);
    if (!claim.granted) return { outcome: "waiting", at: claim.at };
    const tally: Tally = { fresh: 0, unchanged: 0, unread: [], needed: new Set(), gone: new Set(), error: null };
    try {
      const isFull = await this.#readCategories(store, tracked, tally);
      await this.#readLostProducts(store, tracked, tally, isFull);
    } catch (error) {
      this.#schedule.roundFailed(store);
      if (!(error instanceof StoreError)) throw error;
      return this.#stopped(store, error);
    }
    this.#noteOutcome(store, tally);
    const { fresh, unchanged, unread, error } = tally;
    this.#schedule.succeeded(store, { unread: error, pages: fresh + unchanged });
    this.#log.info("round read", { store, reason, fresh, unchanged, unread });
    return unread.length === 0 ? { outcome: "read", fresh, unchanged } : { outcome: "partial", fresh, unchanged, unread };
  }

  #isCatalogRead(store: StoreId): boolean {
    return this.#dueCategories(store).due.length === 0;
  }

  #dueCategories(store: StoreId): { isFull: boolean; due: readonly PagePath[] } {
    const { catalogReadAt } = this.#schedule.state(store);
    if (catalogReadAt === null || this.#clock.now() - catalogReadAt >= DAY) return { isFull: true, due: CATEGORY_PATHS };
    return { isFull: false, due: this.#catalog.notReadSince(store, CATEGORY_PATHS, catalogReadAt) };
  }

  #noteOutcome(store: StoreId, { fresh, unchanged, unread, needed, gone }: Tally): void {
    const isMissingItems = unread.some((path) => isProductPath(path) || needed.has(path));
    if (fresh + unchanged + gone.size > 0 && !isMissingItems) this.#schedule.roundRead(store);
    else if (unread.length > 0) this.#schedule.roundFailed(store);
  }

  #stopped(store: StoreId, error: StoreError): RoundReport {
    this.#log.warn("round stopped", { store, kind: error.kind, error: error.message });
    if (error.kind === "refused") {
      this.#schedule.refused(store, error.message, error.retryAfterMs);
      return { outcome: "refused", message: error.message };
    }
    this.#schedule.unreachable(store, error.message);
    return { outcome: "unreachable", message: error.message };
  }

  async #readCategories(store: StoreId, tracked: readonly string[], tally: Tally): Promise<boolean> {
    const now = this.#clock.now();
    const { isFull, due } = this.#dueCategories(store);
    tally.needed = new Set(this.#catalog.pagesFor(store, tracked));
    for (const path of new Set([...due, ...tally.needed])) await this.#readPage(store, path, tally);
    if (!isFull || tally.fresh + tally.unchanged === 0) return false;
    this.#schedule.catalogRead(store, now);
    if (tally.unread.length === 0) this.#markRemoved(store, tracked);
    return true;
  }

  #markRemoved(store: StoreId, tracked: readonly string[]): void {
    const kept = new Set(tracked);
    for (const { sku } of this.#catalog.withoutPage(store)) {
      if (!kept.has(sku)) this.#catalog.markUnlisted(store, sku, this.#clock.now());
    }
  }

  async #readLostProducts(store: StoreId, tracked: readonly string[], tally: Tally, isFull: boolean): Promise<void> {
    const wanted = new Set(tracked);
    const lost = () => this.#catalog.withoutPage(store).filter(({ sku, status }) => wanted.has(sku) && (isFull || status !== UNLISTED));
    for (const path of new Set(lost().map(({ productSlug }): PagePath => `products/${productSlug}`))) {
      if (!tally.gone.has(path)) await this.#readPage(store, path, tally);
    }
    for (const { sku, productSlug } of lost()) {
      if (!tally.unread.includes(`products/${productSlug}`)) this.#catalog.markUnlisted(store, sku, this.#clock.now());
    }
  }

  async #readPage(store: StoreId, path: PagePath, tally: Tally): Promise<void> {
    try {
      const moved = await this.#readOrFollow(store, path, tally);
      if (moved === null) return;
      if ((await this.#readOrFollow(store, moved, tally)) !== null) throw new StoreError("missing", "The store keeps moving this page");
      this.#catalog.dropPage(store, path);
    } catch (error) {
      if (!(error instanceof StoreError) || error.kind === "refused" || error.kind === "network" || error.kind === "host") throw error;
      if (isProductPath(path) && error.kind === "missing") {
        this.#catalog.dropPage(store, path);
        tally.gone.add(path);
        return;
      }
      tally.unread.push(path);
      tally.error = `${path}: ${error.message}`;
    }
  }

  async #readOrFollow(store: StoreId, path: PagePath, tally: Tally): Promise<PagePath | null> {
    const answer = await this.#reader.read(store, path, { etag: this.#catalog.etag(store, path) });
    const at = this.#clock.now();
    if (answer.kind === "moved") {
      const moved = sameProductPath(store, path, answer.to);
      if (moved === null || moved === path) throw new StoreError("missing", "The store redirects this page elsewhere");
      return moved;
    }
    if (answer.kind === "unchanged") {
      this.#catalog.pageUnchanged(store, path, at);
      tally.unchanged += 1;
      return null;
    }
    const entries = isProductPath(path) ? parseProductPage(answer.body) : parseCategoryPage(answer.body);
    this.#catalog.savePage(store, path, answer.etag, entries, at);
    tally.fresh += 1;
    return null;
  }
}
