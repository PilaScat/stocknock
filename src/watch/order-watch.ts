import type { Clock } from "../clock.js";
import { transaction, type Database } from "../db/database.js";
import { dayOf, type Locale } from "../i18n/index.js";
import type { Outbox } from "../notify/outbox.js";
import type { Order } from "../orders/model.js";
import type { Orders } from "../orders/orders.js";
import type { OrderSummary } from "../orders/summary.js";
import type { StoreId } from "../store/regions.js";
import type { RoundSchedule } from "../store/schedule.js";
import { alertFor } from "./alerts.js";
import { changesBetween, snapshotOf, snapshotSchema, type Snapshot } from "./changes.js";

export interface OrderWatchOptions {
  db: Database;
  orders: Orders;
  schedule: RoundSchedule;
  outbox: Outbox;
  clock: Clock;
  locale: () => Locale;
  timeZone?: string;
}

export class OrderWatch {
  readonly #options: OrderWatchOptions;

  constructor(options: OrderWatchOptions) {
    this.#options = options;
    options.orders.guardChanges((orderId, change) => this.#aroundChange(orderId, change));
  }

  compareStore(store: StoreId): void {
    transaction(this.#options.db, () => {
      for (const order of this.#options.orders.openIn(store)) this.#compare(order);
    });
  }

  #aroundChange(orderId: number, change: () => void): void {
    const { orders } = this.#options;
    this.#compare(orders.get(orderId));
    change();
    const order = orders.get(orderId);
    if (order.state === "open") this.#save(order, orders.summary(order), this.#snapshot(orderId));
  }

  #compare(order: Order): void {
    const { orders, outbox, locale } = this.#options;
    const summary = orders.summary(order);
    const previous = this.#snapshot(order.id);
    const alert = previous && alertFor(order, summary, changesBetween(previous, summary, this.#today()), locale());
    if (alert) outbox.add(orders.destinationIds(order.id), { ...alert, path: `/orders/${order.id}` });
    this.#save(order, summary, previous);
  }

  #today(): string {
    return dayOf(this.#options.clock.now(), this.#options.timeZone);
  }

  #snapshot(orderId: number): Snapshot | null {
    const row = this.#options.db.prepare("SELECT snapshot FROM orders WHERE id = ?").get(orderId);
    return typeof row?.snapshot === "string" ? snapshotSchema.parse(JSON.parse(row.snapshot)) : null;
  }

  #save({ id, store }: Order, summary: OrderSummary, previous: Snapshot | null): void {
    const { db, schedule } = this.#options;
    const snapshot = snapshotOf(summary, { today: this.#today(), previous, isCurrent: (seenAt) => schedule.isCurrent(store, seenAt) });
    db.prepare("UPDATE orders SET snapshot = ? WHERE id = ?").run(JSON.stringify(snapshot), id);
  }
}
