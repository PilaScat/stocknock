import { HOUR, MINUTE, type Clock } from "../clock.js";
import { StoreError } from "../errors.js";
import type { Logger } from "../log.js";
import type { StoreClient } from "../store/client.js";
import { cartUrl } from "../store/regions.js";
import type { RoundSchedule } from "../store/schedule.js";
import type { Order } from "./model.js";
import type { Line, OrderSummary } from "./summary.js";

const REUSED_FOR_MS = HOUR;
const FAILURE_KEPT_MS = 5 * MINUTE;

export interface CartLink {
  url: string;
  left: Line[];
}

interface CreatedCart {
  url: string;
  pieces: Map<string, number>;
}

interface Kept {
  contents: string;
  until: number;
  cart: Promise<CreatedCart | null>;
}

export interface CartsOptions {
  client: StoreClient;
  schedule: RoundSchedule;
  clock: Clock;
  log: Logger;
}

export class Carts {
  readonly #options: CartsOptions;
  readonly #kept = new Map<number, Kept>();

  constructor(options: CartsOptions) {
    this.#options = options;
  }

  async linkFor(order: Order, summary: OrderSummary): Promise<CartLink | null> {
    const wanted = piecesOf(summary);
    if (order.state !== "open" || wanted.size === 0) return null;
    const cart = await this.#cartWith(order, wanted);
    if (cart === null) return null;
    const isLeft = ({ pick }: Line) => (cart.pieces.get(pick.sku) ?? 0) < (wanted.get(pick.sku)?.quantity ?? Infinity);
    return { url: cart.url, left: summary.lines.filter(isLeft) };
  }

  #cartWith(order: Order, wanted: ReturnType<typeof piecesOf>): Promise<CreatedCart | null> {
    const { clock } = this.#options;
    const contents = JSON.stringify([order.store, ...wanted.values()]);
    const kept = this.#kept.get(order.id);
    if (kept?.contents === contents && clock.now() < kept.until) return kept.cart;
    const entry: Kept = { contents, until: clock.now() + REUSED_FOR_MS, cart: this.#create(order, wanted) };
    this.#kept.set(order.id, entry);
    void entry.cart.then((cart) => {
      if (cart === null) entry.until = clock.now() + FAILURE_KEPT_MS;
    });
    return entry.cart;
  }

  async #create({ store }: Order, wanted: ReturnType<typeof piecesOf>): Promise<CreatedCart | null> {
    const { client, schedule, log } = this.#options;
    if (schedule.isRefusing(store)) return null;
    try {
      const { id, items } = await client.createCart(store, [...wanted.values()]);
      const pieces = new Map<string, number>();
      for (const { sku, quantity } of items) pieces.set(sku, (pieces.get(sku) ?? 0) + quantity);
      return { url: cartUrl(store, id), pieces };
    } catch (error) {
      if (!(error instanceof StoreError)) throw error;
      log.warn("cart not created", { store, kind: error.kind, error: error.message });
      return null;
    }
  }
}

function piecesOf({ lines }: OrderSummary): Map<string, { variantId: string; quantity: number }> {
  const pieces = new Map<string, { variantId: string; quantity: number }>();
  for (const { availability, pick } of lines) {
    const variantId = pick.entry?.variantId ?? null;
    if (availability !== "available" || variantId === null) continue;
    pieces.set(pick.sku, { variantId, quantity: (pieces.get(pick.sku)?.quantity ?? 0) + pick.pieces });
  }
  return pieces;
}
