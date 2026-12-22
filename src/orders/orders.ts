import type { z } from "zod";
import type { Clock } from "../clock.js";
import { transaction, type Database } from "../db/database.js";
import type { Catalog } from "../store/catalog.js";
import type { StoreId } from "../store/regions.js";
import type { TaxRates } from "../store/tax.js";
import {
  ALL_ALERTS,
  MAX_ITEMS,
  alertsSchema,
  itemInput,
  orderFields,
  orderInput,
  purchaseSchema,
  type AlertToggles,
  type ItemInput,
  type Order,
  type OrderInput,
  type OrderItem,
  type OrderState,
  type Purchase,
} from "./model.js";
import { summarize, type OrderSummary } from "./summary.js";

interface OrderRow {
  id: number;
  name: string;
  store: StoreId;
  state: OrderState;
  vat: number;
  country: string | null;
  alerts: string;
  created_at: number;
  purchase: string | null;
}

export type ChangeGuard = (orderId: number, change: () => void) => void;

export interface OrdersOptions {
  db: Database;
  catalog: Catalog;
  tax: TaxRates;
  clock: Clock;
}

export type OrderErrorCode = "missing" | "notOpen" | "notPurchased" | "alreadyOpen" | "tooManyItems" | "noFrozenPrices" | "notJson" | "notExport";

export class OrderError extends Error {
  override readonly name = "OrderError";

  constructor(
    readonly code: OrderErrorCode,
    message: string,
    readonly detail: string | null = null,
  ) {
    super(message);
  }
}

const orderChanges = orderFields.omit({ store: true }).partial().extend({ alerts: alertsSchema.partial().optional() });
export type OrderChanges = z.input<typeof orderChanges>;

export class Orders {
  readonly #options: OrdersOptions;
  #aroundChange: ChangeGuard = (_id, change) => change();

  constructor(options: OrdersOptions) {
    this.#options = options;
  }

  guardChanges(guard: ChangeGuard): void {
    this.#aroundChange = guard;
  }

  list(state?: OrderState): Order[] {
    const rows = this.#db.prepare("SELECT * FROM orders WHERE state = coalesce(?, state) ORDER BY id").all(state ?? null);
    return (rows as unknown as OrderRow[]).map((row) => this.#orderOf(row));
  }

  openIn(store: StoreId): Order[] {
    return this.list("open").filter((order) => order.store === store);
  }

  get(id: number): Order {
    const row = this.#db.prepare("SELECT * FROM orders WHERE id = ?").get(id) as unknown as OrderRow | undefined;
    if (!row) throw new OrderError("missing", `No order ${id}`);
    return this.#orderOf(row);
  }

  summary(order: Order): OrderSummary {
    const { catalog, tax } = this.#options;
    if (order.purchase === null) {
      const taxRate = order.country === null ? null : tax.cached(order.store, order.country);
      return summarize(order, { find: (sku) => catalog.find(order.store, sku), taxRate });
    }
    const frozen = new Map(order.purchase.entries.map((entry) => [entry.sku, entry]));
    return summarize(order, { find: (sku) => frozen.get(sku) ?? null, taxRate: order.purchase.taxRate });
  }

  create(input: OrderInput, items: ItemInput[] = [], alerts: AlertToggles = ALL_ALERTS): Order {
    const { name, store, vat, country } = orderInput.parse(input);
    return transaction(this.#db, () => {
      const { lastInsertRowid } = this.#db
        .prepare("INSERT INTO orders (name, store, vat, country, alerts, created_at) VALUES (?, ?, ?, ?, ?, ?)")
        .run(name, store, vat ? 1 : 0, country, JSON.stringify(alertsSchema.parse(alerts)), this.#options.clock.now());
      const id = Number(lastInsertRowid);
      this.#db.prepare("INSERT INTO order_destinations (order_id, destination_id) SELECT ?, id FROM destinations").run(id);
      this.#aroundChange(id, () => {
        for (const item of items) this.#insertItem(id, item);
      });
      return this.get(id);
    });
  }

  update(id: number, input: OrderChanges): Order {
    const changes = orderChanges.parse(input);
    return this.#edit(id, (order) => {
      const next = { ...order, ...changes, alerts: { ...order.alerts, ...changes.alerts } };
      const { name, vat, country } = orderInput.parse(next);
      this.#db
        .prepare("UPDATE orders SET name = ?, vat = ?, country = ?, alerts = ? WHERE id = ?")
        .run(name, vat ? 1 : 0, country, JSON.stringify(next.alerts), id);
    });
  }

  addItem(id: number, item: ItemInput): Order {
    return this.#edit(id, () => this.#insertItem(id, item));
  }

  addItems(id: number, items: readonly ItemInput[]): Order {
    return this.#edit(id, () => {
      for (const item of items) this.#insertItem(id, item);
    });
  }

  updateItem(id: number, itemId: number, input: ItemInput): Order {
    const item = itemInput.parse(input);
    return this.#edit(id, (order) => {
      this.#requireItem(order, itemId);
      this.#db.prepare("UPDATE order_items SET quantity = ?, optional = ? WHERE id = ?").run(item.quantity, item.optional ? 1 : 0, itemId);
      this.#db.prepare("DELETE FROM item_choices WHERE item_id = ?").run(itemId);
      this.#insertChoices(itemId, item.choices);
    });
  }

  removeItem(id: number, itemId: number): Order {
    return this.#edit(id, (order) => {
      this.#requireItem(order, itemId);
      this.#db.prepare("DELETE FROM order_items WHERE id = ?").run(itemId);
    });
  }

  purchase(id: number): Order {
    return this.#edit(id, (order) => {
      const skus = new Set(order.items.flatMap(({ choices }) => choices.map(({ sku }) => sku)));
      const entries = [...skus].flatMap((sku) => this.#options.catalog.find(order.store, sku) ?? []);
      this.#freeze(id, { at: this.#options.clock.now(), taxRate: this.summary(order).taxRate, entries }, "purchased");
    });
  }

  archive(id: number): Order {
    return transaction(this.#db, () => {
      const order = this.get(id);
      if (order.state !== "purchased") throw new OrderError("notPurchased", "Only a purchased order can be archived");
      this.#db.prepare("UPDATE orders SET state = 'archived' WHERE id = ?").run(id);
      return this.get(id);
    });
  }

  reopen(id: number): Order {
    return transaction(this.#db, () => {
      if (this.get(id).state === "open") throw new OrderError("alreadyOpen", "The order is already open");
      this.#db.prepare("UPDATE orders SET state = 'open', purchase = NULL, snapshot = NULL WHERE id = ?").run(id);
      this.#aroundChange(id, () => undefined);
      return this.get(id);
    });
  }

  remove(id: number): void {
    transaction(this.#db, () => {
      this.get(id);
      this.#db.prepare("DELETE FROM orders WHERE id = ?").run(id);
    });
  }

  restore(id: number, purchase: Purchase, state: Exclude<OrderState, "open">): void {
    this.#freeze(id, purchase, state);
  }

  destinationIds(id: number): number[] {
    return this.#db
      .prepare("SELECT destination_id FROM order_destinations WHERE order_id = ? ORDER BY destination_id")
      .all(id)
      .map((row) => Number(row.destination_id));
  }

  setDestinations(id: number, destinationIds: readonly number[]): void {
    transaction(this.#db, () => {
      this.get(id);
      this.#db.prepare("DELETE FROM order_destinations WHERE order_id = ?").run(id);
      const link = this.#db.prepare("INSERT INTO order_destinations (order_id, destination_id) VALUES (?, ?)");
      for (const destinationId of new Set(destinationIds)) link.run(id, destinationId);
    });
  }

  get #db(): Database {
    return this.#options.db;
  }

  #edit(id: number, change: (order: Order) => void): Order {
    return transaction(this.#db, () => {
      if (this.get(id).state !== "open") throw new OrderError("notOpen", "Only an open order can change");
      this.#aroundChange(id, () => change(this.get(id)));
      return this.get(id);
    });
  }

  #freeze(id: number, purchase: Purchase, state: OrderState): void {
    this.#db.prepare("UPDATE orders SET state = ?, purchase = ?, snapshot = NULL WHERE id = ?").run(state, JSON.stringify(purchase), id);
  }

  #requireItem(order: Order, itemId: number): void {
    if (!order.items.some(({ id }) => id === itemId)) throw new OrderError("missing", `No item ${itemId} in order ${order.id}`);
  }

  #insertItem(orderId: number, input: ItemInput): void {
    const item = itemInput.parse(input);
    if (this.#itemsOf(orderId).length >= MAX_ITEMS) throw new OrderError("tooManyItems", `An order holds up to ${MAX_ITEMS} items`);
    const { lastInsertRowid } = this.#db
      .prepare("INSERT INTO order_items (order_id, quantity, optional) VALUES (?, ?, ?)")
      .run(orderId, item.quantity, item.optional ? 1 : 0);
    this.#insertChoices(Number(lastInsertRowid), item.choices);
  }

  #insertChoices(itemId: number, choices: OrderItem["choices"]): void {
    const insert = this.#db.prepare("INSERT INTO item_choices (item_id, rank, sku, multiplier) VALUES (?, ?, ?, ?)");
    for (const [rank, { sku, multiplier }] of choices.entries()) insert.run(itemId, rank, sku, multiplier);
  }

  #orderOf(row: OrderRow): Order {
    return {
      id: row.id,
      name: row.name,
      store: row.store,
      state: row.state,
      vat: row.vat === 1,
      country: row.country,
      alerts: alertsSchema.parse(JSON.parse(row.alerts)),
      createdAt: row.created_at,
      purchase: row.purchase === null ? null : purchaseSchema.parse(JSON.parse(row.purchase)),
      items: this.#itemsOf(row.id),
    };
  }

  #itemsOf(orderId: number): OrderItem[] {
    const choices = this.#db.prepare("SELECT sku, multiplier FROM item_choices WHERE item_id = ? ORDER BY rank");
    return this.#db
      .prepare("SELECT id, quantity, optional FROM order_items WHERE order_id = ? ORDER BY id")
      .all(orderId)
      .map(({ id, quantity, optional }) => ({
        id: Number(id),
        quantity: Number(quantity),
        optional: optional === 1,
        choices: choices.all(id as number).map(({ sku, multiplier }) => ({ sku: String(sku), multiplier: Number(multiplier) })),
      }));
  }
}
