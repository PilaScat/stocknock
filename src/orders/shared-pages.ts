import { randomBytes } from "node:crypto";
import type { Database } from "../db/database.js";
import type { SharedPrices } from "./share.js";

const TOKEN_BYTES = 24;

export interface SharedPage {
  orderId: number;
  token: string;
  prices: SharedPrices;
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

  save(orderId: number, prices: SharedPrices): void {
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
      .map((row) => ({ orderId: Number(row.order_id), token: String(row.token), prices: row.prices as SharedPrices }));
  }
}
