import { randomBytes } from "node:crypto";
import type { Database } from "../db/database.js";
import type { Order } from "./model.js";
import { SHARED_PRICES } from "./share.js";
import type { OrderSummary } from "./summary.js";

const TOKEN_BYTES = 24;

export const PAGE_PRICES = [...SHARED_PRICES, "both"] as const;
export type PagePrices = (typeof PAGE_PRICES)[number];
export type Basis = "net" | "gross";

const BASES: Readonly<Record<PagePrices, readonly Basis[]>> = { none: [], net: ["net"], gross: ["gross"], both: ["net", "gross"] };

export function pagePricesFor(...summaries: OrderSummary[]): PagePrices[] {
  return summaries.every(({ taxRate }) => taxRate !== null) ? [...PAGE_PRICES] : ["none", "net"];
}

export function pricesOnPage(wanted: PagePrices, ...summaries: OrderSummary[]): PagePrices {
  return pagePricesFor(...summaries).includes(wanted) ? wanted : "net";
}

export function basesOf(prices: PagePrices): readonly Basis[] {
  return BASES[prices];
}

export function defaultPagePrices(order: Order, summary: OrderSummary): PagePrices {
  return order.vat && summary.taxRate !== null ? "both" : "net";
}

export interface SharedPage {
  orderId: number;
  token: string;
  prices: PagePrices;
}

export class SharedPages {
  readonly #db: Database;

  constructor(db: Database) {
    this.#db = db;
  }

  of(orderId: number): SharedPage | null {
    return this.#rows().find((page) => page.orderId === orderId) ?? null;
  }

  find(token: string): SharedPage | null {
    return this.#rows().find((page) => page.token === token) ?? null;
  }

  save(orderId: number, prices: PagePrices): void {
    this.#db
      .prepare("INSERT INTO shared_pages (order_id, token, prices) VALUES (?, ?, ?) ON CONFLICT (order_id) DO UPDATE SET prices = excluded.prices")
      .run(orderId, randomBytes(TOKEN_BYTES).toString("base64url"), prices);
  }

  remove(orderId: number): void {
    this.#db.prepare("DELETE FROM shared_pages WHERE order_id = ?").run(orderId);
  }

  secrets(): string[] {
    return this.#rows().map(({ token }) => token);
  }

  #rows(): SharedPage[] {
    return this.#db
      .prepare("SELECT order_id, token, prices FROM shared_pages")
      .all()
      .map((row) => ({ orderId: Number(row.order_id), token: String(row.token), prices: row.prices as PagePrices }));
  }
}
