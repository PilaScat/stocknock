import type { Clock } from "../clock.js";
import type { Logger } from "../log.js";
import type { Outbox } from "../notify/outbox.js";
import type { Orders } from "../orders/orders.js";
import type { StoreId } from "../store/regions.js";
import type { RoundReason, RoundSchedule } from "../store/schedule.js";
import type { RoundReport, StoreSync } from "../store/sync.js";
import type { TaxRates } from "../store/tax.js";
import type { Digest } from "./digest.js";
import type { OrderWatch } from "./order-watch.js";
import type { StoreSilence } from "./store-silence.js";

export interface WatcherOptions {
  orders: Orders;
  sync: StoreSync;
  schedule: RoundSchedule;
  tax: TaxRates;
  watch: OrderWatch;
  silence: StoreSilence;
  digest: Digest;
  outbox: Outbox;
  clock: Clock;
  log: Logger;
}

export class Watcher {
  readonly #options: WatcherOptions;
  readonly #running = new Map<StoreId, Promise<RoundReport>>();

  constructor(options: WatcherOptions) {
    this.#options = options;
  }

  async tick(): Promise<void> {
    const { orders, schedule, clock, log } = this.#options;
    const due = orders.openStores().filter((store) => clock.now() >= schedule.nextAt(store, "timer"));
    const jobs = [...due.map((store) => this.check(store, "timer")), this.#tell()];
    for (const result of await Promise.allSettled(jobs)) {
      if (result.status === "rejected") log.error("tick failed", { error: result.reason });
    }
  }

  isChecking(store: StoreId): boolean {
    return this.#running.has(store);
  }

  check(store: StoreId, reason: RoundReason): Promise<RoundReport> {
    const running = this.#running.get(store);
    if (running) return running;
    const round = this.#round(store, reason).finally(() => this.#running.delete(store));
    this.#running.set(store, round);
    return round;
  }

  async #tell(): Promise<void> {
    const { silence, digest, outbox } = this.#options;
    try {
      silence.check();
      digest.check();
    } finally {
      await outbox.deliver();
    }
  }

  async #round(store: StoreId, reason: RoundReason): Promise<RoundReport> {
    const { orders, sync, tax, watch, outbox } = this.#options;
    const open = orders.openIn(store);
    const tracked = open.flatMap(({ items }) => items.flatMap(({ choices }) => choices.map(({ sku }) => sku)));
    const report = await sync.round(store, [...new Set(tracked)], reason);
    if (report.outcome === "waiting" || report.outcome === "idle") return report;
    if (report.outcome === "read" || report.outcome === "partial") {
      const countries = new Set(open.flatMap(({ country }) => country ?? []));
      for (const country of countries) await tax.refresh(store, country);
    }
    watch.compareStore(store);
    await outbox.deliver();
    return report;
  }
}
